import {
  Scene, Vector3, MeshBuilder, StandardMaterial, Color3, TransformNode,
  Color4, DynamicTexture,
} from "@babylonjs/core";
import { solidMaterial, trailerSideMaterial, shopSignMaterial } from "./textures";
import type { Collider, ConeProp } from "./world";

export interface DriveInput {
  throttle: number; // 0..1
  brake: number;    // 0..1 (brake, or reverse when stopped)
  steer: number;    // -1 (right/D) .. +1 (left/A)
  handbrake: boolean;
}

export interface TruckTelemetry {
  speed: number;          // m/s signed
  speedKmh: number;
  rpm: number;
  gear: string;
  steeringAngle: number;  // rad, visual front wheel
  heading: number;        // yaw tractor
  trailerHeading: number;
  x: number; z: number;
  trailerX: number; trailerZ: number;
  offroad: boolean;
  wrongWay: boolean;
  jackknife: number;      // rad between tractor and trailer
  hitSomething: boolean;  // this step
  knockedCone: boolean;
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
export class Truck {
  scene: Scene;
  // tractor state: origin at rear tandem axle midpoint, ground level
  x = 0; z = 0; yaw = 0; speed = 0;
  // trailer state: axle midpoint
  trailerX = 0; trailerZ = 0; trailerYaw = 0; trailerSpeed = 0;
  wheelbase = 3.9;          // front axle to rear tandem midpoint
  kingpinToTrailerAxle = 7.4;
  hitchAheadOfRearAxle = 0.5; // fifth wheel ahead of tractor origin
  steerAngle = 0;
  wheelSpin = 0; trailerWheelSpin = 0;
  offroad = false; wrongWay = false;
  hitSomething = false; knockedConeFlag = false;
  private accelSmoothed = 0;

  tractorRoot!: TransformNode;
  trailerRoot!: TransformNode;
  cabGroup!: TransformNode;
  private frontWheelPivots: TransformNode[] = [];
  private wheelSpinners: TransformNode[] = [];
  private trailerSpinners: TransformNode[] = [];
  private bodyRollNode!: TransformNode;
  private steeringPivot!: TransformNode;
  private cabInterior!: TransformNode;
  private steeringSpin!: TransformNode;

  constructor(scene: Scene) {
    this.scene = scene;
    this.buildTractor();
    this.buildTrailer();
  }

