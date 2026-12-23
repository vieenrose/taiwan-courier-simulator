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
  PBRMaterial,
  RenderTargetTexture,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { M4CockpitLandmarkAtlas } from "./m4CockpitLandmarkAtlas.ts";
import { PbrMaterialLibraryV2 } from "../rendering/pbrMaterialLibraryV2.ts";
import { V20Wp3AssetsManager } from "./v20Wp3Assets.ts";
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
  /** M8.0: Canonical bore exposure in [0..1]; <= 0.45 dims headliner & A-pillars ~35%. */
  readonly boreExposure01?: number;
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
  readonly raindropMat: PBRMaterial;
  readonly raindropGlassMesh: Mesh;

  readonly mirrorRtt: RenderTargetTexture;
  readonly mirrorCam: FreeCamera;
  readonly mirrorMat: StandardMaterial;
  readonly mirrorQuadMesh: Mesh;
  readonly mirrorProxyRoot: TransformNode;
  private readonly mirrorSkyMesh: Mesh;
  private lastMirrorSkyR = -1;
  private lastMirrorSkyG = -1;
  private lastMirrorSkyB = -1;
  private readonly mirrorProxyMeshes: Mesh[] = [];
  private cabShellMesh: Mesh | null = null;
  private cabShellBaseColors: Float32Array | null = null;
  private headlinerVertIndices: number[] = [];
  private lastHeadlinerDimFactor = 1.0;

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

    // Upper instrument binnacle hood over gauge dials (raised cleanly so HEADLIGHT · ODO 14286 reads 100% unclipped!)
    const hood = MeshBuilder.CreateBox("m4_hood", { width: 0.56, height: 0.042, depth: 0.15 }, scene);
    hood.position.set(0.0, 0.004, 0.55);
    this.atlas.applyUv(hood, "cab_dash_grain");
    cabParts.push(hood);
    // M5.0: 1-segment chamfer bevel strips & rubber trim framing the binnacle hood
    const hoodFrontBevel = MeshBuilder.CreateBox("m4_hoodBevelF", { width: 0.56, height: 0.022, depth: 0.026 }, scene);
    hoodFrontBevel.position.set(0.0, -0.010, 0.478);
    hoodFrontBevel.rotation.x = 0.68;
    this.atlas.applyUv(hoodFrontBevel, "wiper_trim");
    cabParts.push(hoodFrontBevel);
    for (const sx of [-1, 1] as const) {
      const sideBevel = MeshBuilder.CreateBox(`m4_hoodBevelS_${sx}`, { width: 0.028, height: 0.085, depth: 0.15 }, scene);
      sideBevel.position.set(sx * 0.282, -0.030, 0.55);
      sideBevel.rotation.z = sx * -0.45;
      this.atlas.applyUv(sideBevel, "cab_dash_grain");
      cabParts.push(sideBevel);
      const sideCheek = MeshBuilder.CreateBox(`m4_hoodCheek_${sx}`, { width: 0.022, height: 0.16, depth: 0.12 }, scene);
      sideCheek.position.set(sx * 0.252, -0.124, 0.535);
      this.atlas.applyUv(sideCheek, "wiper_trim");
      cabParts.push(sideCheek);
    }

    // WP20.5c-1: Recessed flat display planes sitting 12 mm CLEAR in front of rounded lofted cockpit_lhd_v2.glb
    // binnacle (`zMin=0.498`) & tablet cradle (`zMin=0.486`) — ZERO occlusion, ZERO sharp bricks!
    const displayParts: Mesh[] = [];
    const cluster = MeshBuilder.CreateBox("m4_cluster", { width: 0.39, height: 0.142, depth: 0.008 }, scene);
    cluster.position.set(0.0, -0.100, 0.486);
    cluster.rotation.x = 0.08;
    this.atlas.applyUvFrontZ(cluster, "cab_cluster_gauges", 0.39, 0.142);
    displayParts.push(cluster);

    const gps = MeshBuilder.CreateBox("m4_gps", { width: 0.242, height: 0.168, depth: 0.008 }, scene);
    gps.position.set(0.45, -0.150, 0.474);
    gps.rotation.x = 0.05;
    gps.rotation.y = -0.24;
    this.atlas.applyUvFrontZ(gps, "gps_mini_map", 0.242, 0.168);
    displayParts.push(gps);
    for (const dp of displayParts) {
      const n = dp.getTotalVertices();
      const cs = new Float32Array(n * 4);
      cs.fill(1);
      dp.setVerticesData("color", cs);
    }
    const cabDisplays = Mesh.MergeMeshes(displayParts, true, true, undefined, false, false)!;
    cabDisplays.name = "m4_cab1pDisplays";
    cabDisplays.material = this.atlas.material;
    cabDisplays.parent = this.cab1pRoot;
    cabDisplays.isPickable = false;

    // M5.0: Tucked inner A-pillar trim strictly inside exterior `cv_aPillar` (ZERO protruding black triangle!)
    const pillarL = MeshBuilder.CreateBox("m4_aPilL", { width: 0.044, height: 0.68, depth: 0.042 }, scene);
    pillarL.position.set(-0.34, 0.03, 0.72);
    pillarL.rotation.x = -0.55;
    pillarL.rotation.z = -0.06;
    this.atlas.applyUv(pillarL, "cab_dash_grain");
    cabParts.push(pillarL);
    // Dark rubber windshield gasket + 1-segment inner chamfer along left A-pillar
    const gasketL = MeshBuilder.CreateBox("m4_gasketL", { width: 0.018, height: 0.66, depth: 0.020 }, scene);
    gasketL.position.set(-0.312, 0.03, 0.725);
    gasketL.rotation.x = -0.55;
    gasketL.rotation.z = -0.06;
    this.atlas.applyUv(gasketL, "wiper_trim");
    cabParts.push(gasketL);

    const pillarR = MeshBuilder.CreateBox("m4_aPilR", { width: 0.044, height: 0.68, depth: 0.042 }, scene);
    pillarR.position.set(1.10, 0.03, 0.72);
    pillarR.rotation.x = -0.55;
    pillarR.rotation.z = 0.06;
    this.atlas.applyUv(pillarR, "cab_dash_grain");
    cabParts.push(pillarR);
    const gasketR = MeshBuilder.CreateBox("m4_gasketR", { width: 0.018, height: 0.66, depth: 0.020 }, scene);
    gasketR.position.set(1.072, 0.03, 0.725);
    gasketR.rotation.x = -0.55;
    gasketR.rotation.z = 0.06;
    this.atlas.applyUv(gasketR, "wiper_trim");
    cabParts.push(gasketR);

    // Upper windshield sun-visor header strip + rubber top gasket trim (strictly inside outer cab width!)
    const header = MeshBuilder.CreateBox("m4_header", { width: 1.44, height: 0.08, depth: 0.12 }, scene);
    header.position.set(0.38, 0.365, 0.66);
    this.atlas.applyUv(header, "cab_dash_grain");
    cabParts.push(header);
    const gasketTop = MeshBuilder.CreateBox("m4_gasketTop", { width: 1.38, height: 0.020, depth: 0.022 }, scene);
    gasketTop.position.set(0.38, 0.322, 0.71);
    this.atlas.applyUv(gasketTop, "wiper_trim");
    cabParts.push(gasketTop);
    const dashLip = MeshBuilder.CreateBox("m4_dashLip", { width: 1.70, height: 0.022, depth: 0.032 }, scene);
    dashLip.position.set(0.32, -0.182, 0.525);
    dashLip.rotation.x = 0.58;
    this.atlas.applyUv(dashLip, "wiper_trim");
    cabParts.push(dashLip);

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

    // M6.0: Bake vertex colors on all merged cab parts (white for dials/GPS, subtle AO + sun-visor contours on headliner!)
    const paintCabVerts = (mesh: Mesh, fn: (x: number, y: number, z: number) => [number, number, number]) => {
      const pos = mesh.getVerticesData("position");
      if (!pos) return;
      const n = pos.length / 3;
      const cols = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const [r, g, b] = fn(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
        cols[i * 4 + 0] = r;
        cols[i * 4 + 1] = g;
        cols[i * 4 + 2] = b;
        cols[i * 4 + 3] = 1;
      }
      mesh.setVerticesData("color", cols);
    };
    for (const part of cabParts) {
      if (part.name === "m4_header") {
        // Subtle top-edge AO gradient + twin recessed sun-visor contour bands across the headliner
        paintCabVerts(part, (x, y, z) => {
          const topAo = y > 0 ? 0.56 : 0.88;
          const frontAo = z > 0 ? 0.82 : 1.0;
          const edgeAo = Math.abs(x) > 0.58 ? 0.78 : 1.0;
          // Recessed sun-visor contour zones (left driver visor & right passenger visor)
          const inLeftVisor = x > -0.58 && x < -0.14;
          const inRightVisor = x > 0.14 && x < 0.58;
          const visorShade = (inLeftVisor || inRightVisor) && y <= 0.01 ? 0.74 : 1.0;
          const v = Math.max(0.38, Math.min(0.95, topAo * frontAo * edgeAo * visorShade));
          return [v, v * 0.985, v * 0.95];
        });
      } else if (part.name === "m4_aPilL" || part.name === "m4_aPilR") {
        // Gentle top-to-bottom AO blending A-pillars into headliner edge
        paintCabVerts(part, (_x, y) => {
          const t = Math.max(0, Math.min(1, (y + 0.34) / 0.68));
          const v = 0.92 - t * 0.32;
          return [v, v * 0.985, v * 0.96];
        });
      } else {
        paintCabVerts(part, () => [1, 1, 1]);
      }
    }

    const headlinerIdx: number[] = [];
    let vertCursor = 0;
    for (const part of cabParts) {
      const nVerts = part.getTotalVertices();
      if (part.name === "m4_header" || part.name === "m4_aPilL" || part.name === "m4_aPilR") {
        for (let k = 0; k < nVerts; k++) headlinerIdx.push(vertCursor + k);
      }
      vertCursor += nVerts;
    }
    const cabShell = Mesh.MergeMeshes(cabParts, true, true, undefined, false, false)!;
    cabShell.name = "m4_cab1pShell";
    cabShell.material = this.atlas.material;
    cabShell.parent = this.cab1pRoot;
    cabShell.isPickable = false;
    this.cabShellMesh = cabShell;
    this.headlinerVertIndices = headlinerIdx;
    const baseCols = cabShell.getVerticesData("color");
    this.cabShellBaseColors = baseCols ? Float32Array.from(baseCols) : null;

    // M6.4b: Restore steering wheel to -0.288 so FUEL 78%, D3, 52, 120, 6000 & ODO sit 100% unoccluded with clear margin above rim!
    this.steeringWheelPivot = new TransformNode("m4_steeringWheelPivot", scene);
    this.steeringWheelPivot.parent = this.cab1pRoot;
    this.steeringWheelPivot.position.set(0.0, -0.288, 0.42);
    this.steeringWheelPivot.rotation.x = -0.42;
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
    // 2. Shared `pbrV2_windshieldRain` Interior Raindrop Glass Quad (reclaims legacy m4_raindropMaskMat!)
    // -----------------------------------------------------------------------
    const rainMat = PbrMaterialLibraryV2.forScene(scene).get("pbrV2_windshieldRain");
    this.raindropMat = rainMat;
    this.raindropTex = (rainMat.albedoTexture as DynamicTexture);

    // WP20.3: asynchronously mount sculpted beveled cockpit_lhd_v2.glb over legacy boxy shell!
    void V20Wp3AssetsManager.forScene(scene).mountCockpit1P(this.cab1pRoot, [
      cabShell,
      this.steeringWheelPivot,
      this.wiperLeftPivot,
      this.wiperRightPivot,
    ]);

    // WP20.5c-1: Keep raindrop glass strictly inside the clear windshield aperture (below black header!)
    this.raindropGlassMesh = MeshBuilder.CreatePlane("m4_windshieldRaindrops", { width: 1.48, height: 0.56 }, scene);
    this.raindropGlassMesh.position.set(0.38, 0.045, 0.745);
    this.raindropGlassMesh.rotation.set(0.55, Math.PI, 0); // tilted parallel to A-pillars, facing driver (-Z)
    this.raindropGlassMesh.material = this.raindropMat;
    this.raindropGlassMesh.parent = this.cab1pRoot;
    this.raindropGlassMesh.isPickable = false;

    // -----------------------------------------------------------------------
    // 3. Single 256×128 30 Hz Decimated Left Wing-Mirror RTT (EXACTLY 8 draws, +0 new mats!)
    //    WP20.5c-1: Real textured PBR asphalt/grass/guardrail + unlit stormy sky/ocean/car,
    //    mirror camera shifted clear of the van body so ZERO white slab clips the mirror!
    // -----------------------------------------------------------------------
    const pbrLib = PbrMaterialLibraryV2.forScene(scene);
    const mirrorEmisMat = pbrLib.get("pbrV2_vertexEmissive");
    const mirrorAsphaltMat = pbrLib.get("pbrV2_asphaltApron");
    const mirrorGrassMat = pbrLib.get("pbrV2_grassSlope");
    const mirrorConcreteMat = pbrLib.get("pbrV2_concreteWall");
    void sharedTrimMat;
    this.mirrorProxyRoot = new TransformNode("m4_mirrorProxyRoot", scene);
    const makeProxy = (name: string, mesh: Mesh, hex: string, topHex?: string, matOverride?: PBRMaterial, uvScale = 0) => {
      const m = mesh;
      m.name = name;
      m.material = matOverride ?? mirrorEmisMat;
      m.parent = this.mirrorProxyRoot;
      m.layerMask = MIRROR_PROXY_MASK;
      m.isPickable = false;
      if (uvScale > 0) {
        const uv = m.getVerticesData("uv");
        if (uv) {
          const out = new Float32Array(uv.length);
          for (let i = 0; i < uv.length; i++) out[i] = uv[i]! * uvScale;
          m.setVerticesData("uv", out);
        }
      }
      const cBot = Color3.FromHexString(hex);
      const cTop = topHex ? Color3.FromHexString(topHex) : cBot;
      const pos = m.getVerticesData("position");
      const n = m.getTotalVertices();
      let minY = Infinity, maxY = -Infinity;
      if (pos) {
        for (let i = 0; i < n; i++) {
          const y = pos[i * 3 + 1]!;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      const span = Math.max(0.01, maxY - minY);
      const cols = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const t = pos && topHex ? Math.max(0, Math.min(1, (pos[i * 3 + 1]! - minY) / span)) : 0;
        cols[i * 4 + 0] = cBot.r + (cTop.r - cBot.r) * t;
        cols[i * 4 + 1] = cBot.g + (cTop.g - cBot.g) * t;
        cols[i * 4 + 2] = cBot.b + (cTop.b - cBot.b) * t;
        cols[i * 4 + 3] = 1;
      }
      m.setVerticesData("color", cols);
      this.mirrorProxyMeshes.push(m);
      return m;
    };
    // 1. Storm-sky vertical gradient backdrop behind horizon
    const pxSky = MeshBuilder.CreateBox("mrp_skyBackdrop", { width: 280.0, height: 110.0, depth: 1.0 }, scene);
    pxSky.position.set(0, 38.0, -180.0);
    this.mirrorSkyMesh = makeProxy("mrp_skyBackdrop", pxSky, "#96AEC2", "#587088");
    // 2. Coastal Pacific ocean strip on far left
    const pxOcean = MeshBuilder.CreateBox("mrp_ocean", { width: 150.0, height: 0.2, depth: 185.0 }, scene);
    pxOcean.position.set(-84.0, -0.35, -90.0);
    makeProxy("mrp_ocean", pxOcean, "#34647B", "#4F8196");
    // 3. Real textured undulating coastal green hillside (`pbrV2_grassSlope` w/ lifted RTT env fill!)
    const pxHills = MeshBuilder.CreateBox("mrp_hills", { width: 64.0, height: 22.0, depth: 185.0 }, scene);
    pxHills.position.set(34.0, 7.5, -90.0);
    makeProxy("mrp_hills", pxHills, "#9CB58D", "#C4D6AE", mirrorGrassMat, 14);
    // 4. Real textured wet slate highway asphalt lane (`pbrV2_asphaltApron` w/ lifted RTT env fill!)
    const pxRoad = MeshBuilder.CreateBox("mrp_road", { width: 11.0, height: 0.14, depth: 185.0 }, scene);
    pxRoad.position.set(-2.6, -0.04, -90.0);
    makeProxy("mrp_road", pxRoad, "#C4CDD6", "#DCE4EC", mirrorAsphaltMat, 12);
    // 5. Crisp amber-yellow center lane stripe
    const pxLine = MeshBuilder.CreateBox("mrp_centerLine", { width: 0.24, height: 0.18, depth: 185.0 }, scene);
    pxLine.position.set(-1.1, 0.01, -90.0);
    makeProxy("mrp_centerLine", pxLine, "#E0B434");
    // 6. Textured pale-grey concrete W-beam highway guardrail lining left shoulder
    const pxRail = MeshBuilder.CreateBox("mrp_guardrail", { width: 0.34, height: 0.88, depth: 185.0 }, scene);
    pxRail.position.set(-7.8, 0.56, -90.0);
    makeProxy("mrp_guardrail", pxRail, "#C8D0D8", "#E6ECF2", mirrorConcreteMat, 14);
    // 7. Real textured subtropical coastal canopy band along right ridge
    const pxTrees = MeshBuilder.CreateBox("mrp_treeBand", { width: 12.0, height: 9.0, depth: 185.0 }, scene);
    pxTrees.position.set(8.2, 4.4, -90.0);
    makeProxy("mrp_treeBand", pxTrees, "#749468", "#9BB889", mirrorGrassMat, 10);
    // 8. Trailing passenger sedan behind us
    const pxCar = MeshBuilder.CreateBox("mrp_trailingCar", { width: 1.75, height: 1.25, depth: 3.9 }, scene);
    pxCar.position.set(-3.4, 0.68, -24.0);
    makeProxy("mrp_trailingCar", pxCar, "#687482", "#B4BFC8");
    this.mirrorProxyRoot.setEnabled(false);

    this.mirrorCam = new FreeCamera("m4_mirrorRttCam", new Vector3(0, 2, 0), scene);
    this.mirrorCam.fov = 0.68;
    this.mirrorCam.minZ = 0.4;
    this.mirrorCam.maxZ = 400;
    this.mirrorCam.layerMask = MIRROR_PROXY_MASK;

    this.mirrorRtt = new RenderTargetTexture(
      "m4_leftMirrorRtt",
      { width: 256, height: 128 },
      scene,
      false,
      true,
    );
    this.mirrorRtt.activeCamera = this.mirrorCam;
    this.mirrorRtt.clearColor = new Color4(0.55, 0.68, 0.79, 1);
    this.mirrorRtt.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    this.mirrorRtt.renderList = [...this.mirrorProxyMeshes];
    let prevFogEnabled = true;
    let prevEnvInt = 1.0;
    this.mirrorRtt.onBeforeRenderObservable.add(() => {
      prevFogEnabled = scene.fogEnabled;
      prevEnvInt = scene.environmentIntensity;
      scene.fogEnabled = false;
      scene.environmentIntensity = Math.max(prevEnvInt, 2.35);
    });
    this.mirrorRtt.onAfterRenderObservable.add(() => {
      scene.fogEnabled = prevFogEnabled;
      scene.environmentIntensity = prevEnvInt;
    });
    scene.customRenderTargets.push(this.mirrorRtt);

    this.mirrorMat = new StandardMaterial("m4_leftMirrorMat", scene);
    this.mirrorMat.diffuseTexture = this.mirrorRtt;
    this.mirrorMat.emissiveTexture = this.mirrorRtt;
    this.mirrorMat.emissiveColor = new Color3(0.95, 0.97, 1.0);
    this.mirrorMat.disableLighting = true;
    this.mirrorMat.backFaceCulling = false;

    this.mirrorQuadMesh = MeshBuilder.CreatePlane("m4_leftMirrorGlass", { width: 0.24, height: 0.132 }, scene);
    this.mirrorQuadMesh.position.set(-0.57, -0.04, 0.63);
    this.mirrorQuadMesh.rotation.y = Math.PI + 0.26;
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
    // M5.0: Tapered/chamfered LCD central fairing shroud (+24 tris inside existing T0 mesh, 0 extra draws!)
    const scCowl = MeshBuilder.CreateBox("m4_scCowl", { width: 0.40, height: 0.17, depth: 0.17 }, scene);
    {
      const pos = scCowl.getVerticesData("position");
      if (pos) {
        for (let i = 0; i < pos.length; i += 3) {
          const x = pos[i]!;
          const y = pos[i + 1]!;
          const z = pos[i + 2]!;
          // Taper upper crown narrower and rake top slightly toward rider for sleek scooter fairing
          if (y > 0) {
            pos[i] = x * 0.78;
            pos[i + 2] = z * 0.86;
          }
          if (z > 0) {
            pos[i] = pos[i]! * 0.84;
          }
        }
        scCowl.setVerticesData("position", pos);
        scCowl.createNormals(false);
      }
    }
    scCowl.position.set(0, 0.0, 0.04);
    this.atlas.applyUv(scCowl, "cab_dash_grain");
    scParts.push(scCowl);
    // Chamfered brow visor lip & sculpted side winglet cheeks framing the LCD screen
    const scVisor = MeshBuilder.CreateBox("m4_scVisor", { width: 0.28, height: 0.022, depth: 0.09 }, scene);
    scVisor.position.set(0, 0.092, 0.015);
    scVisor.rotation.x = 0.34;
    this.atlas.applyUv(scVisor, "wiper_trim");
    scParts.push(scVisor);
    for (const sx of [-1, 1] as const) {
      const cheek = MeshBuilder.CreateBox(`m4_scCheek_${sx}`, { width: 0.055, height: 0.13, depth: 0.12 }, scene);
      cheek.position.set(sx * 0.19, -0.01, 0.02);
      cheek.rotation.z = sx * 0.34;
      cheek.rotation.y = sx * -0.22;
      this.atlas.applyUv(cheek, "cab_dash_grain");
      scParts.push(cheek);
    }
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
    const sz = this.raindropTex.getSize();
    const W = sz.width, H = sz.height;
    ctx.clearRect(0, 0, W, H);
    if (wetness01 > 0.02) {
      let seed = (this.lastRainSeed = (this.lastRainSeed + 7919) & 0x7fffffff);
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0xffffffff;
      };
      // WP20.5c-1: High-contrast delicate micro-droplet beaded wet glass vs crystal-clear polar wiper fan arcs!
      ctx.fillStyle = `rgba(176, 206, 232, ${(0.045 + wetness01 * 0.065).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);

      // Delicate glistening wind-sheared micro-droplets (subtle refraction crescent + crisp pinpoint glint)
      const microCount = Math.round(1600 + wetness01 * 1800);
      for (let i = 0; i < microCount; i++) {
        const x = rand() * W;
        const y = rand() * H;
        const r = 0.75 + Math.pow(rand(), 1.9) * 2.1;
        // Subtle lower refraction rim
        ctx.fillStyle = `rgba(16, 34, 54, ${(0.18 + wetness01 * 0.16).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x, y + r * 0.22, r * 1.04, 0, Math.PI * 2);
        ctx.fill();
        // Translucent lens body
        ctx.fillStyle = `rgba(216, 238, 255, ${(0.20 + wetness01 * 0.22).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        // Crisp pinpoint top specular glint
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.68 + wetness01 * 0.26).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x - r * 0.26, y - r * 0.30, Math.max(0.45, r * 0.34), 0, Math.PI * 2);
        ctx.fill();
      }
      // Subtle short wind-angled droplets along outer edges (no wispy vertical header streaks!)
      const rivCount = Math.round(8 + wetness01 * 10);
      for (let i = 0; i < rivCount; i++) {
        const sideRight = rand() > 0.45;
        let rx = sideRight ? W * (0.68 + rand() * 0.30) : W * (0.02 + rand() * 0.24);
        let ry = H * (0.16 + rand() * 0.40);
        const steps = 5 + Math.floor(rand() * 7);
        ctx.strokeStyle = `rgba(225, 245, 255, ${(0.22 + wetness01 * 0.20).toFixed(2)})`;
        ctx.lineWidth = 0.9 + rand() * 0.7;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        for (let s = 0; s < steps; s++) {
          rx += (sideRight ? 1.5 : -1.5) + (rand() - 0.5) * 1.8;
          ry += 3.0 + rand() * 4.0;
          ctx.lineTo(rx, ry);
        }
        ctx.stroke();
      }

      // Polar dual-wiper semicircular fan sweep mask (wide overlapping clear arcs — no center cut wall!)
      const sweepAng = Math.min(Math.PI * 0.94, Math.max(1.24, bladeAngleRad + 0.52));
      const pivs: readonly number[] = [W * 0.24, W * 0.70];
      const pivY = H * 0.98;
      const radX = W * 0.34;
      const radY = H * 0.80;
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      for (const pivX of pivs) {
        ctx.beginPath();
        ctx.moveTo(pivX, pivY);
        ctx.ellipse(pivX, pivY, radX, radY, 0, Math.PI, Math.PI + sweepAng, false);
        ctx.closePath();
        ctx.fillStyle = "rgba(0,0,0,0.98)";
        ctx.fill();
      }
      ctx.restore();

      // Beaded water ridge cleanly outlining the swept semicircular fan arcs!
      ctx.save();
      ctx.strokeStyle = `rgba(235, 248, 255, ${(0.42 + wetness01 * 0.28).toFixed(2)})`;
      ctx.lineWidth = 2.8;
      for (const pivX of pivs) {
        ctx.beginPath();
        ctx.ellipse(pivX, pivY, radX + 1.5, radY + 1.5, 0, Math.PI, Math.PI + sweepAng, false);
        ctx.stroke();
      }
      ctx.restore();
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
    // WP20.5c-1: Suppress legacy exterior rain-curtain billboards whenever 1P cockpit is active
    // (stops 4 vertical white airbrush bars dropping straight across the dark cab header!)
    if (this.active) {
      for (const nm of ["rainStreakCurtain", "windshieldRainOverlay", "sideWindowRainStreaks", "m4_rainStreakCone"]) {
        const em = this.scene.getMeshByName(nm);
        if (em && em.isEnabled()) em.setEnabled(false);
      }
    }

    if (this.active) {
      if (isScooter) {
        this.atlas.updateScooterSpeedo(input.speedKmh);
        this.scooter1pRoot.position.set(pose.eyeOffsetLocal.x, pose.eyeOffsetLocal.y - 0.12, pose.eyeOffsetLocal.z);
        this.scooterHandlePivot.rotation.y = pose.wheelVisualAngleRad;
      } else {
        // M8.0: Dim upper beige cab headliner & A-pillars ~35% inside dark tunnel bore (exposure <= 0.45)
        const dimFactor = typeof input.boreExposure01 === "number" && input.boreExposure01 <= 0.45 ? 0.65 : 1.0;
        if (this.cabShellMesh && this.cabShellBaseColors && Math.abs(dimFactor - this.lastHeadlinerDimFactor) > 0.01) {
          this.lastHeadlinerDimFactor = dimFactor;
          const outCols = Float32Array.from(this.cabShellBaseColors);
          for (const vi of this.headlinerVertIndices) {
            outCols[vi * 4 + 0] = this.cabShellBaseColors[vi * 4 + 0]! * dimFactor;
            outCols[vi * 4 + 1] = this.cabShellBaseColors[vi * 4 + 1]! * dimFactor;
            outCols[vi * 4 + 2] = this.cabShellBaseColors[vi * 4 + 2]! * dimFactor;
          }
          this.cabShellMesh.setVerticesData("color", outCols);
        }
        this.cab1pRoot.position.set(pose.eyeOffsetLocal.x, pose.eyeOffsetLocal.y - 0.12, pose.eyeOffsetLocal.z);
        this.steeringWheelPivot.rotation.z = -pose.wheelVisualAngleRad;
        this.wiperLeftPivot.rotation.z = this.wiperState.bladeAngleRad;
        this.wiperRightPivot.rotation.z = this.wiperState.bladeAngleRad;
        const wp3Mgr = V20Wp3AssetsManager.forScene(this.scene);
        const wp3Sw = wp3Mgr.getCockpitSteeringWheelNode();
        if (wp3Sw) {
          wp3Sw.rotationQuaternion = null;
          wp3Sw.rotation.set(0.28, 0, -pose.wheelVisualAngleRad);
        }
        const wp3Wipers = wp3Mgr.getCockpitWiperNodes();
        if (wp3Wipers.left) {
          wp3Wipers.left.rotationQuaternion = null;
          wp3Wipers.left.rotation.z = this.wiperState.bladeAngleRad;
        }
        if (wp3Wipers.right) {
          wp3Wipers.right.rotationQuaternion = null;
          wp3Wipers.right.rotation.z = this.wiperState.bladeAngleRad;
        }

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
            const sr = Math.max(0, Math.min(1, input.skyHorizonRgb.r));
            const sg = Math.max(0, Math.min(1, input.skyHorizonRgb.g));
            const sb = Math.max(0, Math.min(1, input.skyHorizonRgb.b));
            this.mirrorRtt.clearColor.set(sr, sg, sb, 1);
            if (
              Math.abs(sr - this.lastMirrorSkyR) +
                Math.abs(sg - this.lastMirrorSkyG) +
                Math.abs(sb - this.lastMirrorSkyB) > 0.015
            ) {
              this.lastMirrorSkyR = sr;
              this.lastMirrorSkyG = sg;
              this.lastMirrorSkyB = sb;
              const n = this.mirrorSkyMesh.getTotalVertices();
              const cols = new Float32Array(n * 4);
              for (let i = 0; i < n; i++) {
                cols[i * 4 + 0] = sr;
                cols[i * 4 + 1] = sg;
                cols[i * 4 + 2] = sb;
                cols[i * 4 + 3] = 1;
              }
              this.mirrorSkyMesh.setVerticesData("color", cols);
            }
          }
          const fx = Math.sin(input.vehicleYaw), fz = Math.cos(input.vehicleYaw);
          const rx = Math.cos(input.vehicleYaw), rz = -Math.sin(input.vehicleYaw);
          this.mirrorCam.position.set(
            input.vehicleX - rx * 1.48 + fx * 0.68,
            input.vehicleY + 1.56,
            input.vehicleZ - rz * 1.48 + fz * 0.68,
          );
          this.mirrorCam.setTarget(
            new Vector3(
              input.vehicleX - rx * 2.85 - fx * 34,
              input.vehicleY + 1.44,
              input.vehicleZ - rz * 2.85 - fz * 34,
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
    const wp3Wipers = V20Wp3AssetsManager.forScene(this.scene).getCockpitWiperNodes();
    if (wp3Wipers.left) {
      wp3Wipers.left.rotationQuaternion = null;
      wp3Wipers.left.rotation.z = this.wiperState.bladeAngleRad;
    }
    if (wp3Wipers.right) {
      wp3Wipers.right.rotationQuaternion = null;
      wp3Wipers.right.rotation.z = this.wiperState.bladeAngleRad;
    }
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
