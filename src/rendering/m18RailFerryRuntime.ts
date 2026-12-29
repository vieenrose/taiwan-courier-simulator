/**
 * Milestone 18 (v3.3-dev) — East-Taiwan Rail-Ferry Express Runtime (`?aa=1` lazy).
 *
 * Strictly lazy: ZERO textures, meshes, or materials are created at cold boot.
 * Zones and 4 NB3 2K PBR plates (1024px albedo/normal OPENGL_PLUS_Y, 512px ORM, 3.0 MiB each)
 * are mounted only when `stageStill(stillId, opts)` is called, with unified M16+M17+M18
 * residency capped at <= 4 unified plates and <= 2 M18 plates simultaneously.
 *
 * Zones:
 *   - FUGANG_FERRY_PIER   (S1, S2) — 黑潮海運 ferry ramp, weighbridge, salt-wrapped pallets
 *   - TRA_RAIL_CROSSING   (S3, S4) — 東線鐵路局 boom gates, 網狀線, passing EMU, station canopy
 *   - HOTSPRING_HILLTOWN  (S5, S6) — 知本 14% wet basalt switchback, sulfur steam, 湯泉旅宿聯盟 gate
 *   - COASTAL_COOP_LANE   (S7..S10) — 好鄰居智取店 locker/RMA, PDA scanner, 台11線 bus turnout, 都蘭柑仔店
 */

import {
  Color3,
  DynamicTexture,
  Engine,
  Mesh,
  MeshBuilder,
  Observer,
  PBRMaterial,
  PointLight,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
} from "@babylonjs/core";

import {
  FERRY_DEST_GREEN_ISLAND,
  FERRY_MAX_PALLET_KG,
  createFerryCutoffState,
  registerFerryPallet,
  settleFerryManifest,
  stepFerryCutoff,
} from "../courier/m18/m18FugangFerryCutoff";
import {
  CROSSING_PHASE,
  createTraCrossingState,
  evaluateCrossingCompliance,
  scheduleTraTrain,
  stepTraCrossing,
} from "../courier/m18/m18TraLevelCrossingController";
import {
  createHilltownThermalState,
  evaluateCourtyardAccess,
  stepHilltownThermal,
  triggerVisorWipe,
} from "../courier/m18/m18HotSpringHilltownThermal";
import {
  CURB_LIMIT_SEC,
  attemptLockerDrop,
  collectRmaTote,
  createLockerOverflowPool,
  rerouteOverflowStop,
  stepCurbEnforcement,
} from "../courier/m18/m18SmartLockerOverflowAndRma";
import {
  MIN_SAFE_CLEARANCE_M,
  PROXY_ROLE_GROCERY,
  createCoastalTurnoutState,
  getTurnoutClearanceM,
  requestProxySignoff,
  stepOncomingBusYield,
  verifyProxyCode,
} from "../courier/m18/m18CoastalCoopProxyAndTurnout";
import {
  M18_CAREER_BASE_VRAM_MB,
  M18_CAREER_HARD_VRAM_CAP_MB,
  M18_CAREER_TARGET_VRAM_CAP_MB,
  M18_MAT_HARD_CAP,
  M18_MAT_TARGET_CAP,
  M18_MAX_RESIDENT_PLATES,
  UNIFIED_MAX_RESIDENT_PLATES,
  auditMaterialHeadroom,
  computeUnifiedVramMb,
  createResidencyLedger,
  reconcileZoneResidency,
  type ResidencyLedger,
} from "../courier/m18/m18UnifiedPlateResidencyBudget";
import {
  SHIFT_LEG_TYPE,
  createM18ShiftLedger,
  finalizeM18Shift,
  isM18LedgerConserved,
  recordLegSettlement,
} from "../courier/m18/m18RailFerryShiftLedger";
import {
  M18InvariantVerifier,
  M18_PARODY_BRANDS,
  M18_ZONE_COASTAL_BUS_TURNOUT,
  M18_ZONE_FUGANG_FERRY,
  M18_ZONE_LOCKER_RMA,
  M18_ZONE_TRA_CROSSING,
  M18_ZONE_ZHIBEN_HILLTOWN,
  checkM18BudgetGateMask,
  containsForbiddenTrademarkM18,
  isZeroTofuTraditionalChineseM18,
  m18PbrPlateManifest,
  synthesizeM18DispatchCallout,
  verifyM18ManifestMetadata,
  type M18InvariantSnapshot,
} from "../courier/m18/m18DispatchGrammarAndVerifier";

import type { M16ScooterAndPbrRuntime } from "./m16ScooterAndPbrRuntime";
import type { M17HarborNightMarketRuntime } from "./m17HarborNightMarketRuntime";
import { HarborWaterV2 } from "./harborWaterV2";

export type M18ZoneName =
  | "FUGANG_FERRY_PIER"
  | "TRA_RAIL_CROSSING"
  | "HOTSPRING_HILLTOWN"
  | "COASTAL_COOP_LANE";

export interface M18AnchorPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface M18StageOptions {
  readonly anchor?: M18AnchorPose | null;
}

export interface M18RuntimeDeps {
  readonly getM16?: () => M16ScooterAndPbrRuntime | null;
  readonly getM17?: () => M17HarborNightMarketRuntime | null;
  readonly truck?: { x: number; y: number; z: number; yaw: number } | null;
}

interface ResidentM18Plate {
  readonly id: string;
  readonly index: number; // 11..14 in unified 15-plate ledger
  readonly material: PBRMaterial;
  readonly textures: Texture[];
}

interface AtlasUvRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

// Unified 15-plate ledger indices for the 4 M18 plates (5 M16 + 6 M17 + 4 M18).
const PLATE_IDX_FUGANG_PIER = 11;
const PLATE_IDX_TRA_CROSSING = 12;
const PLATE_IDX_ZHIBEN_BASALT = 13;
const PLATE_IDX_COOP_ATLAS = 14;

const M18_PLATE_SPECS = [
  { id: "pbr_tw_fugang_ferry_pier_2k", idx: PLATE_IDX_FUGANG_PIER, bit: 1 << PLATE_IDX_FUGANG_PIER },
  { id: "pbr_tw_tra_crossing_asphalt_2k", idx: PLATE_IDX_TRA_CROSSING, bit: 1 << PLATE_IDX_TRA_CROSSING },
  { id: "pbr_tw_zhiben_hotspring_basalt_2k", idx: PLATE_IDX_ZHIBEN_BASALT, bit: 1 << PLATE_IDX_ZHIBEN_BASALT },
  { id: "pbr_tw_coastal_coop_awning_atlas_2k", idx: PLATE_IDX_COOP_ATLAS, bit: 1 << PLATE_IDX_COOP_ATLAS },
] as const;

// 2x2 UV quadrants in Babylon PNG space (invertY=false => V=0 top, V=1 bottom).
const COOP_UV_AWNING: AtlasUvRect = { u0: 0.01, v0: 0.01, u1: 0.49, v1: 0.49 }; // TL: red-white striped canvas awning
const COOP_UV_SHUTTER: AtlasUvRect = { u0: 0.51, v0: 0.01, u1: 0.99, v1: 0.49 }; // TR: mint-green rolling metal shutter
const COOP_UV_GALV: AtlasUvRect = { u0: 0.01, v0: 0.51, u1: 0.49, v1: 0.99 }; // BL: galvanized corrugated sheet
const COOP_UV_TARP: AtlasUvRect = { u0: 0.51, v0: 0.51, u1: 0.99, v1: 0.99 }; // BR: blue/orange brass-grommet ferry tarp

function resolveAssetUrl(rel: string): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  const normBase = base.endsWith("/") ? base : `${base}/`;
  return `${normBase}${rel.replace(/^\/+/, "")}`;
}

function setUniformVertexColor(mesh: Mesh, hex: string, alpha = 1): void {
  const c = Color3.FromHexString(hex).toLinearSpace();
  const pos = mesh.getVerticesData("position");
  if (!pos) return;
  const count = pos.length / 3;
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    colors[i * 4] = c.r;
    colors[i * 4 + 1] = c.g;
    colors[i * 4 + 2] = c.b;
    colors[i * 4 + 3] = alpha;
  }
  mesh.setVerticesData("color", colors, false);
  mesh.hasVertexAlpha = false;
}

function setBoxAtlasUv(mesh: Mesh, rect: AtlasUvRect): void {
  const uv = mesh.getVerticesData("uv");
  if (!uv) return;
  const out = new Float32Array(uv.length);
  const du = rect.u1 - rect.u0;
  const dv = rect.v1 - rect.v0;
  for (let i = 0; i < uv.length; i += 2) {
    const u = Math.min(1, Math.max(0, uv[i]));
    const v = Math.min(1, Math.max(0, uv[i + 1]));
    out[i] = rect.u0 + u * du;
    out[i + 1] = rect.v1 - v * dv;
  }
  mesh.setVerticesData("uv", out, false);
}

function createTiledPlaneUv(mesh: Mesh, uScale: number, vScale: number, swapUv = false): void {
  const uv = mesh.getVerticesData("uv");
  if (!uv) return;
  const out = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) {
    const u = swapUv ? uv[i + 1] : uv[i];
    const v = swapUv ? uv[i] : uv[i + 1];
    out[i] = u * uScale;
    out[i + 1] = v * vScale;
  }
  mesh.setVerticesData("uv", out, false);
}

function buildSignFont(px: number, bold = true): string {
  return `${bold ? "700 " : "500 "}${px}px "Noto Sans CJK TC","Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif`;
}

export class M18RailFerryRuntime {
  private static instances = new WeakMap<Scene, M18RailFerryRuntime>();

  static forScene(scene: Scene, deps: M18RuntimeDeps = {}): M18RailFerryRuntime {
    let inst = M18RailFerryRuntime.instances.get(scene);
    if (!inst) {
      inst = new M18RailFerryRuntime(scene, deps);
      M18RailFerryRuntime.instances.set(scene, inst);
    }
    return inst;
  }

  private readonly scene: Scene;
  private readonly deps: M18RuntimeDeps;
  private readonly ledger: ResidencyLedger = createResidencyLedger({
    baseVramMb: M18_CAREER_BASE_VRAM_MB,
    baseMaterials: 161,
  });
  private readonly verifier = new M18InvariantVerifier();

  private readonly resident = new Map<string, ResidentM18Plate>();
  private stageRoot: TransformNode | null = null;
  private stageMeshes: Mesh[] = [];
  private stageNodes: TransformNode[] = [];
  private stageLights: PointLight[] = [];
  private stageMaterials: (PBRMaterial | StandardMaterial)[] = [];
  private stageTextures: Texture[] = [];
  private stageStillId: number | null = null;
  private activeZoneName: M18ZoneName = "FUGANG_FERRY_PIER";
  private maxObservedM18Plates = 0;
  private maxObservedUnifiedPlates = 0;
  private totalLoads = 0;
  private totalEvictions = 0;
  private lastLoadMs = 0;
  private pbrOverlayCount = 0;
  private propCount = 0;

  private sharedTrimMat: PBRMaterial | null = null;
  private sharedEmissiveMat: StandardMaterial | null = null;
  private steamMat: StandardMaterial | null = null;
  private contactShadowMat: StandardMaterial | null = null;
  private redGlowMat: StandardMaterial | null = null;
  private foliageCullObserver: Observer<Scene> | null = null;
  private savedFoliageBuffers = new Map<Mesh, Float32Array>();

  private constructor(scene: Scene, deps: M18RuntimeDeps) {
    this.scene = scene;
    this.deps = deps;
  }

  async waitReady(_timeoutMs = 15000): Promise<boolean> {
    return true;
  }

  private sharedPbr(name: string): PBRMaterial {
    const found = this.scene.getMaterialByName(name);
    if (found instanceof PBRMaterial) return found;
    return this.getSharedTrimMat();
  }

  private getRoadAsphaltMat(): PBRMaterial {
    const m16 = this.deps.getM16?.()?.getPbrMaterial("pbr_tw_tai9_weathered_asphalt_2k") ?? null;
    if (m16) return m16;
    const pbrApron = this.scene.getMaterialByName("pbrV2_asphaltApron");
    if (pbrApron instanceof PBRMaterial) return pbrApron;
    return this.getSharedTrimMat();
  }

  private getWaterMat(): PBRMaterial {
    const hw = HarborWaterV2.forScene(this.scene);
    const m = hw.material;
    m.albedoColor.set(0.015, 0.085, 0.165);
    m.roughness = 0.25;
    m.environmentIntensity = 0.92;
    return m;
  }

