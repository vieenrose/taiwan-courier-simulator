/**
 * Milestone 16 (v3.1.0) — `?aa=1`-Gated Runtime Integration:
 *   1. Playable 125cc Delivery Scooter (`機車宅配員`) + on-foot `宅配保溫後箱` top-box handoff.
 *   2. `落石警戒單線雙向管制` portable solar countdown signal trailers & thin-instanced barrier/cone/board kit.
 *   3. `金崙大橋` typhoon crosswind coupling into vehicle roll / scooter counter-steer + wet-rock debris.
 *   4. Career Garage lineup against `鐵皮屋` PBR siding + offline `花東 / 南迴` dispatch radio.
 *   5. Five Nano Banana 3 PBR material sets bound via ORM (`R=AO, G=Roughness, B=Metallic`) & OpenGL +Y normals.
 *   6. Carbon M15 polish fold-ins (S10, S2, S3/S4, S5) & `window.__courierM16SimSuite`.
 *
 * Strictly gated behind `?aa=1` (constructed only when IS_AA_MODE === true). All heavy loads/staging
 * are lazy so legacy M11/v2.0/M13/M14/M15 suites observe zero extra meshes/materials/textures/draws.
 */

import {
  Color3,
  Color4,
  DynamicTexture,
  Effect,
  FreeCamera,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  RenderTargetTexture,
  Scene,
  ShaderMaterial,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
} from "@babylonjs/core";
import { GlbAssetLibrary } from "../assets/glbAssetLibrary";
import { resolveAssetUrl } from "../engine/assetManager";
import { applyWorldBoxUv, PbrMaterialLibraryV2 } from "./pbrMaterialLibraryV2";
import { M14WetPuddlePlugin, type M14AaAtmosphereController } from "./m14AaAtmosphereRuntime";
import type { M4CockpitRig } from "../courier/m4CockpitRig";
import type { OnFootController } from "../courier/onFootController";
import {
  M16_PBR_PLATE_MANIFEST,
  auditM16PbrVramBudget,
  computePlateSetRuntimeVramBytes,
  getPbrPlateById,
  type M16PbrPlateEntry,
  type M16PbrPlateId,
} from "../courier/m16/m16PbrPlateManifest";
import {
  HEAVY_COE_RIG_COUNT,
  M16_SCOOTER_CONSTANTS,
  createScooterKinematicsState,
  getScooterForkSteerDeg,
  getScooterLeanDeg,
  resolveScooterSurfaceFrictionMu,
  stepScooterKinematics,
  validateScooterCargoArticle88,
  type ScooterKinematicsState,
} from "../courier/m16/m16ScooterKinematics";
import {
  MAX_TOPBOX_PARCEL_SLOTS,
  closeAndLockTopBoxLid,
  createScooterTopBoxState,
  loadParcelIntoTopBox,
  openTopBoxLid,
  stepTopBoxThermalSimulation,
  unlatchTopBox,
  type ScooterTopBoxState,
  type TopBoxDismountContext,
} from "../courier/m16/m16ScooterTopBoxManifest";
import {
  M16_ROCKFALL_SITES,
  buildRockfallZoneGeometryLayout,
  createRockfallSignalDirector,
  spawnRockfallAiVehicle,
  stepRockfallSignalDirector,
  type RockfallPropPlacement,
  type RockfallSignalDirectorState,
  type RockfallSiteId,
} from "../courier/m16/m16RockfallSignalDirector";
import {
  computeInstantaneousWindLoad,
  createJinlunCrosswindState,
  getCrosswindBodyRollDeg,
  getRequiredScooterCounterLeanDeg,
  sampleCoastalDebrisFrictionMu,
  stepJinlunCrosswind,
  type CrosswindVehicleClass,
  type JinlunCrosswindState,
} from "../courier/m16/m16JinlunCrosswindEngine";
import {
  M16_GARAGE_VEHICLE_CATALOG,
  createCareerGarageState,
  creditVerifiedShiftPayout,
  selectActiveGarageVehicle,
  unlockGarageVehicle,
  type CareerGarageState,
} from "../courier/m16/m16CareerGarageState";
import {
  auditTraditionalChineseGlyphSafety,
  createDispatchRadioScheduler,
  stepDispatchRadioScheduler,
  type DispatchRadioSchedulerState,
} from "../courier/m16/m16EastTaiwanDispatchRadio";
import {
  runAllM16SimProbes,
  type M16FullTelemetrySuiteReport,
  type RuntimeBudgetProbeInput,
} from "../courier/m16/m16TelemetryVerifier";

// Export a compile-time reference to the manifest so tree-shaking keeps every plate entry in the bundle.
export const M16_RUNTIME_PBR_MANIFEST = M16_PBR_PLATE_MANIFEST;

/** S5 fold-in: curb-yield longitudinal rear-bumper buffer behind a docked T2A/T2B box truck (1.50 m -> 1.90 m). */
export const M16_CURB_YIELD_TARGET_STOP_OFFSET_M = 1.9 as const;
export const M16_CURB_YIELD_LEGACY_OFFSET_M = 1.5 as const;

export interface M16AnchorPose { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; }
export const M16_ROCK_STAGE_ANCHOR: M16AnchorPose = Object.freeze({ x: 1430, y: 6.2, z: -4760, yaw: 0 });

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const M16_PBR_TEX_KEYS = ["albedo", "normalGl", "orm"] as const;

interface TruckLike {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  physics?: {
    blinker?: string;
    handbrakeEngaged?: boolean;
    lightsOn?: boolean;
    setPose?: (x: number, z: number, yaw: number, yFn: () => number, snap?: boolean) => void;
  };
  tractorRoot?: TransformNode;
  compactVan?: { root?: TransformNode } | null;
}

export interface M16RuntimeDeps {
  readonly m14: M14AaAtmosphereController | null;
  readonly truck: TruckLike | null;
  readonly getRig: () => M4CockpitRig | null;
  readonly onFoot: OnFootController | null;
  readonly getFleetTier?: () => string;
  readonly courierDebug?: Record<string, unknown> | null;
  readonly isPaused?: () => boolean;
}

export interface M16ScooterPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yawRad: number;
  readonly leanDeg?: number;
  readonly forkSteerDeg?: number;
  readonly speedKmh?: number;
  readonly braking01?: number;
  readonly topBoxLidOpenDeg?: number;
  readonly topBoxState?: ScooterTopBoxState | null;
  readonly radioTickerZh?: string;
  readonly coldTempC?: number;
  readonly inBoxCount?: number;
  readonly wetDroplet01?: number;
  readonly fogging01?: number;
  readonly mirrorEnabled?: boolean;
  readonly show?: boolean;
}

export interface M16StageOptions {
  readonly anchor?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } | null;
  readonly groundY?: number;
  readonly scooterPose?: M16ScooterPose | null;
  readonly rockfallSite?: RockfallSiteId;
  readonly rockfallPhase?: "NORTH_GREEN" | "SOUTH_GREEN" | "ALL_RED_CLEARANCE";
  readonly rockfallRemainingSec?: number;
  readonly windVehicleClass?: CrosswindVehicleClass;
  readonly windMps?: number;
  readonly truckRollDeg?: number;
  readonly depotAnchor?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } | null;
}

interface ThinTemplateMesh {
  readonly geometry: {
    readonly positions: Float32Array;
    readonly normals: Float32Array | null;
    readonly uvs: Float32Array | null;
    readonly indices: Uint32Array;
  };
  readonly materialName: string;
}

interface ScooterRig {
  readonly handle: ReturnType<GlbAssetLibrary["instantiate"]> extends Promise<infer R> ? R : never;
  readonly rootNode: TransformNode;
  readonly leanPivot: TransformNode | null;
  readonly forkPivot: TransformNode | null;
  readonly brakeLeverL: TransformNode | null;
  readonly brakeLeverR: TransformNode | null;
  readonly topBoxLidHinge: TransformNode | null;
  readonly topBoxLidShells: Mesh[];
  readonly atlasMat: PBRMaterial | null;
  readonly dashMat: PBRMaterial;
  readonly dashTex: DynamicTexture;
  readonly mirrorMatL: PBRMaterial;
  readonly mirrorMatR: PBRMaterial;
  readonly mirrorRttL: RenderTargetTexture;
  readonly mirrorRttR: RenderTargetTexture;
  readonly mirrorCamL: FreeCamera;
  readonly mirrorCamR: FreeCamera;
  readonly windscreenMat: ShaderMaterial;
}

interface RockfallKitRuntime {
  readonly stageRoot: TransformNode;
  readonly trailer0: { readonly root: TransformNode; readonly redMat: PBRMaterial; readonly greenMat: PBRMaterial; readonly countdownMat: PBRMaterial; readonly countdownTex: DynamicTexture };
  readonly trailer1: { readonly root: TransformNode; readonly redMat: PBRMaterial; readonly greenMat: PBRMaterial; readonly countdownMat: PBRMaterial; readonly countdownTex: DynamicTexture };
  readonly traileredMeshes: Mesh[];
  readonly barrierThinMeshes: Mesh[];
  readonly coneThinMeshes: Mesh[];
  readonly tripodThinMeshes: Mesh[];
  readonly signMat: PBRMaterial;
}

function makeCanvasTexture(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  hasAlpha = false,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
  tex.hasAlpha = hasAlpha;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  draw(ctx, w, h);
  tex.update(true);
  return tex;
}

function makeUnlitPbr(scene: Scene, name: string, tex: Texture, boost = 1.0): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.unlit = true;
  mat.albedoTexture = tex;
  mat.albedoColor = new Color3(boost, boost, boost);
  mat.backFaceCulling = false;
  return mat;
}

function findNodeBySuffix(root: TransformNode, suffix: string): TransformNode | null {
  if (root.name === suffix || root.name.endsWith(`_${suffix}`) || root.name.includes(`_${suffix}_`)) return root;
  for (const n of root.getChildTransformNodes(false)) {
    if (n.name === suffix || n.name.endsWith(`_${suffix}`) || n.name.includes(`_${suffix}_`)) return n;
  }
  for (const m of root.getChildMeshes(false)) {
    if (m.name === suffix || m.name.endsWith(`_${suffix}`) || m.name.includes(`_${suffix}_`)) return m;
  }
  return null;
}

function findMeshesByMaterialSubstr(root: TransformNode, substr: string): Mesh[] {
  const out: Mesh[] = [];
  for (const m of root.getChildMeshes(false)) {
    if (!(m instanceof Mesh)) continue;
    if ((m.material?.name ?? "").includes(substr) || m.name.includes(substr)) out.push(m);
  }
  return out;
}

function findMeshesByNameSubstr(root: TransformNode, substr: string): Mesh[] {
  const out: Mesh[] = [];
  for (const m of root.getChildMeshes(false)) {
    if (m instanceof Mesh && m.name.includes(substr)) out.push(m);
  }
  return out;
}

// ===========================================================================
// Window Probe Export (SIM-16-01..05)
// ===========================================================================

const GC16_SCOOTER = createScooterKinematicsState();
const GC16_TOPBOX = createScooterTopBoxState(3.8, 1.0, 2);
const GC16_ROCKFALL = createRockfallSignalDirector("TAI9_392K5_TAIMALI");
const GC16_CROSSWIND = createJinlunCrosswindState("SCOOTER_125CC", 1605);
const GC16_RADIO = createDispatchRadioScheduler(1605);
const GC16_SCOOTER_INPUT = {
  dtSec: 1 / 60,
  throttle01: 0.58,
  brake01: 0.0,
  steerCommand: 0.0,
  cargoMassKg: 36.0,
  surfaceCondition: "WET_ASPHALT" as const,
  rainIntensity01: 0.65,
  lateralWindForceN: 0.0,
};
const GC16_CROSS_INPUT = {
  dtSec: 1 / 60,
  routeMeterM: 397250,
  forwardSpeedMps: 13.2,
  typhoonIntensity01: 0.75,
  rainWetness01: 0.65,
  driverCounterSteer01: 0.9,
};
const GC16_RADIO_CTX = {
  dtSec: 1 / 60,
  routeMeterM: 397250,
  activeVehicleTier: "T0_SCOOTER_125CC" as const,
  rockfallControlActive: true,
  lateralWindMps: 18.0,
};

