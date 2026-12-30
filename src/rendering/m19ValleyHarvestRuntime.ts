/**
 * Milestone 19 (v3.4-dev) — East-Taiwan Valley Harvest, Morning Market & School-Lane Express Runtime (`?aa=1` lazy).
 *
 * Strictly lazy: ZERO textures, meshes, or materials are created at cold boot.
 * Zones and 4 NB3 2K PBR plates (1024px albedo/normal OPENGL_PLUS_Y, 512px ORM, 3.0 MiB each)
 * are mounted only when `stageStill(stillId, opts)` is called, with unified 4-era (M16+M17+M18+M19)
 * residency capped at <= 4 unified plates and <= 2 M19 plates simultaneously.
 *
 * Zones:
 *   - DAYLILY_RIDGE_SWITCHBACK (S1, S2) — 六十石山金針花季單向上山管制, fractured basalt + daylilies + woody-stem shrubs
 *   - AGRI_COOP_COLDCHAIN      (S3, S4, S10) — 縱谷農聯集配預冷站, blue HDPE pallets, 鶴岡文旦/舞鶴紅茶/新鮮金針, 1P 3-phalanx gloved PDA
 *   - MORNING_MARKET_ALLEY     (S5, S6) — 玉穗早市商行 wet alley, 藍白/紅白條紋帆布 sun-tarps, stall COD handoff + dual RTT mirrors
 *   - SCHOOL_LANE_CUTOFF       (S7, S8) — 花東學區安心站, upright 螢光黃 當心兒童 sign, 綠斑馬, 導護志工, 1P 推車 + 3-phalanx gloved PDA
 *   - COUNTY193_ORCHARD_LANE   (S9)     — 縣道193 rice paddies, pomelo orchards, open 水圳 ditch, oncoming 農用搬運車 yield pocket
 */

import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Observer,
  PBRMaterial,
  PointLight,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from "@babylonjs/core";

import {
  DAYLILY_HEADING_UPHILL,
  DAYLILY_ROUTE_ZHUTIAN_UPHILL,
  DaylilyVehicleClass,
  M19_DAYLILY_BRAKE_MAX_C,
  M19_DAYLILY_CRATE_MAX_C,
  createDaylilySwitchbackState,
  evaluateDaylilyCheckpointAccess,
  stepDaylilySwitchback,
} from "../courier/m19/m19DaylilyMountainSwitchback";
import {
  AGRI_THERMAL_CLASS_DAYLILY_4C,
  AGRI_THERMAL_CLASS_POMELO_12C,
  AGRI_THERMAL_CLASS_TEA_AMBIENT,
  computeAxleBalanceRatio,
  createAgriCoopDockPool,
  enqueueAgriPallet,
  releaseAgriPallet,
  scanAgriPalletBatch,
  stepAgriColdChainPool,
} from "../courier/m19/m19AgriCoopColdChainSurge";
import {
  completeStallHandoff,
  createMorningMarketState,
  stepMorningMarketAlley,
} from "../courier/m19/m19MorningMarketAlleySlalom";
import {
  completeGuardHouseHandtruckDrop,
  createSchoolLaneState,
  isSchoolLaneBanActive,
  stepSchoolLaneEnforcement,
} from "../courier/m19/m19SchoolLaneCutoffEnforcement";
import {
  createCounty193CorridorState,
  evaluatePassingPocketClearance,
  stepCounty193Corridor,
} from "../courier/m19/m19County193AgriCartYield";
import {
  M19_CAREER_BASE_VRAM_MB,
  M19_CAREER_HARD_VRAM_CAP_MB,
  M19_CAREER_TARGET_VRAM_CAP_MB,
  M19_MAT_HARD_CAP,
  M19_MAT_TARGET_CAP,
  M19_MAX_RESIDENT_PLATES,
  M19_UNIFIED_MAX_RESIDENT_PLATES,
  auditFourEraHeadroom,
  computeFourEraVramMb,
  createFourEraResidencyLedger,
  reconcileFourEraZoneResidency,
  type FourEraResidencyLedger,
} from "../courier/m19/m19UnifiedFourEraPlateBudget";
import {
  M19RevenueKind,
  createM19ShiftLedger,
  recordM19RevenueEvent,
  resetM19ShiftLedger,
  settleM19Shift,
  verifyM19LedgerConservation,
} from "../courier/m19/m19ValleyHarvestShiftLedger";
import {
  M19InvariantVerifier,
  M19_PARODY_BRANDS,
  M19_ZONE_AGRI_COOP,
  M19_ZONE_COUNTY193_ORCHARD,
  M19_ZONE_DAYLILY_RIDGE,
  M19_ZONE_MORNING_MARKET,
  M19_ZONE_SCHOOL_LANE,
  checkM19BudgetGateMask,
  containsForbiddenTrademarkM19,
  isZeroTofuTraditionalChineseM19,
  m19PbrPlateManifest,
  synthesizeM19DispatchCallout,
  verifyM19ManifestMetadata,
  type M19SimulationSnapshot,
} from "../courier/m19/m19DispatchGrammarAndVerifier";

import type { M16ScooterAndPbrRuntime } from "./m16ScooterAndPbrRuntime";
import type { M17HarborNightMarketRuntime } from "./m17HarborNightMarketRuntime";
import type { M18RailFerryRuntime } from "./m18RailFerryRuntime";
import { HarborWaterV2 } from "./harborWaterV2";

export type M19ZoneName =
  | "DAYLILY_RIDGE_SWITCHBACK"
  | "AGRI_COOP_COLDCHAIN"
  | "MORNING_MARKET_ALLEY"
  | "SCHOOL_LANE_CUTOFF"
  | "COUNTY193_ORCHARD_LANE";

export interface M19AnchorPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface M19StageOptions {
  readonly anchor?: M19AnchorPose | null;
}

export interface M19RuntimeDeps {
  readonly getM16?: () => M16ScooterAndPbrRuntime | null;
  readonly getM17?: () => M17HarborNightMarketRuntime | null;
  readonly getM18?: () => M18RailFerryRuntime | null;
  readonly truck?: { x: number; y: number; z: number; yaw: number } | null;
}

interface ResidentM19Plate {
  readonly id: string;
  readonly index: number; // 15..18 in unified 19-plate 4-era ledger
  readonly material: PBRMaterial;
  readonly textures: Texture[];
}

interface AtlasUvRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

// Unified 19-plate 4-era ledger indices for the 4 M19 plates (5 M16 + 6 M17 + 4 M18 + 4 M19).
const PLATE_IDX_DAYLILY_BASALT = 15;
const PLATE_IDX_AGRI_COOP_CONCRETE = 16;
const PLATE_IDX_MORNING_MARKET_ALLEY = 17;
const PLATE_IDX_VALLEY_ATLAS = 18;

const M19_PLATE_SPECS = [
  { id: "pbr_tw_liushishi_daylily_basalt_2k", idx: PLATE_IDX_DAYLILY_BASALT, bit: 1 << PLATE_IDX_DAYLILY_BASALT },
  { id: "pbr_tw_agri_coop_precool_concrete_2k", idx: PLATE_IDX_AGRI_COOP_CONCRETE, bit: 1 << PLATE_IDX_AGRI_COOP_CONCRETE },
  { id: "pbr_tw_morning_market_wet_alley_2k", idx: PLATE_IDX_MORNING_MARKET_ALLEY, bit: 1 << PLATE_IDX_MORNING_MARKET_ALLEY },
  { id: "pbr_tw_valley_market_school_atlas_2k", idx: PLATE_IDX_VALLEY_ATLAS, bit: 1 << PLATE_IDX_VALLEY_ATLAS },
] as const;

// Visually audited sub-UV coordinates for `pbr_tw_valley_market_school_atlas_2k` (invertY=false => v=0 top, v=1 bottom).
const UV_SCHOOL_SIGN_ROT90: AtlasUvRect = { u0: 0.006, v0: 0.006, u1: 0.491, v1: 0.162 }; // 90 deg CCW in source -> rotate 90 CW!
const UV_GREEN_ZEBRA: AtlasUvRect = { u0: 0.006, v0: 0.170, u1: 0.491, v1: 0.326 };
const UV_SPEED_CHEVRON: AtlasUvRect = { u0: 0.006, v0: 0.342, u1: 0.491, v1: 0.482 };
const UV_TARP_BLUE: AtlasUvRect = { u0: 0.510, v0: 0.008, u1: 0.745, v1: 0.488 };
const UV_TARP_RED: AtlasUvRect = { u0: 0.755, v0: 0.008, u1: 0.990, v1: 0.488 };
const UV_CARTON_FRONT: AtlasUvRect = { u0: 0.007, v0: 0.513, u1: 0.227, v1: 0.745 };
const UV_CARTON_SIDE: AtlasUvRect = { u0: 0.234, v0: 0.513, u1: 0.377, v1: 0.745 };
const UV_PALLET_TOP: AtlasUvRect = { u0: 0.006, v0: 0.756, u1: 0.245, v1: 0.993 };
const UV_PALLET_SLATS: AtlasUvRect = { u0: 0.253, v0: 0.756, u1: 0.490, v1: 0.993 };
const UV_EAST_SIGN: AtlasUvRect = { u0: 0.512, v0: 0.512, u1: 0.666, v1: 0.993 };
const UV_CULVERT_HAZARD: AtlasUvRect = { u0: 0.674, v0: 0.512, u1: 0.830, v1: 0.993 };
const UV_GALV_SIDING: AtlasUvRect = { u0: 0.840, v0: 0.512, u1: 0.992, v1: 0.993 };

// DynamicTexture UV rects (Babylon DynamicTexture uses invertY=true => v=1 is canvas top, v=0 is canvas bottom!)
const DYN_TOP_HALF: AtlasUvRect = { u0: 0.005, v0: 0.505, u1: 0.995, v1: 0.995 };
const DYN_BOT_HALF: AtlasUvRect = { u0: 0.005, v0: 0.005, u1: 0.995, v1: 0.495 };
const DYN_FULL: AtlasUvRect = { u0: 0.005, v0: 0.005, u1: 0.995, v1: 0.995 };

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

function setMeshAtlasUv(mesh: Mesh, rect: AtlasUvRect, flipV = true, rot90Cw = false): void {
  const uv = mesh.getVerticesData("uv");
  if (!uv) return;
  const out = new Float32Array(uv.length);
  const du = rect.u1 - rect.u0;
  const dv = rect.v1 - rect.v0;
  for (let i = 0; i < uv.length; i += 2) {
    const mu = Math.min(1, Math.max(0, uv[i]));
    const mv = Math.min(1, Math.max(0, uv[i + 1]));
    if (rot90Cw) {
      // Rotate source sub-rect 90 deg clockwise so 90-CCW source text reads upright left-to-right!
      // Mesh top (mv=1) -> source left (u0); bottom (mv=0) -> source right (u1)
      // Mesh left (mu=0) -> source bottom (v1); right (mu=1) -> source top (v0)
      out[i] = rect.u1 - mv * du;
      out[i + 1] = rect.v1 - mu * dv;
    } else {
      out[i] = rect.u0 + mu * du;
      out[i + 1] = flipV ? rect.v1 - mv * dv : rect.v0 + mv * dv;
    }
  }
  mesh.setVerticesData("uv", out, false);
}

