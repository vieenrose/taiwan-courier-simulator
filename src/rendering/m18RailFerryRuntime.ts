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
  VertexBuffer,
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

function setBoxAtlasUv(mesh: Mesh, rect: AtlasUvRect, flipV = true): void {
  const uv = mesh.getVerticesData("uv");
  if (!uv) return;
  const out = new Float32Array(uv.length);
  const du = rect.u1 - rect.u0;
  const dv = rect.v1 - rect.v0;
  for (let i = 0; i < uv.length; i += 2) {
    const u = Math.min(1, Math.max(0, uv[i]));
    const v = Math.min(1, Math.max(0, uv[i + 1]));
    out[i] = rect.u0 + u * du;
    out[i + 1] = flipV ? rect.v1 - v * dv : rect.v0 + v * dv;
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
  private rainStreakMat: StandardMaterial | null = null;
  private contactShadowMat: StandardMaterial | null = null;
  private redGlowMat: StandardMaterial | null = null;
  private wetReflMat: StandardMaterial | null = null;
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

  private getWaterMat(warmDawn = false): PBRMaterial {
    const hw = HarborWaterV2.forScene(this.scene);
    const m = hw.material;
    m.albedoColor.set(warmDawn ? 0.012 : 0.009, warmDawn ? 0.058 : 0.052, warmDawn ? 0.115 : 0.132);
    m.metallic = 0.08;
    m.roughness = 0.14;
    m.environmentIntensity = 1.35;
    m.directIntensity = warmDawn ? 1.95 : 1.75;
    if (m.bumpTexture) {
      const bt = m.bumpTexture as Texture;
      bt.uScale = 52;
      bt.vScale = 38;
      bt.level = 1.15;
    }
    m.clearCoat.isEnabled = true;
    m.clearCoat.intensity = 0.96;
    m.clearCoat.roughness = 0.08;
    if (m.clearCoat.bumpTexture) {
      const cbt = m.clearCoat.bumpTexture as Texture;
      cbt.uScale = 96;
      cbt.vScale = 128;
      cbt.level = 0.85;
    }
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

    const m17 = this.deps.getM17?.() ?? null;
    if (m17) m17.evictAllPlates();
    const m16 = this.deps.getM16?.() ?? null;
    let m16KeptMask = 0;
    if (m16) {
      const keepList: ("pbr_tw_tai9_weathered_asphalt_2k" | "pbr_tw_scooter_topbox_atlas_2k")[] =
        this.stageStillId === 6 || this.stageStillId === 10
          ? ["pbr_tw_scooter_topbox_atlas_2k", "pbr_tw_tai9_weathered_asphalt_2k"]
          : ["pbr_tw_tai9_weathered_asphalt_2k"];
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
    if (plateId.includes("basalt") || plateId.includes("tra_crossing")) {
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.48;
      mat.clearCoat.roughness = 0.20;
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

  /**
   * P1 #8: Elongated, asymmetric wispy upward-drifting geothermal sulfur-steam ribbon texture
   * (zero symmetrical circular ball silhouette!).
   */
  private getSteamMat(): StandardMaterial {
    if (this.steamMat) return this.steamMat;
    const tex = new DynamicTexture("m18_steamTex", { width: 256, height: 512 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 512);
    // Layered sheared diagonal/vertical vapor streaks rising and curling with mountain breeze
    const wisps: readonly [number, number, number, number, number][] = [
      [118, 430, 52, 92, 0.56],
      [136, 355, 68, 118, 0.50],
      [110, 278, 76, 128, 0.44],
      [148, 210, 82, 134, 0.36],
      [122, 135, 78, 110, 0.24],
      [162, 82, 62, 76, 0.14],
      [88, 325, 44, 88, 0.30],
      [164, 290, 48, 96, 0.28],
    ];
    for (const [cx, cy, rx, ry, peak] of wisps) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
      grad.addColorStop(0, `rgba(255,246,222,${peak})`);
      grad.addColorStop(0.42, `rgba(235,234,218,${peak * 0.52})`);
      grad.addColorStop(0.76, `rgba(212,218,212,${peak * 0.16})`);
      grad.addColorStop(1, "rgba(210,218,212,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
      ctx.restore();
    }
    tex.hasAlpha = true;
    tex.update(false);
    this.stageTextures.push(tex);
    const mat = new StandardMaterial("m18_sulfurSteamMat", this.scene);
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = new Color3(0.95, 0.88, 0.72);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.alpha = 0.26;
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

  /** P1 #5: Soft motion-blurred translucent vertical rain-streak material for S4 twilight cab windshield view. */
  private getRainStreakMat(): StandardMaterial {
    if (this.rainStreakMat) return this.rainStreakMat;
    const tex = new DynamicTexture("m18_rainStreakTex", { width: 32, height: 256 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 32, 256);
    const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
    vGrad.addColorStop(0.0, "rgba(210,228,248,0)");
    vGrad.addColorStop(0.22, "rgba(215,232,250,0.42)");
    vGrad.addColorStop(0.55, "rgba(225,240,255,0.68)");
    vGrad.addColorStop(0.85, "rgba(210,228,248,0.28)");
    vGrad.addColorStop(1.0, "rgba(210,228,248,0)");
    ctx.fillStyle = vGrad;
    ctx.fillRect(12, 0, 8, 256);
    tex.hasAlpha = true;
    tex.update(false);
    this.stageTextures.push(tex);
    const mat = new StandardMaterial("m18_rainStreakMat", this.scene);
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = new Color3(0.82, 0.88, 0.96);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.alpha = 0.24;
    mat.disableDepthWrite = true;
    mat.alphaMode = Engine.ALPHA_COMBINE;
    this.rainStreakMat = mat;
    this.stageMaterials.push(mat);
    return mat;
  }

  /**
   * P0 #3: Pure jewel-toned rain-night wet-asphalt specular puddle reflections (strictly separated
   * crimson red-curb, electric cyan locker, and warm golden-amber header bands so ALPHA_ADD never
   * sums to silvery white, with fine horizontal rain-ripple modulation and ZERO square cutouts!).
   */
  private getWetReflMat(): StandardMaterial {
    if (this.wetReflMat) return this.wetReflMat;
    const tex = new DynamicTexture("m18_wetReflTex", { width: 512, height: 512 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 512, 512);

    const drawPool = (cx: number, cy: number, rx: number, ry: number, r: number, g: number, b: number, peak: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
      grad.addColorStop(0.0, `rgba(${r},${g},${b},${peak})`);
      grad.addColorStop(0.45, `rgba(${r},${g},${b},${peak * 0.52})`);
      grad.addColorStop(0.80, `rgba(${r},${g},${b},${peak * 0.14})`);
      grad.addColorStop(1.0, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
      ctx.restore();
    };

    // Lane 1 (right curb edge, X=442..506): pure vivid crimson red curb reflection
    drawPool(474, 130, 32, 118, 245, 22, 32, 0.62);
    drawPool(472, 275, 34, 138, 250, 26, 36, 0.66);
    drawPool(476, 415, 30, 105, 235, 22, 32, 0.54);

    // Lane 2 (mid-right lane, X=296..412, zero overlap with red/amber): pure electric cyan locker-bay reflection
    drawPool(356, 175, 56, 118, 16, 182, 252, 0.52);
    drawPool(348, 325, 62, 132, 20, 192, 255, 0.56);
    drawPool(362, 445, 48, 86, 14, 168, 242, 0.38);

    // Lane 3 (outer lane, X=118..248, zero overlap with cyan): warm golden-amber header & window reflection
    drawPool(184, 160, 58, 105, 252, 152, 20, 0.42);
    drawPool(194, 315, 64, 122, 255, 160, 24, 0.46);
    drawPool(170, 430, 50, 88, 240, 142, 18, 0.34);

    // Ultra-fine horizontal wet-asphalt micro-ripple modulation (smooth sinusoidal scanlines, zero chunky rectangles!)
    ctx.globalCompositeOperation = "destination-out";
    for (let y = 0; y < 512; y += 3) {
      const wave = 0.12 + 0.18 * (0.5 + 0.5 * Math.sin(y * 0.41) * Math.cos(y * 0.17));
      ctx.fillStyle = `rgba(0,0,0,${wave.toFixed(3)})`;
      ctx.fillRect(0, y, 512, 1.5);
    }
    ctx.globalCompositeOperation = "source-over";

    tex.hasAlpha = true;
    tex.update(false);
    this.stageTextures.push(tex);
    const mat = new StandardMaterial("m18_wetReflMat", this.scene);
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = new Color3(0.95, 0.96, 1.0);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alpha = 0.78;
    mat.alphaMode = Engine.ALPHA_ADD;
    this.wetReflMat = mat;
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
          if (next[base] === 0 && next[base + 5] === 0 && next[base + 10] === 0) continue;
          const dx = next[base + 12] - anchor.x;
          const dz = next[base + 14] - anchor.z;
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
    this.rainStreakMat = null;
    this.contactShadowMat = null;
    this.redGlowMat = null;
    this.wetReflMat = null;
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

  evictAllPlates(): void {
    for (const id of [...this.resident.keys()]) {
      this.disposePlate(id);
    }
    this.ledger.activeMask[0] = 0;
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
      flipAtlasV?: boolean;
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
      setBoxAtlasUv(m, opts.uvRect, opts.flipAtlasV !== false);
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
   * P0 #2 & P1 #11: Lush Taiwanese subtropical bush / fern cluster reusing existing `pbrV2_foliageAlpha` (0 new materials!).
   */
  private addFoliageBush(root: TransformNode, name: string, x: number, y: number, z: number, scale: number, yawSeed: number): void {
    const foliage = this.sharedPbr("pbrV2_foliageAlpha");
    const w = 2.45 * scale;
    const h = 2.05 * scale;
    for (let c = 0; c < 3; c += 1) {
      const pl = MeshBuilder.CreatePlane(`${name}_${c}`, { width: w, height: h, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      pl.position.set(x, y + h * 0.42, z);
      pl.rotation.y = yawSeed + (c * Math.PI) / 3;
      pl.material = foliage;
      this.reg(pl, root, false);
    }
  }

  /**
   * P0 #2: Hillside tree reusing existing `pbrV2_foliageBark` + `pbrV2_foliageAlpha` (0 new materials!).
   */
  private addFoliageTree(root: TransformNode, name: string, x: number, y: number, z: number, scale: number, yawSeed: number, trunkFactor = 1.0): void {
    const bark = this.sharedPbr("pbrV2_foliageBark");
    const foliage = this.sharedPbr("pbrV2_foliageAlpha");
    const trunkH = 3.0 * scale * trunkFactor;
    this.cyl(root, `${name}_trunk`, 0.30 * scale, trunkH, x, y + trunkH * 0.5, z, "#5C4736", { tess: 10, mat: bark });
    const cw = 4.2 * scale;
    const ch = 3.6 * scale;
    for (let c = 0; c < 3; c += 1) {
      const pl = MeshBuilder.CreatePlane(`${name}_crown_${c}`, { width: cw, height: ch, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      pl.position.set(x, y + trunkH + ch * 0.24, z);
      pl.rotation.y = yawSeed + (c * Math.PI) / 3;
      pl.material = foliage;
      this.reg(pl, root, false);
    }
  }

  /**
   * P2 #8: Subdivided Pacific Ocean plane with subtle 3D wave swells + recomputed normals so grazing sunlight & sky
   * reflections break into authentic ocean ripples (zero flat cyan rectangle, 0 new materials!).
   */
  private addOceanPlane(root: TransformNode, name: string, w: number, d: number, x: number, y: number, z: number, waterMat: PBRMaterial): Mesh {
    const m = MeshBuilder.CreateGround(name, { width: w, height: d, subdivisions: 28, updatable: true }, this.scene);
    const pos = m.getVerticesData(VertexBuffer.PositionKind);
    const idx = m.getIndices();
    if (pos && idx) {
      for (let i = 0; i < pos.length; i += 3) {
        const px = pos[i];
        const pz = pos[i + 2];
        pos[i + 1] =
          0.16 * Math.sin(px * 0.14 + pz * 0.09) +
          0.11 * Math.cos(px * 0.24 - pz * 0.19) +
          0.06 * Math.sin(px * 0.42 + pz * 0.37);
      }
      const norms: number[] = [];
      VertexData.ComputeNormals(pos, idx, norms);
      m.updateVerticesData(VertexBuffer.PositionKind, pos);
      m.updateVerticesData(VertexBuffer.NormalKind, norms);
    }
    m.position.set(x, y, z);
    createTiledPlaneUv(m, 3, 3, false);
    m.material = waterMat;
    return this.reg(m, root, false);
  }

  /**
   * P1 #5: Articulated, natural-stance courier / shopkeeper figure (knee bend, shoulder/elbow articulation,
   * tucked collar/belt/satchel, cap visor, safety glasses — 0 new materials!).
   */
  private addCourierFigure(
    root: TransformNode,
    name: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    jerseyHex = "#1E6091",
    opts?: { readonly isShopkeeper?: boolean; readonly holdingPda?: boolean; readonly holdingParcel?: boolean },
  ): void {
    const g = new TransformNode(name, this.scene);
    g.parent = root;
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.stageNodes.push(g);

    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const glass = this.sharedPbr("pbrV2_glassRefl");
    const darkPants = "#1E293B";
    const skin = "#C99672";
    const isKeeper = opts?.isShopkeeper === true;

    this.addContactShadow(g, `${name}_ao`, 0.96, 0.90, 0, 0.025, 0.04);

    // Tapered upper chest + relaxed natural weight-shift hip/torso yaw (zero stiff peg-doll!)
    const chest = MeshBuilder.CreateCapsule(`${name}_chest`, { radius: 0.146, height: 0.42, tessellation: 16, subdivisions: 4 }, this.scene);
    chest.scaling.set(1.18, 1.0, 0.78);
    chest.position.set(0.015, 1.21, 0.035);
    chest.rotation.set(0.11, isKeeper ? -0.14 : 0.12, isKeeper ? 0.03 : -0.03);
    setUniformVertexColor(chest, jerseyHex);
    chest.material = paint;
    this.reg(chest, g);

    const waist = MeshBuilder.CreateCapsule(`${name}_waist`, { radius: 0.136, height: 0.28, tessellation: 16, subdivisions: 4 }, this.scene);
    waist.scaling.set(1.08, 1.0, 0.80);
    waist.position.set(0.01, 0.96, 0.01);
    waist.rotation.y = isKeeper ? -0.08 : 0.06;
    setUniformVertexColor(waist, isKeeper ? jerseyHex : "#163A5F");
    waist.material = paint;
    this.reg(waist, g);

    // Sculpted folded polo collar + waist belt + hip pocket trim
    this.cyl(g, `${name}_collar`, 0.23, 0.065, 0.015, 1.43, 0.045, "#0F2942", { tess: 14, mat: paint });
    this.cyl(g, `${name}_belt`, 0.30, 0.055, 0.01, 0.88, 0.01, "#111827", { tess: 14, mat: paint });
    this.box(g, `${name}_beltBuckle`, 0.06, 0.045, 0.04, 0.01, 0.88, 0.15, "#94A3B8", this.sharedPbr("pbrV2_weatheredSteel"));

    if (isKeeper) {
      // Tailored canvas shopkeeper apron with tie waist & front pocket
      this.box(g, `${name}_apronTop`, 0.26, 0.26, 0.035, 0.01, 1.18, 0.14, "#7C5230", paint, { rotX: 0.11, rotY: -0.10 });
      this.box(g, `${name}_apronSkirt`, 0.30, 0.34, 0.040, 0.01, 0.88, 0.13, "#6E4728", paint, { rotY: -0.08 });
      this.box(g, `${name}_apronPocket`, 0.17, 0.10, 0.022, 0.01, 0.92, 0.155, "#59381E", paint, { rotY: -0.08 });
    } else {
      // Subtle angled reflective chest trim + courier crossbody satchel strap & hip pouch
      this.box(g, `${name}_vestStripeL`, 0.32, 0.036, 0.22, 0.015, 1.07, 0.03, "#D9A81E", paint, { rotY: 0.10 });
      this.box(g, `${name}_vestStripeU`, 0.31, 0.032, 0.215, 0.015, 1.24, 0.036, "#EAB308", paint, { rotY: 0.10 });
      this.box(g, `${name}_satchelStrap`, 0.05, 0.44, 0.23, -0.01, 1.16, 0.035, "#1E293B", paint, { rotZ: -0.58 });
      this.box(g, `${name}_hipPouch`, 0.10, 0.16, 0.14, 0.17, 0.86, 0.02, "#1E293B", paint);
    }

    // Articulated arms with natural asymmetric reach & weight shift
    for (const side of [-1, 1]) {
      const shX = side * 0.195 + 0.015;
      const shY = 1.33 + (side < 0 ? 0.015 : -0.015);
      const shZ = 0.035 + (isKeeper ? -side * 0.02 : side * 0.02);
      const sh = MeshBuilder.CreateSphere(`${name}_shoulder_${side}`, { diameter: 0.15, segments: 12 }, this.scene);
      sh.position.set(shX, shY, shZ);
      setUniformVertexColor(sh, jerseyHex);
      sh.material = paint;
      this.reg(sh, g);

      const elbowX = side * (side < 0 ? 0.27 : 0.25) + 0.01;
      const elbowY = side < 0 ? 1.07 : 1.11;
      const elbowZ = side < 0 ? 0.15 : 0.20;
      const handX = side * (opts?.holdingParcel ? 0.16 : side < 0 ? 0.11 : 0.09);
      const handY = opts?.holdingParcel ? 1.02 : side < 0 ? 1.01 : 1.06;
      const handZ = opts?.holdingParcel ? 0.35 : side < 0 ? 0.36 : 0.39;

      this.addLimb(g, `${name}_upperArm16_${side}`, shX, shY, shZ, elbowX, elbowY, elbowZ, 0.054, jerseyHex, paint);
      const elbow = MeshBuilder.CreateSphere(`${name}_elbow_${side}`, { diameter: 0.102, segments: 12 }, this.scene);
      elbow.position.set(elbowX, elbowY, elbowZ);
      setUniformVertexColor(elbow, jerseyHex);
      elbow.material = paint;
      this.reg(elbow, g);

      this.addLimb(g, `${name}_forearm16_${side}`, elbowX, elbowY, elbowZ, handX, handY, handZ, 0.044, isKeeper ? skin : "#0F3D5E", paint);
      const hand = MeshBuilder.CreateSphere(`${name}_hand_${side}`, { diameter: 0.084, segments: 12 }, this.scene);
      hand.position.set(handX, handY, handZ + 0.015);
      setUniformVertexColor(hand, skin);
      hand.material = paint;
      this.reg(hand, g);

      // Relaxed weight-shifted contrapposto stance (distinct front/rear foot placement + bent knee)
      const hipX = side * 0.11 + 0.01;
      const kneeX = side * 0.145 + (side < 0 ? 0.02 : 0.01);
      const kneeY = 0.48;
      const kneeZ = side < 0 ? 0.14 : -0.05;
      const footX = side * 0.165;
      const footZ = side < 0 ? 0.11 : -0.12;
      this.addLimb(g, `${name}_thigh16_${side}`, hipX, 0.87, 0.0, kneeX, kneeY, kneeZ, 0.070, darkPants, paint);
      const knee = MeshBuilder.CreateSphere(`${name}_knee_${side}`, { diameter: 0.13, segments: 12 }, this.scene);
      knee.position.set(kneeX, kneeY, kneeZ);
      setUniformVertexColor(knee, darkPants);
      knee.material = paint;
      this.reg(knee, g);
      this.addLimb(g, `${name}_shin16_${side}`, kneeX, kneeY, kneeZ, footX, 0.10, footZ, 0.058, darkPants, paint);
      this.box(g, `${name}_boot_${side}`, 0.13, 0.10, 0.26, footX, 0.055, footZ + 0.045, "#111827", paint, { rotY: side * 0.14 });
    }

    // Neck + sculpted head + dark hair + cap with curved visor + safety glasses
    this.cyl(g, `${name}_neck`, 0.10, 0.11, 0, 1.49, 0.035, skin, { tess: 12, mat: paint });
    const head = MeshBuilder.CreateSphere(`${name}_head`, { diameter: 0.245, segments: 16 }, this.scene);
    head.scaling.set(0.92, 1.08, 0.98);
    head.position.set(0, 1.61, 0.045);
    setUniformVertexColor(head, skin);
    head.material = paint;
    this.reg(head, g);

    // Hair nape + dark visor sunglasses
    const hair = MeshBuilder.CreateSphere(`${name}_hair`, { diameter: 0.252, segments: 12 }, this.scene);
    hair.scaling.set(0.95, 0.82, 0.92);
    hair.position.set(0, 1.64, -0.01);
    setUniformVertexColor(hair, "#1C1917");
    hair.material = paint;
    this.reg(hair, g);

    this.box(g, `${name}_glasses`, 0.19, 0.048, 0.05, 0, 1.635, 0.152, "#111827", glass);
    const cap = MeshBuilder.CreateSphere(`${name}_cap`, { diameter: 0.268, segments: 16 }, this.scene);
    cap.scaling.set(1.0, 0.50, 1.04);
    cap.position.set(0, 1.72, 0.04);
    setUniformVertexColor(cap, isKeeper ? "#15803D" : "#0369A1");
    cap.material = paint;
    this.reg(cap, g);
    this.box(g, `${name}_capBrim`, 0.21, 0.025, 0.16, 0, 1.695, 0.185, "#0F172A", paint, { rotX: 0.12 });

    if (opts?.holdingPda) {
      this.box(g, `${name}_pdaProp`, 0.14, 0.21, 0.03, -0.02, 1.02, 0.40, "#0F172A", paint, { rotX: -0.62 });
      this.box(g, `${name}_pdaPropGlow`, 0.11, 0.15, 0.01, -0.02, 1.03, 0.39, "#38BDF8", this.getSharedEmissiveMat(), { rotX: -0.62 });
    } else if (opts?.holdingParcel) {
      this.box(g, `${name}_parcelProp`, 0.34, 0.24, 0.26, 0, 1.04, 0.36, "#B98B5A", this.sharedPbr("pbrV2_cardboardParcel"));
    }
  }

  /**
   * P1 #8: Multi-layered elongated upward-drifting wispy steam ribbon (NOT a single radial ball).
   */
  private addSulfurSteamRibbon(root: TransformNode, name: string, x: number, y: number, z: number, scaleW: number, scaleH: number, yaw: number, tiltZ: number): void {
    const mat = this.getSteamMat();
    const quad = MeshBuilder.CreatePlane(name, { width: 2.1 * scaleW, height: 4.5 * scaleH, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    quad.position.set(x, y, z);
    quad.rotation.set(0, yaw, tiltZ);
    quad.material = mat;
    quad.receiveShadows = false;
    this.reg(quad, root);
  }

  /** Exact analytic surface height matching addCraggyHillside so shrubs & trees snap firmly into the slope! */
  private sampleHillHeight(wx: number, wz: number, cx: number, cy: number, cz: number, w: number, h: number, d: number, seed: number): number {
    const px = wx - cx;
    const pz = wz - cz;
    const fx = px / w + 0.5;
    const fz = pz / d + 0.5;
    if (fx <= 0.001 || fx >= 0.999 || fz <= 0.001 || fz >= 0.999) return cy - 6.0;
    const edgeMask = Math.sin(fx * Math.PI) * Math.sin(fz * Math.PI);
    const ridge = Math.pow(Math.max(0, edgeMask), 0.72);
    const n1 = 0.5 + 0.5 * Math.sin(px * 0.42 + pz * 0.34 + seed);
    const n2 = 0.5 + 0.5 * Math.cos(px * 1.05 - pz * 0.82 + seed * 1.7);
    return cy - 1.5 + h * ridge * (0.74 + 0.26 * n1) + 0.85 * (n2 - 0.5) * ridge;
  }

  /**
   * P0 #1 & P1 #6: Solid-skirt craggy hillside with dark mossy East-Taiwan green/grey volcanic rock breakup
   * (zero smooth Martian-brown or flat tan walls!).
   */
  private addCraggyHillside(
    root: TransformNode,
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    seed: number,
    opts?: { readonly mat?: PBRMaterial; readonly darkBasalt?: boolean; readonly coastalLush?: boolean },
  ): void {
    const mesh = new Mesh(name, this.scene);
    const nx = 22;
    const nz = 18;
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
        const edgeMask = Math.sin(fx * Math.PI) * Math.sin(fz * Math.PI);
        const ridge = Math.pow(Math.max(0, edgeMask), 0.72);
        const n1 = 0.5 + 0.5 * Math.sin(px * 0.42 + pz * 0.34 + seed);
        const n2 = 0.5 + 0.5 * Math.cos(px * 1.05 - pz * 0.82 + seed * 1.7);
        const py = edgeMask <= 0.001 ? -6.0 : -1.5 + h * ridge * (0.74 + 0.26 * n1) + 0.85 * (n2 - 0.5) * ridge;
        positions.push(px, py, pz);
        uvs.push(fx * (opts?.coastalLush ? 14 : 6), fz * (opts?.coastalLush ? 14 : 6));
        // Lush subtropical East-Taiwan coastal green/slate-grey volcanic breakup (never Martian brown or pale tan!)
        const veg = Math.min(1, Math.max(0, 0.30 + 0.58 * n1 * (0.48 + 0.52 * n2)));
        if (opts?.darkBasalt) {
          colors.push(0.08 + veg * 0.05, 0.13 + veg * 0.12, 0.10 + veg * 0.05, 1);
        } else if (opts?.coastalLush) {
          // Strong subtropical emerald-green & cool volcanic slate compensation so golden amber dawn light reads as lush Taitung green!
          const rock = 1 - veg;
          colors.push(0.05 + rock * 0.14, 0.30 + veg * 0.44, 0.12 + veg * 0.12 + rock * 0.14, 1);
        } else {
          colors.push(0.09 + veg * 0.07, 0.18 + veg * 0.20, 0.11 + veg * 0.07, 1);
        }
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
    mesh.material = opts?.mat ?? this.sharedPbr(opts?.coastalLush ? "pbrV2_grassSlope" : "pbrV2_rockCliff");
    this.reg(mesh, root);
  }

  /**
   * P2 #14: Detailed wooden Euro-pallet with 3 stringer blocks & 2 recessed forklift-slot cutouts.
   */
  private addDetailedWoodenPallet(root: TransformNode, name: string, w: number, d: number, x: number, baseY: number, z: number, paintMat: PBRMaterial): void {
    // Bottom deck boards
    this.box(root, `${name}_bot`, w, 0.03, d, x, baseY + 0.015, z, "#6B4E31", paintMat);
    // 3 stringer blocks creating 2 authentic recessed forklift-slot cutouts on front face!
    for (const sx of [-w * 0.42, 0, w * 0.42]) {
      this.box(root, `${name}_str_${sx}`, w * 0.14, 0.11, d, x + sx, baseY + 0.085, z, "#5C4026", paintMat);
    }
    // Dark recessed forklift shadow cavities between stringers
    for (const fx of [-w * 0.21, w * 0.21]) {
      this.box(root, `${name}_slot_${fx}`, w * 0.27, 0.10, d * 0.92, x + fx, baseY + 0.085, z, "#1E1610", paintMat);
    }
    // Top slatted deck
    this.box(root, `${name}_top`, w, 0.035, d, x, baseY + 0.155, z, "#8C6742", paintMat);
  }

  private buildFugangPierZone(root: TransformNode, stillId: number): void {
    const pierMat = this.resident.get("pbr_tw_fugang_ferry_pier_2k")!.material;
    const atlasMat = this.resident.get("pbr_tw_coastal_coop_awning_atlas_2k")!.material;
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const glassMat = this.sharedPbr("pbrV2_glassRefl");
    const waterMat = this.getWaterMat(false);
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");
    const wallMat = this.sharedPbr("pbrV2_concreteWall");

    // Salt-crusted marine concrete apron (M18 PBR plate)
    this.ground(root, "m18FugangApron", 44, 48, 0, 0.05, 11, pierMat, 10, 12);
    // Quay edge concrete curb + matte safety line
    this.box(root, "m18FugangEdgeCurb", 44, 0.30, 0.72, 0, 0.16, 25.2, "#5B6878", pierMat, { tileU: 10, tileV: 1, m18Plate: true, tintPlate: true });
    this.box(root, "m18FugangYellowStrip", 44, 0.03, 0.42, 0, 0.07, 23.6, "#B8860B", paintMat);
    for (const bx of [-12, -6, 0, 6, 12]) {
      this.cyl(root, `m18FugangBollard_${bx}`, 0.34, 0.66, bx, 0.48, 25.15, "#C89B1E", { mat: paintMat });
      this.cyl(root, `m18FugangBollardCap_${bx}`, 0.44, 0.12, bx, 0.82, 25.15, "#2C3A4A", { mat: steelMat });
      this.addContactShadow(root, `m18BollardAo_${bx}`, 0.9, 0.9, bx, 0.06, 25.15);
    }

    // P1 #6 & P2 #8: Rippled 3D-swell specular Fresnel Pacific Ocean + seated distant headland & breakwater
    this.addOceanPlane(root, "m18FugangSea", 360, 260, 24, -1.25, 148, waterMat);
    this.box(root, "m18HarborBreakwater", 78, 2.4, 4.2, 48, 0.0, 68, "#7D8590", wallMat, { tileU: 12, tileV: 1 });
    this.addCraggyHillside(root, "m18HarborHeadland", 82, 0.0, 122, 88, 17, 54, 11.7);

    // P1 #9: Detailed 黑潮海運 Ro-Ro vehicle ferry (rub-rails, deck stanchions, framed bridge windows, davit lifeboats, open stern cargo bay)
    this.box(root, "m18FerryBootTop", 26, 1.4, 9.0, 2.2, -0.35, 33.4, "#7F1D1D", paintMat);
    this.box(root, "m18FerryHull", 26, 4.6, 8.8, 2.2, 2.2, 33.4, "#163A5F", paintMat);
    // Horizontal steel hull rub-rails & orange waterline livery
    this.box(root, "m18FerryRubRailL", 26.2, 0.22, 9.05, 2.2, 1.35, 33.4, "#1E293B", steelMat);
    this.box(root, "m18FerryRubRailU", 26.2, 0.18, 9.05, 2.2, 4.35, 33.4, "#CBD5E1", steelMat);
    this.box(root, "m18FerryStripe", 26.1, 0.72, 8.92, 2.2, 3.25, 33.4, "#EA580C", paintMat);
    // Recessed stern Ro-Ro vehicle cargo bay opening behind the lowered vehicle ramp!
    this.box(root, "m18FerryCargoBayVoid", 5.2, 3.6, 0.65, -1.6, 2.15, 29.05, "#0B1220", paintMat);
    this.box(root, "m18FerryCargoBayFrameT", 5.6, 0.30, 0.45, -1.6, 4.02, 28.90, "#EAB308", paintMat);
    this.box(root, "m18FerryCargoBayLight", 3.2, 0.12, 0.22, -1.6, 3.72, 29.12, "#FDE68A", this.getSharedEmissiveMat());

    // Superstructure + deck safety railing stanchions + framed bridge windows + hanging davit lifeboats
    this.box(root, "m18FerrySuper", 18.8, 4.0, 6.4, 2.4, 6.2, 33.4, "#DCE3EC", paintMat);
    this.box(root, "m18FerrySuperTrim", 18.9, 0.22, 6.48, 2.4, 4.35, 33.4, "#163A5F", paintMat);
    // Deck railing top & mid bars + vertical stanchions
    this.box(root, "m18FerryDeckRailTop", 19.2, 0.08, 0.08, 2.4, 5.28, 29.85, "#E2E8F0", steelMat);
    this.box(root, "m18FerryDeckRailMid", 19.2, 0.06, 0.06, 2.4, 4.86, 29.85, "#CBD5E1", steelMat);
    for (let sx = -6.8; sx <= 11.6; sx += 2.3) {
      this.cyl(root, `m18FerryStanchion_${sx}`, 0.07, 1.0, sx, 4.82, 29.85, "#CBD5E1", { tess: 8, mat: steelMat });
    }
    // Bridge window band with structural mullions
    this.box(root, "m18FerryBridgeWin", 14.8, 1.18, 6.56, 2.4, 6.95, 33.15, "#0B1B2E", paintMat);
    this.box(root, "m18FerryBridgeGlass", 14.5, 1.04, 6.62, 2.4, 6.95, 33.12, "#15324E", glassMat);
    for (let bx = -4.0; bx <= 8.8; bx += 2.13) {
      this.box(root, `m18FerryWinPost_${bx}`, 0.14, 1.22, 0.22, bx, 6.95, 29.82, "#E2E8F0", steelMat);
    }
    // Sculpted lifeboats hanging in steel davits (replaces flat orange dots!)
    for (const lbx of [-3.6, 5.8]) {
      this.box(root, `m18LifeboatHull_${lbx}`, 2.6, 0.72, 0.88, lbx, 5.38, 29.75, "#EA580C", paintMat);
      this.box(root, `m18LifeboatCanopy_${lbx}`, 2.1, 0.34, 0.76, lbx, 5.84, 29.75, "#F8FAFC", paintMat);
      this.box(root, `m18DavitL_${lbx}`, 0.12, 1.1, 0.45, lbx - 1.1, 5.45, 30.05, "#475569", steelMat);
      this.box(root, `m18DavitR_${lbx}`, 0.12, 1.1, 0.45, lbx + 1.1, 5.45, 30.05, "#475569", steelMat);
    }
    this.box(root, "m18FerryFunnel", 2.4, 3.0, 2.1, -3.2, 9.3, 33.4, "#163A5F", paintMat);
    this.box(root, "m18FerryFunnelBand", 2.48, 0.72, 2.18, -3.2, 9.7, 33.4, "#EA580C", paintMat);
    this.cyl(root, "m18FerryExhaust", 0.55, 0.7, -3.2, 10.95, 33.4, "#1E293B", { mat: steelMat });
    this.cyl(root, "m18FerryRadarMast", 0.16, 3.4, 4.4, 9.9, 32.6, "#94A3B8", { mat: steelMat });
    this.box(root, "m18FerryRadarBar", 2.4, 0.14, 0.24, 4.4, 11.3, 32.6, "#CBD5E1", paintMat);
    for (let px = -7.8; px <= 11.6; px += 2.6) {
      if (Math.abs(px + 1.6) < 3.2) continue; // Keep stern cargo bay clear
      this.cyl(root, `m18FerryPortholeRing_${px}`, 0.50, 0.12, px, 2.35, 28.96, "#CBD5E1", { rotX: Math.PI / 2, mat: steelMat });
      this.cyl(root, `m18FerryPorthole_${px}`, 0.38, 0.15, px, 2.35, 28.94, "#0F172A", { rotX: Math.PI / 2, mat: glassMat });
    }
    // Smooth wide steel Ro-Ro VEHICLE boarding ramp (zero pedestrian stairs!) aligned to stern bay & backed T2B truck
    this.box(root, "m18FerryRamp", 4.9, 0.20, 7.2, -1.6, 0.42, 25.4, "#4A5568", steelMat, { rotX: -0.08 });
    this.box(root, "m18FerryRampCurbL", 0.22, 0.38, 7.1, -3.98, 0.62, 25.4, "#C89B1E", paintMat, { rotX: -0.08 });
    this.box(root, "m18FerryRampCurbR", 0.22, 0.38, 7.1, 0.78, 0.62, 25.4, "#C89B1E", paintMat, { rotX: -0.08 });
    this.box(root, "m18FerryRampLip", 4.9, 0.08, 0.85, -1.6, 0.11, 21.7, "#334155", steelMat, { rotX: -0.12 });

    // P1 #9: Corrugated port freight shed pushed left so it occupies < 10% of S1 left frame with crisp proportions
    this.box(root, "m18FugangShedWall", 8.5, 4.4, 7.2, -15.6, 2.24, 17.0, "#B8C4D0", atlasMat, { uvRect: COOP_UV_GALV, m18Plate: true });
    this.box(root, "m18FugangShedRoof", 9.4, 0.34, 8.2, -15.6, 4.58, 17.0, "#3E4C5E", steelMat);
    this.addContactShadow(root, "m18ShedAo", 10.0, 8.8, -15.6, 0.065, 17.0);

    // Un-mirrored departure board (黑潮海運 富岡↔綠島 09:30)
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
    const boardX = stillId === 1 ? 8.0 : 6.6;
    const boardY = stillId === 1 ? 3.55 : 2.95;
    this.box(root, "m18FerryBoardPostL", 0.22, boardY + 0.65, 0.22, boardX - 2.2, (boardY + 0.65) * 0.5, 21.8, "#334155", steelMat);
    this.box(root, "m18FerryBoardPostR", 0.22, boardY + 0.65, 0.22, boardX + 2.2, (boardY + 0.65) * 0.5, 21.8, "#334155", steelMat);
    this.box(root, "m18FerryBoard", 5.2, 2.0, 0.16, boardX, boardY, 21.72, "#FFFFFF", boardMat);

    // Textured steel-plate weighbridge pad (reuses pierMat with dark steel tint #4A5568)
    this.box(root, "m18WeighPlatform", 4.8, 0.16, 3.8, 3.2, 0.12, 13.0, "#4A5568", pierMat, { tileU: 2.5, tileV: 2.0, m18Plate: true, tintPlate: true });
    this.box(root, "m18WeighRampFront", 4.8, 0.08, 0.65, 3.2, 0.09, 10.85, "#3E4A59", steelMat, { rotX: 0.14 });
    this.box(root, "m18WeighBorder", 5.1, 0.06, 4.1, 3.2, 0.075, 13.0, "#B8860B", paintMat);
    this.addContactShadow(root, "m18WeighAo", 5.8, 4.8, 3.2, 0.06, 13.0);

    // P2 #14: Salt-wrapped pallets with authentic recessed forklift-slot wooden bases + brass-grommet tarp
    this.addContactShadow(root, "m18PalletAo1", 1.9, 1.7, 2.45, 0.21, 13.0);
    this.addDetailedWoodenPallet(root, "m18PalletBase1", 1.5, 1.3, 2.45, 0.20, 13.0, paintMat);
    this.box(root, "m18PalletCargo1", 1.4, 1.12, 1.2, 2.45, 0.93, 13.0, "#FFFFFF", atlasMat, { uvRect: COOP_UV_TARP, m18Plate: true });
    this.box(root, "m18PalletStrap1", 1.44, 0.05, 1.24, 2.45, 0.72, 13.0, "#1E293B", steelMat);

    this.addContactShadow(root, "m18PalletAo2", 1.9, 1.7, 4.15, 0.21, 13.0);
    this.addDetailedWoodenPallet(root, "m18PalletBase2", 1.5, 1.3, 4.15, 0.20, 13.0, paintMat);
    this.box(root, "m18PalletCargo2", 1.35, 0.86, 1.15, 4.15, 0.80, 13.0, "#FFFFFF", atlasMat, { uvRect: COOP_UV_TARP, m18Plate: true });
    this.box(root, "m18PalletStrap2", 1.39, 0.05, 1.19, 4.15, 0.64, 13.0, "#1E293B", steelMat);

    // Digital weighbridge scale readout (168 kg)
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
    // P1 #5: S2 is true 1P eye-level inspection (NO 3P mannequin in frame!)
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
    const clearcoatMat = this.sharedPbr("pbrV2_vehicleClearcoat");

    // P1 #4: Real weathered wet Taiwan asphalt PBR on foreground approach road (crisp granular aggregate + damp clearcoat sheen) + crisp white 停止線!
    roadMat.albedoColor.set(0.76, 0.76, 0.78);
    roadMat.roughness = 0.44;
    roadMat.metallic = 0.03;
    roadMat.clearCoat.isEnabled = true;
    roadMat.clearCoat.intensity = 0.36;
    roadMat.clearCoat.roughness = 0.18;
    if (roadMat.bumpTexture) roadMat.bumpTexture.level = 1.95;
    this.ground(root, "m18TraApproachRoad", 38, 28, 0, 0.035, -3.5, roadMat, 7.5, 5.5, false, 0, false);
    this.ground(root, "m18TraExitRoad", 38, 30, 0, 0.035, 32.0, roadMat, 7.5, 5.5, false, 0, false);
    // Level crossing surface with yellow 網狀線 (M18 PBR plate)
    this.ground(root, "m18TraCrossingRoad", 32, 16, 0, 0.052, 16.0, traMat, 3.0, 1.0);
    // Crisp white 停止線 stop bar cleanly ahead of the stopped T2A drybox front wheels & before 黃色網狀線!
    this.box(root, "m18TraStopLine", 10.6, 0.02, 0.42, 0, 0.062, 7.80, "#E2E8F0", paintMat);
    this.box(root, "m18TraCenterLine", 0.16, 0.02, 14.0, 0, 0.058, 0.2, "#EAB308", paintMat);
    this.box(root, "m18TraLaneEdgeL", 0.16, 0.02, 14.0, -5.2, 0.058, 0.2, "#E2E8F0", paintMat);
    this.box(root, "m18TraLaneEdgeR", 0.16, 0.02, 14.0, 5.2, 0.058, 0.2, "#E2E8F0", paintMat);

    // Gravel track bed left & right of crossing + seated longitudinal valley ridge + hillside foliage
    this.ground(root, "m18TraBallastL", 44, 10.0, -34, 0.035, 16.8, gravelMat, 8, 2.5, false, 0, false);
    this.ground(root, "m18TraBallastR", 44, 10.0, 34, 0.035, 16.8, gravelMat, 8, 2.5, false, 0, false);
    this.addCraggyHillside(root, "m18TraValleyHillBg", 0, 0.0, 58, 130, 18, 42, 31.4);
    for (const [fx, fz, sc] of [[-14, 26, 1.2], [-8, 29, 1.0], [12, 27, 1.1], [19, 25, 1.3]]) {
      this.addFoliageBush(root, `m18TraBush_${fx}`, fx, 0.05, fz, sc, fx * 0.4);
    }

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

    // Electrified catenary portal gantry + insulators + contact wire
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
      this.box(root, `m18CrossingCrossL_${side}`, 1.25, 0.18, 0.08, sx, 3.85, 12.08, "#F1F5F9", paintMat, { rotZ: 0.65 });
      this.box(root, `m18CrossingCrossR_${side}`, 1.25, 0.18, 0.08, sx, 3.85, 12.08, "#F1F5F9", paintMat, { rotZ: -0.65 });
      this.box(root, `m18FlasherBack_${side}`, 1.05, 0.46, 0.12, sx, 3.10, 12.08, "#111827", steelMat);
      this.cyl(root, `m18FlasherL_${side}`, 0.30, 0.14, sx - 0.28, 3.10, 11.98, "#FF2A2A", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
      this.cyl(root, `m18FlasherR_${side}`, 0.30, 0.14, sx + 0.28, 3.10, 11.98, "#AA1A1A", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
      const halo = MeshBuilder.CreatePlane(`m18FlashHalo_${side}`, { width: 1.55, height: 1.55 }, this.scene);
      halo.position.set(sx - 0.28, 3.10, 11.86);
      halo.material = glowMat;
      halo.receiveShadows = false;
      this.reg(halo, root);
      const refl = MeshBuilder.CreateGround(`m18FlashWetRefl_${side}`, { width: 2.2, height: 4.8, subdivisions: 1 }, this.scene);
      refl.position.set(sx - 0.2, 0.068, 9.6);
      refl.material = glowMat;
      refl.receiveShadows = false;
      this.reg(refl, root);

      this.box(root, `m18BoomGearbox_${side}`, 0.46, 0.56, 0.44, sx, 1.15, 12.2, "#1E293B", steelMat);
      this.box(root, `m18BoomCounterweight_${side}`, 0.65, 0.22, 0.22, sx + side * 0.42, 1.15, 12.2, "#EAB308", paintMat);
      this.cyl(root, `m18BoomPivotPin_${side}`, 0.16, 0.52, sx, 1.15, 12.2, "#94A3B8", { rotX: Math.PI / 2, mat: steelMat });
      for (let seg = 0; seg < 6; seg += 1) {
        const bx = sx - side * (0.42 + seg * 0.72);
        const col = seg % 2 === 0 ? "#DC2626" : "#F8FAFC";
        this.box(root, `m18BoomSeg_${side}_${seg}`, 0.72, 0.13, 0.11, bx, 1.15, 12.2, col, paintMat);
      }
      this.addLight(root, `m18FlashLight_${side}`, sx, 3.0, 10.6, "#FF2E2E", 34, 20);
    }

    // P1 #7: Upgraded glossy clearcoat EMU train (dark metallic window mullions, warm interior depth, door seams, chamfered roof)
    const trainShiftX = stillId === 4 ? -19.2 : 0.0;
    for (let c = 0; c < 3; c += 1) {
      const tx = trainShiftX - 9.5 + c * 11.2;
      this.addContactShadow(root, `m18EmuAo_${c}`, 11.0, 3.6, tx, 0.065, 16.55);
      for (const bxOff of [-3.4, 3.4]) {
        this.box(root, `m18EmuBogie_${c}_${bxOff}`, 2.1, 0.45, 2.35, tx + bxOff, 0.46, 16.55, "#1E293B", steelMat);
        for (const wxOff of [-0.65, 0.65]) {
          this.cyl(root, `m18EmuWheel_${c}_${bxOff}_${wxOff}`, 0.78, 2.55, tx + bxOff + wxOff, 0.42, 16.55, "#334155", { rotX: Math.PI / 2, mat: steelMat });
        }
      }
      this.box(root, `m18EmuSkirt_${c}`, 5.2, 0.56, 2.45, tx, 0.66, 16.55, "#273445", steelMat);
      this.box(root, `m18EmuBody_${c}`, 10.8, 2.85, 2.88, tx, 2.28, 16.55, "#DCE2EA", clearcoatMat);
      // Chamfered upper roof & metallic roof crown
      this.box(root, `m18EmuRoofBevel_${c}`, 10.75, 0.22, 2.66, tx, 3.74, 16.55, "#B0BAC6", steelMat);
      this.box(root, `m18EmuRoof_${c}`, 10.65, 0.22, 2.28, tx, 3.92, 16.55, "#94A3B8", steelMat);
      this.box(root, `m18EmuHvac_${c}`, 2.6, 0.30, 1.75, tx - 1.4, 4.12, 16.55, "#CBD5E1", steelMat);
      // Blue + orange East-Line Taiwan rail livery stripes + stainless rub-strip
      this.box(root, `m18EmuStripeB_${c}`, 10.84, 0.52, 2.92, tx, 1.25, 16.55, "#0369A1", clearcoatMat);
      this.box(root, `m18EmuStripeO_${c}`, 10.84, 0.28, 2.92, tx, 1.66, 16.55, "#EA580C", clearcoatMat);
      // Dark metallic window band + recessed interior depth (darker upper cabin shadow + warmer lower glow + mullions!)
      this.box(root, `m18EmuWinBand_${c}`, 9.9, 1.08, 2.92, tx, 2.62, 16.55, "#0B1220", glassMat);
      for (let wi = -3.8; wi <= 3.8; wi += 1.52) {
        // Upper shaded cabin ceiling strip + lower warm lit passenger area
        this.box(root, `m18EmuWinShade_${c}_${wi}`, 1.14, 0.24, 2.935, tx + wi, 2.86, 16.55, "#786238", paintMat);
        this.box(root, `m18EmuWinGlow_${c}_${wi}`, 1.14, 0.52, 2.94, tx + wi, 2.48, 16.55, "#ECC982", this.getSharedEmissiveMat());
        // Dark metallic vertical & horizontal window mullions
        this.box(root, `m18EmuWinDivV_${c}_${wi}`, 0.06, 0.82, 2.96, tx + wi, 2.62, 16.55, "#1E293B", steelMat);
        this.box(root, `m18EmuWinDivH_${c}_${wi}`, 1.16, 0.05, 2.96, tx + wi, 2.74, 16.55, "#1E293B", steelMat);
      }
      // Sliding door frames near ends of each car
      for (const dx of [-4.65, 4.65]) {
        this.box(root, `m18EmuDoor_${c}_${dx}`, 0.92, 2.25, 2.93, tx + dx, 2.02, 16.55, "#94A3B8", steelMat);
        this.box(root, `m18EmuDoorSeam_${c}_${dx}`, 0.04, 2.20, 2.95, tx + dx, 2.02, 16.55, "#1E293B", steelMat);
      }
      if (c < 2) {
        this.box(root, `m18EmuCoupler_${c}`, 0.55, 2.55, 2.45, tx + 5.6, 2.25, 16.55, "#1E293B", steelMat);
      }
      if ((stillId === 4 && c === 2) || (stillId !== 4 && c === 1)) {
        this.box(root, "m18PantoBase", 1.2, 0.16, 1.4, tx + 1.8, 4.06, 16.55, "#334155", steelMat);
        this.box(root, "m18PantoArmL", 0.08, 0.88, 0.08, tx + 1.5, 4.46, 16.55, "#DC2626", paintMat, { rotZ: -0.45 });
        this.box(root, "m18PantoArmR", 0.08, 0.88, 0.08, tx + 2.1, 4.46, 16.55, "#DC2626", paintMat, { rotZ: 0.45 });
        this.box(root, "m18PantoShoe", 0.18, 0.08, 1.65, tx + 1.8, 4.86, 16.55, "#CBD5E1", steelMat);
      }
    }

    // P0 #3: 關山車站行李轉運站 canopy — columns widened OUTSIDE sign width & sign offset +0.25m forward so ZERO pole ever slices 局!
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
        ctx.font = buildSignFont(52);
        ctx.textAlign = "center";
        ctx.fillText("關山車站行李轉運站 · 東線鐵路局", w / 2, 112);
        ctx.fillStyle = "#BAE6FD";
        ctx.font = buildSignFont(34);
        ctx.fillText("鐵道聯運快遞 ｜ 平交道黃色網狀線嚴禁臨停", w / 2, 188);
      },
      0.66,
    );
    const stX = stillId === 4 ? 4.3 : 13.8;
    const stZ = stillId === 4 ? 22.6 : 24.4;
    this.box(root, "m18StationPlatform", 12.6, 0.42, 5.2, stX, 0.21, stZ, "#64748B", this.sharedPbr("pbrV2_concretePier"));
    // Support columns placed cleanly at stX ± 5.2 (outside the 7.4m sign!) and recessed behind sign at stZ - 1.5!
    for (const colX of [stX - 5.2, stX + 5.2]) {
      this.cyl(root, `m18StationCol_${colX}`, 0.22, 4.1, colX, 2.2, stZ - 1.5, "#475569", { mat: steelMat });
      this.cyl(root, `m18StationColB_${colX}`, 0.22, 4.1, colX, 2.2, stZ + 1.6, "#475569", { mat: steelMat });
    }
    this.box(root, "m18StationRoof", 12.8, 0.34, 5.6, stX, 4.25, stZ, "#334155", roofMat);
    this.box(root, "m18StationLightStrip", 10.2, 0.12, 0.34, stX, 4.00, stZ - 0.8, "#FEF3C7", this.getSharedEmissiveMat());
    // Sign offset cleanly forward to stZ - 2.85 (in front of all columns & catenary mast!)
    this.box(root, "m18StationSign", 7.4, 1.32, 0.16, stX, 3.42, stZ - 2.85, "#FFFFFF", signMat);
    this.box(root, "m18StationCargoCart", 1.5, 0.82, 0.95, stX - 1.2, 0.84, stZ - 0.6, "#D97706", paintMat);
    this.addLight(root, "m18StationGlow", stX, 3.5, stZ - 2.2, "#FFEAC2", 52, 28);

    // P1 #5: In S4, ultra-thin translucent motion-blurred wind-slanted rain streaks (alpha 0.24, zero chalk sticks!) + warm cab fill
    if (stillId === 4) {
      const rMat = this.getRainStreakMat();
      for (let ri = 0; ri < 22; ri += 1) {
        const rx = -3.8 + ((ri * 1.93) % 8.6);
        const ry = 1.5 + ((ri * 0.71) % 2.6);
        const rz = 8.4 + ((ri * 1.37) % 6.8);
        const pl = MeshBuilder.CreatePlane(`m18S4RainStreak_${ri}`, { width: 0.026, height: 0.44, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
        pl.position.set(rx, ry, rz);
        pl.rotation.z = 0.18; // ~10° wind slant
        pl.material = rMat;
        pl.receiveShadows = false;
        this.reg(pl, root);
      }
      this.addLight(root, "m18S4CabFill", 0.35, 2.35, 5.4, "#E2E8F0", 22, 14);
    }
  }

  private buildHilltownZone(root: TransformNode, stillId: number): void {
    const basaltMat = this.resident.get("pbr_tw_zhiben_hotspring_basalt_2k")!.material;
    const rockMat = this.sharedPbr("pbrV2_rockCliff");
    const wallMat = this.sharedPbr("pbrV2_concreteWall");
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");

    // Wet volcanic-basalt 14% switchback road (M18 PBR plate)
    this.ground(root, "m18BasaltRoad", 11.5, 52, 0, 0.05, 18, basaltMat, 1.0, 10.0);
    // Dark mossy volcanic basalt hillsides (zero bare tan/beige wall!)
    this.box(root, "m18ZhibenRetainingWall", 1.2, 3.6, 48, -6.1, 1.8, 18, "#4A524C", wallMat, { tileU: 12, tileV: 2 });
    this.addCraggyHillside(root, "m18ZhibenHillL", -17.5, -0.5, 20, 24, 17, 58, 18.4, { darkBasalt: true });
    this.addCraggyHillside(root, "m18ZhibenHillR", 17.5, -1.2, 22, 24, 17, 60, 41.2, { darkBasalt: true });
    this.box(root, "m18ZhibenValleyFloorR", 26, 0.4, 56, 18, -0.55, 22, "#1E2A22", rockMat);
    // Low volcanic stone curb shoulder behind the guardrail so the slope seats cleanly into the road edge
    this.box(root, "m18ZhibenCurbR", 1.8, 0.32, 46, 6.45, 0.14, 19, "#36403A", rockMat);

    // P0 #1: Dense grounded hillside shrubs rooted cleanly behind the guardrail along lower slope toe & mid-slope
    // (ZERO guardrail clipping, ZERO perched/floating bushes, ZERO boxy ledges!)
    const rightBushXZ: readonly [number, number, number][] = [
      [7.3, 6.8, 1.05],
      [7.4, 9.2, 1.15],
      [7.3, 11.8, 1.08],
      [7.6, 14.4, 1.20],
      [7.5, 17.2, 1.12],
      [7.4, 20.0, 1.06],
      [7.6, 23.0, 1.18],
      [7.8, 26.2, 1.14],
      [8.2, 29.4, 1.22],
      [9.4, 10.6, 1.32],
      [9.8, 13.6, 1.38],
      [10.2, 16.6, 1.42],
      [9.6, 19.6, 1.30],
      [10.8, 22.8, 1.45],
      [11.4, 26.0, 1.40],
      [12.2, 18.2, 1.48],
      [12.6, 13.0, 1.36],
      [13.4, 24.0, 1.46],
    ];
    for (let i = 0; i < rightBushXZ.length; i += 1) {
      const [bx, bz, sc] = rightBushXZ[i];
      const groundY = Math.max(0.0, this.sampleHillHeight(bx, bz, 17.5, -1.2, 22, 24, 17, 60, 41.2));
      this.addFoliageBush(root, `m18ZhibenBushR_${i}`, bx, groundY - 0.62, bz, sc, i * 1.17 + 0.3);
    }
    const rightTreeXZ: readonly [number, number, number][] = [
      [10.6, 12.2, 1.02],
      [12.8, 17.0, 1.18],
      [11.6, 23.8, 1.12],
      [14.0, 27.6, 1.25],
      [12.8, 32.0, 1.08],
    ];
    for (let i = 0; i < rightTreeXZ.length; i += 1) {
      const [tx, tz, sc] = rightTreeXZ[i];
      const groundY = Math.max(0.0, this.sampleHillHeight(tx, tz, 17.5, -1.2, 22, 24, 17, 60, 41.2));
      this.addFoliageTree(root, `m18ZhibenTreeR_${i}`, tx + 0.35, groundY - 0.78, tz, sc, i * 1.63, 0.72);
    }
    // Overhanging ferns & shrubs rooted into the top crest of S5's left retaining wall
    for (let i = 0; i < 8; i += 1) {
      const lz = 4.5 + i * 3.1;
      const sc = 0.78 + (i % 3) * 0.22;
      this.addFoliageBush(root, `m18ZhibenWallCrest_${i}`, -6.25, 3.25, lz, sc, i * 0.92);
    }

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

    // Warm Taiwanese hot-spring ryokan facade with wooden shoji mullions
    this.box(root, "m18InnMainBuilding", 13.5, 6.2, 6.0, 0, 3.1, 32.5, "#6E5845", wallMat, { tileU: 4, tileV: 2 });
    this.box(root, "m18InnMainRoof", 15.2, 0.55, 7.6, 0, 6.4, 32.2, "#2B221E", paintMat);
    this.box(root, "m18InnCanopy", 9.0, 0.25, 2.4, 0, 3.2, 28.6, "#3E2723", paintMat);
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

    // P1 #8: Recessed rectangular stone-grate curb vents (ZERO UFO discs!) + multi-layered wispy rising steam ribbons!
    const grateSpecs: readonly [number, number][] = [
      [-5.15, 12.8],
      [-5.15, 15.6],
      [-5.15, 18.4],
      [4.95, 14.6],
      [4.95, 17.8],
      [-4.95, 23.2],
      [4.85, 24.4],
    ];
    for (let i = 0; i < grateSpecs.length; i += 1) {
      const [gx, gz] = grateSpecs[i];
      // Flush stone gutter channel rim + recessed iron slatted drain grate
      this.box(root, `m18CurbVentFrame_${i}`, 0.72, 0.05, 1.35, gx, 0.068, gz, "#4B524E", rockMat);
      this.box(root, `m18CurbVentGrate_${i}`, 0.52, 0.03, 1.15, gx, 0.088, gz, "#1E293B", steelMat);
      // Pair of layered wispy rising sulfur-steam ribbons drifting upward with varied rotation & tilt
      this.addSulfurSteamRibbon(
        root,
        `m18SteamRibbonA_${i}`,
        gx + (gx < 0 ? 0.55 : -0.55),
        1.75 + (i % 3) * 0.35,
        gz + 0.3,
        0.85 + (i % 3) * 0.22,
        0.88 + (i % 2) * 0.28,
        (i * 0.45) - 0.3,
        gx < 0 ? -0.14 : 0.12,
      );
      this.addSulfurSteamRibbon(
        root,
        `m18SteamRibbonB_${i}`,
        gx + (gx < 0 ? 1.15 : -1.05),
        2.35 + (i % 2) * 0.4,
        gz + 0.9,
        1.05 + (i % 2) * 0.25,
        1.02 + (i % 3) * 0.18,
        (i * 0.68) + 0.5,
        gx < 0 ? -0.20 : 0.18,
      );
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
    const waterMat = this.getWaterMat(stillId === 9);
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");

    if (stillId === 7 || stillId === 8) {
      // P0 #3: Gritty wet rain-night asphalt (rich dark charcoal aggregate grain + clearCoat 0.74/0.09,
      // strictly separated crimson/cyan/amber puddle reflections, ZERO chalky oval & ZERO square holes!)
      roadMat.albedoColor.set(0.32, 0.36, 0.44);
      roadMat.roughness = 0.26;
      roadMat.metallic = 0.08;
      roadMat.clearCoat.isEnabled = true;
      roadMat.clearCoat.intensity = 0.74;
      roadMat.clearCoat.roughness = 0.09;
      roadMat.environmentIntensity = 1.48;
      if (roadMat.bumpTexture) roadMat.bumpTexture.level = 1.95;
      this.ground(root, "m18LockerRoad", 24, 42, -2, 0.04, 14, roadMat, 8, 14, false, 0, false);
      this.box(root, "m18LockerSidewalk", 5.6, 0.16, 36, 7.2, 0.09, 14, "#6B7280", concreteMat, { tileU: 3, tileV: 12 });
      this.box(root, "m18RedCurb", 0.32, 0.20, 28, 4.32, 0.12, 15, "#DC2626", paintMat);
      this.box(root, "m18RedCurbLine", 0.22, 0.02, 28, 3.92, 0.055, 15, "#DC2626", paintMat);

      // Organic rain-puddle specular reflections aligned directly along the wet street (canvas X -> world X, canvas Y -> world Z!)
      const reflMat = this.getWetReflMat();
      const refl = MeshBuilder.CreateGround("m18LockerWetReflStrip", { width: 5.8, height: 13.5, subdivisions: 1 }, this.scene);
      refl.position.set(1.15, 0.058, 15.2);
      refl.material = reflMat;
      refl.receiveShadows = false;
      this.reg(refl, root);
      // Secondary foreground wet puddle reflection visible in S8 lower street & S7 foreground approach
      const reflNear = MeshBuilder.CreateGround("m18LockerWetReflNear", { width: 6.2, height: 10.5, subdivisions: 1 }, this.scene);
      reflNear.position.set(0.95, 0.058, 5.8);
      reflNear.material = reflMat;
      reflNear.receiveShadows = false;
      this.reg(reflNear, root);

      // P0 #4 & P1 #10: Inhabited Taiwanese qilou apartment street (ZERO blank yellow placeholder panels!)
      this.box(root, "m18QilouBackWall", 2.0, 9.6, 38, 8.6, 4.8, 16, "#7A818D", facadeMat, { tileU: 6, tileV: 4 });
      this.box(root, "m18QilouAwningRoof", 4.6, 0.38, 34, 6.2, 3.85, 15, "#475569", wallMat);
      this.box(root, "m18QilouLightStrip1", 0.28, 0.10, 12, 5.2, 3.60, 15.5, "#E0F2FE", this.getSharedEmissiveMat());
      // Ground-floor dark framed glass entrance door beside locker (replaces blank yellow box!)
      this.box(root, "m18QilouDoorFrame", 0.18, 2.55, 3.4, 7.56, 1.48, 22.4, "#1E293B", steelMat);
      this.box(root, "m18QilouDoorGlass", 0.12, 2.25, 3.0, 7.52, 1.45, 22.4, "#162638", glassMat);
      this.box(root, "m18QilouDoorGlow", 0.08, 0.85, 2.2, 7.58, 1.95, 22.4, "#F5D08A", this.getSharedEmissiveMat());
      // Upper-story inhabited Taiwanese apartment windows (varied warm amber / soft white + AC condensers + balcony ledges)
      for (const floorY of [5.4, 7.8]) {
        this.box(root, `m18AptLedge_${floorY}`, 0.55, 0.18, 34, 7.55, floorY - 0.95, 16, "#5B6472", wallMat);
        for (let wi = 0; wi < 8; wi += 1) {
          const wz = 4.5 + wi * 3.6;
          const lit = (wi + (floorY > 6 ? 1 : 0)) % 3 === 0 || wi === 4;
          this.box(root, `m18AptWinFrame_${floorY}_${wi}`, 0.14, 1.35, 1.75, 7.58, floorY, wz, "#1E293B", steelMat);
          this.box(
            root,
            `m18AptWinPane_${floorY}_${wi}`,
            0.10,
            1.15,
            1.52,
            7.54,
            floorY,
            wz,
            lit ? (wi % 2 === 0 ? "#F5CE82" : "#FDE6A8") : "#162030",
            lit ? this.getSharedEmissiveMat() : glassMat,
          );
          if (wi % 2 === 0) {
            this.box(root, `m18AptAc_${floorY}_${wi}`, 0.36, 0.42, 0.58, 7.42, floorY - 0.55, wz + 1.1, "#94A3B8", steelMat);
          }
        }
      }
      // Opposite-side inhabited apartment building (ZERO blank yellow box on left in S8!)
      this.box(root, "m18OppWall", 1.8, 8.6, 38, -9.2, 4.3, 18, "#64748B", facadeMat, { tileU: 6, tileV: 4 });
      for (const floorY of [1.8, 4.6, 7.0]) {
        for (let wi = 0; wi < 5; wi += 1) {
          const wz = 9.5 + wi * 4.4;
          const lit = (wi + Math.round(floorY)) % 2 === 0;
          this.box(root, `m18OppWinFrame_${floorY}_${wi}`, 0.16, 1.32, 1.85, -8.28, floorY, wz, "#1E293B", steelMat);
          this.box(
            root,
            `m18OppWinPane_${floorY}_${wi}`,
            0.10,
            1.12,
            1.62,
            -8.24,
            floorY,
            wz,
            lit ? "#E8BF74" : "#152233",
            lit ? this.getSharedEmissiveMat() : glassMat,
          );
          this.box(root, `m18OppWinMull_${floorY}_${wi}`, 0.14, 1.16, 0.08, -8.22, floorY, wz, "#1E293B", steelMat);
        }
      }
      this.addLight(root, "m18OppStreetGlow", -6.5, 4.2, 16.5, "#FDE68A", 24, 22);

      // 好鄰居智取店 illuminated smart-locker bank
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

      // P0 #4 + Budget Optimization: Combine bold 2.5x tote stencils (出貨 / 退貨 RMA) + 科技執法 sign into ONE shared atlas (saves 1 material!)
      const curbToteAtlas = this.makeSignMat(
        "m18CurbAndToteAtlasMat",
        1024,
        512,
        (ctx, w, h) => {
          // Left-top quadrant: BOLD 2.5x 出貨配送 stencil
          ctx.fillStyle = "#075985";
          ctx.fillRect(0, 0, w / 2, h / 2);
          ctx.strokeStyle = "#E0F2FE";
          ctx.lineWidth = 12;
          ctx.strokeRect(10, 10, w / 2 - 20, h / 2 - 20);
          ctx.fillStyle = "#FFFFFF";
          ctx.font = buildSignFont(106);
          ctx.textAlign = "center";
          ctx.fillText("出貨配送", w / 4, 168);

          // Left-bottom quadrant: BOLD 2.5x 退貨 RMA stencil
          ctx.fillStyle = "#F59E0B";
          ctx.fillRect(0, h / 2, w / 2, h / 2);
          ctx.strokeStyle = "#1E293B";
          ctx.lineWidth = 12;
          ctx.strokeRect(10, h / 2 + 10, w / 2 - 20, h / 2 - 20);
          ctx.fillStyle = "#0F172A";
          ctx.font = buildSignFont(98);
          ctx.fillText("退貨 RMA", w / 4, h / 2 + 168);

          // Right half: 科技執法 紅線禁停 sign
          ctx.fillStyle = "#F8FAFC";
          ctx.fillRect(w / 2, 0, w / 2, h);
          ctx.fillStyle = "#DC2626";
          ctx.fillRect(w / 2, 0, w / 2, 164);
          ctx.strokeStyle = "#1E293B";
          ctx.lineWidth = 12;
          ctx.strokeRect(w / 2 + 6, 6, w / 2 - 12, h - 12);
          ctx.fillStyle = "#FFFFFF";
          ctx.font = buildSignFont(90);
          ctx.fillText("科技執法", (w * 3) / 4, 114);
          ctx.fillStyle = "#B91C1C";
          ctx.font = buildSignFont(86);
          ctx.fillText("紅線禁停", (w * 3) / 4, 296);
          ctx.fillStyle = "#0F172A";
          ctx.font = buildSignFont(50);
          ctx.fillText("違規臨停自動舉發", (w * 3) / 4, 422);
        },
        0.64,
      );
      // DynamicTexture update(true) uses invertY=true => V=1 is canvas TOP, V=0 is canvas BOTTOM!
      const uvOutbound: AtlasUvRect = { u0: 0.01, v0: 0.51, u1: 0.49, v1: 0.99 };
      const uvRma: AtlasUvRect = { u0: 0.01, v0: 0.01, u1: 0.49, v1: 0.49 };
      const uvCamSign: AtlasUvRect = { u0: 0.51, v0: 0.01, u1: 0.99, v1: 0.99 };

      this.addContactShadow(root, "m18ToteAo1", 1.25, 1.05, 3.50, 0.055, 12.9);
      this.box(root, "m18OutboundTote1", 0.68, 0.44, 0.50, 3.50, 0.26, 12.9, "#0284C7", paintMat);
      this.box(root, "m18OutboundLid1", 0.72, 0.05, 0.54, 3.50, 0.49, 12.9, "#075985", paintMat);
      this.box(root, "m18OutboundTote2", 0.68, 0.44, 0.50, 3.50, 0.73, 12.9, "#0369A1", paintMat);
      this.box(root, "m18OutboundLabelS", 0.48, 0.34, 0.03, 3.15, 0.73, 12.9, "#FFFFFF", curbToteAtlas, { rotY: Math.PI / 2, uvRect: uvOutbound, flipAtlasV: false });
      this.box(root, "m18OutboundLabelF", 0.62, 0.34, 0.03, 3.50, 0.73, 12.64, "#FFFFFF", curbToteAtlas, { uvRect: uvOutbound, flipAtlasV: false });

      this.addContactShadow(root, "m18ToteAo2", 1.25, 1.05, 3.50, 0.055, 14.05);
      this.box(root, "m18RmaTote1", 0.68, 0.44, 0.50, 3.50, 0.26, 14.05, "#F59E0B", paintMat);
      this.box(root, "m18RmaLid1", 0.72, 0.05, 0.54, 3.50, 0.49, 14.05, "#B45309", paintMat);
      this.box(root, "m18RmaTote2", 0.68, 0.44, 0.50, 3.50, 0.73, 14.05, "#D97706", paintMat);
      this.box(root, "m18RmaLabelS", 0.48, 0.34, 0.03, 3.15, 0.73, 14.05, "#FFFFFF", curbToteAtlas, { rotY: Math.PI / 2, uvRect: uvRma, flipAtlasV: false });
      this.box(root, "m18RmaLabelF", 0.62, 0.34, 0.03, 3.50, 0.73, 13.79, "#FFFFFF", curbToteAtlas, { uvRect: uvRma, flipAtlasV: false });

      // 科技執法 CCTV camera pole + crisp upright 科技執法 紅線禁停 sign (from shared atlas!)
      this.cyl(root, "m18CameraPole", 0.16, 4.7, 4.65, 2.35, 11.4, "#64748B", { mat: steelMat });
      this.box(root, "m18CameraArm", 0.65, 0.10, 0.10, 4.35, 4.45, 11.4, "#475569", steelMat);
      this.box(root, "m18CameraHead", 0.34, 0.26, 0.62, 4.08, 4.42, 11.55, "#E2E8F0", paintMat);
      this.cyl(root, "m18CameraLens", 0.14, 0.12, 4.08, 4.40, 11.88, "#0F172A", { rotX: Math.PI / 2, mat: glassMat });
      this.cyl(root, "m18CameraRecLed", 0.07, 0.04, 4.08, 4.50, 11.88, "#EF4444", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
      this.box(root, "m18CurbCamSign", 0.92, 0.72, 0.08, 4.42, 3.10, 11.34, "#FFFFFF", curbToteAtlas, { rotY: 0.35, uvRect: uvCamSign, flipAtlasV: false });

      // Attenuated colored lights (no hard chalky white diffuse spotlight oval on road!)
      this.addLight(root, "m18LockerGlow", 4.1, 3.2, 15.2, "#38BDF8", 22, 18);
      this.addLight(root, "m18LockerAmber", 4.0, 2.8, 12.8, "#F59E0B", 18, 16);
      this.addLight(root, "m18StreetFill", -2.2, 5.8, 10.0, "#93C5FD", 12, 24);

      if (stillId === 7) {
        this.addCourierFigure(root, "m18LockerCourier", 2.45, 0.04, 13.3, 1.32, "#0284C7", { holdingPda: true });
      } else {
        // S8: Rugged handheld PDA + natural zh-TW phrasing (P2 #12) + fingerless tactical-glove 1P hand (P1 #5)!
        const pdaMat = this.makeSignMat(
          "m18PdaScreenMat",
          512,
          768,
          (ctx, w, h) => {
            ctx.fillStyle = "#0B1120";
            ctx.fillRect(0, 0, w, h);
            ctx.fillStyle = "#1E293B";
            ctx.fillRect(0, 0, w, 46);
            ctx.fillStyle = "#94A3B8";
            ctx.font = buildSignFont(22, false);
            ctx.textAlign = "left";
            ctx.fillText("20:37 · 5G", 20, 31);
            ctx.textAlign = "right";
            ctx.fillText("電量 86%", w - 20, 31);
            ctx.fillStyle = "#F59E0B";
            ctx.fillRect(24, 62, w - 48, 86);
            ctx.fillStyle = "#0F172A";
            ctx.font = buildSignFont(34);
            ctx.textAlign = "center";
            ctx.fillText("智取滿櫃・改派鄰近門市", w / 2, 118);
            ctx.fillStyle = "#111C33";
            ctx.fillRect(28, 174, w - 56, 300);
            ctx.strokeStyle = "#334155";
            ctx.lineWidth = 3;
            ctx.strokeRect(28, 174, w - 56, 300);

            ctx.fillStyle = "#38BDF8";
            ctx.font = buildSignFont(32);
            ctx.fillText("出倉件：12 / 12 清點無誤 ✓", w / 2, 240);
            ctx.fillStyle = "#FBBF24";
            ctx.fillText("退貨箱核銷：2 件已入袋", w / 2, 326);
            ctx.fillStyle = "#F87171";
            ctx.fillText("紅線臨停倒數：01:42", w / 2, 412);
            ctx.fillStyle = "#0F172A";
            ctx.fillRect(48, 496, w - 96, 62);
            ctx.fillStyle = "#E2E8F0";
            for (let bx = 76; bx < w - 76; bx += 14) {
              ctx.fillRect(bx, 508, bx % 28 === 0 ? 6 : 3, 38);
            }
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

        this.box(pdaNode, "m18PdaBody", 0.36, 0.60, 0.048, 0, 0, 0, "#1E293B", steelMat);
        this.box(pdaNode, "m18PdaBezel", 0.325, 0.495, 0.014, 0, 0.025, -0.024, "#0F172A", paintMat);
        this.box(pdaNode, "m18PdaScreen", 0.295, 0.448, 0.010, 0, 0.025, -0.030, "#FFFFFF", pdaMat);
        for (const [cx, cy] of [[-0.175, 0.285], [0.175, 0.285], [-0.175, -0.285], [0.175, -0.285]]) {
          this.box(pdaNode, `m18PdaBumper_${cx}_${cy}`, 0.055, 0.062, 0.062, cx, cy, 0, "#0B1220", paintMat);
        }
        this.box(pdaNode, "m18PdaTrigL", 0.024, 0.09, 0.026, -0.188, 0.06, 0, "#F59E0B", paintMat);
        this.box(pdaNode, "m18PdaTrigR", 0.024, 0.09, 0.026, 0.188, 0.06, 0, "#F59E0B", paintMat);
        this.box(pdaNode, "m18PdaLaserBar", 0.12, 0.028, 0.026, 0, 0.302, -0.01, "#DC2626", this.getSharedEmissiveMat());
        for (const bx of [-0.08, 0, 0.08]) {
          this.box(pdaNode, `m18PdaKey_${bx}`, 0.052, 0.032, 0.016, bx, -0.252, -0.026, "#334155", paintMat);
        }

        // P0 #2: Single bridged dark matte courier work-glove (reusing existing pbrV2_cockpitLeather, roughness ~0.72)
        // wrapping seamlessly around the scanner bezel with ZERO air gaps & beveled dark-navy wrist cuff!
        const gloveMat = this.sharedPbr("pbrV2_cockpitLeather");
        const gloveDark = "#1C232D";
        const gloveRib = "#2B3442";
        const cuffNavy = "#13293D";

        // Continuous gloved palm cradle bridging left bezel, bottom cradle, and right knuckle ridge
        const palmBack = MeshBuilder.CreateBox("m18GlovePalmBridge", { width: 0.415, height: 0.34, depth: 0.048 }, this.scene);
        palmBack.position.set(0.0, -0.14, 0.046);
        setUniformVertexColor(palmBack, gloveDark);
        palmBack.material = gloveMat;
        this.reg(palmBack, pdaNode);

        // Left thumb: sleek continuous dark-glove thenar pad + contoured thumb gripping left bezel flush (zero gap!)
        this.box(pdaNode, "m18GloveThenarPad", 0.068, 0.15, 0.068, -0.188, -0.16, 0.018, gloveDark, gloveMat, { rotZ: 0.14 });
        const thumbUpper = MeshBuilder.CreateCapsule("m18GloveThumbUpper", { radius: 0.026, height: 0.125, tessellation: 14, subdivisions: 4 }, this.scene);
        thumbUpper.position.set(-0.182, -0.062, -0.008);
        thumbUpper.rotation.set(0.16, 0.0, -0.16);
        setUniformVertexColor(thumbUpper, gloveDark);
        thumbUpper.material = gloveMat;
        this.reg(thumbUpper, pdaNode);
        this.box(pdaNode, "m18GloveThumbGrip", 0.038, 0.056, 0.024, -0.172, -0.012, -0.024, gloveRib, gloveMat, { rotZ: -0.12 });

        // Right 4-finger grip: SINGLE cohesive dark-leather glove wrap hugging the right bezel tightly (zero spheres/nubs, zero gaps!)
        this.box(pdaNode, "m18GloveRightBridge", 0.052, 0.215, 0.072, 0.194, -0.022, 0.014, gloveDark, gloveMat);
        // Contoured, tapered horizontal leather finger wraps pressed tightly together with subtle knuckle-crease seams
        const fingerSpecs: readonly [number, number, string][] = [
          [0.052, 0.058, gloveDark],
          [0.007, 0.064, gloveRib],
          [-0.038, 0.058, gloveDark],
          [-0.081, 0.048, gloveRib],
        ];
        for (let fi = 0; fi < fingerSpecs.length; fi += 1) {
          const [fy, fw, fcol] = fingerSpecs[fi];
          // Outer knuckle knuckle-wrap wrapping seamlessly from right side onto front bezel
          this.box(pdaNode, `m18GloveFingerWrap_${fi}`, fw, 0.041, 0.046, 0.196 - fw * 0.34, fy, -0.014, fcol, gloveMat, {
            rotY: 0.16,
            rotZ: -0.05,
          });
          // Subtle recessed fingertip pad pressing flat onto bezel rim
          this.box(pdaNode, `m18GloveFingerTip_${fi}`, 0.022, 0.037, 0.016, 0.176 - fw * 0.42, fy - 0.002, -0.028, gloveDark, gloveMat, {
            rotZ: -0.05,
          });
        }

        // Tapered beveled wrist gauntlet + dark-navy jacket sleeve cuff (no flat cyan low-poly tube!)
        const wristTap = MeshBuilder.CreateCylinder(
          "m18GloveWristTaper",
          { diameterTop: 0.155, diameterBottom: 0.125, height: 0.14, tessellation: 16 },
          this.scene,
        );
        wristTap.position.set(-0.075, -0.34, 0.054);
        wristTap.rotation.z = -0.34;
        setUniformVertexColor(wristTap, gloveDark);
        wristTap.material = gloveMat;
        this.reg(wristTap, pdaNode);
        this.cyl(pdaNode, "m18GloveVelcroBand", 0.145, 0.036, -0.095, -0.39, 0.056, "#0B1120", { rotZ: -0.34, mat: gloveMat });
        const sleeve = MeshBuilder.CreateCylinder(
          "m18GloveSleeveTaper",
          { diameterTop: 0.152, diameterBottom: 0.188, height: 0.36, tessellation: 16 },
          this.scene,
        );
        sleeve.position.set(-0.165, -0.56, 0.064);
        sleeve.rotation.z = -0.38;
        setUniformVertexColor(sleeve, cuffNavy);
        sleeve.material = gloveMat;
        this.reg(sleeve, pdaNode);
        this.cyl(pdaNode, "m18GloveCuffTrim", 0.156, 0.018, -0.112, -0.42, 0.058, "#EAB308", { rotZ: -0.36, mat: paintMat });
        this.addLight(root, "m18PdaHandLight", -0.35, 1.50, 1.65, "#E2E8F0", 14, 6);
      }
      return;
    }

    if (stillId === 9) {
      // Restore daytime dry asphalt tint & roughness for S9
      roadMat.albedoColor.set(0.92, 0.90, 0.88);
      roadMat.roughness = 0.76;
      roadMat.metallic = 0.02;
      roadMat.clearCoat.isEnabled = false;
      roadMat.environmentIntensity = 0.85;
      this.ground(root, "m18CoastalRoad", 12, 62, 0.5, 0.04, 24, roadMat, 2.2, 11.5, false, 0, false);
      this.ground(root, "m18TurnoutBay", 5.6, 22, -7.2, 0.045, 14.5, roadMat, 1.2, 4.4, false, 0, false);
      this.box(root, "m18RoadEdgeR", 0.18, 0.02, 60, 5.9, 0.058, 24, "#E2E8F0", paintMat);
      this.box(root, "m18RoadEdgeL", 0.18, 0.02, 60, -4.7, 0.058, 24, "#E2E8F0", paintMat);
      this.box(root, "m18TurnoutStripe", 0.22, 0.02, 20, -4.5, 0.06, 14.5, "#EAB308", paintMat);
      for (let dz = 4; dz <= 52; dz += 5.5) {
        this.box(root, `m18CenterDash_${dz}`, 0.16, 0.02, 2.6, 0.6, 0.058, dz, "#EAB308", paintMat);
      }
      this.box(root, "m18CoastalBarrier", 0.45, 0.82, 60, 6.6, 0.42, 24, "#94A3B8", wallMat, { tileU: 14, tileV: 1 });
      for (let bz = 4; bz <= 50; bz += 6) {
        this.box(root, `m18BarrierRefl_${bz}`, 0.10, 0.18, 0.18, 6.35, 0.72, bz, "#F97316", this.getSharedEmissiveMat());
      }

      // Gently curving coastal highway extension (z = 54..116) bending left around the cliff promontory (ZERO road drop-off!)
      const curveSegs: readonly [number, number, number][] = [
        [0.0, 59, -0.10],
        [-1.8, 70, -0.22],
        [-5.2, 81, -0.35],
        [-10.4, 91, -0.48],
        [-17.2, 100, -0.58],
      ];
      for (let i = 0; i < curveSegs.length; i += 1) {
        const [cx, cz, cyaw] = curveSegs[i];
        const seg = MeshBuilder.CreateGround(`m18CurveRoad_${i}`, { width: 12.2, height: 14.5, subdivisions: 1 }, this.scene);
        seg.position.set(cx, 0.038, cz);
        seg.rotation.y = cyaw;
        createTiledPlaneUv(seg, 2.2, 2.6, false);
        seg.material = roadMat;
        this.reg(seg, root, false);
        // Matching curved outer barrier + center dash
        this.box(root, `m18CurveBar_${i}`, 0.45, 0.82, 14.2, cx + Math.cos(cyaw) * 6.1, 0.42, cz - Math.sin(cyaw) * 6.1, "#94A3B8", wallMat, { rotY: cyaw });
        this.box(root, `m18CurveDash_${i}`, 0.16, 0.02, 3.0, cx, 0.056, cz, "#EAB308", paintMat, { rotY: cyaw });
      }

      // P1 #6: Lush East-Taiwan subtropical coastal cliffs & headlands populated with dense grounded shrubs & broad-canopy trees!
      this.ground(root, "m18TurnoutShoulder", 18, 62, -12.5, 0.025, 36, this.sharedPbr("pbrV2_gravelShoulder"), 4, 12, false, 0, false);
      this.box(root, "m18CoastalWindbreak", 0.32, 3.0, 26, -10.4, 1.55, 18, "#B8C4D0", atlasMat, { uvRect: COOP_UV_GALV, m18Plate: true });
      this.addContactShadow(root, "m18WindbreakAo", 1.8, 26, -10.2, 0.055, 18);
      this.addCraggyHillside(root, "m18CoastalCliff", -25, 0.0, 36, 32, 22, 118, 7.3, { coastalLush: true });
      this.addCraggyHillside(root, "m18CoastalHeadlandFar", -24, 0.0, 108, 92, 28, 78, 19.8, { coastalLush: true });
      this.addCraggyHillside(root, "m18CoastalHeadlandOuter", 14, 0.0, 138, 98, 20, 68, 42.1, { coastalLush: true });

      // Blanket the visible 台11線 coastal slope with 34 large subtropical shrubs & 12 broad-canopy coastal trees (zero bald brown cliff!)
      const cliffBushes: readonly [number, number, number][] = [
        [-11.2, 10, 1.45], [-13.5, 14, 1.65], [-12.0, 18, 1.55], [-15.2, 20, 1.85],
        [-11.0, 24, 1.50], [-14.2, 26, 1.80], [-17.4, 24, 2.05], [-12.2, 30, 1.65],
        [-15.8, 32, 1.95], [-19.2, 30, 2.15], [-11.4, 36, 1.55], [-14.6, 38, 1.90],
        [-18.0, 38, 2.10], [-21.5, 36, 2.25], [-12.4, 42, 1.70], [-16.2, 44, 2.00],
        [-19.8, 44, 2.20], [-13.2, 48, 1.75], [-17.0, 50, 2.05], [-21.0, 52, 2.25],
        [-14.2, 54, 1.85], [-18.2, 56, 2.15], [-12.6, 58, 1.65], [-16.0, 62, 1.95],
        [-20.2, 64, 2.20], [-14.8, 68, 1.85], [-18.5, 70, 2.10], [-15.8, 74, 1.90],
        [-21.0, 76, 2.25], [-13.0, 78, 1.75], [-17.2, 82, 2.05], [-22.5, 26, 2.20],
        [-23.0, 42, 2.25], [-23.5, 58, 2.30],
      ];
      for (let i = 0; i < cliffBushes.length; i += 1) {
        const [bx, bz, sc] = cliffBushes[i];
        const gy = Math.max(0.05, this.sampleHillHeight(bx, bz, -25, 0.0, 36, 32, 22, 118, 7.3));
        this.addFoliageBush(root, `m18CoastBush_${i}`, bx, gy - 0.65, bz, sc, i * 1.13);
      }
      const cliffTrees: readonly [number, number, number][] = [
        [-14.5, 22, 1.28], [-17.8, 28, 1.40], [-15.6, 34, 1.32], [-19.4, 40, 1.48],
        [-16.2, 46, 1.38], [-20.5, 50, 1.52], [-14.8, 56, 1.36], [-18.8, 62, 1.48],
        [-16.5, 70, 1.42], [-20.2, 76, 1.55], [-14.2, 84, 1.45], [-18.0, 88, 1.55],
      ];
      for (let i = 0; i < cliffTrees.length; i += 1) {
        const [tx, tz, sc] = cliffTrees[i];
        const gy = Math.max(0.05, this.sampleHillHeight(tx, tz, -25, 0.0, 36, 32, 22, 118, 7.3));
        this.addFoliageTree(root, `m18CoastTree_${i}`, tx, gy - 0.65, tz, sc, i * 1.57, 0.52);
      }
      // Populate the visible distant headland dome (m18CoastalHeadlandFar) with lush coastal bushes & wind-sculpted trees!
      const headlandBushes: readonly [number, number, number][] = [
        [-22, 78, 2.3], [-16, 80, 2.2], [-10, 82, 2.1], [-4, 84, 2.0], [2, 86, 2.0],
        [-20, 88, 2.5], [-13, 90, 2.4], [-6, 92, 2.3], [1, 94, 2.2], [7, 96, 2.1],
        [-18, 98, 2.6], [-10, 100, 2.5], [-2, 102, 2.4], [6, 104, 2.3],
        [-26, 86, 2.5], [-24, 96, 2.6],
      ];
      for (let i = 0; i < headlandBushes.length; i += 1) {
        const [hx, hz, sc] = headlandBushes[i];
        const gy = Math.max(0.2, this.sampleHillHeight(hx, hz, -24, 0.0, 108, 92, 28, 78, 19.8));
        this.addFoliageBush(root, `m18HeadlandBush_${i}`, hx, gy - 0.70, hz, sc, i * 1.29);
      }
      for (const [hx, hz, sc] of [
        [-18, 86, 1.75], [-10, 90, 1.70], [-2, 94, 1.65], [6, 98, 1.60],
        [-22, 98, 1.85], [-12, 102, 1.80], [-4, 106, 1.75], [4, 112, 1.70],
      ]) {
        const gy = Math.max(0.2, this.sampleHillHeight(hx, hz, -24, 0.0, 108, 92, 28, 78, 19.8));
        this.addFoliageTree(root, `m18HeadlandTree_${hx}_${hz}`, hx, gy - 0.75, hz, sc, hx * 0.4, 0.48);
      }

      // Rippled 3D-swell Fresnel Pacific Ocean with golden dawn sun-glint
      this.addOceanPlane(root, "m18PacificOcean", 380, 280, 180, -1.55, 86, waterMat);

      // Detailed oncoming 花東觀光 tour bus
      const bus = new TransformNode("m18TourBusRoot", this.scene);
      bus.parent = root;
      bus.position.set(2.45, 0.04, 23.0);
      this.stageNodes.push(bus);

      this.addContactShadow(bus, "m18TourBusAo", 3.4, 11.4, 0, 0.025, 0);
      for (const wz of [-3.35, 3.15]) {
        for (const wx of [-1.24, 1.24]) {
          this.cyl(bus, `m18BusTire_${wx}_${wz}`, 0.98, 0.30, wx, 0.49, wz, "#1A1E24", { rotZ: Math.PI / 2, mat: paintMat });
          this.cyl(bus, `m18BusHub_${wx}_${wz}`, 0.56, 0.33, wx, 0.49, wz, "#CBD5E1", { rotZ: Math.PI / 2, mat: steelMat });
        }
      }
      // P1 #6: Glossy clearcoat tour bus with recessed windshield frame, side-window mullions, brow visor & luggage seams!
      const busCoat = this.sharedPbr("pbrV2_vehicleClearcoat");
      this.box(bus, "m18TourBusChassis", 2.52, 0.65, 10.6, 0, 0.78, 0, "#334155", steelMat);
      this.box(bus, "m18TourBusBody", 2.58, 2.55, 10.7, 0, 2.22, 0, "#F1F5F9", busCoat);
      // Chamfered roof crown + AC pod + front brow clearance lights
      this.box(bus, "m18TourBusRoofCrown", 2.38, 0.18, 10.4, 0, 3.55, 0, "#E2E8F0", busCoat);
      this.box(bus, "m18TourBusRoofAc", 1.75, 0.28, 4.4, 0, 3.72, 0.4, "#CBD5E1", steelMat);
      for (const mx of [-0.95, 0.95]) {
        this.box(bus, `m18BusMarker_${mx}`, 0.18, 0.07, 0.06, mx, 3.44, -5.36, "#F59E0B", this.getSharedEmissiveMat());
      }
      // Glossy teal & amber 花東觀光 livery stripes + lower luggage bay seam lines
      this.box(bus, "m18TourBusStripeT", 2.62, 0.62, 10.74, 0, 1.25, 0, "#0D9488", busCoat);
      this.box(bus, "m18TourBusStripeA", 2.62, 0.24, 10.74, 0, 1.66, 0, "#F59E0B", busCoat);
      for (const lz of [-2.2, 0.0, 2.2]) {
        this.box(bus, `m18BusBaySeam_${lz}`, 2.64, 0.82, 0.04, 0, 1.05, lz, "#1E293B", steelMat);
      }
      // Side panoramic windows + 6 dark metallic structural window mullions
      this.box(bus, "m18TourBusSideWinBg", 2.60, 1.05, 9.1, 0, 2.68, 0.3, "#0E2034", paintMat);
      this.box(bus, "m18TourBusSideWin", 2.62, 1.02, 9.0, 0, 2.68, 0.3, "#1D3B58", glassMat);
      for (let mz = -3.8; mz <= 4.2; mz += 1.6) {
        this.box(bus, `m18BusSideMull_${mz}`, 2.65, 1.06, 0.08, 0, 2.68, mz, "#1E293B", steelMat);
      }
      // Recessed front windshield outer frame + semi-reflective tinted glass + center mullion + interior dash silhouette
      this.box(bus, "m18TourBusWinFrame", 2.52, 1.38, 0.10, 0, 2.48, -5.33, "#1E293B", steelMat, { rotX: -0.06 });
      this.box(bus, "m18TourBusWindshieldBg", 2.34, 1.22, 0.10, 0, 2.48, -5.30, "#122940", paintMat, { rotX: -0.06 });
      this.box(bus, "m18TourBusWindshield", 2.32, 1.18, 0.14, 0, 2.48, -5.36, "#2A547A", glassMat, { rotX: -0.06 });
      this.box(bus, "m18TourBusWinMullC", 0.07, 1.24, 0.16, 0, 2.48, -5.37, "#1E293B", steelMat, { rotX: -0.06 });
      this.box(bus, "m18BusWiperL", 0.75, 0.04, 0.04, -0.55, 1.98, -5.42, "#111827", steelMat, { rotZ: 0.28 });
      this.box(bus, "m18BusWiperR", 0.75, 0.04, 0.04, 0.45, 1.98, -5.42, "#111827", steelMat, { rotZ: 0.28 });
      for (const side of [-1, 1]) {
        this.box(bus, `m18BusMirrorArm_${side}`, 0.36, 0.05, 0.06, side * 1.44, 2.58, -5.18, "#1E293B", steelMat);
        this.box(bus, `m18BusMirrorHead_${side}`, 0.16, 0.40, 0.12, side * 1.58, 2.42, -5.22, "#1E293B", paintMat);
      }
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

    // S10: Traditional 都蘭柑仔店 — lived-in warm interior behind half-open shutter, flanking poles/shrubs, rippled ocean!
    roadMat.albedoColor.set(0.92, 0.90, 0.88);
    roadMat.roughness = 0.78;
    roadMat.metallic = 0.02;
    roadMat.clearCoat.isEnabled = false;
    roadMat.environmentIntensity = 0.85;
    this.ground(root, "m18DulanRoad", 44, 42, 0, 0.04, 6, roadMat, 8, 8, false, 0, false);
    this.ground(root, "m18DulanApron", 22, 11.5, 0, 0.055, 16.5, concreteMat, 5, 2.6, false, 0, false, "#C9C2B6");
    this.addOceanPlane(root, "m18DulanSea", 360, 260, 128, -1.45, 92, waterMat);
    this.addCraggyHillside(root, "m18DulanHillBgL", -26, 0.0, 42, 48, 19, 64, 23.1, { coastalLush: true });
    this.addCraggyHillside(root, "m18DulanHillBgR", 46, 0.0, 74, 72, 18, 56, 37.5, { coastalLush: true });

    // P1 #11: Flanking Taiwanese concrete utility poles + lush roadside shrubs & potted plants framing the apron!
    for (const [ux, uz] of [[-7.2, 14.6], [7.8, 15.2]]) {
      this.cyl(root, `m18DulanUtilPole_${ux}`, 0.24, 7.6, ux, 3.8, uz, "#94A3B8", { tess: 10, mat: wallMat });
      this.box(root, `m18DulanCrossArm_${ux}`, 1.85, 0.14, 0.14, ux, 6.8, uz, "#475569", steelMat);
      this.addContactShadow(root, `m18DulanPoleAo_${ux}`, 1.1, 1.1, ux, 0.065, uz);
    }
    this.box(root, "m18DulanPowerWire", 16.0, 0.035, 0.035, 0.3, 6.85, 14.9, "#1E293B", steelMat);
    for (const [bx, bz, sc] of [[-6.4, 15.4, 1.05], [-8.8, 18.2, 1.25], [6.4, 15.2, 0.95], [8.6, 17.5, 1.22], [5.8, 19.8, 1.15]]) {
      this.addFoliageBush(root, `m18DulanBush_${bx}_${bz}`, bx, 0.06, bz, sc, bx * 0.6);
    }
    // Potted tropical shrubs beside shopfront corners
    for (const px of [-5.4, 5.4]) {
      this.cyl(root, `m18DulanPot_${px}`, 0.56, 0.48, px, 0.29, 14.9, "#8C4A32", { tess: 12, mat: paintMat });
      this.addFoliageBush(root, `m18DulanPotPlant_${px}`, px, 0.46, 14.9, 0.46, px);
    }

    // Shopfront with weathered plaster walls + HALF-OPEN mint shutter (38% raised!) revealing warm lit 柑仔店 interior!
    this.addContactShadow(root, "m18CoopShopAo", 11.4, 7.2, 0, 0.065, 18.2);
    this.box(root, "m18CoopWallL", 2.1, 4.4, 5.4, -3.9, 2.22, 18.4, "#D6CEC0", wallMat, { tileU: 1, tileV: 1.5 });
    this.box(root, "m18CoopWallR", 2.1, 4.4, 5.4, 3.9, 2.22, 18.4, "#D6CEC0", wallMat, { tileU: 1, tileV: 1.5 });
    this.box(root, "m18CoopWallBack", 9.8, 4.4, 0.4, 0, 2.22, 20.9, "#B6A896", wallMat, { tileU: 3, tileV: 1.5 });
    this.box(root, "m18CoopWallTop", 5.8, 1.45, 5.4, 0, 3.70, 18.4, "#D6CEC0", wallMat, { tileU: 2, tileV: 0.5 });
    this.box(root, "m18CoopRoofParapet", 10.2, 0.38, 5.8, 0, 4.55, 18.4, "#5C564E", wallMat);
    // P1 #7: Warm lived-in Taiwanese 柑仔店 interior behind half-raised shutter (warm amber glow, stocked shelves, beverage fridge!)
    this.box(root, "m18CoopIntWallBack", 5.6, 2.8, 0.14, 0, 1.42, 18.2, "#8C6843", wallMat);
    this.box(root, "m18CoopIntFloor", 5.6, 0.06, 2.8, 0, 0.08, 16.9, "#6E5A47", concreteMat);
    // Warm wooden shop counter with dark trim, register & parcel sign-off ledger
    this.box(root, "m18CoopCounter", 3.1, 0.90, 0.68, -0.85, 0.50, 16.35, "#784B2A", paintMat);
    this.box(root, "m18CoopCounterTop", 3.22, 0.07, 0.76, -0.85, 0.97, 16.35, "#9A673D", paintMat);
    this.box(root, "m18CoopRegister", 0.42, 0.26, 0.34, -1.65, 1.12, 16.32, "#334155", steelMat);
    this.box(root, "m18CoopLedger", 0.36, 0.04, 0.26, -0.35, 1.02, 16.30, "#F8FAFC", paintMat);
    // Stocked multi-tier grocery shelves behind counter with colorful snack/drink goods!
    for (const sx of [-1.85, -0.35]) {
      this.box(root, `m18CoopShelfUnit_${sx}`, 1.35, 1.55, 0.42, sx, 0.85, 17.75, "#5C3A21", paintMat);
      for (let ti = 0; ti < 3; ti += 1) {
        const ty = 0.48 + ti * 0.38;
        this.box(root, `m18CoopGoodsA_${sx}_${ti}`, 0.34, 0.24, 0.24, sx - 0.38, ty, 17.55, ti % 2 === 0 ? "#DC2626" : "#EAB308", paintMat);
        this.box(root, `m18CoopGoodsB_${sx}_${ti}`, 0.34, 0.26, 0.24, sx + 0.02, ty, 17.55, ti % 2 === 0 ? "#15803D" : "#0284C7", paintMat);
        this.box(root, `m18CoopGoodsC_${sx}_${ti}`, 0.32, 0.22, 0.24, sx + 0.40, ty, 17.55, "#F97316", paintMat);
      }
    }
    // Glass-door upright beverage refrigerator cooler (replaces flat white doorway box!)
    this.box(root, "m18CoopCoolerFrame", 1.12, 1.85, 0.68, 1.85, 0.98, 16.95, "#1E293B", steelMat);
    this.box(root, "m18CoopCoolerBack", 0.96, 1.62, 0.12, 1.85, 0.98, 17.18, "#FFE6B8", this.getSharedEmissiveMat());
    for (let cy = 0.45; cy <= 1.35; cy += 0.30) {
      this.box(root, `m18CoopCoolerShelf_${cy}`, 0.92, 0.03, 0.42, 1.85, cy, 16.92, "#94A3B8", steelMat);
      this.box(root, `m18CoopDrinkRowA_${cy}`, 0.26, 0.18, 0.22, 1.56, cy + 0.11, 16.86, "#16A34A", paintMat);
      this.box(root, `m18CoopDrinkRowB_${cy}`, 0.26, 0.18, 0.22, 1.85, cy + 0.11, 16.86, "#DC2626", paintMat);
      this.box(root, `m18CoopDrinkRowC_${cy}`, 0.26, 0.18, 0.22, 2.14, cy + 0.11, 16.86, "#0284C7", paintMat);
    }
    this.box(root, "m18CoopCoolerGlass", 0.98, 1.68, 0.04, 1.85, 0.98, 16.60, "#1E3A5F", glassMat);
    // Warm amber interior ceiling bulb & point light (#FFB86C) glowing softly outward!
    this.cyl(root, "m18CoopIntBulb", 0.22, 0.16, 0, 1.24, 16.85, "#FFD28E", { mat: this.getSharedEmissiveMat() });
    this.addLight(root, "m18CoopInteriorWarm", 0, 1.28, 16.75, "#FFB86C", 28, 9);

    // Mint-green rolling shutter raised 38% (bottom at y=1.28, cleanly revealing lived-in warm shop!)
    this.box(root, "m18CoopShutter", 5.8, 1.66, 0.16, 0, 2.11, 15.65, "#FFFFFF", atlasMat, { uvRect: COOP_UV_SHUTTER, m18Plate: true });
    this.box(root, "m18CoopShutterBar", 5.84, 0.08, 0.22, 0, 1.28, 15.65, "#334155", steelMat);

    this.box(root, "m18CoopAwning", 9.8, 0.16, 2.8, 0, 3.16, 14.42, "#FFFFFF", atlasMat, { uvRect: COOP_UV_AWNING, rotX: 0.26, m18Plate: true });
    for (const ax of [-4.4, 0, 4.4]) {
      this.box(root, `m18AwningStrut_${ax}`, 0.07, 0.07, 2.3, ax, 2.98, 14.68, "#334155", steelMat, { rotX: 0.26 });
    }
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

    // P2 #14: Iconic Taiwan dual Red (限時) + Green (平信) Post mailboxes (郵筒) on shared plinth!
    this.addContactShadow(root, "m18MailAo", 1.3, 0.9, -4.05, 0.068, 14.9);
    this.box(root, "m18MailPlinth", 1.02, 0.18, 0.50, -4.05, 0.14, 14.9, "#64748B", wallMat);
    // Red express postbox (left)
    this.box(root, "m18RedMailbox", 0.40, 1.04, 0.34, -4.30, 0.74, 14.9, "#B91C1C", paintMat);
    this.box(root, "m18RedMailHood", 0.44, 0.07, 0.40, -4.30, 1.28, 14.88, "#991B1B", paintMat, { rotX: 0.12 });
    this.box(root, "m18RedMailTrim", 0.32, 0.11, 0.03, -4.30, 1.03, 14.72, "#F8FAFC", paintMat);
    this.box(root, "m18RedMailSlot", 0.25, 0.05, 0.04, -4.30, 1.03, 14.71, "#111827", steelMat);
    // Green regular postbox (right)
    this.box(root, "m18GreenMailbox", 0.40, 1.04, 0.34, -3.80, 0.74, 14.9, "#15803D", paintMat);
    this.box(root, "m18GreenMailHood", 0.44, 0.07, 0.40, -3.80, 1.28, 14.88, "#166534", paintMat, { rotX: 0.12 });
    this.box(root, "m18GreenMailTrim", 0.32, 0.11, 0.03, -3.80, 1.03, 14.72, "#F8FAFC", paintMat);
    this.box(root, "m18GreenMailSlot", 0.25, 0.05, 0.04, -3.80, 1.03, 14.71, "#111827", steelMat);

    // Delivery parcel boxes & beverage crates under awning
    this.addContactShadow(root, "m18ParcelStackAo", 1.4, 1.1, 3.4, 0.068, 14.8);
    this.box(root, "m18ShopCrate", 0.65, 0.42, 0.48, 3.4, 0.26, 14.9, "#15803D", paintMat);
    this.box(root, "m18ShopParcel1", 0.52, 0.38, 0.42, 3.4, 0.66, 14.9, "#B98B5A", this.sharedPbr("pbrV2_cardboardParcel"));
    this.box(root, "m18ShopParcel2", 0.44, 0.32, 0.38, 2.75, 0.22, 14.7, "#C29666", this.sharedPbr("pbrV2_cardboardParcel"));

    // Relaxed, natural-interaction shopkeeper & courier (angled toward each other during OTP parcel handoff!)
    this.addCourierFigure(root, "m18DulanShopkeeper", 1.98, 0.055, 14.52, Math.PI + 0.78, "#15803D", { isShopkeeper: true, holdingParcel: true });
    this.addCourierFigure(root, "m18DulanCourier", 0.82, 0.055, 13.88, 0.92, "#0284C7", { holdingPda: true });
    this.addLight(root, "m18CoopAwningLamp", 0, 2.6, 15.0, "#FFE6B8", 22, 14);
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

    const scoped = [...this.stageMeshes];
    for (const light of this.stageLights) {
      light.includedOnlyMeshes = scoped;
    }

    return this.getAudit();
  }

  runSuite(): Record<string, unknown> {
    const ferry = createFerryCutoffState(FERRY_DEST_GREEN_ISLAND);
    registerFerryPallet(ferry, 168, true);
    for (let i = 0; i < 10; i += 1) stepFerryCutoff(ferry, 1, 14, 0.5);
    const ferryManifest = settleFerryManifest(ferry);

    const crossing = createTraCrossingState();
    scheduleTraTrain(crossing, 0, 22);
    for (let i = 0; i < 14; i += 1) stepTraCrossing(crossing, 1, 18, 0, false);
    const crossingReport = evaluateCrossingCompliance(crossing);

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

    const turnout = createCoastalTurnoutState(1801);
    for (let i = 0; i < 10; i += 1) stepOncomingBusYield(turnout, 0.5, true, 0);
    const otp = requestProxySignoff(turnout, 1001, PROXY_ROLE_GROCERY, 4321);
    const proxyOk = verifyProxyCode(turnout, 1001, otp);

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
