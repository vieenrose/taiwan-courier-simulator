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
    const cabPaint = solidMaterial(scene, "cabPaint", "#ece9e1");
    cabPaint.specularColor = new Color3(0.38, 0.38, 0.36);
    const greenMat = solidMaterial(scene, "cabGreen", "#0b6b3a");
    greenMat.specularColor = new Color3(0.3, 0.34, 0.3);
    const steelMat = solidMaterial(scene, "bumperSteel", "#767e86");
    steelMat.specularColor = new Color3(0.6, 0.63, 0.65);
    const darkMat = solidMaterial(scene, "chassisMat", "#2b2e33");
    const chromeMat = solidMaterial(scene, "chromeMat", "#bcc3c9");
    chromeMat.specularColor = new Color3(0.7, 0.7, 0.7);
    const aluMatT = solidMaterial(scene, "cabAluMat", "#aab2b8");
    aluMatT.specularColor = new Color3(0.5, 0.52, 0.55);
    const shieldMat = solidMaterial(scene, "heatShieldMat", "#8b9297");
    const rimMat = solidMaterial(scene, "rimMat", "#939aa0");
    rimMat.specularColor = new Color3(0.35, 0.37, 0.38);
    const hubDarkMat = solidMaterial(scene, "hubDarkMat", "#6d747a");
    const lugMat = solidMaterial(scene, "lugMat", "#33383d");
    const sidewallMat = solidMaterial(scene, "sidewallMat", "#202226");
    const glassMat = solidMaterial(scene, "cabGlass", "#5f7488");
    glassMat.specularColor = new Color3(0.65, 0.8, 0.92);
    glassMat.emissiveColor = new Color3(0.09, 0.13, 0.17); // faint sky-lift so tinted glass reads in shade
    const trimMat = solidMaterial(scene, "cabTrimMat", "#1e2126");
    const amberMat = solidMaterial(scene, "amberMat", "#e08a1e", { emissive: "#6b3a04" });
    const redLightMat = solidMaterial(scene, "redLightMat", "#c0392b", { emissive: "#5c0d06" });
    const headMat = solidMaterial(scene, "headlightMat", "#fff6d8", { emissive: "#c39a3f" });
    const drlMat = solidMaterial(scene, "drlMat", "#f4f8ff", { emissive: "#cfe0f4" });
    const fogMat = solidMaterial(scene, "fogLightMat", "#ffe9b0", { emissive: "#8a6d1e" });
    const dashHintMat = solidMaterial(scene, "dashHintMat", "#23262b");
    const grimeMat = solidMaterial(scene, "cabGrimeMat", "#4a4238", { alpha: 0.3 });
    const grimeMat2 = solidMaterial(scene, "cabGrimeMat2", "#4a4238", { alpha: 0.15 });
    const mudMat = solidMaterial(scene, "mudguardMat", "#33363a");
    const plateMat = shopSignMaterial(scene, "truckPlateMat", "AW·2688", "#eef0ea", "#1c2430");
    // steel rim face: light barrel lip, shaded dish, 10 dark vent holes,
    // dark hub ring — the reference steel-wheel read (cap UV maps the
    // disc face into the texture circle)
    const rimFaceMat = (() => {
      const tex = new DynamicTexture("rimFace", { width: 256, height: 256 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#969da3"; c.fillRect(0, 0, 256, 256);
      const circ = (r: number, style: string) => { c.fillStyle = style; c.beginPath(); c.arc(128, 128, r, 0, Math.PI * 2); c.fill(); };
      circ(126, "#c3c9ce"); circ(112, "#a7adb3"); circ(94, "#8b9297"); circ(58, "#9aa1a7");
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.31;
        circ(46, "#00000000");
        c.fillStyle = "#2e3236";
        c.beginPath(); c.arc(128 + Math.cos(a) * 76, 128 + Math.sin(a) * 76, 13, 0, Math.PI * 2); c.fill();
      }
      circ(42, "#6d747a"); circ(19, "#4c5257");
      tex.update();
      const m = new StandardMaterial("rimFaceMat", scene);
      m.diffuseTexture = tex; m.specularColor = new Color3(0.4, 0.42, 0.44);
      return m;
    })();
    // tyre tread suggestion: subtle diagonal bars wrapped around the
    // tread band (canvas texture; sidewall rings cover the caps)
    const tyreMat = (() => {
      const tex = new DynamicTexture("tyreTread", { width: 256, height: 64 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#16171a"; c.fillRect(0, 0, 256, 64);
      c.strokeStyle = "#232529"; c.lineWidth = 9;
      for (let i = -2; i < 10; i++) {
        c.beginPath(); c.moveTo(i * 32, 66); c.lineTo(i * 32 + 30, -2); c.stroke();
      }
      c.fillStyle = "rgba(255,255,255,0.05)"; c.fillRect(0, 28, 256, 7);
      tex.uScale = 7; tex.vScale = 1;
      tex.wrapU = 1;
      tex.update();
      const m = new StandardMaterial("tyreMat", scene);
      m.diffuseTexture = tex; m.specularColor = new Color3(0.06, 0.06, 0.06);
      return m;
    })();
    // mudflap lettering (fictional fleet name only, shared by all flaps)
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
    // door fleet lettering on an ivory decal plate (matches cab paint)
    const doorLogoMat = (() => {
      const tex = new DynamicTexture("doorLogo", { width: 512, height: 224 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#ece9e1"; c.fillRect(0, 0, 512, 224);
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

    const cab = new TransformNode("cabGroup", scene);
    cab.parent = roll;
    this.cabGroup = cab;

    // chassis rails + crossmembers (visible between tanks and wheels)
    B("chassis", 1.9, 0.55, 6.4, darkMat, 0, 0.95, 1.35, roll);
    for (const sx of [-1, 1]) B("chassisRail", 0.26, 0.5, 6.2, darkMat, sx * 0.55, 0.95, 1.35, roll);
    for (const cz of [3.4, 1.9, 0.4, -1.2]) B("chassisCross", 1.35, 0.2, 0.24, darkMat, 0, 0.98, cz, roll);

    // cab main shell: front face z4.80, back z2.05 (sleeper cab integral),
    // sides x±1.25, y1.10..3.28. Steer tyre top (1.05) clears the shell.
    const cabBody = MeshBuilder.CreateBox("cabBody", { width: 2.5, height: 2.18, depth: 2.75 }, scene);
    cabBody.material = cabPaint; cabBody.position.set(0, 2.19, 3.425); cabBody.parent = cab; cabBody.receiveShadows = true;
    // roof cap + sloped forehead panel above the windshield
    B("cabRoofCap", 2.52, 0.1, 2.8, cabPaint, 0, 3.31, 3.42, cab);
    B("cabForehead", 2.5, 0.38, 0.08, cabPaint, 0, 3.24, 4.72, cab, 0.5);
    // green fleet lower band (y1.10..1.62), segmented around the steer
    // wheel arch (arch opening z3.30..4.50, header above y1.25)
    for (const sx of [-1, 1]) {
      B("cabBandRear", 0.05, 0.52, 1.25, greenMat, sx * 1.255, 1.36, 2.67, cab);
      B("cabBandArchHeader", 0.05, 0.37, 1.25, greenMat, sx * 1.255, 1.435, 3.9, cab);
      B("cabBandFront", 0.05, 0.52, 0.3, greenMat, sx * 1.255, 1.36, 4.65, cab);
      // green pinstripe above the band, full cab side + sleeper
      B("cabSideStripe", 0.045, 0.15, 2.72, greenMat, sx * 1.255, 1.745, 3.43, cab);
      // cab suspension shadow gap at the cab/chassis interface
      B("cabGapShadow", 0.05, 0.1, 2.72, trimMat, sx * 1.26, 1.13, 3.43, cab);
      // body-colour A-pillar wrapping the front corner
      B("cabCornerPillar", 0.18, 2.18, 0.46, cabPaint, sx * 1.22, 2.19, 4.72, cab, 0, -sx * 0.58, 0);
      // dark wheel-well backing inboard of the steer tyre (x±0.80,
      // tyre inner face at ±0.85): darkness seen through the arch gap
      B("wheelWellBacking", 0.06, 1.25, 1.45, trimMat, sx * 0.8, 0.88, 3.9, cab);
      // arch eyebrow: three angled segments over the steer wheel
      B("archBrowFront", 0.1, 0.15, 0.55, trimMat, sx * 1.24, 1.3, 4.42, cab, -0.5);
      B("archBrowTop", 0.1, 0.15, 1.0, trimMat, sx * 1.26, 1.38, 3.9, cab);
      B("archBrowRear", 0.1, 0.15, 0.55, trimMat, sx * 1.24, 1.3, 3.38, cab, 0.5);
      // subtle grime low on the cab sides (two stepped alpha bands),
      // kept clear of the arch opening
      B("cabGrimeLow", 0.03, 0.3, 1.2, grimeMat, sx * 1.27, 1.0, 2.68, cab);
      B("cabGrimeLow2", 0.03, 0.22, 1.2, grimeMat2, sx * 1.265, 1.33, 2.68, cab);
      B("cabGrimeFront", 0.03, 0.3, 0.34, grimeMat, sx * 1.27, 1.0, 4.63, cab);
    }
    // front valance below the arch header line, ahead of the steer tyre
    B("cabValanceFront", 2.5, 0.35, 0.06, greenMat, 0, 1.27, 4.81, cab);
    B("cabValanceLow", 2.5, 0.18, 0.06, cabPaint, 0, 1.01, 4.81, cab);

    // ---- windshield: ONE raked curved glass (centre + wrapped corners)
    // on a black surround, body-colour pillars outside. Dash hint strip
    // along the glass bottom edge reads through the tinted glass. ----
    const WS_RX = -0.08;
    const wsSurround = MeshBuilder.CreateBox("windshieldSurround", { width: 2.38, height: 1.3, depth: 0.09 }, scene);
    wsSurround.material = trimMat; wsSurround.position.set(0, 2.59, 4.83); wsSurround.rotation.x = WS_RX; wsSurround.parent = cab;
    const wsGlassC = MeshBuilder.CreateBox("windshield", { width: 1.52, height: 1.16, depth: 0.05 }, scene);
    wsGlassC.material = glassMat; wsGlassC.position.set(0, 2.59, 4.9); wsGlassC.rotation.x = WS_RX; wsGlassC.parent = cab;
    for (const sx of [-1, 1]) {
      const corner = MeshBuilder.CreateBox("windshieldCorner", { width: 0.52, height: 1.16, depth: 0.05 }, scene);
      corner.material = glassMat; corner.position.set(sx * 0.97, 2.59, 4.83); corner.rotation.set(WS_RX, -sx * 0.62, 0); corner.parent = cab;
      // body-colour A-pillar strip outboard of the glass corner
      B("aPillar", 0.12, 1.24, 0.07, cabPaint, sx * 1.19, 2.59, 4.79, cab, WS_RX, -sx * 0.42, 0);
    }
    // black frit rails top/bottom + dash hint at the glass base
    B("windshieldFritTop", 2.3, 0.07, 0.05, trimMat, 0, 3.19, 4.84, cab, WS_RX);
    B("windshieldDashHint", 2.14, 0.11, 0.04, dashHintMat, 0, 2.08, 4.94, cab, WS_RX);
    // wipers parked horizontally along the bottom edge, pivots at the
    // outer ends (tandem layout), blades pointing inboard
    for (const sx of [-1, 1]) {
      B("wiperPivot", 0.09, 0.09, 0.05, trimMat, sx * 0.5, 2.13, 4.96, cab, WS_RX);
      B("wiperArm", 0.36, 0.04, 0.035, chromeMat, sx * 0.66, 2.17, 4.99, cab, WS_RX, 0, -sx * 0.14);
      B("wiperBlade", 0.62, 0.065, 0.04, trimMat, sx * 0.86, 2.22, 5.0, cab, WS_RX, 0, -sx * 0.14);
    }

    // ---- doors, windows, steps, mirrors (per side) ----
    for (const sx of [-1, 1]) {
      // door shut lines: dark strips on the surface around the door
      B("doorSeamFront", 0.045, 1.86, 0.06, trimMat, sx * 1.27, 2.09, 4.23, cab);
      B("doorSeamRear", 0.045, 1.86, 0.06, trimMat, sx * 1.27, 2.09, 2.87, cab);
      B("doorSeamTop", 0.045, 0.06, 1.38, trimMat, sx * 1.27, 3.03, 3.55, cab);
      B("doorSeamBottom", 0.045, 0.06, 1.38, trimMat, sx * 1.27, 1.16, 3.55, cab);
      // door panel (white, proud of the green band below the window)
      B("cabDoor", 0.06, 1.86, 1.34, cabPaint, sx * 1.28, 2.09, 3.55, cab);
      B("doorHandle", 0.07, 0.08, 0.3, chromeMat, sx * 1.33, 1.96, 3.04, cab);
      const logo = MeshBuilder.CreatePlane("doorLogo", { width: 0.98, height: 0.42 }, scene);
      logo.material = doorLogoMat;
      logo.position.set(sx * 1.325, 1.42, 3.3);
      logo.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      logo.parent = cab;
      // door window: framed glass with COE quarter-window break at the
      // A-pillar, quarter glass wrapping the corner, black lower frame
      B("sideWindowFrame", 0.055, 0.93, 1.25, trimMat, sx * 1.3, 2.52, 3.58, cab);
      const win = MeshBuilder.CreateBox("sideWindow", { width: 0.045, height: 0.88, depth: 1.19 }, scene);
      win.material = glassMat; win.position.set(sx * 1.325, 2.52, 3.56); win.parent = cab;
      B("sideWindowSplit", 0.05, 0.88, 0.07, trimMat, sx * 1.335, 2.52, 4.08, cab);
      // slanted A-pillar edge over the window front-top corner
      B("sideWindowSlant", 0.055, 0.52, 0.09, trimMat, sx * 1.335, 2.8, 4.12, cab, 0.55);
      // lower door window (ref two-part door glass): framed pane in the
      // door mid-panel with its own slanted front edge
      B("lowerWindowFrame", 0.05, 0.42, 0.68, trimMat, sx * 1.31, 1.83, 3.82, cab);
      B("lowerWindowGlass", 0.045, 0.35, 0.6, glassMat, sx * 1.33, 1.83, 3.82, cab);
      B("lowerWindowSlant", 0.05, 0.4, 0.07, trimMat, sx * 1.335, 1.85, 4.14, cab, 0.45);
      B("cornerWindow", 0.32, 0.8, 0.045, glassMat, sx * 1.23, 2.54, 4.44, cab, -0.05, -sx * 0.58, 0);
      B("windowLowerFrame", 0.06, 0.09, 1.34, trimMat, sx * 1.315, 2.06, 3.58, cab);
      // sleeper window + storage door on the cab rear side panel
      B("sleeperWindowFrame", 0.05, 0.54, 0.56, trimMat, sx * 1.26, 2.62, 2.36, cab);
      B("sleeperWindow", 0.04, 0.44, 0.47, glassMat, sx * 1.285, 2.62, 2.36, cab);
      B("sleeperStorageDoor", 0.04, 0.5, 0.6, cabPaint, sx * 1.27, 1.38, 2.36, cab);
      B("sleeperStorageSeam", 0.045, 0.54, 0.05, greenMat, sx * 1.27, 1.38, 2.68, cab);
      // mirrors: arms from the upper A-pillar + lower door corner,
      // vertical drop rod, large main mirror + wide-angle below.
      // Housing long axis is fore-aft (z), glass faces rearward (-z).
      CYL("mirrorArmTop", 0.055, 0.055, 0.46, darkMat, sx * 1.45, 3.2, 4.5, cab, 0, 0, Math.PI / 2, 8);
      CYL("mirrorDropArm", 0.05, 0.05, 1.0, darkMat, sx * 1.66, 2.85, 4.5, cab, 0, 0, 0, 8);
      CYL("mirrorArmLow", 0.045, 0.045, 0.46, darkMat, sx * 1.45, 2.38, 4.5, cab, 0, 0, Math.PI / 2, 8);
      B("mirrorHousing", 0.16, 0.68, 0.4, trimMat, sx * 1.66, 2.86, 4.5, cab);
      B("mirrorGlass", 0.13, 0.6, 0.03, chromeMat, sx * 1.66, 2.86, 4.29, cab);
      B("mirrorWideHousing", 0.16, 0.32, 0.38, trimMat, sx * 1.66, 2.38, 4.5, cab);
      B("mirrorWideGlass", 0.13, 0.25, 0.03, chromeMat, sx * 1.66, 2.38, 4.3, cab);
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
      B("sideRepeater", 0.04, 0.09, 0.2, amberMat, sx * 1.27, 1.5, 4.68, cab);
    }
    // front blind-spot (kerb) mirror, passenger side = local -X:
    // short angled arm off the visor corner, tilted down-forward
    CYL("blindSpotArm", 0.045, 0.045, 0.5, darkMat, -1.34, 3.34, 4.98, cab, 0, 0, Math.PI / 2 - 0.35, 8);
    CYL("blindSpotMirror", 0.16, 0.16, 0.07, trimMat, -1.56, 3.3, 5.04, cab, Math.PI / 2 - 0.65, 0, 0, 16);
    CYL("blindSpotGlass", 0.135, 0.135, 0.03, chromeMat, -1.58, 3.37, 5.09, cab, Math.PI / 2 - 0.65, 0, 0, 16);

    // ---- grille: black band frame, three chrome-edged horizontal
    // slats, blank fictional badge plate centre (no emblem) ----
    B("grilleFrame", 1.16, 0.62, 0.1, trimMat, 0, 1.44, 4.84, cab);
    for (let gi = 0; gi < 3; gi++) {
      B("grilleSlatGap", 1.02, 0.12, 0.04, darkMat, 0, 1.26 + gi * 0.18, 4.89, cab);
      B("grilleSlat", 1.02, 0.09, 0.05, aluMatT, 0, 1.33 + gi * 0.18, 4.9, cab);
    }
    B("grilleBadgePlate", 0.36, 0.22, 0.05, greenMat, 0, 1.44, 4.92, cab);
    B("grilleBadgeFrame", 0.45, 0.31, 0.03, chromeMat, 0, 1.44, 4.9, cab);
    // black slot between grille and bumper (ref close-up layout cue,
    // kept in our own rectangular language, no brand copying)
    B("grilleLowerSlot", 1.7, 0.09, 0.06, trimMat, 0, 1.16, 4.83, cab);
    // ---- headlight clusters: large integrated corner units with twin
    // projector lenses (chrome rings), LED DRL strip on top, amber
    // indicator section outboard. Centre y1.62 ≈ real COE lamp height.
    for (const sx of [-0.92, 0.92]) {
      B("headlightFrame", 0.72, 0.7, 0.07, chromeMat, sx, 1.52, 4.82, cab);
      B("headlightHousing", 0.66, 0.64, 0.12, trimMat, sx, 1.52, 4.84, cab);
      B("headlightInner", 0.58, 0.56, 0.05, darkMat, sx, 1.52, 4.9, cab);
      const sgn = sx > 0 ? 1 : -1;
      // projector lenses: chrome ring torus + emissive lens disc
      const proj = (lx: number, ly: number, d: number) => {
        CYL("projectorLens", d, d, 0.06, headMat, sx + lx, ly, 4.94, cab, Math.PI / 2, 0, 0, 14);
        const ring = MeshBuilder.CreateTorus("projectorRing", { diameter: d + 0.04, thickness: 0.035, tessellation: 14 }, scene);
        ring.material = chromeMat; ring.position.set(sx + lx, ly, 4.95); ring.parent = cab;
      };
      proj(-0.15 * sgn, 1.57, 0.23);
      proj(0.13 * sgn, 1.48, 0.185);
      B("drlStrip", 0.58, 0.1, 0.045, drlMat, sx, 1.78, 4.93, cab);
      B("indicatorSection", 0.13, 0.48, 0.05, amberMat, sx + 0.24 * sgn, 1.5, 4.93, cab);
      B("headlightLowerTrim", 0.58, 0.07, 0.045, chromeMat, sx, 1.26, 4.93, cab);
    }
    // ---- bumper: body-colour, close under the grille, black step pads,
    // fog lamps in the corners, Taiwan plate, lower intake + underrun
    B("bumper", 2.52, 0.4, 0.26, cabPaint, 0, 0.92, 4.88, cab);
    B("bumperStepPadL", 0.62, 0.06, 0.3, trimMat, -0.85, 1.15, 4.88, cab);
    B("bumperStepPadR", 0.62, 0.06, 0.3, trimMat, 0.85, 1.15, 4.88, cab);
    for (const sx of [-1, 1]) {
      B("bumperCorner", 0.34, 0.38, 0.3, cabPaint, sx * 1.28, 0.92, 4.8, cab, 0, sx * 0.45, 0);
      // bumper corner lamp unit (main lamp + indicator) under the
      // headlight cluster, fog lamp integrated inboard
      B("bumperLampHousing", 0.54, 0.26, 0.06, trimMat, sx * 0.95, 0.88, 5.0, cab);
      B("bumperLampLens", 0.3, 0.17, 0.04, fogMat, sx * 0.86, 0.88, 5.04, cab);
      B("bumperLampIndicator", 0.15, 0.17, 0.04, amberMat, sx * 1.1, 0.88, 5.04, cab);
    }
    B("plateRecess", 0.84, 0.3, 0.04, trimMat, 0, 0.92, 5.01, cab);
    const plate = MeshBuilder.CreatePlane("frontPlate", { width: 0.72, height: 0.24 }, scene);
    plate.material = plateMat; plate.position.set(0, 0.92, 5.04); plate.rotation.y = Math.PI; plate.parent = cab;
    // lower intake below the bumper line, behind the front underrun bar
    B("frontIntake", 1.66, 0.26, 0.08, trimMat, 0, 0.58, 4.74, cab);
    for (let ii = -3; ii <= 3; ii++) B("intakeSlat", 0.05, 0.22, 0.04, darkMat, ii * 0.22, 0.58, 4.79, cab);
    B("frontUnderrun", 2.3, 0.14, 0.09, steelMat, 0, 0.44, 4.88, cab);
    for (const sx of [-0.85, 0.85]) B("frontUnderrunSupport", 0.09, 0.34, 0.09, darkMat, sx, 0.6, 4.82, cab, 0.25);

    // ---- sun visor: thin, full-width, three segments following the
    // cab top curve; green front edge, amber markers beneath ----
    B("sunVisor", 1.5, 0.045, 0.46, trimMat, 0, 3.36, 5.04, cab, -0.14);
    for (const sx of [-1, 1]) B("sunVisorCorner", 0.56, 0.045, 0.42, trimMat, sx * 1.0, 3.35, 5.0, cab, -0.14, -sx * 0.42, 0);
    B("sunVisorEdge", 1.52, 0.04, 0.07, chromeMat, 0, 3.33, 5.26, cab, -0.14);
    for (const sx of [-1, 1]) B("sunVisorMount", 0.08, 0.14, 0.3, darkMat, sx * 0.7, 3.38, 4.86, cab, -0.14);
    for (let i = -2; i <= 2; i++) B("visorLight", 0.14, 0.06, 0.05, amberMat, i * 0.44, 3.3, 5.24, cab);
    // twin air horns on the roof front corners (Taiwan owner-driver cue)
    for (const sx of [-1, 1]) {
      CYL("airHorn", 0.035, 0.11, 0.52, chromeMat, sx * 0.85, 3.44, 4.35, cab, Math.PI / 2 - 0.12, 0, 0, 10);
      B("airHornMount", 0.07, 0.12, 0.07, darkMat, sx * 0.85, 3.38, 4.18, cab);
    }

    // ---- cab rear: vents on the back panel (seen through the gap) ----
    for (let vi = 0; vi < 3; vi++) B("cabRearVent", 1.25, 0.12, 0.06, trimMat, 0, 2.35 + vi * 0.22, 2.03, cab);

    // ---- roof air deflector: four curved panels rising from the cab
    // rear roof edge and angling back to just above gutter height,
    // clear of the trailer front (z1.25); top y≈3.92 ≈ trailer roof.
    // Body colour with green top trim, struts + side cheeks. ----
    B("roofDeflector1", 2.42, 0.38, 0.07, cabPaint, 0, 3.42, 2.3, cab, 0.1);
    B("roofDeflector2", 2.42, 0.38, 0.07, cabPaint, 0, 3.58, 2.12, cab, 0.34);
    B("roofDeflector3", 2.42, 0.38, 0.07, cabPaint, 0, 3.72, 1.9, cab, 0.58);
    B("roofDeflector4", 2.42, 0.38, 0.07, cabPaint, 0, 3.83, 1.68, cab, 0.82);
    B("roofDeflector5", 2.42, 0.38, 0.07, cabPaint, 0, 3.9, 1.5, cab, 1.02);
    B("roofDeflectorEdge", 2.46, 0.09, 0.1, greenMat, 0, 3.96, 1.42, cab, 1.05);
    // low front fairing panel blending the deflector foot into the roof
    B("roofDeflectorFoot", 2.42, 0.3, 0.07, cabPaint, 0, 3.36, 2.48, cab, 0.02);
    for (const sx of [-1, 1]) {
      B("roofDeflectorStrut", 0.09, 0.6, 0.09, darkMat, sx * 0.92, 3.46, 2.08, cab, 0.35);
      B("roofDeflectorStrut2", 0.09, 0.55, 0.09, darkMat, sx * 0.92, 3.62, 1.78, cab, 0.7);
      B("roofDeflectorCheek1", 0.06, 0.55, 0.42, cabPaint, sx * 1.21, 3.56, 2.04, cab, 0.4);
      B("roofDeflectorCheek2", 0.06, 0.5, 0.38, cabPaint, sx * 1.21, 3.82, 1.68, cab, 0.85);
      // cab side extenders / gap deflectors behind the sleeper corners
      B("cabSideDeflector", 0.05, 1.55, 0.34, cabPaint, sx * 1.28, 2.35, 1.92, cab, 0, sx * 0.2, 0);
      B("cabSideDeflectorTrim", 0.055, 1.55, 0.06, greenMat, sx * 1.28, 2.35, 1.76, cab, 0, sx * 0.2, 0);
    }

    // --- cab interior (visible only in cab camera; cabGroup is hidden
    // then, this group is parented to roll so it stays). LHD: driver seat
    // on local +X (vehicle left), wheel centred on it. Eye point in
    // main.ts is z3.15 — seats moved forward to match the longer cab. ---
    const interior = new TransformNode("cabInterior", scene);
    interior.parent = roll;
    interior.setEnabled(false); // enabled by setCabVisible(false) in cab cam
    this.cabInterior = interior;
    const dashMat = solidMaterial(scene, "dashMat", "#31353b");
    const seatMat = solidMaterial(scene, "seatMat", "#3d4a63");
    B("dashPanel", 2.3, 0.52, 0.45, dashMat, 0, 2.6, 4.36, interior);
    B("dashCluster", 0.62, 0.3, 0.08, trimMat, 0.62, 2.72, 4.2, interior, -0.35);
    B("dashCentre", 0.7, 0.34, 0.06, trimMat, 0.05, 2.64, 4.16, interior, -0.2);
    for (const sx of [0.62, -0.62]) {
      B("seatBase", 0.62, 0.22, 0.6, seatMat, sx, 1.93, 3.08, interior);
      B("seatBack", 0.62, 1.05, 0.18, seatMat, sx, 2.52, 2.78, interior, -0.12);
      B("seatBasePedestal", 0.4, 0.8, 0.4, darkMat, sx, 1.48, 3.08, interior);
    }
    const wheelPivot = new TransformNode("steeringPivot", scene);
    wheelPivot.position.set(0.62, 2.68, 4.02); wheelPivot.rotation.x = -0.5; wheelPivot.parent = interior;
    const wheelSpinNode = new TransformNode("steeringSpin", scene);
    wheelSpinNode.parent = wheelPivot;
    const steerWheel = MeshBuilder.CreateTorus("steeringWheel", { diameter: 0.52, thickness: 0.05, tessellation: 16 }, scene);
    steerWheel.material = trimMat; steerWheel.rotation.x = Math.PI / 2; steerWheel.parent = wheelSpinNode;
    B("steeringSpoke", 0.48, 0.06, 0.04, trimMat, 0, 0, 0.02, wheelSpinNode);
    this.steeringSpin = wheelSpinNode;
    const steerCol = MeshBuilder.CreateCylinder("steeringColumn", { diameter: 0.09, height: 0.55, tessellation: 8 }, scene);
    steerCol.material = darkMat; steerCol.rotation.x = Math.PI / 2 - 0.5;
    steerCol.position.set(0.62, 2.58, 4.26); steerCol.parent = interior;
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
      B("sideMarker", 0.05, 0.09, 0.18, amberMat, sx * 1.36, 0.52, 2.8, roll);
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
      B("tailAmber", 0.13, 0.15, 0.05, amberMat, sx * 0.9 + 0.06, 0.88, -1.93, roll);
      B("tailClear", 0.1, 0.15, 0.05, drlMat, sx * 0.9 + 0.19, 0.88, -1.93, roll);
    }
    const rearPlateT = MeshBuilder.CreatePlane("tractorRearPlate", { width: 0.5, height: 0.17 }, scene);
    rearPlateT.material = plateMat; rearPlateT.position.set(0, 0.88, -1.885); rearPlateT.parent = roll;

    // ---- wheels: Ø1.05 m tyres (295/80R22.5 class) with tread-band
    // texture, sidewall rings, recessed Ø0.57 steel rim (22.5 in),
    // hub + cap + 8 lug nuts on the outer face only. Steer at the
    // physics wheelbase z3.90; bogies at real 6x4 stations. ----
    const makeWheel = (x: number, z: number, steered: boolean, width = 0.34) => {
      const pivot = new TransformNode("wheelPivot", scene);
      pivot.position.set(x, 0.525, z); pivot.parent = root;
      const spin = new TransformNode("wheelSpin", scene);
      spin.parent = pivot;
      const side = x < 0 ? -1 : 1;
      CYL("tyre", 0.525, 0.525, width, tyreMat, 0, 0, 0, spin, 0, 0, Math.PI / 2, 22);
      CYL("sidewallRing", 0.44, 0.44, width + 0.035, sidewallMat, 0, 0, 0, spin, 0, 0, Math.PI / 2, 22);
      for (const tx of [-1, 1]) {
        const shoulder = MeshBuilder.CreateTorus("tyreShoulder", { diameter: 0.99, thickness: 0.085, tessellation: 22 }, scene);
        shoulder.material = sidewallMat; shoulder.rotation.y = Math.PI / 2;
        shoulder.position.x = tx * (width / 2 - 0.035); shoulder.parent = spin;
      }
      CYL("rim", 0.285, 0.285, width - 0.05, rimMat, 0, 0, 0, spin, 0, 0, Math.PI / 2, 18);
      CYL("rimFace", 0.285, 0.285, 0.035, rimFaceMat, side * (width / 2 + 0.008), 0, 0, spin, 0, 0, Math.PI / 2, 22);
      const rimLip = MeshBuilder.CreateTorus("rimLip", { diameter: 0.56, thickness: 0.04, tessellation: 18 }, scene);
      rimLip.material = rimMat; rimLip.rotation.y = Math.PI / 2;
      rimLip.position.x = side * (width / 2 - 0.01); rimLip.parent = spin;
      CYL("hub", 0.13, 0.13, width + 0.015, hubDarkMat, 0, 0, 0, spin, 0, 0, Math.PI / 2, 12);
      CYL("hubCap", 0.085, 0.085, 0.1, rimMat, side * (width / 2 + 0.01), 0, 0, spin, 0, 0, Math.PI / 2, 12);
      for (let li = 0; li < 8; li++) {
        const a = (li / 8) * Math.PI * 2 + 0.2;
        CYL("lugNut", 0.024, 0.024, 0.055, lugMat, side * (width / 2 + 0.03), Math.cos(a) * 0.165, Math.sin(a) * 0.165, spin, 0, 0, Math.PI / 2, 6);
      }
      if (steered) this.frontWheelPivots.push(pivot);
      this.wheelSpinners.push(spin);
      return pivot;
    };
    makeWheel(-1.02, this.wheelbase, true);
    makeWheel(1.02, this.wheelbase, true);
    makeWheel(-0.95, 0.75, false);
    makeWheel(0.95, 0.75, false);
    makeWheel(-0.95, -0.62, false);
    makeWheel(0.95, -0.62, false);
  }


  private buildTrailer() {
    const scene = this.scene;
    const root = new TransformNode("trailer", scene);
    this.trailerRoot = root;
    const sideMat = trailerSideMaterial(scene);
    const plainMat = solidMaterial(scene, "trailerPlain", "#e8e4da");
    const darkMat = solidMaterial(scene, "trailerDark", "#2b2e33");
    const redMat = solidMaterial(scene, "trailerRed", "#c0392b", { emissive: "#4d0d06" });
    const amberTMat = solidMaterial(scene, "trailerAmberMat", "#e08a1e", { emissive: "#6b3a04" });
    const aluMat = solidMaterial(scene, "trailerAluMat", "#b9bfc4");
    aluMat.specularColor = new Color3(0.5, 0.5, 0.5);
    const postMat = solidMaterial(scene, "trailerPostMat", "#e3ded2");
    const plateMatT = shopSignMaterial(scene, "trailerPlateMat", "AW·2688", "#eef0ea", "#1c2430");
    // fleet-lettered mudflap decal (shared, fictional name only)
    const flapLogoTMat = (() => {
      const tex = new DynamicTexture("trailerFlapLogo", { width: 256, height: 128 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#1e2126"; c.fillRect(0, 0, 256, 128);
      c.fillStyle = "#d8d8d2"; c.textAlign = "center";
      c.font = 'bold 58px "Noto Sans TC","Microsoft JhengHei",sans-serif';
      c.fillText("榮聯", 128, 62);
      c.font = "bold 26px sans-serif";
      c.fillText("RONGLIAN", 128, 102);
      tex.update();
      const m = new StandardMaterial("trailerFlapLogoMat", scene);
      m.diffuseTexture = tex; m.specularColor = new Color3(0.1, 0.1, 0.1);
      return m;
    })();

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
        TB("trailerPanelPost", 0.045, 2.34, 0.1, postMat, sx * 1.318, 2.45, 0.62 - pi * 1.58);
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
      TB("trailerTailAmber", 0.14, 0.16, 0.05, amberTMat, sx * 1.02 + 0.06, 1.22, -12.13);
      TB("trailerTailClear", 0.1, 0.16, 0.05, plainMat, sx * 1.02 + 0.19, 1.22, -12.13);
    }
    TB("rearDoorSeam", 0.05, 2.55, 0.05, darkMat, 0, 2.48, -12.08);
    const rearSign = MeshBuilder.CreatePlane("trailerRearSign", { width: 2.0, height: 0.95 }, scene);
    rearSign.material = shopSignMaterial(scene, "trailerRearSignMat", "榮聯貨運", "#b03a2e");
    rearSign.position.set(0, 3.15, -12.09); rearSign.parent = root;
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
        TB("sideMarkerT", 0.05, 0.09, 0.18, amberTMat, sx * 1.34, 1.28, mz);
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
    // landing gear (1.6 m behind the kingpin), cross shaft + gearbox
    for (const sx of [-0.7, 0.7]) {
      TB("landingLeg", 0.16, 0.78, 0.16, darkMat, sx, 0.37, -1.6);
      TB("landingInner", 0.11, 0.36, 0.11, aluMat, sx, 0.16, -1.6);
      TB("landingFoot", 0.34, 0.08, 0.34, darkMat, sx, 0.04, -1.6);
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
    const tyreMatT = (() => {
      const tex = new DynamicTexture("trailerTyreTread", { width: 256, height: 64 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#16171a"; c.fillRect(0, 0, 256, 64);
      c.strokeStyle = "#232529"; c.lineWidth = 9;
      for (let i = -2; i < 10; i++) {
        c.beginPath(); c.moveTo(i * 32, 66); c.lineTo(i * 32 + 30, -2); c.stroke();
      }
      c.fillStyle = "rgba(255,255,255,0.05)"; c.fillRect(0, 28, 256, 7);
      tex.uScale = 7; tex.wrapU = 1;
      tex.update();
      const m = new StandardMaterial("trailerTyreMat", scene);
      m.diffuseTexture = tex; m.specularColor = new Color3(0.06, 0.06, 0.06);
      return m;
    })();
    const rimFaceTMat = (() => {
      const tex = new DynamicTexture("trailerRimFace", { width: 256, height: 256 }, scene, true);
      const c = tex.getContext() as CanvasRenderingContext2D;
      c.fillStyle = "#969da3"; c.fillRect(0, 0, 256, 256);
      const circ = (r: number, style: string) => { c.fillStyle = style; c.beginPath(); c.arc(128, 128, r, 0, Math.PI * 2); c.fill(); };
      circ(126, "#c3c9ce"); circ(112, "#a7adb3"); circ(94, "#8b9297"); circ(58, "#9aa1a7");
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.31;
        c.fillStyle = "#2e3236";
        c.beginPath(); c.arc(128 + Math.cos(a) * 76, 128 + Math.sin(a) * 76, 13, 0, Math.PI * 2); c.fill();
      }
      circ(42, "#6d747a"); circ(19, "#4c5257");
      tex.update();
      const m = new StandardMaterial("trailerRimFaceMat", scene);
      m.diffuseTexture = tex; m.specularColor = new Color3(0.4, 0.42, 0.44);
      return m;
    })();
    const sidewallTMat = solidMaterial(scene, "trailerSidewallMat", "#202226");
    const rimTMat = solidMaterial(scene, "trailerRimMat", "#939aa0");
    rimTMat.specularColor = new Color3(0.35, 0.37, 0.38);
    const hubTMat = solidMaterial(scene, "trailerHubDarkMat", "#6d747a");
    const lugTMat = solidMaterial(scene, "trailerLugMat", "#33383d");
    const makeWheel = (x: number, z: number) => {
      const spin = new TransformNode("trailerWheelSpin", scene);
      spin.position.set(x, 0.525, z); spin.parent = root;
      const side = x < 0 ? -1 : 1;
      const width = 0.34;
      const tyre = MeshBuilder.CreateCylinder("trailerTyre", { diameter: 1.05, height: width, tessellation: 22 }, scene);
      tyre.material = tyreMatT; tyre.rotation.z = Math.PI / 2; tyre.parent = spin;
      const swall = MeshBuilder.CreateCylinder("trailerSidewallRing", { diameter: 0.88, height: width + 0.035, tessellation: 22 }, scene);
      swall.material = sidewallTMat; swall.rotation.z = Math.PI / 2; swall.parent = spin;
      for (const tx of [-1, 1]) {
        const shoulder = MeshBuilder.CreateTorus("trailerTyreShoulder", { diameter: 0.99, thickness: 0.085, tessellation: 22 }, scene);
        shoulder.material = sidewallTMat; shoulder.rotation.y = Math.PI / 2;
        shoulder.position.x = tx * (width / 2 - 0.035); shoulder.parent = spin;
      }
      const rim = MeshBuilder.CreateCylinder("trailerRim", { diameter: 0.57, height: width - 0.05, tessellation: 18 }, scene);
      rim.material = rimTMat; rim.rotation.z = Math.PI / 2; rim.parent = spin;
      const rimFace = MeshBuilder.CreateCylinder("trailerRimFace", { diameter: 0.57, height: 0.035, tessellation: 22 }, scene);
      rimFace.material = rimFaceTMat; rimFace.rotation.z = Math.PI / 2;
      rimFace.position.x = side * (width / 2 + 0.008); rimFace.parent = spin;
      const rimLip = MeshBuilder.CreateTorus("trailerRimLip", { diameter: 0.56, thickness: 0.04, tessellation: 18 }, scene);
      rimLip.material = rimTMat; rimLip.rotation.y = Math.PI / 2;
      rimLip.position.x = side * (width / 2 - 0.01); rimLip.parent = spin;
      const hub = MeshBuilder.CreateCylinder("trailerHub", { diameter: 0.26, height: width + 0.015, tessellation: 12 }, scene);
      hub.material = hubTMat; hub.rotation.z = Math.PI / 2; hub.parent = spin;
      const hubCap = MeshBuilder.CreateCylinder("trailerHubCap", { diameter: 0.17, height: 0.1, tessellation: 12 }, scene);
      hubCap.material = rimTMat; hubCap.rotation.z = Math.PI / 2; hubCap.position.x = side * (width / 2 + 0.01); hubCap.parent = spin;
      for (let li = 0; li < 8; li++) {
        const a = (li / 8) * Math.PI * 2 + 0.2;
        const lug = MeshBuilder.CreateCylinder("trailerLugNut", { diameter: 0.048, height: 0.055, tessellation: 6 }, scene);
        lug.material = lugTMat; lug.rotation.z = Math.PI / 2;
        lug.position.set(side * (width / 2 + 0.03), Math.cos(a) * 0.165, Math.sin(a) * 0.165);
        lug.parent = spin;
      }
      this.trailerSpinners.push(spin);
    };
    makeWheel(-1.05, -6.1); makeWheel(1.05, -6.1);
    makeWheel(-1.05, -7.4); makeWheel(1.05, -7.4);
    makeWheel(-1.05, -8.7); makeWheel(1.05, -8.7);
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
    this.wheelSpin += (this.speed / 0.525) * dt;
    this.trailerWheelSpin += (this.trailerSpeed / 0.525) * dt;
    this.syncMeshes(dt);
  }

  private resolveCollisions(colliders: Collider[], cones: ConeProp[], onKnock?: (c: ConeProp, x: number, z: number) => void) {
    const tractorPts = this.pointsAlong(this.x, this.z, this.yaw, [3.8, 1.2, -1.2], 1.35);
    const trailerPts = this.pointsAlong(this.trailerX, this.trailerZ, this.trailerYaw, [8.0, 4.2, 0.8, -2.0, -4.4], 1.45);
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