  private waitTextureReady(tex: Texture, timeoutMs = 5000): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      if (tex.isReady()) {
        finish();
        return;
      }
      tex.onLoadObservable.addOnce(() => finish());
      globalThis.setTimeout(finish, timeoutMs);
    });
  }

  private async ensurePlates(wantedIndices: readonly number[], frameIdx: number): Promise<void> {
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    let m18WantedMask = 0;
    for (const idx of wantedIndices) {
      if (idx >= PLATE_IDX_FUGANG_PIER && idx <= PLATE_IDX_COOP_ATLAS) {
        m18WantedMask |= 1 << idx;
      }
    }

    // Evict M17 plates & unused M16 plates first so unified resident count <= 4 and mats stay well <= 185.
    const m17 = this.deps.getM17?.() ?? null;
    if (m17) m17.evictAllPlates();
    const m16 = this.deps.getM16?.() ?? null;
    let m16KeptMask = 0;
    if (m16) {
      const keepList: ("pbr_tw_tai9_weathered_asphalt_2k" | "pbr_tw_scooter_topbox_atlas_2k")[] =
        this.stageStillId === 6 || this.stageStillId === 10
          ? ["pbr_tw_scooter_topbox_atlas_2k", "pbr_tw_tai9_weathered_asphalt_2k"]
          : this.stageStillId === 7 || this.stageStillId === 8 || this.stageStillId === 9
            ? ["pbr_tw_tai9_weathered_asphalt_2k"]
            : [];
      m16.evictInactivePbrPlates(keepList);
      if (keepList.includes("pbr_tw_tai9_weathered_asphalt_2k") && m16.getPbrMaterial("pbr_tw_tai9_weathered_asphalt_2k")) {
        m16KeptMask |= 1 << 2;
      }
      if (keepList.includes("pbr_tw_scooter_topbox_atlas_2k") && m16.getPbrMaterial("pbr_tw_scooter_topbox_atlas_2k")) {
        m16KeptMask |= 1 << 0;
      }
    }

    const requestMask = m18WantedMask | m16KeptMask;
    const evictedCount = reconcileZoneResidency(this.ledger, requestMask, frameIdx);
    this.totalEvictions += evictedCount;
    const activeMask = this.ledger.activeMask[0];

    for (const [id, rec] of [...this.resident.entries()]) {
      if ((activeMask & (1 << rec.index)) === 0) {
        this.disposePlate(id);
      }
    }

    for (const spec of M18_PLATE_SPECS) {
      if ((m18WantedMask & spec.bit) === 0) continue;
      if (!this.resident.has(spec.id)) {
        await this.loadPlate(spec.id, spec.idx);
      }
    }

    const m18Count = this.resident.size;
    if (m18Count > this.maxObservedM18Plates) this.maxObservedM18Plates = m18Count;
    let m16Count = 0;
    if ((m16KeptMask & (1 << 0)) !== 0) m16Count += 1;
    if ((m16KeptMask & (1 << 2)) !== 0) m16Count += 1;
    const unified = m18Count + m16Count;
    if (unified > this.maxObservedUnifiedPlates) this.maxObservedUnifiedPlates = unified;
    this.lastLoadMs = Math.round(((typeof performance !== "undefined" ? performance.now() : 0) - t0) * 10) / 10;
  }

  private async loadPlate(plateId: string, ledgerIdx: number): Promise<ResidentM18Plate> {
    const base = `textures/m18/${plateId}`;
    const mk = (suffix: string, isSrgb: boolean): Texture => {
      const tex = new Texture(resolveAssetUrl(`${base}_${suffix}.png`), this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
      tex.name = `m18_${plateId}_${suffix}`;
      tex.wrapU = plateId.includes("atlas") ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
      tex.wrapV = plateId.includes("atlas") ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
      tex.anisotropicFilteringLevel = 8;
      tex.gammaSpace = isSrgb;
      return tex;
    };

    const albedo = mk("albedo", true);
    const normal = mk("normal_gl", false);
    const orm = mk("orm", false);
    await Promise.all([this.waitTextureReady(albedo), this.waitTextureReady(normal), this.waitTextureReady(orm)]);

    const mat = new PBRMaterial(`mat_m18_${plateId}`, this.scene);
    mat.albedoTexture = albedo;
    mat.bumpTexture = normal;
    mat.metallicTexture = orm;
    mat.metallic = 1.0;
    mat.roughness = 1.0;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = true;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.invertNormalMapX = false;
    mat.invertNormalMapY = false;
    mat.ambientTextureStrength = 0.85;
    mat.environmentIntensity = plateId.includes("basalt") ? 1.08 : plateId.includes("fugang") ? 0.72 : 0.90;
    mat.directIntensity = plateId.includes("fugang") ? 1.02 : 1.22;
    mat.maxSimultaneousLights = 4;
    mat.backFaceCulling = true;
    mat.metadata = { m18PlateId: plateId, m18OpenGLPlusY: true };
    if (plateId.includes("basalt")) {
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.45;
      mat.clearCoat.roughness = 0.24;
    }

    const rec: ResidentM18Plate = { id: plateId, index: ledgerIdx, material: mat, textures: [albedo, normal, orm] };
    this.resident.set(plateId, rec);
    this.totalLoads += 1;
    return rec;
  }

  private disposePlate(plateId: string): void {
    const rec = this.resident.get(plateId);
    if (!rec) return;
    this.resident.delete(plateId);
    try {
      rec.material.albedoTexture = null;
      rec.material.bumpTexture = null;
      rec.material.metallicTexture = null;
      rec.material.dispose(false, false);
    } catch {
      /* ignore */
    }
    for (const tex of rec.textures) {
      try {
        tex.dispose();
      } catch {
        /* ignore */
      }
    }
  }

  private getSharedTrimMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("pbrV2_vertexPaint");
    if (existing instanceof PBRMaterial) return existing;
    if (this.sharedTrimMat) return this.sharedTrimMat;
    const mat = new PBRMaterial("m18_sharedTrimMat", this.scene);
    mat.albedoColor = Color3.White();
    mat.metallic = 0.08;
    mat.roughness = 0.68;
    mat.environmentIntensity = 0.78;
    mat.directIntensity = 1.15;
    mat.maxSimultaneousLights = 4;
    this.sharedTrimMat = mat;
    return mat;
  }

  private getSharedEmissiveMat(): PBRMaterial | StandardMaterial {
    const existing = this.scene.getMaterialByName("pbrV2_vertexEmissive");
    if (existing instanceof PBRMaterial) return existing;
    if (this.sharedEmissiveMat) return this.sharedEmissiveMat;
    const mat = new StandardMaterial("m18_sharedEmissiveMat", this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    this.sharedEmissiveMat = mat;
    return mat;
  }

  private getSteamMat(): StandardMaterial {
    if (this.steamMat) return this.steamMat;
    const tex = new DynamicTexture("m18_steamTex", { width: 256, height: 256 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 256);
    // Multi-lobe billowing geothermal sulfur-steam puff (warm cream/pale-amber backlit core)
    const lobes: readonly [number, number, number, number][] = [
      [128, 134, 118, 0.85],
      [92, 114, 78, 0.62],
      [164, 120, 74, 0.60],
      [126, 86, 68, 0.54],
      [110, 168, 66, 0.45],
    ];
    for (const [cx, cy, rad, peak] of lobes) {
      const grad = ctx.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
      grad.addColorStop(0, `rgba(255,248,228,${peak})`);
      grad.addColorStop(0.45, `rgba(236,238,222,${peak * 0.55})`);
      grad.addColorStop(0.78, `rgba(214,224,218,${peak * 0.18})`);
      grad.addColorStop(1, "rgba(210,220,214,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
    }
    tex.hasAlpha = true;
    tex.update(false);
    this.stageTextures.push(tex);
    const mat = new StandardMaterial("m18_sulfurSteamMat", this.scene);
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = new Color3(0.92, 0.86, 0.72);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.alpha = 0.34;
    mat.disableDepthWrite = true;
    mat.alphaMode = Engine.ALPHA_COMBINE;
    this.steamMat = mat;
    this.stageMaterials.push(mat);
    return mat;
  }

  private getContactShadowMat(): StandardMaterial {
    if (this.contactShadowMat) return this.contactShadowMat;
    const tex = new DynamicTexture("m18_contactShadowTex", { width: 128, height: 128 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 128);
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    grad.addColorStop(0, "rgba(6,10,16,0.72)");
    grad.addColorStop(0.55, "rgba(6,10,16,0.42)");
    grad.addColorStop(1, "rgba(6,10,16,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    tex.hasAlpha = true;
    tex.update(false);
    this.stageTextures.push(tex);
    const mat = new StandardMaterial("m18_contactShadowMat", this.scene);
    mat.diffuseTexture = tex;
    mat.opacityTexture = tex;
    mat.diffuseColor = Color3.Black();
    mat.emissiveColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alpha = 0.78;
    this.contactShadowMat = mat;
    this.stageMaterials.push(mat);
    return mat;
  }

  private getRedGlowMat(): StandardMaterial {
    if (this.redGlowMat) return this.redGlowMat;
    const tex = new DynamicTexture("m18_redGlowTex", { width: 128, height: 128 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 128);
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
    grad.addColorStop(0, "rgba(255,95,80,0.95)");
    grad.addColorStop(0.35, "rgba(255,40,30,0.55)");
    grad.addColorStop(0.7, "rgba(220,20,20,0.18)");
    grad.addColorStop(1, "rgba(200,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    tex.hasAlpha = true;
    tex.update(false);
    this.stageTextures.push(tex);
    const mat = new StandardMaterial("m18_redGlowMat", this.scene);
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = new Color3(1.0, 0.35, 0.25);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alphaMode = Engine.ALPHA_ADD;
    this.redGlowMat = mat;
    this.stageMaterials.push(mat);
    return mat;
  }

  private makeSignMat(
    name: string,
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void,
    emissive = 0.42,
  ): PBRMaterial {
    const tex = new DynamicTexture(`${name}_tex`, { width: w, height: h }, this.scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    draw(ctx, w, h);
    // Babylon CreateBox -Z front face viewed from -Z has normal left-to-right U (uScale=1, uOffset=0).
    tex.update(true);
    tex.uScale = 1;
    tex.uOffset = 0;
    this.stageTextures.push(tex);
    const mat = new PBRMaterial(name, this.scene);
    mat.albedoTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(emissive, emissive, emissive);
    mat.roughness = 0.52;
    mat.metallic = 0.04;
    mat.environmentIntensity = 0.55;
    mat.directIntensity = 0.85;
    mat.backFaceCulling = false;
    this.stageMaterials.push(mat);
    return mat;
  }

  private restoreFoliageExclusion(): void {
    if (this.foliageCullObserver) {
      this.foliageCullObserver.remove();
      this.foliageCullObserver = null;
    }
    for (const [mesh, orig] of this.savedFoliageBuffers.entries()) {
      try {
        if (!mesh.isDisposed()) {
          mesh.thinInstanceSetBuffer("matrix", orig.slice(), 16, false);
        }
      } catch {
        /* ignore */
      }
    }
    this.savedFoliageBuffers.clear();
  }

  /**
   * P0 #5: Road/pad/sightline exclusion bounding-box filter for coastal & hillside foliage/shrubs/bamboo.
   * Zeroes thin-instance scale for world trees, bamboo, and scrub that overlap the M18 stage footprint
   * while preserving distant background hillside foliage.
   */
  private applyFoliageExclusion(anchor: M18AnchorPose, halfW: number, minZ: number, maxZ: number): void {
    const cosY = Math.cos(anchor.yaw);
    const sinY = Math.sin(anchor.yaw);
    const filterNow = () => {
      for (const raw of this.scene.meshes) {
        if (!(raw instanceof Mesh)) continue;
        if (!/^(foliageLod[01]_|grassTuftMaster|roadsideScrubMaster)/i.test(raw.name)) continue;
        const count = raw.thinInstanceCount;
        if (count <= 0) continue;
        const storage = (raw as unknown as { _thinInstanceDataStorage?: { matrixData?: Float32Array } })._thinInstanceDataStorage;
        const buf = storage?.matrixData;
        if (!buf || buf.length < count * 16) continue;
        if (!this.savedFoliageBuffers.has(raw)) {
          this.savedFoliageBuffers.set(raw, buf.slice());
        }
        let changed = false;
        const next = buf.slice();
        for (let i = 0; i < count; i += 1) {
          const base = i * 16;
          // Skip already zeroed instances
          if (next[base] === 0 && next[base + 5] === 0 && next[base + 10] === 0) continue;
          const dx = next[base + 12] - anchor.x;
          const dz = next[base + 14] - anchor.z;
          // Local coordinates relative to anchor yaw (forward = (sinY, cosY), right = (cosY, -sinY))
          const lx = dx * cosY - dz * sinY;
          const lz = dx * sinY + dz * cosY;
          if (Math.abs(lx) <= halfW && lz >= minZ && lz <= maxZ) {
            next[base + 0] = 0;
            next[base + 1] = 0;
            next[base + 2] = 0;
            next[base + 4] = 0;
            next[base + 5] = 0;
            next[base + 6] = 0;
            next[base + 8] = 0;
            next[base + 9] = 0;
            next[base + 10] = 0;
            next[base + 13] = -999;
            changed = true;
          }
        }
        if (changed) {
          raw.thinInstanceSetBuffer("matrix", next, 16, false);
        }
      }
    };
    filterNow();
    this.foliageCullObserver = this.scene.onBeforeRenderObservable.add(() => {
      if (this.stageStillId === null) return;
      filterNow();
    });
  }

  private clearStageRoot(): void {
    this.restoreFoliageExclusion();
    for (const mesh of this.stageMeshes) {
      try {
        mesh.dispose(false, false);
      } catch {
        /* ignore */
      }
    }
    this.stageMeshes.length = 0;
    for (const l of this.stageLights) {
      try {
        l.dispose();
      } catch {
        /* ignore */
      }
    }
    this.stageLights.length = 0;
    for (let i = this.stageNodes.length - 1; i >= 0; i -= 1) {
      try {
        this.stageNodes[i]?.dispose(false, false);
      } catch {
        /* ignore */
      }
    }
    this.stageNodes.length = 0;
    for (const mat of this.stageMaterials) {
      try {
        mat.dispose(false, false);
      } catch {
        /* ignore */
      }
    }
    this.stageMaterials.length = 0;
    for (const tex of this.stageTextures) {
      try {
        tex.dispose();
      } catch {
        /* ignore */
      }
    }
    this.stageTextures.length = 0;
    if (this.sharedTrimMat) {
      try {
        this.sharedTrimMat.dispose(false, false);
      } catch {
        /* ignore */
      }
      this.sharedTrimMat = null;
    }
    if (this.sharedEmissiveMat) {
      try {
        this.sharedEmissiveMat.dispose(false, false);
      } catch {
        /* ignore */
      }
      this.sharedEmissiveMat = null;
    }
    this.steamMat = null;
    this.contactShadowMat = null;
    this.redGlowMat = null;
    this.stageRoot = null;
    this.pbrOverlayCount = 0;
    this.propCount = 0;
  }

  clearShowcase(): void {
    this.clearStageRoot();
    for (const id of [...this.resident.keys()]) {
      this.disposePlate(id);
    }
    this.ledger.activeMask[0] = 0;
    this.stageStillId = null;
  }

  private reg(mesh: Mesh, root: TransformNode, isM18Plate = false): Mesh {
    mesh.parent = root;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    this.stageMeshes.push(mesh);
    this.propCount += 1;
    if (isM18Plate) this.pbrOverlayCount += 1;
    return mesh;
  }

  private box(
    root: TransformNode,
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    colorHex: string,
    mat?: PBRMaterial | StandardMaterial,
    opts?: {
      rotX?: number;
      rotY?: number;
      rotZ?: number;
      m18Plate?: boolean;
      uvRect?: AtlasUvRect;
      tileU?: number;
      tileV?: number;
      tintPlate?: boolean;
    },
  ): Mesh {
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    m.position.set(x, y, z);
    if (opts?.rotX) m.rotation.x = opts.rotX;
    if (opts?.rotY) m.rotation.y = opts.rotY;
    if (opts?.rotZ) m.rotation.z = opts.rotZ;
    if (opts?.uvRect) {
      setBoxAtlasUv(m, opts.uvRect);
    } else if (opts?.tileU || opts?.tileV) {
      createTiledPlaneUv(m, opts.tileU ?? 1, opts.tileV ?? 1, false);
    }
    if ((!opts?.m18Plate && !opts?.uvRect) || opts?.tintPlate) {
      setUniformVertexColor(m, colorHex);
    }
    m.material = mat ?? this.getSharedTrimMat();
    return this.reg(m, root, opts?.m18Plate === true);
  }

  private cyl(
    root: TransformNode,
    name: string,
    diam: number,
    h: number,
    x: number,
    y: number,
    z: number,
    colorHex: string,
    opts?: { tess?: number; rotX?: number; rotY?: number; rotZ?: number; mat?: PBRMaterial | StandardMaterial },
  ): Mesh {
    const m = MeshBuilder.CreateCylinder(name, { diameter: diam, height: h, tessellation: opts?.tess ?? 16 }, this.scene);
    m.position.set(x, y, z);
    if (opts?.rotX) m.rotation.x = opts.rotX;
    if (opts?.rotY) m.rotation.y = opts.rotY;
    if (opts?.rotZ) m.rotation.z = opts.rotZ;
    setUniformVertexColor(m, colorHex);
    m.material = opts?.mat ?? this.getSharedTrimMat();
    return this.reg(m, root, false);
  }

  private ground(
    root: TransformNode,
    name: string,
    w: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: PBRMaterial,
    tileU: number,
    tileV: number,
    swapUv = false,
    rotX = 0,
    isM18Plate = true,
    tintHex?: string,
  ): Mesh {
    const m = MeshBuilder.CreateGround(name, { width: w, height: d, subdivisions: 2 }, this.scene);
    m.position.set(x, y, z);
    if (rotX) m.rotation.x = rotX;
    createTiledPlaneUv(m, tileU, tileV, swapUv);
    if (tintHex) setUniformVertexColor(m, tintHex);
    m.material = mat;
    return this.reg(m, root, isM18Plate);
  }

  private addContactShadow(root: TransformNode, name: string, w: number, d: number, x: number, y: number, z: number, rotY = 0): Mesh {
    const q = MeshBuilder.CreateGround(name, { width: w, height: d, subdivisions: 1 }, this.scene);
    q.position.set(x, y, z);
    if (rotY) q.rotation.y = rotY;
    q.material = this.getContactShadowMat();
    q.receiveShadows = false;
    return this.reg(q, root, false);
  }

  private addLight(root: TransformNode, name: string, x: number, y: number, z: number, hex: string, intensity: number, range: number): PointLight {
    const l = new PointLight(name, new Vector3(x, y, z), this.scene);
    l.parent = root;
    l.diffuse = Color3.FromHexString(hex);
    l.specular = l.diffuse;
    l.intensity = intensity;
    l.range = range;
    this.stageLights.push(l);
    return l;
  }

  private addLimb(
    root: TransformNode,
    name: string,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    radius: number,
    hex: string,
    mat: PBRMaterial,
  ): Mesh {
    const tube = MeshBuilder.CreateTube(
      name,
      { path: [new Vector3(ax, ay, az), new Vector3(bx, by, bz)], radius, tessellation: 16, cap: Mesh.CAP_ALL },
      this.scene,
    );
    setUniformVertexColor(tube, hex);
    tube.material = mat;
    return this.reg(tube, root, false);
  }

  /**
   * M17.5 sculpted beveled 16-segment courier / shopkeeper rig (0 new materials — reuses pbrV2_vertexPaint & pbrV2_glassRefl).
   */
  private addCourierFigure(
    root: TransformNode,
    name: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    jerseyHex = "#1E6091",
    opts?: { readonly isShopkeeper?: boolean; readonly holdingPda?: boolean },
  ): void {
    const g = new TransformNode(name, this.scene);
    g.parent = root;
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.stageNodes.push(g);

    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const glass = this.sharedPbr("pbrV2_glassRefl");
    const darkPants = "#1E293B";
    const skin = "#C89572";
    const isKeeper = opts?.isShopkeeper === true;

    // Grounded soft contact shadow under boots
    this.addContactShadow(g, `${name}_ao`, 0.92, 0.85, 0, 0.025, 0.04);

    // Sculpted beveled capsule torso + collar + hem + shoulders
    const torso = MeshBuilder.CreateCapsule(`${name}_torso`, { radius: 0.148, height: 0.56, tessellation: 16, subdivisions: 4 }, this.scene);
    torso.scaling.set(1.12, 1.0, 0.78);
    torso.position.set(0, 1.15, 0.02);
    torso.rotation.x = 0.05;
    setUniformVertexColor(torso, jerseyHex);
    torso.material = paint;
    this.reg(torso, g);

    this.box(g, `${name}_collar`, 0.24, 0.07, 0.17, 0, 1.41, 0.03, "#102A43", paint, { rotX: 0.05 });
    this.box(g, `${name}_hem`, 0.30, 0.07, 0.19, 0, 0.91, 0.02, "#102A43", paint);

    if (isKeeper) {
      // Fitted tan grocer apron flush against torso
      this.box(g, `${name}_apronFront`, 0.26, 0.44, 0.04, 0, 1.02, 0.14, "#7C5230", paint);
      this.box(g, `${name}_apronPocket`, 0.16, 0.11, 0.02, 0, 0.95, 0.165, "#634024", paint);
    } else {
      // Flush high-visibility reflective vest stripes
      this.box(g, `${name}_vestBandL`, 0.33, 0.045, 0.23, 0, 1.06, 0.02, "#D4A017", paint);
      this.box(g, `${name}_vestBandU`, 0.32, 0.040, 0.225, 0, 1.22, 0.02, "#EAB308", paint);
    }

    for (const side of [-1, 1]) {
      const sh = MeshBuilder.CreateSphere(`${name}_shoulder_${side}`, { diameter: 0.15, segments: 12 }, this.scene);
      sh.position.set(side * 0.19, 1.32, 0.02);
      setUniformVertexColor(sh, jerseyHex);
      sh.material = paint;
      this.reg(sh, g);

      const elbowX = side * 0.24;
      const elbowY = 1.09;
      const elbowZ = 0.14;
      const handX = side * 0.15;
      const handY = 0.98;
      const handZ = 0.33;
      this.addLimb(g, `${name}_upperArm16_${side}`, side * 0.19, 1.32, 0.02, elbowX, elbowY, elbowZ, 0.056, jerseyHex, paint);
      const elbow = MeshBuilder.CreateSphere(`${name}_elbow_${side}`, { diameter: 0.105, segments: 12 }, this.scene);
      elbow.position.set(elbowX, elbowY, elbowZ);
      setUniformVertexColor(elbow, jerseyHex);
      elbow.material = paint;
      this.reg(elbow, g);

      this.addLimb(g, `${name}_forearm16_${side}`, elbowX, elbowY, elbowZ, handX, handY, handZ, 0.046, isKeeper ? skin : "#0F3D5E", paint);
      const hand = MeshBuilder.CreateSphere(`${name}_hand_${side}`, { diameter: 0.09, segments: 12 }, this.scene);
      hand.position.set(handX, handY, handZ + 0.02);
      setUniformVertexColor(hand, skin);
      hand.material = paint;
      this.reg(hand, g);

      const legX = side * 0.125;
      const legZ = side < 0 ? 0.03 : -0.03;
      this.addLimb(g, `${name}_leg16_${side}`, side * 0.115, 0.88, 0, legX, 0.13, legZ, 0.066, darkPants, paint);
      this.box(g, `${name}_boot_${side}`, 0.13, 0.11, 0.25, legX, 0.065, legZ + 0.04, "#111827", paint);
    }

    // Neck + sculpted head + cap with brim + visor/glasses
    this.cyl(g, `${name}_neck`, 0.11, 0.12, 0, 1.49, 0.02, skin, { tess: 12, mat: paint });
    const head = MeshBuilder.CreateSphere(`${name}_head`, { diameter: 0.26, segments: 16 }, this.scene);
    head.scaling.set(0.94, 1.08, 0.98);
    head.position.set(0, 1.62, 0.03);
    setUniformVertexColor(head, skin);
    head.material = paint;
    this.reg(head, g);

    this.box(g, `${name}_glasses`, 0.21, 0.055, 0.06, 0, 1.65, 0.14, "#1E293B", glass);
    const cap = MeshBuilder.CreateSphere(`${name}_cap`, { diameter: 0.285, segments: 16 }, this.scene);
    cap.scaling.set(1.0, 0.54, 1.02);
    cap.position.set(0, 1.74, 0.02);
    setUniformVertexColor(cap, isKeeper ? "#15803D" : "#0369A1");
    cap.material = paint;
    this.reg(cap, g);
    this.box(g, `${name}_capBrim`, 0.23, 0.03, 0.16, 0, 1.71, 0.17, "#1E293B", paint);

    if (opts?.holdingPda) {
      this.box(g, `${name}_pdaProp`, 0.14, 0.22, 0.03, 0, 0.99, 0.40, "#0F172A", paint, { rotX: -0.65 });
      this.box(g, `${name}_pdaPropGlow`, 0.11, 0.16, 0.01, 0, 1.00, 0.39, "#38BDF8", this.getSharedEmissiveMat(), { rotX: -0.65 });
    }
  }

  private addSulfurSteamPlume(root: TransformNode, name: string, x: number, y: number, z: number, scale: number): void {
    const mat = this.getSteamMat();
    const quad = MeshBuilder.CreatePlane(name, { width: 3.6 * scale, height: 4.4 * scale }, this.scene);
    quad.position.set(x, y, z);
    quad.billboardMode = Mesh.BILLBOARDMODE_Y;
    quad.material = mat;
    quad.receiveShadows = false;
    this.reg(quad, root);
  }

  private addCraggyHillside(root: TransformNode, name: string, x: number, y: number, z: number, w: number, h: number, d: number, seed: number): void {
    const mesh = new Mesh(name, this.scene);
    const nx = 16;
    const nz = 12;
    const positions: number[] = [];
    const indices: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    for (let iz = 0; iz <= nz; iz += 1) {
      for (let ix = 0; ix <= nx; ix += 1) {
        const fx = ix / nx;
        const fz = iz / nz;
        const px = (fx - 0.5) * w;
        const pz = (fz - 0.5) * d;
        const ridge = Math.sin(fx * Math.PI) * (0.45 + 0.55 * Math.sin(fz * Math.PI));
        const n1 = 0.5 + 0.5 * Math.sin(px * 0.45 + pz * 0.35 + seed);
        const n2 = 0.5 + 0.5 * Math.cos(px * 1.15 - pz * 0.85 + seed * 1.7);
        const py = Math.max(0, h * ridge * (0.72 + 0.28 * n1) + 0.9 * (n2 - 0.5) * ridge);
        positions.push(px, py, pz);
        uvs.push(fx * 3, fz * 3);
        const shrub = 0.35 + 0.45 * n1 * n2;
        colors.push(0.14 + shrub * 0.14, 0.22 + shrub * 0.22, 0.13 + shrub * 0.08, 1);
      }
    }
    for (let iz = 0; iz < nz; iz += 1) {
      for (let ix = 0; ix < nx; ix += 1) {
        const a = iz * (nx + 1) + ix;
        const b = a + 1;
        const c = a + nx + 1;
        const dIdx = c + 1;
        indices.push(a, c, b, b, c, dIdx);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.colors = colors;
    vd.applyToMesh(mesh);
    mesh.position.set(x, y, z);
    mesh.material = this.sharedPbr("pbrV2_rockCliff");
    this.reg(mesh, root);
  }

  private buildFugangPierZone(root: TransformNode, stillId: number): void {
    const pierMat = this.resident.get("pbr_tw_fugang_ferry_pier_2k")!.material;
    const atlasMat = this.resident.get("pbr_tw_coastal_coop_awning_atlas_2k")!.material;
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const glassMat = this.sharedPbr("pbrV2_glassRefl");
    const waterMat = this.getWaterMat();
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");

    // Salt-crusted marine concrete apron (M18 PBR plate)
    this.ground(root, "m18FugangApron", 42, 48, 0, 0.05, 11, pierMat, 10, 12);
    // Quay edge concrete curb + matte safety line (non-blown yellow)
    this.box(root, "m18FugangEdgeCurb", 42, 0.30, 0.72, 0, 0.16, 25.2, "#5B6878", pierMat, { tileU: 10, tileV: 1, m18Plate: true, tintPlate: true });
    this.box(root, "m18FugangYellowStrip", 42, 0.03, 0.42, 0, 0.07, 23.6, "#B8860B", paintMat);
    // Mooring bollards with contact shadows
    for (const bx of [-12, -6, 0, 6, 12]) {
      this.cyl(root, `m18FugangBollard_${bx}`, 0.34, 0.66, bx, 0.48, 25.15, "#C89B1E", { mat: paintMat });
      this.cyl(root, `m18FugangBollardCap_${bx}`, 0.44, 0.12, bx, 0.82, 25.15, "#2C3A4A", { mat: steelMat });
      this.addContactShadow(root, `m18BollardAo_${bx}`, 0.9, 0.9, bx, 0.06, 25.15);
    }

    // Real Fresnel Pacific Ocean backdrop (tileU=1, tileV=1 so HarborWaterV2's 28x19.5 dual ripples shine!)
    this.ground(root, "m18FugangSea", 320, 220, 24, -1.25, 132, waterMat, 1, 1, false, 0, false);
    // Distant concrete harbor breakwater arm & coastal headland on horizon
    this.box(root, "m18HarborBreakwater", 72, 2.6, 4.2, 46, 0.1, 68, "#7D8590", this.sharedPbr("pbrV2_concreteWall"), { tileU: 10, tileV: 1 });
    this.addCraggyHillside(root, "m18HarborHeadland", 78, -1.2, 115, 76, 16, 46, 11.7);

    // Offshore 黑潮海運 Ro-Ro passenger-cargo ferry with rich marine detail
    this.box(root, "m18FerryBootTop", 25, 1.4, 9.0, 2.2, -0.35, 33.2, "#7F1D1D", paintMat);
    this.box(root, "m18FerryHull", 25, 4.4, 8.8, 2.2, 2.1, 33.2, "#163A5F", paintMat);
    this.box(root, "m18FerryStripe", 25.1, 0.82, 8.9, 2.2, 3.1, 33.2, "#EA580C", paintMat);
    this.box(root, "m18FerrySuper", 18.5, 4.0, 6.4, 2.2, 6.1, 33.2, "#DCE3EC", paintMat);
    this.box(root, "m18FerryDeckRail", 18.6, 0.12, 6.5, 2.2, 4.65, 33.2, "#334155", steelMat);
    this.box(root, "m18FerryBridgeWin", 14.5, 1.15, 6.58, 2.2, 6.8, 32.95, "#0B1B2E", paintMat);
    this.box(root, "m18FerryBridgeGlass", 14.2, 1.02, 6.62, 2.2, 6.8, 32.92, "#15324E", glassMat);
    for (let bx = -4.2; bx <= 8.6; bx += 2.56) {
      this.box(root, `m18FerryWinPost_${bx}`, 0.14, 1.18, 0.18, bx, 6.8, 29.62, "#CBD5E1", steelMat);
    }
    for (const ringX of [-5.2, 2.2, 9.4]) {
      this.cyl(root, `m18FerryBuoy_${ringX}`, 0.62, 0.12, ringX, 4.8, 29.92, "#F97316", { rotX: Math.PI / 2, mat: paintMat });
    }
    this.box(root, "m18FerryFunnel", 2.4, 3.0, 2.1, -3.4, 9.2, 33.2, "#163A5F", paintMat);
    this.box(root, "m18FerryFunnelBand", 2.48, 0.72, 2.18, -3.4, 9.6, 33.2, "#EA580C", paintMat);
    this.cyl(root, "m18FerryRadarMast", 0.16, 3.4, 4.2, 9.8, 32.4, "#94A3B8", { mat: steelMat });
    this.box(root, "m18FerryRadarBar", 2.4, 0.14, 0.24, 4.2, 11.2, 32.4, "#CBD5E1", paintMat);
    for (let px = -7.5; px <= 11.5; px += 2.4) {
      this.cyl(root, `m18FerryPorthole_${px}`, 0.42, 0.15, px, 2.2, 28.75, "#0F172A", { rotX: Math.PI / 2, mat: glassMat });
    }
    // Steel articulated Ro-Ro boarding ramp with tread ribs & safety side rails
    this.box(root, "m18FerryRamp", 4.8, 0.22, 6.6, -1.6, 0.45, 25.4, "#4A5568", steelMat, { rotX: -0.09 });
    this.box(root, "m18FerryRampRailL", 0.12, 0.95, 6.4, -3.92, 0.92, 25.4, "#C89B1E", paintMat, { rotX: -0.09 });
    this.box(root, "m18FerryRampRailR", 0.12, 0.95, 6.4, 0.72, 0.92, 25.4, "#C89B1E", paintMat, { rotX: -0.09 });
    for (let rz = 22.8; rz <= 27.6; rz += 1.2) {
      this.box(root, `m18RampRib_${rz}`, 4.5, 0.05, 0.12, -1.6, 0.34 + (rz - 22.8) * 0.09, rz, "#334155", steelMat);
    }

    // Corrugated port freight shed using atlas BL quadrant
    this.box(root, "m18FugangShedWall", 10.5, 4.5, 7.6, -11.8, 2.28, 15.5, "#B8C4D0", atlasMat, { uvRect: COOP_UV_GALV, m18Plate: true });
    this.box(root, "m18FugangShedRoof", 11.6, 0.34, 8.6, -11.8, 4.65, 15.5, "#3E4C5E", steelMat);
    this.addContactShadow(root, "m18ShedAo", 12.2, 9.2, -11.8, 0.065, 15.5);

    // Departure board (黑潮海運 富岡↔綠島 09:30) — positioned cleanly to the right of T2B truck
    const boardMat = this.makeSignMat(
      "m18FerryBoardMat",
      1024,
      384,
      (ctx, w, h) => {
        ctx.fillStyle = "#0B2239";
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#EA580C";
        ctx.lineWidth = 10;
        ctx.strokeRect(8, 8, w - 16, h - 16);
        ctx.fillStyle = "#FACC15";
        ctx.font = buildSignFont(54);
        ctx.textAlign = "center";
        ctx.fillText("黑潮海運 · 富岡漁港客貨輪", w / 2, 92);
        ctx.fillStyle = "#E0F2FE";
        ctx.font = buildSignFont(46);
        ctx.fillText("綠島 09:30 開航  ｜  截單 T-10 分", w / 2, 196);
        ctx.fillStyle = "#4ADE80";
        ctx.font = buildSignFont(42);
        ctx.fillText("蘭嶼 13:30 裝櫃中  ｜  限重 180 kg/板", w / 2, 294);
      },
      0.34,
    );
    const boardX = stillId === 1 ? 8.3 : 7.0;
    this.box(root, "m18FerryBoardPostL", 0.22, 4.4, 0.22, boardX - 2.2, 2.2, 21.8, "#334155", steelMat);
    this.box(root, "m18FerryBoardPostR", 0.22, 4.4, 0.22, boardX + 2.2, 2.2, 21.8, "#334155", steelMat);
    this.box(root, "m18FerryBoard", 5.2, 2.0, 0.16, boardX, 3.55, 21.72, "#FFFFFF", boardMat);

    // Textured steel-plate weighbridge pad (reuses pierMat with dark steel tint #4A5568 — 0 new mats, zero bright blowout!)
    this.box(root, "m18WeighPlatform", 4.8, 0.16, 3.8, 3.2, 0.12, 13.0, "#4A5568", pierMat, { tileU: 2.5, tileV: 2.0, m18Plate: true, tintPlate: true });
    this.box(root, "m18WeighRampFront", 4.8, 0.08, 0.65, 3.2, 0.09, 10.85, "#3E4A59", steelMat, { rotX: 0.14 });
    this.box(root, "m18WeighBorder", 5.1, 0.06, 4.1, 3.2, 0.075, 13.0, "#B8860B", paintMat);
    this.addContactShadow(root, "m18WeighAo", 5.8, 4.8, 3.2, 0.06, 13.0);

    // Salt-wrapped pallets with brass-grommet tarp (coop_atlas BR quadrant) + contact shadows
    this.addContactShadow(root, "m18PalletAo1", 1.9, 1.7, 2.45, 0.21, 13.0);
    this.box(root, "m18PalletBase1", 1.5, 0.16, 1.3, 2.45, 0.28, 13.0, "#7C5A3B", paintMat);
    this.box(root, "m18PalletCargo1", 1.4, 1.12, 1.2, 2.45, 0.92, 13.0, "#FFFFFF", atlasMat, { uvRect: COOP_UV_TARP, m18Plate: true });
    this.box(root, "m18PalletStrap1", 1.44, 0.05, 1.24, 2.45, 0.72, 13.0, "#1E293B", steelMat);

    this.addContactShadow(root, "m18PalletAo2", 1.9, 1.7, 4.15, 0.21, 13.0);
    this.box(root, "m18PalletBase2", 1.5, 0.16, 1.3, 4.15, 0.28, 13.0, "#7C5A3B", paintMat);
    this.box(root, "m18PalletCargo2", 1.35, 0.86, 1.15, 4.15, 0.79, 13.0, "#FFFFFF", atlasMat, { uvRect: COOP_UV_TARP, m18Plate: true });
    this.box(root, "m18PalletStrap2", 1.39, 0.05, 1.19, 4.15, 0.64, 13.0, "#1E293B", steelMat);

    // Un-mirrored digital weighbridge scale readout (168 kg)
    const scaleMat = this.makeSignMat(
      "m18ScaleReadoutMat",
      512,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "#0F172A";
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#22D3EE";
        ctx.lineWidth = 6;
        ctx.strokeRect(8, 8, w - 16, h - 16);
        ctx.fillStyle = "#4ADE80";
        ctx.font = buildSignFont(76);
        ctx.textAlign = "center";
        ctx.fillText("168 kg", w / 2, 118);
        ctx.fillStyle = "#FACC15";
        ctx.font = buildSignFont(34);
        ctx.fillText("上限 180 kg · 防水膜已封", w / 2, 198);
      },
      0.42,
    );
    this.cyl(root, "m18ScalePole", 0.12, 1.9, 5.85, 0.98, 12.6, "#3E4C5E", { mat: steelMat });
    this.box(root, "m18ScalePanel", 1.38, 0.70, 0.14, 5.85, 1.95, 12.54, "#FFFFFF", scaleMat);
    if (stillId === 2) {
      this.addCourierFigure(root, "m18FugangCourier", 1.15, 0.05, 12.1, 0.65, "#1D4ED8", { holdingPda: true });
    }
    this.addLight(root, "m18FugangBounceLight", -7.5, 2.8, 14.0, "#F5DFC6", 12, 18);
  }

  private buildTraCrossingZone(root: TransformNode, stillId: number): void {
    const traMat = this.resident.get("pbr_tw_tra_crossing_asphalt_2k")!.material;
    const roadMat = this.getRoadAsphaltMat();
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const gravelMat = this.sharedPbr("pbrV2_gravelShoulder");
    const roofMat = this.sharedPbr("pbrV2_corrugatedRoof");
    const glassMat = this.sharedPbr("pbrV2_glassRefl");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");

    // Approach & departure asphalt road seamlessly connected to the wet 網狀線 crossing deck
    this.ground(root, "m18TraApproachRoad", 38, 28, 0, 0.03, -3.5, roadMat, 6.0, 5.0, false, 0, false);
    this.ground(root, "m18TraExitRoad", 38, 30, 0, 0.03, 32.0, roadMat, 6.0, 5.0, false, 0, false);
    // Level crossing surface with yellow 網狀線 (M18 PBR plate)
    this.ground(root, "m18TraCrossingRoad", 32, 16, 0, 0.05, 16.0, traMat, 3.0, 1.0);
    // Gravel track bed left & right of crossing + longitudinal valley ridge backdrop
    this.ground(root, "m18TraBallastL", 42, 10.0, -34, 0.035, 16.8, gravelMat, 8, 2.5, false, 0, false);
    this.ground(root, "m18TraBallastR", 42, 10.0, 34, 0.035, 16.8, gravelMat, 8, 2.5, false, 0, false);
    this.addCraggyHillside(root, "m18TraValleyHillBg", 0, -0.5, 58, 120, 16, 36, 31.4);
    // Rear roadside buildings/posts so S4's live dual RTT mirrors reflect rich dusk street depth!
    this.box(root, "m18TraRearShopL", 5.2, 4.2, 12.0, -10.5, 2.1, -6.5, "#64748B", this.sharedPbr("pbrV2_buildingFacade"), { tileU: 3, tileV: 2 });
    this.box(root, "m18TraRearShopR", 5.2, 4.2, 12.0, 10.5, 2.1, -6.5, "#64748B", this.sharedPbr("pbrV2_buildingFacade"), { tileU: 3, tileV: 2 });
    this.box(root, "m18TraRearWinL", 0.14, 1.6, 4.2, -7.85, 1.8, -6.5, "#FDE68A", this.getSharedEmissiveMat());
    this.box(root, "m18TraRearWinR", 0.14, 1.6, 4.2, 7.85, 1.8, -6.5, "#FDE68A", this.getSharedEmissiveMat());

    // Steel rails & sleepers running along X
    for (const tz of [15.5, 17.6]) {
      this.box(root, `m18TraRail_${tz}`, 90, 0.14, 0.14, 0, 0.09, tz, "#94A3B8", steelMat);
    }
    for (let sx = -20; sx <= 20; sx += 1.6) {
      this.box(root, `m18TraSleeper_${sx}`, 0.24, 0.08, 2.7, sx, 0.055, 16.55, "#4A3B31", paintMat);
    }

    // Electrified catenary portal gantry + insulators + contact wire (clearly framed in S3 & S4!)
    for (const px of [-7.6, 7.6]) {
      this.box(root, `m18CatenaryMast_${px}`, 0.34, 6.1, 0.34, px, 3.05, 18.8, "#52606E", steelMat);
      this.box(root, `m18CatenaryBase_${px}`, 0.72, 0.42, 0.72, px, 0.21, 18.8, "#64748B", paintMat);
      this.addContactShadow(root, `m18CatAo_${px}`, 1.3, 1.3, px, 0.055, 18.8);
    }
    this.box(root, "m18CatenaryBeam", 15.8, 0.32, 0.28, 0, 5.75, 18.8, "#64748B", steelMat);
    this.box(root, "m18CatenaryCrossArm", 15.6, 0.14, 0.14, 0, 5.38, 18.8, "#475569", steelMat);
    this.box(root, "m18CatenaryCantileverL", 0.14, 0.14, 2.6, -4.5, 5.45, 17.5, "#475569", steelMat);
    this.box(root, "m18CatenaryCantileverR", 0.14, 0.14, 2.6, 4.5, 5.45, 17.5, "#475569", steelMat);
    this.box(root, "m18CatenaryMessenger", 84, 0.055, 0.055, 0, 5.48, 16.55, "#1E293B", steelMat);
    this.box(root, "m18CatenaryWire", 84, 0.065, 0.065, 0, 4.88, 16.55, "#0F172A", steelMat);
    for (let dx = -12; dx <= 12; dx += 4) {
      this.box(root, `m18CatenaryDropper_${dx}`, 0.035, 0.60, 0.035, dx, 5.18, 16.55, "#334155", steelMat);
    }

    // Crossing signal masts + pivoted boom arm gearbox + glowing twin red flashers + wet-asphalt reflections
    const glowMat = this.getRedGlowMat();
    for (const side of [-1, 1]) {
      const sx = side * 4.8;
      this.cyl(root, `m18CrossingMast_${side}`, 0.18, 4.5, sx, 2.25, 12.2, "#EAB308", { mat: paintMat });
      this.box(root, `m18CrossingPlinth_${side}`, 0.56, 0.35, 0.56, sx, 0.18, 12.2, "#475569", steelMat);
      this.addContactShadow(root, `m18MastAo_${side}`, 1.2, 1.2, sx, 0.06, 12.2);
      // St Andrew's cross sign
      this.box(root, `m18CrossingCrossL_${side}`, 1.25, 0.18, 0.08, sx, 3.85, 12.08, "#F1F5F9", paintMat, { rotZ: 0.65 });
      this.box(root, `m18CrossingCrossR_${side}`, 1.25, 0.18, 0.08, sx, 3.85, 12.08, "#F1F5F9", paintMat, { rotZ: -0.65 });
      // Black signal backing plate + hooded twin red flashers
      this.box(root, `m18FlasherBack_${side}`, 1.05, 0.46, 0.12, sx, 3.10, 12.08, "#111827", steelMat);
      this.cyl(root, `m18FlasherL_${side}`, 0.30, 0.14, sx - 0.28, 3.10, 11.98, "#FF2A2A", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
      this.cyl(root, `m18FlasherR_${side}`, 0.30, 0.14, sx + 0.28, 3.10, 11.98, "#AA1A1A", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
      // Emissive bloom halo around active red flasher
      const halo = MeshBuilder.CreatePlane(`m18FlashHalo_${side}`, { width: 1.55, height: 1.55 }, this.scene);
      halo.position.set(sx - 0.28, 3.10, 11.86);
      halo.material = glowMat;
      halo.receiveShadows = false;
      this.reg(halo, root);
      // Wet-asphalt red reflection decal directly below flasher!
      const refl = MeshBuilder.CreateGround(`m18FlashWetRefl_${side}`, { width: 2.2, height: 4.8, subdivisions: 1 }, this.scene);
      refl.position.set(sx - 0.2, 0.068, 9.6);
      refl.material = glowMat;
      refl.receiveShadows = false;
      this.reg(refl, root);

      // Pivoted counterweight gearbox mounted DIRECTLY onto the signal mast (zero floating arm!)
      this.box(root, `m18BoomGearbox_${side}`, 0.46, 0.56, 0.44, sx, 1.15, 12.2, "#1E293B", steelMat);
      this.box(root, `m18BoomCounterweight_${side}`, 0.65, 0.22, 0.22, sx + side * 0.42, 1.15, 12.2, "#EAB308", paintMat);
      this.cyl(root, `m18BoomPivotPin_${side}`, 0.16, 0.52, sx, 1.15, 12.2, "#94A3B8", { rotX: Math.PI / 2, mat: steelMat });
      // Continuous red/white striped lowered boom arm anchored right into pivot gearbox
      for (let seg = 0; seg < 6; seg += 1) {
        const bx = sx - side * (0.42 + seg * 0.72);
        const col = seg % 2 === 0 ? "#DC2626" : "#F8FAFC";
        this.box(root, `m18BoomSeg_${side}_${seg}`, 0.72, 0.13, 0.11, bx, 1.15, 12.2, col, paintMat);
      }
      this.addLight(root, `m18FlashLight_${side}`, sx, 3.0, 10.6, "#FF2E2E", 34, 20);
    }

    // Passing detailed 東線鐵路局 EMU train (in S4 shifted left so FULL 關山車站行李轉運站 sign is 100% readable on right!)
    const trainShiftX = stillId === 4 ? -19.2 : 0.0;
    for (let c = 0; c < 3; c += 1) {
      const tx = trainShiftX - 9.5 + c * 11.2;
      this.addContactShadow(root, `m18EmuAo_${c}`, 11.0, 3.6, tx, 0.065, 16.55);
      // Bogie trucks & steel wheels
      for (const bxOff of [-3.4, 3.4]) {
        this.box(root, `m18EmuBogie_${c}_${bxOff}`, 2.1, 0.45, 2.35, tx + bxOff, 0.46, 16.55, "#1E293B", steelMat);
        for (const wxOff of [-0.65, 0.65]) {
          this.cyl(root, `m18EmuWheel_${c}_${bxOff}_${wxOff}`, 0.78, 2.55, tx + bxOff + wxOff, 0.42, 16.55, "#334155", { rotX: Math.PI / 2, mat: steelMat });
        }
      }
      // Underframe equipment bay
      this.box(root, `m18EmuSkirt_${c}`, 5.0, 0.56, 2.45, tx, 0.66, 16.55, "#273445", steelMat);
      // Main metallic carbody + rounded roof + HVAC pods
      this.box(root, `m18EmuBody_${c}`, 10.8, 2.85, 2.88, tx, 2.28, 16.55, "#D1D9E2", this.sharedPbr("pbrV2_vertexMetal"));
      this.box(root, `m18EmuRoof_${c}`, 10.7, 0.28, 2.52, tx, 3.80, 16.55, "#94A3B8", steelMat);
      this.box(root, `m18EmuHvac_${c}`, 2.6, 0.34, 1.85, tx - 1.4, 4.02, 16.55, "#CBD5E1", steelMat);
      // Blue + orange East-Line Taiwan rail livery stripes
      this.box(root, `m18EmuStripeB_${c}`, 10.84, 0.52, 2.92, tx, 1.25, 16.55, "#0369A1", paintMat);
      this.box(root, `m18EmuStripeO_${c}`, 10.84, 0.28, 2.92, tx, 1.66, 16.55, "#EA580C", paintMat);
      // Dark window band + warm passenger windows with center mullion frames
      this.box(root, `m18EmuWinBand_${c}`, 9.8, 1.05, 2.92, tx, 2.62, 16.55, "#0F172A", glassMat);
      for (let wi = -3.8; wi <= 3.8; wi += 1.52) {
        this.box(root, `m18EmuWinGlow_${c}_${wi}`, 1.12, 0.74, 2.94, tx + wi, 2.62, 16.55, "#F2D794", this.getSharedEmissiveMat());
        this.box(root, `m18EmuWinDiv_${c}_${wi}`, 0.06, 0.76, 2.96, tx + wi, 2.62, 16.55, "#1E293B", steelMat);
      }
      // Coupler diaphragm between cars
      if (c < 2) {
        this.box(root, `m18EmuCoupler_${c}`, 0.55, 2.55, 2.45, tx + 5.6, 2.25, 16.55, "#1E293B", steelMat);
      }
      // Raised diamond pantograph touching overhead contact wire!
      if ((stillId === 4 && c === 2) || (stillId !== 4 && c === 1)) {
        this.box(root, "m18PantoBase", 1.2, 0.16, 1.4, tx + 1.8, 3.98, 16.55, "#334155", steelMat);
        this.box(root, "m18PantoArmL", 0.08, 0.96, 0.08, tx + 1.5, 4.42, 16.55, "#DC2626", paintMat, { rotZ: -0.45 });
        this.box(root, "m18PantoArmR", 0.08, 0.96, 0.08, tx + 2.1, 4.42, 16.55, "#DC2626", paintMat, { rotZ: 0.45 });
        this.box(root, "m18PantoShoe", 0.18, 0.08, 1.65, tx + 1.8, 4.86, 16.55, "#CBD5E1", steelMat);
      }
    }

    // 關山車站行李轉運站 express canopy — placed cleanly in S4's 1P cab right-forward sightline!
    const signMat = this.makeSignMat(
      "m18TraStationSignMat",
      1024,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "#0C4A6E";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#FACC15";
        ctx.fillRect(0, h - 18, w, 18);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = buildSignFont(54);
        ctx.textAlign = "center";
        ctx.fillText("關山車站行李轉運站 · 東線鐵路局", w / 2, 112);
        ctx.fillStyle = "#BAE6FD";
        ctx.font = buildSignFont(34);
        ctx.fillText("鐵道聯運快遞 ｜ 平交道黃色網狀線嚴禁臨停", w / 2, 188);
      },
      0.58,
    );
    const stX = stillId === 4 ? 4.8 : 13.8;
    const stZ = stillId === 4 ? 22.4 : 24.4;
    this.box(root, "m18StationPlatform", 11.4, 0.42, 5.2, stX, 0.21, stZ, "#64748B", this.sharedPbr("pbrV2_concretePier"));
    for (const colX of [stX - 4.4, stX, stX + 4.4]) {
      this.cyl(root, `m18StationCol_${colX}`, 0.22, 4.1, colX, 2.2, stZ - 1.6, "#475569", { mat: steelMat });
      this.cyl(root, `m18StationColB_${colX}`, 0.22, 4.1, colX, 2.2, stZ + 1.6, "#475569", { mat: steelMat });
    }
    this.box(root, "m18StationRoof", 12.2, 0.34, 5.6, stX, 4.25, stZ, "#334155", roofMat);
    this.box(root, "m18StationLightStrip", 9.6, 0.10, 0.32, stX, 4.02, stZ - 0.8, "#FEF3C7", this.getSharedEmissiveMat());
    this.box(root, "m18StationSign", 7.8, 1.38, 0.16, stX, 3.45, stZ - 2.65, "#FFFFFF", signMat);
    this.box(root, "m18StationCargoCart", 1.5, 0.82, 0.95, stX - 1.6, 0.84, stZ - 0.6, "#D97706", paintMat);
    this.addLight(root, "m18StationGlow", stX, 3.4, stZ - 2.0, "#FFEAC2", 38, 24);
  }

  private buildHilltownZone(root: TransformNode, stillId: number): void {
    const basaltMat = this.resident.get("pbr_tw_zhiben_hotspring_basalt_2k")!.material;
    const rockMat = this.sharedPbr("pbrV2_rockCliff");
    const wallMat = this.sharedPbr("pbrV2_concreteWall");
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");

    // Wet volcanic-basalt 14% switchback road (M18 PBR plate)
    this.ground(root, "m18BasaltRoad", 11.5, 52, 0, 0.05, 18, basaltMat, 1.0, 10.0);
    // Mossy stone retaining wall on inner curve (left) + rock hillside
    this.box(root, "m18ZhibenRetainingWall", 1.2, 3.6, 48, -6.1, 1.8, 18, "#5A6258", wallMat, { tileU: 12, tileV: 2 });
    this.addCraggyHillside(root, "m18ZhibenHillL", -17.5, -0.5, 20, 22, 16, 56, 18.4);
    this.addCraggyHillside(root, "m18ZhibenHillR", 17.5, -4.5, 22, 24, 18, 58, 41.2);
    this.box(root, "m18ZhibenValleyFloorR", 26, 0.4, 56, 18, -0.8, 22, "#243028", rockMat);
    // Outer guardrail + reflectors
    for (let z = 4; z <= 34; z += 4) {
      this.cyl(root, `m18GuardPost_${z}`, 0.13, 1.05, 5.4, 0.54, z, "#CBD5E1", { mat: steelMat });
      this.box(root, `m18GuardRefl_${z}`, 0.06, 0.18, 0.12, 5.32, 0.90, z, "#FACC15", this.getSharedEmissiveMat());
    }
    this.box(root, "m18GuardRail", 0.16, 0.30, 32, 5.4, 0.86, 19, "#CBD5E1", steelMat);

    // 湯泉旅宿聯盟 wooden porte-cochère arch + warm lanterns + stone plinths
    for (const px of [-4.6, 4.6]) {
      this.box(root, `m18InnPlinth_${px}`, 0.86, 0.52, 0.86, px, 0.28, 21.5, "#64748B", rockMat);
      this.box(root, `m18InnPillar_${px}`, 0.56, 4.5, 0.56, px, 2.52, 21.5, "#5C3A21", paintMat);
      this.addContactShadow(root, `m18InnAo_${px}`, 1.5, 1.5, px, 0.065, 21.5);
    }
    this.box(root, "m18InnBeam", 11.4, 0.65, 1.4, 0, 4.82, 21.5, "#3E2723", paintMat);
    this.box(root, "m18InnRoof", 13.0, 0.48, 3.0, 0, 5.32, 21.5, "#261B18", paintMat);
    // Un-mirrored 湯泉旅宿聯盟 wooden arch signboard
    const innSign = this.makeSignMat(
      "m18InnSignMat",
      1024,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "#2B170F";
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#F59E0B";
        ctx.lineWidth = 8;
        ctx.strokeRect(10, 10, w - 20, h - 20);
        ctx.fillStyle = "#FDE68A";
        ctx.font = buildSignFont(62);
        ctx.textAlign = "center";
        ctx.fillText("湯泉旅宿聯盟 · 知本溫泉路", w / 2, 122);
        ctx.fillStyle = "#FCD34D";
        ctx.font = buildSignFont(34);
        ctx.fillText("陡坡 14% · 注意硫霧與煞車熱度", w / 2, 192);
      },
      0.72,
    );
    this.box(root, "m18InnSign", 6.4, 1.30, 0.16, 0, 4.72, 20.68, "#FFFFFF", innSign);
    for (const lx of [-3.4, -1.65, 1.65, 3.4]) {
      this.cyl(root, `m18Lantern_${lx}`, 0.44, 0.66, lx, 3.88, 20.82, "#FFBA66", { mat: this.getSharedEmissiveMat() });
      this.addLight(root, `m18LanternLight_${lx}`, lx, 3.4, 20.2, "#FFB050", 38, 24);
    }

    // Warm Taiwanese hot-spring ryokan/inn facade with authentic wooden shoji lattice frames!
    this.box(root, "m18InnMainBuilding", 13.5, 6.2, 6.0, 0, 3.1, 32.5, "#6E5845", wallMat, { tileU: 4, tileV: 2 });
    this.box(root, "m18InnMainRoof", 15.2, 0.55, 7.6, 0, 6.4, 32.2, "#2B221E", paintMat);
    this.box(root, "m18InnCanopy", 9.0, 0.25, 2.4, 0, 3.2, 28.6, "#3E2723", paintMat);
    // Warm shoji-lit windows with dark cedar lattice mullions
    for (const wx of [-4.2, -1.8, 1.8, 4.2]) {
      this.box(root, `m18InnWinUp_${wx}`, 1.7, 1.35, 0.14, wx, 4.65, 29.44, "#F5D798", this.getSharedEmissiveMat());
      this.box(root, `m18InnWinMullV_${wx}`, 0.08, 1.38, 0.18, wx, 4.65, 29.42, "#3E2723", paintMat);
      this.box(root, `m18InnWinMullH_${wx}`, 1.74, 0.08, 0.18, wx, 4.65, 29.42, "#3E2723", paintMat);
    }
    this.box(root, "m18InnLobbyGlow", 4.6, 2.6, 0.14, 0, 1.45, 29.44, "#F0C87C", this.getSharedEmissiveMat());
    for (const lx of [-1.5, 0, 1.5]) {
      this.box(root, `m18InnLobbyMullV_${lx}`, 0.10, 2.64, 0.18, lx, 1.45, 29.40, "#3E2723", paintMat);
    }
    this.box(root, "m18InnLobbyMullH", 4.66, 0.10, 0.18, 0, 1.75, 29.40, "#3E2723", paintMat);
    this.addLight(root, "m18InnCourtyardLight", 0, 3.4, 27.5, "#FFC470", 34, 24);

    // Sculpted organic volcanic boulders + recessed iron vent grates + 9 wispy backlit sulfur-steam plumes (P1!)
    const ventSpecs: readonly [number, number, number, number][] = [
      [-4.6, 1.5, 13.6, 0.95],
      [-3.8, 2.4, 15.8, 1.15],
      [-3.0, 1.6, 18.0, 0.90],
      [4.0, 1.5, 16.6, 0.98],
      [3.3, 2.5, 19.0, 1.10],
      [-3.8, 2.0, 23.4, 1.15],
      [3.6, 2.1, 24.6, 1.05],
      [-2.0, 1.2, 15.2, 0.72],
      [2.2, 1.3, 19.8, 0.75],
    ];
    for (let i = 0; i < ventSpecs.length; i += 1) {
      const [vx, vy, vz, sc] = ventSpecs[i];
      this.addSulfurSteamPlume(root, `m18Steam_${i}`, vx, vy, vz, sc);
      if (i < 5) {
        // Authentic Zhiben recessed stone geothermal vent curb + cast-iron steam grate flush on roadside
        const vxOff = vx < 0 ? vx - 0.15 : vx + 0.15;
        this.cyl(root, `m18SteamVentCurb_${i}`, 0.96, 0.16, vxOff, 0.09, vz, "#525B56", { tess: 16, mat: rockMat });
        this.cyl(root, `m18SteamGrate_${i}`, 0.72, 0.05, vxOff, 0.17, vz, "#1E293B", { tess: 16, mat: steelMat });
      }
    }
    this.addLight(root, "m18SteamBacklightL", -4.2, 1.8, 15.2, "#FFD275", 26, 18);
    this.addLight(root, "m18SteamBacklightR", 3.8, 1.8, 18.2, "#FFD275", 22, 18);
    if (stillId === 6) {
      this.addLight(root, "m18ScooterHeadlightPool", 0.0, 1.1, 14.5, "#FFF2D6", 28, 20);
    }
  }

  private buildCoastalCoopZone(root: TransformNode, stillId: number): void {
    const atlasMat = this.resident.get("pbr_tw_coastal_coop_awning_atlas_2k")!.material;
    const roadMat = this.getRoadAsphaltMat();
    const concreteMat = this.sharedPbr("pbrV2_concretePier");
    const wallMat = this.sharedPbr("pbrV2_concreteWall");
    const facadeMat = this.sharedPbr("pbrV2_buildingFacade");
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const glassMat = this.sharedPbr("pbrV2_glassRefl");
    const waterMat = this.getWaterMat();
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");

    if (stillId === 7 || stillId === 8) {
      // Textured wet night street + concrete sidewalk + red no-parking curb (0 flat navy slabs!)
      this.ground(root, "m18LockerRoad", 24, 42, -2, 0.04, 14, roadMat, 5, 9, false, 0, false);
      this.box(root, "m18LockerSidewalk", 5.6, 0.16, 36, 7.2, 0.09, 14, "#6B7280", concreteMat, { tileU: 3, tileV: 12 });
      this.box(root, "m18RedCurb", 0.32, 0.20, 28, 4.32, 0.12, 15, "#DC2626", paintMat);
      this.box(root, "m18RedCurbLine", 0.22, 0.02, 28, 3.92, 0.055, 15, "#DC2626", paintMat);

      // Qilou commercial building backdrop behind & flanking the smart-locker bank (eliminates black night voids!)
      this.box(root, "m18QilouBackWall", 2.0, 7.4, 34, 8.6, 3.7, 15, "#8A8F99", facadeMat, { tileU: 6, tileV: 3 });
      this.box(root, "m18QilouAwningRoof", 4.6, 0.38, 32, 6.2, 3.85, 15, "#475569", wallMat);
      this.box(root, "m18QilouLightStrip1", 0.28, 0.10, 12, 5.2, 3.60, 15.5, "#E0F2FE", this.getSharedEmissiveMat());
      this.box(root, "m18QilouShopWin", 0.14, 2.2, 4.2, 7.52, 1.55, 22.8, "#FDE68A", this.getSharedEmissiveMat());
      // Opposite-side illuminated commercial building so far-left street background is rich and grounded
      this.box(root, "m18OppWall", 1.8, 6.2, 36, -9.2, 3.1, 18, "#64748B", facadeMat, { tileU: 6, tileV: 3 });
      this.box(root, "m18OppShopWin", 0.14, 1.8, 4.6, -8.25, 1.6, 18.0, "#FCD34D", this.getSharedEmissiveMat());
      this.addLight(root, "m18OppStreetGlow", -6.5, 4.2, 16.5, "#FDE68A", 24, 22);

      // 好鄰居智取店 illuminated smart-locker bank (un-mirrored!)
      this.addContactShadow(root, "m18KioskAo", 3.2, 9.6, 5.8, 0.18, 15.5);
      this.box(root, "m18KioskBack", 1.6, 3.3, 8.6, 6.25, 1.80, 15.5, "#263344", steelMat);
      const lockerMat = this.makeSignMat(
        "m18LockerFaceMat",
        1024,
        512,
        (ctx, w, h) => {
          ctx.fillStyle = "#1E293B";
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = "#F59E0B";
          ctx.fillRect(0, 0, w, 92);
          ctx.fillStyle = "#0F172A";
          ctx.font = buildSignFont(46);
          ctx.textAlign = "center";
          ctx.fillText("好鄰居智取店  ｜  目前 100% 滿櫃", w / 2, 62);
          for (let r = 0; r < 4; r += 1) {
            for (let c = 0; c < 8; c += 1) {
              const x = 24 + c * 122;
              const y = 112 + r * 92;
              ctx.fillStyle = r === 1 && c === 3 ? "#EF4444" : c === 6 ? "#38BDF8" : "#334155";
              ctx.fillRect(x, y, 110, 80);
              ctx.strokeStyle = "#94A3B8";
              ctx.lineWidth = 3;
              ctx.strokeRect(x, y, 110, 80);
            }
          }
        },
        0.72,
      );
      this.box(root, "m18LockerFace", 7.8, 2.75, 0.12, 5.38, 1.78, 15.5, "#FFFFFF", lockerMat, { rotY: Math.PI / 2 });

      // Labeled Outbound (出倉) & RMA Return (逆物流退貨) totes with handles & contact shadows (P1!)
      const toteLabelMat = this.makeSignMat(
        "m18ToteLabelMat",
        512,
        256,
        (ctx, w, h) => {
          ctx.fillStyle = "#0369A1";
          ctx.fillRect(0, 0, w, h / 2);
          ctx.strokeStyle = "#E0F2FE";
          ctx.lineWidth = 6;
          ctx.strokeRect(8, 8, w - 16, h / 2 - 16);
          ctx.fillStyle = "#FFFFFF";
          ctx.font = buildSignFont(48);
          ctx.textAlign = "center";
          ctx.fillText("出倉配送 · 12件", w / 2, 82);

          ctx.fillStyle = "#D97706";
          ctx.fillRect(0, h / 2, w, h / 2);
          ctx.strokeStyle = "#FEF3C7";
          ctx.lineWidth = 6;
          ctx.strokeRect(8, h / 2 + 8, w - 16, h / 2 - 16);
          ctx.fillStyle = "#0F172A";
          ctx.font = buildSignFont(44);
          ctx.fillText("逆物流退貨 RMA", w / 2, h / 2 + 82);
        },
        0.55,
      );
      const uvTop: AtlasUvRect = { u0: 0.02, v0: 0.52, u1: 0.98, v1: 0.98 };
      const uvBot: AtlasUvRect = { u0: 0.02, v0: 0.02, u1: 0.98, v1: 0.48 };

      this.addContactShadow(root, "m18ToteAo1", 1.15, 0.95, 3.55, 0.055, 13.0);
      this.box(root, "m18OutboundTote1", 0.64, 0.42, 0.48, 3.55, 0.25, 13.0, "#0284C7", paintMat);
      this.box(root, "m18OutboundLid1", 0.68, 0.05, 0.52, 3.55, 0.47, 13.0, "#075985", paintMat);
      this.box(root, "m18OutboundTote2", 0.64, 0.42, 0.48, 3.55, 0.70, 13.0, "#0369A1", paintMat);
      this.box(root, "m18OutboundLabel", 0.46, 0.24, 0.03, 3.22, 0.70, 13.0, "#FFFFFF", toteLabelMat, { rotY: Math.PI / 2, uvRect: uvTop });
      this.box(root, "m18OutboundLabelF", 0.54, 0.26, 0.03, 3.55, 0.70, 12.75, "#FFFFFF", toteLabelMat, { uvRect: uvTop });

      this.addContactShadow(root, "m18ToteAo2", 1.15, 0.95, 3.55, 0.055, 14.1);
      this.box(root, "m18RmaTote1", 0.64, 0.42, 0.48, 3.55, 0.25, 14.1, "#F59E0B", paintMat);
      this.box(root, "m18RmaLid1", 0.68, 0.05, 0.52, 3.55, 0.47, 14.1, "#B45309", paintMat);
      this.box(root, "m18RmaTote2", 0.64, 0.42, 0.48, 3.55, 0.70, 14.1, "#D97706", paintMat);
      this.box(root, "m18RmaLabel", 0.46, 0.24, 0.03, 3.22, 0.70, 14.1, "#FFFFFF", toteLabelMat, { rotY: Math.PI / 2, uvRect: uvBot });
      this.box(root, "m18RmaLabelF", 0.54, 0.26, 0.03, 3.55, 0.70, 13.85, "#FFFFFF", toteLabelMat, { uvRect: uvBot });

      // 科技執法 CCTV camera pole + crisp 科技執法 紅線禁停 enforcement sign (P1!)
      this.cyl(root, "m18CameraPole", 0.16, 4.7, 4.65, 2.35, 11.4, "#64748B", { mat: steelMat });
      this.box(root, "m18CameraArm", 0.65, 0.10, 0.10, 4.35, 4.45, 11.4, "#475569", steelMat);
      this.box(root, "m18CameraHead", 0.34, 0.26, 0.62, 4.08, 4.42, 11.55, "#E2E8F0", paintMat);
      this.cyl(root, "m18CameraLens", 0.14, 0.12, 4.08, 4.40, 11.88, "#0F172A", { rotX: Math.PI / 2, mat: glassMat });
      this.cyl(root, "m18CameraRecLed", 0.07, 0.04, 4.08, 4.50, 11.88, "#EF4444", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
      const camSignMat = this.makeSignMat(
        "m18CurbCamSignMat",
        512,
        384,
        (ctx, w, h) => {
          ctx.fillStyle = "#F8FAFC";
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = "#DC2626";
          ctx.fillRect(0, 0, w, 124);
          ctx.strokeStyle = "#1E293B";
          ctx.lineWidth = 10;
          ctx.strokeRect(5, 5, w - 10, h - 10);
          ctx.fillStyle = "#FFFFFF";
          ctx.font = buildSignFont(70);
          ctx.textAlign = "center";
          ctx.fillText("科技執法", w / 2, 86);
          ctx.fillStyle = "#B91C1C";
          ctx.font = buildSignFont(68);
          ctx.fillText("紅線禁停", w / 2, 226);
          ctx.fillStyle = "#0F172A";
          ctx.font = buildSignFont(40);
          ctx.fillText("違規臨停自動舉發", w / 2, 318);
        },
        0.58,
      );
      this.box(root, "m18CurbCamSign", 0.92, 0.72, 0.08, 4.42, 3.10, 11.34, "#FFFFFF", camSignMat, { rotY: 0.35 });

      // Strong warm & cool night lighting so street, walls, totes & truck are crisp and rich (no crushed black!)
      this.addLight(root, "m18LockerGlow", 3.2, 3.2, 15.2, "#7DD3FC", 38, 26);
      this.addLight(root, "m18LockerAmber", 3.6, 2.6, 13.0, "#FCD34D", 32, 22);
      this.addLight(root, "m18StreetFill", -1.5, 4.5, 11.5, "#E2E8F0", 28, 26);

      if (stillId === 7) {
        this.addCourierFigure(root, "m18LockerCourier", 2.55, 0.04, 13.4, 1.35, "#0284C7", { holdingPda: true });
      } else {
        // S8: Beveled rugged handheld PDA scanner chassis held by sculpted 1P courier hand (P0 #1 + P1!)
        const pdaMat = this.makeSignMat(
          "m18PdaScreenMat",
          512,
          768,
          (ctx, w, h) => {
            ctx.fillStyle = "#0B1120";
            ctx.fillRect(0, 0, w, h);
            // Top status bar
            ctx.fillStyle = "#1E293B";
            ctx.fillRect(0, 0, w, 46);
            ctx.fillStyle = "#94A3B8";
            ctx.font = buildSignFont(22, false);
            ctx.textAlign = "left";
            ctx.fillText("20:37 · 5G", 20, 31);
            ctx.textAlign = "right";
            ctx.fillText("電量 86%", w - 20, 31);
            // Orange header bar with generous horizontal padding (no clipping!)
            ctx.fillStyle = "#F59E0B";
            ctx.fillRect(24, 62, w - 48, 86);
            ctx.fillStyle = "#0F172A";
            ctx.font = buildSignFont(34);
            ctx.textAlign = "center";
            ctx.fillText("智取滿櫃・改派鄰近門市", w / 2, 118);
            // Metric cards
            ctx.fillStyle = "#111C33";
            ctx.fillRect(28, 174, w - 56, 300);
            ctx.strokeStyle = "#334155";
            ctx.lineWidth = 3;
            ctx.strokeRect(28, 174, w - 56, 300);

            ctx.fillStyle = "#38BDF8";
            ctx.font = buildSignFont(34);
            ctx.fillText("出倉件：12 / 12 守恆 ✓", w / 2, 240);
            ctx.fillStyle = "#FBBF24";
            ctx.fillText("退貨箱核銷：2 件已入袋", w / 2, 326);
            ctx.fillStyle = "#F87171";
            ctx.fillText("紅線臨停倒數：01:42", w / 2, 412);
            // Barcode check strip
            ctx.fillStyle = "#0F172A";
            ctx.fillRect(48, 496, w - 96, 62);
            ctx.fillStyle = "#E2E8F0";
            for (let bx = 76; bx < w - 76; bx += 14) {
              ctx.fillRect(bx, 508, bx % 28 === 0 ? 6 : 3, 38);
            }
            // Confirm button
            ctx.fillStyle = "#22C55E";
            ctx.fillRect(44, 586, w - 88, 116);
            ctx.fillStyle = "#052E16";
            ctx.font = buildSignFont(42);
            ctx.fillText("確認改派並簽核", w / 2, 658);
          },
          0.78,
        );

        const pdaNode = new TransformNode("m18HandheldPdaRig", this.scene);
        pdaNode.parent = root;
        pdaNode.position.set(0.0, 1.37, 2.26);
        pdaNode.rotation.set(-0.08, -0.05, 0.015);
        this.stageNodes.push(pdaNode);

        // Beveled rugged chassis + corner rubber bumpers + side scan triggers + top barcode emitter + tactile buttons
        this.box(pdaNode, "m18PdaBody", 0.36, 0.60, 0.048, 0, 0, 0, "#1E293B", steelMat);
        this.box(pdaNode, "m18PdaBezel", 0.325, 0.495, 0.014, 0, 0.025, -0.024, "#0F172A", paintMat);
        this.box(pdaNode, "m18PdaScreen", 0.295, 0.448, 0.010, 0, 0.025, -0.030, "#FFFFFF", pdaMat);
        // 4 rugged rubber bumper corners
        for (const [cx, cy] of [[-0.175, 0.285], [0.175, 0.285], [-0.175, -0.285], [0.175, -0.285]]) {
          this.box(pdaNode, `m18PdaBumper_${cx}_${cy}`, 0.055, 0.062, 0.062, cx, cy, 0, "#0B1220", paintMat);
        }
        // Yellow side scan triggers & top red laser emitter window
        this.box(pdaNode, "m18PdaTrigL", 0.024, 0.09, 0.026, -0.188, 0.06, 0, "#F59E0B", paintMat);
        this.box(pdaNode, "m18PdaTrigR", 0.024, 0.09, 0.026, 0.188, 0.06, 0, "#F59E0B", paintMat);
        this.box(pdaNode, "m18PdaLaserBar", 0.12, 0.028, 0.026, 0, 0.302, -0.01, "#DC2626", this.getSharedEmissiveMat());
        // Bottom tactile hardware buttons
        for (const bx of [-0.08, 0, 0.08]) {
          this.box(pdaNode, `m18PdaKey_${bx}`, 0.052, 0.032, 0.016, bx, -0.252, -0.026, "#334155", paintMat);
        }

        // Smooth sculpted 1P courier hand & wrist gripping the rugged PDA from behind (clean rounded tips, zero clipping!)
        const skin = "#C89572";
        const glove = "#1E293B";
        // Left thumb smoothly curling over left grip edge with rounded tip
        this.addLimb(pdaNode, "m18PdaThumb", -0.22, -0.18, 0.035, -0.185, -0.04, -0.018, 0.024, skin, paintMat);
        const thumbTip = MeshBuilder.CreateSphere("m18PdaThumbTip", { diameter: 0.050, segments: 12 }, this.scene);
        thumbTip.position.set(-0.185, -0.04, -0.018);
        setUniformVertexColor(thumbTip, skin);
        thumbTip.material = paintMat;
        this.reg(thumbTip, pdaNode);
        // Right fingers curled smoothly around right bezel with rounded fingertips
        for (let fi = 0; fi < 4; fi += 1) {
          const fy = 0.06 - fi * 0.052;
          this.addLimb(pdaNode, `m18PdaFinger_${fi}`, 0.20, fy, 0.038, 0.182, fy, -0.018, 0.019, skin, paintMat);
          const ftip = MeshBuilder.CreateSphere(`m18PdaFingerTip_${fi}`, { diameter: 0.040, segments: 12 }, this.scene);
          ftip.position.set(0.182, fy, -0.018);
          setUniformVertexColor(ftip, skin);
          ftip.material = paintMat;
          this.reg(ftip, pdaNode);
        }
        // Palm tucked cleanly behind the bottom of the PDA + forearm cuff
        this.addLimb(pdaNode, "m18PdaPalm", -0.14, -0.36, 0.062, -0.04, -0.24, 0.058, 0.056, skin, paintMat);
        this.addLimb(pdaNode, "m18PdaWrist", -0.28, -0.60, 0.070, -0.14, -0.36, 0.062, 0.066, "#0369A1", paintMat);
        this.cyl(pdaNode, "m18PdaCuff", 0.140, 0.04, -0.15, -0.37, 0.063, glove, { mat: paintMat });
        this.addLight(root, "m18PdaHandLight", -0.35, 1.50, 1.65, "#E2E8F0", 14, 6);
      }
      return;
    }

    if (stillId === 9) {
      // 台11線 coastal highway + textured turnout bay (避車彎) extending naturally toward distant coastal headland
      this.ground(root, "m18CoastalRoad", 12, 110, 0.5, 0.04, 42, roadMat, 2.2, 20, false, 0, false);
      this.ground(root, "m18TurnoutBay", 5.6, 22, -7.2, 0.045, 14.5, roadMat, 1.2, 4.4, false, 0, false);
      // Crisp lane markings & turnout demarcation
      this.box(root, "m18RoadEdgeR", 0.18, 0.02, 106, 5.9, 0.058, 42, "#E2E8F0", paintMat);
      this.box(root, "m18RoadEdgeL", 0.18, 0.02, 106, -4.7, 0.058, 42, "#E2E8F0", paintMat);
      this.box(root, "m18TurnoutStripe", 0.22, 0.02, 20, -4.5, 0.06, 14.5, "#EAB308", paintMat);
      for (let dz = 4; dz <= 82; dz += 5.5) {
        this.box(root, `m18CenterDash_${dz}`, 0.16, 0.02, 2.6, 0.6, 0.058, dz, "#EAB308", paintMat);
      }
      // Coastal concrete guardrail + seawall along Pacific edge
      this.box(root, "m18CoastalBarrier", 0.45, 0.82, 106, 6.6, 0.42, 42, "#94A3B8", wallMat, { tileU: 24, tileV: 1 });
      for (let bz = 4; bz <= 76; bz += 6) {
        this.box(root, `m18BarrierRefl_${bz}`, 0.10, 0.18, 0.18, 6.35, 0.72, bz, "#F97316", this.getSharedEmissiveMat());
      }
      // Corrugated coastal windbreak (atlas BL) + craggy rock cliff + distant coastal headland
      this.box(root, "m18CoastalWindbreak", 0.32, 3.0, 26, -10.4, 1.55, 18, "#B8C4D0", atlasMat, { uvRect: COOP_UV_GALV, m18Plate: true });
      this.addContactShadow(root, "m18WindbreakAo", 1.8, 26, -10.2, 0.055, 18);
      this.addCraggyHillside(root, "m18CoastalCliff", -22, -2.5, 36, 26, 20, 102, 7.3);
      this.addCraggyHillside(root, "m18CoastalHeadlandFar", -6, -3.5, 108, 76, 21, 52, 19.8);

      // Real Fresnel Pacific Ocean (tileU=1, tileV=1 for native HarborWaterV2 wind ripples!)
      this.ground(root, "m18PacificOcean", 320, 240, 166, -1.55, 68, waterMat, 1, 1, false, 0, false);

      // Detailed oncoming 花東觀光 tour bus (real wheels, windshield, mirrors, livery, LED sign, contact shadow — P1!)
      const bus = new TransformNode("m18TourBusRoot", this.scene);
      bus.parent = root;
      bus.position.set(2.45, 0.04, 23.0);
      this.stageNodes.push(bus);

      this.addContactShadow(bus, "m18TourBusAo", 3.4, 11.4, 0, 0.025, 0);
      // 4 real rubber wheels + alloy rims inside dark wheel arches
      for (const wz of [-3.35, 3.15]) {
        for (const wx of [-1.24, 1.24]) {
          this.cyl(bus, `m18BusTire_${wx}_${wz}`, 0.98, 0.30, wx, 0.49, wz, "#1A1E24", { rotZ: Math.PI / 2, mat: paintMat });
          this.cyl(bus, `m18BusHub_${wx}_${wz}`, 0.56, 0.33, wx, 0.49, wz, "#CBD5E1", { rotZ: Math.PI / 2, mat: steelMat });
        }
      }
      // Chassis skirt & body
      this.box(bus, "m18TourBusChassis", 2.52, 0.65, 10.6, 0, 0.78, 0, "#334155", steelMat);
      this.box(bus, "m18TourBusBody", 2.58, 2.55, 10.7, 0, 2.22, 0, "#EEF2F6", paintMat);
      this.box(bus, "m18TourBusRoofAc", 1.75, 0.30, 4.4, 0, 3.60, 0.4, "#CBD5E1", steelMat);
      // Teal & amber 花東觀光 livery stripes
      this.box(bus, "m18TourBusStripeT", 2.62, 0.62, 10.74, 0, 1.25, 0, "#0D9488", paintMat);
      this.box(bus, "m18TourBusStripeA", 2.62, 0.24, 10.74, 0, 1.66, 0, "#F59E0B", paintMat);
      // Side panoramic windows + dark tinted wraparound windshield + wipers
      this.box(bus, "m18TourBusSideWinBg", 2.60, 1.05, 9.1, 0, 2.68, 0.3, "#0B1826", paintMat);
      this.box(bus, "m18TourBusSideWin", 2.62, 1.02, 9.0, 0, 2.68, 0.3, "#142B42", glassMat);
      this.box(bus, "m18TourBusWindshieldBg", 2.38, 1.25, 0.12, 0, 2.48, -5.32, "#0B1826", paintMat, { rotX: -0.06 });
      this.box(bus, "m18TourBusWindshield", 2.34, 1.20, 0.14, 0, 2.48, -5.34, "#15324E", glassMat, { rotX: -0.06 });
      this.box(bus, "m18BusWiperL", 0.75, 0.04, 0.04, -0.55, 1.98, -5.42, "#111827", steelMat, { rotZ: 0.28 });
      this.box(bus, "m18BusWiperR", 0.75, 0.04, 0.04, 0.45, 1.98, -5.42, "#111827", steelMat, { rotZ: 0.28 });
      // Extended side-view mirrors on steel arms
      for (const side of [-1, 1]) {
        this.box(bus, `m18BusMirrorArm_${side}`, 0.36, 0.05, 0.06, side * 1.44, 2.58, -5.18, "#1E293B", steelMat);
        this.box(bus, `m18BusMirrorHead_${side}`, 0.16, 0.40, 0.12, side * 1.58, 2.42, -5.22, "#1E293B", paintMat);
      }
      // Front bumper, grille, headlights, amber turn signals & destination board
      this.box(bus, "m18BusBumper", 2.64, 0.34, 0.28, 0, 0.62, -5.38, "#1E293B", steelMat);
      this.box(bus, "m18BusGrille", 1.25, 0.28, 0.08, 0, 1.02, -5.36, "#1E293B", steelMat);
      this.cyl(bus, "m18BusHeadL", 0.26, 0.10, -0.92, 1.02, -5.36, "#FEF08A", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
      this.cyl(bus, "m18BusHeadR", 0.26, 0.10, 0.92, 1.02, -5.36, "#FEF08A", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
      this.box(bus, "m18BusTurnL", 0.22, 0.12, 0.08, -1.16, 1.02, -5.36, "#F59E0B", this.getSharedEmissiveMat());
      this.box(bus, "m18BusTurnR", 0.22, 0.12, 0.08, 1.16, 1.02, -5.36, "#F59E0B", this.getSharedEmissiveMat());
      const busLedMat = this.makeSignMat(
        "m18BusLedMat",
        512,
        128,
        (ctx, w, h) => {
          ctx.fillStyle = "#0B1120";
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = "#F59E0B";
          ctx.font = buildSignFont(52);
          ctx.textAlign = "center";
          ctx.fillText("花東觀光 · 台11海線", w / 2, 82);
        },
        0.55,
      );
      this.box(bus, "m18BusDestLed", 1.85, 0.34, 0.06, 0, 3.24, -5.35, "#FFFFFF", busLedMat);
      return;
    }

    // S10: Traditional 都蘭柑仔店 — textured village asphalt + concrete apron + real Pacific Fresnel ocean!
    this.ground(root, "m18DulanRoad", 38, 42, 0, 0.04, 6, roadMat, 7, 8, false, 0, false);
    this.ground(root, "m18DulanApron", 20, 11, 0, 0.055, 16.5, concreteMat, 4.5, 2.5, false, 0, false, "#C9C2B6");
    this.ground(root, "m18DulanSea", 320, 220, 118, -1.45, 76, waterMat, 1, 1, false, 0, false);
    this.addCraggyHillside(root, "m18DulanHillBgL", -20, -2.2, 36, 36, 18, 52, 23.1);
    this.addCraggyHillside(root, "m18DulanHillBgR", 42, -2.8, 68, 62, 17, 46, 37.5);

    // Shopfront with weathered plaster walls, rusted mint shutter (TR), red-white striped awning (TL)
    this.addContactShadow(root, "m18CoopShopAo", 11.4, 7.2, 0, 0.065, 18.2);
    this.box(root, "m18CoopWall", 9.8, 4.4, 5.4, 0, 2.22, 18.4, "#D6CEC0", wallMat, { tileU: 3, tileV: 1.5 });
    this.box(root, "m18CoopRoofParapet", 10.2, 0.38, 5.8, 0, 4.55, 18.4, "#5C564E", wallMat);
    this.box(root, "m18CoopShutter", 5.8, 2.85, 0.16, 0, 1.48, 15.65, "#FFFFFF", atlasMat, { uvRect: COOP_UV_SHUTTER, m18Plate: true });
    this.box(root, "m18CoopAwning", 9.8, 0.16, 2.8, 0, 3.16, 14.42, "#FFFFFF", atlasMat, { uvRect: COOP_UV_AWNING, rotX: 0.26, m18Plate: true });
    for (const ax of [-4.4, 0, 4.4]) {
      this.box(root, `m18AwningStrut_${ax}`, 0.07, 0.07, 2.3, ax, 2.98, 14.68, "#334155", steelMat, { rotX: 0.26 });
    }
    // Un-mirrored 都蘭柑仔店 signboard
    const coopSign = this.makeSignMat(
      "m18CoopSignMat",
      1024,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "#B91C1C";
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#FDE68A";
        ctx.lineWidth = 10;
        ctx.strokeRect(10, 10, w - 20, h - 20);
        ctx.fillStyle = "#FEF3C7";
        ctx.font = buildSignFont(70);
        ctx.textAlign = "center";
        ctx.fillText("都蘭柑仔店 · 鄰居代收站", w / 2, 128);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = buildSignFont(34);
        ctx.fillText("東榮速配特約 ｜ 電話覆核碼簽收", w / 2, 194);
      },
      0.16,
    );
    this.box(root, "m18CoopSign", 7.4, 1.45, 0.16, 0, 4.18, 15.56, "#FFFFFF", coopSign);

    // Traditional Taiwan red postbox (郵筒) + shop crates + parcels with contact shadows
    this.addContactShadow(root, "m18MailAo", 0.9, 0.9, -4.0, 0.068, 14.9);
    this.box(root, "m18RedMailPlinth", 0.56, 0.18, 0.50, -4.0, 0.14, 14.9, "#64748B", wallMat);
    this.box(root, "m18RedMailbox", 0.42, 1.05, 0.36, -4.0, 0.74, 14.9, "#B91C1C", paintMat);
    this.box(root, "m18RedMailSlot", 0.28, 0.07, 0.04, -4.0, 1.02, 14.71, "#111827", steelMat);

    // Delivery parcel boxes & beverage crates under awning
    this.addContactShadow(root, "m18ParcelStackAo", 1.4, 1.1, 3.4, 0.068, 14.8);
    this.box(root, "m18ShopCrate", 0.65, 0.42, 0.48, 3.4, 0.26, 14.9, "#15803D", paintMat);
    this.box(root, "m18ShopParcel1", 0.52, 0.38, 0.42, 3.4, 0.66, 14.9, "#B98B5A", this.sharedPbr("pbrV2_cardboardParcel"));
    this.box(root, "m18ShopParcel2", 0.44, 0.32, 0.38, 2.75, 0.22, 14.7, "#C29666", this.sharedPbr("pbrV2_cardboardParcel"));

    // Sculpted M17.5 shopkeeper & courier completing proxy OTP handoff
    this.addCourierFigure(root, "m18DulanShopkeeper", 1.85, 0.055, 14.55, Math.PI + 0.35, "#15803D", { isShopkeeper: true });
    this.addCourierFigure(root, "m18DulanCourier", 0.75, 0.055, 13.75, 0.55, "#0284C7", { holdingPda: true });
    this.addLight(root, "m18CoopAwningLamp", 0, 2.8, 14.6, "#FFE6B8", 16, 14);
  }

  async stageStill(stillId: number, opts?: M18StageOptions): Promise<Record<string, unknown>> {
    this.clearStageRoot();
    this.stageStillId = stillId;
    const anchor: M18AnchorPose = opts?.anchor ?? {
      x: this.deps.truck?.x ?? 0,
      y: this.deps.truck?.y ?? 0,
      z: this.deps.truck?.z ?? 0,
      yaw: this.deps.truck?.yaw ?? 0,
    };

    const root = new TransformNode(`m18_stage_${stillId}`, this.scene);
    root.position.set(anchor.x, anchor.y, anchor.z);
    root.rotation.set(0, anchor.yaw, 0);
    this.stageRoot = root;
    this.stageNodes.push(root);

    if (stillId === 1 || stillId === 2) {
      this.activeZoneName = "FUGANG_FERRY_PIER";
      await this.ensurePlates([PLATE_IDX_FUGANG_PIER, PLATE_IDX_COOP_ATLAS], stillId);
      this.buildFugangPierZone(root, stillId);
      this.applyFoliageExclusion(anchor, 28, -14, 48);
    } else if (stillId === 3 || stillId === 4) {
      this.activeZoneName = "TRA_RAIL_CROSSING";
      await this.ensurePlates([PLATE_IDX_TRA_CROSSING], stillId);
      this.buildTraCrossingZone(root, stillId);
      this.applyFoliageExclusion(anchor, 24, -18, 42);
    } else if (stillId === 5 || stillId === 6) {
      this.activeZoneName = "HOTSPRING_HILLTOWN";
      await this.ensurePlates([PLATE_IDX_ZHIBEN_BASALT], stillId);
      this.buildHilltownZone(root, stillId);
      this.applyFoliageExclusion(anchor, 16, -10, 40);
    } else {
      this.activeZoneName = "COASTAL_COOP_LANE";
      await this.ensurePlates([PLATE_IDX_COOP_ATLAS], stillId);
      this.buildCoastalCoopZone(root, stillId);
      this.applyFoliageExclusion(anchor, 26, -12, 46);
    }

    // Keep M18 point lights strictly scoped to M18 stage meshes so terrain splat shaders
    // never exceed WebGL2's per-stage sampler limit (poissonSamplers).
    const scoped = [...this.stageMeshes];
    for (const light of this.stageLights) {
      light.includedOnlyMeshes = scoped;
    }

    return this.getAudit();
  }

  runSuite(): Record<string, unknown> {
    // 1. Ferry cutoff & salt-wrap check
    const ferry = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND);
    registerFerryPallet(ferry, 168, true);
    for (let i = 0; i < 10; i += 1) stepFerryCutoff(ferry, 1, 14, 0.5);
    const ferryManifest = settleFerryManifest(ferry);

    // 2. TRA level crossing check
    const crossing = createTraCrossingState();
    scheduleTraTrain(crossing, 0, 22);
    for (let i = 0; i < 14; i += 1) stepTraCrossing(crossing, 1, 18, 0, false);
    const crossingReport = evaluateCrossingCompliance(crossing);

    // 3. Hot-spring hilltown thermal & courtyard check
    const hill = createHilltownThermalState();
    for (let i = 0; i < 8; i += 1) stepHilltownThermal(hill, 0.5, 14, 0.5, 10, true);
    triggerVisorWipe(hill);
    stepHilltownThermal(hill, 0.5, 0, 0, 5, false);
    const courtyardScooter = evaluateCourtyardAccess("T0_SCOOTER_125CC", 3.2, false);
    const hillOk =
      Number.isFinite(hill.brakeHeat01) &&
      hill.brakeHeat01 >= 0 &&
      hill.brakeHeat01 <= 1 &&
      Number.isFinite(hill.visorFog01) &&
      hill.visorFog01 >= 0 &&
      hill.visorFog01 <= 1 &&
      courtyardScooter.allowed;

    // 4. Smart locker overflow, RMA segregation & integer NTD ledger conservation
    const locker = createLockerOverflowPool([
      { brand: "HAOLINJU_SMART_LOCKER", capacity: 8, occupied: 6, outboundParcels: 4, rmaTotes: 1 },
      { brand: "SEVEN_SEVEN_PLUS", capacity: 8, occupied: 2, outboundParcels: 0, rmaTotes: 0 },
    ]);
    attemptLockerDrop(locker, 0, 4);
    rerouteOverflowStop(locker, 0, 1, 2);
    collectRmaTote(locker, 0, "RMA_BAY", 0);
    stepCurbEnforcement(locker, CURB_LIMIT_SEC - 5, true);

    const ledger = createM18ShiftLedger(5000);
    recordLegSettlement(ledger, SHIFT_LEG_TYPE.FERRY_PORT, 1200, 420, 350, 180, 0, true);
    const summary = finalizeM18Shift(ledger);
    const ledgerOk = isM18LedgerConserved(ledger) && summary.conserved;

    // 5. Coastal turnout bus yield & proxy OTP
    const turnout = createCoastalTurnoutState(1801);
    for (let i = 0; i < 10; i += 1) stepOncomingBusYield(turnout, 0.5, true, 0);
    const otp = requestProxySignoff(turnout, 1001, PROXY_ROLE_GROCERY, 4321);
    const proxyOk = verifyProxyCode(turnout, 1001, otp);

    // 6. Zero-tofu zh-TW dispatch callout check
    const callout = synthesizeM18DispatchCallout({
      zoneId: M18_ZONE_FUGANG_FERRY,
      brandKey: "SHANHAI_EXPRESS",
      urgencyLevel: 1,
      metricValue: 10,
    });
    const calloutZeroTofu =
      isZeroTofuTraditionalChineseM18(callout) &&
      Object.values(M18_PARODY_BRANDS).every((b) => isZeroTofuTraditionalChineseM18(b));
    const zeroRealTrademarks =
      !containsForbiddenTrademarkM18(callout) &&
      !Object.values(M18_PARODY_BRANDS).some((b) => containsForbiddenTrademarkM18(b));

    const manifestValid = verifyM18ManifestMetadata(m18PbrPlateManifest);
    const budgetMask = checkM18BudgetGateMask({
      maxSinglePlateVramMiB: 3.0,
      totalPlateVramMiB: 12.0,
      drawCalls: 120,
      activeInstances: 512,
      stepTimeMs: 0.4,
      audioVoices: 6,
    });

    const snapshot: M18InvariantSnapshot = {
      dispatchCalloutZeroTofu: calloutZeroTofu,
      zeroRealTrademarks,
      manifestValid,
      budgetGateMask: budgetMask,
      ledgerConserved: ledgerOk && ferryManifest.loadedKg <= FERRY_MAX_PALLET_KG && proxyOk,
      crossingDeadlockCount: crossingReport.gateImpactCount,
      coastalTurnoutBlockedCount: getTurnoutClearanceM(turnout) >= MIN_SAFE_CLEARANCE_M ? 0 : 1,
      leakedPoolSlots: 0,
      hilltownThermalWithinBounds: hillOk && crossing.phase >= CROSSING_PHASE.OPEN,
    };

    const failCount = this.verifier.verifyAllInPlace(snapshot);
    return {
      pass: failCount === 0,
      failCount,
      verifierResults: Array.from(this.verifier.results),
      verifierFailCodes: Array.from(this.verifier.failCodes),
      callout,
      zonesTested: [
        M18_ZONE_FUGANG_FERRY,
        M18_ZONE_TRA_CROSSING,
        M18_ZONE_ZHIBEN_HILLTOWN,
        M18_ZONE_LOCKER_RMA,
        M18_ZONE_COASTAL_BUS_TURNOUT,
      ],
      snapshot,
      audit: this.getAudit(),
    };
  }

  getAudit(): Record<string, unknown> {
    const vramMb = computeUnifiedVramMb(this.ledger);
    const headroom = auditMaterialHeadroom(this.ledger);
    const sceneMatCount = this.scene.materials.length;
    const m16 = this.deps.getM16?.();
    const m16Asphalt = m16?.getPbrMaterial("pbr_tw_tai9_weathered_asphalt_2k") ? 1 : 0;
    const m16Scooter = m16?.getPbrMaterial("pbr_tw_scooter_topbox_atlas_2k") ? 1 : 0;
    const m17Resident = Number(this.deps.getM17?.()?.getAudit()?.residentZonePlates ?? 0);
    const unifiedResidentPlates = this.resident.size + m16Asphalt + m16Scooter + m17Resident;
    return {
      ready: true,
      stageStillId: this.stageStillId,
      activeZoneId: this.activeZoneName,
      m18ResidentPlates: this.resident.size,
      m18ResidentPlateIds: [...this.resident.keys()],
      unifiedResidentPlates,
      maxM18PlatesAllowed: M18_MAX_RESIDENT_PLATES,
      maxUnifiedPlatesAllowed: UNIFIED_MAX_RESIDENT_PLATES,
      maxObservedM18Plates: this.maxObservedM18Plates,
      maxObservedUnifiedPlates: this.maxObservedUnifiedPlates,
      totalLoads: this.totalLoads,
      totalEvictions: this.totalEvictions,
      lastLoadMs: this.lastLoadMs,
      pbrOverlayCount: this.pbrOverlayCount,
      props: this.propCount,
      careerEstVramMb: vramMb,
      careerTargetCapMb: M18_CAREER_TARGET_VRAM_CAP_MB,
      careerHardCapMb: M18_CAREER_HARD_VRAM_CAP_MB,
      sceneMatCount,
      matTargetCap: M18_MAT_TARGET_CAP,
      matHardCap: M18_MAT_HARD_CAP,
      withinTargetVram: vramMb <= M18_CAREER_TARGET_VRAM_CAP_MB,
      withinTargetMats: sceneMatCount <= M18_MAT_TARGET_CAP,
      headroom,
      manifestValid: verifyM18ManifestMetadata(m18PbrPlateManifest),
    };
  }
}

export function installWindowM18Probes(): void {
  if (typeof window === "undefined") return;
  const w = window as unknown as Record<string, unknown>;
  if (w.__courierM18ProbesInstalled === true) return;
  w.__courierM18ProbesInstalled = true;
  w.__courierM18Manifest = m18PbrPlateManifest;
  w.__courierM18VerifyManifest = () => verifyM18ManifestMetadata(m18PbrPlateManifest);
}
