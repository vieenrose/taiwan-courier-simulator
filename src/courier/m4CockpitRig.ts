/**
 * M4.1 1P LHD Cab & T0 125cc Handlebar Cockpit Rig (`cockpit_1p`).
 *
 * Strictly bound to `src/courier/m4/cockpitRigModel.ts`:
 *  - T1/T2A/T2B LHD cab shell (dash cowling, A-pillars, gauge cluster, mini GPS,
 *    steering wheel rotating 14.5:1 clamped ±420°, dual animated wipers 0..1.92 rad)
 *  - T0 125cc handlebar/instrument cowl (1:1 clamped ±32°, slimmed silver mirrors)
 *  - Single interior windshield raindrop glass quad w/ 256×256 dynamic mask
 *    cleared along the wiper sweep arc (+1 draw / +1 mat)
 *  - Single 256×128 30 Hz decimated left wing-mirror RenderTargetTexture
 *    restricted strictly to `MIRROR_PROXY_MASK` (`cockpitMirrorRttActiveDraws <= 24`, +1 RTT mat)
 *  - Culls exterior rear cargo box / roll cages in `cockpit_1p` (`shouldCullExteriorCargoIn1p`)
 */

import {
  Color3,
  Color4,
  DynamicTexture,
  FreeCamera,
  Mesh,
  MeshBuilder,
  RenderTargetTexture,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { M4CockpitLandmarkAtlas } from "./m4CockpitLandmarkAtlas.ts";
import {
  buildCockpitTelemetryState,
  computeCockpitPose,
  createInitialWiperState,
  shouldCullExteriorCargoIn1p,
  stepWiperAndWetness,
  type CameraPerspectiveMode,
  type CockpitTelemetryState,
  type FleetVehicleTier,
  type WiperSpeedMode,
  type WiperWetnessState,
} from "./m4/index.ts";

/** Dedicated layer mask strictly isolating lightweight rear wing-mirror RTT proxies. */
export const MIRROR_PROXY_MASK = 0x20000000;

export interface M4CockpitUpdateInput {
  readonly tierId: FleetVehicleTier;
  readonly perspective: CameraPerspectiveMode;
  readonly steerRad: number;
  readonly speedKmh: number;
  readonly rainIntensity01: number;
  readonly wiperMode: WiperSpeedMode;
  readonly headlightsOn: boolean;
  readonly blinkerLeftOn: boolean;
  readonly blinkerRightOn: boolean;
  readonly tailLiftLocked: boolean;
  readonly reeferSetpointCelsius?: number | null;
  readonly suspensionJolt?: number;
  readonly dtSec: number;
  readonly vehicleX: number;
  readonly vehicleY: number;
  readonly vehicleZ: number;
  readonly vehicleYaw: number;
  readonly skyHorizonRgb?: { readonly r: number; readonly g: number; readonly b: number };
  readonly isNight?: boolean;
}

export class M4CockpitRig {
  readonly scene: Scene;
  readonly atlas: M4CockpitLandmarkAtlas;
  readonly cab1pRoot: TransformNode;
  readonly scooter1pRoot: TransformNode;
  readonly steeringWheelPivot: TransformNode;
  readonly wiperLeftPivot: TransformNode;
  readonly wiperRightPivot: TransformNode;
  readonly scooterHandlePivot: TransformNode;

  readonly raindropTex: DynamicTexture;
  readonly raindropMat: StandardMaterial;
  readonly raindropGlassMesh: Mesh;

  readonly mirrorRtt: RenderTargetTexture;
  readonly mirrorCam: FreeCamera;
  readonly mirrorMat: StandardMaterial;
  readonly mirrorQuadMesh: Mesh;
  readonly mirrorProxyRoot: TransformNode;
  private readonly mirrorProxyMeshes: Mesh[] = [];

  private wiperState: WiperWetnessState = createInitialWiperState();
  private lasttelemetryPeakWiperRad = 0;
  private lastTelemetry: CockpitTelemetryState | null = null;
  private mirrorAccum = 0;
  private rainAccum = 0;
  private active = false;
  private lastRainSeed = 1337;

  constructor(scene: Scene, vehicleParent: TransformNode, sharedTrimMat: StandardMaterial) {
    this.scene = scene;
    this.atlas = M4CockpitLandmarkAtlas.forScene(scene);

    // -----------------------------------------------------------------------
    // 1. LHD Cab Cockpit Shell (T1 / T2A / T2B — shares `m4_cockpit_landmark_atlas`!)
    // -----------------------------------------------------------------------
    this.cab1pRoot = new TransformNode("m4_cab1pRoot", scene);
    this.cab1pRoot.parent = vehicleParent;
    this.cab1pRoot.setEnabled(false);

    const cabParts: Mesh[] = [];

    // Main molded dashboard cowling spanning full cab width (front edge at z=0.52 behind cluster/GPS!)
    const dash = MeshBuilder.CreateBox("m4_dash", { width: 1.72, height: 0.36, depth: 0.56 }, scene);
    dash.position.set(0.32, -0.36, 0.80);
    this.atlas.applyUv(dash, "cab_dash_grain");
    cabParts.push(dash);

    // Upper instrument binnacle hood over gauge dials (raised +3 cm so HEADLIGHT · ODO 14286 reads 100% unclipped!)
    const hood = MeshBuilder.CreateBox("m4_hood", { width: 0.56, height: 0.042, depth: 0.15 }, scene);
    hood.position.set(0.0, -0.022, 0.55);
    this.atlas.applyUv(hood, "cab_dash_grain");
    cabParts.push(hood);

    // Backlit LHD instrument cluster (`km/h`, `RPM`, `D3`, signals) — proud of dash & clearly below hood!
    const cluster = MeshBuilder.CreateBox("m4_cluster", { width: 0.46, height: 0.19, depth: 0.03 }, scene);
    cluster.position.set(0.0, -0.168, 0.49);
    cluster.rotation.x = 0.05;
    this.atlas.applyUvFrontZ(cluster, "cab_cluster_gauges", 0.46, 0.19);
    cabParts.push(cluster);

    // Mini East-Taiwan GPS navigation screen on center console — proud of dash!
    const gps = MeshBuilder.CreateBox("m4_gps", { width: 0.28, height: 0.19, depth: 0.03 }, scene);
    gps.position.set(0.45, -0.162, 0.495);
    gps.rotation.x = 0.05;
    gps.rotation.y = -0.18;
    this.atlas.applyUvFrontZ(gps, "gps_mini_map", 0.28, 0.19);
    cabParts.push(gps);

    // Left & right raked A-pillars framing the windshield
    const pillarL = MeshBuilder.CreateBox("m4_aPilL", { width: 0.095, height: 0.88, depth: 0.11 }, scene);
    pillarL.position.set(-0.46, 0.14, 0.68);
    pillarL.rotation.x = -0.34;
    pillarL.rotation.z = -0.09;
    this.atlas.applyUv(pillarL, "cab_dash_grain");
    cabParts.push(pillarL);

    const pillarR = MeshBuilder.CreateBox("m4_aPilR", { width: 0.095, height: 0.88, depth: 0.11 }, scene);
    pillarR.position.set(1.16, 0.14, 0.68);
    pillarR.rotation.x = -0.34;
    pillarR.rotation.z = 0.09;
    this.atlas.applyUv(pillarR, "cab_dash_grain");
    cabParts.push(pillarR);

    // Upper windshield sun-visor header strip
    const header = MeshBuilder.CreateBox("m4_header", { width: 1.76, height: 0.14, depth: 0.20 }, scene);
    header.position.set(0.35, 0.48, 0.54);
    this.atlas.applyUv(header, "cab_dash_grain");
    cabParts.push(header);

    // Left outer wing-mirror housing shell framing the live RTT glass
    const mirShell = MeshBuilder.CreateBox("m4_mirShell", { width: 0.28, height: 0.16, depth: 0.05 }, scene);
    mirShell.position.set(-0.56, -0.04, 0.66);
    mirShell.rotation.y = 0.30;
    this.atlas.applyUv(mirShell, "mirror_housing");
    cabParts.push(mirShell);

    const mirArm = MeshBuilder.CreateBox("m4_mirArm", { width: 0.16, height: 0.04, depth: 0.04 }, scene);
    mirArm.position.set(-0.46, -0.06, 0.64);
    this.atlas.applyUv(mirArm, "wiper_trim");
    cabParts.push(mirArm);

    const cabShell = Mesh.MergeMeshes(cabParts, true, true, undefined, false, false)!;
    cabShell.name = "m4_cab1pShell";
    cabShell.material = this.atlas.material;
    cabShell.parent = this.cab1pRoot;
    cabShell.isPickable = false;

    // Articulated LHD steering wheel (14.5:1 ratio, clamped ±420°)
    this.steeringWheelPivot = new TransformNode("m4_steeringWheelPivot", scene);
    this.steeringWheelPivot.parent = this.cab1pRoot;
    this.steeringWheelPivot.position.set(0.0, -0.25, 0.42);
    this.steeringWheelPivot.rotation.x = -0.38;
    const swParts: Mesh[] = [];
    const rim = MeshBuilder.CreateTorus("m4_swRim", { diameter: 0.34, thickness: 0.034, tessellation: 24 }, scene);
    rim.rotation.x = Math.PI / 2;
    this.atlas.applyUv(rim, "wiper_trim");
    swParts.push(rim);
    const hub = MeshBuilder.CreateCylinder("m4_swHub", { diameter: 0.135, height: 0.04, tessellation: 18 }, scene);
    hub.rotation.x = Math.PI / 2;
    this.atlas.applyUv(hub, "wiper_trim");
    swParts.push(hub);
    // Flat front-facing emblem pad guarantees upright un-mirrored `山貓` left-to-right!
    const hubBadge = MeshBuilder.CreateBox("m4_swBadge", { width: 0.102, height: 0.102, depth: 0.008 }, scene);
    hubBadge.position.set(0, 0, -0.022);
    this.atlas.applyUvFrontZ(hubBadge, "steering_hub_emblem", 0.102, 0.102);
    swParts.push(hubBadge);
    for (const ang of [Math.PI, -0.35, Math.PI + 0.35] as const) {
      const spoke = MeshBuilder.CreateBox(`m4_swSpk_${ang.toFixed(1)}`, { width: 0.13, height: 0.032, depth: 0.025 }, scene);
      spoke.position.set(Math.cos(ang) * 0.085, Math.sin(ang) * 0.085, 0.0);
      spoke.rotation.z = ang;
      this.atlas.applyUv(spoke, "wiper_trim");
      swParts.push(spoke);
    }
    const swMesh = Mesh.MergeMeshes(swParts, true, true, undefined, false, false)!;
    swMesh.name = "m4_steeringWheel";
    swMesh.material = this.atlas.material;
    swMesh.parent = this.steeringWheelPivot;
    swMesh.isPickable = false;

    // Dual animated windshield wiper blades (0..1.92 rad sweep!)
    const makeWiper = (name: string, px: number): TransformNode => {
      const piv = new TransformNode(name, scene);
      piv.parent = this.cab1pRoot;
      piv.position.set(px, -0.17, 0.72);
      const arm = MeshBuilder.CreateBox(`${name}_arm`, { width: 0.48, height: 0.022, depth: 0.018 }, scene);
      arm.position.set(0.24, 0.0, 0.0);
      this.atlas.applyUv(arm, "wiper_trim");
      arm.material = this.atlas.material;
      arm.parent = piv;
      arm.isPickable = false;
      return piv;
    };
    this.wiperLeftPivot = makeWiper("m4_wiperLeftPivot", -0.26);
    this.wiperRightPivot = makeWiper("m4_wiperRightPivot", 0.32);

    // -----------------------------------------------------------------------
    // 2. Single Interior Windshield Raindrop Quad w/ 512×256 Aspect-Matched Dynamic Mask (+1d / +1m)
    // -----------------------------------------------------------------------
    this.raindropTex = new DynamicTexture("m4_raindropMaskTex", { width: 512, height: 256 }, scene, false);
    this.raindropTex.hasAlpha = true;
    this.raindropMat = new StandardMaterial("m4_raindropMaskMat", scene);
    this.raindropMat.diffuseTexture = this.raindropTex;
    this.raindropMat.emissiveTexture = this.raindropTex;
    this.raindropMat.opacityTexture = this.raindropTex;
    this.raindropMat.useAlphaFromDiffuseTexture = true;
    this.raindropMat.emissiveColor = new Color3(0.86, 0.93, 1.0);
    this.raindropMat.disableLighting = true;
    this.raindropMat.backFaceCulling = false;

    this.raindropGlassMesh = MeshBuilder.CreatePlane("m4_windshieldRaindrops", { width: 1.56, height: 0.68 }, scene);
    this.raindropGlassMesh.position.set(0.32, 0.14, 0.76);
    this.raindropGlassMesh.rotation.y = Math.PI; // face driver inside cab (-Z toward eye)
    this.raindropGlassMesh.material = this.raindropMat;
    this.raindropGlassMesh.parent = this.cab1pRoot;
    this.raindropGlassMesh.isPickable = false;

    // -----------------------------------------------------------------------
    // 3. Single 256×128 30 Hz Decimated Left Wing-Mirror RTT (+1 RTT mat, <= 24 draws!)
    // -----------------------------------------------------------------------
    this.mirrorProxyRoot = new TransformNode("m4_mirrorProxyRoot", scene);
    const makeProxy = (name: string, mesh: Mesh, hex: string) => {
      const m = mesh;
      m.name = name;
      m.material = sharedTrimMat;
      m.parent = this.mirrorProxyRoot;
      m.layerMask = MIRROR_PROXY_MASK;
      m.isPickable = false;
      const c = Color3.FromHexString(hex);
      const n = m.getTotalVertices();
      const cols = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        cols[i * 4 + 0] = c.r;
        cols[i * 4 + 1] = c.g;
        cols[i * 4 + 2] = c.b;
        cols[i * 4 + 3] = 1;
      }
      m.setVerticesData("color", cols);
      this.mirrorProxyMeshes.push(m);
      return m;
    };
    const pxRoad = MeshBuilder.CreateBox("mrp_road", { width: 9.0, height: 0.1, depth: 80.0 }, scene);
    pxRoad.position.set(2.2, 0.0, -38.0);
    makeProxy("mrp_road", pxRoad, "#3C4650");
    const pxLine = MeshBuilder.CreateBox("mrp_centerLine", { width: 0.22, height: 0.14, depth: 80.0 }, scene);
    pxLine.position.set(0.2, 0.02, -38.0);
    makeProxy("mrp_centerLine", pxLine, "#FACC15");
    const pxOcean = MeshBuilder.CreateBox("mrp_ocean", { width: 45.0, height: 0.1, depth: 80.0 }, scene);
    pxOcean.position.set(-24.0, -0.5, -38.0);
    makeProxy("mrp_ocean", pxOcean, "#4A7E96");
    const pxHills = MeshBuilder.CreateBox("mrp_hills", { width: 32.0, height: 14.0, depth: 80.0 }, scene);
    pxHills.position.set(24.0, 5.0, -38.0);
    makeProxy("mrp_hills", pxHills, "#365B3A");
    const pxFlank = MeshBuilder.CreateBox("mrp_vanFlank", { width: 0.18, height: 1.5, depth: 4.5 }, scene);
    pxFlank.position.set(-0.85, 1.0, -3.5);
    makeProxy("mrp_vanFlank", pxFlank, "#F1F5F9");
    const pxStripe = MeshBuilder.CreateBox("mrp_vanStripe", { width: 0.20, height: 0.3, depth: 4.5 }, scene);
    pxStripe.position.set(-0.86, 0.72, -3.5);
    makeProxy("mrp_vanStripe", pxStripe, "#0F766E");
    const pxSky = MeshBuilder.CreateBox("mrp_skyBackdrop", { width: 90.0, height: 42.0, depth: 1.0 }, scene);
    pxSky.position.set(0, 14.0, -78.0);
    makeProxy("mrp_skyBackdrop", pxSky, "#7FA9C8");
    const pxCar = MeshBuilder.CreateBox("mrp_trailingCar", { width: 1.7, height: 1.2, depth: 3.8 }, scene);
    pxCar.position.set(0.0, 0.7, -18.0);
    makeProxy("mrp_trailingCar", pxCar, "#E2E8F0");
    this.mirrorProxyRoot.setEnabled(false);

    this.mirrorCam = new FreeCamera("m4_mirrorRttCam", new Vector3(0, 2, 0), scene);
    this.mirrorCam.fov = 0.78;
    this.mirrorCam.minZ = 0.2;
    this.mirrorCam.maxZ = 160;
    this.mirrorCam.layerMask = MIRROR_PROXY_MASK;

    this.mirrorRtt = new RenderTargetTexture(
      "m4_leftMirrorRtt",
      { width: 256, height: 128 },
      scene,
      false,
      true,
    );
    this.mirrorRtt.activeCamera = this.mirrorCam;
    this.mirrorRtt.clearColor = new Color4(0.45, 0.62, 0.78, 1);
    this.mirrorRtt.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    this.mirrorRtt.renderList = [...this.mirrorProxyMeshes];
    scene.customRenderTargets.push(this.mirrorRtt);

    this.mirrorMat = new StandardMaterial("m4_leftMirrorMat", scene);
    this.mirrorMat.diffuseTexture = this.mirrorRtt;
    this.mirrorMat.emissiveTexture = this.mirrorRtt;
    this.mirrorMat.emissiveColor = new Color3(0.85, 0.90, 0.95);
    this.mirrorMat.disableLighting = true;
    this.mirrorMat.backFaceCulling = false;

    this.mirrorQuadMesh = MeshBuilder.CreatePlane("m4_leftMirrorGlass", { width: 0.24, height: 0.128 }, scene);
    this.mirrorQuadMesh.position.set(-0.555, -0.04, 0.63);
    this.mirrorQuadMesh.rotation.y = Math.PI + 0.30;
    this.mirrorQuadMesh.material = this.mirrorMat;
    this.mirrorQuadMesh.parent = this.cab1pRoot;
    this.mirrorQuadMesh.isPickable = false;

    // -----------------------------------------------------------------------
    // 4. T0 125cc Handlebar / Instrument Cowl (`scooter1pRoot`, 1:1 ±32°)
    // -----------------------------------------------------------------------
    this.scooter1pRoot = new TransformNode("m4_scooter1pRoot", scene);
    this.scooter1pRoot.parent = vehicleParent;
    this.scooter1pRoot.setEnabled(false);

    this.scooterHandlePivot = new TransformNode("m4_scooterHandlePivot", scene);
    this.scooterHandlePivot.parent = this.scooter1pRoot;
    this.scooterHandlePivot.position.set(0.0, -0.34, 0.56);

    const scParts: Mesh[] = [];
    const scCowl = MeshBuilder.CreateBox("m4_scCowl", { width: 0.42, height: 0.18, depth: 0.18 }, scene);
    scCowl.position.set(0, 0.0, 0.04);
    this.atlas.applyUv(scCowl, "cab_dash_grain");
    scParts.push(scCowl);
    const scLcd = MeshBuilder.CreateBox("m4_scLcd", { width: 0.26, height: 0.15, depth: 0.03 }, scene);
    scLcd.position.set(0, 0.03, -0.045);
    scLcd.rotation.x = 0.36;
    this.atlas.applyUvFrontZ(scLcd, "scooter_speedo", 0.26, 0.15);
    scParts.push(scLcd);
    const scBar = MeshBuilder.CreateCylinder("m4_scBar", { diameter: 0.032, height: 0.78, tessellation: 10 }, scene);
    scBar.rotation.z = Math.PI / 2;
    scBar.position.set(0, -0.01, -0.02);
    this.atlas.applyUv(scBar, "wiper_trim");
    scParts.push(scBar);
    for (const sx of [-0.34, 0.34] as const) {
      const grip = MeshBuilder.CreateCylinder(`m4_scGrip_${sx}`, { diameter: 0.042, height: 0.16, tessellation: 10 }, scene);
      grip.rotation.z = Math.PI / 2;
      grip.position.set(sx, -0.01, -0.02);
      this.atlas.applyUv(grip, "wiper_trim");
      scParts.push(grip);
      // Slimmed silver rear-view mirror stalks & oval heads
      const stalk = MeshBuilder.CreateCylinder(`m4_scMirSt_${sx}`, { diameter: 0.016, height: 0.24, tessellation: 8 }, scene);
      stalk.position.set(sx * 0.78, 0.13, 0.02);
      stalk.rotation.z = sx > 0 ? -0.28 : 0.28;
      this.atlas.applyUv(stalk, "wiper_trim");
      scParts.push(stalk);
      const mirHead = MeshBuilder.CreateBox(`m4_scMirHd_${sx}`, { width: 0.13, height: 0.075, depth: 0.02 }, scene);
      mirHead.position.set(sx * 1.02, 0.25, 0.02);
      this.atlas.applyUv(mirHead, "mirror_housing");
      scParts.push(mirHead);
    }
    const scMesh = Mesh.MergeMeshes(scParts, true, true, undefined, false, false)!;
    scMesh.name = "m4_scooter1pMesh";
    scMesh.material = this.atlas.material;
    scMesh.parent = this.scooterHandlePivot;
    scMesh.isPickable = false;

    this.paintRaindropMask(0, 0);
  }

  private paintRaindropMask(wetness01: number, bladeAngleRad: number): void {
    const ctx = this.raindropTex.getContext() as CanvasRenderingContext2D;
    const W = 512, H = 256;
    ctx.clearRect(0, 0, W, H);
    if (wetness01 > 0.02) {
      let seed = (this.lastRainSeed = (this.lastRainSeed + 7919) & 0x7fffffff);
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0xffffffff;
      };
      // Fine slanted specular glass rain streaks outside the wiper arc
      const streakCount = Math.round(55 + wetness01 * 120);
      for (let i = 0; i < streakCount; i++) {
        const x = rand() * W;
        const y = rand() * H;
        const len = 10 + rand() * 24;
        const dx = 1.5 + rand() * 2.2;
        const sg = ctx.createLinearGradient(x, y, x + dx, y + len);
        sg.addColorStop(0, "rgba(218,238,255,0)");
        sg.addColorStop(0.6, `rgba(222,240,255,${(0.24 + wetness01 * 0.28).toFixed(2)})`);
        sg.addColorStop(1, "rgba(235,248,255,0.55)");
        ctx.strokeStyle = sg;
        ctx.lineWidth = 0.8 + rand() * 0.6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx, y + len);
        ctx.stroke();
      }
      // ~40% smaller, sharper circular glass droplets with tiny bright specular bead dots!
      const dropCount = Math.round(140 + wetness01 * 260);
      for (let i = 0; i < dropCount; i++) {
        const x = rand() * W;
        const y = rand() * H;
        const r = 0.85 + rand() * 1.65;
        ctx.fillStyle = `rgba(182, 214, 240, ${(0.22 + wetness01 * 0.30).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(245, 252, 255, ${(0.45 + wetness01 * 0.36).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x - r * 0.3, y - r * 0.3, Math.max(0.45, r * 0.38), 0, Math.PI * 2);
        ctx.fill();
      }
      // Subtle top/bottom condensation haze band
      const mist = ctx.createLinearGradient(0, 0, 0, H);
      mist.addColorStop(0, `rgba(190,218,240,${(wetness01 * 0.16).toFixed(2)})`);
      mist.addColorStop(0.5, `rgba(190,218,240,${(wetness01 * 0.04).toFixed(2)})`);
      mist.addColorStop(1, `rgba(190,218,240,${(wetness01 * 0.16).toFixed(2)})`);
      ctx.fillStyle = mist;
      ctx.fillRect(0, 0, W, H);

      // Clear two curved wiper arcs across the glass using destination-out!
      if (bladeAngleRad > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = "destination-out";
        for (const pivX of [136, 356] as const) {
          ctx.beginPath();
          ctx.moveTo(pivX, 248);
          ctx.ellipse(pivX, 248, 200, 178, 0, Math.PI, Math.PI + Math.min(Math.PI, bladeAngleRad + 0.12), false);
          ctx.closePath();
          ctx.fillStyle = "rgba(0,0,0,0.95)";
          ctx.fill();
        }
        ctx.restore();
      }
    }
    this.raindropTex.update(false);
  }

  getWiperState(): WiperWetnessState {
    return this.wiperState;
  }

  getLastTelemetry(): CockpitTelemetryState | null {
    return this.lastTelemetry;
  }

  isActive(): boolean {
    return this.active;
  }

  getMaxWiperBladeAngleRad(): number {
    return Math.max(this.lasttelemetryPeakWiperRad, this.wiperState.bladeAngleRad);
  }

  getMirrorRttActiveDraws(): number {
    if (!this.active || !this.cab1pRoot.isEnabled()) return 0;
    return this.mirrorRtt.renderList?.length ?? 0;
  }

  /** Step cockpit pose, wiper/raindrop mask, exterior culling, and 30 Hz left mirror RTT. */
  update(input: M4CockpitUpdateInput): {
    readonly pose: ReturnType<typeof computeCockpitPose>;
    readonly cullExteriorCargo: boolean;
    readonly eyeWorld: Vector3;
    readonly targetWorld: Vector3;
  } {
    const pose = computeCockpitPose(
      input.tierId,
      input.steerRad,
      input.speedKmh,
      input.suspensionJolt ?? 0,
    );
    this.wiperState = stepWiperAndWetness(
      this.wiperState,
      input.wiperMode,
      input.rainIntensity01,
      input.dtSec,
    );
    if (this.wiperState.bladeAngleRad > this.lasttelemetryPeakWiperRad) {
      this.lasttelemetryPeakWiperRad = this.wiperState.bladeAngleRad;
    }
    const cullExteriorCargo = shouldCullExteriorCargoIn1p(input.perspective, input.tierId);
    this.active = input.perspective === "cockpit_1p";

    this.lastTelemetry = buildCockpitTelemetryState({
      tierId: input.tierId,
      perspective: input.perspective,
      pose,
      wiper: this.wiperState,
      speedKmh: input.speedKmh,
      headlightsOn: input.headlightsOn,
      blinkerLeftOn: input.blinkerLeftOn,
      blinkerRightOn: input.blinkerRightOn,
      tailLiftLocked: input.tailLiftLocked,
      reeferSetpointCelsius: input.reeferSetpointCelsius ?? null,
    });

    const isScooter = input.tierId === "TIER_0_SCOOTER_125";
    this.cab1pRoot.setEnabled(this.active && !isScooter);
    this.scooter1pRoot.setEnabled(this.active && isScooter);
    this.mirrorProxyRoot.setEnabled(this.active && !isScooter);

    if (this.active) {
      if (isScooter) {
        this.atlas.updateScooterSpeedo(input.speedKmh);
        this.scooter1pRoot.position.set(pose.eyeOffsetLocal.x, pose.eyeOffsetLocal.y - 0.12, pose.eyeOffsetLocal.z);
        this.scooterHandlePivot.rotation.y = pose.wheelVisualAngleRad;
      } else {
        this.cab1pRoot.position.set(pose.eyeOffsetLocal.x, pose.eyeOffsetLocal.y - 0.12, pose.eyeOffsetLocal.z);
        this.steeringWheelPivot.rotation.z = -pose.wheelVisualAngleRad;
        this.wiperLeftPivot.rotation.z = this.wiperState.bladeAngleRad;
        this.wiperRightPivot.rotation.z = this.wiperState.bladeAngleRad;

        this.rainAccum += input.dtSec;
        if (this.rainAccum >= 0.08 || input.dtSec === 0) {
          this.rainAccum = 0;
          this.raindropGlassMesh.setEnabled(this.wiperState.windshieldWetness01 > 0.015 || input.rainIntensity01 > 0.05);
          this.paintRaindropMask(Math.max(this.wiperState.windshieldWetness01, input.rainIntensity01 * 0.65), this.wiperState.bladeAngleRad);
        }

        // 30 Hz decimated mirror RTT refresh (strictly <= 24 draws via MIRROR_PROXY_MASK!)
        this.mirrorAccum += input.dtSec;
        if (this.mirrorAccum >= 1 / 30 || input.dtSec === 0) {
          this.mirrorAccum = 0;
          this.mirrorProxyRoot.position.set(input.vehicleX, input.vehicleY, input.vehicleZ);
          this.mirrorProxyRoot.rotation.y = input.vehicleYaw;
          if (input.skyHorizonRgb) {
            this.mirrorRtt.clearColor.set(
              input.skyHorizonRgb.r,
              input.skyHorizonRgb.g,
              input.skyHorizonRgb.b,
              1,
            );
          }
          const fx = Math.sin(input.vehicleYaw), fz = Math.cos(input.vehicleYaw);
          const rx = Math.cos(input.vehicleYaw), rz = -Math.sin(input.vehicleYaw);
          this.mirrorCam.position.set(
            input.vehicleX - rx * 1.15 + fx * 0.8,
            input.vehicleY + 1.48,
            input.vehicleZ - rz * 1.15 + fz * 0.8,
          );
          this.mirrorCam.setTarget(
            new Vector3(
              input.vehicleX - rx * 1.4 - fx * 28,
              input.vehicleY + 1.32,
              input.vehicleZ - rz * 1.4 - fz * 28,
            ),
          );
          this.mirrorRtt.resetRefreshCounter();
        }
      }
    }

    const fx = Math.sin(input.vehicleYaw), fz = Math.cos(input.vehicleYaw);
    const rx = Math.cos(input.vehicleYaw), rz = -Math.sin(input.vehicleYaw);
    const eyeWorld = new Vector3(
      input.vehicleX + rx * pose.eyeOffsetLocal.x + fx * pose.eyeOffsetLocal.z,
      input.vehicleY + pose.eyeOffsetLocal.y,
      input.vehicleZ + rz * pose.eyeOffsetLocal.x + fz * pose.eyeOffsetLocal.z,
    );
    const targetWorld = new Vector3(
      eyeWorld.x + fx * 18.0,
      eyeWorld.y - 1.35 + Math.sin(pose.cabPitchTiltRad) * 18.0,
      eyeWorld.z + fz * 18.0,
    );
    return { pose, cullExteriorCargo, eyeWorld, targetWorld };
  }

  /** Force wiper to exact mid-sweep angle & wet glass for deterministic screenshot/test checks. */
  forceWiperMidSweep(mode: WiperSpeedMode = "high", wetness01 = 0.88): WiperWetnessState {
    this.wiperState = createInitialWiperState();
    this.wiperState = { ...this.wiperState, windshieldWetness01: wetness01 };
    this.wiperState = stepWiperAndWetness(this.wiperState, mode, 0.9, 0.28);
    if (this.wiperState.bladeAngleRad > this.lasttelemetryPeakWiperRad) {
      this.lasttelemetryPeakWiperRad = this.wiperState.bladeAngleRad;
    }
    this.wiperLeftPivot.rotation.z = this.wiperState.bladeAngleRad;
    this.wiperRightPivot.rotation.z = this.wiperState.bladeAngleRad;
    this.raindropGlassMesh.setEnabled(true);
    this.paintRaindropMask(wetness01, this.wiperState.bladeAngleRad);
    return this.wiperState;
  }

  dispose(): void {
    this.cab1pRoot.dispose(false, true);
    this.scooter1pRoot.dispose(false, true);
    this.mirrorProxyRoot.dispose(false, true);
    this.mirrorRtt.dispose();
    this.mirrorCam.dispose();
    this.mirrorMat.dispose();
    this.raindropMat.dispose();
    this.raindropTex.dispose();
  }
}
