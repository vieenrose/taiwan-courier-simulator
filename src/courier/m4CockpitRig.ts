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
  AbstractMesh,
  Color3,
  Color4,
  DynamicTexture,
  FreeCamera,
  Frustum,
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
import { IS_AA_MODE } from "../quality";
import { M13CabInteriorRuntime, type M13CabDynamicsTelemetrySnapshot } from "../rendering/m13AaRuntime";
import { M13AaAssetsManager } from "../rendering/m13AaAssetsManager";
import { M14AaAtmosphereController } from "../rendering/m14AaAtmosphereRuntime";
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

/** GLB wiper geometry is authored mid-glass; this offset seats both blades flat on the dry cowl at phase zero. */
const WP3_WIPER_PARK_OFFSET_RAD = -0.60;
const WP3_WIPER_PARK_Y = -0.14;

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
  /** M12.6: live cab telemetry into binnacle MFD + GPS (gear/speed/rpm/fuel/station). */
  readonly gearLabel?: string;
  readonly rpm?: number;
  readonly fuelPct?: number;
  readonly odometerKm?: number;
  readonly stationM?: number;
  readonly totalStationM?: number;
  readonly headingDeg?: number;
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
  readonly rightMirrorRtt: RenderTargetTexture | null = null;
  readonly curbMirrorRtt: RenderTargetTexture | null = null;
  private readonly rightMirrorCam: FreeCamera | null = null;
  private readonly rightMirrorMat: StandardMaterial | null = null;
  private readonly rightMirrorQuadMesh: Mesh | null = null;
  private readonly curbMirrorCam: FreeCamera | null = null;
  private readonly curbMirrorMat: StandardMaterial | null = null;
  private readonly curbMirrorDiscMesh: Mesh | null = null;
  private readonly cabCharmPivot: TransformNode | null = null;
  private aaShowcaseOverride: {
    turnSignal?: "off" | "left" | "right" | "hazard";
    wiperMode?: "off" | "intermittent" | "low" | "high";
    exhaustBrake?: "off" | "stage1_exhaust" | "stage2_retarder";
    steeringWheelDeg?: number;
    longitudinalG?: number;
    lateralG?: number;
  } | null = null;
  private m15Cab6Dof: {
    heaveM: number;
    pitchRad: number;
    rollRad: number;
    surgeM: number;
    swayM: number;
    charmPitchRad: number;
    charmRollRad: number;
  } | null = null;
  private m15CabSettlementPinned = false;
  private m15CabViewTrimDeg = 0;
  private m15CabEyeLiftM = 0;
  readonly m13CabDynamics = new M13CabInteriorRuntime();
  private lastCabDynamicsSnapshot: M13CabDynamicsTelemetrySnapshot | null = null;
  private prevSpeedMpsForG = 0;
  private prevYawForG = 0;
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
  private cabDisplaysMesh: Mesh | null = null;
  private wp3SwBaseY: number | null = null;
  private liveWorldMirror = false;
  private liveMirrorLastRefreshMs = -1e9;
  private liveMirrorLastX = Number.NaN;
  private liveMirrorLastZ = Number.NaN;
  private liveMirrorLastYaw = Number.NaN;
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

    // M12.7 P0-A addendum / M13.3 AA: GPS display quad rigidly canted +16.0 deg yaw & +5.7 deg pitch toward the LHD driver eye.
    // In AA mode, seated flush inside `gps_cradle_root` (0.355, -0.100, 0.488) cleanly clear of `mirror_R` & `mirror_curb_convex`.
    const gps = MeshBuilder.CreateBox("m4_gps", { width: IS_AA_MODE ? 0.194 : 0.198, height: IS_AA_MODE ? 0.132 : 0.136, depth: 0.008 }, scene);
    gps.position.set(IS_AA_MODE ? 0.355 : 0.381, IS_AA_MODE ? -0.126 : -0.123, IS_AA_MODE ? 0.484 : 0.467);
    gps.rotation.set(0.10, 0.28, 0);
    this.atlas.applyUvFrontZ(gps, "gps_mini_map", IS_AA_MODE ? 0.194 : 0.198, IS_AA_MODE ? 0.132 : 0.136);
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
    // M12.6: lift the live MFD/GPS cluster slightly to clear the upper steering-wheel rim.
    cabDisplays.position.y = 0.026;
    this.cabDisplaysMesh = cabDisplays;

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

    // WP20.3 / M13.3: Mount AA Hero 1P Cab (`m13_hero_cab_1p.glb`) in `?aa=1` mode, else legacy `cockpit_lhd_v2.glb`.
    if (IS_AA_MODE) {
      void M13AaAssetsManager.forScene(scene).mountHeroCab1P(
        this.cab1pRoot,
        [cabShell, this.steeringWheelPivot, this.wiperLeftPivot, this.wiperRightPivot],
        (pivots) => {
          this.m13CabDynamics.bindPivotNodes({
            charmPivot: pivots.get("cab_charm_pivot") ?? null,
            turnStalk: pivots.get("sw_stalk_turn") ?? null,
            wiperStalk: pivots.get("sw_stalk_wiper") ?? null,
            exhaustStalk: pivots.get("sw_stalk_exhaust") ?? null,
            steeringWheelHub: pivots.get("steering_wheel_hub") ?? null,
            pedalAccel: pivots.get("pedal_accel") ?? null,
            pedalBrake: pivots.get("pedal_brake") ?? null,
            pedalClutch: pivots.get("pedal_clutch") ?? null,
          });
        },
      );
    } else {
      void V20Wp3AssetsManager.forScene(scene).mountCockpit1P(this.cab1pRoot, [
        cabShell,
        this.steeringWheelPivot,
        this.wiperLeftPivot,
        this.wiperRightPivot,
      ]);
    }

    // WP20.5c-1 / M12.7: Keep raindrop glass extending cleanly above the raised visor aperture (no mid-sky top seam).
    this.raindropGlassMesh = MeshBuilder.CreatePlane("m4_windshieldRaindrops", { width: 1.56, height: 0.80 }, scene);
    this.raindropGlassMesh.position.set(0.38, 0.145, 0.745);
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
    // 6. WP20.5d: Galvanized W-beam guardrail on dark steel posts (every 3 m) over a concrete curb (1 merged draw)
    {
      const railParts: Mesh[] = [];
      const beam = MeshBuilder.CreateBox("mrp_gr_beam", { width: 0.16, height: 0.34, depth: 185.0 }, scene);
      beam.position.set(-7.65, 0.72, -90.0);
      railParts.push(beam);
      const curb = MeshBuilder.CreateBox("mrp_gr_curb", { width: 0.42, height: 0.22, depth: 185.0 }, scene);
      curb.position.set(-7.75, 0.08, -90.0);
      railParts.push(curb);
      for (let pz = -2.0; pz > -120.0; pz -= 3.0) {
        const post = MeshBuilder.CreateBox("mrp_gr_post", { width: 0.16, height: 0.92, depth: 0.16 }, scene);
        post.position.set(-7.82, 0.46, pz);
        railParts.push(post);
      }
      const pxRail = Mesh.MergeMeshes(railParts, true, true, undefined, false, false)!;
      makeProxy("mrp_guardrail", pxRail, "#6C7680", "#B8C2CC", mirrorConcreteMat, 10);
    }
    // 7. Real textured subtropical canopy along right ridge with an uneven layered crown silhouette (1 merged draw)
    {
      const treeParts: Mesh[] = [];
      let seedT = 97;
      const rndT = () => ((seedT = (seedT * 16807) % 2147483647) / 2147483647);
      for (let tz = 4; tz > -180; tz -= 6.5) {
        const h = 4.5 + rndT() * 5.5;
        const clump = MeshBuilder.CreateBox("mrp_tr_clump", { width: 7 + rndT() * 5, height: h, depth: 6.5 + rndT() * 3 }, scene);
        clump.position.set(7.6 + rndT() * 2.4, h * 0.5 - 0.2, tz);
        treeParts.push(clump);
      }
      const pxTrees = Mesh.MergeMeshes(treeParts, true, true, undefined, false, false)!;
      makeProxy("mrp_treeBand", pxTrees, "#5E7B55", "#9CB98A", mirrorGrassMat, 10);
    }
    // 8. WP20.5d: Shaded trailing sedan silhouette (lit body, dark roof & glass, glowing twin warm headlights)
    {
      const carParts: { m: Mesh; col: string; top?: string }[] = [];
      const body = MeshBuilder.CreateBox("mrp_car_body", { width: 1.80, height: 0.72, depth: 4.3 }, scene);
      body.position.set(0, 0.58, 0);
      carParts.push({ m: body, col: "#3D4858", top: "#6A7888" });
      const cabin = MeshBuilder.CreateBox("mrp_car_cabin", { width: 1.52, height: 0.56, depth: 2.2 }, scene);
      cabin.position.set(0, 1.22, -0.25);
      carParts.push({ m: cabin, col: "#333E4C", top: "#485463" });
      const roof = MeshBuilder.CreateBox("mrp_car_roof", { width: 1.40, height: 0.08, depth: 1.7 }, scene);
      roof.position.set(0, 1.53, -0.3);
      carParts.push({ m: roof, col: "#4E5B6B" });
      for (const sx of [-0.62, 0.62]) {
        const hl = MeshBuilder.CreateBox("mrp_car_hl", { width: 0.34, height: 0.16, depth: 0.10 }, scene);
        hl.position.set(sx, 0.72, 2.22);
        carParts.push({ m: hl, col: "#FFF4C8" });
        const glow = MeshBuilder.CreateBox("mrp_car_glow", { width: 0.52, height: 0.28, depth: 0.04 }, scene);
        glow.position.set(sx, 0.72, 2.17);
        carParts.push({ m: glow, col: "#E8CB78" });
      }
      const grille = MeshBuilder.CreateBox("mrp_car_grille", { width: 0.74, height: 0.18, depth: 0.08 }, scene);
      grille.position.set(0, 0.60, 2.16);
      carParts.push({ m: grille, col: "#2A313C" });
      for (const sx of [-0.80, 0.80]) {
        for (const wz of [-1.35, 1.35]) {
          const tire = MeshBuilder.CreateBox("mrp_car_tire", { width: 0.24, height: 0.56, depth: 0.62 }, scene);
          tire.position.set(sx, 0.28, wz);
          carParts.push({ m: tire, col: "#2D3440" });
        }
      }
      for (const { m, col, top } of carParts) {
        // PBRMaterial unlit expects LINEAR COLOR_0; converting sRGB->linear prevents pale double-gamma washout!
        const cB = Color3.FromHexString(col).toLinearSpace();
        const cT = (top ? Color3.FromHexString(top) : Color3.FromHexString(col)).toLinearSpace();
        const pos = m.getVerticesData("position")!;
        const n = m.getTotalVertices();
        const cols = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          const t = pos[i * 3 + 1]! > 0 ? 1 : 0;
          cols[i * 4 + 0] = cB.r + (cT.r - cB.r) * t;
          cols[i * 4 + 1] = cB.g + (cT.g - cB.g) * t;
          cols[i * 4 + 2] = cB.b + (cT.b - cB.b) * t;
          cols[i * 4 + 3] = 1;
        }
        m.setVerticesData("color", cols);
      }
      const pxCar = Mesh.MergeMeshes(carParts.map((p) => p.m), true, true, undefined, false, false)!;
      pxCar.name = "mrp_trailingCar";
      pxCar.position.set(-3.4, 0.0, -11.5);
      pxCar.material = mirrorEmisMat;
      pxCar.parent = this.mirrorProxyRoot;
      pxCar.layerMask = MIRROR_PROXY_MASK;
      pxCar.isPickable = false;
      this.mirrorProxyMeshes.push(pxCar);
    }
    this.mirrorProxyRoot.setEnabled(false);

    this.mirrorCam = new FreeCamera("m4_mirrorRttCam", new Vector3(0, 2, 0), scene);
    this.mirrorCam.fov = 0.68;
    this.mirrorCam.minZ = 0.4;
    this.mirrorCam.maxZ = 400;
    this.mirrorCam.layerMask = MIRROR_PROXY_MASK;

    this.mirrorRtt = new RenderTargetTexture(
      "m4_leftMirrorRtt",
      IS_AA_MODE ? { width: 512, height: 384 } : { width: 512, height: 256 },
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
      scene.environmentIntensity = Math.max(prevEnvInt, IS_AA_MODE ? 2.75 : 2.35);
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

    this.mirrorQuadMesh = MeshBuilder.CreatePlane(
      "m4_leftMirrorGlass",
      IS_AA_MODE ? { width: 0.242, height: 0.142 } : { width: 0.24, height: 0.132 },
      scene,
    );
    this.mirrorQuadMesh.position.set(-0.57, IS_AA_MODE ? 0.02 : -0.04, IS_AA_MODE ? 0.642 : 0.63);
    this.mirrorQuadMesh.rotation.y = Math.PI + 0.26;
    this.mirrorQuadMesh.material = this.mirrorMat;
    this.mirrorQuadMesh.parent = this.cab1pRoot;
    this.mirrorQuadMesh.isPickable = false;

    // M13.3 AA mode: Matching tubular L+R mirrors (`mirror_L`, `mirror_R`) + passenger curb convex RTT mirror (`mirror_curb_convex`)
    // positioned cleanly ABOVE & CLEAR of the +16 deg driver-canted GPS cradle!
    if (IS_AA_MODE) {
      this.rightMirrorCam = new FreeCamera("m4_rightMirrorRttCam", new Vector3(0, 2, 0), scene);
      this.rightMirrorCam.fov = 0.72;
      this.rightMirrorCam.minZ = 0.4;
      this.rightMirrorCam.maxZ = 400;
      this.rightMirrorCam.layerMask = MIRROR_PROXY_MASK;

      this.rightMirrorRtt = new RenderTargetTexture(
        "m4_rightMirrorRtt",
        { width: 512, height: 384 },
        scene,
        false,
        true,
      );
      this.rightMirrorRtt.activeCamera = this.rightMirrorCam;
      this.rightMirrorRtt.clearColor = new Color4(0.62, 0.76, 0.88, 1);
      this.rightMirrorRtt.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      this.rightMirrorRtt.renderList = [...this.mirrorProxyMeshes];
      let prevFogR = true;
      let prevEnvR = 1.0;
      this.rightMirrorRtt.onBeforeRenderObservable.add(() => {
        prevFogR = scene.fogEnabled;
        prevEnvR = scene.environmentIntensity;
        scene.fogEnabled = false;
        scene.environmentIntensity = Math.max(prevEnvR, 2.75);
      });
      this.rightMirrorRtt.onAfterRenderObservable.add(() => {
        scene.fogEnabled = prevFogR;
        scene.environmentIntensity = prevEnvR;
      });
      scene.customRenderTargets.push(this.rightMirrorRtt);

      this.rightMirrorMat = new StandardMaterial("m4_rightMirrorMat", scene);
      this.rightMirrorMat.diffuseTexture = this.rightMirrorRtt;
      this.rightMirrorMat.emissiveTexture = this.rightMirrorRtt;
      this.rightMirrorMat.emissiveColor = new Color3(0.95, 0.97, 1.0);
      this.rightMirrorMat.disableLighting = true;
      this.rightMirrorMat.backFaceCulling = false;

      // Seated inside m13_hero_cab_1p.glb `mirror_R` housing at (0.68, 0.055, 0.74) — 100% clear above GPS!
      this.rightMirrorQuadMesh = MeshBuilder.CreatePlane("m4_rightMirrorGlass", { width: 0.224, height: 0.136 }, scene);
      this.rightMirrorQuadMesh.position.set(0.68, 0.055, 0.732);
      this.rightMirrorQuadMesh.rotation.y = Math.PI - 0.32;
      this.rightMirrorQuadMesh.material = this.rightMirrorMat;
      this.rightMirrorQuadMesh.parent = this.cab1pRoot;
      this.rightMirrorQuadMesh.isPickable = false;

      // Passenger Curb Convex RTT Mirror (`mirror_curb_convex`) at (0.64, 0.195, 0.76) — wide-angle downward curb view!
      this.curbMirrorCam = new FreeCamera("m4_curbMirrorRttCam", new Vector3(0, 2, 0), scene);
      this.curbMirrorCam.fov = 1.04;
      this.curbMirrorCam.minZ = 0.25;
      this.curbMirrorCam.maxZ = 95;
      this.curbMirrorCam.layerMask = MIRROR_PROXY_MASK;

      this.curbMirrorRtt = new RenderTargetTexture(
        "m4_curbMirrorRtt",
        { width: 512, height: 384 },
        scene,
        false,
        true,
      );
      this.curbMirrorRtt.activeCamera = this.curbMirrorCam;
      this.curbMirrorRtt.clearColor = new Color4(0.58, 0.70, 0.80, 1);
      this.curbMirrorRtt.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      this.curbMirrorRtt.renderList = [...this.mirrorProxyMeshes];
      let prevFogC = true;
      let prevEnvC = 1.0;
      this.curbMirrorRtt.onBeforeRenderObservable.add(() => {
        prevFogC = scene.fogEnabled;
        prevEnvC = scene.environmentIntensity;
        scene.fogEnabled = false;
        scene.environmentIntensity = Math.max(prevEnvC, 2.75);
      });
      this.curbMirrorRtt.onAfterRenderObservable.add(() => {
        scene.fogEnabled = prevFogC;
        scene.environmentIntensity = prevEnvC;
      });
      scene.customRenderTargets.push(this.curbMirrorRtt);

      this.curbMirrorMat = new StandardMaterial("m4_curbMirrorMat", scene);
      this.curbMirrorMat.diffuseTexture = this.curbMirrorRtt;
      this.curbMirrorMat.emissiveTexture = this.curbMirrorRtt;
      this.curbMirrorMat.emissiveColor = new Color3(0.95, 0.97, 1.0);
      this.curbMirrorMat.disableLighting = true;
      this.curbMirrorMat.backFaceCulling = false;

      this.curbMirrorDiscMesh = MeshBuilder.CreateDisc("m4_curbMirrorGlass", { radius: 0.055, tessellation: 28 }, scene);
      this.curbMirrorDiscMesh.position.set(0.64, 0.195, 0.752);
      this.curbMirrorDiscMesh.rotation.set(-0.14, Math.PI - 0.34, 0);
      this.curbMirrorDiscMesh.material = this.curbMirrorMat;
      this.curbMirrorDiscMesh.parent = this.cab1pRoot;
      this.curbMirrorDiscMesh.isPickable = false;
    }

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
      // WP20.5d: Physically convincing translucent wet-glass beads & fine gravity streaks (NO opaque polka dots):
      // near-invisible lens bodies (alpha 0.05-0.14), crisp thin specular top crescents + darker refractive lower
      // crescent rims, organic size spread (fine mist -> beads -> a few large drops) and elongated drip trails.
      ctx.fillStyle = `rgba(196, 212, 226, ${(0.018 + wetness01 * 0.030).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);

      const bead = (x: number, y: number, r: number) => {
        // translucent lens body
        ctx.fillStyle = `rgba(214, 228, 238, ${(0.05 + Math.min(0.09, r * 0.018)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        if (r < 0.9) return;
        // darker refractive lower crescent rim
        ctx.strokeStyle = `rgba(14, 24, 34, ${(0.20 + Math.min(0.14, r * 0.03)).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.5, r * 0.30);
        ctx.beginPath();
        ctx.arc(x, y, r * 0.84, Math.PI * 0.12, Math.PI * 0.88);
        ctx.stroke();
        // crisp thin specular top crescent
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.62 + Math.min(0.3, r * 0.06)).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.45, r * 0.18);
        ctx.beginPath();
        ctx.arc(x, y, r * 0.66, Math.PI * 1.15, Math.PI * 1.62);
        ctx.stroke();
        if (r > 2.2) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
          ctx.beginPath();
          ctx.arc(x - r * 0.30, y - r * 0.34, Math.max(0.5, r * 0.16), 0, Math.PI * 2);
          ctx.fill();
        }
      };
      // 1. Fine mist droplets (sub-pixel to ~1.3 px)
      const mistCount = Math.round(1400 + wetness01 * 1600);
      for (let i = 0; i < mistCount; i++) bead(rand() * W, rand() * H, 0.45 + rand() * 0.85);
      // 2. Medium beads with organic size spread
      const beadCount = Math.round(380 + wetness01 * 420);
      for (let i = 0; i < beadCount; i++) {
        const r = 1.0 + Math.pow(rand(), 2.2) * 3.2;
        // slightly elliptical gravity-flattened beads
        const x = rand() * W, y = rand() * H;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1, 1.08 + rand() * 0.18);
        bead(0, 0, r);
        ctx.restore();
      }
      // 3. A few large heavy drops
      const bigCount = Math.round(22 + wetness01 * 26);
      for (let i = 0; i < bigCount; i++) bead(rand() * W, rand() * H, 4.0 + rand() * 2.6);
      // 4. Fine gravity streaks / drip trails ending in a bead
      const streakCount = Math.round(34 + wetness01 * 40);
      for (let i = 0; i < streakCount; i++) {
        let sx = rand() * W;
        let sy = rand() * H * 0.82;
        const len = 14 + rand() * 46;
        const steps = 8;
        const drift = (rand() - 0.5) * 6;
        ctx.strokeStyle = `rgba(200, 218, 232, ${(0.07 + rand() * 0.06).toFixed(3)})`;
        ctx.lineWidth = 1.2 + rand() * 1.1;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        const pts: [number, number][] = [[sx, sy]];
        for (let s = 0; s < steps; s++) {
          sx += drift / steps + (rand() - 0.5) * 0.8;
          sy += len / steps;
          ctx.lineTo(sx, sy);
          pts.push([sx, sy]);
        }
        ctx.stroke();
        // hairline specular edge along the trail
        ctx.strokeStyle = "rgba(255, 255, 255, 0.30)";
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(pts[0]![0] - 0.6, pts[0]![1]);
        for (const [px, py] of pts) ctx.lineTo(px - 0.6, py);
        ctx.stroke();
        bead(sx, sy + 1.5, 1.8 + rand() * 1.6);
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

      // Beaded water ridge cleanly outlining the swept semicircular fan arcs (omitted in AA mode to prevent harsh geometric diagonal line on tilted glass)
      if (!IS_AA_MODE) {
        ctx.save();
        ctx.strokeStyle = `rgba(225, 240, 250, ${(0.16 + wetness01 * 0.12).toFixed(2)})`;
        ctx.lineWidth = 3.4;
        for (const pivX of pivs) {
          ctx.beginPath();
          ctx.ellipse(pivX, pivY, radX + 2.0, radY + 2.0, 0, Math.PI, Math.PI + sweepAng, false);
          ctx.stroke();
        }
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.34 + wetness01 * 0.2).toFixed(2)})`;
        ctx.lineWidth = 0.8;
        for (const pivX of pivs) {
          ctx.beginPath();
          ctx.ellipse(pivX, pivY, radX + 0.8, radY + 0.8, 0, Math.PI, Math.PI + sweepAng, false);
          ctx.stroke();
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

  private syncWp3WiperTransforms(): void {
    const wp3Wipers = V20Wp3AssetsManager.forScene(this.scene).getCockpitWiperNodes();
    const parked = this.wiperState.mode === "off" && this.wiperState.bladeAngleRad === 0;
    for (const pivot of [wp3Wipers.left, wp3Wipers.right]) {
      if (!pivot) continue;
      pivot.rotationQuaternion = null;
      pivot.rotation.z = this.wiperState.bladeAngleRad + WP3_WIPER_PARK_OFFSET_RAD;
      // M12.6: keep parked 3D wiper blades resting flush & low along the cowl in dry stills.
      pivot.rotation.z = parked ? -0.10 : this.wiperState.bladeAngleRad + WP3_WIPER_PARK_OFFSET_RAD;
      pivot.position.y = parked ? -0.132 : WP3_WIPER_PARK_Y;
      pivot.scaling.y = parked ? 0.16 : 1.0;
      pivot.setEnabled(true);
    }
  }

  /** Step cockpit pose, wiper/raindrop mask, exterior culling, and 30 Hz left mirror RTT. */
  /** M12.7 P0-C: Career mode renders nearest live world meshes behind cab instead of static proxy highway. */
  public setLiveWorldMirrorMode(on: boolean): void {
    this.liveWorldMirror = on;
    if (!on) {
      this.mirrorCam.layerMask = MIRROR_PROXY_MASK;
      this.mirrorProxyRoot.setEnabled(this.active);
      this.mirrorRtt.renderList = [...this.mirrorProxyMeshes];
    }
  }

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
    const useLiveMirrorNow = this.liveWorldMirror && !(typeof input.boreExposure01 === "number" && input.boreExposure01 <= 0.45);
    this.mirrorProxyRoot.setEnabled(this.active && !isScooter && !useLiveMirrorNow);
    this.mirrorCam.layerMask = useLiveMirrorNow ? 0x0fffffff : MIRROR_PROXY_MASK;
    if (!useLiveMirrorNow && this.liveWorldMirror && this.mirrorRtt.renderList !== this.mirrorProxyMeshes) {
      this.mirrorRtt.renderList = [...this.mirrorProxyMeshes];
    }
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
        if (this.m15Cab6Dof) {
          // M15.2: couple 6-DOF cab suspension (heave/pitch/roll/surge/sway) & 出入平安 secondary pendulum into 1P cab rig
          const d = this.m15Cab6Dof;
          this.cab1pRoot.position.x += d.swayM * 0.35;
          this.cab1pRoot.position.y += d.heaveM * 0.62;
          this.cab1pRoot.position.z += d.surgeM * 0.45;
          this.cab1pRoot.rotation.x = -d.pitchRad * 0.55;
          this.cab1pRoot.rotation.z = -d.rollRad * 0.55;
          if (this.cabCharmPivot) {
            this.cabCharmPivot.rotation.x = d.charmPitchRad;
            this.cabCharmPivot.rotation.z = d.charmRollRad;
          }
        } else if (this.cab1pRoot.rotation.x !== 0 || this.cab1pRoot.rotation.z !== 0) {
          this.cab1pRoot.rotation.x = 0;
          this.cab1pRoot.rotation.z = 0;
        }
        this.steeringWheelPivot.rotation.z = -pose.wheelVisualAngleRad;
        this.wiperLeftPivot.rotation.z = this.wiperState.bladeAngleRad;
        this.wiperRightPivot.rotation.z = this.wiperState.bladeAngleRad;
        const wp3Mgr = V20Wp3AssetsManager.forScene(this.scene);
        const wp3Sw = wp3Mgr.getCockpitSteeringWheelNode();
        if (wp3Sw) {
          if (this.wp3SwBaseY === null) this.wp3SwBaseY = wp3Sw.position.y;
          wp3Sw.rotationQuaternion = null;
          wp3Sw.rotation.set(0.28, 0, -pose.wheelVisualAngleRad);
          // M12.6: seat the steering wheel 7 cm lower so the upper rim never clips D3/R or RPM arcs.
          wp3Sw.position.y = this.wp3SwBaseY - 0.10;
          // M12.7 P0-A: flush 3D chrome gauge bezel rings onto the MFD cluster plane (z front 0.482 m),
          // lift the lower lip of the GLB visor strip so it occupies <= ~9% of the top viewport, and
          // rigidly cant the 3D GPS cradle housing (+16.0 deg yaw / +5.7 deg pitch, 0.84x scale) toward the LHD driver eye.
          const dYaw = 0.52; // from -0.24 rad (passenger-facing) to +0.28 rad (+16.0 deg driver-facing)
          const dPitch = 0.05; // +2.9 deg delta -> +0.10 rad (+5.7 deg upward toward driver eye)
          const gpsScale = 0.84;
          const cyG = Math.cos(dYaw), syG = Math.sin(dYaw);
          const cpG = Math.cos(dPitch), spG = Math.sin(dPitch);
          const rotateGpsCradleMesh = (mesh: AbstractMesh): void => {
            const pos = mesh.getVerticesData("position");
            if (!pos) return;
            const norm = mesh.getVerticesData("normal");
            const outP = new Float32Array(pos.length);
            outP.set(pos);
            const outN = norm ? new Float32Array(norm.length) : null;
            if (outN && norm) outN.set(norm);
            let moved = false;
            for (let vi = 0; vi < outP.length; vi += 3) {
              // glTF __root__ maps glTF (gx, gy, gz) -> Babylon cab1pRoot (-gx, gy, gz).
              const bx = -outP[vi]!, by = outP[vi + 1]!, bz = outP[vi + 2]!;
              if (bx > 0.312 && bx < 0.590 && by > -0.252 && by < -0.042 && bz > 0.425 && bz < 0.568) {
                const dx = (bx - 0.450) * gpsScale, dy = (by - (-0.150)) * gpsScale, dz = (bz - 0.486) * gpsScale;
                const dy1 = dy * cpG - dz * spG;
                const dz1 = dy * spG + dz * cpG;
                const dx2 = dx * cyG + dz1 * syG;
                const dz2 = -dx * syG + dz1 * cyG;
                outP[vi] = -(0.384 + dx2);
                outP[vi + 1] = -0.098 + dy1;
                outP[vi + 2] = 0.478 + dz2;
                if (outN) {
                  const nx = -outN[vi]!, ny = outN[vi + 1]!, nz = outN[vi + 2]!;
                  const ny1 = ny * cpG - nz * spG;
                  const nz1 = ny * spG + nz * cpG;
                  const nx2 = nx * cyG + nz1 * syG;
                  const nz2 = -nx * syG + nz1 * cyG;
                  outN[vi] = -nx2;
                  outN[vi + 1] = ny1;
                  outN[vi + 2] = nz2;
                }
                moved = true;
              }
            }
            if (moved) {
              mesh.setVerticesData("position", outP);
              if (outN) mesh.setVerticesData("normal", outN);
            }
          };
          for (const m of this.scene.meshes) {
            const meta = m as unknown as { _m127BezExact?: boolean; _m127Visor?: boolean; _m127GpsCant?: boolean };
            if (m.getTotalVertices() === 0) continue;
            if (!meta._m127BezExact && /cockpit_shell_pbrV2_vertexMetal/.test(m.name)) {
              const pos = m.getVerticesData("position");
              if (pos) {
                const out = new Float32Array(pos.length);
                for (let vi = 0; vi < out.length; vi += 3) {
                  const px = pos[vi]!, py = pos[vi + 1]!, pz = pos[vi + 2]!;
                  const side = px < -0.035 && px > -0.18 ? -1 : px > 0.035 && px < 0.18 ? 1 : 0;
                  const inDialRing = side !== 0 && py > -0.175 && py < -0.032;
                  if (inDialRing) {
                    const dx = (px - side * 0.104) * 1.05;
                    const dy = (py - -0.102) * 0.8;
                    out[vi] = side * 0.0961 + dx;
                    out[vi + 1] = -0.0829 + dy;
                    out[vi + 2] = 0.4798 + (pz - 0.4725) * 0.1;
                  } else if (Math.abs(px) < 0.21 && py > -0.055 && py < 0.025) {
                    // Tuck center top metal strip behind the MFD display plane so HEADLIGHT · ODO 14286 stays 100% unoccluded.
                    out[vi] = px;
                    out[vi + 1] = py;
                    out[vi + 2] = 0.498;
                  } else {
                    out[vi] = px;
                    out[vi + 1] = py;
                    out[vi + 2] = pz;
                  }
                }
                m.setVerticesData("position", out);
                meta._m127BezExact = true;
              }
            }
            if (!meta._m127Visor && /cockpit_shell_pbrV2_vertexPaint$/.test(m.name) && /cockpit_1p|cockpit_shell/.test(m.name)) {
              const pos = m.getVerticesData("position");
              if (pos) {
                const out = new Float32Array(pos.length);
                out.set(pos);
                for (let vi = 0; vi < out.length; vi += 3) {
                  const py = out[vi + 1]!, pz = out[vi + 2]!;
                  if (pz > 0.5 && py > 0.14 && py < 0.44) {
                    const t = Math.max(0, Math.min(1, (0.42 - py) / 0.2));
                    out[vi + 1] = py + 0.18 * t;
                  }
                }
                m.setVerticesData("position", out);
                meta._m127Visor = true;
              }
            }
            if (!meta._m127GpsCant && /cockpit_shell_pbrV2_(cockpitLeather|vertexPaint)$/.test(m.name)) {
              rotateGpsCradleMesh(m);
              meta._m127GpsCant = true;
            }
          }
        }
        this.syncWp3WiperTransforms();
        if (!this.m15CabSettlementPinned && (input.gearLabel !== undefined || input.rpm !== undefined || input.fuelPct !== undefined)) {
          const gearLbl = input.gearLabel ?? (input.speedKmh < 0.4 ? "N" : input.speedKmh < 18 ? "D1" : input.speedKmh < 34 ? "D2" : input.speedKmh < 56 ? "D3" : "D4");
          const rpmLive = input.rpm ?? Math.max(700, 760 + Math.abs(input.speedKmh) * 34);
          this.atlas.updateCabCluster(input.odometerKm ?? 14286, gearLbl, Math.abs(input.speedKmh), input.fuelPct ?? 78, null, rpmLive);
          if (input.stationM !== undefined) {
            this.atlas.updateCrucibleGpsTile(
              input.stationM,
              input.totalStationM ?? 400,
              gearLbl,
              Math.abs(input.speedKmh),
              input.headingDeg ?? 0,
            );
          }
        }

        const m14Ctrl = IS_AA_MODE ? M14AaAtmosphereController.peekForScene(this.scene) : null;
        const m14Frame = IS_AA_MODE && m14Ctrl?.isDirectorActive() ? m14Ctrl.getFrameState() : null;
        if (IS_AA_MODE && m14Frame && this.atlas.material) {
          const isNightOrTunnelCab =
            Boolean(input.isNight) ||
            (typeof input.boreExposure01 === "number" && input.boreExposure01 <= 0.45) ||
            m14Frame.ephemeris.dayFactor01 < 0.30 ||
            m14Frame.tunnelDepth01 > 0.45;
          // M14.2: Dimmed night-mode 花東配送 GPS & warm backlit gauges strictly when M14 AA director is active!
          if (isNightOrTunnelCab) {
            this.atlas.material.emissiveColor.set(0.68, 0.74, 0.80);
          } else {
            this.atlas.material.emissiveColor.set(0.92, 0.94, 0.96);
          }
        }

        this.rainAccum += input.dtSec;
        if (!m14Frame && (this.rainAccum >= 0.08 || input.dtSec === 0)) {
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
          const computeMirrorClearRgb = (): readonly [number, number, number] => {
            if (m14Frame) {
              if (m14Frame.tunnelDepth01 > 0.45) return [0.24, 0.21, 0.18];
              const h = m14Frame.skyUniforms.uHorizonScatterRgb;
              if (m14Frame.ephemeris.dayFactor01 < 0.28) {
                // Night-calibrated RTT sky/urban backdrop (authentic dark indigo-slate, lum > 26 -> darkPct < 35%!)
                return [
                  Math.max(0.11, h[0] * 0.85 + 0.07),
                  Math.max(0.13, h[1] * 0.85 + 0.08),
                  Math.max(0.20, h[2] * 0.85 + 0.11),
                ];
              }
              return [h[0], h[1], h[2]];
            }
            return [0.62, 0.76, 0.88];
          };
          const [mClrR, mClrG, mClrB] = computeMirrorClearRgb();
          const fx = Math.sin(input.vehicleYaw), fz = Math.cos(input.vehicleYaw);
          const rx = Math.cos(input.vehicleYaw), rz = -Math.sin(input.vehicleYaw);
          this.mirrorCam.position.set(
            input.vehicleX - rx * 1.48 + fx * 0.68,
            input.vehicleY + 1.56,
            input.vehicleZ - rz * 1.48 + fz * 0.68,
          );
          this.mirrorCam.setTarget(
            new Vector3(
              input.vehicleX - rx * (useLiveMirrorNow ? 8.8 : 2.85) - fx * (useLiveMirrorNow ? 18.0 : 34),
              input.vehicleY + (useLiveMirrorNow ? -2.7 : 1.44),
              input.vehicleZ - rz * (useLiveMirrorNow ? 8.8 : 2.85) - fz * (useLiveMirrorNow ? 18.0 : 34),
            ),
          );
          if (useLiveMirrorNow) {
            const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const movedM = Number.isNaN(this.liveMirrorLastX)
              ? Infinity
              : Math.hypot(input.vehicleX - this.liveMirrorLastX, input.vehicleZ - this.liveMirrorLastZ);
            const turnedRad = Number.isNaN(this.liveMirrorLastYaw)
              ? Infinity
              : Math.abs(input.vehicleYaw - this.liveMirrorLastYaw);
            const needRefresh =
              movedM > 1.5 ||
              turnedRad > 0.08 ||
              nowMs - this.liveMirrorLastRefreshMs > 450 ||
              !this.mirrorRtt.renderList ||
              this.mirrorRtt.renderList.length === 0 ||
              this.mirrorRtt.renderList.some((m) => this.mirrorProxyMeshes.includes(m as Mesh));
            this.mirrorCam.fov = 0.98;
            if (needRefresh) {
              this.liveMirrorLastRefreshMs = nowMs;
              this.liveMirrorLastX = input.vehicleX;
              this.liveMirrorLastZ = input.vehicleZ;
              this.liveMirrorLastYaw = input.vehicleYaw;
              const camP = this.mirrorCam.position;
              this.mirrorCam.getViewMatrix(true);
              this.mirrorCam.getProjectionMatrix(true);
              const frustumPlanes = Frustum.GetPlanes(this.mirrorCam.getTransformationMatrix());
              const items: { m: AbstractMesh; d: number; priority: number }[] = [];
              for (const m of this.scene.meshes) {
                if (!m.isEnabled() || !m.isVisible || m.getTotalVertices() === 0) continue;
                if (m.layerMask === MIRROR_PROXY_MASK || m === this.mirrorQuadMesh) continue;
                if (/cockpit|m4_|mirrorGlass|hudMirror|skyDome|nightStar|rain|wiper|steering|wheel|mrp_|contactShadow|wp3_hero|fleet_t|compactVan|tidalWaterline/i.test(m.name)) continue;
                m.computeWorldMatrix(false);
                if (!m.isInFrustum(frustumPlanes)) continue;
                const b = m.getBoundingInfo().boundingBox;
                const dx = Math.max(b.minimumWorld.x - camP.x, 0, camP.x - b.maximumWorld.x);
                const dz = Math.max(b.minimumWorld.z - camP.z, 0, camP.z - b.maximumWorld.z);
                const d = Math.hypot(dx, dz);
                if (d > 240) continue;
                // Prioritize grounded pier/warehouse/viaduct/parapet/water geometry — AND in AA mode,
                // prioritize active 騎樓 town streetscape & M15 thin-instanced scooters/traffic so S2 mirrors reflect the real street & curb scooters!
                const isAaStreetOrTraffic =
                  IS_AA_MODE &&
                  /m13_career_qilou|career_qilou_town|m13_town_|m15ti_scooter|m15_daizhuan/i.test(m.name);
                const isPrimaryZone = /m11_dw_(pierDeck|curbRing|seawall|harborWater|pierGlb|depotGlb|tetrapods)|m11_jl_(asphaltDeck|boxGirder|coastalMountain|coastalHeadland|laneMarks|jointsAndRails)/i.test(m.name);
                const isZoneArch = /m11_|wp3_|dawu|harbor|pier|warehouse|bollard|shore|viaduct|parapet|asphalt|apron|water|pacific|mountain|headland/i.test(m.name);
                const isGround = /asphalt|apron|pierDeck|water|pacific|mountain|headland|beach|terrain/i.test(m.name);
                const priority = isAaStreetOrTraffic ? -1 : isPrimaryZone ? 0 : isZoneArch ? (isGround ? 1 : 2) : 3;
                items.push({ m, d, priority });
              }
              items.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.d - b.d));
              const maxMirrorDraws = IS_AA_MODE ? 24 : 8;
              const picked: AbstractMesh[] = [];
              for (const it of items) {
                picked.push(it.m);
                if (picked.length >= maxMirrorDraws) break;
              }
              if (picked.length >= 1) this.mirrorRtt.renderList = picked;
              this.mirrorRtt.clearColor.set(mClrR, mClrG, mClrB, 1);
            } else if (m14Frame) {
              this.mirrorRtt.clearColor.set(mClrR, mClrG, mClrB, 1);
            }
          }
          const leftHasLiveWorldMeshes =
            useLiveMirrorNow ||
            (Boolean(this.mirrorRtt.renderList && this.mirrorRtt.renderList.length > 0) &&
              !this.mirrorRtt.renderList!.some((m) => this.mirrorProxyMeshes.includes(m as Mesh)));
          // M13.4 P0-3: In AA Crucible Beats 1-4 (non-Beat-5 live renderList), enrich L/R/Curb RTT mirror
          // renderLists (strictly <= 22 draws each!) with ocean, coastal cliff, retaining wall, quay bullrail,
          // headlands, and 3D 騎樓 buildings so mirrors reflect a grounded Taiwanese street & coastline (zero bare road void!).
          let effectiveAaList = this.mirrorRtt.renderList;
          if (
            IS_AA_MODE &&
            !useLiveMirrorNow &&
            leftHasLiveWorldMeshes &&
            effectiveAaList &&
            !effectiveAaList.some((m) => /carrier_depot_bay|beat5_dock_apron/i.test(m.name))
          ) {
            const enriched: AbstractMesh[] = [...effectiveAaList];
            const seen = new Set<AbstractMesh>(enriched);
            const wantRe =
              /crucible_pacific_harbor_water|crucible_coastal_cliff|crucible_beat3_retaining|crucible_quay_bullrail|crucible_cliffs|crucible_road_(edge|center)|crucible400_streetkit_sm_(qilou_arcade_bay_4m|storefront_77_plus|storefront_good_neighbor_locker|fudeci_eaves_lanterns)/i;
            for (const sm of this.scene.meshes) {
              if (enriched.length >= 22) break;
              if (!sm.isEnabled() || !sm.isVisible || sm.getTotalVertices() === 0 || seen.has(sm)) continue;
              if (wantRe.test(sm.name)) {
                enriched.push(sm);
                seen.add(sm);
              }
            }
            this.mirrorRtt.renderList = enriched;
            this.mirrorRtt.clearColor.set(mClrR, mClrG, mClrB, 1);
            effectiveAaList = enriched;
          } else if (IS_AA_MODE && useLiveMirrorNow && leftHasLiveWorldMeshes && effectiveAaList) {
            // M15.3 P0-1: When the AA Qilou town streetscape is active, ensure right/curb mirrors also include
            // the right-side 騎樓 shophouse meshes, town road deck & thin-instanced yielding scooters (<= 22 draws!).
            const qilouActive = Boolean(this.scene.getTransformNodeByName("m13_streetscape_career_qilou_town")?.isEnabled());
            if (qilouActive) {
              const qList: AbstractMesh[] = [];
              const seenQ = new Set<AbstractMesh>();
              for (const sm of this.scene.meshes) {
                if (qList.length >= 22) break;
                if (!sm.isEnabled() || !sm.isVisible || sm.getTotalVertices() === 0 || seenQ.has(sm)) continue;
                if (/m13_career_qilou_roadDeck|m13_town_edge|m13_town_cl_|career_qilou_town.*(qilou_arcade_bay|storefront_|fudeci_)|m15ti_scooter_/i.test(sm.name)) {
                  qList.push(sm);
                  seenQ.add(sm);
                }
              }
              if (qList.length >= 3) {
                this.mirrorRtt.renderList = qList;
                effectiveAaList = qList;
              }
            }
            if (m14Frame) this.mirrorRtt.clearColor.set(mClrR, mClrG, mClrB, 1);
          } else if (m14Frame) {
            this.mirrorRtt.clearColor.set(mClrR, mClrG, mClrB, 1);
          }
          if (IS_AA_MODE && this.rightMirrorRtt && this.rightMirrorCam) {
            this.rightMirrorCam.layerMask = leftHasLiveWorldMeshes ? 0x0fffffff : MIRROR_PROXY_MASK;
            this.rightMirrorCam.position.set(
              input.vehicleX + rx * 1.48 + fx * 0.68,
              input.vehicleY + 1.56,
              input.vehicleZ + rz * 1.48 + fz * 0.68,
            );
            this.rightMirrorCam.setTarget(
              new Vector3(
                input.vehicleX + rx * (leftHasLiveWorldMeshes ? 4.2 : 2.85) - fx * (leftHasLiveWorldMeshes ? 16.0 : 34),
                input.vehicleY + (leftHasLiveWorldMeshes ? -0.4 : 1.44),
                input.vehicleZ + rz * (leftHasLiveWorldMeshes ? 4.2 : 2.85) - fz * (leftHasLiveWorldMeshes ? 16.0 : 34),
              ),
            );
            this.rightMirrorCam.fov = leftHasLiveWorldMeshes ? 0.92 : 0.72;
            if (leftHasLiveWorldMeshes && effectiveAaList && effectiveAaList.length > 0) {
              this.rightMirrorRtt.renderList = effectiveAaList.slice(0, 22);
              this.rightMirrorRtt.clearColor.set(mClrR, mClrG, mClrB, 1);
            } else if (m14Frame) {
              this.rightMirrorRtt.clearColor.set(mClrR, mClrG, mClrB, 1);
            }
          }
          if (IS_AA_MODE && this.curbMirrorRtt && this.curbMirrorCam) {
            this.curbMirrorCam.layerMask = leftHasLiveWorldMeshes ? 0x0fffffff : MIRROR_PROXY_MASK;
            this.curbMirrorCam.position.set(
              input.vehicleX + rx * 1.42 + fx * 1.05,
              input.vehicleY + 1.92,
              input.vehicleZ + rz * 1.42 + fz * 1.05,
            );
            // Aim slightly outward/downward along the right curb & apron
            this.curbMirrorCam.setTarget(
              new Vector3(
                input.vehicleX + rx * 2.95 - fx * 4.5,
                input.vehicleY + 0.14,
                input.vehicleZ + rz * 2.95 - fz * 4.5,
              ),
            );
            if (leftHasLiveWorldMeshes && effectiveAaList && effectiveAaList.length > 0) {
              this.curbMirrorRtt.renderList = effectiveAaList.slice(0, 22);
              this.curbMirrorRtt.clearColor.set(mClrR * 0.94, mClrG * 0.94, mClrB * 0.94, 1);
            } else if (m14Frame) {
              this.curbMirrorRtt.clearColor.set(mClrR * 0.94, mClrG * 0.94, mClrB * 0.94, 1);
            }
          }
          if (!IS_AA_MODE) {
            this.mirrorRtt.resetRefreshCounter();
          }
        }
      }
    }

    // M13.3: Step cabInteriorDynamics (平安符 pendulum + stalks + steering + pedals + 3-mirror RTT scheduler)
    {
      const speedMps = (input.speedKmh ?? 0) / 3.6;
      const safeDt = Math.max(1 / 120, Math.min(0.1, input.dtSec || 1 / 60));
      const ov = this.aaShowcaseOverride;
      const longG = ov?.longitudinalG ?? Math.max(-1.5, Math.min(1.5, (speedMps - this.prevSpeedMpsForG) / (safeDt * 9.81)));
      const dYaw = Math.atan2(Math.sin(input.vehicleYaw - this.prevYawForG), Math.cos(input.vehicleYaw - this.prevYawForG));
      const yawRate = dYaw / safeDt;
      const latG = ov?.lateralG ?? Math.max(-1.5, Math.min(1.5, (speedMps * yawRate) / 9.81));
      this.prevSpeedMpsForG = speedMps;
      this.prevYawForG = input.vehicleYaw;
      const wiperDetent =
        ov?.wiperMode ??
        (this.wiperState.mode === "high"
          ? "high"
          : this.wiperState.mode === "low"
            ? "low"
            : this.wiperState.mode === "intermittent"
              ? "intermittent"
              : "off");
      this.lastCabDynamicsSnapshot = this.m13CabDynamics.step(
        {
          dtSeconds: safeDt,
          longitudinalG: longG,
          lateralG: latG,
          verticalBumpImpulseMps: 0,
          speedKmh: input.speedKmh ?? 0,
          turnSignal:
            ov?.turnSignal ??
            (input.blinkerLeftOn && input.blinkerRightOn ? "hazard" : input.blinkerLeftOn ? "left" : input.blinkerRightOn ? "right" : "off"),
          wiperMode: wiperDetent,
          exhaustBrake: ov?.exhaustBrake ?? "off",
          gear: input.speedKmh < -0.5 ? "R" : input.speedKmh < 0.4 ? "N" : "D",
          steeringWheelDeg: ov?.steeringWheelDeg ?? (-pose.wheelVisualAngleRad * 180) / Math.PI,
          throttle01: input.speedKmh > 1 ? 0.35 : 0,
          brake01: longG < -0.1 ? Math.min(1, -longG) : 0,
        },
        IS_AA_MODE && input.perspective === "cockpit_1p"
          ? { left: this.mirrorRtt, right: this.rightMirrorRtt, curb: this.curbMirrorRtt }
          : undefined,
      );
      if (typeof window !== "undefined") {
        (window as unknown as { __m13CabInteriorDynamics?: M13CabDynamicsTelemetrySnapshot }).__m13CabInteriorDynamics =
          this.lastCabDynamicsSnapshot;
        const gfTel = (window as unknown as { __gfTelemetry?: Record<string, unknown> }).__gfTelemetry;
        if (gfTel && typeof gfTel === "object" && Object.isExtensible(gfTel)) {
          gfTel.cabInteriorDynamics = this.lastCabDynamicsSnapshot;
        } else if (!gfTel) {
          (window as unknown as { __gfTelemetry?: Record<string, unknown> }).__gfTelemetry = {
            cabInteriorDynamics: this.lastCabDynamicsSnapshot,
          };
        }
      }
    }

    // M12.7 P0-A: single calibrated cab-local eye (0, 0.12, 0) shared by Career and Crucible,
    // looking along local axis elevation -8.93 deg (dials centered ~68% screen, wheel rim ~88%, visor <=10%).
    this.cab1pRoot.parent?.computeWorldMatrix(true);
    this.cab1pRoot.computeWorldMatrix(true);
    const cabM = this.cab1pRoot.getWorldMatrix();
    const eyeWorld = Vector3.TransformCoordinates(new Vector3(0, 0.12 + this.m15CabEyeLiftM, 0), cabM);
    const elevRad = ((-8.93 + this.m15CabViewTrimDeg) * Math.PI) / 180;
    const localDir = new Vector3(0, Math.sin(elevRad), Math.cos(elevRad));
    const dirWorld = Vector3.TransformNormal(localDir, cabM);
    const dirLen = Math.max(1e-6, Math.hypot(dirWorld.x, dirWorld.z));
    const targetWorld = new Vector3(
      eyeWorld.x + (dirWorld.x / dirLen) * 18.0,
      eyeWorld.y + Math.sin(elevRad) * 18.0,
      eyeWorld.z + (dirWorld.z / dirLen) * 18.0,
    );
    return { pose, cullExteriorCargo, eyeWorld, targetWorld };
  }

  /** Park both physical GLB blades flat on the cowl and clear dry-weather glass immediately. */
  parkWipers(): WiperWetnessState {
    this.wiperState = createInitialWiperState();
    this.wiperLeftPivot.rotation.z = 0;
    this.wiperRightPivot.rotation.z = 0;
    this.syncWp3WiperTransforms();
    this.raindropGlassMesh.setEnabled(false);
    this.paintRaindropMask(0, 0);
    return this.wiperState;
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
    this.syncWp3WiperTransforms();
    this.raindropGlassMesh.setEnabled(true);
    this.paintRaindropMask(wetness01, this.wiperState.bladeAngleRad);
    return this.wiperState;
  }

  /** M15.2: Public accessor for the 3D `出入平安` cab talisman node (`cab_charm_pivot`). */
  getCabCharmPivot(): TransformNode | null {
    return this.cabCharmPivot;
  }

  /** M15.2: Couple 6-DOF cab suspension & `出入平安` pendulum offsets into the 1P cab rig (null clears). */
  setM15Cab6Dof(dof: {
    heaveM: number;
    pitchRad: number;
    rollRad: number;
    surgeM: number;
    swayM: number;
    charmPitchRad: number;
    charmRollRad: number;
  } | null): void {
    this.m15Cab6Dof = dof;
    if (!dof) {
      this.cab1pRoot.rotation.x = 0;
      this.cab1pRoot.rotation.z = 0;
      if (this.cabCharmPivot) {
        this.cabCharmPivot.rotation.x = 0;
        this.cabCharmPivot.rotation.z = 0;
      }
    }
  }

  /** M15.2: Pin diegetic in-cab MFD/GPS atlas content (e.g., 準時送達 / 冷鏈完好 / COD 結算零誤差). */
  setM15CabSettlementPinned(pinned: boolean): void {
    this.m15CabSettlementPinned = pinned;
    if (!pinned) {
      this.atlas.updateCabCluster(14286, "D4", 48, 78, null, 1500);
    }
  }

  getM15CabSettlementPinned(): boolean {
    return this.m15CabSettlementPinned;
  }

  /** M15.2: Small vertical 1P camera trim (deg) for showcase framing (positive = up, negative = down). */
  setM15CabViewTrim(trimDeg: number): void {
    this.m15CabViewTrimDeg = Number.isFinite(trimDeg) ? trimDeg : 0;
  }

  /** M15.2: Small 1P eye-height lift (m) for showcase framing (reveals near road above the cowl). */
  setM15CabEyeLift(liftM: number): void {
    this.m15CabEyeLiftM = Number.isFinite(liftM) ? liftM : 0;
  }

  /** M13.3: Override stalk/charm pose deterministically for showcase & close-up verification. */
  setAaShowcaseOverride(
    override: {
      turnSignal?: "off" | "left" | "right" | "hazard";
      wiperMode?: "off" | "intermittent" | "low" | "high";
      exhaustBrake?: "off" | "stage1_exhaust" | "stage2_retarder";
      steeringWheelDeg?: number;
      longitudinalG?: number;
      lateralG?: number;
    } | null,
  ): void {
    this.aaShowcaseOverride = override;
  }

  dispose(): void {
    this.cab1pRoot.dispose(false, true);
    this.scooter1pRoot.dispose(false, true);
    this.mirrorProxyRoot.dispose(false, true);
    this.mirrorRtt.dispose();
    this.mirrorCam.dispose();
    this.mirrorMat.dispose();
    this.rightMirrorRtt?.dispose();
    this.rightMirrorCam?.dispose();
    this.rightMirrorMat?.dispose();
    this.curbMirrorRtt?.dispose();
    this.curbMirrorCam?.dispose();
    this.curbMirrorMat?.dispose();
    this.cabCharmPivot?.dispose(false, true);
    this.raindropMat.dispose();
    this.raindropTex.dispose();
  }
}