function runM16ZeroGcProbe(): Record<string, unknown> {
  const warmup = 90;
  const frames = 600;
  const stepOne = (f: number): void => {
    GC16_CROSS_INPUT.routeMeterM = 397250 + ((f * 0.22) % 1200);
    stepJinlunCrosswind(GC16_CROSSWIND, GC16_CROSS_INPUT);
    GC16_SCOOTER_INPUT.steerCommand = Math.sin(f * 0.04) * 0.45;
    GC16_SCOOTER_INPUT.lateralWindForceN = GC16_CROSSWIND.aerodynamicLateralForceN * 0.35;
    stepScooterKinematics(GC16_SCOOTER, GC16_SCOOTER_INPUT);
    stepTopBoxThermalSimulation(GC16_TOPBOX, 1 / 60, 29.5);
    stepRockfallSignalDirector(GC16_ROCKFALL, 1 / 60);
    stepDispatchRadioScheduler(GC16_RADIO, GC16_RADIO_CTX);
  };
  for (let f = 0; f < warmup; f += 1) stepOne(f);
  const perfMem = (typeof performance !== "undefined"
    ? (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory
    : undefined) as { usedJSHeapSize?: number } | undefined;
  const heapSupported = Boolean(perfMem && typeof perfMem.usedJSHeapSize === "number");
  const startBytes = heapSupported ? Math.max(0, perfMem!.usedJSHeapSize ?? 0) : 0;
  for (let f = 0; f < frames; f += 1) stepOne(warmup + f);
  const endBytes = heapSupported ? Math.max(0, perfMem!.usedJSHeapSize ?? 0) : 0;
  const growthMB = heapSupported ? Math.max(0, (endBytes - startBytes) / (1024 * 1024)) : 0;
  const nanCount = GC16_SCOOTER.nanCount + GC16_CROSSWIND.nanCount;
  return {
    frames,
    warmupFrames: warmup,
    heapSupported,
    heapGrowthMB: Number(growthMB.toFixed(4)),
    nanCount,
    headOnChokeCollisions: GC16_ROCKFALL.headOnChokeCollisions,
    pass: nanCount === 0 && GC16_ROCKFALL.headOnChokeCollisions === 0 && (heapSupported ? growthMB < 1.0 : true),
  };
}

export function installWindowM16Probes(): void {
  if (typeof window === "undefined") return;
  const w = window as unknown as Record<string, unknown>;
  if (w.__courierM16ProbesInstalled === true) return;
  w.__courierM16ProbesInstalled = true;
  w.__courierM16ZeroGcProbe = () => runM16ZeroGcProbe();
  w.__courierM16SimSuite = (budgetInput?: RuntimeBudgetProbeInput): M16FullTelemetrySuiteReport =>
    runAllM16SimProbes(budgetInput);
}

// ===========================================================================
// M16 Runtime
// ===========================================================================

export class M16ScooterAndPbrRuntime {
  readonly scene: Scene;
  private readonly deps: M16RuntimeDeps;
  private readonly pbr: PbrMaterialLibraryV2;
  private readonly glb: GlbAssetLibrary;

  private readonly pbrMaterials = new Map<M16PbrPlateId, PBRMaterial>();
  private depotConcreteMat: PBRMaterial | null = null;
  private wetPlugins: M14WetPuddlePlugin[] = [];
  private pbrLoadPromise: Promise<void> | null = null;
  private pbrReady = false;

  private scooterRig: ScooterRig | null = null;
  private scooterLoadPromise: Promise<void> | null = null;

  private rockfallKit: RockfallKitRuntime | null = null;
  private rockfallLoadPromise: Promise<void> | null = null;
  private rockfallTemplates: Map<string, ThinTemplateMesh[]> | null = null;

  private stageRoot: TransformNode | null = null;
  private m16HandheldRoot: TransformNode | null = null;
  private m16OwnedTextures: Texture[] = [];
  private m16OwnedMaterials: Material[] = [];
  private m16BackdropMat: PBRMaterial | null = null;
  private m16SignMat: PBRMaterial | null = null;
  private m16TripodSignMat: PBRMaterial | null = null;

  private readonly kinematics: ScooterKinematicsState;
  private readonly topBox: ScooterTopBoxState;
  private readonly radio: DispatchRadioSchedulerState;
  private readonly rockfall: RockfallSignalDirectorState;
  private readonly crosswindScooter: JinlunCrosswindState;
  private readonly crosswindTruck: JinlunCrosswindState;
  private readonly garage: CareerGarageState;
  private liveRadioTicker = "花東配送 · 路況正常";
  private radioAccum = 0;
  private lastScooterPose: M16ScooterPose | null = null;
  private mirrorListsDirty = true;
  private mirrorFrameCounter = 0;
  private mirrorListsSet = false;
  private mirrorObsAttached = false;
  private stageStillId: number | null = null;
  private ambientCullRestore: { mesh: Mesh; index: number; matrix: Matrix }[] = [];
  private ambientDisabledRestore: Mesh[] = [];
  private ambientMatRestore: { mesh: Mesh; material: Material | null }[] = [];
  private ambientCullKeys = new Set<string>();
  private s1FoliageCullObserver: { remove(): void } | null = null;
  private foliageGeomBoundsCache = new Map<number, { min: Vector3; max: Vector3 }>();
  private harborWaterBase: Record<string, unknown> | null = null;
  private roadMatBase: Record<string, unknown> | null = null;
  private fogDensityBase: number | null = null;
  private s4OceanShaderMat: ShaderMaterial | null = null;
  private s4OceanPrevMat: Material | null = null;
  private m16BackdropPlaneCount = 0;
  private pbrOverlayCount = 0;
  private scooterShown = false;
  private rockfallStageAnchor: M16AnchorPose = M16_ROCK_STAGE_ANCHOR;
  private rockfallStageRoot: TransformNode | null = null;
  private stageCrosswindRollRad = 0;

  private static readonly byScene = new WeakMap<Scene, M16ScooterAndPbrRuntime>();

  static forScene(scene: Scene, deps: M16RuntimeDeps): M16ScooterAndPbrRuntime {
    let r = M16ScooterAndPbrRuntime.byScene.get(scene);
    if (!r) {
      r = new M16ScooterAndPbrRuntime(scene, deps);
      M16ScooterAndPbrRuntime.byScene.set(scene, r);
    }
    return r;
  }

  static peekForScene(scene: Scene): M16ScooterAndPbrRuntime | null {
    return M16ScooterAndPbrRuntime.byScene.get(scene) ?? null;
  }

  private constructor(scene: Scene, deps: M16RuntimeDeps) {
    this.scene = scene;
    this.deps = deps;
    this.pbr = PbrMaterialLibraryV2.forScene(scene);
    this.glb = GlbAssetLibrary.forScene(scene);
    this.kinematics = createScooterKinematicsState();
    this.topBox = createScooterTopBoxState(4.0, 1.0, 2);
    this.radio = createDispatchRadioScheduler(1606);
    this.rockfall = createRockfallSignalDirector("TAI9_392K5_TAIMALI");
    this.crosswindScooter = createJinlunCrosswindState("SCOOTER_125CC", 1603);
    this.crosswindTruck = createJinlunCrosswindState("TRUCK_T2B_REEFER", 1606);
    this.garage = createCareerGarageState(0);
    // Seed a deterministic career garage progression (NT$ payout -> T1/T2A/T2B unlock & T2B active).
    creditVerifiedShiftPayout(this.garage, "M16-SEED-001", 180000, 1500);
    unlockGarageVehicle(this.garage, "T1_FLATBED");
    unlockGarageVehicle(this.garage, "T2A_DRYBOX");
    unlockGarageVehicle(this.garage, "T2B_REEFER");
    selectActiveGarageVehicle(this.garage, "T0_SCOOTER_125CC");
  }

  // -------------------------------------------------------------------------
  // PBR Material Binding (5 Nano Banana 3 sets, ORM R/G/B, OpenGL +Y)
  // -------------------------------------------------------------------------
  private loadPbrTexture(entry: M16PbrPlateEntry, key: (typeof M16_PBR_TEX_KEYS)[number], isSrgb: boolean): Promise<Texture> {
    const rel =
      key === "albedo"
        ? entry.runtimeAssetPaths.albedoPng
        : key === "normalGl"
          ? entry.runtimeAssetPaths.normalGlPng
          : entry.runtimeAssetPaths.ormPng;
    const tex = new Texture(resolveAssetUrl(rel), this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
    tex.name = `m16_${entry.plateId}_${key}`;
    tex.gammaSpace = isSrgb;
    // Mesh UVs are world-tiled via applyWorldBoxUv(mesh, entry.worldMetersPerTileU); keep
    // sampler scale 1.0 so tile size matches the manifest worldMetersPerTileU/V contract.
    tex.uScale = 1.0;
    tex.vScale = 1.0;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = Math.min(8, this.scene.getEngine().getCaps().maxAnisotropy || 4);
    this.m16OwnedTextures.push(tex);
    return new Promise<Texture>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve(tex);
      };
      if (tex.isReady()) return done();
      tex.onLoadObservable.addOnce(() => done());
      window.setTimeout(done, 4000);
    });
  }

  private createPbrMaterialForEntry(entry: M16PbrPlateEntry): Promise<PBRMaterial> {
    const existing = this.scene.getMaterialByName(entry.materialBinding.materialKey);
    if (existing instanceof PBRMaterial) {
      this.pbrMaterials.set(entry.plateId, existing);
      return Promise.resolve(existing);
    }
    const mat = new PBRMaterial(entry.materialBinding.materialKey, this.scene);
    mat.metallic = 1.0;
    mat.roughness = 1.0;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.invertNormalMapX = false;
    mat.invertNormalMapY = false;
    mat.ambientTextureStrength = 0.85;
    mat.environmentIntensity = entry.plateId === "pbr_tw_tiepiwu_corrugated_2k" ? 0.98 : 0.86;
    if (entry.plateId === "pbr_tw_tiepiwu_corrugated_2k") {
      // M17.5 S1 polish: lift dark corrugated shed shadow-side ambient floor to >= 42 lum without blowing highlights.
      mat.ambientColor = new Color3(0.15, 0.14, 0.13);
    }
    mat.directIntensity = 1.32;
    mat.maxSimultaneousLights = 4;
    mat.backFaceCulling = true;
    mat.albedoColor = entry.plateId === "pbr_tw_scooter_topbox_atlas_2k"
      ? Color3.White()
      : entry.plateId === "pbr_tw_tai9_weathered_asphalt_2k"
        ? new Color3(0.62, 0.63, 0.66)
        : entry.plateId === "pbr_tw_tiepiwu_corrugated_2k"
          ? new Color3(0.86, 0.86, 0.86)
          : new Color3(0.78, 0.78, 0.78);
    mat.metadata = { ...(mat.metadata ?? {}), m16PlateId: entry.plateId, m16OpenGLPlusY: true };
    this.pbrOwnedPush(mat);
    this.pbrMaterials.set(entry.plateId, mat);

    const albedoP = this.loadPbrTexture(entry, "albedo", true);
    const normalP = this.loadPbrTexture(entry, "normalGl", false);
    const ormP = this.loadPbrTexture(entry, "orm", false);
    return Promise.all([albedoP, normalP, ormP]).then(([albedo, normal, orm]) => {
      mat.albedoTexture = albedo;
      mat.bumpTexture = normal;
      mat.metallicTexture = orm;
      if (entry.plateId === "pbr_tw_tai9_weathered_asphalt_2k") {
        this.attachWetPuddle(mat, 1.0);
      }
      return mat;
    });
  }

  private pbrOwnedPush(mat: Material): void {
    this.m16OwnedMaterials.push(mat);
  }

  private attachWetPuddle(mat: PBRMaterial, crownScale = 1.0): void {
    const meta = (mat.metadata ?? {}) as Record<string, unknown>;
    if (meta.m16WetPuddleAttached === true) return;
    mat.maxSimultaneousLights = Math.max(mat.maxSimultaneousLights ?? 4, 7);
    const plug = new M14WetPuddlePlugin(this.scene, mat, { crownScale });
    this.wetPlugins.push(plug);
    mat.metadata = { ...meta, m16WetPuddleAttached: true };
  }

  ensurePbrMaterials(): Promise<void> {
    if (this.pbrReady) return Promise.resolve();
    if (this.pbrLoadPromise) return this.pbrLoadPromise;
    this.pbrLoadPromise = (async () => {
      const jobs = M16_PBR_PLATE_MANIFEST.map((entry) => this.createPbrMaterialForEntry(entry));
      await Promise.all(jobs);
      // S10 fold-in: concrete-tinted weathered asphalt PBR variation on the night depot loading apron
      // (shares the tai9 asphalt albedo/normal/ORM textures; zero extra GPU textures).
      const existingDepot = this.scene.getMaterialByName("mat_m16_depotConcreteWeathered");
      if (existingDepot instanceof PBRMaterial) {
        this.depotConcreteMat = existingDepot;
      } else {
        const base = this.pbrMaterials.get("pbr_tw_tai9_weathered_asphalt_2k");
        if (base) {
          // Construct fresh (never clone a MaterialPlugin-bearing base) sharing the same packed tai9 textures.
          const depot = new PBRMaterial("mat_m16_depotConcreteWeathered", this.scene);
          depot.albedoTexture = base.albedoTexture;
          depot.bumpTexture = base.bumpTexture;
          depot.metallicTexture = base.metallicTexture;
          depot.useAmbientOcclusionFromMetallicTextureRed = true;
          depot.useRoughnessFromMetallicTextureGreen = true;
          depot.useMetallnessFromMetallicTextureBlue = true;
          depot.useRoughnessFromMetallicTextureAlpha = false;
          depot.albedoColor = new Color3(0.50, 0.50, 0.49);
          depot.metallic = 1.0;
          depot.roughness = 1.0;
          depot.invertNormalMapX = false;
          depot.invertNormalMapY = false;
          depot.ambientTextureStrength = 0.85;
          depot.environmentIntensity = 0.86;
          depot.directIntensity = 1.38;
          depot.maxSimultaneousLights = 7;
          depot.backFaceCulling = true;
          depot.metadata = { ...(depot.metadata ?? {}), m16DepotConcrete: true };
          this.attachWetPuddle(depot, 1.35);
          this.m16OwnedMaterials.push(depot);
          this.depotConcreteMat = depot;
        }
      }
      this.pbrReady = true;
    })();
    return this.pbrLoadPromise;
  }

  getPbrMaterial(plateId: M16PbrPlateId): PBRMaterial | null {
    return this.pbrMaterials.get(plateId) ?? null;
  }

  getDepotConcreteMaterial(): PBRMaterial | null {
    return this.depotConcreteMat;
  }

  // -------------------------------------------------------------------------
  // M16.3 Surgical Polish helpers (EPE foil lid, ambient culls, coastal shading)
  // -------------------------------------------------------------------------
  private getEpeFoilMaterial(): PBRMaterial {
    const existing = this.scene.getMaterialByName("m16_epeFoilMat");
    if (existing instanceof PBRMaterial) return existing;
    const mat = new PBRMaterial("m16_epeFoilMat", this.scene);
    mat.albedoColor = Color3.FromHexString("#EEF4F7").toLinearSpace();
    mat.metallic = 0.55;
    mat.roughness = 0.25;
    mat.environmentIntensity = 1.45;
    mat.emissiveColor = new Color3(0.30, 0.32, 0.36);
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    const bumpTex = makeCanvasTexture(this.scene, "m16_epeFoilBumpTex", 256, 256, (ctx, w, h) => {
      const img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const nx = Math.sin((x / w) * Math.PI * 2 * 10) * 0.42 + Math.sin((y / h) * Math.PI * 2 * 16) * 0.16;
          const ny = Math.cos((y / h) * Math.PI * 2 * 10) * 0.42 + Math.cos((x / w) * Math.PI * 2 * 16) * 0.16;
          const nz = 1.0;
          const il = 1 / Math.hypot(nx, ny, nz);
          const k = (y * w + x) * 4;
          img.data[k] = Math.round((nx * il * 0.5 + 0.5) * 255);
          img.data[k + 1] = Math.round((ny * il * 0.5 + 0.5) * 255);
          img.data[k + 2] = Math.round((nz * il * 0.5 + 0.5) * 255);
          img.data[k + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    });
    bumpTex.gammaSpace = false;
    bumpTex.wrapU = Texture.WRAP_ADDRESSMODE;
    bumpTex.wrapV = Texture.WRAP_ADDRESSMODE;
    this.m16OwnedTextures.push(bumpTex);
    mat.bumpTexture = bumpTex;
    mat.bumpTexture.level = 0.55;
    this.m16OwnedMaterials.push(mat);
    return mat;
  }

  private setTopBoxLidAngle(deg: number): void {
    const rig = this.scooterRig;
    if (!rig || !rig.topBoxLidHinge) return;
    // glTF loader attaches a rotationQuaternion to imported nodes; rotation.x is ignored while a
    // quaternion is present, so clear it before driving the hinge Euler angle.
    rig.topBoxLidHinge.rotationQuaternion = null;
    rig.topBoxLidHinge.rotation.x = deg * DEG_TO_RAD;
    // Pure glTF TransformNode parents are not rendered themselves: force world-matrix propagation so the
    // 92 deg open pose actually swings the lid upright instead of staying collapsed on the box rim.
    rig.topBoxLidHinge.computeWorldMatrix(true);
    const open = deg > 25;
    const foil = open ? this.getEpeFoilMaterial() : null;
    for (const shell of rig.topBoxLidShells) {
      const target = open ? foil : rig.atlasMat;
      if (target && shell.material !== target) shell.material = target;
      shell.computeWorldMatrix(true);
    }
    for (const cm of rig.topBoxLidHinge.getChildMeshes(false)) cm.computeWorldMatrix(true);
  }

  private restoreAmbientCulls(): void {
    this.s1FoliageCullObserver?.remove();
    this.s1FoliageCullObserver = null;
    if (this.ambientCullRestore.length > 0) {
      const touched = new Set<Mesh>();
      for (const item of this.ambientCullRestore) {
        if (item.mesh && !(item.mesh as unknown as { isDisposed?: () => boolean }).isDisposed?.()) {
          item.mesh.thinInstanceSetMatrixAt(item.index, item.matrix, false);
          touched.add(item.mesh);
        }
      }
      for (const mesh of touched) {
        const mats = mesh.thinInstanceGetWorldMatrices();
        if (mats && mats.length > 0) {
          const flat = new Float32Array(mats.length * 16);
          for (let i = 0; i < mats.length; i += 1) mats[i]!.copyToArray(flat, i * 16);
          mesh.thinInstanceSetBuffer("matrix", flat, 16, true);
        }
        mesh.thinInstanceRefreshBoundingInfo(false);
      }
    }
    for (const m of this.ambientDisabledRestore) {
      if (m && !(m as unknown as { isDisposed?: () => boolean }).isDisposed?.()) {
        m.setEnabled(true);
        m.isVisible = true;
      }
    }
    for (const item of this.ambientMatRestore) {
      if (item.mesh && !(item.mesh as unknown as { isDisposed?: () => boolean }).isDisposed?.()) {
        item.mesh.material = item.material;
      }
    }
    this.ambientCullRestore = [];
    this.ambientDisabledRestore = [];
    this.ambientMatRestore = [];
    this.ambientCullKeys.clear();
  }

  /** Local-space geometry AABB for a thin-instance foliage master mesh (positions only). */
  private getFoliageGeometryBounds(m: Mesh): { min: Vector3; max: Vector3 } | null {
    const cached = this.foliageGeomBoundsCache.get(m.uniqueId);
    if (cached) return cached;
    const pos = m.getVerticesData("position");
    if (!pos || pos.length < 3) return null;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]!;
      const y = pos[i + 1]!;
      const z = pos[i + 2]!;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    const bounds = { min: new Vector3(minX, minY, minZ), max: new Vector3(maxX, maxY, maxZ) };
    this.foliageGeomBoundsCache.set(m.uniqueId, bounds);
    return bounds;
  }

  private disableAmbientMeshRestorable(m: Mesh): void {
    if (!m.isEnabled()) return;
    const key = `mesh:${m.uniqueId}`;
    if (this.ambientCullKeys.has(key)) return;
    this.ambientCullKeys.add(key);
    this.ambientDisabledRestore.push(m);
    m.setEnabled(false);
  }

  /**
   * S1 P0-A: cull ambient tree/palm meshes and thin-instance matrices intersecting the garage lot AABB
   * expanded +4.0 m behind the rear 鐵皮屋 wall and +4.0 m beyond the side perimeter walls.
   */
  private cullAmbientFoliageInGarageBox(anchor: { x: number; y: number; z: number; yaw: number }): void {
    const ca = Math.cos(anchor.yaw);
    const sa = Math.sin(anchor.yaw);
    const xMin = -17.05, xMax = 17.05;
    // +4.0 m behind the rear wall plus the full canopy/trunk depth of the tall palms rooted just behind it
    // (otherwise their crowns/trunks still peek over the roofline and slice the fascia sign).
    const zMin = -19.5, zMax = 15.0;
    const yMin = -2.0, yMax = 22.0;
    const toLocal = (wx: number, wy: number, wz: number): Vector3 => {
      const dx = wx - anchor.x;
      const dz = wz - anchor.z;
      return new Vector3(dx * ca - dz * sa, wy - anchor.y, dx * sa + dz * ca);
    };
    const corners: Vector3[] = [
      new Vector3(), new Vector3(), new Vector3(), new Vector3(),
      new Vector3(), new Vector3(), new Vector3(), new Vector3(),
    ];
    const testBounds = (minP: Vector3, maxP: Vector3): boolean => {
      let lx0 = Infinity, ly0 = Infinity, lz0 = Infinity;
      let lx1 = -Infinity, ly1 = -Infinity, lz1 = -Infinity;
      for (const c of corners) {
        const p = toLocal(c.x, c.y, c.z);
        if (p.x < lx0) lx0 = p.x;
        if (p.y < ly0) ly0 = p.y;
        if (p.z < lz0) lz0 = p.z;
        if (p.x > lx1) lx1 = p.x;
        if (p.y > ly1) ly1 = p.y;
        if (p.z > lz1) lz1 = p.z;
      }
      return lx1 >= xMin && lx0 <= xMax && ly1 >= yMin && ly0 <= yMax && lz1 >= zMin && lz0 <= zMax;
    };
    const fillCorners = (minP: Vector3, maxP: Vector3): void => {
      corners[0].set(minP.x, minP.y, minP.z);
      corners[1].set(maxP.x, minP.y, minP.z);
      corners[2].set(minP.x, maxP.y, minP.z);
      corners[3].set(maxP.x, maxP.y, minP.z);
      corners[4].set(minP.x, minP.y, maxP.z);
      corners[5].set(maxP.x, minP.y, maxP.z);
      corners[6].set(minP.x, maxP.y, maxP.z);
      corners[7].set(maxP.x, maxP.y, maxP.z);
    };
    const isFoliageMesh = (m: Mesh): boolean => {
      const name = m.name;
      const mat = m.material?.name ?? "";
      if (/^m16(?!sc_)/i.test(name)) return false;
      return /foliage|banyan|palm|tree|canopy|scrub|grassTuft/i.test(name) || /foliageBark|foliageAlpha/i.test(mat);
    };
    for (const m of this.scene.meshes) {
      if (!(m instanceof Mesh) || !m.isEnabled() || !m.isVisible || m.thinInstanceCount < 0) continue;
      if (!isFoliageMesh(m)) continue;
      const geom = this.getFoliageGeometryBounds(m);
      if (!geom) continue;
      if (m.thinInstanceCount > 0) {
        const mats = m.thinInstanceGetWorldMatrices();
        if (!mats || mats.length === 0) continue;
        const parentWorld = m.computeWorldMatrix(true);
        let touched = false;
        for (let i = 0; i < mats.length; i += 1) {
          const key = `thin:${m.uniqueId}:${i}`;
          const t = mats[i]!;
          const wt = t.multiply(parentWorld);
          fillCorners(geom.min, geom.max);
          for (const c of corners) Vector3.TransformCoordinatesToRef(c, wt, c);
          if (testBounds(geom.min, geom.max)) {
            if (!this.ambientCullKeys.has(key)) {
              this.ambientCullKeys.add(key);
              this.ambientCullRestore.push({ mesh: m, index: i, matrix: t.clone() });
            }
            if (Math.abs(t.m[0]!) > 1e-4 || Math.abs(t.m[5]!) > 1e-4) {
              m.thinInstanceSetMatrixAt(i, Matrix.Scaling(0.00001, 0.00001, 0.00001), false);
              touched = true;
            }
          }
        }
        if (touched) {
          // GlbAssetLibrary mounts thin buffers as static GPU buffers; flatten the updated CPU
          // matrices back through thinInstanceSetBuffer so the cull actually reaches the GPU.
          const updated = m.thinInstanceGetWorldMatrices();
          if (updated && updated.length > 0) {
            const flat = new Float32Array(updated.length * 16);
            for (let j = 0; j < updated.length; j += 1) updated[j]!.copyToArray(flat, j * 16);
            m.thinInstanceSetBuffer("matrix", flat, 16, true);
          }
          m.thinInstanceRefreshBoundingInfo(false);
        }
      } else {
        const key = `mesh:${m.uniqueId}`;
        const saved = corners.map((c) => c.clone());
        corners[0].set(geom.min.x, geom.min.y, geom.min.z);
        corners[1].set(geom.max.x, geom.min.y, geom.min.z);
        corners[2].set(geom.min.x, geom.max.y, geom.min.z);
        corners[3].set(geom.max.x, geom.max.y, geom.min.z);
        corners[4].set(geom.min.x, geom.min.y, geom.max.z);
        corners[5].set(geom.max.x, geom.min.y, geom.max.z);
        corners[6].set(geom.min.x, geom.max.y, geom.max.z);
        corners[7].set(geom.max.x, geom.max.y, geom.max.z);
        const world = m.computeWorldMatrix(true);
        for (const c of corners) Vector3.TransformCoordinatesToRef(c, world, c);
        const hit = testBounds(geom.min, geom.max);
        for (let k = 0; k < 8; k += 1) corners[k].copyFrom(saved[k]!);
        if (hit) {
          if (this.ambientCullKeys.has(key)) {
            if (m.isEnabled()) m.setEnabled(false);
          } else {
            this.disableAmbientMeshRestorable(m);
          }
        }
      }
    }
  }

  private cullThinInstancesInBox(nameRe: RegExp, cx: number, cz: number, halfX: number, halfZ: number): number {
    let culled = 0;
    for (const m of this.scene.meshes) {
      if (!(m instanceof Mesh) || !m.isEnabled() || m.thinInstanceCount <= 0 || !nameRe.test(m.name)) continue;
      const mats = m.thinInstanceGetWorldMatrices();
      if (!mats || mats.length === 0) continue;
      const parentWorld = m.computeWorldMatrix(true);
      let touched = false;
      for (let i = 0; i < mats.length; i += 1) {
        const t = mats[i]!;
        const wt = t.multiply(parentWorld);
        const tx = wt.m[12]!;
        const tz = wt.m[14]!;
        if (Math.abs(tx - cx) <= halfX && Math.abs(tz - cz) <= halfZ) {
          this.ambientCullRestore.push({ mesh: m, index: i, matrix: t.clone() });
          m.thinInstanceSetMatrixAt(i, Matrix.Scaling(0.00001, 0.00001, 0.00001), false);
          touched = true;
          culled += 1;
        }
      }
      if (touched) {
        m.thinInstanceBufferUpdated("matrix");
        m.thinInstanceRefreshBoundingInfo(false);
      }
    }
    return culled;
  }

  private setAmbientScooterTrafficEnabled(enabled: boolean): void {
    const trafficRoot = this.scene.getTransformNodeByName("m15_trafficRoot");
    if (trafficRoot) trafficRoot.setEnabled(enabled);
    for (const m of this.scene.meshes) {
      if (/^m15ti_scooter_|^aiScooterRiders$|^aiBody_scooter$|^aiTrim_scooter$/i.test(m.name)) {
        m.setEnabled(enabled);
      }
    }
  }

  private applyCoastalEnhancements(enable: boolean): void {
    // S4/S5 Pacific Ocean: replace the flat cyan harbor plane with a Fresnel + wave-shaded shader
    // (subtle deep-cobalt / turquoise swell bands + grazing crest highlights; ridge silhouettes intact).
    if (enable) {
      const pacific = this.scene.getMeshByName("m11_tm_pacificWater");
      if (pacific instanceof Mesh && !this.s4OceanPrevMat) {
        if (!this.s4OceanShaderMat) {
        if (!Effect.ShadersStore["m16S4PacificVertexShader"]) {
          Effect.ShadersStore["m16S4PacificVertexShader"] = `precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec3 vWorldPos;
void main() {
  vec4 wp = world * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;
          Effect.ShadersStore["m16S4PacificFragmentShader"] = `precision highp float;
varying vec3 vWorldPos;
uniform vec3 uCamPos;
float p16Hash(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
float p16Noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(p16Hash(i), p16Hash(i + vec2(1.0, 0.0)), u.x), mix(p16Hash(i + vec2(0.0, 1.0)), p16Hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float p16Fbm(vec2 p) { return p16Noise(p) * 0.55 + p16Noise(p * 2.07 + vec2(4.3, -1.7)) * 0.30 + p16Noise(p * 4.13 - vec2(2.1, 5.3)) * 0.15; }
void main() {
  vec2 wp = vWorldPos.xz;
  float wA = p16Fbm(wp * 0.0016 + vec2(1.7, 4.2));
  float wB = p16Fbm(wp * 0.010 + vec2(3.3, 1.4));
  float wD = p16Fbm(wp * 0.032 - vec2(2.2, 4.8));
  float wC = p16Noise(wp * 0.085 + vec2(wA * 3.0, wB * 2.5));
  float swell = sin(wp.x * 0.05 + wp.y * 0.03 + wA * 4.5) * 0.5 + 0.5;
  float bands = smoothstep(0.36, 0.72, wA * 0.22 + wB * 0.34 + wD * 0.22 + swell * 0.22);
  vec3 deepC = vec3(0.003, 0.016, 0.052);
  vec3 midC = vec3(0.010, 0.060, 0.130);
  vec3 shallowC = vec3(0.024, 0.125, 0.215);
  vec3 crestC = vec3(0.24, 0.40, 0.48);
  vec3 col = mix(deepC, midC, smoothstep(0.16, 0.78, wA * 0.5 + wB * 0.5));
  col = mix(col, shallowC, smoothstep(0.44, 0.90, wB * 0.6 + wD * 0.4) * 0.64);
  col = mix(col, crestC, bands * 0.78 + smoothstep(0.62, 0.90, wC) * 0.20);
  vec3 V = normalize(uCamPos - vWorldPos);
  float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 3.4);
  col = mix(col, vec3(0.080, 0.19, 0.32), clamp(fres * 0.38, 0.0, 0.32));
  float dist = length(uCamPos.xz - wp);
  col = mix(col, vec3(0.050, 0.135, 0.255), clamp(1.0 - exp(-dist * 0.00045), 0.0, 0.78));
  gl_FragColor = vec4(col, 1.0);
}`;
        }
        const oceanMat = new ShaderMaterial(
          "m16S4PacificOceanMat",
          this.scene,
          { vertex: "m16S4Pacific", fragment: "m16S4Pacific" },
          {
            attributes: ["position"],
            uniforms: ["world", "worldViewProjection", "uCamPos"],
            needAlphaBlending: false,
          },
        );
        oceanMat.backFaceCulling = false;
        oceanMat.onBindObservable.add(() => {
          const cp = this.scene.activeCamera?.globalPosition;
          if (cp) oceanMat.setVector3("uCamPos", cp);
        });
        this.s4OceanShaderMat = oceanMat;
        this.m16OwnedMaterials.push(oceanMat);
        }
        this.s4OceanPrevMat = pacific.material;
      }
      if (pacific instanceof Mesh && this.s4OceanShaderMat) {
        pacific.material = this.s4OceanShaderMat;
      }
    } else if (this.s4OceanPrevMat) {
      const pacific = this.scene.getMeshByName("m11_tm_pacificWater");
      if (pacific instanceof Mesh) pacific.material = this.s4OceanPrevMat;
      this.s4OceanPrevMat = null;
    }
    const water = this.scene.getMaterialByName("pbrV2_harborWaterFresnel");
    if (water instanceof PBRMaterial) {
      if (enable) {
        if (!this.harborWaterBase) {
          this.harborWaterBase = {
            albedo: water.albedoColor.clone(),
            metallic: water.metallic,
            roughness: water.roughness,
            env: water.environmentIntensity,
            direct: water.directIntensity,
            ccInt: water.clearCoat?.intensity ?? 0,
            ccRough: water.clearCoat?.roughness ?? 0,
            bumpLevel: water.bumpTexture?.level ?? 0,
            ccBumpLevel: water.clearCoat?.bumpTexture?.level ?? 0,
          };
        }
        water.albedoColor = new Color3(0.010, 0.046, 0.090);
        water.metallic = 0.02;
        water.roughness = 0.27;
        water.environmentIntensity = 1.02;
        water.directIntensity = 0.82;
        if (water.clearCoat) {
          water.clearCoat.intensity = 0.68;
          water.clearCoat.roughness = 0.16;
        }
        if (water.bumpTexture) water.bumpTexture.level = 0.74;
        if (water.clearCoat?.bumpTexture) water.clearCoat.bumpTexture.level = 0.52;
      } else if (this.harborWaterBase) {
        const b = this.harborWaterBase as {
          albedo: Color3; metallic: number; roughness: number; env: number; direct: number;
          ccInt: number; ccRough: number; bumpLevel: number; ccBumpLevel: number;
        };
        water.albedoColor = b.albedo.clone();
        water.metallic = b.metallic;
        water.roughness = b.roughness;
        water.environmentIntensity = b.env;
        water.directIntensity = b.direct;
        if (water.clearCoat) {
          water.clearCoat.intensity = b.ccInt;
          water.clearCoat.roughness = b.ccRough;
        }
        if (water.bumpTexture) water.bumpTexture.level = b.bumpLevel;
        if (water.clearCoat?.bumpTexture) water.clearCoat.bumpTexture.level = b.ccBumpLevel;
        this.harborWaterBase = null;
      }
    }
    const road = this.getPbrMaterial("pbr_tw_tai9_weathered_asphalt_2k");
    if (road) {
      if (enable) {
        if (!this.roadMatBase) {
          this.roadMatBase = {
            albedo: road.albedoColor.clone(),
            roughness: road.roughness,
            metallic: road.metallic,
            env: road.environmentIntensity,
            direct: road.directIntensity,
            ccEnabled: road.clearCoat?.isEnabled ?? false,
          };
        }
        // Clamp noon grazing sun specular / fog washout on distant coastal road segments (S4/S5)
        road.albedoColor = (this.roadMatBase as { albedo: Color3 }).albedo.scale(0.72);
        road.roughness = 0.97;
        road.metallic = 0.0;
        road.environmentIntensity = 0.3;
        road.directIntensity = 0.62;
        if (road.clearCoat) road.clearCoat.isEnabled = false;
        if (this.fogDensityBase === null) this.fogDensityBase = this.scene.fogDensity;
        this.scene.fogDensity = this.fogDensityBase * 0.42;
      } else if (this.roadMatBase) {
        const b = this.roadMatBase as {
          albedo: Color3; roughness: number; metallic: number; env: number; direct: number; ccEnabled: boolean;
        };
        road.albedoColor = b.albedo.clone();
        road.roughness = b.roughness;
        road.metallic = b.metallic;
        road.environmentIntensity = b.env;
        road.directIntensity = b.direct;
        if (road.clearCoat) road.clearCoat.isEnabled = b.ccEnabled;
        this.roadMatBase = null;
      }
    }
    if (this.fogDensityBase !== null && !enable) {
      this.scene.fogDensity = this.fogDensityBase;
      this.fogDensityBase = null;
    }
  }

  private ensureM16LazyStageRoot(): TransformNode {
    if (!this.stageRoot) {
      this.stageRoot = new TransformNode("m16_aaStageRoot", this.scene);
    }
    return this.stageRoot;
  }

  private cleanupUnusedM16Materials(): void {
    const referenced = new Set<Material>();
    for (const m of this.scene.meshes) {
      if (m.material) referenced.add(m.material);
    }
    const keep = new Set<Material>();
    for (const mat of this.pbrMaterials.values()) keep.add(mat);
    if (this.depotConcreteMat) keep.add(this.depotConcreteMat);
    if (this.scooterRig) {
      keep.add(this.scooterRig.dashMat);
      keep.add(this.scooterRig.mirrorMatL);
      keep.add(this.scooterRig.mirrorMatR);
      keep.add(this.scooterRig.windscreenMat);
      if (this.scooterRig.atlasMat) keep.add(this.scooterRig.atlasMat);
    }
    for (const shell of this.scooterRig?.topBoxLidShells ?? []) {
      if (shell.material) keep.add(shell.material);
    }
    if (this.rockfallKit) {
      keep.add(this.rockfallKit.signMat);
      keep.add(this.rockfallKit.trailer0.redMat);
      keep.add(this.rockfallKit.trailer0.greenMat);
      keep.add(this.rockfallKit.trailer0.countdownMat);
      keep.add(this.rockfallKit.trailer1.redMat);
      keep.add(this.rockfallKit.trailer1.greenMat);
      keep.add(this.rockfallKit.trailer1.countdownMat);
    }
    const remaining: Material[] = [];
    for (const mat of this.m16OwnedMaterials) {
      if (keep.has(mat) || referenced.has(mat)) {
        remaining.push(mat);
        continue;
      }
      if (mat === this.m16BackdropMat) this.m16BackdropMat = null;
      if (mat === this.m16TripodSignMat) this.m16TripodSignMat = null;
      if (mat === this.m16SignMat) this.m16SignMat = null;
      try {
        mat.dispose(false, false);
      } catch {
        /* ignore */
      }
    }
    this.m16OwnedMaterials = remaining;
  }

  private clearStageRoot(): void {
    if (this.stageRoot) {
      this.stageRoot.dispose(false, false);
      this.stageRoot = null;
    }
    this.rockfallStageRoot = null;
    this.stageCrosswindRollRad = 0;
    if (this.m16HandheldRoot) {
      this.m16HandheldRoot.dispose(false, false);
      this.m16HandheldRoot = null;
    }
    this.m16BackdropPlaneCount = 0;
    this.pbrOverlayCount = 0;
    this.stageStillId = null;
    this.cleanupUnusedM16Materials();
  }

  /**
   * WP18.2 unified residency hook: evicts non-active M16 PBR plates whose materials
   * are not referenced by any surviving mesh, freeing VRAM and material slots.
   */
  public evictInactivePbrPlates(keepIds: readonly M16PbrPlateId[]): number {
    const keepSet = new Set<M16PbrPlateId>(keepIds);
    const inUse = new Set<Material>();
    for (const m of this.scene.meshes) {
      if (m.material) inUse.add(m.material);
    }
    let evicted = 0;
    for (const [plateId, mat] of [...this.pbrMaterials.entries()]) {
      if (keepSet.has(plateId)) continue;
      if (inUse.has(mat)) continue;
      this.pbrMaterials.delete(plateId);
      const idx = this.m16OwnedMaterials.indexOf(mat);
      if (idx >= 0) this.m16OwnedMaterials.splice(idx, 1);
      try {
        mat.dispose(false, true);
      } catch {
        /* ignore */
      }
      evicted += 1;
    }
    if (evicted > 0) {
      this.pbrReady = false;
      this.pbrLoadPromise = null;
    }
    return evicted;
  }

  // -------------------------------------------------------------------------
  // Scooter GLB + Pivots + LCD + RTT Mirrors + Windscreen
  // -------------------------------------------------------------------------
  private ensureScooterLoaded(): Promise<void> {
    if (this.scooterRig) return Promise.resolve();
    if (this.scooterLoadPromise) return this.scooterLoadPromise;
    this.scooterLoadPromise = (async () => {
      await this.ensurePbrMaterials();
      const handle = await this.glb.instantiate("models/m16/m16_hero_scooter_1p.glb", {
        namePrefix: "m16sc",
        castShadows: true,
        receiveShadows: true,
        environmentIntensity: 1.05,
      });
      const rootNode = findNodeBySuffix(handle.root, "scooter_root") ?? handle.root;
      const leanPivot = findNodeBySuffix(handle.root, "scooter_lean_pivot");
      const forkPivot = findNodeBySuffix(handle.root, "scooter_fork_steer_pivot");
      const brakeLeverL = findNodeBySuffix(handle.root, "brake_lever_L");
      const brakeLeverR = findNodeBySuffix(handle.root, "brake_lever_R");
      const topBoxLidHinge = findNodeBySuffix(handle.root, "topbox_lid_hinge");

      // Shared PBR materials for scooter trims (bound to existing library where possible)
      const darkMat = this.getOrCreateSharedPbr("m16_scooterDarkTrimMat", "#15181D", 0.86, 0.06);
      const chromeMat = this.pbr.get("pbrV2_weatheredSteel");
      const tailMat = this.getOrCreateSharedPbr("m16_scooterTailLampMat", "#B81D1D", 0.22, 0.05, "#FF2E1F", 1.9);

      // Dashboard LCD DynamicTexture + unlit material
      const dashTex = makeCanvasTexture(this.scene, "m16_dashLcdTex", 640, 320, (ctx, w, h) => {
        ctx.fillStyle = "#04131B";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#0E7490";
        ctx.fillRect(0, 0, w, 36);
        ctx.fillStyle = "#083344";
        ctx.fillRect(0, h - 40, w, 40);
        ctx.fillStyle = "#E0F2FE";
        ctx.font = "bold 21px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText("東榮速配 125cc 宅配模式 · 花東線", 14, 26);
      });
      this.m16OwnedTextures.push(dashTex);
      const dashMat = makeUnlitPbr(this.scene, "m16_dashLcdMat", dashTex, 1.35);
      this.m16OwnedMaterials.push(dashMat);

      // Windscreen rain droplet/fog ShaderMaterial (`uDropletDensity`, `uFogging`, `uRain`)
      if (!Effect.ShadersStore["m16WindscreenVertexShader"]) {
        Effect.ShadersStore["m16WindscreenVertexShader"] = `precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main() { vUV = uv; gl_Position = worldViewProjection * vec4(position, 1.0); }`;
        Effect.ShadersStore["m16WindscreenFragmentShader"] = `precision highp float;
varying vec2 vUV;
uniform float uTime;
uniform float uDropletDensity;
uniform float uFogging;
uniform float uRain;
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float droplets(vec2 uv, float dens) {
  vec2 g = uv * vec2(36.0, 23.0);
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  float h = hash21(id);
  float act = step(1.0 - dens * 0.62, h);
  vec2 off = vec2(hash21(id + 3.1), hash21(id + 7.7)) * 0.25 - 0.125;
  float r = 0.06 + 0.09 * hash21(id + 11.3);
  float d = smoothstep(r, r * 0.30, length(f - off));
  return d * act;
}
void main() {
  float d = droplets(vUV, uDropletDensity);
  float streak = smoothstep(0.88, 1.0, vUV.y) * uRain * 0.10;
  vec3 col = mix(vec3(0.55, 0.68, 0.78), vec3(0.86, 0.93, 0.98), d);
  col = mix(col, vec3(0.76, 0.82, 0.87), uFogging * 0.40 * (1.0 - d * 0.5));
  float edgeFade = smoothstep(0.0, 0.12, vUV.x) * smoothstep(0.0, 0.12, 1.0 - vUV.x) * smoothstep(0.0, 0.16, vUV.y) * smoothstep(0.0, 0.12, 1.0 - vUV.y);
  float alpha = clamp(0.006 + d * 0.20 + uFogging * 0.07 + streak, 0.0, 0.24) * edgeFade;
  gl_FragColor = vec4(col, alpha);
}`;
      }
      const windscreenMat = new ShaderMaterial(
        "m16_windscreenRainMat",
        this.scene,
        { vertex: "m16Windscreen", fragment: "m16Windscreen" },
        {
          attributes: ["position", "uv"],
          uniforms: ["worldViewProjection", "uTime", "uDropletDensity", "uFogging", "uRain"],
          needAlphaBlending: true,
        },
      );
      windscreenMat.backFaceCulling = false;
      windscreenMat.separateCullingPass = true;
      (windscreenMat as unknown as { alphaMode?: number }).alphaMode = 2; // Constants.ALPHA_COMBINE
      windscreenMat.setFloat("uTime", 0);
      windscreenMat.setFloat("uDropletDensity", 0.35);
      windscreenMat.setFloat("uFogging", 0.12);
      windscreenMat.setFloat("uRain", 0.4);
      this.m16OwnedMaterials.push(windscreenMat);

      // Dual live RenderTargetTexture side mirrors (`mirror_rtt_L`, `mirror_rtt_R`)
      const mkMirror = (name: string) => {
        const cam = new FreeCamera(`m16_${name}_cam`, new Vector3(0, 2, 0), this.scene);
        cam.fov = 0.82;
        cam.minZ = 0.15;
        cam.maxZ = 320;
        const rtt = new RenderTargetTexture(
          name,
          { width: 256, height: 192 },
          this.scene,
          false,
          true,
        );
        rtt.activeCamera = cam;
        rtt.clearColor = new Color4(0.30, 0.39, 0.50, 1);
        rtt.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;
        rtt.renderList = [];
        rtt.onBeforeRenderObservable.add(() => {
          (rtt as unknown as { __m16PrevFog?: boolean }).__m16PrevFog = this.scene.fogEnabled;
          (rtt as unknown as { __m16PrevEnv?: number }).__m16PrevEnv = this.scene.environmentIntensity;
          this.scene.fogEnabled = false;
          this.scene.environmentIntensity = Math.max(this.scene.environmentIntensity, 1.18);
        });
        rtt.onAfterRenderObservable.add(() => {
          const prevFog = (rtt as unknown as { __m16PrevFog?: boolean }).__m16PrevFog ?? true;
          const prevEnv = (rtt as unknown as { __m16PrevEnv?: number }).__m16PrevEnv ?? 1;
          this.scene.fogEnabled = prevFog;
          this.scene.environmentIntensity = prevEnv;
        });
        this.scene.customRenderTargets.push(rtt);
        const mat = makeUnlitPbr(this.scene, `m16_${name}_mat`, rtt, 1.18);
        mat.backFaceCulling = false;
        this.m16OwnedMaterials.push(mat);
        return { cam, rtt, mat };
      };
      const mirrorL = mkMirror("mirror_rtt_L");
      const mirrorR = mkMirror("mirror_rtt_R");

      // Disable the GLB's tiny legacy LCD quads; mount a crisp readable backlit LCD overlay
      // under the fork pivot (flipped X so text reads correctly through the glTF __root__ mirror).
      if (forkPivot) {
        for (const orig of findMeshesByMaterialSubstr(handle.root, "dash_lcd")) orig.setEnabled(false);
        const dashOverlay = MeshBuilder.CreatePlane(
          "m16DashLcdOverlay",
          { width: 0.315, height: 0.16, sideOrientation: Mesh.DOUBLESIDE },
          this.scene,
        );
        dashOverlay.parent = forkPivot;
        dashOverlay.position.set(0, 0.268, -0.088);
        dashOverlay.scaling.x = -1;
        dashOverlay.material = dashMat;
        dashOverlay.isPickable = false;
      }

      // Replace scooter GLB primitive materials with shared bindings
      const oldMats = new Set<Material>();
      const atlasMat = this.getPbrMaterial("pbr_tw_scooter_topbox_atlas_2k");
      for (const m of handle.meshes) {
        if (!(m instanceof Mesh)) continue;
        const old = m.material;
        const nm = (old?.name ?? "").toLowerCase();
        const meshLower = m.name.toLowerCase();
        if (old) oldMats.add(old);
        if (nm.includes("atlas_body") && atlasMat) {
          m.material = atlasMat;
        } else if (nm.includes("epe_foil")) {
          m.material = this.getEpeFoilMaterial();
        } else if (nm.includes("dark_trim") || nm.includes("seat_vinyl") || nm.includes("tire_rubber")) {
          m.material = darkMat;
        } else if (nm.includes("chrome_metal")) {
          m.material = chromeMat;
        } else if (nm.includes("led_taillight")) {
          m.material = tailMat;
        } else if (nm.includes("dash_lcd") || meshLower.includes("dash_lcd_screen")) {
          m.material = dashMat;
        } else if (nm.includes("mirror_rtt_l")) {
          m.material = mirrorL.mat;
        } else if (nm.includes("mirror_rtt_r")) {
          m.material = mirrorR.mat;
        } else if (nm.includes("windscreen_glass") || meshLower.includes("windscreen_rain")) {
          m.material = windscreenMat;
        }
        m.hasVertexAlpha = false;
        m.isPickable = false;
        m.receiveShadows = true;
      }
      // Dispose GLB placeholder materials no longer referenced by any scene mesh
      for (const mat of oldMats) {
        if (this.scene.meshes.some((m) => m.material === mat)) continue;
        if (this.m16OwnedMaterials.includes(mat)) continue;
        try {
          mat.dispose(false, true);
        } catch {
          /* ignore */
        }
      }

      const topBoxLidShells: Mesh[] = [];
      if (topBoxLidHinge) {
        for (const cm of topBoxLidHinge.getChildMeshes(false)) {
          if (cm instanceof Mesh && atlasMat && cm.material === atlasMat) topBoxLidShells.push(cm);
        }
      }
      this.scooterRig = {
        handle,
        rootNode,
        leanPivot,
        forkPivot,
        brakeLeverL,
        brakeLeverR,
        topBoxLidHinge,
        topBoxLidShells,
        atlasMat,
        dashMat,
        dashTex,
        mirrorMatL: mirrorL.mat,
        mirrorMatR: mirrorR.mat,
        mirrorRttL: mirrorL.rtt,
        mirrorRttR: mirrorR.rtt,
        mirrorCamL: mirrorL.cam,
        mirrorCamR: mirrorR.cam,
        windscreenMat,
      };
      // Hide by default until M16 staging/live activation (keeps legacy suites untouched)
      handle.root.setEnabled(false);
      this.lastScooterPose = null;
    })();
    return this.scooterLoadPromise;
  }

  private getOrCreateSharedPbr(
    name: string,
    hex: string,
    roughness: number,
    metallic: number,
    emissiveHex?: string,
    emissiveIntensity = 0,
  ): PBRMaterial {
    const existing = this.scene.getMaterialByName(name);
    if (existing instanceof PBRMaterial) return existing;
    const mat = new PBRMaterial(name, this.scene);
    mat.albedoColor = Color3.FromHexString(hex).toLinearSpace();
    mat.roughness = roughness;
    mat.metallic = metallic;
    mat.environmentIntensity = 0.9;
    if (emissiveHex && emissiveIntensity > 0) {
      mat.emissiveColor = Color3.FromHexString(emissiveHex).toLinearSpace();
      mat.emissiveIntensity = emissiveIntensity;
    }
    this.m16OwnedMaterials.push(mat);
    return mat;
  }

  private drawDashLcd(opts: {
    speedKmh: number;
    radioTicker: string;
    coldTempC: number;
    inBoxCount: number;
    modeLabel: string;
  }): void {
    if (!this.scooterRig) return;
    const tex = this.scooterRig.dashTex;
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const w = 640;
    const h = 320;
    ctx.fillStyle = "#04131B";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#0E7490";
    ctx.fillRect(0, 0, w, 40);
    ctx.fillStyle = "#ECFEFF";
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("東榮速配 125cc 宅配模式 · 花東線", 16, 29);
    // Speed big digits
    ctx.fillStyle = "#7DF9FF";
    ctx.font = "bold 122px monospace";
    ctx.textAlign = "left";
    ctx.fillText(String(Math.max(0, Math.round(opts.speedKmh))).padStart(2, " "), 22, 172);
    ctx.fillStyle = "#A5F3FC";
    ctx.font = "bold 30px sans-serif";
    ctx.fillText("km/h", 260, 166);
    // Mode + cold chain temp
    ctx.fillStyle = "#FDE68A";
    ctx.font = "bold 30px sans-serif";
    ctx.fillText(opts.modeLabel, 360, 106);
    ctx.fillStyle = "#BBF7D0";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText(`冷鏈 ${opts.coldTempC.toFixed(1)}°C`, 360, 148);
    ctx.fillStyle = "#FED7AA";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText(`後箱 ${opts.inBoxCount}/${MAX_TOPBOX_PARCEL_SLOTS}`, 360, 188);
    // Divider + radio ticker
    ctx.strokeStyle = "#155E75";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(16, 220);
    ctx.lineTo(w - 16, 220);
    ctx.stroke();
    ctx.fillStyle = "#22D3EE";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("花東 / 南迴 離線電台", 16, 248);
    const ticker = auditTraditionalChineseGlyphSafety(opts.radioTicker).zeroTofuSafe
      ? opts.radioTicker
      : "花東配送 · 路況正常";
    ctx.fillStyle = "#F8FAFC";
    ctx.font = "bold 21px sans-serif";
    const line1 = ticker.slice(0, 28);
    const line2 = ticker.slice(28, 56);
    ctx.fillText(line1, 16, 278);
    if (line2.length > 0) ctx.fillText(line2, 16, 306);
    else {
      ctx.fillStyle = "#67E8F9";
      ctx.font = "bold 17px monospace";
      ctx.fillText("FM 96.7 · 台9線 / 台9戊 / 金崙大橋", 16, 306);
    }
    tex.update(true);
  }

  private updateScooterRuntimeVisuals(pose: M16ScooterPose): void {
    const rig = this.scooterRig;
    if (!rig) return;
    const leanDeg = Math.max(-34, Math.min(34, pose.leanDeg ?? 0));
    const forkDeg = pose.forkSteerDeg ?? 0;
    // Drive the outer Babylon wrapper node in world space so the glTF `__root__` right-handed
    // handedness adapter (negative X scale) stays intact below it.
    rig.rootNode.position.set(0, 0, 0);
    rig.rootNode.rotation.set(0, 0, 0);
    rig.handle.root.position.set(pose.x, pose.y, pose.z);
    rig.handle.root.rotation.set(0, pose.yawRad, 0);
    if (rig.leanPivot) {
      rig.leanPivot.rotation.z = -leanDeg * DEG_TO_RAD;
    }
    if (rig.forkPivot) {
      rig.forkPivot.rotation.y = forkDeg * DEG_TO_RAD;
    }
    const brake = pose.braking01 ?? 0;
    if (rig.brakeLeverL) rig.brakeLeverL.rotation.z = -brake * 14 * DEG_TO_RAD;
    if (rig.brakeLeverR) rig.brakeLeverR.rotation.z = -brake * 14 * DEG_TO_RAD;
    {
      const lidDeg = pose.topBoxLidOpenDeg ?? this.topBox.lidHingeAngleDeg;
      // Positive X rotation swings the insulated lid upright; propagate matrices + swap in EPE foil liner.
      this.setTopBoxLidAngle(lidDeg);
    }
    const droplet = Math.max(0, Math.min(1, pose.wetDroplet01 ?? this.kinematics.visorDropletDensity01));
    const fog = Math.max(0, Math.min(1, pose.fogging01 ?? this.kinematics.visorFogging01));
    rig.windscreenMat.setFloat("uDropletDensity", droplet);
    rig.windscreenMat.setFloat("uFogging", fog);
    rig.windscreenMat.setFloat("uRain", Math.min(1, Math.max(droplet, fog)));
    rig.windscreenMat.setFloat("uTime", performance.now() * 0.001);
    const coldTemp = pose.coldTempC ?? this.topBox.internalAirTempC;
    const inBox = pose.inBoxCount ?? this.topBox.inBoxCount;
    const modeLabel = pose.speedKmh && pose.speedKmh > 5 ? (droplet > 0.35 ? "雨天模式" : "行駛模式") : "停靠待命";
    this.drawDashLcd({
      speedKmh: pose.speedKmh ?? 0,
      radioTicker: pose.radioTickerZh ?? this.liveRadioTicker,
      coldTempC: coldTemp,
      inBoxCount: inBox,
      modeLabel,
    });
    this.lastScooterPose = pose;
    this.scooterShown = pose.show !== false;
    rig.handle.root.setEnabled(this.scooterShown);
    // Drive dual RTT mirror cameras from scooter world pose (looking back left/right)
    if (pose.show !== false) {
      const fx = Math.sin(pose.yawRad);
      const fz = Math.cos(pose.yawRad);
      const rx = Math.cos(pose.yawRad);
      const rz = -Math.sin(pose.yawRad);
      const mirrorY = pose.y + 1.08;
      const camLX = pose.x + fx * 0.42 + rx * 0.24;
      const camLZ = pose.z + fz * 0.42 + rz * 0.24;
      const camRX = pose.x + fx * 0.42 - rx * 0.24;
      const camRZ = pose.z + fz * 0.42 - rz * 0.24;
      // S2 mirror polish: extra -4 deg downward pitch (11 m * tan(4 deg) = 0.77 m) so the upper mirror
      // half shows rear streetscape / road instead of empty sky horizon.
      rig.mirrorCamL.position.set(camLX, mirrorY, camLZ);
      rig.mirrorCamL.setTarget(new Vector3(camLX - fx * 11 + rx * 1.1, mirrorY - 1.72, camLZ - fz * 11 + rz * 1.1));
      rig.mirrorCamR.position.set(camRX, mirrorY, camRZ);
      rig.mirrorCamR.setTarget(new Vector3(camRX - fx * 11 - rx * 1.1, mirrorY - 1.72, camRZ - fz * 11 - rz * 1.1));
      this.mirrorListsDirty = true;
    }
  }

  private ensureMirrorRenderLists(): void {
    if (!this.scooterRig || !this.mirrorListsDirty) return;
    const pose = this.lastScooterPose;
    if (!pose) return;
    const rig = this.scooterRig;
    const candidates = this.scene.meshes.filter((m) => {
      if (!m.isEnabled() || !m.isVisible || m.getTotalVertices() === 0) return false;
      const n = m.name;
      if (/^m16sc_/.test(n) || /^m16_aa/.test(n) || /^m15_aa/.test(n) || /^m14_|^m13SkyDome/.test(n)) return false;
      if (/mirror|hud|screen|lcd|lens|headlight|glow/i.test(n) && n.length < 40) return false;
      const dx = m.getAbsolutePosition().x - pose.x;
      const dz = m.getAbsolutePosition().z - pose.z;
      return dx * dx + dz * dz <= 110 * 110;
    });
    // Prefer large contextual meshes: buildings, road deck, terrain, props, vehicles
    const ranked = candidates
      .map((m) => ({
        m,
        score:
          (/road|deck|terrain|asphalt|building|qilou|shop|house|apron|wall|street|truck|trailer|scooter|fixture|door|column|pillar|sign|locker|dumpster|crate|guardrail/i.test(m.name) ? 10 : 1) *
          Math.max(1, m.getTotalVertices() / 400),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 24)
      .map((e) => e.m);
    for (const rtt of [rig.mirrorRttL, rig.mirrorRttR]) {
      rtt.renderList = ranked;
      rtt.resetRefreshCounter?.();
    }
    this.mirrorListsDirty = false;
    this.mirrorListsSet = true;
  }

  // -------------------------------------------------------------------------
  // Rockfall Control Kit (GLB thin-instanced barriers/cones/boards + signal trailers)
  // -------------------------------------------------------------------------
  private async loadRockfallTemplates(): Promise<Map<string, ThinTemplateMesh[]>> {
    if (this.rockfallTemplates) return this.rockfallTemplates;
    const container = await this.glb.loadContainer("models/m16/m16_rockfall_control_kit.glb");
    const out = new Map<string, ThinTemplateMesh[]>();
    const keys = ["jersey_barrier_01", "tw_cone_01", "tripod_warning_board"];
    for (const key of keys) {
      const arr: ThinTemplateMesh[] = [];
      for (const cm of container.meshes) {
        if (!(cm instanceof Mesh)) continue;
        if (!cm.name.includes(key)) continue;
        const pos = cm.getVerticesData(VertexBuffer.PositionKind);
        const idx = cm.getIndices();
        if (!pos || !idx) continue;
        const norm = cm.getVerticesData(VertexBuffer.NormalKind);
        const uv = cm.getVerticesData(VertexBuffer.UVKind);
        const matName = cm.material?.name ?? "";
        const indices = idx instanceof Uint32Array ? idx : new Uint32Array(Array.from(idx));
        arr.push({
          geometry: {
            positions: new Float32Array(pos),
            normals: norm ? new Float32Array(norm) : null,
            uvs: uv ? new Float32Array(uv) : null,
            indices,
          },
          materialName: matName,
        });
      }
      out.set(key, arr);
    }
    this.rockfallTemplates = out;
    return out;
  }

  private makeThinFromSourceMesh(
    name: string,
    src: Mesh,
    placementMatrices: Float32Array,
    parent: TransformNode,
    matOverride?: Material,
  ): Mesh | null {
    const clone = src.clone(name, null, true);
    if (!(clone instanceof Mesh)) return null;
    clone.parent = parent;
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scaling.set(1, 1, 1);
    clone.setEnabled(true);
    clone.isVisible = true;
    clone.isPickable = false;
    clone.checkCollisions = false;
    clone.hasVertexAlpha = false;
    clone.receiveShadows = true;
    if (matOverride) clone.material = matOverride;
    clone.thinInstanceSetBuffer("matrix", placementMatrices, 16, true);
    clone.thinInstanceRefreshBoundingInfo(false);
    return clone;
  }

  private makeThinMeshFromTemplate(name: string, tpl: ThinTemplateMesh, placementMatrices: Float32Array, count: number, matOverride?: Material): Mesh {
    const mesh = new Mesh(name, this.scene);
    mesh.setVerticesData(VertexBuffer.PositionKind, tpl.geometry.positions, false);
    if (tpl.geometry.normals) mesh.setVerticesData(VertexBuffer.NormalKind, tpl.geometry.normals, false);
    if (tpl.geometry.uvs) mesh.setVerticesData(VertexBuffer.UVKind, tpl.geometry.uvs, false);
    mesh.setIndices(tpl.geometry.indices, 3);
    if (matOverride) mesh.material = matOverride;
    else {
      const existing = this.scene.getMaterialByName(tpl.materialName);
      if (existing) mesh.material = existing;
    }
    mesh.thinInstanceSetBuffer("matrix", placementMatrices, 16, true);
    mesh.thinInstanceRefreshBoundingInfo(false);
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    return mesh;
  }

  private ensureRockfallKitLoaded(): Promise<void> {
    if (this.rockfallKit) return Promise.resolve();
    if (this.rockfallLoadPromise) return this.rockfallLoadPromise;
    this.rockfallLoadPromise = (async () => {
      await this.ensurePbrMaterials();
      const stageRoot = new TransformNode("m16_rockfallKitRoot", this.scene);

      // Tripod warning board sign material (`前方落石 · 單線雙向管制`, zero tofu glyphs)
      const tripodTex = makeCanvasTexture(this.scene, "m16_tripodWarningTex", 512, 256, (ctx, w, h) => {
        // glTF make_quad UVs flip V; mirror canvas Y so the sign reads upright on the board face
        ctx.save();
        ctx.translate(0, h);
        ctx.scale(1, -1);
        ctx.fillStyle = "#FACC15";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#111827";
        for (let i = -2; i < 16; i += 1) {
          ctx.beginPath();
          ctx.moveTo(i * 42, 0);
          ctx.lineTo(i * 42 + 22, 0);
          ctx.lineTo(i * 42 - 18, 34);
          ctx.lineTo(i * 42 - 40, 34);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(i * 42 + w, h);
          ctx.lineTo(i * 42 + 22 + w, h);
          ctx.lineTo(i * 42 - 18 + w, h - 34);
          ctx.lineTo(i * 42 - 40 + w, h - 34);
          ctx.closePath();
          ctx.fill();
        }
        ctx.strokeStyle = "#111827";
        ctx.lineWidth = 10;
        ctx.strokeRect(14, 44, w - 28, h - 88);
        ctx.fillStyle = "#111827";
        ctx.textAlign = "center";
        ctx.font = "bold 74px sans-serif";
        ctx.fillText("前方落石", w / 2, 124);
        ctx.font = "bold 52px sans-serif";
        ctx.fillText("單線雙向管制", w / 2, 194);
        ctx.restore();
      });
      this.m16OwnedTextures.push(tripodTex);
      const tripodMat = makeUnlitPbr(this.scene, "m16_tripodWarningMat", tripodTex, 1.06);
      this.m16OwnedMaterials.push(tripodMat);
      this.m16TripodSignMat = tripodMat;

      const makeTrailer = async (idx: number) => {
        const handle = await this.glb.instantiate("models/m16/m16_rockfall_control_kit.glb", {
          namePrefix: `m16rkTr${idx}`,
          parent: stageRoot,
          castShadows: true,
          receiveShadows: true,
        });
        // Disable non-trailer kit props cloned inside the trailer instantiation
        for (const suffix of ["jersey_barrier_01", "tw_cone_01", "tripod_warning_board"]) {
          const node = findNodeBySuffix(handle.root, suffix);
          node?.setEnabled(false);
        }
        for (const m of handle.meshes) {
          if (m instanceof Mesh) {
            m.isPickable = false;
            m.hasVertexAlpha = false;
          }
        }
        const redMat = this.getOrCreateSharedPbr(`m16_ledRedMat_${idx}`, "#FF2A1A", 0.3, 0.0, "#FF2A1A", 2.4);
        const greenMat = this.getOrCreateSharedPbr(`m16_ledGreenMat_${idx}`, "#12FF5A", 0.3, 0.0, "#12FF5A", 2.4);
        const countdownTex = makeCanvasTexture(this.scene, `m16_countdownTex_${idx}`, 160, 160, (ctx, w, h) => {
          ctx.save();
          ctx.translate(0, h);
          ctx.scale(1, -1);
          ctx.fillStyle = "#07090C";
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = "#FF3B30";
          ctx.font = "bold 118px monospace";
          ctx.textAlign = "center";
          ctx.fillText("18", w / 2, 120);
          ctx.restore();
        });
        this.m16OwnedTextures.push(countdownTex);
        const countdownMat = makeUnlitPbr(this.scene, `m16_countdownMat_${idx}`, countdownTex, 1.35);
        this.m16OwnedMaterials.push(countdownMat);

        const chrome = this.pbr.get("pbrV2_weatheredSteel");
        const blackHousing = this.getOrCreateSharedPbr("m16_signalBlackHousingMat", "#171C22", 0.62, 0.28);
        const solar = this.pbr.get("pbrV2_glassRefl");
        const yellow = this.getOrCreateSharedPbr("m16_signalSafetyYellowMat", "#F2C314", 0.48, 0.18);
        const rubber = this.getOrCreateSharedPbr("m16_signalRubberMat", "#14171B", 0.92, 0.02);
        const oldMats = new Set<Material>();
        for (const m of handle.meshes) {
          if (!(m instanceof Mesh)) continue;
          const nm = (m.material?.name ?? "").toLowerCase();
          if (m.material) oldMats.add(m.material);
          if (nm.includes("mat_signal_led_red")) m.material = redMat;
          else if (nm.includes("mat_signal_led_green")) m.material = greenMat;
          else if (nm.includes("countdown_matrix") || m.name.toLowerCase().includes("countdown_digit")) m.material = countdownMat;
          else if (nm.includes("tripod_warning_board_face")) m.material = tripodMat;
          else if (nm.includes("galvanized_steel") || nm.includes("chrome")) m.material = chrome;
          else if (nm.includes("safety_yellow")) m.material = yellow;
          else if (nm.includes("signal_black_housing")) m.material = blackHousing;
          else if (nm.includes("solar")) m.material = solar;
          else if (nm.includes("rubber")) m.material = rubber;
        }
        for (const mat of oldMats) {
          if (this.scene.meshes.some((m) => m.material === mat)) continue;
          if (this.m16OwnedMaterials.includes(mat)) continue;
          try {
            mat.dispose(false, true);
          } catch {
            /* ignore */
          }
        }
        return { handle, redMat, greenMat, countdownMat, countdownTex };
      };

      const tr0 = await makeTrailer(0);
      const tr1 = await makeTrailer(1);
      // Collect thin-instance source meshes directly from the fully materialised glTF trailer clone
      // (clone() preserves the full vertex stream; thin matrices place every prop independently).
      const collectSources = (key: string): Mesh[] => {
        const out: Mesh[] = [];
        for (const cm of tr0.handle.root.getChildMeshes(false)) {
          if (!(cm instanceof Mesh)) continue;
          if (cm.name.includes(key)) out.push(cm);
        }
        return out;
      };
      const barrierSources = collectSources("jersey_barrier_01");
      const coneSources = collectSources("tw_cone_01");
      const tripodSources = collectSources("tripod_warning_board");
      // Hide/disable the original kit props that came baked inside each trailer clone
      for (const h of [tr0.handle, tr1.handle]) {
        for (const m of h.meshes) {
          if (m instanceof Mesh && /jersey_barrier_01|tw_cone_01|tripod_warning_board/i.test(m.name)) {
            m.setEnabled(false);
            m.isVisible = false;
          }
        }
      }
      const barrierTpls = barrierSources;
      const coneTpls = coneSources;
      const tripodTpls = tripodSources;
      const barrierThinMeshes: Mesh[] = [];
      const coneThinMeshes: Mesh[] = [];
      const tripodThinMeshes: Mesh[] = [];

      // Pre-bake thin-instance buffers for the 26 barriers, 16 taper cones & 2 tripod boards
      const layout = buildRockfallZoneGeometryLayout("TAI9_392K5_TAIMALI");
      const byType = (t: RockfallPropPlacement["archetype"]) => layout.filter((p) => p.archetype === t);
      const buildMatrices = (list: readonly RockfallPropPlacement[]) => {
        const buf = new Float32Array(list.length * 16);
        list.forEach((p, i) => {
          const mat = Matrix.Compose(
            Vector3.One(),
            Quaternion.RotationYawPitchRoll(p.yawRad, 0, 0),
            new Vector3(p.lateralOffsetM, 0.02, p.localSAlongChokeM),
          );
          mat.copyToArray(buf, i * 16);
        });
        return buf;
      };
      const barrierPlacements = [...byType("JERSEY_BARRIER")];
      const conePlacements = [...byType("TRAFFIC_CONE")];
      const tripodPlacements = [...byType("TRIPOD_WARNING_BOARD")];
      // M16.3 P0-3: bring a 6-cone taper + lead Jersey-barrier wedge clearly into the S4 1P foreground
      // (x ~56%..76%, y ~42%..56%) ahead of the stop bar instead of only far down the choke.
      const fgConeSpecs: Array<[number, number]> = [
        [8.4, 3.18],
        [9.8, 3.02],
        [12.8, 2.82],
        [14.6, 2.64],
        [16.4, 2.46],
        [18.2, 2.28],
      ];
      for (const [cs, cl] of fgConeSpecs) {
        conePlacements.push({
          archetype: "TRAFFIC_CONE",
          meshKey: "tw_cone_01",
          localSAlongChokeM: cs,
          lateralOffsetM: cl,
          yawRad: 0,
        } as RockfallPropPlacement);
      }
      for (const [bs, bl, by] of [[4.2, 1.72, 0.1], [6.4, 1.7, 0.06], [8.6, 1.68, 0.04]] as const) {
        barrierPlacements.push({
          archetype: "JERSEY_BARRIER",
          meshKey: "jersey_barrier_01",
          localSAlongChokeM: bs,
          lateralOffsetM: bl,
          yawRad: by,
        } as RockfallPropPlacement);
      }
      const barrierMats = buildMatrices(barrierPlacements);
      const coneMats = buildMatrices(conePlacements);
      const tripodMats = buildMatrices(tripodPlacements);
      let bidx = 0;
      for (const src of barrierTpls) {
        const mesh = this.makeThinFromSourceMesh(`m16RockfallBarrier_${bidx}`, src, barrierMats, stageRoot);
        if (mesh) barrierThinMeshes.push(mesh);
        bidx += 1;
      }
      let cidx = 0;
      for (const src of coneTpls) {
        const mesh = this.makeThinFromSourceMesh(`m16RockfallCone_${cidx}`, src, coneMats, stageRoot);
        if (mesh) coneThinMeshes.push(mesh);
        cidx += 1;
      }
      let tidx = 0;
      for (const src of tripodTpls) {
        const isFace = /face|tripodwarning/i.test(src.material?.name ?? "");
        const mesh = this.makeThinFromSourceMesh(
          `m16RockfallTripod_${tidx}`,
          src,
          tripodMats,
          stageRoot,
          isFace ? tripodMat : undefined,
        );
        if (mesh) tripodThinMeshes.push(mesh);
        tidx += 1;
      }

      // Extra approach tripod board near south stop bar so 1P cab captures read `前方落石 · 單線雙向管制`
      // right beside the portable countdown LED trailer (still uses the same GLB template).
      const extraTripodMats = new Float32Array(16);
      Matrix.Compose(
        Vector3.One(),
        Quaternion.RotationYawPitchRoll(Math.PI, 0, 0),
        new Vector3(1.28, 0.02, 3.3),
      ).copyToArray(extraTripodMats, 0);
      for (const src of tripodTpls) {
        const isFace = /face|tripodwarning/i.test(src.material?.name ?? "");
        const mesh = this.makeThinFromSourceMesh(
          `m16RockfallTripodApproach_${tripodThinMeshes.length}`,
          src,
          extraTripodMats,
          stageRoot,
          isFace ? tripodMat : undefined,
        );
        if (mesh) tripodThinMeshes.push(mesh);
      }

      this.rockfallKit = {
        stageRoot,
        trailer0: {
          root: tr0.handle.root,
          redMat: tr0.redMat,
          greenMat: tr0.greenMat,
          countdownMat: tr0.countdownMat,
          countdownTex: tr0.countdownTex,
        },
        trailer1: {
          root: tr1.handle.root,
          redMat: tr1.redMat,
          greenMat: tr1.greenMat,
          countdownMat: tr1.countdownMat,
          countdownTex: tr1.countdownTex,
        },
        traileredMeshes: tr0.handle.meshes.filter((m): m is Mesh => m instanceof Mesh),
        barrierThinMeshes,
        coneThinMeshes,
        tripodThinMeshes,
        signMat: tripodMat,
      };
      stageRoot.setEnabled(false);
    })();
    return this.rockfallLoadPromise;
  }

  private setLedAspect(mat: PBRMaterial, active: boolean, colorHex: string): void {
    const c = Color3.FromHexString(colorHex).toLinearSpace();
    mat.albedoColor = active ? c.scale(0.62) : new Color3(0.045, 0.045, 0.045);
    mat.emissiveColor = active ? c : Color3.Black();
    mat.emissiveIntensity = active ? 0.72 : 0;
  }

  private drawCountdownTex(tex: DynamicTexture, count: number, aspect: "RED" | "GREEN"): void {
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const w = 160;
    const h = 160;
    ctx.save();
    ctx.translate(0, h);
    ctx.scale(1, -1);
    ctx.fillStyle = "#07090C";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = aspect === "RED" ? "#7F1D1D" : "#14532D";
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    const txt = String(Math.max(0, Math.min(99, Math.round(count)))).padStart(2, "0");
    ctx.fillStyle = aspect === "RED" ? "#FF3B30" : "#22FF66";
    ctx.font = "bold 112px monospace";
    ctx.textAlign = "center";
    ctx.fillText(txt, w / 2, 118);
    ctx.fillStyle = aspect === "RED" ? "#FCA5A5" : "#86EFAC";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText(aspect === "RED" ? "紅燈禁行" : "綠燈通行", w / 2, 146);
    ctx.restore();
    tex.update(true);
  }

  private configureRockfallTrailersForPhase(phase: "NORTH_GREEN" | "SOUTH_GREEN" | "ALL_RED_CLEARANCE", northCount: number, southCount: number): void {
    if (!this.rockfallKit) return;
    const nbAspect = phase === "NORTH_GREEN" ? "GREEN" : "RED";
    const sbAspect = phase === "SOUTH_GREEN" ? "GREEN" : "RED";
    const tr0 = this.rockfallKit.trailer0;
    const tr1 = this.rockfallKit.trailer1;
    this.setLedAspect(tr0.redMat, nbAspect === "RED", "#FF2A1A");
    this.setLedAspect(tr0.greenMat, nbAspect === "GREEN", "#12FF5A");
    this.setLedAspect(tr1.redMat, sbAspect === "RED", "#FF2A1A");
    this.setLedAspect(tr1.greenMat, sbAspect === "GREEN", "#12FF5A");
    this.drawCountdownTex(tr0.countdownTex, northCount, nbAspect);
    this.drawCountdownTex(tr1.countdownTex, southCount, sbAspect);
  }

  private stageRockfallKitAt(anchor: { x: number; y: number; z: number; yaw: number }): void {
    if (!this.rockfallKit) return;
    const root = this.rockfallKit.stageRoot;
    root.setEnabled(true);
    root.position.set(anchor.x, anchor.y, anchor.z);
    root.rotation.set(0, anchor.yaw, 0);
    // Trailer 0 = South stop bar (s = -3.5, lateral +3.1, yaw PI); Trailer 1 = North stop bar (s = 263.5, lateral -3.1, yaw 0)
    const layout = buildRockfallZoneGeometryLayout("TAI9_392K5_TAIMALI");
    const trailers = layout.filter((p) => p.archetype === "SIGNAL_TRAILER");
    const t0 = trailers[0]!;
    const t1 = trailers[1]!;
    const toLocal = (p: { localSAlongChokeM: number; lateralOffsetM: number }) =>
      new Vector3(p.lateralOffsetM, 0.01, p.localSAlongChokeM);
    // M16.3 P0-3: in the S4 1P hold, advance the portable LED countdown trailer ~5 m further downrange
    // and ~0.6 m inward on the taper shoulder so the full red/green aspect + countdown digits sit
    // unobstructed inside the right windshield pane instead of behind the convex curb mirror.
    const southOverride =
      this.stageStillId === 4 || this.stageStillId === 5
        ? { localSAlongChokeM: 0.2, lateralOffsetM: 2.88 }
        : t0;
    this.rockfallKit.trailer0.root.position.copyFrom(toLocal(southOverride));
    this.rockfallKit.trailer0.root.rotation.set(0, t0.yawRad, 0);
    this.rockfallKit.trailer1.root.position.copyFrom(toLocal(t1));
    this.rockfallKit.trailer1.root.rotation.set(0, t1.yawRad, 0);
  }

  // -------------------------------------------------------------------------
  // Rockfall Highway Stage (dedicated coastal corridor pad for stills 4 & 5)
  // -------------------------------------------------------------------------
  private async buildRockfallHighwayStage(anchor: { x: number; y: number; z: number; yaw: number }): Promise<void> {
    await this.ensurePbrMaterials();
    await this.ensureRockfallKitLoaded();
    const stageRoot = this.ensureM16LazyStageRoot();
    const root = new TransformNode("m16_rockfallHighwayRoot", this.scene);
    root.parent = stageRoot;
    root.position.set(anchor.x, anchor.y, anchor.z);
    root.rotation.set(0, anchor.yaw, 0);
    this.rockfallStageAnchor = anchor;
    this.rockfallStageRoot = root;

    const asphaltMat = this.getPbrMaterial("pbr_tw_tai9_weathered_asphalt_2k");
    const concreteMat = this.pbr.get("pbrV2_concretePier");
    const steelMat = this.pbr.get("pbrV2_weatheredSteel");
    const rockMat = this.pbr.get("pbrV2_gravelShoulder");
    const paintMat = this.pbr.get("pbrV2_vertexPaint");

    // Road deck with weathered 台9線 basalt asphalt PBR (world-tiled UVs, wet puddles attached)
    const deck = MeshBuilder.CreateBox("m16RockfallRoadDeck", { width: 12.6, height: 0.55, depth: 405 }, this.scene);
    deck.position.set(0, -0.275, 127.5);
    applyWorldBoxUv(deck, 3.5);
    deck.material = asphaltMat ?? concreteMat;
    deck.receiveShadows = true;
    deck.parent = root;

    // Deep concrete skirt & abutments so deck reads as a real coastal highway bench above Pacific
    const skirt = MeshBuilder.CreateBox("m16RockfallRoadSkirt", { width: 13.4, height: 12.0, depth: 405 }, this.scene);
    skirt.position.set(0, -6.3, 127.5);
    applyWorldBoxUv(skirt, 4.5);
    skirt.material = concreteMat;
    skirt.receiveShadows = true;
    skirt.parent = root;

    // Road markings: double yellow center, white edge lines, stop bars & red/white rockfall lane closure chevrons
    const lineParts: Mesh[] = [];
    const addPaint = (nm: string, w: number, h: number, d: number, x: number, y: number, z: number, hex: string) => {
      const b = MeshBuilder.CreateBox(nm, { width: w, height: h, depth: d }, this.scene);
      b.position.set(x, y, z);
      const c = Color3.FromHexString(hex).toLinearSpace();
      const pos = b.getVerticesData(VertexBuffer.PositionKind);
      if (pos) {
        const cols = new Float32Array((pos.length / 3) * 4);
        for (let k = 0; k < cols.length; k += 4) {
          cols[k] = c.r;
          cols[k + 1] = c.g;
          cols[k + 2] = c.b;
          cols[k + 3] = 1;
        }
        b.setVerticesData(VertexBuffer.ColorKind, cols);
      }
      lineParts.push(b);
    };
    addPaint("m16RfEdgeL", 0.16, 0.02, 380, -5.55, 0.014, 127.5, "#E2E8F0");
    addPaint("m16RfEdgeR", 0.16, 0.02, 380, 5.55, 0.014, 127.5, "#E2E8F0");
    for (let z = -55; z <= 310; z += 8) addPaint(`m16RfCl_${z}`, 0.14, 0.02, 3.8, 0.0, 0.015, z, "#EAB308");
    // Stop bars at south & north stop lines
    addPaint("m16RfStopSouth", 4.2, 0.02, 0.4, -2.1, 0.016, 0.2, "#F8FAFC");
    addPaint("m16RfStopNorth", 4.2, 0.02, 0.4, -2.1, 0.016, 259.8, "#F8FAFC");
    // Yellow/black rockfall hazard hatch along closed right lane
    for (let z = 4; z <= 256; z += 6) {
      addPaint(`m16RfHatch_${z}`, 0.8, 0.016, 0.16, 3.55, 0.015, z, "#F59E0B");
      addPaint(`m16RfHatchB_${z}`, 0.8, 0.016, 0.16, 3.55, 0.015, z + 0.5, "#111827");
    }
    const mergedPaint = Mesh.MergeMeshes(lineParts, true, true, undefined, false, false);
    if (mergedPaint) {
      mergedPaint.name = "m16RockfallRoadMarkings";
      mergedPaint.material = paintMat;
      mergedPaint.receiveShadows = true;
      mergedPaint.parent = root;
    }

    // Left ocean-side steel W-beam guardrail posts + rail
    const railParts: Mesh[] = [];
    for (let z = -58; z <= 312; z += 8) {
      const p = MeshBuilder.CreateBox(`m16RfRailPost_${z}`, { width: 0.12, height: 0.95, depth: 0.12 }, this.scene);
      p.position.set(-5.95, 0.48, z);
      railParts.push(p);
    }
    const railBeam = MeshBuilder.CreateBox("m16RfRailBeam", { width: 0.16, height: 0.28, depth: 378 }, this.scene);
    railBeam.position.set(-5.92, 0.72, 127.5);
    railParts.push(railBeam);
    const mergedRail = Mesh.MergeMeshes(railParts, true, true, undefined, false, false);
    if (mergedRail) {
      mergedRail.name = "m16RockfallGuardrail";
      applyWorldBoxUv(mergedRail, 1.8);
      mergedRail.material = steelMat;
      mergedRail.receiveShadows = true;
      mergedRail.parent = root;
    }

    // Right coastal rockfall cut-slope cliff + talus embankment with macro vertex-color breakup (S3/S4)
    const cliff = MeshBuilder.CreateGround("m16RockfallCliffSlope", { width: 26, height: 390, subdivisions: 24 }, this.scene);
    const cp = cliff.getVerticesData(VertexBuffer.PositionKind);
    if (cp) {
      const cols = new Float32Array((cp.length / 3) * 4);
      for (let i = 0; i < cp.length; i += 3) {
        const lx = cp[i]!;
        const lz = cp[i + 2]!;
        const t = Math.min(1, Math.max(0, (lx + 13) / 26));
        const h = Math.pow(t, 1.35) * 15.5 + Math.sin(lz * 0.13 + lx * 0.4) * 0.65 + Math.sin(lz * 0.37) * 0.35;
        cp[i + 1] = h + 0.08;
        const k = 0.72 + 0.2 * Math.sin(lz * 0.21 + lx * 0.8) + 0.1 * Math.sin(lz * 0.62);
        const green = Math.min(1, Math.max(0, (h - 2.5) / 9));
        cols[(i / 3) * 4] = (0.46 + 0.18 * green) * k;
        cols[(i / 3) * 4 + 1] = (0.42 + 0.26 * green) * k;
        cols[(i / 3) * 4 + 2] = (0.38 + 0.08 * green) * k;
        cols[(i / 3) * 4 + 3] = 1;
      }
      cliff.setVerticesData(VertexBuffer.PositionKind, cp);
      cliff.setVerticesData(VertexBuffer.ColorKind, cols);
      cliff.createNormals(false);
      cliff.refreshBoundingInfo();
    }
    cliff.position.set(19.0, 0.0, 127.5);
    applyWorldBoxUv(cliff, 5.0);
    cliff.material = rockMat;
    cliff.receiveShadows = true;
    cliff.parent = root;

    // Talus boulders & rockfall debris spilling into the closed right lane (thin instanced ico spheres)
    const boulders = MeshBuilder.CreateIcoSphere("m16RockfallBoulders", { radius: 0.48, subdivisions: 2 }, this.scene);
    const boulderCount = 46;
    const boulderMats = new Float32Array(boulderCount * 16);
    for (let i = 0; i < boulderCount; i += 1) {
      const r1 = Math.abs(Math.sin(i * 12.9898 + 4.1414));
      const r2 = Math.abs(Math.sin(i * 78.233 + 1.618));
      const r3 = Math.abs(Math.sin(i * 37.719 + 2.718));
      const s = 5.0 + i * 5.25 + r1 * 2.2;
      const lat = 2.2 + r2 * 4.3;
      const sc = 0.45 + r3 * 1.45;
      const m = Matrix.Compose(
        new Vector3(sc * (0.8 + r1 * 0.6), sc * (0.55 + r2 * 0.55), sc),
        Quaternion.RotationYawPitchRoll(r1 * 6.28, r2 * 3.1, r3 * 2.2),
        new Vector3(lat, 0.25 + sc * 0.16, s),
      );
      m.copyToArray(boulderMats, i * 16);
    }
    boulders.thinInstanceSetBuffer("matrix", boulderMats, 16, true);
    boulders.thinInstanceRefreshBoundingInfo(false);
    boulders.material = rockMat;
    boulders.receiveShadows = true;
    boulders.parent = root;

    // Wet-rock debris friction patches (μ = 0.85 -> 0.34) on the closed/edge lane
    const debrisMat = this.getOrCreateSharedPbr("m16_wetRockDebrisPatchMat", "#1B1D1E", 0.24, 0.02);
    for (const z of [24, 62, 108, 158]) {
      const patch = MeshBuilder.CreateDisc(`m16RfDebrisPatch_${z}`, { radius: 2.7, tessellation: 18 }, this.scene);
      patch.rotation.x = Math.PI * 0.5;
      patch.scaling.set(1.4, 1.0, 0.55);
      patch.position.set(2.35, 0.035, z);
      patch.material = debrisMat;
      patch.receiveShadows = true;
      patch.parent = root;
    }

    // Background terraced coastal mountain silhouette closing the horizon at north end (S2/S3).
    // Sky is fully transparent (only soft hazed ridge silhouettes are drawn), the plane spans the whole
    // horizon so no rectangular cut-out seam or hard island edge can ever appear over the real sky/sea.
    const bgTex = makeCanvasTexture(this.scene, "m16RockfallBackdropTex", 1024, 384, (ctx, w, h) => {
      const farGrad = ctx.createLinearGradient(0, 110, 0, h);
      farGrad.addColorStop(0, "#73927F");
      farGrad.addColorStop(0.55, "#638777");
      farGrad.addColorStop(1, "#8AA6AE");
      ctx.fillStyle = farGrad;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 16) {
        const y = 150 + Math.sin(x * 0.018 + 1.2) * 30 + Math.sin(x * 0.047) * 14 + Math.sin(x * 0.006 + 0.4) * 18;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
      const nearGrad = ctx.createLinearGradient(0, 190, 0, h);
      nearGrad.addColorStop(0, "#5A7F69");
      nearGrad.addColorStop(0.6, "#4F7665");
      nearGrad.addColorStop(1, "#6F909B");
      ctx.fillStyle = nearGrad;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 14) {
        const y = 225 + Math.sin(x * 0.024 + 0.4) * 20 + Math.sin(x * 0.061) * 10 + Math.sin(x * 0.009) * 12;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }, true);
    this.m16OwnedTextures.push(bgTex);
    const bgMat = new PBRMaterial("m16_rockfallBackdropMat", this.scene);
    bgMat.unlit = true;
    bgMat.albedoTexture = bgTex;
    bgMat.useAlphaFromAlbedoTexture = true;
    bgMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    bgMat.backFaceCulling = false;
    this.m16OwnedMaterials.push(bgMat);
    const bg = MeshBuilder.CreatePlane("m16RockfallBackdropNorth", { width: 1400, height: 44, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    bg.position.set(14, 11, 332);
    bg.material = bgMat;
    bg.parent = root;

    // Place the rockfall kit at this anchor
    this.stageRockfallKitAt({ x: anchor.x, y: anchor.y, z: anchor.z, yaw: anchor.yaw });
  }

  private applyNightTownBackdrop(): void {
    if (!this.m16BackdropMat) return;
    const nightTex = makeCanvasTexture(this.scene, "m16NightTownBackdropTex", 1024, 512, (ctx, w, h) => {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#050A14");
      sky.addColorStop(0.45, "#0A1220");
      sky.addColorStop(1, "#101A26");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      const ridge = (base: number, amp: number, phase: number, color: string) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 16) {
          const y = base + Math.sin(x * 0.006 + phase) * amp + Math.sin(x * 0.017 + phase * 1.7) * amp * 0.35;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      };
      ridge(178, 46, 0.8, "#111C2A");
      ridge(252, 32, 2.4, "#0C1620");
      // Dim night shophouse silhouettes with sparse warm windows (closes the left horizon strip)
      for (let row = 0; row < 4; row += 1) {
        const y0 = 300 + row * 44;
        for (let x = -20; x < w; x += 42) {
          const bh = 22 + ((x * 7 + row * 13) % 18);
          ctx.fillStyle = row % 2 === 0 ? "#1A2330" : "#141D28";
          ctx.fillRect(x + (row % 2) * 14, y0 - bh, 32, bh + 40);
          ctx.fillStyle = "#0B1119";
          ctx.fillRect(x + (row % 2) * 14 - 2, y0 - bh - 6, 36, 8);
          if ((x * 3 + row * 7) % 5 === 0) {
            ctx.fillStyle = "#E8B060";
            ctx.fillRect(x + (row % 2) * 14 + 7, y0 - bh + 10, 6, 7);
          } else {
            ctx.fillStyle = "#2B3A48";
            ctx.fillRect(x + (row % 2) * 14 + 7, y0 - bh + 10, 7, 9);
          }
        }
      }
      ctx.fillStyle = "#0A130F";
      ctx.fillRect(0, h - 42, w, 42);
    });
    this.m16OwnedTextures.push(nightTex);
    this.m16BackdropMat.albedoTexture = nightTex;
    this.m16BackdropMat.emissiveTexture = nightTex;
    this.m16BackdropMat.emissiveColor = new Color3(0.42, 0.46, 0.58);
    this.m16BackdropMat.albedoColor = new Color3(0.5, 0.52, 0.58);
  }

  // -------------------------------------------------------------------------
  // PBR Town Overlay (S2/S3/S4) — 洗石子 pillars, 二丁掛 mosaic walls, 鐵皮屋 siding, backdrops
  // -------------------------------------------------------------------------
  private buildPbrTownOverlay(anchor: { x: number; y: number; z: number; yaw: number }): void {
    const stageRoot = this.ensureM16LazyStageRoot();
    const root = new TransformNode("m16_pbrTownOverlay", this.scene);
    root.parent = stageRoot;
    root.position.set(anchor.x, anchor.y, anchor.z);
    root.rotation.set(0, anchor.yaw, 0);

    const xishizi = this.getPbrMaterial("pbr_tw_xishizi_qilou_2k");
    const mosaic = this.getPbrMaterial("pbr_tw_toutian_mosaic_tile_2k");
    const tiepiwu = this.getPbrMaterial("pbr_tw_tiepiwu_corrugated_2k");
    const asphalt = this.getPbrMaterial("pbr_tw_tai9_weathered_asphalt_2k");
    const paint = this.pbr.get("pbrV2_vertexPaint");

    const addPbrBox = (
      name: string,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: PBRMaterial | null,
      tileM: number,
    ): Mesh | null => {
      if (!mat) return null;
      const b = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
      b.position.set(x, y, z);
      applyWorldBoxUv(b, tileM);
      b.material = mat;
      b.receiveShadows = true;
      b.parent = root;
      this.pbrOverlayCount += 1;
      return b;
    };

    // Arcade 洗石子 columns & 二丁掛 mosaic shophouse walls flanking the street (s = 2..46 m),
    // replacing repetitive procedural brick at the arcade bays visible in 1P/3P captures.
    for (let s = 4; s <= 44; s += 8) {
      for (const side of [-1, 1]) {
        addPbrBox(`m16PbrCol_${side}_${s}`, 0.56, 3.75, 0.56, side * 4.35, 1.875, s, xishizi, 0.85);
        addPbrBox(`m16PbrColBase_${side}_${s}`, 0.72, 0.42, 0.72, side * 4.35, 0.21, s, xishizi, 0.85);
        addPbrBox(`m16PbrBeam_${side}_${s}`, 0.5, 0.42, 8.0, side * 4.35, 3.9, s + 4, xishizi, 0.85);
      }
    }
    for (const side of [-1, 1]) {
      // Mosaic shophouse façade bays with intermittent openings (windows / shuttered storefronts)
      for (const sBay of [4, 20, 36]) {
        addPbrBox(`m16PbrWallLow_${side}_${sBay}`, 0.34, 3.5, 10.8, side * 6.15, 1.75, sBay, mosaic, 1.2);
        addPbrBox(`m16PbrWallUpper_${side}_${sBay}`, 0.38, 3.2, 10.8, side * 6.28, 5.35, sBay, mosaic, 1.2);
        // Recessed dark glazing windows & framed shop doors
        for (const dz of [-2.8, 2.8]) {
          const win = MeshBuilder.CreatePlane(`m16PbrWin_${side}_${sBay}_${dz}`, { width: 1.15, height: 1.35, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
          win.position.set(side * 5.95, 2.35, sBay + dz);
          win.rotation.y = side * -Math.PI * 0.5;
          win.material = this.pbr.get("pbrV2_glassRefl");
          win.parent = root;
        }
        const door = MeshBuilder.CreateBox(`m16PbrDoor_${side}_${sBay}`, { width: 0.12, height: 2.5, depth: 1.6 }, this.scene);
        door.position.set(side * 5.96, 1.25, sBay);
        door.material = this.pbr.get("pbrV2_weatheredSteel");
        door.parent = root;
      }
      // Corrugated 鐵皮屋 rooftop addition / garage upper siding
      addPbrBox(`m16PbrSiding_${side}`, 0.42, 2.1, 30, side * 6.45, 7.9, 17, tiepiwu, 1.8);
    }
    // Assign the M16 weathered 台9線 asphalt PBR (with live M14 Worley puddles) onto the existing
    // town road deck so lane markings remain crisp above it.
    if (asphalt) {
      const roadDeck = this.scene.getMeshByName("m13_career_qilou_roadDeck");
      if (roadDeck instanceof Mesh) {
        applyWorldBoxUv(roadDeck, 3.5);
        roadDeck.material = asphalt;
        this.pbrOverlayCount += 1;
      } else {
        const rd = MeshBuilder.CreateBox("m16PbrRoadDeck", { width: 9.2, height: 0.04, depth: 52 }, this.scene);
        rd.position.set(0, 0.035, 24);
        applyWorldBoxUv(rd, 3.5);
        rd.material = asphalt;
        rd.receiveShadows = true;
        rd.parent = root;
        this.pbrOverlayCount += 1;
      }
    }
    // Projecting shophouse fascia sign ribbon (`東台茶行 / 77-PLUS / 好鄰居智取店 / 東華郵務`)
    if (!this.scene.getMaterialByName("m16TownFasciaSignMat")) {
      const fTex = makeCanvasTexture(this.scene, "m16TownFasciaSignTex", 1024, 128, (ctx, w, h) => {
        ctx.fillStyle = "#0F2B25";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#F59E0B";
        ctx.fillRect(0, 0, w, 10);
        ctx.fillRect(0, h - 10, w, 10);
        ctx.textAlign = "center";
        ctx.fillStyle = "#F8FAFC";
        ctx.font = "bold 58px sans-serif";
        ctx.fillText("東台茶行    77-PLUS    好鄰居智取店    東華郵務", w / 2, 88);
      });
      this.m16OwnedTextures.push(fTex);
      const fMat = makeUnlitPbr(this.scene, "m16TownFasciaSignMat", fTex, 1.02);
      this.m16OwnedMaterials.push(fMat);
    }
    const fasciaMat = this.scene.getMaterialByName("m16TownFasciaSignMat") as PBRMaterial | null;
    if (fasciaMat) {
      for (const side of [-1, 1]) {
        const f1 = MeshBuilder.CreatePlane(`m16TownFascia_${side}`, { width: 26, height: 0.72, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
        f1.position.set(side * 5.86, 3.62, 24);
        f1.rotation.y = side * Math.PI * 0.5;
        f1.material = fasciaMat;
        f1.parent = root;
        f1.isPickable = false;
      }
    }
    // Small first-aid/water stopover for paint material reference (no extra material)
    const curb = addPbrBox("m16PbrCurbStrip", 8.8, 0.16, 50, 0, 0.05, 24, null, 2.0);
    void curb;
    void paint;

    // Embankment macro vertex-color breakup (S3/S4) on the outer verge strips
    const grassMat = this.pbr.get("pbrV2_grassSlope");
    for (const side of [-1, 1]) {
      const g = MeshBuilder.CreateGround(`m16PbrEmbankment_${side}`, { width: 11, height: 58, subdivisions: 12 }, this.scene);
      const pos = g.getVerticesData(VertexBuffer.PositionKind);
      if (pos) {
        const cols = new Float32Array((pos.length / 3) * 4);
        for (let i = 0; i < pos.length; i += 3) {
          const lx = pos[i]!;
          const lz = pos[i + 2]!;
          const k = 0.68 + 0.2 * Math.sin(lz * 0.31 + lx * 0.6) + 0.12 * Math.sin(lz * 0.77 + lx * 1.4);
          cols[(i / 3) * 4] = 0.56 * k;
          cols[(i / 3) * 4 + 1] = 0.74 * k;
          cols[(i / 3) * 4 + 2] = 0.44 * k;
          cols[(i / 3) * 4 + 3] = 1;
        }
        g.setVerticesData(VertexBuffer.ColorKind, cols);
      }
      g.position.set(side * 13.6, 0.04, 24);
      g.material = grassMat;
      g.receiveShadows = true;
      g.parent = root;
    }

    // S2: Layered 花東 terraced town-roof + coastal mountain backdrop planes closing far-left/right openings
    if (!this.m16BackdropMat) {
      const bgTex = makeCanvasTexture(this.scene, "m16HualienTaitungBackdropTex", 1024, 512, (ctx, w, h) => {
        const sky = ctx.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, "#C9D8E2");
        sky.addColorStop(0.45, "#DDE6EA");
        sky.addColorStop(1, "#C5D2CA");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h);
        // Coastal mountain ranges (two layered ridges)
        const ridge = (base: number, amp: number, phase: number, color: string) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(0, h);
          for (let x = 0; x <= w; x += 16) {
            const y = base + Math.sin(x * 0.006 + phase) * amp + Math.sin(x * 0.017 + phase * 1.7) * amp * 0.35;
            ctx.lineTo(x, y);
          }
          ctx.lineTo(w, h);
          ctx.closePath();
          ctx.fill();
        };
        ridge(170, 48, 0.8, "#7C9A93");
        ridge(250, 34, 2.4, "#5F8068");
        // Terraced town roofs & shophouse silhouettes
        ctx.fillStyle = "#6B665F";
        for (let row = 0; row < 4; row += 1) {
          const y0 = 300 + row * 44;
          for (let x = -20; x < w; x += 42) {
            const bh = 22 + ((x * 7 + row * 13) % 18);
            ctx.fillStyle = row % 2 === 0 ? "#8B7F74" : "#7A7068";
            ctx.fillRect(x + (row % 2) * 14, y0 - bh, 32, bh + 40);
            ctx.fillStyle = "#4E5A60";
            ctx.fillRect(x + (row % 2) * 14 - 2, y0 - bh - 6, 36, 8);
            ctx.fillStyle = "#C9D6D8";
            ctx.fillRect(x + (row % 2) * 14 + 7, y0 - bh + 10, 7, 9);
            ctx.fillRect(x + (row % 2) * 14 + 18, y0 - bh + 10, 7, 9);
          }
        }
        ctx.fillStyle = "#556B4F";
        ctx.fillRect(0, h - 42, w, 42);
      });
      this.m16OwnedTextures.push(bgTex);
      this.m16BackdropMat = new PBRMaterial("m16_hualienTaitungBackdropMat", this.scene);
      this.m16BackdropMat.albedoTexture = bgTex;
      this.m16BackdropMat.metallic = 0;
      this.m16BackdropMat.roughness = 0.95;
      this.m16BackdropMat.emissiveTexture = bgTex;
      this.m16BackdropMat.emissiveColor = new Color3(0.16, 0.16, 0.16);
      this.m16BackdropMat.backFaceCulling = false;
      this.m16OwnedMaterials.push(this.m16BackdropMat);
    }
    for (const side of [-1, 1]) {
      const p = MeshBuilder.CreatePlane(`m16PbrBackdrop_${side}`, { width: 78, height: 19, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      p.position.set(side * 15.5, 9.2, 26);
      p.rotation.y = side * -Math.PI * 0.5;
      p.material = this.m16BackdropMat;
      p.parent = root;
      p.isPickable = false;
      this.m16BackdropPlaneCount += 1;
    }
    // End-of-street backdrop closing the far vanishing point
    const end = MeshBuilder.CreatePlane("m16PbrBackdropEnd", { width: 60, height: 19, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    end.position.set(0, 9.0, 123.0);
    end.material = this.m16BackdropMat;
    end.parent = root;
    end.isPickable = false;
    this.m16BackdropPlaneCount += 1;
  }

  // -------------------------------------------------------------------------
  // Garage Siding Stage (still 1)
  // -------------------------------------------------------------------------
  private async buildGaragePbrSiding(anchor: { x: number; y: number; z: number; yaw: number }): Promise<void> {
    const stageRoot = this.ensureM16LazyStageRoot();
    const root = new TransformNode("m16_garagePbrSidingRoot", this.scene);
    root.parent = stageRoot;
    root.position.set(anchor.x, anchor.y, anchor.z);
    root.rotation.set(0, anchor.yaw, 0);
    const tiepiwu = this.getPbrMaterial("pbr_tw_tiepiwu_corrugated_2k");
    const xishizi = this.getPbrMaterial("pbr_tw_xishizi_qilou_2k");
    const mosaic = this.getPbrMaterial("pbr_tw_toutian_mosaic_tile_2k");
    const steel = this.pbr.get("pbrV2_weatheredSteel");

    // Large 鐵皮屋 corrugated PBR garage shed wall behind the fleet lineup
    const wall = MeshBuilder.CreateBox("m16GarageTiepiwuWall", { width: 26, height: 7.2, depth: 0.45 }, this.scene);
    wall.position.set(0, 3.6, -7.2);
    applyWorldBoxUv(wall, 1.8);
    wall.material = tiepiwu;
    wall.receiveShadows = true;
    wall.parent = root;
    this.pbrOverlayCount += 1;
    // Side return walls
    for (const side of [-1, 1]) {
      const sw = MeshBuilder.CreateBox(`m16GarageTiepiwuSide_${side}`, { width: 0.45, height: 7.2, depth: 13.2 }, this.scene);
      sw.position.set(side * 12.8, 3.6, -0.9);
      applyWorldBoxUv(sw, 1.8);
      sw.material = tiepiwu;
      sw.receiveShadows = true;
      sw.parent = root;
    }
    // 洗石子 plinth & 二丁掛 mosaic office strip
    const plinth = MeshBuilder.CreateBox("m16GarageXishiziPlinth", { width: 25.6, height: 1.15, depth: 0.62 }, this.scene);
    plinth.position.set(0, 0.575, -6.94);
    applyWorldBoxUv(plinth, 0.85);
    plinth.material = xishizi;
    plinth.receiveShadows = true;
    plinth.parent = root;
    const office = MeshBuilder.CreateBox("m16GarageMosaicOffice", { width: 5.4, height: 3.4, depth: 3.6 }, this.scene);
    office.position.set(-10.2, 1.7, -5.0);
    applyWorldBoxUv(office, 1.2);
    office.material = mosaic;
    office.receiveShadows = true;
    office.parent = root;
    // Roof truss fascia
    const fascia = MeshBuilder.CreateBox("m16GarageRoofFascia", { width: 26.4, height: 0.42, depth: 0.6 }, this.scene);
    fascia.position.set(0, 7.3, -6.95);
    fascia.material = steel;
    fascia.receiveShadows = true;
    fascia.parent = root;

    // Lightweight 鐵皮屋 steel overhang eave shading the refit fascia (no corrugated normal behind the sign)
    const eave = MeshBuilder.CreateBox("m16GarageOverhangEave", { width: 13.6, height: 0.14, depth: 1.5 }, this.scene);
    eave.position.set(0, 7.34, -6.38);
    eave.material = steel;
    eave.receiveShadows = true;
    eave.parent = root;
    for (const sx of [-6.2, 6.2]) {
      const bracket = MeshBuilder.CreateBox(`m16GarageEaveBracket_${sx}`, { width: 0.14, height: 0.52, depth: 1.1 }, this.scene);
      bracket.position.set(sx, 7.08, -6.82);
      bracket.material = steel;
      bracket.receiveShadows = true;
      bracket.parent = root;
    }

    // Signboard `東榮速配 · 生涯車庫` (zero tofu): warm-ivory emissive self-lit fascia + dark-green lettering.
    // Flat un-bumped backing eliminates the corrugated normal-map specular blotch across the tier text.
    const signTex = makeCanvasTexture(this.scene, "m16GarageSignTex", 1024, 192, (ctx, w, h) => {
      ctx.fillStyle = "#FFF6DF";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#0A3A2C";
      ctx.fillRect(0, 0, w, 16);
      ctx.fillRect(0, h - 16, w, 16);
      ctx.fillRect(16, 16, 12, h - 32);
      ctx.fillRect(w - 28, 16, 12, h - 32);
      ctx.fillStyle = "#082E24";
      ctx.font = "bold 78px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("東榮速配 · 生涯車庫", w / 2, 92);
      ctx.fillStyle = "#0D3B2C";
      ctx.font = "bold 40px sans-serif";
      ctx.fillText("125cc / T1 / T2A / T2B 車隊選用", w / 2, 154);
    });
    signTex.uScale = -1;
    signTex.uOffset = 1;
    this.m16OwnedTextures.push(signTex);
    const existingGarageSignMat = this.scene.getMaterialByName("m16GarageSignMat");
    let signMat: PBRMaterial;
    if (existingGarageSignMat instanceof PBRMaterial) {
      signMat = existingGarageSignMat;
    } else {
      signMat = new PBRMaterial("m16GarageSignMat", this.scene);
      this.m16OwnedMaterials.push(signMat);
    }
    signMat.albedoTexture = signTex;
    signMat.albedoColor = new Color3(1.0, 1.0, 1.0);
    signMat.emissiveTexture = signTex;
    signMat.emissiveColor = new Color3(0.95, 0.88, 0.74);
    signMat.metallic = 0;
    signMat.roughness = 0.86;
    signMat.bumpTexture = null;
    signMat.environmentIntensity = 0.35;
    signMat.directIntensity = 0.5;
    signMat.backFaceCulling = false;
    signMat.twoSidedLighting = true;
    const signBacking = MeshBuilder.CreateBox("m16GarageSignBacking", { width: 12.7, height: 2.5, depth: 0.12 }, this.scene);
    signBacking.position.set(0, 6.03, -6.82);
    signBacking.material = steel;
    signBacking.parent = root;
    const sign = MeshBuilder.CreatePlane("m16GarageSign", { width: 12.4, height: 2.3, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    sign.position.set(0, 6.03, -6.7);
    sign.rotation.y = 0; // front face (+Z) toward the garage apron / camera
    sign.material = signMat;
    sign.parent = root;

    // Painted bay stencils (`T2B / T2A / T1 / T0`) on the apron foreground (y ~ 66%..76% of the S1 frame)
    const stencilTex = makeCanvasTexture(this.scene, "m16GarageBayStencilTex", 2048, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      // Ground UV runs +X -> screen-left on the garage camera; pre-mirror the canvas so the painted
      // bay codes read upright in the S1 frame while keeping T2B..T0 aligned with their bays.
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      // Uniform 4.0 m bay spacing: centers local x = 5.4 / 1.4 / -2.6 / -6.6 (u = (11.6 - x) / 24).
      // Cell quad width = 252/2048*24 = 2.953 m, leaving a uniform 1.047 m clear gap between every bay.
      const cells: Array<[string, number]> = [
        ["T2B", 0.2583],
        ["T2A", 0.425],
        ["T1", 0.5917],
        ["T0", 0.7583],
      ];
      for (const [label, u] of cells) {
        const cx = u * w;
        ctx.strokeStyle = "#EFE8D2";
        ctx.lineWidth = 9;
        ctx.strokeRect(cx - 126, 26, 252, 204);
        ctx.fillStyle = "#FBF6E6";
        ctx.font = "bold 148px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, cx, h * 0.53);
      }
      ctx.restore();
    }, true);
    stencilTex.vScale = -1;
    stencilTex.vOffset = 1;
    this.m16OwnedTextures.push(stencilTex);
    const existingStencilMat = this.scene.getMaterialByName("m16GarageBayStencilMat");
    let stencilMat: PBRMaterial;
    if (existingStencilMat instanceof PBRMaterial) {
      stencilMat = existingStencilMat;
    } else {
      stencilMat = new PBRMaterial("m16GarageBayStencilMat", this.scene);
      this.m16OwnedMaterials.push(stencilMat);
    }
    stencilMat.albedoTexture = stencilTex;
    stencilMat.albedoColor = new Color3(1, 1, 1);
    stencilMat.emissiveTexture = stencilTex;
    stencilMat.emissiveColor = new Color3(0.5, 0.47, 0.39);
    stencilMat.metallic = 0;
    stencilMat.roughness = 0.9;
    stencilMat.bumpTexture = null;
    stencilMat.backFaceCulling = false;
    stencilMat.twoSidedLighting = true;
    stencilMat.useAlphaFromAlbedoTexture = true;
    stencilMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    stencilMat.environmentIntensity = 0.35;
    const stencils = MeshBuilder.CreateGround("m16GarageBayStencils", { width: 24, height: 2.35, subdivisions: 1 }, this.scene);
    stencils.position.set(-0.4, -0.315, 3.6);
    stencils.material = stencilMat;
    stencils.receiveShadows = false;
    stencils.parent = root;
    stencils.isPickable = false;

    // ---- M16.3 P0-2: cull ambient street/legacy low-poly scooters inside the garage bounding box ----
    // The mint-green/yellow legacy lineup T0 prop sat right behind the hero T0 125cc scooter.
    for (const m of this.scene.meshes) {
      if (/^wp3_lineup_t0|^contactShadow_lineupT0/i.test(m.name)) {
        m.setEnabled(false);
        m.isVisible = false;
      }
    }
    this.cullThinInstancesInBox(
      /^globalParkedScootersBranded$|^m3_parkedScooters|^m15ti_scooter_|^aiBody_scooter$|^aiTrim_scooter$|^aiScooterRiders$/,
      anchor.x,
      anchor.z - 2.0,
      19.0,
      13.0,
    );
    // Yaw the legacy T1 van ~28 deg + 180 deg so even the fallback shell faces outward forward-left 3/4.
    const t1Root =
      (this.scene.getTransformNodeByName("wp3_lineup_t1___root__") as TransformNode | null) ??
      (this.scene.getMeshByName("wp3_lineup_t1___root__") as TransformNode | null);
    if (t1Root) {
      t1Root.rotationQuaternion = null;
      t1Root.rotation.y = -28 * DEG_TO_RAD + Math.PI;
      t1Root.computeWorldMatrix(true);
      for (const cm of t1Root.getChildMeshes(false)) cm.computeWorldMatrix(true);
    }
    // Replace the enclosed 山貓宅急送 microvan with the real playable T1 blue 發財車 flatbed mesh
    // (already resident in the scene asset library -> zero new materials; shared singleton textures).
    {
      for (const m of this.scene.meshes) {
        if (/^wp3_lineup_t1/i.test(m.name) && m.isEnabled()) {
          m.setEnabled(false);
        }
      }
      const flatbedHolder = new TransformNode("m16GarageT1FlatbedRoot", this.scene);
      flatbedHolder.parent = root;
      flatbedHolder.position.set(-2.6, 0.0, 0.0);
      flatbedHolder.rotation.set(0, 0.61, 0);
      try {
        const h = await this.glb.instantiate("assets/m13/m13_fleet_t1_blue_pickup.glb", {
          namePrefix: "m16GarageT1Flatbed",
          parent: flatbedHolder,
          castShadows: true,
          receiveShadows: true,
          environmentIntensity: 1.15,
        });
        const lod0 = findNodeBySuffix(h.root, "LOD0");
        const lod1 = findNodeBySuffix(h.root, "LOD1");
        const lod2 = findNodeBySuffix(h.root, "LOD2");
        lod0?.setEnabled(true);
        lod1?.setEnabled(false);
        lod2?.setEnabled(false);
        for (const m of h.meshes) {
          if (/_LOD1_|_LOD2_/i.test(m.name)) m.setEnabled(false);
        }
        h.root.computeWorldMatrix(true);
        for (const m of h.meshes) m.computeWorldMatrix(true);
      } catch (err) {
        console.warn("[M16.4] Failed to mount T1 flatbed lineup mesh:", String(err));
      }
    }
    // M16.4 P0-A: strip ambient trees/palms intersecting the expanded garage lot AABB (+4.0 m
    // behind the rear wall and beyond the right/left 鐵皮屋 perimeter), including async-mounted m11 craft.
    this.cullAmbientFoliageInGarageBox(anchor);
    this.s1FoliageCullObserver?.remove();
    this.s1FoliageCullObserver = this.scene.onBeforeRenderObservable.add(() => {
      if (this.stageStillId !== 1) {
        this.s1FoliageCullObserver?.remove();
        this.s1FoliageCullObserver = null;
        return;
      }
      this.cullAmbientFoliageInGarageBox(anchor);
    });
  }

  // -------------------------------------------------------------------------
  // Handheld PDA + Smart Locker (still 3 & 9)
  // -------------------------------------------------------------------------
  private buildM16HandheldPda(titleZh: string, linesZh: readonly string[], accentHex: string): void {
    const stageRoot = this.ensureM16LazyStageRoot();
    const avatar = this.deps.onFoot?.avatarRoot ?? null;
    this.m16HandheldRoot?.dispose(false, false);
    const holder = new TransformNode("m16_handheldRoot", this.scene);
    this.m16HandheldRoot = holder;
    if (avatar) holder.parent = avatar;
    else holder.parent = stageRoot;
    const group = new TransformNode("m16_handheldScanner", this.scene);
    group.parent = holder;
    group.position.set(0.235, 1.475, 0.575); // M16.4 P2: +5% screen-right so the card clears the 92 deg foil lid
    group.rotation.set(0.22, 0.34, 0.02);

    const rubberMat = this.getOrCreateSharedPbr("m16_scooterDarkTrimMat", "#15181D", 0.86, 0.06);
    const body = MeshBuilder.CreateBox("m16_pdaBody", { width: 0.26, height: 0.215, depth: 0.02 }, this.scene);
    body.material = rubberMat;
    body.parent = group;
    body.isPickable = false;

    const tex = makeCanvasTexture(this.scene, "m16_manifestScanTex", 512, 420, (ctx, w, h) => {
      ctx.fillStyle = "#07141B";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#1E3A4C";
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.fillStyle = accentHex;
      ctx.fillRect(4, 4, w - 8, 52);
      ctx.fillStyle = "#06121A";
      ctx.font = "bold 28px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(titleZh, 18, 40);
      ctx.font = "bold 21px sans-serif";
      let y = 94;
      for (const ln of linesZh) {
        const isOk = ln.includes("掃描") || ln.startsWith("[OK]") || ln.startsWith("[B04]");
        ctx.fillStyle = isOk ? "#FDE047" : "#E2E8F0";
        ctx.fillText(ln.slice(0, 32), 18, y);
        y += 36;
      }
      ctx.fillStyle = "#67E8F9";
      ctx.font = "bold 18px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("[OK] 花東配送 PDA · 條碼掃描", w * 0.5, h - 84);
      ctx.fillStyle = "#F8FAFC";
      for (let i = 0; i < 46; i += 1) {
        const bw = i % 3 === 0 ? 6 : i % 2 === 0 ? 3 : 2;
        ctx.fillRect(28 + i * 9.8, h - 66, bw, 38);
      }
      ctx.fillStyle = "#94A3B8";
      ctx.font = "bold 13px monospace";
      ctx.fillText("TW-EAST-9-3996K-SCAN-READY", w * 0.5, h - 14);
    });
    this.m16OwnedTextures.push(tex);
    const screenMat = makeUnlitPbr(this.scene, "m16_manifestScanTexMat", tex, 1.32);
    this.m16OwnedMaterials.push(screenMat);
    const screen = MeshBuilder.CreatePlane("m16_pdaScreen", { width: 0.225, height: 0.185, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    screen.position.set(0, 0.004, -0.013);
    screen.material = screenMat;
    screen.parent = group;
    screen.isPickable = false;
  }

  private buildM16SmartLocker(anchor: { x: number; y: number; z: number; yaw: number }, faceYaw: number): void {
    const stageRoot = this.ensureM16LazyStageRoot();
    const root = new TransformNode("m16_smartLockerRoot", this.scene);
    root.parent = stageRoot;
    // Children below are authored in world-space coordinates (anchor included); keep the root at origin.
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    const tex = makeCanvasTexture(this.scene, "m16_smartLockerTex", 1024, 768, (ctx, w, h) => {
      ctx.fillStyle = "#1C2329";
      ctx.fillRect(0, 0, w, h);
      const grad = ctx.createLinearGradient(0, 0, 0, 96);
      grad.addColorStop(0, "#F97316");
      grad.addColorStop(1, "#C2410C");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, 96);
      ctx.fillStyle = "#FFF7ED";
      ctx.textAlign = "left";
      ctx.font = "bold 46px sans-serif";
      ctx.fillText("好鄰居智取店", 28, 64);
      ctx.fillStyle = "#FFEDD5";
      ctx.font = "bold 30px sans-serif";
      ctx.fillText("24H 自助包裹智取櫃", 352, 62);
      ctx.fillStyle = "#FDE68A";
      ctx.font = "bold 24px sans-serif";
      ctx.fillText("掃碼取件 >>", 790, 62);
      const bankLetters = ["A", "B", "C", "D"];
      const bankW = 246;
      const left0 = 10;
      const top0 = 116;
      const doorW = 104;
      const doorH = 92;
      const gap = 8;
      for (let b = 0; b < 4; b += 1) {
        const bx = left0 + b * (bankW + 8);
        ctx.fillStyle = "#11161B";
        ctx.fillRect(bx, top0 - 6, bankW, h - top0 + 4);
        ctx.strokeStyle = "#F97316";
        ctx.lineWidth = 4;
        ctx.strokeRect(bx, top0 - 6, bankW, h - top0 + 4);
        ctx.fillStyle = "#FDBA74";
        ctx.font = "bold 28px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(bankLetters[b], bx + bankW * 0.5, top0 + 26);
        let num = 1;
        for (let r = 0; r < 6; r += 1) {
          for (let c = 0; c < 2; c += 1) {
            const dx = bx + 12 + c * (doorW + gap);
            const dy = top0 + 44 + r * (doorH + gap);
            const id = `${bankLetters[b]}${num < 10 ? "0" : ""}${num}`;
            num += 1;
            if (id === "B04") {
              ctx.fillStyle = "#081219";
              ctx.fillRect(dx, dy, doorW, doorH);
              ctx.strokeStyle = "#38BDF8";
              ctx.lineWidth = 4;
              ctx.strokeRect(dx + 2, dy + 2, doorW - 4, doorH - 4);
            } else {
              ctx.fillStyle = "#2A343D";
              ctx.fillRect(dx, dy, doorW, doorH);
              ctx.strokeStyle = "#475569";
              ctx.lineWidth = 3;
              ctx.strokeRect(dx + 2, dy + 2, doorW - 4, doorH - 4);
              ctx.fillStyle = "#CBD5E1";
              ctx.font = "bold 22px sans-serif";
              ctx.fillText(id, dx + doorW * 0.5, dy + 28);
              ctx.fillStyle = "#64748B";
              ctx.fillRect(dx + 30, dy + 40, doorW - 60, 14);
              ctx.fillStyle = "#F97316";
              ctx.beginPath();
              ctx.arc(dx + doorW - 20, dy + doorH - 16, 4.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    });
    this.m16OwnedTextures.push(tex);
    const faceMat = makeUnlitPbr(this.scene, "m16_smartLockerFaceMat", tex, 1.22);
    this.m16OwnedMaterials.push(faceMat);
    const cabinet = MeshBuilder.CreateBox("m16_smartLockerCabinet", { width: 3.02, height: 2.40, depth: 0.52 }, this.scene);
    cabinet.position.set(anchor.x, anchor.y + 1.21, anchor.z);
    cabinet.rotation.y = faceYaw;
    cabinet.material = this.pbr.get("pbrV2_weatheredSteel");
    cabinet.receiveShadows = true;
    cabinet.parent = root;
    const front = MeshBuilder.CreatePlane("m16_smartLockerFace", { width: 2.86, height: 2.24, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    const fx = Math.sin(faceYaw);
    const fz = Math.cos(faceYaw);
    front.position.set(anchor.x - fx * 0.285, anchor.y + 1.22, anchor.z - fz * 0.285);
    front.rotation.y = faceYaw;
    front.material = faceMat;
    front.parent = root;
    front.isPickable = false;
    // Orange canopy strip
    const canopy = MeshBuilder.CreateBox("m16_smartLockerCanopy", { width: 3.15, height: 0.2, depth: 0.68 }, this.scene);
    canopy.position.set(anchor.x - fx * 0.12, anchor.y + 2.48, anchor.z - fz * 0.12);
    canopy.rotation.y = faceYaw;
    canopy.material = this.getOrCreateSharedPbr("m14_goodNeighborOrangeCanopyMat", "#F97316", 0.5, 0.1, "#F97316", 1.1);
    canopy.parent = root;
  }

  // -------------------------------------------------------------------------
  // Still 10 Night Depot PBR Upgrade (S10)
  // -------------------------------------------------------------------------
  private applyDepotNightPbrUpgrade(anchor: { x: number; y: number; z: number; yaw: number }): void {
    const stageRoot = this.ensureM16LazyStageRoot();
    const root = new TransformNode("m16_nightDepotPbrRoot", this.scene);
    root.parent = stageRoot;
    root.position.set(anchor.x, anchor.y, anchor.z);
    root.rotation.set(0, anchor.yaw, 0);
    const fx = Math.sin(anchor.yaw);
    const fz = Math.cos(anchor.yaw);
    const rx = Math.cos(anchor.yaw);
    const rz = -Math.sin(anchor.yaw);
    const concrete = this.getDepotConcreteMaterial();
    const asphalt = this.getPbrMaterial("pbr_tw_tai9_weathered_asphalt_2k");

    // Large wet concrete/asphalt PBR apron replacing flat lavender-grey depot fill
    const apron = MeshBuilder.CreateBox("m16NightDepotConcreteApron", { width: 34, height: 0.05, depth: 54 }, this.scene);
    apron.position.set(-rx * 1.5 + fx * 2.5, 0.005, -rz * 1.5 + fz * 2.5);
    applyWorldBoxUv(apron, 3.5);
    apron.material = concrete ?? asphalt;
    apron.receiveShadows = true;
    apron.parent = root;
    // Additional wet asphalt loading lane in front of dock
    const lane = MeshBuilder.CreateBox("m16NightDepotAsphaltLane", { width: 15, height: 0.05, depth: 15 }, this.scene);
    lane.position.set(-rx * 2.2 + fx * 10.5, 0.07, -rz * 2.2 + fz * 10.5);
    applyWorldBoxUv(lane, 3.5);
    lane.material = asphalt;
    lane.receiveShadows = true;
    lane.parent = root;

    // S10: High-contrast 好鄰居智取店 rooftop lettering overlay seated 4 cm in front of the existing fascia
    // signbox (ivory letters on dark amber backing; does not mutate shared M15 settlement atlas materials).
    const origSign = this.scene.getMeshByName("m14_beat5_signGoodNeighbor") as Mesh | null;
    if (origSign) {
      const gnTex = makeCanvasTexture(this.scene, "m16GoodNeighborRoofSignTex", 1024, 256, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, "#1A0E04");
        g.addColorStop(1, "#2B1606");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#F97316";
        ctx.fillRect(0, 0, w, 18);
        ctx.fillRect(0, h - 18, w, 18);
        ctx.fillStyle = "#FFF8EA";
        ctx.textAlign = "center";
        ctx.font = "bold 104px sans-serif";
        ctx.fillText("好鄰居智取店", w / 2, 124);
        ctx.fillStyle = "#FDE68A";
        ctx.font = "bold 46px sans-serif";
        ctx.fillText("24H 無人包裹智取櫃 · 花東宅配", w / 2, 202);
      });
      this.m16OwnedTextures.push(gnTex);
      const gnMat = makeUnlitPbr(this.scene, "m16GoodNeighborRoofSignMat", gnTex, 1.18);
      this.m16OwnedMaterials.push(gnMat);
      const wm = origSign.computeWorldMatrix(true).clone();
      const absPos = origSign.getAbsolutePosition().clone();
      const normal = Vector3.TransformNormal(new Vector3(0, 0, -1), wm);
      if (normal.lengthSquared() > 1e-6) normal.normalize();
      const plane = MeshBuilder.CreatePlane("m16BoostedGoodNeighborSign", { width: 4.35, height: 1.52, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      plane.position.copyFrom(absPos.add(normal.scale(0.045)));
      plane.rotation.copyFrom(origSign.rotation);
      plane.material = gnMat;
      plane.parent = stageRoot;
      plane.isPickable = false;
    }
    // Additional wet reflector puddles along the dock approach lane (M14WetPuddlePlugin on concrete material)
    const puddleMat = concrete ?? asphalt;
    if (puddleMat && !this.scene.getMeshByName("m16NightDepotWetApronStripe")) {
      const stripe = MeshBuilder.CreateBox("m16NightDepotWetApronStripe", { width: 18, height: 0.02, depth: 8 }, this.scene);
      stripe.position.set(-rx * 1.8 + fx * 8.0, 0.052, -rz * 1.8 + fz * 8.0);
      applyWorldBoxUv(stripe, 3.5);
      stripe.material = puddleMat;
      stripe.receiveShadows = true;
      stripe.parent = root;
    }
  }

  // -------------------------------------------------------------------------
  // Crosswind Roll & Scooter Counter-Steer
  // -------------------------------------------------------------------------
  applyCrosswindToTruck(vehicleClass: CrosswindVehicleClass, windMps: number): number {
    const load = computeInstantaneousWindLoad(vehicleClass, windMps, 0);
    // Visual chassis roll amplified ~1.75x for readable 3P crosswind lean while kept within ±6.5 deg.
    const rollDeg = Math.max(-6.5, Math.min(6.5, load.staticRollDeg * 1.75));
    this.crosswindTruck.vehicleClass;
    const truck = this.deps.truck;
    if (truck?.tractorRoot) {
      const baseYaw = truck.tractorRoot.rotation.y;
      const baseX = truck.tractorRoot.rotation.x;
      truck.tractorRoot.rotation.set(baseX, baseYaw, rollDeg * DEG_TO_RAD);
    }
    return rollDeg;
  }

  clearTruckRoll(): void {
    const truck = this.deps.truck;
    if (truck?.tractorRoot) {
      truck.tractorRoot.rotation.z = 0;
    }
  }

  // -------------------------------------------------------------------------
  // Still Staging
  // -------------------------------------------------------------------------
  async waitReady(timeoutMs = 30000): Promise<void> {
    const work = (async () => {
      await this.ensurePbrMaterials();
      await this.ensureScooterLoaded();
      await this.ensureRockfallKitLoaded();
    })();
    await Promise.race([
      work,
      new Promise<void>((resolve) => {
        if (typeof window !== "undefined") window.setTimeout(() => resolve(), timeoutMs);
      }),
    ]);
  }

  private hideLegacyScooter(showM16: boolean): void {
    for (const m of this.scene.meshes) {
      if (/wp3_hero_t0|fleet_t0_scooter|m13_fleet_t0|tier0ScooterRoot/i.test(m.name)) {
        m.setEnabled(!showM16);
        m.isVisible = !showM16;
      }
    }
  }

  private stageScooter(pose: M16ScooterPose): void {
    this.ensureScooterLoaded();
    const rig = this.scooterRig;
    if (!rig) return;
    if (pose.show !== false && rig.handle.root.parent !== this.scene.getTransformNodeByName("m16_aaStageRoot")) {
      // Keep scooter under scene root for stable world transforms
      rig.handle.root.parent = null;
    }
    this.hideLegacyScooter(true);
    // Sync pure-TS kinematics visual state for stills
    if (pose.leanDeg !== undefined) this.kinematics.leanRad = Math.max(-34, Math.min(34, pose.leanDeg)) * DEG_TO_RAD;
    if (pose.forkSteerDeg !== undefined) this.kinematics.forkSteerRad = pose.forkSteerDeg * DEG_TO_RAD;
    this.updateScooterRuntimeVisuals(pose);
    this.ensureMirrorRenderLists();
  }

  private stageSmartLockerAndPda(anchor: { x: number; y: number; z: number; yaw: number }, outfit: "doorstep" | "locker"): void {
    if (outfit === "doorstep") {
      this.buildM16HandheldPda("東榮速配 · 保溫後箱宅配掃描", [
        "宅配保溫後箱 · 開啟 92 度",
        "B04 包裹條碼掃描中",
        "溫度 4.2°C · 冷鏈正常",
        "貨物重量 12.4 kg <= 80 kg",
        "[OK] 條碼掃描 · 請交付收件人",
      ], "#F59E0B");
    } else {
      this.buildM16HandheldPda("好鄰居智取店 · 智取櫃掃描", [
        "21:12 夜雨 玉里騎樓 智取櫃",
        "B04 櫃門已開啟 POPPED_OPEN",
        "放入包裹 · 鹿野紅烏龍禮盒",
        "冷鏈 4.2°C · 重量 3.6 kg",
        "[OK] 條碼掃描 · 確認置入",
      ], "#F97316");
    }
    const faceYaw = anchor.yaw + Math.PI * 0.5;
    const fx = Math.sin(faceYaw);
    const fz = Math.cos(faceYaw);
    // Kiosk seated just behind the anchor (opposite its front face)
    this.buildM16SmartLocker({ x: anchor.x - fx * 0.35, y: anchor.y, z: anchor.z - fz * 0.35, yaw: anchor.yaw }, faceYaw);
  }

  async stageStill(stillId: number, opts: M16StageOptions = {}): Promise<Record<string, unknown>> {
    await this.waitReady(30000);
    this.restoreAmbientCulls();
    this.clearStageRoot();
    this.cleanupUnusedM16Materials();
    this.clearTruckRoll();
    this.applyCoastalEnhancements(false);
    this.stageStillId = stillId;
    this.ensureM16LazyStageRoot();
    if (stillId !== 4 && stillId !== 5) this.setAmbientScooterTrafficEnabled(true);

    if (stillId === 1) {
      // Dawn Career Garage against 鐵皮屋 PBR siding
      const anc = opts.anchor ?? { x: 0, y: 0, z: 0, yaw: 0 };
      await this.buildGaragePbrSiding(anc);
      // Show playable 125cc scooter parked at lineup front-left
      const fx = Math.sin(anc.yaw);
      const fz = Math.cos(anc.yaw);
      const rx = Math.cos(anc.yaw);
      const rz = -Math.sin(anc.yaw);
      this.stageScooter({
        // M16.4 P0-B: parked deep in the repainted T0 bay, behind the T0 label band so the
        // painted T0/T1 quads read 100% unobstructed.
        x: anc.x - rx * 6.6 + fx * 0.8,
        y: anc.y - 0.33,
        z: anc.z - rz * 6.6 + fz * 0.8,
        yawRad: anc.yaw + 0.62, // ~35 deg forward-3/4 matching the T1/T2A/T2B bay angles
        leanDeg: -6.5,
        forkSteerDeg: -8,
        speedKmh: 0,
        topBoxLidOpenDeg: 0,
        radioTickerZh: "生涯車庫 125cc 與車隊整備完成",
        coldTempC: 4.2,
        inBoxCount: 3,
        wetDroplet01: 0.12,
        fogging01: 0.05,
      });
    } else if (stillId === 2) {
      // 1P 125cc alley drop: PBR xishizi/mosaic/tiepiwu, backdrops, wetter road, backlit LCD & dual RTT mirrors
      const anc = opts.anchor ?? { x: 0, y: 0, z: 0, yaw: 0 };
      this.buildPbrTownOverlay(anc);
      const pose = opts.scooterPose ?? {
        x: anc.x + Math.sin(anc.yaw) * 18,
        y: anc.y + 0.02,
        z: anc.z + Math.cos(anc.yaw) * 18,
        yawRad: anc.yaw,
      };
      this.stageScooter({
        ...pose,
        leanDeg: pose.leanDeg ?? 7.5,
        forkSteerDeg: pose.forkSteerDeg ?? 4.5,
        speedKmh: pose.speedKmh ?? 28,
        braking01: 0.08,
        topBoxLidOpenDeg: 0,
        radioTickerZh: pose.radioTickerZh ?? "台9線 太麻里 騎樓窄巷 請減速慢行",
        coldTempC: 4.0,
        inBoxCount: 4,
        wetDroplet01: 0.22,
        fogging01: 0.08,
      });
    } else if (stillId === 3) {
      // On-foot 125cc 保溫後箱 lid open 92° + PDA scan & parcel handoff
      const anc = opts.anchor ?? { x: 0, y: 0, z: 0, yaw: 0 };
      this.buildPbrTownOverlay(anc);
      const pose = opts.scooterPose ?? {
        x: anc.x + Math.sin(anc.yaw) * 22,
        y: anc.y + 0.02,
        z: anc.z + Math.cos(anc.yaw) * 22,
        yawRad: anc.yaw,
      };
      this.stageScooter({
        ...pose,
        leanDeg: -2.5,
        forkSteerDeg: -10,
        speedKmh: 0,
        topBoxLidOpenDeg: 92,
        radioTickerZh: "宅配保溫後箱 開啟中 請注意冷鏈",
        coldTempC: 4.2,
        inBoxCount: 3,
        wetDroplet01: 0.18,
        fogging01: 0.06,
      });
      // Stash one kraft parcel inside the open top-box cavity
      if (this.topBox.inBoxCount < MAX_TOPBOX_PARCEL_SLOTS) {
        loadParcelIntoTopBox(this.topBox, {
          parcelId: "M16-TB-001",
          skuTitleZh: "鹿野紅烏龍禮盒",
          brand: "東榮速配",
          massKg: 3.6,
          volumeLiters: 8.0,
          requiresChilled: true,
          initialTempC: 4.2,
          targetMaxTempC: 8.0,
          codAmountNt: 680,
        });
        unlatchTopBox(this.topBox, { onFootDismounted: true, scooterSpeedKmh: 0, kickstandDown: true });
        openTopBoxLid(this.topBox, { onFootDismounted: true, scooterSpeedKmh: 0, kickstandDown: true });
        this.setTopBoxLidAngle(92);
        // Visual cold-chain parcels seated inside the opened foil-lined cavity (kraft + white insulated box + gel pack)
        const stageRoot = this.ensureM16LazyStageRoot();
        const fx = Math.sin(pose.yawRad);
        const fz = Math.cos(pose.yawRad);
        const rx = Math.cos(pose.yawRad);
        const rz = -Math.sin(pose.yawRad);
        const parcel = MeshBuilder.CreateBox("m16TopBoxParcel", { width: 0.27, height: 0.19, depth: 0.27 }, this.scene);
        parcel.position.set(pose.x - fx * 0.83 - rx * 0.085, pose.y + 0.965, pose.z - fz * 0.83 - rz * 0.085);
        parcel.rotation.y = pose.yawRad + 0.08;
        parcel.material = this.getOrCreateSharedPbr("m16_kraftParcelMat", "#B5804A", 0.86, 0.02);
        parcel.receiveShadows = true;
        parcel.parent = stageRoot;
        const label = MeshBuilder.CreateBox("m16TopBoxParcelLabel", { width: 0.15, height: 0.075, depth: 0.008 }, this.scene);
        label.position.set(pose.x - fx * 0.83 - rx * 0.085 + rx * 0.02, pose.y + 1.03, pose.z - fz * 0.83 - rz * 0.085 + rz * 0.02);
        label.rotation.y = pose.yawRad + 0.08;
        label.material = this.getOrCreateSharedPbr("m16_parcelLabelMat", "#F1F5F9", 0.85, 0.0);
        label.parent = stageRoot;
        // Chilled white insulated parcel box + cyan gel ice pack (cold-chain cargo visible in the foil cavity)
        const coldBox = MeshBuilder.CreateBox("m16TopBoxColdParcel", { width: 0.23, height: 0.165, depth: 0.23 }, this.scene);
        coldBox.position.set(pose.x - fx * 0.76 + rx * 0.095, pose.y + 0.955, pose.z - fz * 0.76 + rz * 0.095);
        coldBox.rotation.y = pose.yawRad - 0.12;
        coldBox.material = this.getOrCreateSharedPbr("m16_parcelLabelMat", "#F1F5F9", 0.85, 0.0);
        coldBox.receiveShadows = true;
        coldBox.parent = stageRoot;
        const gelPack = MeshBuilder.CreateBox("m16TopBoxGelPack", { width: 0.19, height: 0.035, depth: 0.135 }, this.scene);
        gelPack.position.set(pose.x - fx * 0.77 + rx * 0.095, pose.y + 1.052, pose.z - fz * 0.77 + rz * 0.095);
        gelPack.rotation.y = pose.yawRad - 0.12;
        const gelMat = this.getOrCreateSharedPbr("m16_coldPackMat", "#38BDF8", 0.34, 0.05, "#38BDF8", 0.45);
        gelPack.material = gelMat;
        gelPack.receiveShadows = true;
        gelPack.parent = stageRoot;
        // Slim blue cold-chain tape band across the white parcel lid
        const coldTape = MeshBuilder.CreateBox("m16TopBoxColdTape", { width: 0.055, height: 0.006, depth: 0.235 }, this.scene);
        coldTape.position.set(pose.x - fx * 0.76 + rx * 0.095, pose.y + 1.042, pose.z - fz * 0.76 + rz * 0.095);
        coldTape.rotation.y = pose.yawRad - 0.12;
        coldTape.material = gelMat;
        coldTape.parent = stageRoot;
      }
      this.stageSmartLockerAndPda(
        { x: pose.x - Math.sin(pose.yawRad) * 2.8 + Math.cos(pose.yawRad) * 4.4, y: pose.y, z: pose.z - Math.cos(pose.yawRad) * 2.8 - Math.sin(pose.yawRad) * 4.4, yaw: pose.yawRad },
        "doorstep",
      );
    } else if (stillId === 4 || stillId === 5) {
      const anc = opts.anchor ?? M16_ROCK_STAGE_ANCHOR;
      // Hide legacy scooter unless staged
      this.hideLegacyScooter(false);
      this.scooterRig?.handle.root.setEnabled(false);
      // Hide ambient scooter/rider traffic meshes during the 1P rockfall staging so the signal trailer,
      // yellow warning tripod, taper cones and lead Jersey barrier read cleanly from the cockpit.
      this.setAmbientScooterTrafficEnabled(false);
      this.applyCoastalEnhancements(true);
      await this.buildRockfallHighwayStage(anc);
      this.stageRockfallKitAt(anc);
      const phase = opts.rockfallPhase ?? (stillId === 4 ? "SOUTH_GREEN" : "NORTH_GREEN");
      const rem = opts.rockfallRemainingSec ?? (stillId === 4 ? 6 : 27);
      let northCount: number;
      let southCount: number;
      this.rockfall.stageIndex = phase === "NORTH_GREEN" ? 0 : phase === "SOUTH_GREEN" ? 2 : 1;
      this.rockfall.phase = phase;
      this.rockfall.stageDurationSec = 45;
      this.rockfall.stageElapsedSec = Math.max(0, 45 - rem);
      if (phase === "NORTH_GREEN") {
        northCount = rem;
        southCount = rem + 12;
      } else if (phase === "SOUTH_GREEN") {
        northCount = rem + 12;
        southCount = rem;
      } else {
        northCount = rem;
        southCount = rem;
      }
      // Populate director AI agents for queue-hold validation (0 head-on collisions invariant)
      this.rockfall.agentActive.fill(0);
      spawnRockfallAiVehicle(this.rockfall, { direction: "NORTHBOUND", localPosSM: -18, initialSpeedMps: 0, desiredSpeedMps: 13 });
      spawnRockfallAiVehicle(this.rockfall, { direction: "NORTHBOUND", localPosSM: -26, initialSpeedMps: 0, desiredSpeedMps: 13 });
      spawnRockfallAiVehicle(this.rockfall, { direction: "SOUTHBOUND", localPosSM: 272, initialSpeedMps: 0, desiredSpeedMps: 13 });
      this.configureRockfallTrailersForPhase(phase, northCount, southCount);
      // Extra wet cliff debris patch material roughness low; stage still 5 leaves lots of visible talus.
      if (stillId === 5) {
        // Place a few warning drums / extra debris on closed right lane; stays inside deck
        this.rockfall.agentPosSM[0] = -12;
      }
    } else if (stillId === 6) {
      this.hideLegacyScooter(false);
      this.scooterRig?.handle.root.setEnabled(false);
      const wind = opts.windMps ?? 24;
      const cls = opts.windVehicleClass ?? "TRUCK_T2B_REEFER";
      const rollDeg = opts.truckRollDeg ?? this.applyCrosswindToTruck(cls, wind);
      this.stageCrosswindRollRad = rollDeg * DEG_TO_RAD;
      // Update crosswind tracker for telemetry
      stepJinlunCrosswind(this.crosswindTruck, {
        dtSec: 1 / 60,
        routeMeterM: 397900,
        forwardSpeedMps: 14,
        typhoonIntensity01: 0.92,
        rainWetness01: 1.0,
        driverCounterSteer01: 0.55,
        overrideLateralWindMps: wind,
      });
      const mu = sampleCoastalDebrisFrictionMu(397295, 0.8, 1.0);
      return { stillId, crosswindRollDeg: Number(rollDeg.toFixed(2)), windMps: wind, debrisMu: mu, heavyCoeRigCount: HEAVY_COE_RIG_COUNT };
    } else if (stillId === 7) {
      // 125cc 1P typhoon counter-steer on Jinlun viaduct
      await this.ensureScooterLoaded();
      const anc = opts.anchor ?? { x: 0, y: 0, z: 0, yaw: 0 };
      const pose = opts.scooterPose ?? {
        x: anc.x,
        y: anc.y,
        z: anc.z,
        yawRad: anc.yaw,
      };
      stepJinlunCrosswind(this.crosswindScooter, {
        dtSec: 1 / 60,
        routeMeterM: 397900,
        forwardSpeedMps: 14.5,
        typhoonIntensity01: 1.0,
        rainWetness01: 1.0,
        driverCounterSteer01: 0.72,
        overrideLateralWindMps: opts.windMps ?? 24,
      });
      const counterLean = getRequiredScooterCounterLeanDeg(this.crosswindScooter);
      this.stageScooter({
        ...pose,
        leanDeg: pose.leanDeg ?? Math.max(-28, Math.min(28, counterLean * 1.05)),
        forkSteerDeg: pose.forkSteerDeg ?? -11,
        speedKmh: pose.speedKmh ?? 52,
        braking01: 0.1,
        topBoxLidOpenDeg: 0,
        radioTickerZh: pose.radioTickerZh ?? "金崙大橋 強陣風 24m/s 請注意側風",
        coldTempC: 4.1,
        inBoxCount: 4,
        wetDroplet01: 0.86,
        fogging01: 0.28,
      });
    } else if (stillId === 8) {
      // Caopu tunnel 125cc ban -> 台9戊 mountain detour switchback
      const anc = opts.anchor ?? { x: 0, y: 0, z: 0, yaw: 0 };
      this.buildCaopuDetourStage(anc);
      const pose = opts.scooterPose ?? {
        x: anc.x,
        y: anc.y + 0.02,
        z: anc.z,
        yawRad: anc.yaw,
      };
      this.stageScooter({
        ...pose,
        leanDeg: pose.leanDeg ?? 12,
        forkSteerDeg: pose.forkSteerDeg ?? 16,
        speedKmh: pose.speedKmh ?? 32,
        braking01: 0.18,
        topBoxLidOpenDeg: 0,
        radioTickerZh: "草埔森永隧道 125cc 禁止通行 請改道台9戊",
        coldTempC: 4.3,
        inBoxCount: 3,
        wetDroplet01: 0.32,
        fogging01: 0.1,
      });
    } else if (stillId === 9) {
      // Yuli night rain qilou PBR showcase + smart-locker drop (on-foot 1P)
      const anc = opts.anchor ?? { x: 0, y: 0, z: 0, yaw: 0 };
      this.buildPbrTownOverlay(anc);
      this.applyNightTownBackdrop();
      const fx = Math.sin(anc.yaw);
      const fz = Math.cos(anc.yaw);
      const rx = Math.cos(anc.yaw);
      const rz = -Math.sin(anc.yaw);
      const scooterPose = opts.scooterPose ?? {
        x: anc.x + rx * 2.7 + fx * 21.0,
        y: anc.y + 0.02,
        z: anc.z + rz * 2.7 + fz * 21.0,
        yawRad: anc.yaw + Math.PI * 0.92,
      };
      this.stageScooter({
        ...scooterPose,
        leanDeg: -3,
        forkSteerDeg: -18,
        speedKmh: 0,
        topBoxLidOpenDeg: 0,
        radioTickerZh: "玉里雨夜 騎樓積水 請注意打滑",
        coldTempC: 4.2,
        inBoxCount: 3,
        wetDroplet01: 0.62,
        fogging01: 0.16,
      });
      // Locker on right arcade bay (matching anchor forward ~25m, right ~5.2m), facing left toward street
      const lockerFwd = opts.rockfallRemainingSec ?? 25.5;
      this.stageSmartLockerAndPda(
        {
          x: anc.x + fx * lockerFwd + rx * 4.9,
          y: anc.y + 0.16,
          z: anc.z + fz * lockerFwd + rz * 4.9,
          yaw: anc.yaw,
        },
        "locker",
      );
    } else if (stillId === 10) {
      this.hideLegacyScooter(false);
      this.scooterRig?.handle.root.setEnabled(false);
      if (opts.depotAnchor) {
        this.applyDepotNightPbrUpgrade(opts.depotAnchor);
      }
    }

    this.scene.onBeforeRenderObservable.addOnce(() => {
      this.ensureMirrorRenderLists();
    });
    return {
      stillId,
      scooterShown: this.scooterShown,
      pbrOverlays: this.pbrOverlayCount,
      backdrops: this.m16BackdropPlaneCount,
      rockfallPhase: this.rockfall.phase,
      northboundCountdownSec: this.rockfall.northboundCountdownSec,
      southboundCountdownSec: this.rockfall.southboundCountdownSec,
      headOnChokeCollisions: this.rockfall.headOnChokeCollisions,
      topBoxLidAngleDeg: this.topBox.lidHingeAngleDeg,
      curbYieldStopOffsetM: M16_CURB_YIELD_TARGET_STOP_OFFSET_M,
    };
  }

  private buildCaopuDetourStage(anchor: { x: number; y: number; z: number; yaw: number }): void {
    const stageRoot = this.ensureM16LazyStageRoot();
    const root = new TransformNode("m16CaopuDetourRoot", this.scene);
    root.parent = stageRoot;
    root.position.set(anchor.x, anchor.y, anchor.z);
    root.rotation.set(0, anchor.yaw, 0);
    const asphalt = this.getPbrMaterial("pbr_tw_tai9_weathered_asphalt_2k");
    const concrete = this.pbr.get("pbrV2_concretePier");
    const steel = this.pbr.get("pbrV2_weatheredSteel");
    const rock = this.pbr.get("pbrV2_gravelShoulder");

    // Left-side mountain switchback branch (`台9戊`) climbing from the caopu approach (local +X = driver LEFT
    // when heading local -Z into the tunnel portal). Points are [x, y, z] local.
    const pts: [number, number, number][] = [
      [2.0, 0.30, 21.5],
      [5.2, 0.42, 17.5],
      [8.8, 0.75, 13.0],
      [12.2, 1.20, 8.0],
      [13.8, 1.80, 2.5],
      [11.5, 2.40, -1.8],
      [7.0, 3.00, -2.5],
      [2.8, 3.60, -0.5],
      [-0.5, 4.20, 3.5],
    ];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [x0, y0, z0] = pts[i]!;
      const [x1, y1, z1] = pts[i + 1]!;
      // M16.4 P0-C: the final two switchback segments curled back across the tunnel corridor and
      // placed a flat pier/deck slab across the bore mouth (read as a grey bore-plug wall). Keep the
      // switchback on the left mountainside only.
      if (Math.abs((x0 + x1) * 0.5) < 7.0 && (z0 + z1) * 0.5 < 8.0) continue;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz) + 1.8;
      const yaw = Math.atan2(dx, dz);
      const deck = MeshBuilder.CreateBox(`m16DetourDeck_${i}`, { width: 6.2, height: 0.4, depth: len }, this.scene);
      deck.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
      deck.rotation.y = yaw;
      applyWorldBoxUv(deck, 3.5);
      deck.material = asphalt ?? concrete;
      deck.receiveShadows = true;
      deck.parent = root;
      // Solid concrete pier/retaining wall beneath each switchback span
      const pier = MeshBuilder.CreateBox(`m16DetourPier_${i}`, { width: 7.0, height: Math.max(1.2, (y0 + y1) * 0.5 + 1.4), depth: len * 0.82 }, this.scene);
      pier.position.set((x0 + x1) * 0.5, ((y0 + y1) * 0.5 - 1.4) * 0.5, (z0 + z1) * 0.5);
      pier.rotation.y = yaw;
      pier.material = concrete;
      pier.receiveShadows = true;
      pier.parent = root;
      // Guardrail on the outer edge
      const rail = MeshBuilder.CreateBox(`m16DetourRail_${i}`, { width: 0.14, height: 0.26, depth: len }, this.scene);
      rail.position.set((x0 + x1) * 0.5 - Math.cos(yaw) * 0.0, (y0 + y1) * 0.5 + 0.78, (z0 + z1) * 0.5);
      rail.rotation.y = yaw;
      rail.material = steel;
      rail.parent = root;
    }
    // Mountain cut-slope backdrop behind switchback
    const hill = MeshBuilder.CreateBox("m16DetourMountainMass", { width: 28, height: 8.5, depth: 42 }, this.scene);
    hill.position.set(22.0, 2.4, 14.0);
    hill.rotation.y = 0.35;
    hill.material = rock;
    hill.receiveShadows = true;
    hill.parent = root;

    // Overhead gantry sign facing the approaching 125cc scooter (+Z local side).
    // Emissive bound dynamic texture keeps the ivory board self-lit in the deep overpass/inner-portal shadow.
    const signTex = makeCanvasTexture(this.scene, "m16CaopuDetourSignTex", 1024, 320, (ctx, w, h) => {
      ctx.fillStyle = "#FFF8DE";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#8B1A1A";
      ctx.lineWidth = 18;
      ctx.strokeRect(14, 14, w - 28, h - 28);
      ctx.fillStyle = "#7F1D1D";
      ctx.font = "bold 66px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("草埔森永隧道 125cc 禁止通行", w / 2, 108);
      ctx.fillStyle = "#0A1018";
      ctx.font = "bold 84px sans-serif";
      ctx.fillText("請左轉改道 台9戊", w / 2, 208);
      ctx.fillStyle = "#1F2937";
      ctx.font = "bold 33px sans-serif";
      ctx.fillText("南迴公路 山區替代路線 · 乙類機車可行", w / 2, 274);
    });
    signTex.uScale = -1;
    signTex.uOffset = 1;
    this.m16OwnedTextures.push(signTex);
    const existingCaopuSignMat = this.scene.getMaterialByName("m16CaopuDetourSignMat");
    let signMat: PBRMaterial;
    if (existingCaopuSignMat instanceof PBRMaterial) {
      signMat = existingCaopuSignMat;
    } else {
      signMat = new PBRMaterial("m16CaopuDetourSignMat", this.scene);
      this.m16OwnedMaterials.push(signMat);
    }
    signMat.albedoTexture = signTex;
    signMat.albedoColor = new Color3(1.0, 1.0, 1.0);
    signMat.emissiveTexture = signTex;
    signMat.emissiveColor = new Color3(0.72, 0.70, 0.66);
    signMat.metallic = 0;
    signMat.roughness = 0.55;
    signMat.bumpTexture = null;
    signMat.environmentIntensity = 0.35;
    signMat.directIntensity = 0.55;
    signMat.backFaceCulling = false;
    signMat.twoSidedLighting = true;
    const gantryZ = 11.5;
    const signBoard = MeshBuilder.CreatePlane("m16CaopuDetourSignFace", { width: 7.2, height: 2.25, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    signBoard.position.set(0, 4.15, gantryZ);
    signBoard.rotation.y = 0; // front face (+Z) toward approaching scooter
    signBoard.material = signMat;
    signBoard.parent = root;
    const back = MeshBuilder.CreateBox("m16CaopuDetourSignBacking", { width: 7.5, height: 2.5, depth: 0.16 }, this.scene);
    back.position.set(0, 4.15, gantryZ - 0.12);
    back.material = steel;
    back.parent = root;
    for (const sx of [-5.6, 5.6]) {
      const col = MeshBuilder.CreateBox(`m16CaopuDetourGantryCol_${sx}`, { width: 0.28, height: 5.35, depth: 0.28 }, this.scene);
      col.position.set(sx, 2.68, gantryZ - 0.1);
      col.material = steel;
      col.parent = root;
    }
    // `台9戊` provincial shield on a roadside post at the left detour turnout/island
    // (screen ROI x ~22%..28%, y ~46%..60% from the S8 1P camera).
    const shieldTex = makeCanvasTexture(this.scene, "m16Ta9eShieldTex", 256, 320, (ctx, w, h) => {
      ctx.fillStyle = "#1D4ED8";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 14;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "center";
      ctx.font = "bold 78px sans-serif";
      ctx.fillText("台9戊", w / 2, 152);
      ctx.font = "bold 54px sans-serif";
      ctx.fillText("替代道路", w / 2, 248);
    });
    shieldTex.uScale = -1;
    shieldTex.uOffset = 1;
    this.m16OwnedTextures.push(shieldTex);
    const existingShieldMat = this.scene.getMaterialByName("m16Ta9eShieldMat");
    let shieldMat: PBRMaterial;
    if (existingShieldMat instanceof PBRMaterial) {
      shieldMat = existingShieldMat;
    } else {
      shieldMat = new PBRMaterial("m16Ta9eShieldMat", this.scene);
      this.m16OwnedMaterials.push(shieldMat);
    }
    shieldMat.albedoTexture = shieldTex;
    shieldMat.albedoColor = new Color3(1.0, 1.0, 1.0);
    shieldMat.emissiveTexture = shieldTex;
    shieldMat.emissiveColor = new Color3(0.80, 0.84, 0.92);
    shieldMat.metallic = 0;
    shieldMat.roughness = 0.58;
    shieldMat.bumpTexture = null;
    shieldMat.environmentIntensity = 0.35;
    shieldMat.directIntensity = 0.55;
    shieldMat.backFaceCulling = false;
    shieldMat.twoSidedLighting = true;
    const shieldX = 0.82;
    const shieldZ = 18.9;
    const shield = MeshBuilder.CreatePlane("m16Ta9eShieldPlane", { width: 0.74, height: 1.22, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    shield.position.set(shieldX, 0.68, shieldZ);
    shield.rotation.y = 0;
    shield.material = shieldMat;
    shield.parent = root;
    const shieldPost = MeshBuilder.CreateBox("m16Ta9eShieldPost", { width: 0.07, height: 1.28, depth: 0.07 }, this.scene);
    shieldPost.position.set(shieldX, 0.62, shieldZ - 0.05);
    shieldPost.material = steel;
    shieldPost.parent = root;
    const shieldFoot = MeshBuilder.CreateBox("m16Ta9eShieldFoot", { width: 0.42, height: 0.12, depth: 0.34 }, this.scene);
    shieldFoot.position.set(shieldX, 0.07, shieldZ - 0.03);
    shieldFoot.material = concrete ?? steel;
    shieldFoot.parent = root;

    // Orange detour barrier drums with twin white retroreflective bands on the main approach shoulder
    const drumTex = makeCanvasTexture(this.scene, "m16DetourDrumBandedTex", 128, 256, (ctx, w, h) => {
      ctx.fillStyle = "#EA580C";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#F8FAFC";
      ctx.fillRect(0, h * 0.24, w, h * 0.14);
      ctx.fillRect(0, h * 0.56, w, h * 0.14);
      ctx.fillStyle = "#111827";
      ctx.fillRect(0, 0, w, h * 0.05);
      ctx.fillRect(0, h * 0.95, w, h * 0.05);
    });
    this.m16OwnedTextures.push(drumTex);
    const drumMat = this.getOrCreateSharedPbr("m16_detourDrumOrangeMat", "#EA580C", 0.52, 0.02);
    drumMat.albedoTexture = drumTex;
    drumMat.albedoColor = new Color3(1, 1, 1);
    drumMat.emissiveTexture = drumTex;
    drumMat.emissiveColor = new Color3(0.42, 0.34, 0.27);
    drumMat.roughness = 0.52;
    drumMat.metallic = 0.02;
    drumMat.bumpTexture = null;
    for (const [bx, bz] of [[-1.9, 14.0], [-2.5, 15.2]] as const) {
      const drum = MeshBuilder.CreateCylinder(`m16CaopuDrum_${bx}`, { diameter: 0.56, height: 0.98, tessellation: 20 }, this.scene);
      drum.position.set(bx, 0.52, bz);
      drum.material = drumMat;
      drum.receiveShadows = true;
      drum.parent = root;
    }
    // M16.3/M16.4 P0-C: shadow-free road surface overlay masks the overpass shadow band and the
    // diagonal wall-shadow crease; extended longitudinally +35 m deeper into the bore (to z = -41.5)
    // so no horizontal termination edge crosses the y 45..75% lane / windscreen ROI.
    const roadDeckRef = this.scene.getMeshByName("m11_cp_roadDeck");
    if (roadDeckRef) {
      // Force world-matrix refresh: m11 zone nodes can be positioned after mount, leaving cached
      // maximumWorld.y at local-space height (previously put the overlay ~195 m underground).
      roadDeckRef.computeWorldMatrix(true);
      roadDeckRef.refreshBoundingInfo({});
      const rdTop = roadDeckRef.getBoundingInfo().boundingBox.maximumWorld.y;
      const overlayLocalY = rdTop - anchor.y + 0.012;
      const apronMat = this.pbr.get("pbrV2_asphaltApron");
      const overlay = MeshBuilder.CreateGround("m16CaopuApproachRoadOverlay", { width: 12.9, height: 93, subdivisions: 1 }, this.scene);
      overlay.position.set(0, overlayLocalY, 5.0);
      overlay.material = apronMat ?? concrete ?? steel;
      overlay.receiveShadows = false;
      overlay.parent = root;
      overlay.isPickable = false;
    }
    // M16.4 P0-C: hide the redundant headwall blue plaque sliced by the concrete portal hood so no
    // cut "草埔森永隧道" sliver peeks above the lintel.
    for (const m of this.scene.meshes) {
      if (/^m11_cp_signLintel(_frame)?$/i.test(m.name)) this.disableAmbientMeshRestorable(m as Mesh);
    }
    // Dark tunnel-throat shadow panel seated just inside the bore mouth (existing unlit vertex-colour
    // material -> zero new materials) with a subtle top-to-bottom shadow/fog gradient.
    const throatMat = this.scene.getMaterialByName("m_sharedVertexColorPropMat") as Material | null;
    if (throatMat) {
      const throat = MeshBuilder.CreatePlane("m16CaopuTunnelThroatShadow", { width: 12.9, height: 6.95, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      throat.position.set(0, 3.62, -1.2);
      throat.rotation.y = 0;
      const pos = throat.getVerticesData("position")!;
      const cols = new Float32Array((pos.length / 3) * 4);
      for (let i = 0; i < pos.length; i += 3) {
        const t = Math.max(0, Math.min(1, (pos[i + 1]! + 3.475) / 6.95));
        const k = 1 - t;
        cols[(i / 3) * 4 + 0] = 0.004 + 0.014 * k;
        cols[(i / 3) * 4 + 1] = 0.005 + 0.018 * k;
        cols[(i / 3) * 4 + 2] = 0.007 + 0.024 * k;
        cols[(i / 3) * 4 + 3] = 1;
      }
      throat.setVerticesData("color", cols);
      throat.hasVertexAlpha = false;
      throat.material = throatMat;
      throat.receiveShadows = false;
      throat.isPickable = false;
      throat.parent = root;
    }
    this.s1FoliageCullObserver?.remove();
    this.s1FoliageCullObserver = this.scene.onBeforeRenderObservable.add(() => {
      if (this.stageStillId !== 8) {
        this.s1FoliageCullObserver?.remove();
        this.s1FoliageCullObserver = null;
        return;
      }
      for (const m of this.scene.meshes) {
        if (/^m11_cp_signLintel(_frame)?$/i.test(m.name) && m.isEnabled()) this.disableAmbientMeshRestorable(m as Mesh);
      }
    });
  }

  stageOnFootFirstPerson(
    player: { readonly x: number; readonly y: number; readonly z: number },
    target: { readonly x: number; readonly y: number; readonly z: number },
  ): void {
    const onFoot = this.deps.onFoot;
    if (!onFoot || typeof onFoot.forceOnFootAt !== "function") return;
    const eyeY = player.y + 1.62;
    const dx = target.x - player.x;
    const dy = target.y - eyeY;
    const dz = target.z - player.z;
    const yaw = Math.atan2(dx, dz);
    const pitch = Math.atan2(dy, Math.max(0.05, Math.hypot(dx, dz)));
    onFoot.forceOnFootAt({ x: player.x, y: player.y, z: player.z }, yaw, "first_person");
    onFoot.lookPitchRad = pitch;
    onFoot.heldParcels = [];
    onFoot.pushingTrolley = false;
    onFoot.syncVisualPose();
  }

  // -------------------------------------------------------------------------
  // Live Step (optional; scooter visuals activated only when staged/on T0)
  // -------------------------------------------------------------------------
  stepLiveFrame(dtSec: number, opts?: { readonly wetness01?: number; readonly windMps?: number; readonly routeMeterM?: number }): void {
    if (this.stageStillId === 6 && this.stageCrosswindRollRad !== 0) {
      const truck = this.deps.truck;
      if (truck?.tractorRoot) {
        truck.tractorRoot.rotation.z = this.stageCrosswindRollRad;
      }
      return;
    }
    if (this.stageStillId !== null) return;
    const truck = this.deps.truck;
    if (!truck) return;
    const tier = this.deps.getFleetTier?.() ?? "TIER_0_SCOOTER_125";
    const isScooter = /TIER_0|SCOOTER/i.test(tier);
    if (!isScooter) {
      if (this.scooterRig) this.scooterRig.handle.root.setEnabled(false);
      this.scooterShown = false;
      return;
    }
    if (!this.scooterRig) return;
    const dt = Math.max(0.001, Math.min(0.05, dtSec));
    const wet = Math.max(0, Math.min(1, opts?.wetness01 ?? 0));
    stepScooterKinematics(this.kinematics, {
      dtSec: dt,
      throttle01: Math.abs(truck.speed) > 0.5 ? 0.55 : 0.15,
      brake01: 0,
      steerCommand: Math.sin(performance.now() * 0.001) * 0.25,
      cargoMassKg: 28,
      surfaceCondition: wet > 0.35 ? "WET_ASPHALT" : "DRY_ASPHALT",
      rainIntensity01: wet,
      lateralWindForceN: (opts?.windMps ?? 0) * 12,
    });
    stepTopBoxThermalSimulation(this.topBox, dt, 24);
    const fx = Math.sin(truck.yaw);
    const fz = Math.cos(truck.yaw);
    const pose: M16ScooterPose = {
      x: truck.x + fx * 0.2,
      y: truck.y + 0.01,
      z: truck.z + fz * 0.2,
      yawRad: truck.yaw,
      leanDeg: getScooterLeanDeg(this.kinematics),
      forkSteerDeg: getScooterForkSteerDeg(this.kinematics),
      speedKmh: this.kinematics.speedMps * 3.6,
      wetDroplet01: this.kinematics.visorDropletDensity01,
      fogging01: this.kinematics.visorFogging01,
      radioTickerZh: this.liveRadioTicker,
      coldTempC: this.topBox.internalAirTempC,
      inBoxCount: this.topBox.inBoxCount,
    };
    this.updateScooterRuntimeVisuals(pose);
  }

  // -------------------------------------------------------------------------
  // Audit
  // -------------------------------------------------------------------------
  getAudit(): Record<string, unknown> {
    const pbrBound: string[] = [];
    for (const entry of M16_PBR_PLATE_MANIFEST) {
      const mat = this.pbrMaterials.get(entry.plateId);
      if (
        mat &&
        mat.albedoTexture &&
        mat.bumpTexture &&
        mat.metallicTexture &&
        mat.useAmbientOcclusionFromMetallicTextureRed &&
        mat.useRoughnessFromMetallicTextureGreen &&
        mat.useMetallnessFromMetallicTextureBlue &&
        mat.invertNormalMapX === false &&
        mat.invertNormalMapY === false
      ) {
        pbrBound.push(entry.plateId);
      }
    }
    const vram = auditM16PbrVramBudget("BC7_OR_ASTC_8BPP_MIPMAPPED");
    return {
      ready: this.pbrReady,
      stageStillId: this.stageStillId,
      backdrops: this.m16BackdropPlaneCount,
      pbrPlatesBound: pbrBound.length,
      pbrPlateIds: pbrBound,
      wetPuddlePluginCount: this.wetPlugins.length,
      bodyWetPuddleAttached: this.wetPlugins.some((_, i) => i >= 0),
      scooterLoaded: Boolean(this.scooterRig),
      scooterShown: this.scooterShown,
      scooterPivots: this.scooterRig
        ? {
            root: Boolean(this.scooterRig.rootNode),
            lean: Boolean(this.scooterRig.leanPivot),
            forkSteer: Boolean(this.scooterRig.forkPivot),
            topBoxLidHinge: Boolean(this.scooterRig.topBoxLidHinge),
            dashLcd: Boolean(this.scooterRig.dashMat),
            mirrorL: this.scooterRig.mirrorRttL.name,
            mirrorR: this.scooterRig.mirrorRttR.name,
          }
        : null,
      rockfallKitLoaded: Boolean(this.rockfallKit),
      rockfallHeadOnCollisions: this.rockfall.headOnChokeCollisions,
      rockfallPhase: this.rockfall.phase,
      rockfallNorthboundCountdownSec: this.rockfall.northboundCountdownSec,
      rockfallSouthboundCountdownSec: this.rockfall.southboundCountdownSec,
      rockfallKitCounts: this.rockfallKit
        ? {
            barrierSegments: 26,
            taperCones: 16,
            tripodBoards: 2,
            signalTrailers: 2,
          }
        : null,
      garage: {
        activeVehicleTier: this.garage.activeVehicleTier,
        unlockedCount: this.garage.unlockedTiers.size,
        balanceNt: this.garage.balanceNt,
        catalogTiers: Object.keys(M16_GARAGE_VEHICLE_CATALOG),
      },
      curbYieldTargetStopOffsetM: M16_CURB_YIELD_TARGET_STOP_OFFSET_M,
      curbYieldLegacyOffsetM: M16_CURB_YIELD_LEGACY_OFFSET_M,
      pbrVramProjected: {
        m15BaselineCareerMb: 337.3,
        careerEstVramMb: vram.projectedM16CareerVramMb,
        careerTargetCapMb: vram.careerTargetCapMb,
        careerHardCapMb: vram.hardCapMb,
        crucibleEstVramMb: Number((216.7 + (vram.projectedM16CareerVramMb - 337.3)).toFixed(1)),
        withinTarget: vram.withinCareerTargetCap,
        withinHardCap: vram.withinHardCap,
        bc7PlateSetBytes: computePlateSetRuntimeVramBytes(
          getPbrPlateById("pbr_tw_xishizi_qilou_2k"),
          "BC7_OR_ASTC_8BPP_MIPMAPPED",
        ),
      },
      backdropPlanes: this.m16BackdropPlaneCount,
      pbrOverlays: this.pbrOverlayCount,
      heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
      topBoxLidState: this.topBox.lidState,
      topBoxLidHingeAngleDeg: this.topBox.lidHingeAngleDeg,
      topBoxInBoxCount: this.topBox.inBoxCount,
      topBoxInternalTempC: Number(this.topBox.internalAirTempC.toFixed(2)),
      article88LegalDefault: validateScooterCargoArticle88({
        cargoMassKg: 24,
        cargoTopAboveSeatM: 0.6,
        cargoWidthM: 0.86,
        forwardOverhangPastSeatRearM: 0,
        rearOverhangFromAxleM: 0.46,
      }).legal,
      kinematicSpeedMps: Number(this.kinematics.speedMps.toFixed(3)),
      kinematicLeanDeg: Number(getScooterLeanDeg(this.kinematics).toFixed(2)),
      stylisticM15RiderTorsoTaper01: 0.88,
      dispatchRadioLastTicker: this.liveRadioTicker,
    };
  }
}