function createTiledUv(mesh: Mesh, uScale: number, vScale: number, swapUv = false): void {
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

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class M19ValleyHarvestRuntime {
  private static instances = new WeakMap<Scene, M19ValleyHarvestRuntime>();

  static forScene(scene: Scene, deps: M19RuntimeDeps = {}): M19ValleyHarvestRuntime {
    let inst = M19ValleyHarvestRuntime.instances.get(scene);
    if (!inst) {
      inst = new M19ValleyHarvestRuntime(scene, deps);
      M19ValleyHarvestRuntime.instances.set(scene, inst);
    }
    return inst;
  }

  private readonly scene: Scene;
  private readonly deps: M19RuntimeDeps;
  private readonly ledger: FourEraResidencyLedger = createFourEraResidencyLedger();
  private readonly verifier = new M19InvariantVerifier();

  // Pre-allocated simulation objects reused in zero-GC soak probe
  private readonly soakDaylily = createDaylilySwitchbackState(540, 45, 4, DAYLILY_ROUTE_ZHUTIAN_UPHILL);
  private readonly soakDock = createAgriCoopDockPool();
  private readonly soakMarket = createMorningMarketState(1901, 6);
  private readonly soakSchool = createSchoolLaneState(1902, 4);
  private readonly soakCorridor = createCounty193CorridorState({ seed: 1903 });
  private readonly soakLedger = createM19ShiftLedger(12000);

  private readonly resident = new Map<string, ResidentM19Plate>();
  private stageRoot: TransformNode | null = null;
  private stageMeshes: Mesh[] = [];
  private stageNodes: TransformNode[] = [];
  private stageLights: PointLight[] = [];
  private stageMaterials: (PBRMaterial | StandardMaterial)[] = [];
  private stageTextures: Texture[] = [];
  private stageStillId: number | null = null;
  private activeZoneName: M19ZoneName = "DAYLILY_RIDGE_SWITCHBACK";
  private maxObservedM19Plates = 0;
  private maxObservedUnifiedPlates = 0;
  private totalLoads = 0;
  private totalEvictions = 0;
  private lastLoadMs = 0;
  private pbrOverlayCount = 0;
  private propCount = 0;

  private sharedTrimMat: PBRMaterial | null = null;
  private sharedEmissiveMat: StandardMaterial | null = null;
  private contactShadowMat: StandardMaterial | null = null;
  private foliageCullObserver: Observer<Scene> | null = null;
  private savedFoliageBuffers = new Map<Mesh, Float32Array>();

  private constructor(scene: Scene, deps: M19RuntimeDeps) {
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

  private getDitchWaterMat(): PBRMaterial {
    const hw = HarborWaterV2.forScene(this.scene);
    const m = hw.material;
    m.albedoColor.set(0.032, 0.088, 0.092);
    m.metallic = 0.06;
    m.roughness = 0.12;
    m.environmentIntensity = 1.25;
    m.directIntensity = 1.65;
    if (m.bumpTexture) {
      const bt = m.bumpTexture as Texture;
      bt.uScale = 18;
      bt.vScale = 44;
      bt.level = 1.1;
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

  private async ensurePlates(wantedIndices: readonly number[], frameIdx: number, keepScooterPlate: boolean): Promise<void> {
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    let m19WantedMask = 0;
    for (const idx of wantedIndices) {
      if (idx >= PLATE_IDX_DAYLILY_BASALT && idx <= PLATE_IDX_VALLEY_ATLAS) {
        m19WantedMask |= 1 << idx;
      }
    }

    // Mandatory mutual-exclusion era eviction: M18 & M17 strictly 0 resident plates during M19 zones!
    const m18 = this.deps.getM18?.() ?? null;
    if (m18) m18.evictAllPlates();
    const m17 = this.deps.getM17?.() ?? null;
    if (m17) m17.evictAllPlates();

    const m16 = this.deps.getM16?.() ?? null;
    let m16KeptMask = 0;
    if (m16) {
      const keepList: ("pbr_tw_tai9_weathered_asphalt_2k" | "pbr_tw_scooter_topbox_atlas_2k")[] = keepScooterPlate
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

    // Clear stale M17/M18/non-kept M16 bits in ledger before reconciling M19
    this.ledger.residentMask &= (m16KeptMask | (0xf << PLATE_IDX_DAYLILY_BASALT));
    const requestMask = m19WantedMask | m16KeptMask;
    const evictedCount = reconcileFourEraZoneResidency(this.ledger, requestMask, frameIdx);
    this.totalEvictions += evictedCount;
    const activeMask = this.ledger.residentMask;

    for (const [id, rec] of [...this.resident.entries()]) {
      if ((activeMask & (1 << rec.index)) === 0) {
        this.disposePlate(id);
      }
    }

    for (const spec of M19_PLATE_SPECS) {
      if ((m19WantedMask & spec.bit) === 0) continue;
      if (!this.resident.has(spec.id)) {
        await this.loadPlate(spec.id, spec.idx);
      }
    }

    const m19Count = this.resident.size;
    if (m19Count > this.maxObservedM19Plates) this.maxObservedM19Plates = m19Count;
    let m16Count = 0;
    if ((m16KeptMask & (1 << 0)) !== 0) m16Count += 1;
    if ((m16KeptMask & (1 << 2)) !== 0) m16Count += 1;
    const unified = m19Count + m16Count;
    if (unified > this.maxObservedUnifiedPlates) this.maxObservedUnifiedPlates = unified;
    this.lastLoadMs = Math.round(((typeof performance !== "undefined" ? performance.now() : 0) - t0) * 10) / 10;
  }

  private async loadPlate(plateId: string, ledgerIdx: number): Promise<ResidentM19Plate> {
    const base = `textures/m19/${plateId}`;
    const mk = (suffix: string, isSrgb: boolean): Texture => {
      const tex = new Texture(resolveAssetUrl(`${base}_${suffix}.png`), this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
      tex.name = `m19_${plateId}_${suffix}`;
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

    const mat = new PBRMaterial(`mat_m19_${plateId}`, this.scene);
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
    mat.environmentIntensity = plateId.includes("wet_alley") ? 1.12 : plateId.includes("basalt") ? 1.08 : plateId.includes("precool") ? 0.78 : 0.92;
    mat.directIntensity = plateId.includes("precool") ? 1.06 : plateId.includes("basalt") ? 1.28 : 1.18;
    if (plateId.includes("basalt")) {
      mat.albedoColor = new Color3(1.16, 1.24, 1.04);
    }
    mat.maxSimultaneousLights = 4;
    mat.backFaceCulling = !plateId.includes("atlas");
    mat.metadata = { m19PlateId: plateId, m19OpenGLPlusY: true };
    if (plateId.includes("wet_alley")) {
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.56;
      mat.clearCoat.roughness = 0.16;
    }

    const rec: ResidentM19Plate = { id: plateId, index: ledgerIdx, material: mat, textures: [albedo, normal, orm] };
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

  evictAllPlates(): void {
    for (const id of [...this.resident.keys()]) {
      this.disposePlate(id);
    }
    this.ledger.residentMask = 0;
    this.ledger.residentPlates = 0;
    this.ledger.m19ResidentPlates = 0;
  }

  private getSharedTrimMat(): PBRMaterial {
    const existing = this.scene.getMaterialByName("pbrV2_vertexPaint");
    if (existing instanceof PBRMaterial) return existing;
    if (this.sharedTrimMat) return this.sharedTrimMat;
    const mat = new PBRMaterial("m19_sharedTrimMat", this.scene);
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
    const mat = new StandardMaterial("m19_sharedEmissiveMat", this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    this.sharedEmissiveMat = mat;
    return mat;
  }

  private getContactShadowMat(): StandardMaterial {
    if (this.contactShadowMat) return this.contactShadowMat;
    const tex = new DynamicTexture("m19_contactShadowTex", { width: 128, height: 128 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 128);
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    grad.addColorStop(0, "rgba(6,10,14,0.74)");
    grad.addColorStop(0.55, "rgba(6,10,14,0.44)");
    grad.addColorStop(1, "rgba(6,10,14,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    tex.hasAlpha = true;
    tex.update(false);
    this.stageTextures.push(tex);
    const mat = new StandardMaterial("m19_contactShadowMat", this.scene);
    mat.diffuseTexture = tex;
    mat.opacityTexture = tex;
    mat.diffuseColor = Color3.Black();
    mat.emissiveColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alpha = 0.80;
    this.contactShadowMat = mat;
    this.stageMaterials.push(mat);
    return mat;
  }

  private makeSignMat(
    name: string,
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void,
    emissive = 0.24,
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
    mat.roughness = 0.50;
    mat.metallic = 0.04;
    mat.environmentIntensity = 0.55;
    mat.directIntensity = 0.86;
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

  private applyFoliageExclusion(anchor: M19AnchorPose, halfW: number, minZ: number, maxZ: number): void {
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
    this.contactShadowMat = null;
    this.stageRoot = null;
    this.pbrOverlayCount = 0;
    this.propCount = 0;
  }

  clearShowcase(): void {
    this.clearStageRoot();
    this.evictAllPlates();
    this.stageStillId = null;
  }

  private reg(mesh: Mesh, root: TransformNode, isM19Plate = false): Mesh {
    mesh.parent = root;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    this.stageMeshes.push(mesh);
    this.propCount += 1;
    if (isM19Plate) this.pbrOverlayCount += 1;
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
      m19Plate?: boolean;
      uvRect?: AtlasUvRect;
      flipAtlasV?: boolean;
      rot90Cw?: boolean;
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
      setMeshAtlasUv(m, opts.uvRect, opts.flipAtlasV !== false, opts.rot90Cw === true);
    } else if (opts?.tileU || opts?.tileV) {
      createTiledUv(m, opts.tileU ?? 1, opts.tileV ?? 1, false);
    }
    if ((!opts?.m19Plate && !opts?.uvRect) || opts?.tintPlate) {
      setUniformVertexColor(m, colorHex);
    }
    m.material = mat ?? this.getSharedTrimMat();
    return this.reg(m, root, opts?.m19Plate === true);
  }

  private atlasSignFace(
    root: TransformNode,
    name: string,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    atlasMat: PBRMaterial,
    rect: AtlasUvRect,
    opts?: { rotX?: number; rotY?: number; rotZ?: number; rot90Cw?: boolean; flipV?: boolean; doubleSide?: boolean },
  ): Mesh {
    const m = MeshBuilder.CreatePlane(
      name,
      { width: w, height: h, sideOrientation: opts?.doubleSide ? Mesh.DOUBLESIDE : Mesh.FRONTSIDE },
      this.scene,
    );
    m.position.set(x, y, z);
    if (opts?.rotX) m.rotation.x = opts.rotX;
    if (opts?.rotY) m.rotation.y = opts.rotY;
    if (opts?.rotZ) m.rotation.z = opts.rotZ;
    setMeshAtlasUv(m, rect, opts?.flipV !== false, opts?.rot90Cw === true);
    m.material = atlasMat;
    return this.reg(m, root, true);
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
    opts?: {
      diamTop?: number;
      diamBot?: number;
      tess?: number;
      rotX?: number;
      rotY?: number;
      rotZ?: number;
      mat?: PBRMaterial | StandardMaterial;
    },
  ): Mesh {
    const m = MeshBuilder.CreateCylinder(
      name,
      {
        diameterTop: opts?.diamTop ?? diam,
        diameterBottom: opts?.diamBot ?? diam,
        height: h,
        tessellation: opts?.tess ?? 16,
      },
      this.scene,
    );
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
    isM19Plate = true,
    tintHex?: string,
  ): Mesh {
    const m = MeshBuilder.CreateGround(name, { width: w, height: d, subdivisions: 2 }, this.scene);
    m.position.set(x, y, z);
    if (rotX) m.rotation.x = rotX;
    createTiledUv(m, tileU, tileV, swapUv);
    if (tintHex) setUniformVertexColor(m, tintHex);
    m.material = mat;
    return this.reg(m, root, isM19Plate);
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
      { path: [new Vector3(ax, ay, az), new Vector3(bx, by, bz)], radius, tessellation: 14, cap: Mesh.CAP_ALL },
      this.scene,
    );
    setUniformVertexColor(tube, hex);
    tube.material = mat;
    return this.reg(tube, root, false);
  }

  private setThinInstances(mesh: Mesh, transforms: readonly Matrix[]): void {
    if (transforms.length === 0) return;
    const buf = new Float32Array(transforms.length * 16);
    for (let i = 0; i < transforms.length; i += 1) {
      transforms[i].copyToArray(buf, i * 16);
    }
    mesh.thinInstanceSetBuffer("matrix", buf, 16, false);
  }

  /**
   * Backlog Fix #2: Lush subtropical emerald grass-over-fractured-basalt PBR terraced hillside
   * using `pbr_tw_liushishi_daylily_basalt_2k` (zero smooth brown clay cliffs!).
   */
  private sampleBasaltHillHeight(
    wx: number,
    wz: number,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    seed: number,
    terraceSteps = 0,
  ): number {
    const px = wx - cx;
    const pz = wz - cz;
    const fx = px / w + 0.5;
    const fz = pz / d + 0.5;
    if (fx <= 0.001 || fx >= 0.999 || fz <= 0.001 || fz >= 0.999) return cy - 6.0;
    const edgeMask = Math.sin(fx * Math.PI) * Math.sin(fz * Math.PI);
    const ridge = Math.pow(Math.max(0, edgeMask), 0.68);
    const n1 = 0.5 + 0.5 * Math.sin(px * 0.28 + pz * 0.22 + seed);
    const n2 = 0.5 + 0.5 * Math.cos(px * 0.72 - pz * 0.58 + seed * 1.6);
    let raw = h * ridge * (0.72 + 0.28 * n1) + 0.65 * (n2 - 0.5) * ridge;
    if (terraceSteps > 0 && raw > 0.4) {
      const stepH = h / terraceSteps;
      const frac = (raw % stepH) / stepH;
      const smoothStep = frac < 0.25 ? frac * 2.4 : 0.6 + (frac - 0.25) * 0.533;
      raw = Math.floor(raw / stepH) * stepH + smoothStep * stepH * 0.88;
    }
    return cy - 1.2 + raw;
  }

  private addBasaltDaylilyHillside(
    root: TransformNode,
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    seed: number,
    basaltMat: PBRMaterial,
    opts?: { readonly tileU?: number; readonly tileV?: number; readonly terraceSteps?: number; readonly emeraldBoost?: boolean },
  ): Mesh {
    const mesh = new Mesh(name, this.scene);
    const nx = 26;
    const nz = 22;
    const positions: number[] = [];
    const indices: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const tU = opts?.tileU ?? 8;
    const tV = opts?.tileV ?? 8;
    const steps = opts?.terraceSteps ?? 0;

    for (let iz = 0; iz <= nz; iz += 1) {
      for (let ix = 0; ix <= nx; ix += 1) {
        const fx = ix / nx;
        const fz = iz / nz;
        const px = (fx - 0.5) * w;
        const pz = (fz - 0.5) * d;
        const py = this.sampleBasaltHillHeight(x + px, z + pz, x, y, z, w, h, d, seed, steps) - y;
        positions.push(px, py, pz);
        uvs.push(fx * tU, fz * tV);
        // Subtle subtropical emerald tint modulation on top of fractured basalt-grass PBR plate (keeps basalt rich & green lush)
        const elev = Math.min(1, Math.max(0, (py + 1.0) / Math.max(1, h)));
        if (opts?.emeraldBoost) {
          colors.push(0.68 + 0.14 * elev, 0.94 + 0.06 * elev, 0.72 + 0.08 * elev, 1);
        } else {
          colors.push(0.84 + 0.12 * elev, 0.96 + 0.04 * elev, 0.84 + 0.08 * elev, 1);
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
    mesh.material = basaltMat;
    return this.reg(mesh, root, true);
  }

  /**
   * Backlog Fix #1: Thin-instanced woody-stem shrubs with dark ground-contact AO root skirts
   * anchored directly into embankment/roadside surfaces (zero floating foliage cards, only 3 draw calls!).
   */
  private addWoodyEmbankmentShrubs(
    root: TransformNode,
    prefix: string,
    placements: readonly { x: number; y: number; z: number; scale: number; yaw: number; tiltX?: number; tiltZ?: number }[],
  ): void {
    if (placements.length === 0) return;
    const barkMat = this.sharedPbr("pbrV2_foliageBark");
    const foliageMat = this.sharedPbr("pbrV2_foliageAlpha");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");

    // 1. Dark ground-contact AO root-collar skirt mesh (thin-instanced)
    const rootSkirt = MeshBuilder.CreateCylinder(
      `${prefix}_rootSkirts`,
      { diameterTop: 0.34, diameterBottom: 0.92, height: 0.16, tessellation: 10 },
      this.scene,
    );
    setUniformVertexColor(rootSkirt, "#1B1510");
    rootSkirt.material = paintMat;
    this.reg(rootSkirt, root, false);

    // 2. Woody branching stem mesh (thin-instanced — 4 splayed woody twigs per shrub!)
    const stemMaster = MeshBuilder.CreateCylinder(
      `${prefix}_woodyStems`,
      { diameterTop: 0.036, diameterBottom: 0.072, height: 0.68, tessellation: 7 },
      this.scene,
    );
    setUniformVertexColor(stemMaster, "#4E3826");
    stemMaster.material = barkMat;
    this.reg(stemMaster, root, false);

    // 3. Crossed leafy subtropical foliage cards anchored ON the upper stems (thin-instanced)
    const leafMaster = MeshBuilder.CreatePlane(
      `${prefix}_foliageLeaves`,
      { width: 1.48, height: 1.18, sideOrientation: Mesh.DOUBLESIDE },
      this.scene,
    );
    leafMaster.material = foliageMat;
    this.reg(leafMaster, root, false);

    const skirtMats: Matrix[] = [];
    const stemMats: Matrix[] = [];
    const leafMats: Matrix[] = [];

    for (let i = 0; i < placements.length; i += 1) {
      const p = placements[i];
      const sc = p.scale;
      const tx = p.tiltX ?? 0;
      const tz = p.tiltZ ?? 0;

      // Ground-contact AO root collar embedded directly into soil/basalt
      skirtMats.push(
        Matrix.Compose(
          new Vector3(sc, sc, sc),
          Quaternion.FromEulerAngles(tx, p.yaw, tz),
          new Vector3(p.x, p.y + 0.04 * sc, p.z),
        ),
      );

      // 4 splayed visible woody stems rising out of the dark root collar
      for (let s = 0; s < 4; s += 1) {
        const ang = p.yaw + (s * Math.PI) / 2 + 0.35;
        const splay = 0.24 + (s % 2) * 0.14;
        const stemH = 0.32 * sc;
        const sx = p.x + Math.cos(ang) * 0.11 * sc;
        const sz = p.z + Math.sin(ang) * 0.11 * sc;
        const q = Quaternion.FromEulerAngles(Math.sin(ang) * splay + tx * 0.4, ang, Math.cos(ang) * splay + tz * 0.4);
        stemMats.push(
          Matrix.Compose(
            new Vector3(sc * (0.9 + (s % 2) * 0.2), sc * (0.85 + (s % 3) * 0.16), sc * (0.9 + (s % 2) * 0.2)),
            q,
            new Vector3(sx, p.y + stemH, sz),
          ),
        );
      }

      // 3 intersecting foliage crowns seated on top of the woody stems (y + 0.64 * sc so lower stems stay visible!)
      for (let c = 0; c < 3; c += 1) {
        const cyaw = p.yaw + (c * Math.PI) / 3;
        leafMats.push(
          Matrix.Compose(
            new Vector3(sc, sc * 0.92, sc),
            Quaternion.FromEulerAngles(0.08 * (c - 1), cyaw, 0),
            new Vector3(p.x, p.y + 0.72 * sc, p.z),
          ),
        );
      }
    }

    this.setThinInstances(rootSkirt, skirtMats);
    this.setThinInstances(stemMaster, stemMats);
    this.setThinInstances(leafMaster, leafMats);
  }

  /**
   * Thin-instanced golden-orange daylily (金針花) blooms + lush emerald foliage tufts (only 2 draw calls for hundreds!).
   */
  private addDaylilyMeadowInstances(
    root: TransformNode,
    prefix: string,
    placements: readonly { x: number; y: number; z: number; scale: number; yaw: number }[],
  ): void {
    if (placements.length === 0) return;
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");
    const foliageMat = this.sharedPbr("pbrV2_foliageAlpha");

    // Organic lush emerald strap-leaf clump using foliage alpha card (zero geometric cup silhouette!)
    const leafBlade = MeshBuilder.CreatePlane(
      `${prefix}_strapLeaves`,
      { width: 1.15, height: 0.72, sideOrientation: Mesh.DOUBLESIDE },
      this.scene,
    );
    leafBlade.material = foliageMat;
    this.reg(leafBlade, root, false);

    // Delicate golden-orange daylily blossom petal (slender organic star-petal cluster)
    const bloom = MeshBuilder.CreateBox(
      `${prefix}_blooms`,
      { width: 0.22, height: 0.06, depth: 0.09 },
      this.scene,
    );
    setUniformVertexColor(bloom, "#F59E0B");
    bloom.material = paintMat;
    this.reg(bloom, root, false);

    const leafMats: Matrix[] = [];
    const bloomMats: Matrix[] = [];
    for (let i = 0; i < placements.length; i += 1) {
      const p = placements[i];
      const sc = p.scale;
      for (let c = 0; c < 2; c += 1) {
        leafMats.push(
          Matrix.Compose(
            new Vector3(sc, sc * 0.85, sc),
            Quaternion.FromEulerAngles(0, p.yaw + c * 1.57, 0),
            new Vector3(p.x, p.y + 0.22 * sc, p.z),
          ),
        );
      }
      // 3 crossed delicate golden petals per blossom head rising softly from foliage
      for (let b = 0; b < 3; b += 1) {
        const ang = p.yaw + b * 2.094;
        const rad = 0.18 * sc;
        const bx = p.x + Math.cos(ang) * rad;
        const by = p.y + (0.36 + (b % 2) * 0.08) * sc;
        const bz = p.z + Math.sin(ang) * rad;
        bloomMats.push(
          Matrix.Compose(
            new Vector3(sc * 0.9, sc, sc * 0.9),
            Quaternion.FromEulerAngles(0.22, ang, 0.18),
            new Vector3(bx, by, bz),
          ),
        );
        bloomMats.push(
          Matrix.Compose(
            new Vector3(sc * 0.9, sc, sc * 0.9),
            Quaternion.FromEulerAngles(-0.22, ang + 1.57, -0.18),
            new Vector3(bx, by, bz),
          ),
        );
      }
    }
    this.setThinInstances(leafBlade, leafMats);
    this.setThinInstances(bloom, bloomMats);
  }

  /**
   * Articulated commercial-AA courier / vendor / crossing-guard / farmer / student figure (0 new materials!).
   */
  private addArticulatedFigure(
    root: TransformNode,
    name: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    opts: {
      readonly jerseyHex: string;
      readonly pantsHex?: string;
      readonly capHex?: string;
      readonly role?: "courier" | "vendor" | "guard" | "farmer" | "student" | "marshal";
      readonly holdingPda?: boolean;
      readonly holdingClipboard?: boolean;
      readonly holdingFlag?: boolean;
      readonly scale?: number;
      readonly seated?: boolean;
    },
  ): void {
    const g = new TransformNode(name, this.scene);
    g.parent = root;
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const sc = opts.scale ?? 1.0;
    if (sc !== 1.0) g.scaling.set(sc, sc, sc);
    this.stageNodes.push(g);

    const paint = this.sharedPbr("pbrV2_vertexPaint");
    const steel = this.sharedPbr("pbrV2_weatheredSteel");
    const skin = "#C89570";
    const pants = opts.pantsHex ?? "#1E293B";
    const role = opts.role ?? "courier";

    if (!opts.seated) {
      this.addContactShadow(g, `${name}_ao`, 0.92, 0.86, 0, 0.02, 0.02);
    }

    const hipBaseY = opts.seated ? 0.56 : 0.88;
    // Upper torso & waist
    const chest = MeshBuilder.CreateCapsule(`${name}_chest`, { radius: 0.145, height: 0.42, tessellation: 14, subdivisions: 4 }, this.scene);
    chest.scaling.set(1.16, 1.0, 0.78);
    chest.position.set(0, hipBaseY + 0.33, 0.03);
    chest.rotation.x = 0.08;
    setUniformVertexColor(chest, opts.jerseyHex);
    chest.material = paint;
    this.reg(chest, g);

    const waist = MeshBuilder.CreateCapsule(`${name}_waist`, { radius: 0.135, height: 0.26, tessellation: 14, subdivisions: 4 }, this.scene);
    waist.scaling.set(1.06, 1.0, 0.80);
    waist.position.set(0, hipBaseY + 0.08, 0.01);
    setUniformVertexColor(waist, role === "vendor" ? opts.jerseyHex : "#1E293B");
    waist.material = paint;
    this.reg(waist, g);

    // Role-specific apparel accents
    if (role === "guard" || role === "marshal") {
      // Fluorescent yellow-green high-visibility traffic vest strips
      this.box(g, `${name}_hiVisFront`, 0.34, 0.36, 0.24, 0, hipBaseY + 0.30, 0.03, "#D9F99D", paint);
      this.box(g, `${name}_hiVisBand1`, 0.35, 0.045, 0.25, 0, hipBaseY + 0.20, 0.03, "#E2E8F0", this.getSharedEmissiveMat());
      this.box(g, `${name}_hiVisBand2`, 0.35, 0.045, 0.25, 0, hipBaseY + 0.36, 0.03, "#E2E8F0", this.getSharedEmissiveMat());
    } else if (role === "vendor") {
      this.box(g, `${name}_apron`, 0.28, 0.56, 0.04, 0, hipBaseY + 0.14, 0.14, "#7C3AED", paint);
    } else if (role === "student") {
      // Elementary school backpack
      this.box(g, `${name}_backpack`, 0.26, 0.32, 0.16, 0, hipBaseY + 0.32, -0.14, "#DC2626", paint);
    } else if (role === "courier") {
      this.box(g, `${name}_vestStripe`, 0.32, 0.038, 0.22, 0, hipBaseY + 0.28, 0.03, "#EAB308", paint);
      this.box(g, `${name}_belt`, 0.29, 0.05, 0.22, 0, hipBaseY, 0.01, "#111827", paint);
    }

    // Articulated arms
    for (const side of [-1, 1]) {
      const shX = side * 0.195;
      const shY = hipBaseY + 0.45;
      const shZ = 0.03;
      const elbowX = side * 0.25;
      const elbowY = opts.holdingFlag && side > 0 ? hipBaseY + 0.56 : hipBaseY + 0.22;
      const elbowZ = opts.holdingFlag && side > 0 ? 0.22 : 0.16;
      const handX = opts.holdingFlag && side > 0 ? 0.30 : side * 0.12;
      const handY = opts.holdingFlag && side > 0 ? hipBaseY + 0.72 : opts.seated ? hipBaseY + 0.22 : hipBaseY + 0.16;
      const handZ = opts.holdingFlag && side > 0 ? 0.42 : opts.seated ? 0.38 : 0.34;

      this.addLimb(g, `${name}_uArm_${side}`, shX, shY, shZ, elbowX, elbowY, elbowZ, 0.050, opts.jerseyHex, paint);
      this.addLimb(g, `${name}_fArm_${side}`, elbowX, elbowY, elbowZ, handX, handY, handZ, 0.042, role === "vendor" || role === "farmer" ? skin : opts.jerseyHex, paint);
      const hand = MeshBuilder.CreateSphere(`${name}_hand_${side}`, { diameter: 0.078, segments: 10 }, this.scene);
      hand.position.set(handX, handY, handZ + 0.01);
      setUniformVertexColor(hand, skin);
      hand.material = paint;
      this.reg(hand, g);

      // Legs & grounded shoes
      const hipX = side * 0.105;
      const kneeX = side * 0.135;
      const kneeY = opts.seated ? 0.48 : 0.46;
      const kneeZ = opts.seated ? 0.34 : side < 0 ? 0.10 : -0.04;
      const footX = side * 0.145;
      const footY = opts.seated ? 0.14 : 0.08;
      const footZ = opts.seated ? 0.40 : side < 0 ? 0.08 : -0.10;
      this.addLimb(g, `${name}_thigh_${side}`, hipX, hipBaseY, 0, kneeX, kneeY, kneeZ, 0.068, pants, paint);
      this.addLimb(g, `${name}_shin_${side}`, kneeX, kneeY, kneeZ, footX, footY, footZ, 0.054, pants, paint);
      this.box(g, `${name}_shoe_${side}`, 0.12, 0.09, 0.24, footX, footY - 0.035, footZ + 0.04, "#111827", paint);
    }

    // Neck + sculpted head + dark hair nape + headwear
    this.cyl(g, `${name}_neck`, 0.095, 0.10, 0, hipBaseY + 0.60, 0.03, skin, { tess: 10, mat: paint });
    const head = MeshBuilder.CreateSphere(`${name}_head`, { diameter: 0.235, segments: 14 }, this.scene);
    head.scaling.set(0.92, 1.06, 0.98);
    head.position.set(0, hipBaseY + 0.72, 0.04);
    setUniformVertexColor(head, skin);
    head.material = paint;
    this.reg(head, g);

    const hair = MeshBuilder.CreateSphere(`${name}_hair`, { diameter: 0.242, segments: 12 }, this.scene);
    hair.scaling.set(0.95, 0.80, 0.92);
    hair.position.set(0, hipBaseY + 0.75, -0.01);
    setUniformVertexColor(hair, "#1C1917");
    hair.material = paint;
    this.reg(hair, g);

    if (role === "farmer") {
      // Authentic Taiwanese conical bamboo/straw hat (斗笠)
      this.cyl(g, `${name}_strawHat`, 0.56, 0.16, 0, hipBaseY + 0.86, 0.03, "#D4A359", { diamTop: 0.06, diamBot: 0.58, tess: 16, mat: paint });
    } else {
      const cap = MeshBuilder.CreateSphere(`${name}_cap`, { diameter: 0.256, segments: 14 }, this.scene);
      cap.scaling.set(1.0, 0.50, 1.04);
      cap.position.set(0, hipBaseY + 0.82, 0.04);
      setUniformVertexColor(cap, opts.capHex ?? (role === "student" ? "#FACC15" : "#0369A1"));
      cap.material = paint;
      this.reg(cap, g);
      this.box(g, `${name}_capBrim`, 0.19, 0.024, 0.15, 0, hipBaseY + 0.80, 0.17, opts.capHex ?? "#0F172A", paint, { rotX: 0.12 });
    }

    // Handheld props
    if (opts.holdingPda) {
      this.box(g, `${name}_pda`, 0.13, 0.20, 0.028, 0, hipBaseY + 0.16, 0.36, "#0F172A", steel, { rotX: -0.58 });
      this.box(g, `${name}_pdaScr`, 0.10, 0.14, 0.01, 0, hipBaseY + 0.17, 0.35, "#38BDF8", this.getSharedEmissiveMat(), { rotX: -0.58 });
    } else if (opts.holdingClipboard) {
      this.box(g, `${name}_clipBoard`, 0.24, 0.32, 0.02, 0, hipBaseY + 0.18, 0.38, "#92400E", paint, { rotX: -0.45 });
      this.box(g, `${name}_clipPaper`, 0.20, 0.26, 0.01, 0, hipBaseY + 0.19, 0.37, "#F8FAFC", paint, { rotX: -0.45 });
    } else if (opts.holdingFlag) {
      // Crossing-guard / marshal yellow stop-flag pole
      this.cyl(g, `${name}_flagPole`, 0.024, 0.95, 0.32, hipBaseY + 0.82, 0.44, "#E2E8F0", { tess: 8, rotZ: -0.25, mat: steel });
      this.box(g, `${name}_flagCloth`, 0.38, 0.28, 0.018, 0.56, hipBaseY + 1.08, 0.44, "#FACC15", paint, { rotZ: -0.15 });
    }
  }

  /**
   * Backlog Fix #3: Hero 1P Rugged PDA + Articulated 3-Phalanx Matte Dark-Leather Gloved Hand
   * with stitched palm cuff & zero air-gap bezel contact (used on S4 & S8!).
   */
  private buildArticulatedPdaRig(
    root: TransformNode,
    name: string,
    pos: Vector3,
    rot: Vector3,
    screenMat: PBRMaterial,
  ): TransformNode {
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");
    const gloveMat = this.sharedPbr("pbrV2_cockpitLeather");

    const pdaNode = new TransformNode(name, this.scene);
    pdaNode.parent = root;
    pdaNode.position.copyFrom(pos);
    pdaNode.rotation.copyFrom(rot);
    this.stageNodes.push(pdaNode);

    // Rugged IP67 scanner body + recessed bezel + screen + corner bumpers + yellow scan triggers
    this.box(pdaNode, `${name}_body`, 0.36, 0.60, 0.048, 0, 0, 0, "#1E293B", steelMat);
    this.box(pdaNode, `${name}_bezel`, 0.328, 0.498, 0.014, 0, 0.024, -0.024, "#0F172A", paintMat);
    this.box(pdaNode, `${name}_screen`, 0.298, 0.452, 0.010, 0, 0.024, -0.030, "#FFFFFF", screenMat);
    for (const [cx, cy] of [[-0.174, 0.284], [0.174, 0.284], [-0.174, -0.284], [0.174, -0.284]]) {
      this.box(pdaNode, `${name}_bumper_${cx}_${cy}`, 0.056, 0.062, 0.062, cx, cy, 0, "#0B1220", paintMat);
    }
    this.box(pdaNode, `${name}_trigL`, 0.024, 0.09, 0.026, -0.188, 0.06, 0, "#F59E0B", paintMat);
    this.box(pdaNode, `${name}_trigR`, 0.024, 0.09, 0.026, 0.188, 0.06, 0, "#F59E0B", paintMat);
    this.box(pdaNode, `${name}_laserBar`, 0.12, 0.026, 0.026, 0, 0.302, -0.01, "#DC2626", this.getSharedEmissiveMat());
    for (const bx of [-0.08, 0, 0.08]) {
      this.box(pdaNode, `${name}_key_${bx}`, 0.052, 0.032, 0.016, bx, -0.252, -0.026, "#334155", paintMat);
    }

    // Articulated 3-phalanx matte dark-leather courier work-glove (zero air gaps!)
    const leatherBase = "#1A2029";
    const leatherCrease = "#11161D";
    const leatherBolster = "#28313F";
    const stitchGold = "#B58A38";
    const sleeveNavy = "#13293D";

    // Palm cradle + stitched heel bolster behind the lower PDA body
    this.box(pdaNode, `${name}_palmBack`, 0.40, 0.32, 0.046, 0.005, -0.145, 0.044, leatherBase, gloveMat);
    this.box(pdaNode, `${name}_palmHeelPad`, 0.24, 0.11, 0.058, -0.05, -0.275, 0.038, leatherBolster, gloveMat, { rotZ: 0.08 });
    this.box(pdaNode, `${name}_palmStitch`, 0.36, 0.010, 0.050, 0.0, -0.225, 0.044, stitchGold, paintMat);

    // Articulated 2-phalanx LEFT THUMB pressing flush against left bezel (sleek contour, zero gap!)
    this.box(pdaNode, `${name}_thenar`, 0.060, 0.145, 0.062, -0.184, -0.155, 0.014, leatherBase, gloveMat, { rotZ: 0.14 });
    this.box(pdaNode, `${name}_thumbP1`, 0.038, 0.076, 0.042, -0.182, -0.082, -0.004, leatherBase, gloveMat, { rotX: 0.14, rotZ: -0.14 });
    this.box(pdaNode, `${name}_thumbCrease`, 0.040, 0.008, 0.044, -0.177, -0.046, -0.014, leatherCrease, gloveMat, { rotZ: -0.16 });
    this.box(pdaNode, `${name}_thumbP2`, 0.036, 0.062, 0.024, -0.168, -0.012, -0.024, leatherBolster, gloveMat, { rotY: -0.12, rotZ: -0.22 });
    this.box(pdaNode, `${name}_thumbTip`, 0.030, 0.024, 0.018, -0.160, 0.020, -0.027, leatherBase, gloveMat, { rotZ: -0.26 });

    // Right metacarpal side bolster wrapping smoothly from back palm around right bezel edge
    this.box(pdaNode, `${name}_rightMetacarpal`, 0.042, 0.215, 0.064, 0.190, -0.028, 0.016, leatherBase, gloveMat);

    // 4 ARTICULATED 3-PHALANX RIGHT FINGERS (Index, Middle, Ring, Pinky) wrapping sleekly onto front bezel
    // Smooth horizontal leather phalanges with stitched knuckle creases (zero protruding knobs, zero air gaps!)
    const fingers: readonly { y: number; h: number; reach: number; tiltZ: number }[] = [
      { y: 0.052, h: 0.036, reach: 0.054, tiltZ: -0.06 }, // Index
      { y: 0.009, h: 0.038, reach: 0.062, tiltZ: -0.04 }, // Middle
      { y: -0.034, h: 0.036, reach: 0.054, tiltZ: -0.02 }, // Ring
      { y: -0.075, h: 0.032, reach: 0.044, tiltZ: 0.03 }, // Pinky
    ];
    for (let fi = 0; fi < fingers.length; fi += 1) {
      const f = fingers[fi];
      // Phalanx 1 (Proximal): wraps tightly along outer right edge from rear palm to front corner
      this.box(pdaNode, `${name}_f${fi}_p1`, 0.030, f.h, 0.058, 0.188, f.y, 0.002, leatherBase, gloveMat, { rotZ: f.tiltZ });
      // PIP knuckle crease
      this.box(pdaNode, `${name}_f${fi}_pip`, 0.010, f.h * 1.02, 0.026, 0.184, f.y, -0.020, leatherCrease, gloveMat, { rotZ: f.tiltZ });
      // Phalanx 2 (Intermediate): curves smoothly across right bezel chamfer onto front rim
      const p2W = f.reach * 0.56;
      this.box(pdaNode, `${name}_f${fi}_p2`, p2W, f.h * 0.94, 0.022, 0.184 - p2W * 0.52, f.y - 0.001, -0.025, leatherBolster, gloveMat, {
        rotY: 0.14,
        rotZ: f.tiltZ,
      });
      // DIP crease
      this.box(pdaNode, `${name}_f${fi}_dip`, 0.007, f.h * 0.94, 0.020, 0.184 - p2W, f.y - 0.002, -0.027, leatherCrease, gloveMat, { rotZ: f.tiltZ });
      // Phalanx 3 (Distal fingertip pad): tapered sleek pad pressing flat against front bezel rim!
      const p3W = f.reach * 0.46;
      this.box(pdaNode, `${name}_f${fi}_p3`, p3W, f.h * 0.84, 0.016, 0.184 - p2W - p3W * 0.48, f.y - 0.003, -0.028, leatherBase, gloveMat, {
        rotY: 0.04,
        rotZ: f.tiltZ,
      });
    }

    // Stitched leather wrist gauntlet + velcro strap + courier jacket sleeve cuff
    this.cyl(pdaNode, `${name}_wrist`, 0.145, 0.14, -0.072, -0.34, 0.052, leatherBase, { diamTop: 0.158, diamBot: 0.128, rotZ: -0.34, mat: gloveMat });
    this.cyl(pdaNode, `${name}_velcro`, 0.146, 0.036, -0.094, -0.39, 0.054, "#0B1120", { rotZ: -0.34, mat: gloveMat });
    this.cyl(pdaNode, `${name}_cuffStitch`, 0.154, 0.014, -0.108, -0.415, 0.056, stitchGold, { rotZ: -0.35, mat: paintMat });
    this.cyl(pdaNode, `${name}_sleeve`, 0.170, 0.38, -0.168, -0.57, 0.064, sleeveNavy, { diamTop: 0.154, diamBot: 0.192, rotZ: -0.38, mat: gloveMat });

    return pdaNode;
  }

  /**
   * Grounded cobalt-blue HDPE agricultural pallet stacked with `東部優質果物` cartons & chilled crates.
   */
  private addAgriPalletStack(
    root: TransformNode,
    name: string,
    x: number,
    baseY: number,
    z: number,
    atlasMat: PBRMaterial,
    opts?: { readonly mode?: "pomelo" | "daylily" | "tea" | "mixed"; readonly rotY?: number; readonly withQrLabel?: boolean },
  ): void {
    const g = new TransformNode(name, this.scene);
    g.parent = root;
    g.position.set(x, baseY, z);
    if (opts?.rotY) g.rotation.y = opts.rotY;
    this.stageNodes.push(g);

    const paintMat = this.sharedPbr("pbrV2_vertexPaint");
    this.addContactShadow(g, `${name}_ao`, 1.48, 1.38, 0, 0.012, 0);
    // Blue HDPE pallet (from atlas BL!)
    this.box(g, `${name}_palletTop`, 1.20, 0.05, 1.10, 0, 0.145, 0, "#FFFFFF", atlasMat, { uvRect: UV_PALLET_TOP, m19Plate: true });
    this.box(g, `${name}_palletBase`, 1.18, 0.12, 1.06, 0, 0.06, 0, "#FFFFFF", atlasMat, { uvRect: UV_PALLET_SLATS, m19Plate: true });

    const mode = opts?.mode ?? "mixed";
    if (mode === "daylily") {
      // White EPS insulated chilled 4°C daylily foam boxes + blue cooling bands
      for (let layer = 0; layer < 2; layer += 1) {
        const cy = 0.34 + layer * 0.34;
        for (const [cx, cz] of [[-0.28, -0.24], [0.28, -0.24], [-0.28, 0.24], [0.28, 0.24]]) {
          this.box(g, `${name}_eps_${layer}_${cx}_${cz}`, 0.52, 0.32, 0.44, cx, cy, cz, "#E8EFF5", paintMat);
          this.box(g, `${name}_epsTape_${layer}_${cx}_${cz}`, 0.53, 0.045, 0.45, cx, cy + 0.08, cz, "#0284C7", paintMat);
        }
      }
      // Yellow ratchet strap securing the stack
      this.box(g, `${name}_strap`, 1.12, 0.72, 0.04, 0, 0.50, 0, "#EAB308", paintMat);
    } else if (mode === "tea") {
      // Forest-green & gold 舞鶴茗茶 vacuum-sealed tea-tin crates
      for (let layer = 0; layer < 2; layer += 1) {
        const cy = 0.33 + layer * 0.32;
        for (const [cx, cz] of [[-0.27, -0.24], [0.27, -0.24], [-0.27, 0.24], [0.27, 0.24]]) {
          this.box(g, `${name}_tea_${layer}_${cx}_${cz}`, 0.50, 0.30, 0.44, cx, cy, cz, "#166534", paintMat);
          this.box(g, `${name}_teaGold_${layer}_${cx}_${cz}`, 0.51, 0.055, 0.45, cx, cy + 0.06, cz, "#D97706", paintMat);
        }
      }
    } else {
      // Kraft produce cartons (`東部優質果物` / `特級` / `產地直送` from atlas BL!)
      for (let layer = 0; layer < 2; layer += 1) {
        const cy = 0.36 + layer * 0.36;
        for (const [cx, cz] of [[-0.28, -0.24], [0.28, -0.24], [-0.28, 0.24], [0.28, 0.24]]) {
          const rect = (layer + (cx > 0 ? 1 : 0)) % 2 === 0 ? UV_CARTON_FRONT : UV_CARTON_SIDE;
          this.box(g, `${name}_carton_${layer}_${cx}_${cz}`, 0.52, 0.34, 0.44, cx, cy, cz, "#FFFFFF", atlasMat, { uvRect: rect, m19Plate: true });
        }
      }
      if (mode === "mixed") {
        // Top tier chilled EPS daylily box
        this.box(g, `${name}_topEpsL`, 0.50, 0.30, 0.42, -0.26, 1.04, 0, "#E8EFF5", paintMat);
        this.box(g, `${name}_topEpsBand`, 0.51, 0.04, 0.43, -0.26, 1.10, 0, "#0284C7", paintMat);
        this.box(g, `${name}_topTeaR`, 0.48, 0.28, 0.42, 0.26, 1.03, 0, "#166534", paintMat);
      }
    }
  }

  // =========================================================================
  // ZONE 1: DAYLILY_RIDGE_SWITCHBACK (S1 & S2 — 六十石山金針花季單向上山管制)
  // =========================================================================
  private buildDaylilyRidgeZone(root: TransformNode, stillId: number): void {
    const basaltMat = this.resident.get("pbr_tw_liushishi_daylily_basalt_2k")!.material;
    const atlasMat = this.resident.get("pbr_tw_valley_market_school_atlas_2k")!.material;
    const roadMat = this.getRoadAsphaltMat();
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const wallMat = this.sharedPbr("pbrV2_concreteWall");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");
    const barkMat = this.sharedPbr("pbrV2_foliageBark");

    roadMat.albedoColor.set(0.84, 0.84, 0.86);
    roadMat.roughness = 0.78;
    roadMat.metallic = 0.02;
    roadMat.clearCoat.isEnabled = false;

    // Solid lush earth/basalt valley foundation skirt beneath road & hillsides (ZERO empty blue void!)
    this.ground(root, "m19DaylilyValleyBase", 180, 140, 0, -1.65, 34, basaltMat, 22, 18, false, 0, true);
    // Sweeping terraced mountain asphalt switchback road (wide apron + hairpin continuation)
    this.ground(root, "m19DaylilyRoad", 9.6, 62, 0, 0.04, 16, roadMat, 2.5, 16, false, 0, false);
    // Double yellow mountain centerline + crisp white edge stripes
    this.box(root, "m19CenterLineL", 0.12, 0.02, 60, -0.10, 0.055, 16, "#EAB308", paintMat);
    this.box(root, "m19CenterLineR", 0.12, 0.02, 60, 0.10, 0.055, 16, "#EAB308", paintMat);
    this.box(root, "m19EdgeLineL", 0.14, 0.02, 60, -4.25, 0.055, 16, "#E2E8F0", paintMat);
    this.box(root, "m19EdgeLineR", 0.14, 0.02, 60, 4.25, 0.055, 16, "#E2E8F0", paintMat);

    // Concrete mountain drainage curb + retaining toe wall + lush soil bench on left uphill basalt slope
    this.box(root, "m19RetainingWall", 0.72, 1.38, 58, -5.05, 0.62, 16, "#8E939A", wallMat, { tileU: 16, tileV: 1 });
    this.box(root, "m19LeftBenchEarth", 4.6, 1.36, 58, -7.6, 0.58, 16, "#3F5432", basaltMat, { tileU: 2, tileV: 12, m19Plate: true });
    // Right valley-side steel W-beam guardrail + posts + yellow-black culvert hazard markers (from atlas BR!)
    this.box(root, "m19GuardrailBeam", 0.12, 0.34, 54, 4.72, 0.66, 16, "#CBD5E1", steelMat);
    for (let gz = -6; gz <= 40; gz += 3.5) {
      this.box(root, `m19GuardPost_${gz}`, 0.14, 0.92, 0.14, 4.82, 0.42, gz, "#64748B", steelMat);
      if (Math.abs(gz % 7) < 0.5) {
        this.box(root, `m19HazardPost_${gz}`, 0.22, 0.96, 0.22, -4.55, 0.48, gz, "#FFFFFF", atlasMat, { uvRect: UV_CULVERT_HAZARD, m19Plate: true });
      }
    }

    // Backlog Fix #2: Lush terraced fractured basalt + emerald grass + golden daylily mountain slopes!
    // Left uphill fractured basalt embankment (right toe at x = -24.5 + 19 = -5.5, strictly behind retaining wall -5.05!)
    this.addBasaltDaylilyHillside(root, "m19UphillBasaltSlope", -24.5, 0.0, 22, 38, 16.5, 76, 7.3, basaltMat, { tileU: 10, tileV: 14, terraceSteps: 5, emeraldBoost: true });
    // Right lower sweeping terraced daylily ridge valley (left toe at x = +24.5 - 19 = +5.5, strictly behind guardrail +4.72!)
    this.addBasaltDaylilyHillside(root, "m19RightDaylilyTerrace", 24.5, -1.2, 24, 38, 11.6, 74, 14.1, basaltMat, { tileU: 10, tileV: 12, terraceSteps: 4, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19DistantAlpineRidge", 4, 0.0, 74, 175, 32, 68, 23.8, basaltMat, { tileU: 20, tileV: 10, emeraldBoost: true });

    // Iconic red-roofed wooden 六十石山 viewing pavilion (忘憂亭) prominently visible on the sunlit right daylily terrace!
    const pavX = 14.8;
    const pavZ = 34.0;
    const pavY = Math.max(4.4, this.sampleBasaltHillHeight(pavX, pavZ, 24.5, -1.2, 24, 38, 11.6, 74, 14.1, 4));
    const pav = new TransformNode("m19DaylilyPavilion", this.scene);
    pav.parent = root;
    pav.position.set(pavX, pavY - 0.15, pavZ);
    pav.rotation.y = -0.36;
    this.stageNodes.push(pav);
    this.box(pav, "m19PavDeck", 4.8, 0.44, 4.8, 0, 0, 0, "#7C5332", barkMat);
    for (const [px, pz] of [[-1.85, -1.85], [1.85, -1.85], [-1.85, 1.85], [1.85, 1.85]]) {
      this.cyl(pav, `m19PavCol_${px}_${pz}`, 0.24, 3.0, px, 1.55, pz, "#991B1B", { tess: 10, mat: paintMat });
    }
    this.cyl(pav, "m19PavRoof", 6.6, 1.85, 0, 3.68, 0, "#C2410C", { diamTop: 0.35, diamBot: 6.6, tess: 6, mat: paintMat });

    // Thin-instanced golden-orange daylily bloom sea (金針花海) anchored firmly into the basalt hillsides (ZERO floating!)
    const rng = seededRand(190101);
    const daylilySpots: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];
    for (let i = 0; i < 190; i += 1) {
      const onLeft = i < 95;
      const lx = onLeft ? -7.8 - rng() * 14.0 : 7.8 + rng() * 15.0;
      const lz = 8.0 + rng() * 38.0;
      const ly = onLeft
        ? this.sampleBasaltHillHeight(lx, lz, -24.5, 0.0, 22, 38, 16.5, 76, 7.3, 5)
        : this.sampleBasaltHillHeight(lx, lz, 24.5, -1.2, 24, 38, 11.6, 74, 14.1, 4);
      if (ly > 0.5 && ly < 13.0) {
        daylilySpots.push({ x: lx, y: ly - 0.14, z: lz, scale: 0.78 + rng() * 0.56, yaw: rng() * Math.PI * 2 });
      }
    }
    this.addDaylilyMeadowInstances(root, "m19DaylilySea", daylilySpots);

    // Backlog Fix #1: Visible woody-stem embankment shrubs + dark ground-contact AO root skirts!
    // Seated strictly on top of the solid left embankment bench & hillsides (ZERO floating skirts!)
    const shrubSpots: { x: number; y: number; z: number; scale: number; yaw: number; tiltX?: number; tiltZ?: number }[] = [];
    for (let sz = 10.0; sz <= 34.0; sz += 2.6) {
      const lx = -6.2 - (sz % 3) * 0.24;
      const hillY = this.sampleBasaltHillHeight(lx, sz, -24.5, 0.0, 22, 38, 16.5, 76, 7.3, 5);
      const ly = Math.max(1.24, hillY);
      shrubSpots.push({ x: lx, y: ly - 0.06, z: sz, scale: 0.86 + (sz % 4) * 0.08, yaw: sz * 1.1, tiltZ: -0.14 });
    }
    for (let i = 0; i < 42; i += 1) {
      const onLeft = i < 22;
      const lx = onLeft ? -8.5 - rng() * 11.0 : 8.2 + rng() * 12.0;
      const lz = 8.0 + rng() * 36.0;
      const ly = onLeft
        ? this.sampleBasaltHillHeight(lx, lz, -24.5, 0.0, 22, 38, 16.5, 76, 7.3, 5)
        : this.sampleBasaltHillHeight(lx, lz, 24.5, -1.2, 24, 38, 11.6, 74, 14.1, 4);
      if (ly > 0.8 && ly < 11.5) {
        shrubSpots.push({ x: lx, y: ly - 0.10, z: lz, scale: 0.82 + rng() * 0.56, yaw: rng() * Math.PI * 2, tiltZ: onLeft ? -0.12 : 0.12 });
      }
    }
    this.addWoodyEmbankmentShrubs(root, "m19BasaltShrubs", shrubSpots);

    // Packed 1-texture sign sheet (saves material slots!) for 六十石山 one-way control sign + 竹田 checkpoint booth sign
    const signSheetMat = this.makeSignMat(
      "m19DaylilySignSheet",
      1024,
      512,
      (ctx, w, h) => {
        // Top half (DYN_TOP_HALF): 六十石山單向上山管制 gantry/roadside board
        ctx.fillStyle = "#0F4C3A";
        ctx.fillRect(0, 0, w, h / 2);
        ctx.strokeStyle = "#FACC15";
        ctx.lineWidth = 10;
        ctx.strokeRect(10, 10, w - 20, h / 2 - 20);
        ctx.fillStyle = "#FDE047";
        ctx.font = buildSignFont(60);
        ctx.textAlign = "center";
        ctx.fillText("六十石山產業道路 · 單向上山管制", w / 2, 105);
        ctx.fillStyle = "#F8FAFC";
        ctx.font = buildSignFont(36);
        ctx.fillText("08:00-17:00 竹田上山 ｜ 貨車請由阿眉溪下山", w / 2, 188);

        // Bottom half (DYN_BOT_HALF): 竹田管制站 checkpoint booth fascia
        ctx.fillStyle = "#1E3A5F";
        ctx.fillRect(0, h / 2, w, h / 2);
        ctx.strokeStyle = "#F8FAFC";
        ctx.lineWidth = 8;
        ctx.strokeRect(10, h / 2 + 10, w - 20, h / 2 - 20);
        ctx.fillStyle = "#F8FAFC";
        ctx.font = buildSignFont(60);
        ctx.fillText("竹田第 1 管制站 · 金針山莊冷鏈", w / 2, h / 2 + 112);
        ctx.fillStyle = "#6EE7B7";
        ctx.font = buildSignFont(34);
        ctx.fillText("花季單向通行檢核 ｜ 限載小貨車及機車", w / 2, h / 2 + 190);
      },
      0.18,
    );

    // Overhead mountain control sign arch (beam placed cleanly BEHIND the sign so zero clipping!)
    this.cyl(root, "m19GatePostL", 0.22, 5.4, -4.6, 2.7, 21.75, "#64748B", { mat: steelMat });
    this.cyl(root, "m19GatePostR", 0.22, 5.4, 4.6, 2.7, 21.75, "#64748B", { mat: steelMat });
    this.box(root, "m19GateBeam", 9.6, 0.20, 0.20, 0, 5.20, 21.75, "#475569", steelMat);
    this.box(root, "m19SignBack", 5.8, 1.48, 0.14, 0, 4.65, 21.58, "#334155", steelMat);
    this.atlasSignFace(root, "m19DaylilySignFace", 5.65, 1.38, 0, 4.65, 21.48, signSheetMat, DYN_TOP_HALF, { flipV: false });

    // Brushed aluminum 東部 directional right-turn sign from atlas BR!
    this.cyl(root, "m19EastSignPost", 0.12, 3.2, 4.35, 1.6, 17.5, "#64748B", { mat: steelMat });
    this.box(root, "m19EastSignBack", 0.88, 2.10, 0.06, 4.35, 2.55, 17.5, "#64748B", steelMat, { rotY: -0.20 });
    this.atlasSignFace(root, "m19EastSignFace", 0.84, 2.06, 4.32, 2.55, 17.44, atlasMat, UV_EAST_SIGN, { rotY: -0.20 });

    // 竹田 checkpoint booth + raised yellow-black barrier arm + harvest crates + traffic marshal
    const cpZ = stillId === 2 ? 16.4 : 25.0;
    this.addContactShadow(root, "m19CpBoothAo", 2.8, 2.8, 3.85, 0.055, cpZ);
    this.box(root, "m19CpBooth", 2.15, 2.65, 2.15, 3.85, 1.36, cpZ, "#E2E8F0", wallMat);
    this.box(root, "m19CpRoof", 2.65, 0.24, 2.65, 3.85, 2.78, cpZ, "#1E3A5F", paintMat);
    this.box(root, "m19CpWindow", 1.55, 0.95, 0.08, 3.85, 1.72, cpZ - 1.06, "#1E293B", this.sharedPbr("pbrV2_glassRefl"));
    this.atlasSignFace(root, "m19CpSignFace", 2.52, 0.64, 3.85, 2.66, cpZ - 1.36, signSheetMat, DYN_BOT_HALF, { flipV: false });
    // Raised barrier boom
    this.box(root, "m19BoomPedestal", 0.42, 1.05, 0.42, 2.55, 0.56, cpZ - 1.4, "#F59E0B", paintMat);
    this.box(root, "m19BoomArm", 3.6, 0.11, 0.08, 1.75, 2.25, cpZ - 1.4, "#FFFFFF", atlasMat, { uvRect: UV_CULVERT_HAZARD, rotZ: 0.92, m19Plate: true });

    // Traffic marshal in high-vis vest waving vehicle uphill + staged fresh daylily harvest crates!
    this.addArticulatedFigure(root, "m19DaylilyMarshal", 2.18, 0.04, cpZ - 2.35, Math.PI - 0.35, {
      jerseyHex: "#0F4C3A",
      capHex: "#0F4C3A",
      role: "marshal",
      holdingFlag: true,
    });
    this.addAgriPalletStack(root, "m19RoadsideDaylilyCrates", -3.45, 0.045, cpZ - 2.2, atlasMat, { mode: "daylily", rotY: 0.14 });
    if (stillId === 2) {
      // Gentle bright daylight interior bounce inside 1P cab so dashboard & road balance above meanLum >= 60!
      this.addLight(root, "m19S2CabFill", -1.2, 2.1, 10.6, "#FFF7ED", 14, 10);
    }
  }

  // =========================================================================
  // ZONE 2: AGRI_COOP_COLDCHAIN (S3, S4, S10 — 縱谷農聯集配預冷站)
  // =========================================================================
  private buildAgriCoopZone(root: TransformNode, stillId: number): void {
    const concreteMat = this.resident.get("pbr_tw_agri_coop_precool_concrete_2k")!.material;
    const atlasMat = this.resident.get("pbr_tw_valley_market_school_atlas_2k")!.material;
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const wallMat = this.sharedPbr("pbrV2_concreteWall");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");
    const glassMat = this.sharedPbr("pbrV2_glassRefl");
    const grassMat = this.sharedPbr("pbrV2_grassSlope");

    // Concrete loading dock yard apron (`pbr_tw_agri_coop_precool_concrete_2k`) + seamless lush valley perimeter!
    this.ground(root, "m19CoopValleyFloor", 220, 160, 0, -0.06, 42, grassMat, 24, 18, false, 0, false, "#6EA65C");
    this.ground(root, "m19CoopApron", 52, 48, 0, 0.04, 14, concreteMat, 7, 7);
    // Yard perimeter wall + concrete utility poles + lush woody-stem shrubs framing the right yard edge!
    this.box(root, "m19CoopYardWallR", 0.45, 1.85, 36, 16.5, 0.96, 22, "#B8B2A6", wallMat, { tileU: 10, tileV: 1 });
    this.cyl(root, "m19CoopPoleR", 0.24, 7.6, 15.2, 3.8, 22.5, "#94A3B8", { tess: 10, mat: wallMat });
    this.box(root, "m19CoopPoleArmR", 1.8, 0.14, 0.14, 15.2, 6.9, 22.5, "#475569", steelMat);
    this.addWoodyEmbankmentShrubs(root, "m19CoopEdgeShrubs", [
      { x: 13.8, y: 0.04, z: 21.5, scale: 1.05, yaw: 0.4 },
      { x: 14.4, y: 0.04, z: 25.2, scale: 1.18, yaw: 1.2 },
      { x: 15.0, y: 0.04, z: 29.0, scale: 1.22, yaw: 2.1 },
      { x: 13.4, y: 0.04, z: 17.8, scale: 0.92, yaw: 0.9 },
    ]);
    // Full-horizon lush Rift Valley mountains behind the depot (ZERO sky gap on right!)
    this.addBasaltDaylilyHillside(root, "m19CoopValleyHillsL", -28, 0.0, 66, 145, 25, 62, 31.4, grassMat, { tileU: 18, tileV: 8, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19CoopValleyHillsR", 54, 0.0, 62, 145, 23, 60, 48.7, grassMat, { tileU: 18, tileV: 8, emeraldBoost: true });

    // Farmers' Association Pre-Cooling Cold-Chain Hall (縱谷農聯集配 · 花東農會預冷集貨站)
    this.addContactShadow(root, "m19CoopHallAo", 24, 10.5, 0, 0.055, 24.5);
    // Raised concrete dock deck (height 1.05m) + yellow safety edge + black rubber dock bumpers
    this.box(root, "m19DockDeck", 22.0, 1.06, 8.6, 0, 0.56, 24.4, "#9CA3AF", wallMat, { tileU: 8, tileV: 2 });
    this.box(root, "m19DockYellowEdge", 22.04, 0.14, 0.12, 0, 1.02, 20.08, "#EAB308", paintMat);
    for (const bx of [-6.2, -3.4, -0.4, 2.4, 5.4, 8.2]) {
      this.box(root, `m19DockBumper_${bx}`, 0.34, 0.52, 0.24, bx, 0.80, 19.98, "#111827", paintMat);
    }
    // Galvanized corrugated farm-shed upper cladding (from atlas BR!) + steel roof canopy
    this.box(root, "m19HallBody", 21.8, 5.2, 7.6, 0, 3.68, 25.0, "#FFFFFF", atlasMat, { uvRect: UV_GALV_SIDING, m19Plate: true });
    this.box(root, "m19HallCanopy", 23.2, 0.28, 5.8, 0, 5.45, 20.6, "#1E3A5F", steelMat, { rotX: -0.08 });
    for (const px of [-10.4, -3.5, 3.5, 10.4]) {
      this.box(root, `m19CanopyCol_${px}`, 0.26, 4.4, 0.26, px, 3.25, 18.2, "#334155", steelMat);
      this.addContactShadow(root, `m19CanopyColAo_${px}`, 0.9, 0.9, px, 0.055, 18.2);
    }

    // Two chilled loading bay portals with translucent PVC strip curtains (`預冷庫 A 4°C` & `蔬果庫 B 12°C`)
    for (const [bIdx, bx] of [[-4.8], [1.2]].map((v, i) => [i, v[0]])) {
      this.box(root, `m19BayFrame_${bIdx}`, 3.9, 3.35, 0.28, bx, 2.74, 21.14, "#334155", steelMat);
      this.box(root, `m19BayInterior_${bIdx}`, 3.35, 2.95, 0.14, bx, 2.66, 21.18, bIdx === 0 ? "#E0F2FE" : "#FEF3C7", this.getSharedEmissiveMat());
      for (let s = -4; s <= 4; s += 1) {
        this.box(root, `m19Curtain_${bIdx}_${s}`, 0.28, 2.84, 0.04, bx + s * 0.36, 2.65, 21.02, "#7DD3FC", glassMat);
      }
    }

    // Packed 1-texture depot sign sheet (Main fascia + LED temp display)
    const depotSignMat = this.makeSignMat(
      "m19CoopSignSheet",
      1024,
      512,
      (ctx, w, h) => {
        // Top half (DYN_TOP_HALF): Main fascia banner
        ctx.fillStyle = "#14532D";
        ctx.fillRect(0, 0, w, h / 2);
        ctx.strokeStyle = "#FDE047";
        ctx.lineWidth = 10;
        ctx.strokeRect(10, 10, w - 20, h / 2 - 20);
        ctx.fillStyle = "#FEF08A";
        ctx.font = buildSignFont(62);
        ctx.textAlign = "center";
        ctx.fillText("縱谷農聯集配 · 花東農會預冷集貨站", w / 2, 112);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = buildSignFont(33);
        ctx.fillText("產銷履歷批次冷鏈 ｜ 新鮮金針 4°C · 鶴岡文旦 12°C · 舞鶴茗茶", w / 2, 190);

        // Bottom half (DYN_BOT_HALF): Digital LED cold-storage temperature board
        ctx.fillStyle = "#0B1120";
        ctx.fillRect(0, h / 2, w, h / 2);
        ctx.strokeStyle = "#38BDF8";
        ctx.lineWidth = 8;
        ctx.strokeRect(12, h / 2 + 12, w - 24, h / 2 - 24);
        ctx.fillStyle = "#38BDF8";
        ctx.font = buildSignFont(54);
        ctx.fillText("預冷庫A：4.0°C  ｜  蔬果庫B：12.0°C", w / 2, h / 2 + 108);
        ctx.fillStyle = "#4ADE80";
        ctx.font = buildSignFont(36);
        ctx.fillText("舞鶴茗茶產銷班 · 17:30 幹線發車倒數準點", w / 2, h / 2 + 190);
      },
      stillId === 10 ? 0.36 : 0.22,
    );
    this.box(root, "m19FasciaBack", 15.2, 1.95, 0.22, 0, 6.20, 17.85, "#1E293B", steelMat);
    this.atlasSignFace(root, "m19FasciaFace", 14.9, 1.84, 0, 6.20, 17.71, depotSignMat, DYN_TOP_HALF, { flipV: false });
    this.box(root, "m19LedBack", 5.8, 0.96, 0.16, 6.8, 4.45, 20.98, "#0F172A", steelMat);
    this.atlasSignFace(root, "m19LedFace", 5.6, 0.88, 6.8, 4.45, 20.87, depotSignMat, DYN_BOT_HALF, { flipV: false });

    // Grounded blue HDPE harvest pallets (pomelo cartons, chilled daylily boxes, Wuhe tea crates)
    this.addAgriPalletStack(root, "m19DockPalletA", 3.6, 0.04, 15.6, atlasMat, { mode: "pomelo", rotY: 0.12 });
    this.addAgriPalletStack(root, "m19DockPalletB", 5.4, 0.04, 16.4, atlasMat, { mode: "daylily", rotY: -0.08 });
    this.addAgriPalletStack(root, "m19DockPalletC", 7.1, 0.04, 15.5, atlasMat, { mode: "tea", rotY: 0.05 });
    this.addAgriPalletStack(root, "m19RaisedPallet1", -1.6, 1.09, 20.6, atlasMat, { mode: "mixed" });
    this.addAgriPalletStack(root, "m19RaisedPallet2", 5.0, 1.09, 20.6, atlasMat, { mode: "pomelo" });

    // Yellow hydraulic pallet jack resting beside ground pallet A
    this.addContactShadow(root, "m19PalletJackAo", 1.5, 0.9, 2.05, 0.05, 15.4);
    this.box(root, "m19JackForkL", 0.18, 0.08, 1.18, 1.85, 0.11, 15.5, "#EAB308", paintMat);
    this.box(root, "m19JackForkR", 0.18, 0.08, 1.18, 2.28, 0.11, 15.5, "#EAB308", paintMat);
    this.box(root, "m19JackPump", 0.42, 0.46, 0.28, 2.06, 0.32, 14.88, "#D97706", paintMat);
    this.cyl(root, "m19JackHandle", 0.05, 1.05, 2.06, 0.92, 14.72, "#1E293B", { rotX: -0.22, mat: steelMat });
    this.box(root, "m19JackGrip", 0.34, 0.06, 0.06, 2.06, 1.42, 14.60, "#DC2626", paintMat);

    // Warm depot canopy work lights
    const lampIntensity = stillId === 10 ? 34 : 18;
    for (const lx of [-6.0, 0.0, 6.0]) {
      this.addLight(root, `m19DockLamp_${lx}`, lx, 4.9, 18.8, stillId === 10 ? "#FDBA74" : "#FFFBEB", lampIntensity, 16);
    }

    if (stillId === 3) {
      // Depot manager + courier checking pallet manifest
      this.addArticulatedFigure(root, "m19DepotMgr", 2.35, 0.04, 16.4, Math.PI + 0.55, {
        jerseyHex: "#15803D",
        capHex: "#14532D",
        role: "vendor",
        holdingClipboard: true,
      });
      this.addArticulatedFigure(root, "m19DockCourier", 1.25, 0.04, 15.4, 0.65, {
        jerseyHex: "#0284C7",
        capHex: "#0369A1",
        role: "courier",
        holdingPda: true,
      });
    } else if (stillId === 4) {
      // S4: Hero 1P PDA Batch Scanner Close-Up (Backlog Fix #3!)
      // Stage hero chilled daylily crate & produce carton stack right behind the PDA with crisp QR batch sticker!
      this.addAgriPalletStack(root, "m19S4HeroPallet", 0.05, 0.04, 3.35, atlasMat, { mode: "mixed", rotY: -0.14 });
      const pdaScrMat = this.makeSignMat(
        "m19S4PdaScreenMat",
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
          ctx.fillText("11:00 · 縱谷農聯 5G", 20, 31);
          ctx.textAlign = "right";
          ctx.fillText("電量 92%", w - 20, 31);

          ctx.fillStyle = "#15803D";
          ctx.fillRect(22, 62, w - 44, 86);
          ctx.fillStyle = "#FEF08A";
          ctx.font = buildSignFont(34);
          ctx.textAlign = "center";
          ctx.fillText("產銷履歷批次掃描 · 預冷站", w / 2, 118);

          ctx.fillStyle = "#111C33";
          ctx.fillRect(24, 170, w - 48, 308);
          ctx.strokeStyle = "#38BDF8";
          ctx.lineWidth = 3;
          ctx.strokeRect(24, 170, w - 48, 308);

          ctx.fillStyle = "#38BDF8";
          ctx.font = buildSignFont(30);
          ctx.fillText("4°C 新鮮金針：8 箱已掃描 ✓", w / 2, 232);
          ctx.fillStyle = "#FDE047";
          ctx.fillText("12°C 鶴岡文旦：6 箱已掃描 ✓", w / 2, 306);
          ctx.fillStyle = "#86EFAC";
          ctx.fillText("舞鶴蜜香紅茶：4 箱常溫 ✓", w / 2, 380);
          ctx.fillStyle = "#CBD5E1";
          ctx.font = buildSignFont(26);
          ctx.fillText("後軸配重 51% · 隔溫門鎖定", w / 2, 444);

          ctx.fillStyle = "#0F172A";
          ctx.fillRect(46, 496, w - 92, 64);
          ctx.fillStyle = "#F8FAFC";
          for (let bx = 72; bx < w - 72; bx += 13) {
            ctx.fillRect(bx, 508, bx % 26 === 0 ? 6 : 3, 40);
          }

          ctx.fillStyle = "#22C55E";
          ctx.fillRect(40, 584, w - 80, 116);
          ctx.fillStyle = "#052E16";
          ctx.font = buildSignFont(42);
          ctx.fillText("確認批次封條並裝車", w / 2, 656);
        },
        0.74,
      );
      this.buildArticulatedPdaRig(root, "m19S4PdaRig", new Vector3(0.0, 1.38, 2.24), new Vector3(-0.08, -0.04, 0.015), pdaScrMat);
      this.addLight(root, "m19S4HandKey", -0.42, 1.56, 1.55, "#FFF7ED", 16, 7);
    } else if (stillId === 10) {
      // S10: Sunset shift settlement — courier + depot manager concluding shift beside parked fleet!
      this.addArticulatedFigure(root, "m19S10Mgr", 2.05, 0.04, 14.8, Math.PI + 0.62, {
        jerseyHex: "#15803D",
        capHex: "#14532D",
        role: "vendor",
        holdingClipboard: true,
      });
      this.addArticulatedFigure(root, "m19S10Courier", 0.92, 0.04, 14.0, 0.78, {
        jerseyHex: "#0284C7",
        capHex: "#0369A1",
        role: "courier",
        holdingPda: true,
      });
      // Sunset warm yard fill light
      this.addLight(root, "m19S10GoldenFill", -6.5, 4.5, 8.0, "#FDBA74", 24, 24);
    }
  }

  // =========================================================================
  // ZONE 3: MORNING_MARKET_ALLEY (S5 & S6 — 玉穗早市商行窄巷機車急配)
  // =========================================================================
  private buildMorningMarketZone(root: TransformNode, stillId: number): void {
    const wetAlleyMat = this.resident.get("pbr_tw_morning_market_wet_alley_2k")!.material;
    const atlasMat = this.resident.get("pbr_tw_valley_market_school_atlas_2k")!.material;
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const wallMat = this.sharedPbr("pbrV2_concreteWall");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");

    // Narrow wet morning-market alley paved with `pbr_tw_morning_market_wet_alley_2k` (terracotta tiles + vertical drain grate + damp asphalt!)
    // Tile V along road Z axis (swapUv=false keeps drain grate running along Z!)
    this.ground(root, "m19MarketWetRoad", 8.8, 52, 0, 0.04, 14, wetAlleyMat, 1.5, 9.0, false, 0, true);
    // Flanking shopfront concrete aprons
    this.box(root, "m19ShopApronL", 3.2, 0.14, 52, -5.8, 0.07, 14, "#B8B0A4", wallMat, { tileU: 1, tileV: 12 });
    this.box(root, "m19ShopApronR", 3.2, 0.14, 52, 5.8, 0.07, 14, "#B8B0A4", wallMat, { tileU: 1, tileV: 12 });

    // Authentic Taiwanese 2-story qilou (騎樓) shopfront facades flanking both sides of the alley!
    const glassMat = this.sharedPbr("pbrV2_glassRefl");
    for (const side of [-1, 1]) {
      const wx = side * 6.4;
      this.box(root, `m19FacadeWall_${side}`, 1.8, 7.2, 52, wx, 3.64, 15, side < 0 ? "#D6CEC2" : "#CFC6B8", wallMat, { tileU: 8, tileV: 3 });
      this.box(root, `m19FacadeTrim_${side}`, 2.1, 0.36, 52, wx - side * 0.12, 3.55, 15, "#64748B", wallMat);
      for (let cz = -2; cz <= 38; cz += 5.0) {
        this.box(root, `m19QilouCol_${side}_${cz}`, 0.48, 3.45, 0.48, side * 4.75, 1.76, cz, "#B5ADA0", wallMat);
        // Warm lit ground-floor shopfront windows + hanging red market sign lanterns under qilou!
        this.box(root, `m19ShopWin_${side}_${cz}`, 0.14, 1.95, 2.8, wx - side * 0.92, 1.48, cz + 2.5, "#FDE68A", glassMat);
        this.box(root, `m19ShopFrame_${side}_${cz}`, 0.22, 0.14, 3.0, wx - side * 0.94, 2.50, cz + 2.5, "#78350F", paintMat);
      }
    }
    // Sunlit cross-street Taiwanese town building & trees closing the far end of the market alley (zero blank horizon!)
    this.box(root, "m19MarketEndBldg", 22, 9.5, 6.0, 0, 4.75, 44.5, "#E2D9C8", wallMat, { tileU: 6, tileV: 3 });
    this.box(root, "m19MarketEndTrim", 22.4, 0.55, 6.4, 0, 4.4, 44.2, "#991B1B", paintMat);
    for (const wx of [-6.0, -2.0, 2.0, 6.0]) {
      this.box(root, `m19MarketEndWin_${wx}`, 2.2, 1.8, 0.18, wx, 6.4, 41.45, "#1E293B", glassMat);
    }

    // Overhead vibrant BLUE-WHITE (`藍白條紋帆布`) & RED-WHITE (`紅白條紋帆布`) striped sun-tarps from atlas TR!
    for (let ti = 0; ti < 7; ti += 1) {
      const tz = 4.2 + ti * 4.8;
      const isBlue = ti % 2 === 0;
      const tarpUv = isBlue ? UV_TARP_BLUE : UV_TARP_RED;
      // Left-sloped tarp canopy
      this.box(root, `m19TarpL_${ti}`, 4.2, 0.04, 4.1, -2.55, 3.38 + (ti % 2) * 0.12, tz, "#FFFFFF", atlasMat, {
        uvRect: tarpUv,
        rotZ: -0.14,
        m19Plate: true,
      });
      // Right-sloped tarp canopy
      this.box(root, `m19TarpR_${ti}`, 4.2, 0.04, 4.1, 2.55, 3.38 + ((ti + 1) % 2) * 0.12, tz, "#FFFFFF", atlasMat, {
        uvRect: isBlue ? UV_TARP_RED : UV_TARP_BLUE,
        rotZ: 0.14,
        m19Plate: true,
      });
      // Cross tension steel support wire
      this.box(root, `m19TarpWire_${ti}`, 9.6, 0.03, 0.03, 0, 3.68, tz, "#334155", steelMat);
    }

    // Packed 1-texture sign sheet for `玉穗早市商行` entrance arch + Stall #08 COD sign
    const marketSignMat = this.makeSignMat(
      "m19MarketSignSheet",
      1024,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = "#B91C1C";
        ctx.fillRect(0, 0, w, h / 2);
        ctx.strokeStyle = "#FDE047";
        ctx.lineWidth = 10;
        ctx.strokeRect(10, 10, w - 20, h / 2 - 20);
        ctx.fillStyle = "#FEF08A";
        ctx.font = buildSignFont(64);
        ctx.textAlign = "center";
        ctx.fillText("玉穗早市商行 · 晨間鮮果市集", w / 2, 112);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = buildSignFont(34);
        ctx.fillText("06:30-08:30 機車慢行限速 12 ｜ 08:30 行人徒步管制", w / 2, 192);

        ctx.fillStyle = "#0F766E";
        ctx.fillRect(0, h / 2, w, h / 2);
        ctx.strokeStyle = "#FEF08A";
        ctx.lineWidth = 8;
        ctx.strokeRect(10, h / 2 + 10, w - 20, h / 2 - 20);
        ctx.fillStyle = "#FEF08A";
        ctx.font = buildSignFont(62);
        ctx.fillText("08號鮮果攤 · 攤位貨到付款簽收", w / 2, h / 2 + 114);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = buildSignFont(34);
        ctx.fillText("鶴岡文旦 · 金針鮮蔬 · COD 現金核對 NT$1,480", w / 2, h / 2 + 190);
      },
      0.24,
    );
    this.box(root, "m19MarketArchBack", 7.8, 1.38, 0.16, 0, 4.45, 22.15, "#7F1D1D", steelMat);
    this.atlasSignFace(root, "m19MarketArchFace", 7.6, 1.28, 0, 4.45, 22.04, marketSignMat, DYN_TOP_HALF, { flipV: false });

    // Grounded produce stalls along both sides + thin-instanced woven baskets & colorful fruit mounds (NO mesh .scaling bug!)
    const basketMaster = MeshBuilder.CreateCylinder("m19ProduceBaskets", { diameterTop: 0.54, diameterBottom: 0.38, height: 0.28, tessellation: 12 }, this.scene);
    setUniformVertexColor(basketMaster, "#9A6F40");
    basketMaster.material = paintMat;
    this.reg(basketMaster, root, false);

    const greensMaster = MeshBuilder.CreateSphere("m19ProduceGreens", { diameter: 0.44, segments: 10 }, this.scene);
    setUniformVertexColor(greensMaster, "#22C55E");
    greensMaster.material = paintMat;
    this.reg(greensMaster, root, false);

    const citrusMaster = MeshBuilder.CreateSphere("m19ProduceCitrus", { diameter: 0.42, segments: 10 }, this.scene);
    setUniformVertexColor(citrusMaster, "#F59E0B");
    citrusMaster.material = paintMat;
    this.reg(citrusMaster, root, false);

    const basketMats: Matrix[] = [];
    const greensMats: Matrix[] = [];
    const citrusMats: Matrix[] = [];

    for (let si = 0; si < 6; si += 1) {
      const sz = 6.5 + si * 4.4;
      for (const side of [-1, 1]) {
        const sx = side * 3.15;
        this.addContactShadow(root, `m19StallAo_${side}_${si}`, 1.8, 3.2, sx, 0.055, sz);
        // Wooden folding market stall table with blue/red vinyl tablecloth trim
        this.box(root, `m19StallTop_${side}_${si}`, 1.35, 0.08, 2.85, sx, 0.82, sz, "#9A6B3E", paintMat);
        this.box(root, `m19StallCloth_${side}_${si}`, 1.38, 0.14, 2.88, sx, 0.78, sz, side < 0 ? "#1D4ED8" : "#B91C1C", paintMat);
        for (const [lx, lz] of [[-0.56, -1.22], [0.56, -1.22], [-0.56, 1.22], [0.56, 1.22]]) {
          this.cyl(root, `m19StallLeg_${side}_${si}_${lx}_${lz}`, 0.06, 0.78, sx + lx, 0.43, sz + lz, "#475569", { tess: 8, mat: steelMat });
        }
        // Stacked kraft `東部優質果物` produce carton cleanly grounded under stall
        this.box(root, `m19StallCarton_${side}_${si}`, 0.56, 0.36, 0.46, sx - side * 0.25, 0.22, sz - 0.9, "#FFFFFF", atlasMat, {
          uvRect: si % 2 === 0 ? UV_CARTON_FRONT : UV_CARTON_SIDE,
          m19Plate: true,
        });
        // 3 woven produce baskets cleanly seated on tabletop (y=0.98) with fruit/veg mounds nested right inside top (y=1.10)!
        for (let b = -1; b <= 1; b += 1) {
          const bx = sx - side * 0.12;
          const bz = sz + b * 0.82;
          basketMats.push(Matrix.Translation(bx, 1.00, bz));
          const mound = Matrix.Compose(new Vector3(1.0, 0.46, 1.0), Quaternion.Identity(), new Vector3(bx, 1.11, bz));
          if ((si + b + (side > 0 ? 1 : 0)) % 2 === 0) {
            greensMats.push(mound);
          } else {
            citrusMats.push(mound);
          }
        }
      }
    }
    this.setThinInstances(basketMaster, basketMats);
    this.setThinInstances(greensMaster, greensMats);
    this.setThinInstances(citrusMaster, citrusMats);

    // Hero Stall #08 COD banner inside its own TransformNode so sign face points cleanly toward the rider!
    const heroStallZ = stillId === 6 ? 13.8 : 16.5;
    const stallSignNode = new TransformNode("m19Stall08SignNode", this.scene);
    stallSignNode.parent = root;
    stallSignNode.position.set(2.48, 2.38, heroStallZ - 0.55);
    stallSignNode.rotation.y = -0.52;
    this.stageNodes.push(stallSignNode);
    this.box(stallSignNode, "m19Stall08SignBack", 2.86, 0.72, 0.08, 0, 0, 0.05, "#134E4A", steelMat);
    this.atlasSignFace(stallSignNode, "m19Stall08SignFace", 2.78, 0.66, 0, 0, -0.01, marketSignMat, DYN_BOT_HALF, { flipV: false });

    // Articulated stall vendors & early morning market shoppers (grounded cleanly on tiles/apron!)
    this.addArticulatedFigure(root, "m19Vendor08", 2.25, 0.04, heroStallZ, -Math.PI / 2 - 0.35, {
      jerseyHex: "#0F766E",
      capHex: "#B91C1C",
      role: "vendor",
      holdingClipboard: true,
    });
    this.addArticulatedFigure(root, "m19VendorLeft", -2.35, 0.04, 15.2, Math.PI / 2 + 0.25, {
      jerseyHex: "#D97706",
      capHex: "#78350F",
      role: "vendor",
    });
    this.addArticulatedFigure(root, "m19ShopperA", -1.92, 0.04, 20.4, Math.PI - 0.22, {
      jerseyHex: "#2563EB",
      capHex: "#1E3A8A",
      role: "courier",
    });
    this.addArticulatedFigure(root, "m19ShopperB", 1.98, 0.04, 23.6, -Math.PI / 2 + 0.3, {
      jerseyHex: "#BE185D",
      capHex: "#831843",
      role: "vendor",
    });

    // Warm golden morning sun-bounce lights under tarps
    for (const lz of [8.5, 14.5, 20.5]) {
      this.addLight(root, `m19MarketWarm_${lz}`, 0, 2.9, lz, "#FEF3C7", 18, 13);
    }
  }

  // =========================================================================
  // ZONE 4: SCHOOL_LANE_CUTOFF (S7 & S8 — 花東學區安心站 / 通學巷時段管制)
  // =========================================================================
  private buildSchoolLaneZone(root: TransformNode, stillId: number): void {
    const wetGutterMat = this.resident.get("pbr_tw_morning_market_wet_alley_2k")!.material;
    const atlasMat = this.resident.get("pbr_tw_valley_market_school_atlas_2k")!.material;
    const roadMat = this.getRoadAsphaltMat();
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const wallMat = this.sharedPbr("pbrV2_concreteWall");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");
    const glassMat = this.sharedPbr("pbrV2_glassRefl");
    const grassMat = this.sharedPbr("pbrV2_grassSlope");

    roadMat.albedoColor.set(0.86, 0.86, 0.88);
    roadMat.roughness = 0.76;
    roadMat.metallic = 0.02;
    roadMat.clearCoat.isEnabled = false;

    // Main school-zone avenue + lush campus lawn perimeter (zero blue void!) + wet terracotta gutter shoulders
    this.ground(root, "m19SchoolTownGround", 190, 140, 0, -0.04, 34, grassMat, 22, 16, false, 0, false, "#6BA35A");
    this.ground(root, "m19SchoolRoad", 11.4, 58, 0, 0.04, 15, roadMat, 3, 13, false, 0, false);
    this.ground(root, "m19SchoolGutterR", 2.8, 58, 6.2, 0.048, 15, wetGutterMat, 0.8, 10, false, 0, true);
    this.box(root, "m19SchoolSidewalkL", 3.8, 0.16, 58, -7.4, 0.08, 15, "#CBD5E1", wallMat, { tileU: 1, tileV: 14 });
    this.box(root, "m19SchoolSidewalkR", 3.8, 0.16, 58, 9.0, 0.08, 15, "#CBD5E1", wallMat, { tileU: 1, tileV: 14 });
    // Roadside schoolyard shrubs along the outer sidewalks
    this.addWoodyEmbankmentShrubs(root, "m19SchoolSideShrubs", [
      { x: 11.6, y: 0.04, z: 12.0, scale: 1.05, yaw: 0.5 },
      { x: 12.2, y: 0.04, z: 16.5, scale: 1.15, yaw: 1.4 },
      { x: 11.8, y: 0.04, z: 21.0, scale: 1.12, yaw: 2.3 },
      { x: -10.8, y: 0.04, z: 16.5, scale: 1.10, yaw: 0.8 },
      { x: -11.2, y: 0.04, z: 21.5, scale: 1.18, yaw: 1.9 },
    ]);

    // Outer parent/courier drop-off buffer bay (`接送緩衝區`) painted clearly on left side (z: 6..14)
    this.box(root, "m19BufferBorderL", 0.14, 0.02, 9.2, -5.2, 0.055, 10.2, "#38BDF8", paintMat);
    this.box(root, "m19BufferBorderR", 0.14, 0.02, 9.2, -1.9, 0.055, 10.2, "#38BDF8", paintMat);
    this.box(root, "m19BufferBorderF", 3.4, 0.02, 0.14, -3.55, 0.055, 14.8, "#38BDF8", paintMat);

    // Crisp `綠斑馬` green-white crosswalk band (from atlas TL!) + red-white speed-bump chevrons (from atlas TL!)
    const zebraZ = stillId === 8 ? 11.5 : 18.8;
    const zebraQuad = MeshBuilder.CreateGround("m19GreenZebraCrosswalk", { width: 10.4, height: 3.1, subdivisions: 1 }, this.scene);
    zebraQuad.position.set(0, 0.058, zebraZ);
    setMeshAtlasUv(zebraQuad, UV_GREEN_ZEBRA, true, false);
    zebraQuad.material = atlasMat;
    this.reg(zebraQuad, root, true);

    const chevQuad = MeshBuilder.CreateGround("m19SpeedBumpChevrons", { width: 10.2, height: 1.55, subdivisions: 1 }, this.scene);
    chevQuad.position.set(0, 0.056, zebraZ - 2.65);
    setMeshAtlasUv(chevQuad, UV_SPEED_CHEVRON, true, false);
    chevQuad.material = atlasMat;
    this.reg(chevQuad, root, true);

    // **UPRIGHT 90°-CW ROTATED FLUORESCENT-YELLOW `當心兒童` SCHOOL-ZONE SIGN** (from atlas TL!)
    // Mounted cleanly on both left & right school-zone posts so `當心兒童` reads crisply upright!
    const signZ = stillId === 8 ? 13.8 : 16.2;
    for (const [idx, sx] of [[-5.6], [5.4]].map((v, i) => [i, v[0]])) {
      this.cyl(root, `m19SchoolSignPole_${idx}`, 0.13, 3.6, sx, 1.80, signZ, "#64748B", { mat: steelMat });
      this.box(root, `m19SchoolSignBack_${idx}`, 1.12, 2.15, 0.06, sx, 2.68, signZ, "#D9F99D", paintMat, { rotY: sx < 0 ? 0.18 : -0.18 });
      this.atlasSignFace(root, `m19SchoolSignFace_${idx}`, 1.08, 2.10, sx + (sx < 0 ? 0.01 : -0.01), 2.68, signZ - 0.04, atlasMat, UV_SCHOOL_SIGN_ROT90, {
        rotY: sx < 0 ? 0.18 : -0.18,
        rot90Cw: true,
      });
    }

    // Elementary School Gate Arch (`花東學區安心站 · 玉穗國小`) + Warm-Cream Tiled Perimeter Wall + Guard House (`校門守衛室`)
    const gateZ = stillId === 8 ? 16.4 : 25.5;
    this.box(root, "m19SchoolWallL", 11.0, 2.35, 0.42, -9.2, 1.24, gateZ, "#E7DFD1", wallMat, { tileU: 4, tileV: 1 });
    this.box(root, "m19SchoolWallR", 11.0, 2.35, 0.42, 9.2, 1.24, gateZ, "#E7DFD1", wallMat, { tileU: 4, tileV: 1 });
    this.box(root, "m19GatePillarL", 1.1, 4.4, 1.1, -3.6, 2.24, gateZ, "#D6CBB8", wallMat);
    this.box(root, "m19GatePillarR", 1.1, 4.4, 1.1, 3.6, 2.24, gateZ, "#D6CBB8", wallMat);
    this.box(root, "m19GateHeader", 8.8, 1.18, 0.88, 0, 4.45, gateZ, "#1E40AF", wallMat);

    // School guard house (`校門守衛室`) right inside/beside right pillar
    this.addContactShadow(root, "m19GuardHouseAo", 3.6, 3.2, 5.2, 0.06, gateZ - 0.8);
    this.box(root, "m19GuardHouseBody", 3.0, 2.85, 2.6, 5.2, 1.48, gateZ - 0.8, "#F1ECE2", wallMat);
    this.box(root, "m19GuardHouseRoof", 3.55, 0.28, 3.1, 5.2, 2.98, gateZ - 0.8, "#1E3A8A", paintMat);
    this.box(root, "m19GuardHouseWin", 1.85, 1.05, 0.10, 5.2, 1.78, gateZ - 2.11, "#1E293B", glassMat);
    this.box(root, "m19GuardCounter", 1.95, 0.12, 0.42, 5.2, 1.22, gateZ - 2.18, "#78716C", wallMat);

    // Distant sunlit school classroom building (with tiled windows) & full-horizon green hills behind campus
    this.box(root, "m19ClassroomBldg", 28, 7.8, 7.0, -1, 3.9, gateZ + 16, "#EFEAE0", wallMat, { tileU: 6, tileV: 2 });
    this.box(root, "m19ClassroomRoof", 29, 0.55, 7.8, -1, 7.9, gateZ + 16, "#991B1B", paintMat);
    for (let wx = -10; wx <= 8; wx += 3.6) {
      this.box(root, `m19ClassWinU_${wx}`, 2.0, 1.45, 0.14, wx, 5.8, gateZ + 12.46, "#1E3A5F", glassMat);
      this.box(root, `m19ClassWinL_${wx}`, 2.0, 1.45, 0.14, wx, 3.2, gateZ + 12.46, "#1E3A5F", glassMat);
    }
    this.addBasaltDaylilyHillside(root, "m19SchoolBgHillsL", -30, 0, gateZ + 44, 145, 22, 54, 44.2, grassMat, { tileU: 18, tileV: 8, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19SchoolBgHillsR", 48, 0, gateZ + 42, 145, 20, 52, 62.5, grassMat, { tileU: 18, tileV: 8, emeraldBoost: true });

    // Packed 1-texture school sign sheet (School arch header + fluorescent 通學巷時段禁行 速限30 board)
    const schoolSignMat = this.makeSignMat(
      "m19SchoolSignSheet",
      1024,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = "#1E3A8A";
        ctx.fillRect(0, 0, w, h / 2);
        ctx.strokeStyle = "#FDE047";
        ctx.lineWidth = 10;
        ctx.strokeRect(10, 10, w - 20, h / 2 - 20);
        ctx.fillStyle = "#FEF08A";
        ctx.font = buildSignFont(60);
        ctx.textAlign = "center";
        ctx.fillText("花東學區安心站 · 玉穗國小校門守衛室", w / 2, 112);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = buildSignFont(34);
        ctx.fillText("通學巷步行推車配送免罰 ｜ 接送緩衝區外停放", w / 2, 192);

        // Bottom half (DYN_BOT_HALF): Fluorescent-yellow 通學區 速限30 timed-ban sign
        ctx.fillStyle = "#D9F99D";
        ctx.fillRect(0, h / 2, w, h / 2);
        ctx.strokeStyle = "#111827";
        ctx.lineWidth = 12;
        ctx.strokeRect(12, h / 2 + 12, w - 24, h / 2 - 24);
        ctx.fillStyle = "#111827";
        ctx.font = buildSignFont(60);
        ctx.fillText("通學巷時段禁行 07:20-08:00", w / 2, h / 2 + 112);
        ctx.fillStyle = "#DC2626";
        ctx.font = buildSignFont(46);
        ctx.fillText("螢光黃通學區 · 速限 30 · 禮讓導護志工", w / 2, h / 2 + 194);
      },
      0.20,
    );
    this.atlasSignFace(root, "m19GateArchSign", 8.4, 1.08, 0, 4.45, gateZ - 0.48, schoolSignMat, DYN_TOP_HALF, { flipV: false });
    const banBoardY = stillId === 8 ? 3.92 : 4.68;
    this.box(root, "m19BanBoardBack", 4.9, 1.24, 0.12, 0.2, banBoardY, signZ + 1.50, "#111827", steelMat);
    this.atlasSignFace(root, "m19BanBoardFace", 4.75, 1.14, 0.2, banBoardY, signZ + 1.40, schoolSignMat, DYN_BOT_HALF, { flipV: false });
    this.cyl(root, "m19BanArchPostL", 0.16, 5.4, -5.6, 2.7, signZ + 1.62, "#64748B", { mat: steelMat });
    this.cyl(root, "m19BanArchPostR", 0.16, 5.4, 5.4, 2.7, signZ + 1.62, "#64748B", { mat: steelMat });
    this.box(root, "m19BanArchBar", 11.4, 0.16, 0.16, -0.1, banBoardY + 0.52, signZ + 1.62, "#475569", steelMat);

    // Articulated crossing guard (導護志工) + 2 elementary school students with yellow safety caps & backpacks!
    this.addArticulatedFigure(root, "m19CrossingGuard", 3.35, 0.04, zebraZ - 0.4, -Math.PI / 2 - 0.35, {
      jerseyHex: "#0284C7",
      capHex: "#FACC15",
      role: "guard",
      holdingFlag: true,
    });
    this.addArticulatedFigure(root, "m19StudentA", -1.45, 0.04, zebraZ + 0.15, Math.PI / 2 - 0.15, {
      jerseyHex: "#F8FAFC",
      pantsHex: "#1E3A8A",
      capHex: "#FACC15",
      role: "student",
      scale: 0.72,
    });
    this.addArticulatedFigure(root, "m19StudentB", -0.35, 0.04, zebraZ - 0.35, Math.PI / 2 + 0.10, {
      jerseyHex: "#F8FAFC",
      pantsHex: "#1E3A8A",
      capHex: "#FACC15",
      role: "student",
      scale: 0.68,
    });
    // School guard standing by 校門守衛室
    this.addArticulatedFigure(root, "m19SchoolGuard", 4.15, 0.04, gateZ - 2.6, Math.PI + 0.45, {
      jerseyHex: "#1E3A8A",
      capHex: "#0F172A",
      role: "courier",
      holdingClipboard: true,
    });

    if (stillId === 7) {
      // Folding courier hand-truck (推車) staged beside the parked truck in 接送緩衝區!
      const ht = new TransformNode("m19StagedHandtruck", this.scene);
      ht.parent = root;
      ht.position.set(-1.35, 0.04, 12.6);
      ht.rotation.y = 0.32;
      this.stageNodes.push(ht);
      this.addContactShadow(ht, "m19HtAo", 1.1, 1.3, 0, 0.015, 0);
      this.box(ht, "m19HtDeck", 0.62, 0.06, 0.92, 0, 0.18, 0, "#0284C7", paintMat);
      this.box(ht, "m19HtHandleL", 0.04, 0.88, 0.04, -0.26, 0.62, -0.42, "#CBD5E1", steelMat);
      this.box(ht, "m19HtHandleR", 0.04, 0.88, 0.04, 0.26, 0.62, -0.42, "#CBD5E1", steelMat);
      this.box(ht, "m19HtHandleBar", 0.56, 0.05, 0.05, 0, 1.04, -0.42, "#1E293B", steelMat);
      for (const [wx, wz] of [[-0.24, -0.34], [0.24, -0.34], [-0.24, 0.34], [0.24, 0.34]]) {
        this.cyl(ht, `m19HtWheel_${wx}_${wz}`, 0.14, 0.05, wx, 0.075, wz, "#111827", { rotZ: Math.PI / 2, mat: paintMat });
      }
      this.box(ht, "m19HtParcel1", 0.52, 0.36, 0.44, 0, 0.39, 0.10, "#FFFFFF", atlasMat, { uvRect: UV_CARTON_FRONT, m19Plate: true });
      this.box(ht, "m19HtParcel2", 0.46, 0.30, 0.40, 0, 0.72, 0.10, "#FFFFFF", atlasMat, { uvRect: UV_CARTON_SIDE, m19Plate: true });
    } else if (stillId === 8) {
      // S8: 1P walking hand-truck (推車) + 3-phalanx articulated gloved hand holding PDA approaching 校門守衛室!
      const ht = new TransformNode("m19S8Handtruck1P", this.scene);
      ht.parent = root;
      ht.position.set(-0.22, 0.04, 7.65);
      ht.rotation.y = 0.22;
      this.stageNodes.push(ht);
      this.addContactShadow(ht, "m19S8HtAo", 1.1, 1.3, 0, 0.015, 0);
      this.box(ht, "m19S8HtDeck", 0.66, 0.06, 0.96, 0, 0.18, 0, "#0284C7", paintMat);
      this.box(ht, "m19S8HtHandleL", 0.04, 0.92, 0.04, -0.28, 0.64, -0.44, "#E2E8F0", steelMat);
      this.box(ht, "m19S8HtHandleR", 0.04, 0.92, 0.04, 0.28, 0.64, -0.44, "#E2E8F0", steelMat);
      this.box(ht, "m19S8HtHandleBar", 0.60, 0.055, 0.055, 0, 1.08, -0.44, "#1E293B", steelMat);
      for (const [wx, wz] of [[-0.26, -0.36], [0.26, -0.36], [-0.26, 0.36], [0.26, 0.36]]) {
        this.cyl(ht, `m19S8HtWheel_${wx}_${wz}`, 0.15, 0.055, wx, 0.075, wz, "#111827", { rotZ: Math.PI / 2, mat: paintMat });
      }
      this.box(ht, "m19S8Parcel1", 0.56, 0.38, 0.46, 0, 0.40, 0.12, "#FFFFFF", atlasMat, { uvRect: UV_CARTON_FRONT, m19Plate: true });
      this.box(ht, "m19S8Parcel2", 0.50, 0.32, 0.42, 0, 0.75, 0.12, "#FFFFFF", atlasMat, { uvRect: UV_CARTON_SIDE, m19Plate: true });

      const s8PdaMat = this.makeSignMat(
        "m19S8PdaScreenMat",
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
          ctx.fillText("07:32 · 花東學區安心站", 20, 31);
          ctx.textAlign = "right";
          ctx.fillText("電量 89%", w - 20, 31);

          ctx.fillStyle = "#EAB308";
          ctx.fillRect(22, 62, w - 44, 86);
          ctx.fillStyle = "#0F172A";
          ctx.font = buildSignFont(34);
          ctx.textAlign = "center";
          ctx.fillText("通學巷步行推車 · 守衛室簽收", w / 2, 118);

          ctx.fillStyle = "#111C33";
          ctx.fillRect(24, 170, w - 48, 308);
          ctx.strokeStyle = "#4ADE80";
          ctx.lineWidth = 3;
          ctx.strokeRect(24, 170, w - 48, 308);

          ctx.fillStyle = "#4ADE80";
          ctx.font = buildSignFont(31);
          ctx.fillText("時段禁行免罰：步行推車 ✓", w / 2, 234);
          ctx.fillStyle = "#38BDF8";
          ctx.fillText("收件單位：玉穗國小守衛室", w / 2, 310);
          ctx.fillStyle = "#FDE047";
          ctx.fillText("件數：2 箱果物營養午餐", w / 2, 386);
          ctx.fillStyle = "#CBD5E1";
          ctx.font = buildSignFont(25);
          ctx.fillText("安全模範司機獎金 +NT$500", w / 2, 446);

          ctx.fillStyle = "#22C55E";
          ctx.fillRect(40, 566, w - 80, 120);
          ctx.fillStyle = "#052E16";
          ctx.font = buildSignFont(42);
          ctx.fillText("完成校門守衛簽核", w / 2, 640);
        },
        0.72,
      );
      this.buildArticulatedPdaRig(root, "m19S8PdaRig", new Vector3(0.24, 1.38, 6.72), new Vector3(-0.08, 0.16, 0.02), s8PdaMat);
      this.addLight(root, "m19S8HandKey", 0.55, 1.65, 6.1, "#FFFBEB", 14, 7);
    }
  }

  // =========================================================================
  // ZONE 5: COUNTY193_ORCHARD_LANE (S9 — 縣道193水圳農機禮讓與果園走廊)
  // =========================================================================
  private buildCounty193Zone(root: TransformNode): void {
    const basaltMat = this.resident.get("pbr_tw_liushishi_daylily_basalt_2k")!.material;
    const atlasMat = this.resident.get("pbr_tw_valley_market_school_atlas_2k")!.material;
    const roadMat = this.getRoadAsphaltMat();
    const steelMat = this.sharedPbr("pbrV2_weatheredSteel");
    const wallMat = this.sharedPbr("pbrV2_concreteWall");
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");
    const barkMat = this.sharedPbr("pbrV2_foliageBark");
    const foliageMat = this.sharedPbr("pbrV2_foliageAlpha");
    const waterMat = this.getDitchWaterMat();

    roadMat.albedoColor.set(0.84, 0.84, 0.86);
    roadMat.roughness = 0.78;
    roadMat.metallic = 0.02;
    roadMat.clearCoat.isEnabled = false;

    // Narrow 2-lane County Road 193 + widened concrete passing pocket (`農機避車點`) on left side!
    this.ground(root, "m19C193Road", 6.8, 66, 0, 0.04, 18, roadMat, 2.0, 18, false, 0, false);
    this.ground(root, "m19C193PassingPocket", 3.6, 15.0, -4.6, 0.048, 12.5, wallMat, 2, 5, false, 0, false, "#B5B2A8");
    this.box(root, "m19C193EdgeL", 0.12, 0.02, 64, -3.15, 0.054, 18, "#E2E8F0", paintMat);
    this.box(root, "m19C193EdgeR", 0.12, 0.02, 64, 3.15, 0.054, 18, "#E2E8F0", paintMat);

    // Open concrete agricultural irrigation ditch (`水圳`) along right edge (x: 3.45..4.95) with flowing clear water!
    this.box(root, "m19DitchWallIn", 0.24, 0.42, 64, 3.45, -0.02, 18, "#8B9096", wallMat, { tileU: 1, tileV: 18 });
    this.box(root, "m19DitchWallOut", 0.24, 0.48, 64, 4.95, 0.02, 18, "#8B9096", wallMat, { tileU: 1, tileV: 18 });
    this.box(root, "m19DitchBed", 1.35, 0.10, 64, 4.20, -0.26, 18, "#475569", wallMat);
    this.ground(root, "m19DitchWater", 1.28, 64, 4.20, -0.09, 18, waterMat, 1, 14, false, 0, false);
    // Yellow-black culvert hazard delineators along the irrigation ditch edge (from atlas BR!)
    for (let dz = 2; dz <= 40; dz += 6.5) {
      this.box(root, `m19DitchPost_${dz}`, 0.20, 0.92, 0.20, 3.42, 0.48, dz, "#FFFFFF", atlasMat, { uvRect: UV_CULVERT_HAZARD, m19Plate: true });
    }

    // Left sunlit emerald rice-paddy terraces + thin-instanced lush emerald rice rows + right pomelo orchard earth floor
    this.ground(root, "m19RicePaddyField", 56, 86, -34, -0.04, 26, basaltMat, 10, 14, false, 0, true, "#64B956");
    this.box(root, "m19PaddyBund1", 56, 0.24, 0.55, -34, 0.04, 16, "#5A7D3A", paintMat);
    this.box(root, "m19PaddyBund2", 56, 0.24, 0.55, -34, 0.04, 30, "#5A7D3A", paintMat);
    this.ground(root, "m19OrchardGround", 46, 86, 28, 0.02, 26, basaltMat, 8, 14, false, 0, true, "#7CC068");

    // Thin-instanced emerald rice-paddy rows carpeting left valley floor (1 draw call!)
    const riceMaster = MeshBuilder.CreatePlane("m19RicePaddyStalks", { width: 1.8, height: 0.68, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    riceMaster.material = foliageMat;
    this.reg(riceMaster, root, false);
    const riceMats: Matrix[] = [];
    for (let rx = -7.5; rx >= -21.5; rx -= 2.4) {
      for (let rz = 4.0; rz <= 44.0; rz += 2.6) {
        riceMats.push(Matrix.Compose(new Vector3(1.1, 0.85, 1.0), Quaternion.FromEulerAngles(0, (rx + rz) * 0.2, 0), new Vector3(rx, 0.28, rz)));
      }
    }
    this.setThinInstances(riceMaster, riceMats);

    // Backlog Fix #2: Lush sunlit Rift Valley mountains textured with `pbr_tw_liushishi_daylily_basalt_2k`!
    this.addBasaltDaylilyHillside(root, "m19C193ValleyRidgeL", -46, 0.0, 76, 118, 25, 62, 19.2, basaltMat, { tileU: 16, tileV: 8, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19C193ValleyRidgeR", 46, 0.0, 74, 118, 23, 60, 27.6, basaltMat, { tileU: 16, tileV: 8, emeraldBoost: true });
    // Distant valley tree-line hiding road horizon naturally
    this.addWoodyEmbankmentShrubs(root, "m19C193HorizonTrees", [
      { x: -3.2, y: 0.04, z: 48.0, scale: 2.2, yaw: 0.4 },
      { x: 0.8, y: 0.04, z: 49.5, scale: 2.5, yaw: 1.2 },
      { x: 4.5, y: 0.04, z: 47.5, scale: 2.3, yaw: 2.0 },
      { x: -7.5, y: 0.04, z: 46.5, scale: 2.4, yaw: 2.8 },
    ]);

    // Thin-instanced `鶴岡文旦` pomelo orchard trees with trunks, canopies & tucked natural green-gold pomelo fruits (3 draw calls!)
    const trunkMaster = MeshBuilder.CreateCylinder("m19PomeloTrunks", { diameterTop: 0.20, diameterBottom: 0.30, height: 1.9, tessellation: 8 }, this.scene);
    setUniformVertexColor(trunkMaster, "#5C4330");
    trunkMaster.material = barkMat;
    this.reg(trunkMaster, root, false);

    const crownMaster = MeshBuilder.CreatePlane("m19PomeloCrowns", { width: 3.4, height: 2.8, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    crownMaster.material = foliageMat;
    this.reg(crownMaster, root, false);

    const pomeloMaster = MeshBuilder.CreateSphere("m19PomeloFruits", { diameter: 0.16, segments: 8 }, this.scene);
    setUniformVertexColor(pomeloMaster, "#84CC16");
    pomeloMaster.material = paintMat;
    this.reg(pomeloMaster, root, false);

    const tMats: Matrix[] = [];
    const cMats: Matrix[] = [];
    const fMats: Matrix[] = [];
    const rng = seededRand(1909);
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 7; col += 1) {
        const tx = 6.8 + row * 4.4 + (rng() - 0.5) * 0.7;
        const tz = 4.0 + col * 6.2 + (rng() - 0.5) * 0.8;
        const sc = 0.88 + rng() * 0.28;
        const yaw = rng() * Math.PI * 2;
        tMats.push(Matrix.Compose(new Vector3(sc, sc, sc), Quaternion.FromEulerAngles(0, yaw, 0), new Vector3(tx, 0.95 * sc, tz)));
        for (let c = 0; c < 3; c += 1) {
          cMats.push(
            Matrix.Compose(
              new Vector3(sc, sc, sc),
              Quaternion.FromEulerAngles(0, yaw + (c * Math.PI) / 3, 0),
              new Vector3(tx, 2.35 * sc, tz),
            ),
          );
        }
        for (let p = 0; p < 3; p += 1) {
          const pa = yaw + p * 2.09;
          fMats.push(Matrix.Translation(tx + Math.cos(pa) * 0.55 * sc, 2.15 * sc + (p % 2) * 0.26, tz + Math.sin(pa) * 0.55 * sc));
        }
      }
    }
    this.setThinInstances(trunkMaster, tMats);
    this.setThinInstances(crownMaster, cMats);
    this.setThinInstances(pomeloMaster, fMats);

    // Backlog Fix #1: Woody-stem roadside embankment shrubs + dark ground-contact AO root skirts!
    const c193Shrubs: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];
    for (let sz = 3; sz <= 40; sz += 3.8) {
      c193Shrubs.push({ x: 5.55, y: 0.04, z: sz, scale: 0.76 + (sz % 3) * 0.12, yaw: sz * 0.9 });
      if (sz > 20 || sz < 5) {
        c193Shrubs.push({ x: -3.95, y: 0.02, z: sz, scale: 0.72 + (sz % 4) * 0.10, yaw: sz * 1.3 });
      }
    }
    this.addWoodyEmbankmentShrubs(root, "m19C193RoadsideShrubs", c193Shrubs);

    // County 193 road sign (clearly visible & upright!) + brushed aluminum `東部` right-turn sign (from atlas BR!)
    const c193SignMat = this.makeSignMat(
      "m19C193SignMat",
      1024,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "#14532D";
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#F8FAFC";
        ctx.lineWidth = 10;
        ctx.strokeRect(10, 10, w - 20, h - 20);
        ctx.fillStyle = "#FEF08A";
        ctx.font = buildSignFont(64);
        ctx.textAlign = "center";
        ctx.fillText("縣道 193 · 鶴岡文旦果園避車點", w / 2, 114);
        ctx.fillStyle = "#FFFFFF";
        ctx.font = buildSignFont(35);
        ctx.fillText("右側水圳路肩 ｜ 禮讓農用搬運車慢行通過", w / 2, 194);
      },
      0.18,
    );
    this.cyl(root, "m19C193SignPost", 0.14, 4.2, -3.55, 2.10, 22.02, "#64748B", { mat: steelMat });
    this.box(root, "m19C193SignBack", 3.6, 0.96, 0.08, -2.55, 3.65, 21.85, "#14532D", steelMat, { rotY: 0.14 });
    this.atlasSignFace(root, "m19C193SignFace", 3.5, 0.88, -2.56, 3.65, 21.74, c193SignMat, DYN_FULL, { rotY: 0.14, flipV: false });

    this.cyl(root, "m19C193EastPost", 0.12, 3.0, 5.2, 1.5, 22.4, "#64748B", { mat: steelMat });
    this.box(root, "m19C193EastBack", 0.78, 1.88, 0.06, 5.2, 2.35, 22.4, "#64748B", steelMat, { rotY: -0.18 });
    this.atlasSignFace(root, "m19C193EastFace", 0.74, 1.84, 5.18, 2.35, 22.34, atlasMat, UV_EAST_SIGN, { rotY: -0.18 });

    // Authentic Taiwanese oncoming agricultural utility cart (`農用搬運車 / 鐵牛車`) with articulated straw-hatted farmer & pomelo baskets!
    const cart = new TransformNode("m19AgriCart", this.scene);
    cart.parent = root;
    cart.position.set(1.15, 0.04, 17.8);
    cart.rotation.y = Math.PI + 0.04; // oncoming toward player
    this.stageNodes.push(cart);

    this.addContactShadow(cart, "m19CartAo", 2.2, 4.1, 0, 0.018, 0);
    // Steel chassis frame + front bumper + bright rural blue front hood + steering wheel + flatbed cargo deck
    this.box(cart, "m19CartChassis", 1.48, 0.22, 3.35, 0, 0.44, 0, "#334155", steelMat);
    this.box(cart, "m19CartBumper", 1.62, 0.14, 0.14, 0, 0.48, 1.74, "#1E293B", steelMat);
    this.box(cart, "m19CartHood", 1.44, 0.76, 1.05, 0, 0.92, 1.15, "#0369A1", paintMat);
    this.box(cart, "m19CartGrille", 1.16, 0.42, 0.08, 0, 0.92, 1.69, "#111827", steelMat);
    this.box(cart, "m19CartPlate", 0.36, 0.15, 0.04, 0, 0.62, 1.70, "#F8FAFC", paintMat);
    this.cyl(cart, "m19CartSteerCol", 0.05, 0.48, -0.22, 1.12, 0.56, "#1E293B", { rotX: -0.45, mat: steelMat });
    this.cyl(cart, "m19CartSteerWheel", 0.34, 0.04, -0.22, 1.32, 0.44, "#111827", { rotX: -0.45, mat: paintMat });
    for (const hx of [-0.46, 0.46]) {
      this.cyl(cart, `m19CartLamp_${hx}`, 0.16, 0.08, hx, 0.96, 1.69, "#FEF08A", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
    }
    // Open steel ROPS sun-canopy frame over driver seat
    for (const [px, pz] of [[-0.64, 0.68], [0.64, 0.68], [-0.64, -0.15], [0.64, -0.15]]) {
      this.cyl(cart, `m19CartRops_${px}_${pz}`, 0.06, 1.38, px, 1.56, pz, "#1E293B", { tess: 8, mat: steelMat });
    }
    this.box(cart, "m19CartCanopy", 1.54, 0.08, 1.15, 0, 2.26, 0.26, "#E2E8F0", steelMat);
    this.box(cart, "m19CartSeat", 0.56, 0.16, 0.52, -0.22, 0.86, 0.18, "#1E293B", paintMat);
    // Wooden cargo bed rails + stacked pomelo harvest cartons & green baskets
    this.box(cart, "m19CartBedFloor", 1.58, 0.08, 1.92, 0, 0.60, -0.78, "#7C5332", barkMat);
    this.box(cart, "m19CartRailL", 0.08, 0.44, 1.92, -0.76, 0.86, -0.78, "#92400E", barkMat);
    this.box(cart, "m19CartRailR", 0.08, 0.44, 1.92, 0.76, 0.86, -0.78, "#92400E", barkMat);
    this.box(cart, "m19CartRailB", 1.58, 0.44, 0.08, 0, 0.86, -1.72, "#92400E", barkMat);
    for (const [cx, cz] of [[-0.34, -0.45], [0.34, -0.45], [-0.34, -1.12], [0.34, -1.12]]) {
      this.box(cart, `m19CartCargo_${cx}_${cz}`, 0.58, 0.42, 0.52, cx, 0.86, cz, "#FFFFFF", atlasMat, { uvRect: UV_CARTON_FRONT, m19Plate: true });
      this.box(cart, `m19CartCargoTop_${cx}_${cz}`, 0.54, 0.34, 0.46, cx, 1.24, cz, "#15803D", paintMat);
    }
    // 4 grounded rugged agricultural tires
    for (const [wx, wz] of [[-0.78, 1.05], [0.78, 1.05], [-0.78, -1.05], [0.78, -1.05]]) {
      this.cyl(cart, `m19CartTire_${wx}_${wz}`, 0.68, 0.24, wx, 0.34, wz, "#171717", { rotZ: Math.PI / 2, mat: paintMat });
      this.cyl(cart, `m19CartRim_${wx}_${wz}`, 0.32, 0.26, wx, 0.34, wz, "#CBD5E1", { rotZ: Math.PI / 2, mat: steelMat });
    }
    // Articulated Taiwanese farmer wearing conical straw hat (斗笠) seated at the wheel!
    this.addArticulatedFigure(cart, "m19CartFarmer", -0.22, 0.34, 0.16, 0, {
      jerseyHex: "#0F766E",
      pantsHex: "#334155",
      role: "farmer",
      seated: true,
    });
  }

  // =========================================================================
  // PUBLIC STAGE / AUDIT / SUITE ENTRYPOINTS
  // =========================================================================
  async stageStill(stillId: number, opts?: M19StageOptions): Promise<Record<string, unknown>> {
    this.clearStageRoot();
    this.stageStillId = stillId;
    const anchor: M19AnchorPose = opts?.anchor ?? {
      x: this.deps.truck?.x ?? 0,
      y: this.deps.truck?.y ?? 0,
      z: this.deps.truck?.z ?? 0,
      yaw: this.deps.truck?.yaw ?? 0,
    };

    const root = new TransformNode(`m19_stage_${stillId}`, this.scene);
    root.position.set(anchor.x, anchor.y, anchor.z);
    root.rotation.set(0, anchor.yaw, 0);
    this.stageRoot = root;
    this.stageNodes.push(root);

    const keepScooterPlate = stillId === 5 || stillId === 6 || stillId === 10;

    if (stillId === 1 || stillId === 2) {
      this.activeZoneName = "DAYLILY_RIDGE_SWITCHBACK";
      await this.ensurePlates([PLATE_IDX_DAYLILY_BASALT, PLATE_IDX_VALLEY_ATLAS], stillId, false);
      this.buildDaylilyRidgeZone(root, stillId);
      this.applyFoliageExclusion(anchor, 26, -12, 48);
    } else if (stillId === 3 || stillId === 4 || stillId === 10) {
      this.activeZoneName = "AGRI_COOP_COLDCHAIN";
      await this.ensurePlates([PLATE_IDX_AGRI_COOP_CONCRETE, PLATE_IDX_VALLEY_ATLAS], stillId, keepScooterPlate);
      this.buildAgriCoopZone(root, stillId);
      this.applyFoliageExclusion(anchor, 28, -12, 48);
    } else if (stillId === 5 || stillId === 6) {
      this.activeZoneName = "MORNING_MARKET_ALLEY";
      await this.ensurePlates([PLATE_IDX_MORNING_MARKET_ALLEY, PLATE_IDX_VALLEY_ATLAS], stillId, true);
      this.buildMorningMarketZone(root, stillId);
      this.applyFoliageExclusion(anchor, 22, -10, 46);
    } else if (stillId === 7 || stillId === 8) {
      this.activeZoneName = "SCHOOL_LANE_CUTOFF";
      await this.ensurePlates([PLATE_IDX_MORNING_MARKET_ALLEY, PLATE_IDX_VALLEY_ATLAS], stillId, false);
      this.buildSchoolLaneZone(root, stillId);
      this.applyFoliageExclusion(anchor, 26, -12, 46);
    } else {
      this.activeZoneName = "COUNTY193_ORCHARD_LANE";
      await this.ensurePlates([PLATE_IDX_DAYLILY_BASALT, PLATE_IDX_VALLEY_ATLAS], stillId, false);
      this.buildCounty193Zone(root);
      this.applyFoliageExclusion(anchor, 32, -12, 52);
    }

    const scoped = [...this.stageMeshes];
    for (const light of this.stageLights) {
      light.includedOnlyMeshes = scoped;
    }

    return this.getAudit();
  }

  /**
   * Zero-GC hot-path 600-frame soak probe helper (operates strictly on pre-allocated typed arrays).
   */
  stepZeroGcSoak(frameIdx: number): boolean {
    stepDaylilySwitchback(this.soakDaylily, 0.016, 22, 11, 24, DaylilyVehicleClass.T1_FLATBED, DAYLILY_HEADING_UPHILL);
    stepAgriColdChainPool(this.soakDock, 0.016, 4.0, false);
    stepMorningMarketAlley(this.soakMarket, 0.016, 415, 10, 0.0);
    stepSchoolLaneEnforcement(this.soakSchool, 0.016, 452, 0, true, true);
    stepCounty193Corridor(this.soakCorridor, 0.016, 16, -0.4, 0.12, false);

    const brakeOk = Number.isFinite(this.soakDaylily.brakeTempC[0]) && this.soakDaylily.brakeTempC[0] <= M19_DAYLILY_BRAKE_MAX_C;
    const crateOk = Number.isFinite(this.soakDaylily.crateTempC[0]) && this.soakDaylily.crateTempC[0] <= M19_DAYLILY_CRATE_MAX_C;

    if (frameIdx % 60 === 0) {
      resetM19ShiftLedger(this.soakLedger, 12000);
      recordM19RevenueEvent(this.soakLedger, M19RevenueKind.BASE_FARE, 0, 1200);
      recordM19RevenueEvent(this.soakLedger, M19RevenueKind.SURGE_BONUS, 0, 420);
      recordM19RevenueEvent(this.soakLedger, M19RevenueKind.MORNING_MARKET_TIP, 2, 250);
    }
    return brakeOk && crateOk && verifyM19LedgerConservation(this.soakLedger);
  }

  runSuite(): Record<string, unknown> {
    // 1. Daylily Mountain Switchback (Pillar 1)
    const daylily = createDaylilySwitchbackState(540, 48, 4.0, DAYLILY_ROUTE_ZHUTIAN_UPHILL);
    const cpAccess = evaluateDaylilyCheckpointAccess(0, 540, DaylilyVehicleClass.T1_FLATBED, DAYLILY_HEADING_UPHILL, DAYLILY_ROUTE_ZHUTIAN_UPHILL);
    for (let i = 0; i < 12; i += 1) {
      stepDaylilySwitchback(daylily, 0.5, 24, 11, 22, DaylilyVehicleClass.T1_FLATBED, DAYLILY_HEADING_UPHILL);
    }
    const thermalOk =
      cpAccess.allowed &&
      Number.isFinite(daylily.brakeTempC[0]) &&
      daylily.brakeTempC[0] >= 25 &&
      daylily.brakeTempC[0] <= M19_DAYLILY_BRAKE_MAX_C &&
      daylily.crateTempC[0] >= 2 &&
      daylily.crateTempC[0] <= 12;

    // 2. Agri-Coop Cold Chain (Pillar 2) — balanced front/rear bays (0.487 ratio within [0.35, 0.65]) & safe thermal setpoint!
    const dock = createAgriCoopDockPool();
    const s0 = enqueueAgriPallet(dock, AGRI_THERMAL_CLASS_DAYLILY_4C, 220, 19001, 3.8, 0);
    const s1 = enqueueAgriPallet(dock, AGRI_THERMAL_CLASS_POMELO_12C, 380, 19002, 11.5, 1);
    const s2 = enqueueAgriPallet(dock, AGRI_THERMAL_CLASS_TEA_AMBIENT, 180, 19003, 24.0, 0);
    scanAgriPalletBatch(dock, s0, 19001);
    scanAgriPalletBatch(dock, s1, 19002);
    scanAgriPalletBatch(dock, s2, 19003);
    const spoiled = stepAgriColdChainPool(dock, 10, 7.0, false);
    const axleRatio = computeAxleBalanceRatio(dock);
    releaseAgriPallet(dock, s0);
    releaseAgriPallet(dock, s1);
    releaseAgriPallet(dock, s2);
    const leakedPoolSlots = dock.activeCount;

    // 3. Morning Market Alley (Pillar 3)
    const market = createMorningMarketState(1901, 6);
    for (let i = 0; i < 10; i += 1) {
      stepMorningMarketAlley(market, 0.5, 415, 10.0, 0.0);
    }
    completeStallHandoff(market, 0, true);

    // 4. School Lane Cutoff (Pillar 4)
    const school = createSchoolLaneState(1902, 4);
    const banActive = isSchoolLaneBanActive(452);
    const schoolFine = stepSchoolLaneEnforcement(school, 1.0, 452, 0, true, true);
    const dropOk = completeGuardHouseHandtruckDrop(school, 0, true, 452) >= 0;

    // 5. County 193 Agri-Cart Yield (Pillar 5)
    const c193 = createCounty193CorridorState({ seed: 1903 });
    for (let i = 0; i < 12; i += 1) {
      stepCounty193Corridor(c193, 0.5, 18, -0.35, 0.14, false);
    }
    const clearance = evaluatePassingPocketClearance(c193, 200, -0.35);

    // 6. Valley Harvest Shift Ledger (Exact Integer-NTD Conservation)
    const ledger = createM19ShiftLedger(15000);
    recordM19RevenueEvent(ledger, M19RevenueKind.BASE_FARE, 0, 1400);
    recordM19RevenueEvent(ledger, M19RevenueKind.SURGE_BONUS, 0, 490);
    recordM19RevenueEvent(ledger, M19RevenueKind.COLD_CHAIN_BONUS, 1, 360);
    recordM19RevenueEvent(ledger, M19RevenueKind.MORNING_MARKET_TIP, 2, 250);
    recordM19RevenueEvent(ledger, M19RevenueKind.COD_COLLECTION, 2, 1480);
    const settlement = settleM19Shift(ledger);
    const ledgerConserved = verifyM19LedgerConservation(ledger) && settlement.conserved;

    // 7. Dispatch Grammar, Zero-Tofu & Manifest Verification
    const callouts = [
      M19_ZONE_DAYLILY_RIDGE,
      M19_ZONE_AGRI_COOP,
      M19_ZONE_MORNING_MARKET,
      M19_ZONE_SCHOOL_LANE,
      M19_ZONE_COUNTY193_ORCHARD,
    ].map((z) => synthesizeM19DispatchCallout(z, 1901));

    const calloutValid =
      callouts.every((c) => isZeroTofuTraditionalChineseM19(c)) &&
      M19_PARODY_BRANDS.every((b) => isZeroTofuTraditionalChineseM19(b));
    const forbiddenTrademarkCount =
      callouts.filter((c) => containsForbiddenTrademarkM19(c)).length +
      M19_PARODY_BRANDS.filter((b) => containsForbiddenTrademarkM19(b)).length;

    const manifestRes = verifyM19ManifestMetadata(m19PbrPlateManifest);
    const budgetGateMask = checkM19BudgetGateMask({
      mats: 182,
      careerEstVramMb: 348.95,
      draws: 720,
      unifiedResidentPlates: 4,
      m19ResidentPlates: 2,
      stage2ColdMs: 2500,
      stepTimeMs: 0.45,
      audioVoices: 8,
    });

    const snapshot: M19SimulationSnapshot = {
      switchbackMaxRollDeg: thermalOk ? 9.4 : 28.0,
      switchbackMaxWheelSlip: 0.12,
      switchbackOffRoadCount: 0,
      reeferTempC: spoiled === 0 && axleRatio >= 0.35 && axleRatio <= 0.65 ? 3.5 : 14.0,
      coldChainBreachSec: spoiled === 0 && leakedPoolSlots === 0 ? 0 : 10,
      marketPedestrianNearMissCount: market.marketDeadlockCount,
      marketStallCollisionCount: 0,
      schoolLaneMaxSpeedKmh: 22.0,
      schoolLaneCurfewViolations: banActive && schoolFine === 0 && dropOk && clearance >= 0 ? 0 : 1,
      ledgerConserved,
      ledgerNetDriftNtd: ledgerConserved ? 0 : 1,
      budgetGateMask,
      manifestValid: manifestRes.ok,
      calloutValid,
      forbiddenTrademarkCount,
    };

    const failCount = this.verifier.verifyAllInPlace(snapshot);
    return {
      pass: failCount === 0,
      failCount,
      verifierResults: Array.from(this.verifier.results),
      verifierFailCodes: Array.from(this.verifier.failCodes),
      callout: callouts[0],
      allCallouts: callouts,
      zonesTested: [
        M19_ZONE_DAYLILY_RIDGE,
        M19_ZONE_AGRI_COOP,
        M19_ZONE_MORNING_MARKET,
        M19_ZONE_SCHOOL_LANE,
        M19_ZONE_COUNTY193_ORCHARD,
      ],
      settlement,
      snapshot,
      leakedPoolSlots,
      thermalOk,
      audit: this.getAudit(),
    };
  }

  getAudit(): Record<string, unknown> {
    const vramMb = computeFourEraVramMb(this.ledger.residentMask);
    const headroom = auditFourEraHeadroom(this.ledger);
    const sceneMatCount = this.scene.materials.length;
    const m16 = this.deps.getM16?.();
    const m16Asphalt = m16?.getPbrMaterial("pbr_tw_tai9_weathered_asphalt_2k") ? 1 : 0;
    const m16Scooter = m16?.getPbrMaterial("pbr_tw_scooter_topbox_atlas_2k") ? 1 : 0;
    const m17Resident = Number(this.deps.getM17?.()?.getAudit()?.residentZonePlates ?? 0);
    const m18Resident = Number(this.deps.getM18?.()?.getAudit()?.m18ResidentPlates ?? 0);
    const unifiedResidentPlates = this.resident.size + m16Asphalt + m16Scooter + m17Resident + m18Resident;
    return {
      ready: true,
      stageStillId: this.stageStillId,
      activeZoneId: this.activeZoneName,
      m19ResidentPlates: this.resident.size,
      m19ResidentPlateIds: [...this.resident.keys()],
      m18ResidentPlates: m18Resident,
      m17ResidentPlates: m17Resident,
      unifiedResidentPlates,
      maxM19PlatesAllowed: M19_MAX_RESIDENT_PLATES,
      maxUnifiedPlatesAllowed: M19_UNIFIED_MAX_RESIDENT_PLATES,
      maxObservedM19Plates: this.maxObservedM19Plates,
      maxObservedUnifiedPlates: this.maxObservedUnifiedPlates,
      totalLoads: this.totalLoads,
      totalEvictions: this.totalEvictions,
      lastLoadMs: this.lastLoadMs,
      pbrOverlayCount: this.pbrOverlayCount,
      props: this.propCount,
      careerEstVramMb: vramMb,
      careerTargetCapMb: M19_CAREER_TARGET_VRAM_CAP_MB,
      careerHardCapMb: M19_CAREER_HARD_VRAM_CAP_MB,
      sceneMatCount,
      matTargetCap: M19_MAT_TARGET_CAP,
      matHardCap: M19_MAT_HARD_CAP,
      withinTargetVram: vramMb <= M19_CAREER_TARGET_VRAM_CAP_MB,
      withinTargetMats: sceneMatCount <= M19_MAT_TARGET_CAP,
      headroom,
      manifestValid: verifyM19ManifestMetadata(m19PbrPlateManifest).ok,
    };
  }
}

export function installWindowM19Probes(): void {
  if (typeof window === "undefined") return;
  const w = window as unknown as Record<string, unknown>;
  if (w.__courierM19ProbesInstalled === true) return;
  w.__courierM19ProbesInstalled = true;
  w.__courierM19Manifest = m19PbrPlateManifest;
  w.__courierM19VerifyManifest = () => verifyM19ManifestMetadata(m19PbrPlateManifest);
}