  private buildTractor() {
    const scene = this.scene;
    const root = new TransformNode("tractor", scene);
    this.tractorRoot = root;
    const roll = new TransformNode("tractorBodyRoll", scene);
    roll.parent = root;
    this.bodyRollNode = roll;

    // --- Tractor visual remodel (v2 realism pass) ---
    // Overall (visual): length 7.47 m (bumper z4.62 to rear underrun z-2.85),
    // cab width 2.5 m, cab roof 3.53 m, deflector top ~4.05 m (trailer roof
    // 3.88 m). Physics constants (wheelbase 3.9, hitch, axles) unchanged:
    // the cab front is stretched forward so the steer axle sits 0.72 m
    // behind the bumper, as on a short-wheelbase COE 4x2
    // class, WB 3.9 m). Fictional 榮聯貨運 fleet livery: ivory white cab,
    // deep-green lower band/stripe, door lettering. No real badges.
    const cabPaint = solidMaterial(scene, "cabPaint", "#e9e6dd");
    cabPaint.specularColor = new Color3(0.38, 0.38, 0.36);
    const greenMat = solidMaterial(scene, "cabGreen", "#0b6b3a");
    greenMat.specularColor = new Color3(0.3, 0.34, 0.3);
    const steelMat = solidMaterial(scene, "bumperSteel", "#767e86");
    steelMat.specularColor = new Color3(0.65, 0.68, 0.7);
    const darkMat = solidMaterial(scene, "chassisMat", "#2b2e33");
    const chromeMat = solidMaterial(scene, "chromeMat", "#b9c0c6");
    chromeMat.specularColor = new Color3(0.7, 0.7, 0.7);
    const glassMat = solidMaterial(scene, "cabGlass", "#3d556b");
    glassMat.specularColor = new Color3(0.6, 0.75, 0.85);
    const trimMat = solidMaterial(scene, "cabTrimMat", "#22252a");
    const aluMatT = solidMaterial(scene, "cabAluMat", "#aab2b8");
    aluMatT.specularColor = new Color3(0.5, 0.52, 0.55);
    const amberMat = solidMaterial(scene, "amberMat", "#e08a1e", { emissive: "#6b3a04" });
    const redLightMat = solidMaterial(scene, "redLightMat", "#c0392b", { emissive: "#5c0d06" });
    const plateMat = shopSignMaterial(scene, "truckPlateMat", "AW·2688", "#eef0ea", "#1c2430");
    // door fleet lettering on an ivory decal plate (matches cab paint)
    const doorLogoMat = (() => {
      const tex = new DynamicTexture("doorLogo", { width: 512, height: 224 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#e9e6dd"; c.fillRect(0, 0, 512, 224);
      c.fillStyle = "#0b6b3a"; c.textAlign = "center";
      c.font = 'bold 96px "Noto Sans TC","Microsoft JhengHei",sans-serif';
      c.fillText("榮聯貨運", 256, 104);
      c.font = "bold 44px sans-serif"; c.fillStyle = "#2b2e33";
      c.fillText("RONGLIAN FREIGHT", 256, 172);
      c.font = "34px sans-serif"; c.fillStyle = "#5a6068";
      c.fillText("東海岸冷鏈運輸", 256, 210);
      tex.update();
      const m = new StandardMaterial("doorLogoMat", scene);
      m.diffuseTexture = tex; m.specularColor = new Color3(0.25, 0.25, 0.25);
      return m;
    })();
    const B = (name: string, w: number, h: number, d: number, mat: any, x: number, y: number, z: number, parent: TransformNode, rx = 0, ry = 0, rz = 0) => {
      const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.parent = parent; m.receiveShadows = true;
      return m;
    };

    const cab = new TransformNode("cabGroup", scene);
    cab.parent = roll;
    this.cabGroup = cab;

    // chassis rails + crossmembers (visible between tanks and wheels)
    const chassis = MeshBuilder.CreateBox("chassis", { width: 1.9, height: 0.55, depth: 6.6 }, scene);
    chassis.material = darkMat; chassis.position.set(0, 0.95, 0.1); chassis.parent = roll; chassis.receiveShadows = true;
    for (const sx of [-1, 1]) B("chassisRail", 0.26, 0.5, 6.4, darkMat, sx * 0.55, 0.95, 0.1, roll);
    for (const cz of [2.6, 1.1, -0.6, -2.2]) B("chassisCross", 1.35, 0.2, 0.24, darkMat, 0, 0.98, cz, roll);
    B("rearUnderrun", 2.2, 0.2, 0.12, darkMat, 0, 0.62, -2.85, roll);

    // cab body: front face z4.45 (0.55 ahead of steer axle z3.9, bumper to
    // 4.62), back z1.4, roof 3.53. Lower band in fleet green.
    const cabBody = MeshBuilder.CreateBox("cabBody", { width: 2.5, height: 2.3, depth: 3.05 }, scene);
    cabBody.material = cabPaint; cabBody.position.set(0, 2.38, 2.92); cabBody.parent = cab; cabBody.receiveShadows = true;
    const cabLower = MeshBuilder.CreateBox("cabLower", { width: 2.5, height: 0.95, depth: 2.6 }, scene);
    cabLower.material = greenMat; cabLower.position.set(0, 1.32, 3.15); cabLower.parent = cab;
    B("cabRoofCap", 2.54, 0.18, 3.1, greenMat, 0, 3.58, 2.92, cab);
    for (const sx of [-1, 1]) {
      // angled corner pillars give the flat COE face a bevelled edge
      B("cabCornerPillar", 0.18, 2.3, 0.5, cabPaint, sx * 1.22, 2.38, 4.38, cab, 0, -sx * 0.5, 0);
      // green side stripe + lower skirt
      B("cabSideStripe", 0.05, 0.24, 2.95, greenMat, sx * 1.26, 1.86, 2.92, cab);
      B("cabSkirt", 0.06, 0.7, 2.2, greenMat, sx * 1.26, 1.15, 2.6, cab);
      // front fender flare over the steer wheel (wheel at z3.9, x+-1.04)
      B("frontFenderFlare", 0.3, 0.16, 1.55, greenMat, sx * 1.22, 1.22, 3.9, cab);
      B("frontFenderSide", 0.07, 0.42, 1.55, cabPaint, sx * 1.37, 1.02, 3.9, cab);
    }
    // windshield: large, near-vertical, framed, centre pillar, parked wipers
    const windshieldFrame = MeshBuilder.CreateBox("windshieldFrame", { width: 2.32, height: 1.34, depth: 0.06 }, scene);
    windshieldFrame.material = trimMat; windshieldFrame.position.set(0, 2.95, 4.46); windshieldFrame.parent = cab;
    const windshield = MeshBuilder.CreateBox("windshield", { width: 2.2, height: 1.22, depth: 0.08 }, scene);
    windshield.material = glassMat; windshield.position.set(0, 2.95, 4.49); windshield.parent = cab;
    B("windshieldPillar", 0.09, 1.22, 0.05, trimMat, 0, 2.95, 4.54, cab);
    for (const sx of [-1, 1]) {
      B("wiperBlade", 0.05, 0.82, 0.04, trimMat, sx * 0.55, 2.62, 4.56, cab, 0, 0, sx * 0.6);
      B("wiperArm", 0.04, 0.42, 0.03, chromeMat, sx * 0.36, 2.48, 4.56, cab, 0, 0, sx * 0.9);
    }
    // face band below windshield (green, fleet two-tone)
    B("cabFaceBand", 2.34, 0.3, 0.06, greenMat, 0, 2.24, 4.47, cab);
    // doors with seam backing, handles, fleet lettering, framed windows,
    // COE corner window, mirrors on arms, access steps, grab rail
    for (const sx of [-1, 1]) {
      B("doorSeam", 0.04, 2.0, 1.6, trimMat, sx * 1.255, 2.05, 3.55, cab);
      B("cabDoor", 0.06, 1.9, 1.5, cabPaint, sx * 1.28, 2.05, 3.55, cab);
      B("doorHandle", 0.07, 0.09, 0.34, chromeMat, sx * 1.34, 2.48, 2.98, cab);
      const logo = MeshBuilder.CreatePlane("doorLogo", { width: 1.2, height: 0.52 }, scene);
      logo.material = doorLogoMat;
      logo.position.set(sx * 1.32, 2.02, 3.62);
      logo.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      logo.parent = cab;
      B("sideWindowFrame", 0.06, 1.08, 1.52, trimMat, sx * 1.28, 3.02, 3.6, cab);
      const win = MeshBuilder.CreateBox("sideWindow", { width: 0.06, height: 0.94, depth: 1.4 }, scene);
      win.material = glassMat; win.position.set(sx * 1.31, 3.0, 3.6); win.parent = cab;
      B("sideWindowSplit", 0.05, 0.94, 0.07, trimMat, sx * 1.33, 3.0, 3.98, cab);
      // COE corner window wrapping the A-pillar
      B("cornerWindow", 0.34, 0.8, 0.05, glassMat, sx * 1.24, 3.02, 4.42, cab, 0, -sx * 0.62, 0);
      // mirror assembly: arm from top corner, drop rod, main + wide mirrors
      B("mirrorArm", 0.5, 0.07, 0.07, darkMat, sx * 1.42, 3.5, 4.28, cab, 0, 0, sx * 0.18);
      const dropArm = MeshBuilder.CreateCylinder("mirrorDropArm", { diameter: 0.06, height: 0.75, tessellation: 8 }, scene);
      dropArm.material = darkMat; dropArm.position.set(sx * 1.62, 3.2, 4.28); dropArm.parent = cab;
      B("mirrorHousing", 0.36, 0.62, 0.1, trimMat, sx * 1.62, 3.08, 4.28, cab);
      B("mirrorGlass", 0.31, 0.55, 0.03, chromeMat, sx * 1.62, 3.1, 4.22, cab);
      B("mirrorWideHousing", 0.34, 0.24, 0.09, trimMat, sx * 1.62, 2.66, 4.28, cab);
      B("mirrorWideGlass", 0.29, 0.19, 0.03, chromeMat, sx * 1.62, 2.66, 4.22, cab);
      // access steps below the door (two treads + dark tops)
      B("cabStep", 0.5, 0.11, 0.9, aluMatT, sx * 1.33, 0.95, 3.6, cab);
      B("cabStepTread", 0.46, 0.05, 0.84, trimMat, sx * 1.33, 1.02, 3.6, cab);
      B("cabStepLow", 0.46, 0.1, 0.8, aluMatT, sx * 1.36, 0.58, 3.6, cab);
      // grab rail at the door rear edge
      const grab = MeshBuilder.CreateCylinder("grabRail", { diameter: 0.06, height: 1.9, tessellation: 8 }, scene);
      grab.material = chromeMat; grab.position.set(sx * 1.3, 2.25, 2.72); grab.parent = cab;
    }
    // front blind-spot mirror (passenger side = local -X, vehicle right),
    // on a short arm above the windshield corner, tilted down-forward
    B("blindSpotArm", 0.42, 0.06, 0.06, darkMat, -1.32, 3.66, 4.5, cab, 0, 0, 0.25);
    B("blindSpotMirror", 0.32, 0.2, 0.07, trimMat, -1.5, 3.62, 4.56, cab, -0.55, 0, 0);
    B("blindSpotGlass", 0.27, 0.15, 0.03, chromeMat, -1.5, 3.66, 4.6, cab, -0.55, 0, 0);
    // grille: wide dark band (FUSO style) with chrome slats + green badge
    const grille = MeshBuilder.CreateBox("grille", { width: 1.72, height: 0.66, depth: 0.1 }, scene);
    grille.material = trimMat; grille.position.set(0, 1.66, 4.47); grille.parent = cab;
    for (let gi = 0; gi < 3; gi++) B("grilleSlat", 1.56, 0.09, 0.05, chromeMat, 0, 1.48 + gi * 0.18, 4.53, cab);
    B("grilleBadge", 0.4, 0.24, 0.06, greenMat, 0, 1.66, 4.54, cab);
    // segmented LED headlight clusters with DRL + indicator + projector lenses
    const headMat = solidMaterial(scene, "headlightMat", "#ffe9a8", { emissive: "#9a7d24" });
    const drlMat = solidMaterial(scene, "drlMat", "#f4f8ff", { emissive: "#8fa8bf" });
    for (const sx of [-0.92, 0.92]) {
      B("headlightHousing", 0.7, 0.46, 0.1, trimMat, sx, 1.95, 4.47, cab);
      for (const [lx, ld] of [[-0.17, 0.21], [0.14, 0.15]] as [number, number][]) {
        const lens = MeshBuilder.CreateCylinder("headlightLens", { diameter: ld, height: 0.07, tessellation: 12 }, scene);
        lens.material = headMat; lens.rotation.x = Math.PI / 2;
        lens.position.set(sx + lx, 1.93, 4.53); lens.parent = cab;
      }
      B("drlStrip", 0.66, 0.08, 0.05, drlMat, sx, 2.18, 4.52, cab);
      B("indicator", 0.66, 0.11, 0.06, amberMat, sx, 1.74, 4.51, cab);
    }
    // steel bumper with top step pad, corner caps, plate recess + plate
    const bumper = MeshBuilder.CreateBox("bumper", { width: 2.52, height: 0.42, depth: 0.28 }, scene);
    bumper.material = steelMat; bumper.position.set(0, 0.98, 4.5); bumper.parent = cab;
    B("bumperStepPad", 2.1, 0.07, 0.32, trimMat, 0, 1.22, 4.5, cab);
    for (const sx of [-1, 1]) B("bumperCorner", 0.36, 0.4, 0.32, steelMat, sx * 1.3, 0.98, 4.42, cab, 0, sx * 0.5, 0);
    B("plateRecess", 0.88, 0.32, 0.04, trimMat, 0, 0.98, 4.65, cab);
    const plate = MeshBuilder.CreatePlane("frontPlate", { width: 0.72, height: 0.24 }, scene);
    plate.material = plateMat; plate.position.set(0, 0.98, 4.68); plate.rotation.y = Math.PI; plate.parent = cab;
    // sun visor (green) with amber marker lamps beneath its front edge
    const visor = MeshBuilder.CreateBox("sunVisor", { width: 2.35, height: 0.07, depth: 0.52 }, scene);
    visor.material = greenMat; visor.position.set(0, 3.66, 4.66); visor.rotation.x = -0.16; visor.parent = cab;
    for (let i = -2; i <= 2; i++) B("visorLight", 0.15, 0.07, 0.05, amberMat, i * 0.45, 3.6, 4.9, cab);
    for (let i = -2; i <= 2; i++) B("roofMarker", 0.16, 0.09, 0.07, amberMat, i * 0.45, 3.64, 4.48, cab);
    // sleeper pod behind the cab (white, green storage door, framed window)
    const sleeper = MeshBuilder.CreateBox("sleeper", { width: 2.3, height: 2.35, depth: 1.15 }, scene);
    sleeper.material = cabPaint; sleeper.position.set(0, 2.35, 0.72); sleeper.parent = cab; sleeper.receiveShadows = true;
    for (const sx of [-1, 1]) {
      B("sleeperWindowFrame", 0.06, 0.66, 0.82, trimMat, sx * 1.16, 2.9, 0.72, cab);
      const slit = MeshBuilder.CreateBox("sleeperWindow", { width: 0.06, height: 0.55, depth: 0.7 }, scene);
      slit.material = glassMat; slit.position.set(sx * 1.19, 2.9, 0.72); slit.parent = cab;
      B("sleeperSeam", 0.05, 2.1, 0.08, greenMat, sx * 1.17, 2.2, 1.22, cab);
      B("sleeperStorageDoor", 0.05, 0.9, 0.8, greenMat, sx * 1.17, 1.75, 0.72, cab);
      B("sleeperStripe", 0.05, 0.24, 1.1, greenMat, sx * 1.17, 1.86, 0.72, cab);
    }
    for (let vi = 0; vi < 3; vi++) B("sleeperVent", 1.3, 0.13, 0.06, trimMat, 0, 2.55 + vi * 0.24, 0.12, cab);
    // roof air deflector: three curved panels matched to trailer roof
    // (3.88 m) instead of the oversized slab (was 5.13 m top); top ~4.05 m
    B("roofDeflectorLow", 2.32, 0.55, 0.1, cabPaint, 0, 3.7, 1.8, cab, 0.14);
    B("roofDeflectorMid", 2.32, 0.5, 0.1, cabPaint, 0, 3.86, 1.68, cab, 0.32);
    B("roofDeflectorTop", 2.32, 0.45, 0.1, cabPaint, 0, 3.98, 1.56, cab, 0.5);
    const deflectorEdge = MeshBuilder.CreateBox("roofDeflectorEdge", { width: 2.36, height: 0.1, depth: 0.12 }, scene);
    deflectorEdge.material = greenMat; deflectorEdge.position.set(0, 4.06, 1.45); deflectorEdge.rotation.x = 0.55; deflectorEdge.parent = cab;
    for (const sx of [-1, 1]) {
      B("roofDeflectorStrut", 0.09, 0.7, 0.09, darkMat, sx * 0.95, 3.68, 1.3, cab, 0.3);
      B("roofDeflectorCheek", 0.06, 0.85, 0.5, cabPaint, sx * 1.15, 3.85, 1.68, cab, 0.32);
      // cab side deflectors (gap seals behind the sleeper corners)
      B("cabSideDeflector", 0.05, 1.5, 0.42, cabPaint, sx * 1.22, 2.5, 0.28, cab, 0, sx * 0.22, 0);
    }
    // --- cab interior (visible only in cab camera; cabGroup is hidden
    // then, this group is parented to roll so it stays). LHD: driver seat
    // on local +X (vehicle left), wheel centred on it. ---
    const interior = new TransformNode("cabInterior", scene);
    interior.parent = roll;
    interior.setEnabled(false); // enabled by setCabVisible(false) in cab cam
    this.cabInterior = interior;
    const dashMat = solidMaterial(scene, "dashMat", "#31353b");
    const seatMat = solidMaterial(scene, "seatMat", "#3d4a63");
    B("dashPanel", 2.3, 0.55, 0.5, dashMat, 0, 2.62, 4.12, interior);
    B("dashCluster", 0.62, 0.3, 0.08, trimMat, 0.62, 2.78, 3.95, interior, -0.35);
    B("dashCentre", 0.7, 0.34, 0.06, trimMat, 0.05, 2.7, 3.92, interior, -0.2);
    for (const sx of [0.62, -0.62]) {
      B("seatBase", 0.62, 0.22, 0.6, seatMat, sx, 1.95, 2.85, interior);
      B("seatBack", 0.62, 1.05, 0.18, seatMat, sx, 2.55, 2.52, interior, -0.12);
      B("seatBasePedestal", 0.4, 0.8, 0.4, darkMat, sx, 1.5, 2.85, interior);
    }
    const wheelPivot = new TransformNode("steeringPivot", scene);
    wheelPivot.position.set(0.62, 2.72, 3.78); wheelPivot.rotation.x = -0.5; wheelPivot.parent = interior;
    const wheelSpinNode = new TransformNode("steeringSpin", scene);
    wheelSpinNode.parent = wheelPivot;
    const steerWheel = MeshBuilder.CreateTorus("steeringWheel", { diameter: 0.52, thickness: 0.05, tessellation: 16 }, scene);
    steerWheel.material = trimMat; steerWheel.rotation.x = Math.PI / 2; steerWheel.parent = wheelSpinNode;
    B("steeringSpoke", 0.48, 0.06, 0.04, trimMat, 0, 0, 0.02, wheelSpinNode);
    this.steeringSpin = wheelSpinNode;
    const steerCol = MeshBuilder.CreateCylinder("steeringColumn", { diameter: 0.09, height: 0.55, tessellation: 8 }, scene);
    steerCol.material = darkMat; steerCol.rotation.x = Math.PI / 2 - 0.5;
    steerCol.position.set(0.62, 2.62, 4.02); steerCol.parent = interior;
    this.steeringPivot = wheelPivot;
    // chassis equipment between cab and rear wheels: catwalk plate behind
    // the sleeper over the fifth-wheel area, battery/AdBlue boxes, air
    // tanks, spare wheel under the frame, side guards under the tanks
    B("catwalkPlate", 2.0, 0.07, 1.5, trimMat, 0, 1.04, 1.1, roll);
    const airTank = MeshBuilder.CreateCylinder("airTank", { diameter: 0.36, height: 1.25, tessellation: 10 }, scene);
    airTank.material = darkMat; airTank.rotation.z = Math.PI / 2; airTank.position.set(0, 0.78, -0.35); airTank.parent = roll;
    const airTank2 = MeshBuilder.CreateCylinder("airTank2", { diameter: 0.3, height: 1.0, tessellation: 10 }, scene);
    airTank2.material = darkMat; airTank2.rotation.z = Math.PI / 2; airTank2.position.set(0, 0.75, -1.45); airTank2.parent = roll;
    const spare = MeshBuilder.CreateCylinder("spareWheelTractor", { diameter: 1.02, height: 0.3, tessellation: 14 }, scene);
    spare.material = darkMat; spare.position.set(0, 0.58, -2.05); spare.parent = roll;
    for (const sx of [-1, 1]) {
      B("batteryBox", 0.5, 0.45, 0.72, darkMat, sx * 1.08, 0.85, 2.35, roll);
      B("sideGuardTractor", 0.07, 0.3, 2.4, aluMatT, sx * 1.3, 0.58, 0.9, roll);
      for (const gz of [0.0, 1.8]) B("sideGuardPostT", 0.07, 0.42, 0.07, darkMat, sx * 1.28, 0.78, gz, roll);
      B("sideMarker", 0.06, 0.09, 0.18, amberMat, sx * 1.34, 0.58, 2.2, roll);
    }
    // exhaust stack behind cab (vehicle right, local -X): DPF/muffler can
    // at the base, heat shield, clamp rings, angled tip
    const dpf = MeshBuilder.CreateCylinder("dpfCan", { diameter: 0.36, height: 0.95, tessellation: 12 }, scene);
    dpf.material = aluMatT; dpf.position.set(-1.38, 1.25, 0.98); dpf.parent = roll;
    const stack = MeshBuilder.CreateCylinder("exhaust", { diameter: 0.2, height: 2.9, tessellation: 10 }, scene);
    stack.material = chromeMat; stack.position.set(-1.38, 2.9, 0.98); stack.parent = roll;
    const shield = MeshBuilder.CreateCylinder("exhaustShield", { diameter: 0.28, height: 1.5, tessellation: 10 }, scene);
    shield.material = solidMaterial(scene, "heatShieldMat", "#8b9297"); shield.position.set(-1.38, 2.45, 0.98); shield.parent = roll;
    for (const ry of [1.85, 2.6, 3.35]) {
      const clampRing = MeshBuilder.CreateCylinder("exhaustClamp", { diameter: 0.25, height: 0.09, tessellation: 10 }, scene);
      clampRing.material = darkMat; clampRing.position.set(-1.38, ry, 0.98); clampRing.parent = roll;
    }
    const stackTip = MeshBuilder.CreateCylinder("exhaustTip", { diameter: 0.18, height: 0.5, tessellation: 10 }, scene);
    stackTip.material = chromeMat; stackTip.rotation.x = -0.55; stackTip.position.set(-1.38, 4.42, 1.08); stackTip.parent = roll;
    // fuel tanks (aluminium, end caps, straps, filler) both sides
    for (const sx of [-1, 1]) {
      const tank = MeshBuilder.CreateCylinder("fuelTank", { diameter: 0.62, height: 2.2, tessellation: 14 }, scene);
      tank.material = chromeMat; tank.rotation.x = Math.PI / 2;
      tank.position.set(sx * 1.0, 0.95, 0.85); tank.parent = roll;
      for (const ez of [-0.25, 1.95]) {
        const capEnd = MeshBuilder.CreateSphere("fuelTankCap", { diameter: 0.62, segments: 10 }, scene);
        capEnd.material = chromeMat; capEnd.scaling.z = 0.35; capEnd.position.set(sx * 1.0, 0.95, ez); capEnd.parent = roll;
      }
      for (const sz of [0.25, 1.45]) {
        const strap = MeshBuilder.CreateCylinder("fuelTankStrap", { diameter: 0.66, height: 0.11, tessellation: 14 }, scene);
        strap.material = darkMat; strap.rotation.x = Math.PI / 2; strap.position.set(sx * 1.0, 0.95, sz); strap.parent = roll;
      }
      const filler = MeshBuilder.CreateCylinder("fuelFiller", { diameter: 0.14, height: 0.16, tessellation: 8 }, scene);
      filler.material = darkMat; filler.position.set(sx * 1.0, 1.3, 1.6); filler.parent = roll;
    }
    // fifth wheel plate + pivot + release handle (hitch point unchanged)
    const fifth = MeshBuilder.CreateCylinder("fifthWheel", { diameter: 1.5, height: 0.18, tessellation: 16 }, scene);
    fifth.material = darkMat; fifth.position.set(0, 1.28, this.hitchAheadOfRearAxle); fifth.parent = roll;
    B("fifthPivot", 0.7, 0.22, 0.5, darkMat, 0, 1.12, this.hitchAheadOfRearAxle - 0.55, roll);
    B("fifthHandle", 0.08, 0.08, 0.75, chromeMat, 0.95, 1.22, this.hitchAheadOfRearAxle - 0.2, roll, 0, 0.5, 0);
    // rear mudguards, mudflaps and segmented tail-light clusters
    const mudMat = solidMaterial(scene, "mudguardMat", "#3a3d40");
    for (const sx of [-1, 1]) {
      const mud = MeshBuilder.CreateBox("mudguard", { width: 0.55, height: 0.1, depth: 3.2 }, scene);
      mud.material = mudMat; mud.position.set(sx * 1.07, 1.14, -1.4); mud.parent = roll;
      B("mudflap", 0.6, 0.6, 0.07, trimMat, sx * 1.1, 0.52, -2.82, roll);
      B("mudflapStripe", 0.46, 0.12, 0.03, redLightMat, sx * 1.1, 0.68, -2.87, roll);
      B("tailHousing", 0.52, 0.24, 0.1, trimMat, sx * 0.92, 0.98, -2.78, roll);
      B("tailLight", 0.2, 0.16, 0.05, redLightMat, sx * 0.92 - 0.13, 0.98, -2.84, roll);
      B("tailAmber", 0.13, 0.16, 0.05, amberMat, sx * 0.92 + 0.07, 0.98, -2.84, roll);
      B("tailClear", 0.1, 0.16, 0.05, drlMat, sx * 0.92 + 0.19, 0.98, -2.84, roll);
    }

    // wheels: 1.08 m tyres (315/80R22.5 class), track tucked to cab width
    const tyreMat = solidMaterial(scene, "tyreMat", "#16161a");
    const hubMat = solidMaterial(scene, "hubMat", "#9aa2a8");
    const makeWheel = (parent: TransformNode, x: number, y: number, z: number, steered: boolean) => {
      const pivot = new TransformNode("wheelPivot", scene);
      pivot.position.set(x, y, z); pivot.parent = parent;
      const spin = new TransformNode("wheelSpin", scene);
      spin.parent = pivot;
      const tyre = MeshBuilder.CreateCylinder("tyre", { diameter: 1.08, height: 0.4, tessellation: 18 }, scene);
      tyre.material = tyreMat; tyre.rotation.z = Math.PI / 2; tyre.parent = spin; tyre.receiveShadows = true;
      const shoulder = MeshBuilder.CreateTorus("tyreShoulder", { diameter: 1.0, thickness: 0.18, tessellation: 18 }, scene);
      shoulder.material = tyreMat; shoulder.rotation.z = Math.PI / 2; shoulder.parent = spin;
      const hub = MeshBuilder.CreateCylinder("hub", { diameter: 0.6, height: 0.42, tessellation: 14 }, scene);
      hub.material = hubMat; hub.rotation.z = Math.PI / 2; hub.parent = spin;
      const side = x < 0 ? -1 : 1;
      const hubCap = MeshBuilder.CreateCylinder("hubCap", { diameter: 0.3, height: 0.12, tessellation: 12 }, scene);
      hubCap.material = hubMat; hubCap.rotation.z = Math.PI / 2; hubCap.position.x = side * 0.23; hubCap.parent = spin;
      if (steered) this.frontWheelPivots.push(pivot);
      this.wheelSpinners.push(spin);
      return pivot;
    };
    makeWheel(root, -1.04, 0.54, this.wheelbase, true);
    makeWheel(root, 1.04, 0.54, this.wheelbase, true);
    makeWheel(root, -1.06, 0.54, -0.75, false);
    makeWheel(root, 1.06, 0.54, -0.75, false);
    makeWheel(root, -1.06, 0.54, -2.05, false);
    makeWheel(root, 1.06, 0.54, -2.05, false);
  }

  private buildTrailer() {
    const scene = this.scene;
    const root = new TransformNode("trailer", scene);
    this.trailerRoot = root;
    const sideMat = trailerSideMaterial(scene);
    const plainMat = solidMaterial(scene, "trailerPlain", "#e8e4da");
    const darkMat = solidMaterial(scene, "trailerDark", "#2b2e33");
    const redMat = solidMaterial(scene, "trailerRed", "#c0392b", { emissive: "#4d0d06" });

    // box: front overhang +0.9 ahead of kingpin, rear at -10.2 (11.1 m
    // box, 40 ft-class; physics kingpin->axle reference stays 7.4)
    const boxMats: StandardMaterial[] = [];
    // Babylon box material assignment per face is complex; use side texture on a slightly larger thin panel approach:
    const box = MeshBuilder.CreateBox("trailerBox", { width: 2.6, height: 2.85, depth: 11.1 }, scene);
    box.material = plainMat; box.position.set(0, 2.35, -4.65); box.parent = root; box.receiveShadows = true;
    for (const sx of [-1, 1]) {
      const panel = MeshBuilder.CreatePlane("trailerPanel", { width: 11.0, height: 2.8 }, scene);
      panel.material = sideMat;
      panel.position.set(sx * 1.32, 2.35, -4.65);
      panel.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      panel.parent = root;
    }
    const roof = MeshBuilder.CreateBox("trailerRoof", { width: 2.65, height: 0.12, depth: 11.15 }, scene);
    roof.material = plainMat; roof.position.set(0, 3.82, -4.65); roof.parent = root;
    // detailed rear doors: two panels, hinges, vertical lock rods, chevron conspicuity strip
    const aluMat = solidMaterial(scene, "trailerAluMat", "#b9bfc4");
    aluMat.specularColor = new Color3(0.5, 0.5, 0.5);
    const plateMatT = shopSignMaterial(scene, "trailerPlateMat", "AW·2688", "#eef0ea", "#1c2430");
    const TB = (name: string, w: number, h: number, d: number, mat: any, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.parent = root; m.receiveShadows = true;
      return m;
    };
    for (const sx of [-1, 1]) {
      TB("trailerRearDoor", 1.18, 2.6, 0.09, plainMat, sx * 0.6, 2.35, -10.22);
      for (let hi = 0; hi < 3; hi++) TB("rearDoorHinge", 0.1, 0.22, 0.06, darkMat, sx * 1.22, 1.5 + hi * 0.85, -10.28);
      const rod = MeshBuilder.CreateCylinder("rearLockRod", { diameter: 0.06, height: 2.4, tessellation: 8 }, scene);
      rod.material = aluMat; rod.position.set(sx * 0.16, 2.35, -10.31); rod.parent = root;
      TB("rearLockHandle", 0.2, 0.07, 0.07, darkMat, sx * 0.16, 1.65, -10.35);
      // corner posts
      TB("trailerCornerPost", 0.15, 2.85, 0.15, aluMat, sx * 1.28, 2.35, -10.18);
      TB("trailerFrontPost", 0.15, 2.85, 0.15, aluMat, sx * 1.28, 2.35, 0.88);
    }
    TB("rearDoorSeam", 0.05, 2.6, 0.05, darkMat, 0, 2.35, -10.28);
    const rearSign = MeshBuilder.CreatePlane("trailerRearSign", { width: 2.0, height: 1.0 }, scene);
    rearSign.material = shopSignMaterial(scene, "trailerRearSignMat", "榮聯貨運", "#b03a2e");
    rearSign.position.set(0, 3.05, -10.29); rearSign.rotation.y = 0; rearSign.parent = root;
    const rearStripe = MeshBuilder.CreateBox("trailerRearStripe", { width: 2.4, height: 0.3, depth: 0.06 }, scene);
    rearStripe.material = redMat; rearStripe.position.set(0, 1.32, -10.29); rearStripe.parent = root;
    // reflective chevrons on the lower doors
    for (let ci = 0; ci < 4; ci++) {
      const cx = -0.9 + ci * 0.6;
      TB("rearChevron", 0.34, 0.13, 0.04, ci % 2 ? plainMat : redMat, cx, 1.75, -10.29, 0, 0, ci % 2 ? 0.6 : -0.6);
    }
    const rearPlate = MeshBuilder.CreatePlane("trailerRearPlate", { width: 0.66, height: 0.22 }, scene);
    rearPlate.material = plateMatT; rearPlate.position.set(0, 0.98, -10.3); rearPlate.rotation.y = 0; rearPlate.parent = root;
    // underrun bar + supports
    TB("rearUnderrunBar", 2.4, 0.18, 0.1, darkMat, 0, 0.55, -10.22);
    for (const sx of [-0.8, 0.8]) TB("underrunSupport", 0.1, 0.55, 0.1, darkMat, sx, 0.72, -9.95, 0.5);
    // segmented tail-light clusters
    for (const sx of [-1, 1]) {
      TB("trailerTailHousing", 0.55, 0.24, 0.1, darkMat, sx * 1.02, 1.12, -10.26);
      TB("trailerTail", 0.22, 0.16, 0.05, redMat, sx * 1.02 - 0.13, 1.12, -10.32);
      TB("trailerTailAmber", 0.14, 0.16, 0.05, solidMaterial(scene, "trailerAmberMat", "#e08a1e", { emissive: "#6b3a04" }), sx * 1.02 + 0.06, 1.12, -10.32);
    }
    // rubbing rails + roof bows + front bulkhead ribs
    for (const sx of [-1, 1]) {
      TB("trailerRubRailTop", 0.07, 0.14, 11.0, aluMat, sx * 1.33, 3.6, -4.65);
      TB("trailerRubRailLow", 0.07, 0.16, 11.0, aluMat, sx * 1.33, 1.08, -4.65);
      // side guards between landing gear and wheels
      TB("sideGuard", 0.08, 0.34, 5.2, aluMat, sx * 1.3, 0.72, -3.4);
      for (const gz of [-1.2, -3.4, -5.6]) TB("sideGuardPost", 0.08, 0.5, 0.08, darkMat, sx * 1.28, 0.85, gz);
      // mudflaps behind the tandem wheels
      TB("trailerMudflap", 0.68, 0.62, 0.07, darkMat, sx * 1.12, 0.5, -9.32);
      TB("trailerMudflapStripe", 0.52, 0.12, 0.03, redMat, sx * 1.12, 0.66, -9.37);
    }
    for (let bi = 0; bi < 8; bi++) TB("trailerRoofBow", 2.66, 0.06, 0.14, aluMat, 0, 3.9, -0.6 - bi * 1.5);
    for (const bx of [-0.65, 0, 0.65]) TB("frontBulkheadRib", 0.12, 2.7, 0.06, aluMat, bx, 2.35, 0.93);
    for (const sx of [-1, 1]) {
      const tail = MeshBuilder.CreateBox("trailerTail", { width: 0.42, height: 0.2, depth: 0.08 }, scene);
      tail.material = redMat; tail.position.set(sx * 1.0, 1.15, -10.28); tail.parent = root;
      const mud = MeshBuilder.CreateBox("trailerMud", { width: 0.6, height: 0.08, depth: 3.6 }, scene);
      mud.material = darkMat; mud.position.set(sx * 1.1, 1.08, -7.35); mud.parent = root;
    }
    // landing gear + kingpin plate underside
    const frame = MeshBuilder.CreateBox("trailerFrame", { width: 2.0, height: 0.35, depth: 10.8 }, scene);
    frame.material = darkMat; frame.position.set(0, 0.85, -4.65); frame.parent = root;
    for (const sx of [-0.7, 0.7]) {
      const leg = MeshBuilder.CreateBox("landingLeg", { width: 0.16, height: 0.9, depth: 0.16 }, scene);
      leg.material = darkMat; leg.position.set(sx, 0.45, -1.35); leg.parent = root;
      TB("landingInner", 0.11, 0.4, 0.11, aluMat, sx, 0.18, -1.35);
      TB("landingFoot", 0.34, 0.08, 0.34, darkMat, sx, 0.04, -1.35);
    }
    const landingShaft = MeshBuilder.CreateCylinder("landingShaft", { diameter: 0.09, height: 1.5, tessellation: 8 }, scene);
    landingShaft.material = aluMat; landingShaft.rotation.z = Math.PI / 2; landingShaft.position.set(0, 0.82, -1.35); landingShaft.parent = root;
    TB("landingGearbox", 0.3, 0.3, 0.24, darkMat, 0.85, 0.82, -1.35);
    TB("landingCrank", 0.06, 0.06, 0.4, aluMat, 1.05, 0.82, -1.1, 0, 0.6, 0);
    // kingpin plate + pin underside, spare wheel under the rear frame
    TB("kingpinPlate", 1.6, 0.1, 1.8, darkMat, 0, 0.66, 0);
    const pin = MeshBuilder.CreateCylinder("kingpin", { diameter: 0.14, height: 0.25, tessellation: 8 }, scene);
    pin.material = darkMat; pin.position.set(0, 0.55, 0); pin.parent = root;
    const spare = MeshBuilder.CreateCylinder("spareTyre", { diameter: 0.95, height: 0.28, tessellation: 14 }, scene);
    spare.material = darkMat; spare.position.set(0, 0.5, -5.2); spare.parent = root;
    // tri-axle bogie at -6.15/-7.4/-8.65 (1.25 m spacing, midpoint -7.4 =
    // the physics kingpin->axle reference)
    const tyreMat = solidMaterial(scene, "trailerTyreMat", "#16161a");
    const hubMat = solidMaterial(scene, "trailerHubMat", "#9aa2a8");
    const makeWheel = (x: number, z: number) => {
      const spin = new TransformNode("trailerWheelSpin", scene);
      spin.position.set(x, 0.54, z); spin.parent = root;
      const tyre = MeshBuilder.CreateCylinder("trailerTyre", { diameter: 1.08, height: 0.4, tessellation: 18 }, scene);
      tyre.material = tyreMat; tyre.rotation.z = Math.PI / 2; tyre.parent = spin;
      const shoulderT = MeshBuilder.CreateTorus("trailerTyreShoulder", { diameter: 1.0, thickness: 0.18, tessellation: 18 }, scene);
      shoulderT.material = tyreMat; shoulderT.rotation.z = Math.PI / 2; shoulderT.parent = spin;
      const hub = MeshBuilder.CreateCylinder("trailerHub", { diameter: 0.6, height: 0.42, tessellation: 14 }, scene);
      hub.material = hubMat; hub.rotation.z = Math.PI / 2; hub.parent = spin;
      const sideT = x < 0 ? -1 : 1;
      const hubCapT = MeshBuilder.CreateCylinder("trailerHubCap", { diameter: 0.3, height: 0.12, tessellation: 12 }, scene);
      hubCapT.material = hubMat; hubCapT.rotation.z = Math.PI / 2; hubCapT.position.x = sideT * 0.23; hubCapT.parent = spin;
      this.trailerSpinners.push(spin);
    };
    makeWheel(-1.14, -6.15); makeWheel(1.14, -6.15);
    makeWheel(-1.14, -7.4); makeWheel(1.14, -7.4);
    makeWheel(-1.14, -8.65); makeWheel(1.14, -8.65);
    void boxMats; void Color4;
  }

  setPose(x: number, z: number, yaw: number) {
    this.x = x; this.z = z; this.yaw = yaw; this.speed = 0;
    const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const hitchX = x + fwd.x * this.hitchAheadOfRearAxle;
    const hitchZ = z + fwd.z * this.hitchAheadOfRearAxle;
    this.trailerYaw = yaw;
    this.trailerX = hitchX - fwd.x * this.kingpinToTrailerAxle;
    this.trailerZ = hitchZ - fwd.z * this.kingpinToTrailerAxle;
    this.trailerSpeed = 0;
    this.steerAngle = 0;
    this.syncMeshes(0);
  }

  private hitch(): { x: number; z: number } {
    return {
      x: this.x + Math.sin(this.yaw) * this.hitchAheadOfRearAxle,
      z: this.z + Math.cos(this.yaw) * this.hitchAheadOfRearAxle,
    };
  }

  update(dt: number, input: DriveInput, opts: {
    offroad: boolean; wrongWay: boolean;
    colliders: Collider[]; cones: ConeProp[];
    onKnockCone?: (c: ConeProp, x: number, z: number) => void;
  }) {
    this.hitSomething = false; this.knockedConeFlag = false;
    this.offroad = opts.offroad; this.wrongWay = opts.wrongWay;

    // --- speed-sensitive steering ---
    const absSpeed = Math.abs(this.speed);
    const maxSteer = 0.62 / (1 + absSpeed * 0.09); // rad at front wheels (less at speed)
    const steerTarget = input.steer * maxSteer;
    // steering moves faster than it returns for a heavy-truck feel
    const rate = input.steer !== 0 ? 2.6 : 3.6;
    this.steerAngle += clamp(steerTarget - this.steerAngle, -rate * dt, rate * dt);

    // --- longitudinal: engine / brake / drag ---
    const topSpeed = opts.offroad ? 9 : 29; // m/s ≈ 104 km/h on road
    const topReverse = -7;
    let accel = 0;
    const enginePower = 3.1 * (1 - Math.max(0, this.speed) / (topSpeed + 4));
    if (input.throttle > 0) {
      if (this.speed < 0) accel -= 5.5 * input.brake + 0; // braking handled below
      accel += input.throttle * Math.max(0.35, enginePower) * (this.speed < topSpeed ? 1 : 0);
      if (this.speed >= topSpeed) accel = Math.min(accel, 0);
    }
    if (input.brake > 0) {
      if (this.speed > 0.4) accel -= 6.5 * input.brake;
      else accel -= 2.4 * input.brake; // pull away in reverse
    }
    if (input.handbrake) accel -= Math.sign(this.speed) * 7.5;
    // drag + rolling resistance (heavier offroad)
    accel -= this.speed * (opts.offroad ? 0.55 : 0.045);
    accel -= Math.sign(this.speed) * (opts.offroad ? 1.4 : 0.35);
    if (input.throttle === 0 && input.brake === 0 && Math.abs(this.speed) < 0.25) accel = -this.speed * 8;
    if (this.speed < topReverse) accel = Math.max(accel, 0, -this.speed);
    if (this.speed < topReverse) this.speed = topReverse;
    const prevSpeed = this.speed;
    this.speed += accel * dt;
    if (this.speed > topSpeed && prevSpeed <= topSpeed) this.speed = Math.min(this.speed, topSpeed + 1);
    if (Math.abs(this.speed) < 0.02 && input.throttle === 0 && input.brake === 0) this.speed = 0;
    this.accelSmoothed += (accel - this.accelSmoothed) * Math.min(1, dt * 5);

    // --- tractor bicycle model ---
    const yawRate = (this.speed / this.wheelbase) * Math.tan(this.steerAngle);
    this.yaw += yawRate * dt;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.x += fx * this.speed * dt;
    this.z += fz * this.speed * dt;

    // --- articulated trailer constraint ---
    const prevHitch = this.hitch();
    void prevHitch;
    const h = this.hitch();
    // trailer axle rolls along its own heading by the hitch motion projected on it
    let tx = this.trailerX, tz = this.trailerZ;
    const tfx = Math.sin(this.trailerYaw), tfz = Math.cos(this.trailerYaw);
    // distance hitch has moved since last step approximated via speed direction — use constraint solve:
    // desired axle = hitch - dirToAxle * L, dirToAxle from old axle to hitch, but rotate dir by hitch lateral motion
    let dirX = h.x - tx, dirZ = h.z - tz;
    const len = Math.hypot(dirX, dirZ) || 1;
    dirX /= len; dirZ /= len;
    // trailer forward speed = component of hitch velocity along trailer forward.
    // Hitch velocity approx: tractor speed along its forward (+ lateral from yaw rate at hitch offset)
    const hitchVx = fx * this.speed + Math.cos(this.yaw) * yawRate * this.hitchAheadOfRearAxle;
    const hitchVz = fz * this.speed - Math.sin(this.yaw) * yawRate * this.hitchAheadOfRearAxle;
    this.trailerSpeed = hitchVx * tfx + hitchVz * tfz;
    tx += tfx * this.trailerSpeed * dt;
    tz += tfz * this.trailerSpeed * dt;
    // re-constrain axle to exactly L behind hitch
    dirX = h.x - tx; dirZ = h.z - tz;
    const len2 = Math.hypot(dirX, dirZ) || 1;
    dirX /= len2; dirZ /= len2;
    // clamp jackknife to ~66 degrees so reversing stays recoverable
    let newTrailerYaw = Math.atan2(dirX, dirZ);
    let rel = wrapAngle(newTrailerYaw - this.yaw);
    const maxRel = 1.15;
    if (rel > maxRel || rel < -maxRel) {
      newTrailerYaw = this.yaw + clamp(rel, -maxRel, maxRel);
      dirX = Math.sin(newTrailerYaw); dirZ = Math.cos(newTrailerYaw);
    }
    this.trailerYaw = newTrailerYaw;
    this.trailerX = h.x - dirX * this.kingpinToTrailerAxle;
    this.trailerZ = h.z - dirZ * this.kingpinToTrailerAxle;

    // --- collisions (circles) ---
    this.resolveCollisions(opts.colliders, opts.cones, opts.onKnockCone);

    // --- wheel spin ---
    this.wheelSpin += (this.speed / 0.54) * dt;
    this.trailerWheelSpin += (this.trailerSpeed / 0.54) * dt;
    this.syncMeshes(dt);
  }

  private resolveCollisions(colliders: Collider[], cones: ConeProp[], onKnock?: (c: ConeProp, x: number, z: number) => void) {
    const tractorPts = this.pointsAlong(this.x, this.z, this.yaw, [3.6, 0.8, -1.8], 1.35);
    const trailerPts = this.pointsAlong(this.trailerX, this.trailerZ, this.trailerYaw, [7.4, 3.5, -1.2, -2.4], 1.45);
    let speedDamp = 1;
    const pushOut = (px: number, pz: number, r: number, c: Collider) => {
      const dx = px - c.x, dz = pz - c.z;
      const d = Math.hypot(dx, dz);
      const minD = r + c.r;
      if (d > 0.0001 && d < minD) {
        const push = minD - d;
        return { x: (dx / d) * push, z: (dz / d) * push, hit: true };
      }
      return { x: 0, z: 0, hit: false };
    };
    for (const c of colliders) {
      // broadphase
      if (Math.abs(c.x - this.x) > 30 || Math.abs(c.z - this.z) > 30) {
        if (Math.abs(c.x - this.trailerX) > 30 || Math.abs(c.z - this.trailerZ) > 30) continue;
      }
      let moved = { x: 0, z: 0 };
      for (const p of tractorPts) { const r = pushOut(p.x, p.z, p.r, c); if (r.hit) { moved.x += r.x; moved.z += r.z; } }
      if (moved.x !== 0 || moved.z !== 0) {
        const m = Math.hypot(moved.x, moved.z) || 1;
        const use = Math.max(Math.abs(moved.x), 0); void use;
        this.x += moved.x / Math.max(1, tractorPts.length * 0.5);
        this.z += moved.z / Math.max(1, tractorPts.length * 0.5);
        void m;
        speedDamp = Math.min(speedDamp, 0.35);
        this.hitSomething = true;
      }
      moved = { x: 0, z: 0 };
      for (const p of trailerPts) { const r = pushOut(p.x, p.z, p.r, c); if (r.hit) { moved.x += r.x; moved.z += r.z; } }
      if (moved.x !== 0 || moved.z !== 0) {
        this.trailerX += moved.x / Math.max(1, trailerPts.length * 0.5);
        this.trailerZ += moved.z / Math.max(1, trailerPts.length * 0.5);
        speedDamp = Math.min(speedDamp, 0.5);
        this.hitSomething = true;
      }
    }
    for (const cone of cones) {
      if (cone.knocked) continue;
      const pts = [...tractorPts, ...trailerPts];
      for (const p of pts) {
        const dx = p.x - cone.x, dz = p.z - cone.z;
        if (dx * dx + dz * dz < (p.r + 0.45) * (p.r + 0.45)) {
          cone.knocked = true; // world.knockCone also flips this; keep single source below
          cone.knocked = false;
          if (onKnock) onKnock(cone, this.x, this.z);
          else { cone.knocked = true; cone.fallDir = Math.atan2(-dx, -dz); }
          this.knockedConeFlag = true;
          speedDamp = Math.min(speedDamp, 0.85);
          break;
        }
      }
    }
    if (speedDamp < 1) {
      this.speed *= speedDamp;
      this.trailerSpeed *= speedDamp;
    }
  }

  private pointsAlong(cx: number, cz: number, yaw: number, offsets: number[], r: number) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    return offsets.map((o) => ({ x: cx + fx * o, z: cz + fz * o, r }));
  }

  private syncMeshes(_dt: number) {
    this.tractorRoot.position.set(this.x, 0.12, this.z);
    this.tractorRoot.rotation.y = this.yaw;
    // subtle body roll/pitch from accel & steering
    const rollAmt = clamp(-this.steerAngle * Math.abs(this.speed) * 0.004, -0.05, 0.05);
    const pitchAmt = clamp(this.accelSmoothed * 0.006, -0.04, 0.04);
    this.bodyRollNode.rotation.z = rollAmt;
    this.bodyRollNode.rotation.x = -pitchAmt;
    for (const p of this.frontWheelPivots) p.rotation.y = this.steerAngle;
    if (this.steeringSpin) this.steeringSpin.rotation.z = -this.steerAngle * 2.4;
    for (const s of this.wheelSpinners) s.rotation.x = this.wheelSpin;
    for (const s of this.trailerSpinners) s.rotation.x = this.trailerWheelSpin;

    const h = this.hitch();
    this.trailerRoot.position.set(h.x, 0.12, h.z);
    this.trailerRoot.rotation.y = this.trailerYaw;
    this.trailerRoot.rotation.z = clamp(-wrapAngle(this.yaw - this.trailerYaw) * Math.abs(this.trailerSpeed) * 0.002, -0.04, 0.04);
  }

  setCabVisible(v: boolean) {
    this.cabGroup.setEnabled(v);
    // interior only matters (and only costs draw calls) in cab camera
    this.cabInterior?.setEnabled(!v);
  }

  telemetry(): TruckTelemetry {
    const kmh = this.speed * 3.6;
    const absKmh = Math.abs(kmh);
    let gear = "N";
    if (this.speed < -0.3) gear = "R";
    else if (absKmh <= 12) gear = this.speed > 0.3 || absKmh > 1 ? "1" : "N";
    else if (absKmh <= 28) gear = "2";
    else if (absKmh <= 48) gear = "3";
    else if (absKmh <= 68) gear = "4";
    else if (absKmh <= 88) gear = "5";
    else gear = "6";
    const bandRanges: Record<string, [number, number]> = { "1": [0, 12], "2": [12, 28], "3": [28, 48], "4": [48, 68], "5": [68, 88], "6": [88, 110], R: [0, 25], N: [0, 1] };
    const [lo, hi] = bandRanges[gear] ?? [0, 100];
    const frac = clamp((absKmh - lo) / Math.max(1, hi - lo), 0, 1);
    const rpm = Math.round(650 + frac * 1450 + (gear === "N" ? 250 : 0));
    return {
      speed: this.speed, speedKmh: kmh, rpm, gear,
      steeringAngle: this.steerAngle, heading: this.yaw, trailerHeading: this.trailerYaw,
      x: this.x, z: this.z, trailerX: this.trailerX, trailerZ: this.trailerZ,
      offroad: this.offroad, wrongWay: this.wrongWay,
      jackknife: Math.abs(wrapAngle(this.yaw - this.trailerYaw)),
      hitSomething: this.hitSomething, knockedCone: this.knockedConeFlag,
    };
  }
}

export function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }
export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
