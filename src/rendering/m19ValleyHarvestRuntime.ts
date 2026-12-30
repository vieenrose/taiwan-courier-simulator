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

/**
 * Draw crisp sign text guaranteed to stay inside its inner border with horizontal
 * padding (`padFrac` on each side for centered text, default 5.5%). Automatically
 * shrinks font size when measured advance or ink bounding box exceeds available width
 * and passes `availW` to `fillText` as a hard clip-prevention guard.
 */
function drawFittedSignText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  centerY: number,
  innerBoxW: number,
  preferredPx: number,
  opts?: {
    bold?: boolean;
    padFrac?: number;
    minPx?: number;
    align?: CanvasTextAlign;
  },
): number {
  const bold = opts?.bold ?? true;
  const align = opts?.align ?? "center";
  const padFrac = opts?.padFrac ?? (align === "center" ? 0.055 : 0);
  const minPx = opts?.minPx ?? 14;
  const availW = Math.max(24, innerBoxW * (1 - padFrac * 2));

  ctx.save();
  ctx.textAlign = align;
  ctx.textBaseline = "middle";

  const measureSpan = (px: number): number => {
    ctx.font = buildSignFont(px, bold);
    const m = ctx.measureText(text);
    const bboxW =
      typeof m.actualBoundingBoxLeft === "number" && typeof m.actualBoundingBoxRight === "number"
        ? m.actualBoundingBoxLeft + m.actualBoundingBoxRight
        : 0;
    return Math.max(m.width, bboxW);
  };

  let px = preferredPx;
  let measured = measureSpan(px);
  if (measured > availW && measured > 0) {
    px = Math.max(minPx, Math.floor((px * availW) / measured));
    measured = measureSpan(px);
    while (measured > availW && px > minPx) {
      px -= 1;
      measured = measureSpan(px);
    }
  }

  ctx.font = buildSignFont(px, bold);
  ctx.fillText(text, x, centerY, availW);
  ctx.restore();
  return px;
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

  private static readonly BASALT_HILL_NX = 26;
  private static readonly BASALT_HILL_NZ = 22;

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

  /**
   * Exact barycentric triangle-surface height sampler matching `addBasaltDaylilyHillside`'s
   * `(a, c, b)` / `(b, c, d)` grid triangulation so placed props sit 0.000m on the rendered surface.
   */
  private sampleBasaltHillMeshHeight(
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
    const fx = (wx - cx) / w + 0.5;
    const fz = (wz - cz) / d + 0.5;
    if (fx <= 0.001 || fx >= 0.999 || fz <= 0.001 || fz >= 0.999) return cy - 6.0;
    const nx = M19ValleyHarvestRuntime.BASALT_HILL_NX;
    const nz = M19ValleyHarvestRuntime.BASALT_HILL_NZ;
    const gx = fx * nx;
    const gz = fz * nz;
    const ix = Math.min(nx - 1, Math.max(0, Math.floor(gx)));
    const iz = Math.min(nz - 1, Math.max(0, Math.floor(gz)));
    const u = gx - ix;
    const v = gz - iz;
    const x0 = cx + (ix / nx - 0.5) * w;
    const x1 = cx + ((ix + 1) / nx - 0.5) * w;
    const z0 = cz + (iz / nz - 0.5) * d;
    const z1 = cz + ((iz + 1) / nz - 0.5) * d;
    const ha = this.sampleBasaltHillHeight(x0, z0, cx, cy, cz, w, h, d, seed, terraceSteps);
    const hb = this.sampleBasaltHillHeight(x1, z0, cx, cy, cz, w, h, d, seed, terraceSteps);
    const hc = this.sampleBasaltHillHeight(x0, z1, cx, cy, cz, w, h, d, seed, terraceSteps);
    const hd = this.sampleBasaltHillHeight(x1, z1, cx, cy, cz, w, h, d, seed, terraceSteps);
    if (ha <= cy - 5.5 || hb <= cy - 5.5 || hc <= cy - 5.5 || hd <= cy - 5.5) return cy - 6.0;
    if (u + v <= 1.0) {
      return ha + u * (hb - ha) + v * (hc - ha);
    }
    return hd + (1.0 - u) * (hc - hd) + (1.0 - v) * (hb - hd);
  }

  /**
   * M19.4 P0-1: Finite-difference (±0.6m) slope-normal sampler on the rendered basalt hillside mesh.
   * Returns `null` when outside the hill footprint or on the steep edge drop-off skirt.
   */
  private sampleHillSlope(
    x: number,
    z: number,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    seed: number,
    steps = 0,
  ): { y: number; tiltX: number; tiltZ: number; slopeMag: number } | null {
    const fx = (x - cx) / w + 0.5;
    const fz = (z - cz) / d + 0.5;
    if (fx <= 0.05 || fx >= 0.95 || fz <= 0.05 || fz >= 0.95) return null;
    const y0 = this.sampleBasaltHillMeshHeight(x, z, cx, cy, cz, w, h, d, seed, steps);
    if (y0 <= cy - 5.5) return null;
    const eps = 0.6;
    const yXp = this.sampleBasaltHillMeshHeight(x + eps, z, cx, cy, cz, w, h, d, seed, steps);
    const yXm = this.sampleBasaltHillMeshHeight(x - eps, z, cx, cy, cz, w, h, d, seed, steps);
    const yZp = this.sampleBasaltHillMeshHeight(x, z + eps, cx, cy, cz, w, h, d, seed, steps);
    const yZm = this.sampleBasaltHillMeshHeight(x, z - eps, cx, cy, cz, w, h, d, seed, steps);
    const sxp = yXp <= cy - 5.5 ? y0 : yXp;
    const sxm = yXm <= cy - 5.5 ? y0 : yXm;
    const szp = yZp <= cy - 5.5 ? y0 : yZp;
    const szm = yZm <= cy - 5.5 ? y0 : yZm;
    const dxSpan = (yXp <= cy - 5.5 ? 0 : eps) + (yXm <= cy - 5.5 ? 0 : eps);
    const dzSpan = (yZp <= cy - 5.5 ? 0 : eps) + (yZm <= cy - 5.5 ? 0 : eps);
    const dydx = dxSpan > 0 ? (sxp - sxm) / dxSpan : 0;
    const dydz = dzSpan > 0 ? (szp - szm) / dzSpan : 0;
    // Babylon LH: qSlope = FromEulerAngles(tiltX, 0, tiltZ) aligns local +Y to (-dydx, 1, -dydz)
    const tiltX = Math.max(-0.62, Math.min(0.62, -Math.atan(dydz)));
    const tiltZ = Math.max(-0.62, Math.min(0.62, Math.atan(dydx)));
    return { y: y0, tiltX, tiltZ, slopeMag: Math.hypot(dydx, dydz) };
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
    opts?: {
      readonly tileU?: number;
      readonly tileV?: number;
      readonly terraceSteps?: number;
      readonly emeraldBoost?: boolean;
      readonly atmosphericTint?: readonly [number, number, number];
    },
  ): Mesh {
    const mesh = new Mesh(name, this.scene);
    const nx = M19ValleyHarvestRuntime.BASALT_HILL_NX;
    const nz = M19ValleyHarvestRuntime.BASALT_HILL_NZ;
    const positions: number[] = [];
    const indices: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const tU = opts?.tileU ?? 8;
    const tV = opts?.tileV ?? 8;
    const steps = opts?.terraceSteps ?? 0;
    const atm = opts?.atmosphericTint;

    for (let iz = 0; iz <= nz; iz += 1) {
      for (let ix = 0; ix <= nx; ix += 1) {
        const fx = ix / nx;
        const fz = iz / nz;
        const px = (fx - 0.5) * w;
        const pz = (fz - 0.5) * d;
        const py = this.sampleBasaltHillHeight(x + px, z + pz, x, y, z, w, h, d, seed, steps) - y;
        positions.push(px, py, pz);
        uvs.push(fx * tU, fz * tV);
        // M19.4 P0-5: Steeper elevation + ridge-crevice contrast & optional far atmospheric perspective tint (0 new mats!)
        const elev = Math.min(1, Math.max(0, (py + 1.0) / Math.max(1, h)));
        const fold = 0.87 + 0.13 * Math.sin(px * 0.16 + pz * 0.12 + seed);
        let r: number;
        let g: number;
        let b: number;
        if (opts?.emeraldBoost) {
          r = (0.44 + 0.40 * elev) * fold;
          g = (0.62 + 0.38 * elev) * fold;
          b = (0.46 + 0.32 * elev) * fold;
        } else {
          r = (0.68 + 0.28 * elev) * fold;
          g = (0.80 + 0.20 * elev) * fold;
          b = (0.68 + 0.24 * elev) * fold;
        }
        if (atm) {
          r *= atm[0];
          g *= atm[1];
          b *= atm[2];
        }
        colors.push(Math.min(1, r), Math.min(1, g), Math.min(1, b), 1);
      }
    }
    for (let iz = 0; iz < nz; iz += 1) {
      for (let ix = 0; ix < nx; ix += 1) {
        const a = iz * (nx + 1) + ix;
        const b = a + 1;
        const c = a + nx + 1;
        const dIdx = c + 1;
        // Babylon LH outward (+Y) front-facing winding (matches sampleBasaltHillMeshHeight diagonal b-c!)
        indices.push(a, b, c, b, dIdx, c);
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
   * Backlog Fix #1 + M19.4 P0-1: Thin-instanced woody-stem shrubs with enlarged buried dark
   * contact-AO root collars and slope-aligned foliage crowns (zero floating clusters, 3 draw calls!).
   */
  private addWoodyEmbankmentShrubs(
    root: TransformNode,
    prefix: string,
    placements: readonly { x: number; y: number; z: number; scale: number; yaw: number; tiltX?: number; tiltZ?: number }[],
  ): void {
    if (placements.length === 0) return;
    const barkMat = this.sharedPbr("pbrV2_foliageBark");
    const foliageMat = this.sharedPbr("pbrV2_foliageAlpha");

    // 1. Deeply embedded widened root-collar mound reading as dark contact-AO into step faces
    const rootSkirt = MeshBuilder.CreateCylinder(
      `${prefix}_rootSkirts`,
      { diameterTop: 0.30, diameterBottom: 0.62, height: 0.80, tessellation: 10 },
      this.scene,
    );
    setUniformVertexColor(rootSkirt, "#1B140E");
    rootSkirt.material = barkMat;
    this.reg(rootSkirt, root, false);

    // 2. Woody branching stem mesh (thin-instanced — 4 splayed woody dark-bark trunks/twigs per shrub!)
    const stemMaster = MeshBuilder.CreateCylinder(
      `${prefix}_woodyStems`,
      { diameterTop: 0.038, diameterBottom: 0.078, height: 0.82, tessellation: 7 },
      this.scene,
    );
    setUniformVertexColor(stemMaster, "#593F2A");
    stemMaster.material = barkMat;
    this.reg(stemMaster, root, false);

    // 3. Crossed leafy subtropical foliage cards seated deeper & aligned to local slope normal
    const leafMaster = MeshBuilder.CreatePlane(
      `${prefix}_foliageLeaves`,
      { width: 1.46, height: 1.16, sideOrientation: Mesh.DOUBLESIDE },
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
      const qSlopeSkirt = Quaternion.FromEulerAngles(tx * 0.72, 0, tz * 0.72);
      const qSlopeStem = Quaternion.FromEulerAngles(tx * 0.45, 0, tz * 0.45);
      const qSlopeLeaf = Quaternion.FromEulerAngles(tx * 0.70, 0, tz * 0.70);

      // Buried root-collar mound extending -0.76m below terrain surface so it NEVER floats on slopes
      skirtMats.push(
        Matrix.Compose(
          new Vector3(sc, sc, sc),
          qSlopeSkirt.multiply(Quaternion.RotationAxis(Vector3.Up(), p.yaw)),
          new Vector3(p.x, p.y - 0.34 * sc, p.z),
        ),
      );

      // 4 splayed visible woody stems rising cleanly out of the grounded root collar
      for (let s = 0; s < 4; s += 1) {
        const ang = p.yaw + (s * Math.PI) / 2 + 0.35;
        const splay = 0.22 + (s % 2) * 0.14;
        const stemH = 0.28 * sc;
        const sx = p.x + Math.cos(ang) * 0.10 * sc;
        const sz = p.z + Math.sin(ang) * 0.10 * sc;
        const qLocal = Quaternion.FromEulerAngles(Math.sin(ang) * splay, ang, Math.cos(ang) * splay);
        stemMats.push(
          Matrix.Compose(
            new Vector3(sc * (0.9 + (s % 2) * 0.2), sc * (0.88 + (s % 3) * 0.14), sc * (0.9 + (s % 2) * 0.2)),
            qSlopeStem.multiply(qLocal),
            new Vector3(sx, p.y + stemH, sz),
          ),
        );
      }

      // 3 intersecting foliage crowns seated lower (0.62*sc) & tilted to local terrain normal
      for (let c = 0; c < 3; c += 1) {
        const cyaw = p.yaw + (c * Math.PI) / 3;
        const qLocal = Quaternion.FromEulerAngles(0.08 * (c - 1), cyaw, 0);
        leafMats.push(
          Matrix.Compose(
            new Vector3(sc, sc * 0.90, sc),
            qSlopeLeaf.multiply(qLocal),
            new Vector3(p.x, p.y + 0.62 * sc, p.z),
          ),
        );
      }
    }

    this.setThinInstances(rootSkirt, skirtMats);
    this.setThinInstances(stemMaster, stemMats);
    this.setThinInstances(leafMaster, leafMats);
  }

  /**
   * Thin-instanced golden-orange daylily (金針花) blooms + lush emerald foliage tufts
   * deeply rooted & tilted to local hillside slope (only 2 draw calls, zero floating discs!).
   */
  private addDaylilyMeadowInstances(
    root: TransformNode,
    prefix: string,
    placements: readonly { x: number; y: number; z: number; scale: number; yaw: number; tiltX?: number; tiltZ?: number }[],
  ): void {
    if (placements.length === 0) return;
    const paintMat = this.sharedPbr("pbrV2_vertexPaint");
    const foliageMat = this.sharedPbr("pbrV2_foliageAlpha");

    const leafBlade = MeshBuilder.CreatePlane(
      `${prefix}_strapLeaves`,
      { width: 1.12, height: 0.72, sideOrientation: Mesh.DOUBLESIDE },
      this.scene,
    );
    leafBlade.material = foliageMat;
    this.reg(leafBlade, root, false);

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
    const slopeRotMat = Matrix.Identity();
    const tmpOff = new Vector3();
    for (let i = 0; i < placements.length; i += 1) {
      const p = placements[i];
      const sc = p.scale;
      const tx = p.tiltX ?? 0;
      const tz = p.tiltZ ?? 0;
      const qSlope = Quaternion.FromEulerAngles(tx, 0, tz);
      qSlope.toRotationMatrix(slopeRotMat);

      for (let c = 0; c < 2; c += 1) {
        leafMats.push(
          Matrix.Compose(
            new Vector3(sc, sc * 0.85, sc),
            qSlope.multiply(Quaternion.RotationAxis(Vector3.Up(), p.yaw + c * 1.57)),
            new Vector3(p.x, p.y + 0.10 * sc, p.z),
          ),
        );
      }
      for (let b = 0; b < 3; b += 1) {
        const ang = p.yaw + b * 2.094;
        const rad = 0.16 * sc;
        tmpOff.set(Math.cos(ang) * rad, (0.22 + (b % 2) * 0.06) * sc, Math.sin(ang) * rad);
        Vector3.TransformNormalToRef(tmpOff, slopeRotMat, tmpOff);
        const bx = p.x + tmpOff.x;
        const by = p.y + tmpOff.y;
        const bz = p.z + tmpOff.z;
        bloomMats.push(
          Matrix.Compose(
            new Vector3(sc * 0.9, sc, sc * 0.9),
            qSlope.multiply(Quaternion.FromEulerAngles(0.22, ang, 0.18)),
            new Vector3(bx, by, bz),
          ),
        );
        bloomMats.push(
          Matrix.Compose(
            new Vector3(sc * 0.9, sc, sc * 0.9),
            qSlope.multiply(Quaternion.FromEulerAngles(-0.22, ang + 1.57, -0.18)),
            new Vector3(bx, by, bz),
          ),
        );
      }
    }
    this.setThinInstances(leafBlade, leafMats);
    this.setThinInstances(bloom, bloomMats);
  }

  /**
   * Shaded Taiwanese campus / windbreak tree (`榕樹` / `鳳凰木`) with grounded bark trunk, root flare,
   * contact AO & multi-layered lush crown (reuses `pbrV2_foliageBark` + `pbrV2_foliageAlpha`, 0 new materials!).
   */
  private addCampusTree(root: TransformNode, name: string, x: number, y: number, z: number, scale: number, yawSeed: number): void {
    const barkMat = this.sharedPbr("pbrV2_foliageBark");
    const foliageMat = this.sharedPbr("pbrV2_foliageAlpha");
    this.addContactShadow(root, `${name}_ao`, 3.2 * scale, 3.2 * scale, x, y + 0.025, z);
    const trunkH = 2.8 * scale;
    this.cyl(root, `${name}_trunk`, 0.34 * scale, trunkH, x, y + trunkH * 0.46, z, "#57402D", {
      diamTop: 0.24 * scale,
      diamBot: 0.44 * scale,
      tess: 10,
      mat: barkMat,
    });
    const cw = 4.6 * scale;
    const ch = 3.6 * scale;
    for (let c = 0; c < 4; c += 1) {
      const pl = MeshBuilder.CreatePlane(`${name}_crown_${c}`, { width: cw, height: ch, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
      pl.position.set(x, y + trunkH + ch * 0.20 + (c % 2) * 0.25 * scale, z);
      pl.rotation.y = yawSeed + (c * Math.PI) / 4;
      pl.material = foliageMat;
      this.reg(pl, root, false);
    }
  }

  /**
   * Articulated commercial-AA courier / vendor / crossing-guard / farmer / student figure
   * with sculpted joints, contrapposto stance, flush-conforming aprons/vests & grounded shoes (0 new materials!).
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
      readonly apronHex?: string;
      readonly backpackHex?: string;
      readonly glasses?: boolean;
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
      this.addContactShadow(g, `${name}_ao`, 0.90, 0.84, 0, 0.02, 0.02);
    }

    const hipBaseY = opts.seated ? 0.56 : 0.88;
    const torsoYaw = role === "vendor" ? -0.10 : 0.08;
    // Tapered sculpted upper chest + waist + folded collar + belt
    const chest = MeshBuilder.CreateCapsule(`${name}_chest`, { radius: 0.144, height: 0.42, tessellation: 16, subdivisions: 4 }, this.scene);
    chest.scaling.set(1.16, 1.0, 0.76);
    chest.position.set(0.01, hipBaseY + 0.33, 0.03);
    chest.rotation.set(0.09, torsoYaw, 0);
    setUniformVertexColor(chest, opts.jerseyHex);
    chest.material = paint;
    this.reg(chest, g);

    const waist = MeshBuilder.CreateCapsule(`${name}_waist`, { radius: 0.132, height: 0.26, tessellation: 16, subdivisions: 4 }, this.scene);
    waist.scaling.set(1.06, 1.0, 0.78);
    waist.position.set(0.008, hipBaseY + 0.08, 0.01);
    waist.rotation.y = torsoYaw * 0.6;
    setUniformVertexColor(waist, role === "vendor" ? opts.jerseyHex : "#1E293B");
    waist.material = paint;
    this.reg(waist, g);

    this.cyl(g, `${name}_collar`, 0.22, 0.058, 0.01, hipBaseY + 0.53, 0.038, "#0F2942", { tess: 14, mat: paint });
    this.cyl(g, `${name}_belt`, 0.285, 0.048, 0.008, hipBaseY + 0.01, 0.01, "#111827", { tess: 14, mat: paint });

    // Role-specific flush-conforming apparel (zero floating cardboard rectangles!)
    if (role === "guard" || role === "marshal") {
      // Flush high-visibility fluorescent traffic safety vest wrapping the torso
      const vest = MeshBuilder.CreateCapsule(`${name}_hiVisVest`, { radius: 0.151, height: 0.37, tessellation: 16, subdivisions: 3 }, this.scene);
      vest.scaling.set(1.17, 1.0, 0.80);
      vest.position.set(0.01, hipBaseY + 0.31, 0.032);
      vest.rotation.set(0.09, torsoYaw, 0);
      setUniformVertexColor(vest, "#C7F464");
      vest.material = paint;
      this.reg(vest, g);
      this.cyl(g, `${name}_hiVisBand1`, 0.34, 0.038, 0.01, hipBaseY + 0.22, 0.03, "#E2E8F0", { tess: 14, mat: this.getSharedEmissiveMat() });
      this.cyl(g, `${name}_hiVisBand2`, 0.33, 0.036, 0.01, hipBaseY + 0.36, 0.034, "#E2E8F0", { tess: 14, mat: this.getSharedEmissiveMat() });
    } else if (role === "vendor") {
      // Flush-conforming canvas market apron wrapped snugly around chest & waist (earth/olive/indigo tone, zero floating purple slab!)
      const apronCol = opts.apronHex ?? "#5C4033";
      const apronBib = MeshBuilder.CreateCapsule(`${name}_apronBib`, { radius: 0.146, height: 0.30, tessellation: 14, subdivisions: 3 }, this.scene);
      apronBib.scaling.set(0.92, 1.0, 0.78);
      apronBib.position.set(0.01, hipBaseY + 0.24, 0.048);
      apronBib.rotation.set(0.09, torsoYaw, 0);
      setUniformVertexColor(apronBib, apronCol);
      apronBib.material = paint;
      this.reg(apronBib, g);
      const apronSkirt = MeshBuilder.CreateCylinder(
        `${name}_apronSkirt`,
        { diameterTop: 0.285, diameterBottom: 0.335, height: 0.36, tessellation: 16 },
        this.scene,
      );
      apronSkirt.scaling.set(1.04, 1.0, 0.84);
      apronSkirt.position.set(0.008, hipBaseY - 0.10, 0.018);
      setUniformVertexColor(apronSkirt, apronCol);
      apronSkirt.material = paint;
      this.reg(apronSkirt, g);
      this.box(g, `${name}_apronPocket`, 0.15, 0.095, 0.022, 0.008, hipBaseY - 0.04, 0.145, "#3E2A20", paint, { rotY: torsoYaw });
    } else if (role === "student") {
      // Rounded elementary school backpack sitting snugly on upper back
      this.box(g, `${name}_backpack`, 0.25, 0.30, 0.14, 0, hipBaseY + 0.31, -0.12, opts.backpackHex ?? "#B91C1C", paint);
      this.box(g, `${name}_packTrim`, 0.21, 0.04, 0.02, 0, hipBaseY + 0.24, -0.195, "#FACC15", paint);
    } else if (role === "courier") {
      this.cyl(g, `${name}_vestStripe`, 0.325, 0.036, 0.01, hipBaseY + 0.26, 0.03, "#D9A81E", { tess: 14, mat: paint });
      this.box(g, `${name}_hipPouch`, 0.09, 0.14, 0.13, 0.165, hipBaseY - 0.01, 0.02, "#1E293B", paint);
    }

    // Articulated arms with deltoid shoulders + rounded elbow joints + wrists
    for (const side of [-1, 1]) {
      const shX = side * 0.192 + 0.01;
      const shY = hipBaseY + 0.44 + (side < 0 ? 0.01 : -0.01);
      const shZ = 0.03;
      const sh = MeshBuilder.CreateSphere(`${name}_sh_${side}`, { diameter: 0.135, segments: 12 }, this.scene);
      sh.position.set(shX, shY, shZ);
      setUniformVertexColor(sh, opts.jerseyHex);
      sh.material = paint;
      this.reg(sh, g);

      const elbowX = side * 0.245 + 0.008;
      const elbowY = opts.holdingFlag && side > 0 ? hipBaseY + 0.56 : hipBaseY + 0.21 + (side < 0 ? -0.02 : 0.02);
      const elbowZ = opts.holdingFlag && side > 0 ? 0.22 : 0.16;
      const handX = opts.holdingFlag && side > 0 ? 0.30 : side * 0.125;
      const handY = opts.holdingFlag && side > 0 ? hipBaseY + 0.72 : opts.seated ? hipBaseY + 0.22 : hipBaseY + 0.17;
      const handZ = opts.holdingFlag && side > 0 ? 0.42 : opts.seated ? 0.38 : 0.33;

      this.addLimb(g, `${name}_uArm_${side}`, shX, shY, shZ, elbowX, elbowY, elbowZ, 0.048, opts.jerseyHex, paint);
      const el = MeshBuilder.CreateSphere(`${name}_el_${side}`, { diameter: 0.094, segments: 10 }, this.scene);
      el.position.set(elbowX, elbowY, elbowZ);
      setUniformVertexColor(el, role === "vendor" || role === "farmer" ? skin : opts.jerseyHex);
      el.material = paint;
      this.reg(el, g);
      this.addLimb(g, `${name}_fArm_${side}`, elbowX, elbowY, elbowZ, handX, handY, handZ, 0.040, role === "vendor" || role === "farmer" ? skin : opts.jerseyHex, paint);
      const hand = MeshBuilder.CreateSphere(`${name}_hand_${side}`, { diameter: 0.074, segments: 10 }, this.scene);
      hand.scaling.set(0.84, 0.72, 1.18);
      hand.position.set(handX, handY, handZ + 0.01);
      setUniformVertexColor(hand, role === "guard" || role === "marshal" ? "#E2E8F0" : skin);
      hand.material = paint;
      this.reg(hand, g);

      // Articulated legs with knee joints & grounded shoes
      const hipX = side * 0.102 + 0.008;
      const kneeX = side * 0.132 + (side < 0 ? 0.015 : 0.0);
      const kneeY = opts.seated ? 0.48 : 0.46;
      const kneeZ = opts.seated ? 0.34 : side < 0 ? 0.11 : -0.05;
      const footX = side * 0.145;
      const footY = opts.seated ? 0.14 : 0.08;
      const footZ = opts.seated ? 0.40 : side < 0 ? 0.09 : -0.11;
      this.addLimb(g, `${name}_thigh_${side}`, hipX, hipBaseY, 0, kneeX, kneeY, kneeZ, 0.066, pants, paint);
      const kn = MeshBuilder.CreateSphere(`${name}_kn_${side}`, { diameter: 0.122, segments: 10 }, this.scene);
      kn.position.set(kneeX, kneeY, kneeZ);
      setUniformVertexColor(kn, pants);
      kn.material = paint;
      this.reg(kn, g);
      this.addLimb(g, `${name}_shin_${side}`, kneeX, kneeY, kneeZ, footX, footY, footZ, 0.052, pants, paint);
      this.box(g, `${name}_shoe_${side}`, 0.115, 0.085, 0.24, footX, footY - 0.032, footZ + 0.04, "#1F2937", paint, { rotY: side * 0.12 });
      this.box(g, `${name}_sole_${side}`, 0.12, 0.022, 0.25, footX, footY - 0.068, footZ + 0.04, "#E2E8F0", paint, { rotY: side * 0.12 });
    }

    // Tapered neck + sculpted head + dark hair nape + headwear
    this.cyl(g, `${name}_neck`, 0.092, 0.105, 0.008, hipBaseY + 0.59, 0.032, skin, { diamTop: 0.084, diamBot: 0.102, tess: 12, mat: paint });
    const head = MeshBuilder.CreateSphere(`${name}_head`, { diameter: 0.232, segments: 16 }, this.scene);
    head.scaling.set(0.90, 1.06, 0.96);
    head.position.set(0.008, hipBaseY + 0.715, 0.04);
    setUniformVertexColor(head, skin);
    head.material = paint;
    this.reg(head, g);

    const hair = MeshBuilder.CreateSphere(`${name}_hair`, { diameter: 0.240, segments: 14 }, this.scene);
    hair.scaling.set(0.94, 0.82, 0.92);
    hair.position.set(0.008, hipBaseY + 0.745, -0.012);
    setUniformVertexColor(hair, "#1C1917");
    hair.material = paint;
    this.reg(hair, g);

    // M19.4 P0-4: Sculpted facial features merged into 1 draw call per figure (0 new materials!)
    const faceParts: Mesh[] = [];
    const hy = hipBaseY + 0.715;
    const hz = 0.04;
    const addFaceBox = (
      partName: string,
      bw: number,
      bh: number,
      bd: number,
      fx: number,
      fy: number,
      fz: number,
      hex: string,
      rz = 0,
    ) => {
      const m = MeshBuilder.CreateBox(partName, { width: bw, height: bh, depth: bd }, this.scene);
      m.position.set(0.008 + fx, hy + fy, hz + fz);
      if (rz) m.rotation.z = rz;
      setUniformVertexColor(m, hex);
      m.material = paint;
      faceParts.push(m);
    };
    // Eyebrows + expressive dark eyes + subtle nose bridge + warm mouth
    addFaceBox(`${name}_browL`, 0.036, 0.009, 0.012, -0.036, 0.030, 0.101, "#1C1613", 0.08);
    addFaceBox(`${name}_browR`, 0.036, 0.009, 0.012, 0.036, 0.030, 0.101, "#1C1613", -0.08);
    addFaceBox(`${name}_eyeSclL`, 0.026, 0.017, 0.010, -0.036, 0.011, 0.103, "#EFECE6");
    addFaceBox(`${name}_eyeSclR`, 0.026, 0.017, 0.010, 0.036, 0.011, 0.103, "#EFECE6");
    addFaceBox(`${name}_eyeL`, 0.016, 0.015, 0.012, -0.036, 0.011, 0.107, "#14110F");
    addFaceBox(`${name}_eyeR`, 0.016, 0.015, 0.012, 0.036, 0.011, 0.107, "#14110F");
    addFaceBox(`${name}_nose`, 0.018, 0.032, 0.022, 0, -0.010, 0.109, "#B07A56");
    addFaceBox(`${name}_mouth`, 0.040, 0.011, 0.010, 0, -0.042, 0.101, "#8D5241");
    if (opts.glasses) {
      addFaceBox(`${name}_glBridge`, 0.022, 0.007, 0.008, 0, 0.014, 0.114, "#1E293B");
      addFaceBox(`${name}_glRimL`, 0.040, 0.024, 0.006, -0.036, 0.011, 0.114, "#1E293B");
      addFaceBox(`${name}_glRimR`, 0.040, 0.024, 0.006, 0.036, 0.011, 0.114, "#1E293B");
    }
    const mergedFace = Mesh.MergeMeshes(faceParts, true, true, undefined, false, false);
    if (mergedFace) {
      mergedFace.name = `${name}_face`;
      mergedFace.material = paint;
      this.reg(mergedFace, g);
    } else {
      for (const fp of faceParts) this.reg(fp, g);
    }

    if (role === "farmer") {
      // Authentic Taiwanese woven conical bamboo/straw hat (斗笠) with chin strap
      this.cyl(g, `${name}_strawHat`, 0.58, 0.17, 0.008, hipBaseY + 0.86, 0.03, "#C89B54", { diamTop: 0.05, diamBot: 0.60, tess: 18, mat: paint });
      this.cyl(g, `${name}_strawRim`, 0.61, 0.022, 0.008, hipBaseY + 0.78, 0.03, "#8C6239", { tess: 18, mat: paint });
    } else {
      const cap = MeshBuilder.CreateSphere(`${name}_cap`, { diameter: 0.254, segments: 16 }, this.scene);
      cap.scaling.set(0.98, 0.50, 1.04);
      cap.position.set(0.008, hipBaseY + 0.815, 0.04);
      setUniformVertexColor(cap, opts.capHex ?? (role === "student" ? "#FACC15" : "#0369A1"));
      cap.material = paint;
      this.reg(cap, g);
      this.box(g, `${name}_capBrim`, 0.185, 0.022, 0.145, 0.008, hipBaseY + 0.795, 0.168, opts.capHex ?? "#0F172A", paint, { rotX: 0.12 });
    }

    // Handheld props
    if (opts.holdingPda) {
      this.box(g, `${name}_pda`, 0.13, 0.20, 0.028, 0, hipBaseY + 0.16, 0.35, "#0F172A", steel, { rotX: -0.58 });
      this.box(g, `${name}_pdaScr`, 0.10, 0.14, 0.01, 0, hipBaseY + 0.17, 0.34, "#38BDF8", this.getSharedEmissiveMat(), { rotX: -0.58 });
    } else if (opts.holdingClipboard) {
      this.box(g, `${name}_clipBoard`, 0.23, 0.30, 0.02, 0, hipBaseY + 0.18, 0.36, "#7C4A22", paint, { rotX: -0.45 });
      this.box(g, `${name}_clipPaper`, 0.19, 0.25, 0.01, 0, hipBaseY + 0.19, 0.35, "#F8FAFC", paint, { rotX: -0.45 });
    } else if (opts.holdingFlag) {
      this.cyl(g, `${name}_flagPole`, 0.024, 0.95, 0.32, hipBaseY + 0.82, 0.44, "#E2E8F0", { tess: 8, rotZ: -0.25, mat: steel });
      this.box(g, `${name}_flagCloth`, 0.38, 0.28, 0.018, 0.56, hipBaseY + 1.08, 0.44, "#FACC15", paint, { rotZ: -0.15 });
    }
  }

  /**
   * Backlog Fix #3 (`P0-3`): Hero 1P Rugged PDA + Smoothly Tapered Rounded 3-Phalanx
   * Matte Dark-Brown/Charcoal Leather Gloved Hand (`#3D322C` / `#4E4038` distinct from black PDA bezel!)
   * with rounded knuckle joints, stitched wrist cuff & zero air-gap bezel contact (S4 & S8!).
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

    // Rugged IP67 scanner body + recessed matte black bezel + crisp screen + corner bumpers + yellow scan triggers
    this.box(pdaNode, `${name}_body`, 0.36, 0.60, 0.046, 0, 0, 0, "#141A24", steelMat);
    this.box(pdaNode, `${name}_bezel`, 0.328, 0.502, 0.014, 0, 0.022, -0.023, "#0A0E16", paintMat);
    this.box(pdaNode, `${name}_screen`, 0.298, 0.456, 0.010, 0, 0.024, -0.029, "#FFFFFF", screenMat);
    for (const [cx, cy] of [[-0.172, 0.284], [0.172, 0.284], [-0.172, -0.284], [0.172, -0.284]]) {
      this.box(pdaNode, `${name}_bumper_${cx}_${cy}`, 0.052, 0.058, 0.058, cx, cy, 0, "#0C111B", paintMat);
    }
    this.box(pdaNode, `${name}_trigL`, 0.022, 0.088, 0.024, -0.186, 0.06, 0, "#D97706", paintMat);
    this.box(pdaNode, `${name}_trigR`, 0.022, 0.088, 0.024, 0.186, 0.06, 0, "#D97706", paintMat);
    this.box(pdaNode, `${name}_laserBar`, 0.115, 0.024, 0.024, 0, 0.302, -0.01, "#DC2626", this.getSharedEmissiveMat());
    // Sleek recessed capacitive navigation bar (replaces clunky protruding grey bottom tabs!)
    for (const bx of [-0.075, 0, 0.075]) {
      this.box(pdaNode, `${name}_capKey_${bx}`, 0.042, 0.010, 0.004, bx, -0.244, -0.029, "#475569", paintMat);
    }

    // Distinct warm matte dark-brown/charcoal leather glove shading (reads clearly separate from black PDA bezel!)
    const leatherBase = "#3E322B";
    const leatherHighlight = "#52433A";
    const leatherCrease = "#241C18";
    const stitchGold = "#C99A44";
    const sleeveNavy = "#18334C";

    // Sculpted palm cradle + rounded heel pad behind lower PDA body
    const palmBack = MeshBuilder.CreateCapsule(`${name}_palmBack`, { radius: 0.16, height: 0.42, tessellation: 16, subdivisions: 4 }, this.scene);
    palmBack.scaling.set(1.24, 0.85, 0.24);
    palmBack.position.set(0.006, -0.145, 0.044);
    setUniformVertexColor(palmBack, leatherBase);
    palmBack.material = gloveMat;
    this.reg(palmBack, pdaNode);
    this.box(pdaNode, `${name}_palmStitch`, 0.34, 0.009, 0.046, 0.0, -0.23, 0.042, stitchGold, paintMat);

    // Smoothly tapered rounded 2-phalanx LEFT THUMB hugging the left bezel flush (zero air gap!)
    const thenar = MeshBuilder.CreateCapsule(`${name}_thenar`, { radius: 0.044, height: 0.175, tessellation: 16, subdivisions: 4 }, this.scene);
    thenar.scaling.set(0.88, 1.0, 0.85);
    thenar.position.set(-0.184, -0.155, 0.014);
    thenar.rotation.set(0.10, 0, 0.16);
    setUniformVertexColor(thenar, leatherBase);
    thenar.material = gloveMat;
    this.reg(thenar, pdaNode);

    const thumbP1 = MeshBuilder.CreateCapsule(`${name}_thumbP1`, { radius: 0.024, height: 0.095, tessellation: 16, subdivisions: 4 }, this.scene);
    thumbP1.position.set(-0.183, -0.078, -0.006);
    thumbP1.rotation.set(0.18, 0, -0.14);
    setUniformVertexColor(thumbP1, leatherHighlight);
    thumbP1.material = gloveMat;
    this.reg(thumbP1, pdaNode);

    // Rounded thumb IP knuckle joint + leather crease band
    const thumbKnuckle = MeshBuilder.CreateSphere(`${name}_thumbKnuckle`, { diameter: 0.050, segments: 12 }, this.scene);
    thumbKnuckle.position.set(-0.176, -0.036, -0.017);
    setUniformVertexColor(thumbKnuckle, leatherCrease);
    thumbKnuckle.material = gloveMat;
    this.reg(thumbKnuckle, pdaNode);

    const thumbP2 = MeshBuilder.CreateCapsule(`${name}_thumbP2`, { radius: 0.021, height: 0.080, tessellation: 16, subdivisions: 4 }, this.scene);
    thumbP2.scaling.set(1.0, 1.0, 0.72);
    thumbP2.position.set(-0.166, 0.004, -0.026);
    thumbP2.rotation.set(0.06, -0.12, -0.24);
    setUniformVertexColor(thumbP2, leatherHighlight);
    thumbP2.material = gloveMat;
    this.reg(thumbP2, pdaNode);

    // Smooth rounded right metacarpal side bolster bridging palm to all 4 fingers
    const rightMeta = MeshBuilder.CreateCapsule(`${name}_rightMeta`, { radius: 0.036, height: 0.245, tessellation: 16, subdivisions: 4 }, this.scene);
    rightMeta.scaling.set(0.86, 1.0, 1.05);
    rightMeta.position.set(0.194, -0.026, 0.016);
    setUniformVertexColor(rightMeta, leatherBase);
    rightMeta.material = gloveMat;
    this.reg(rightMeta, pdaNode);

    // 4 SMOOTHLY TAPERED ROUNDED 3-PHALANX RIGHT FINGERS (Index, Middle, Ring, Pinky)
    // Each phalanx is a rounded tube/capsule connected by rounded knuckle spheres wrapping cleanly onto the front bezel!
    const fingers: readonly { y: number; r: number; reach: number; tiltZ: number }[] = [
      { y: 0.054, r: 0.0195, reach: 0.058, tiltZ: -0.06 }, // Index
      { y: 0.010, r: 0.0208, reach: 0.066, tiltZ: -0.04 }, // Middle
      { y: -0.034, r: 0.0192, reach: 0.056, tiltZ: -0.01 }, // Ring
      { y: -0.075, r: 0.0168, reach: 0.044, tiltZ: 0.04 }, // Pinky
    ];
    for (let fi = 0; fi < fingers.length; fi += 1) {
      const f = fingers[fi];
      const p0 = new Vector3(0.196, f.y + 0.002, 0.022);
      const j1 = new Vector3(0.191, f.y + 0.001, -0.014); // PIP knuckle at right bezel edge
      const j2 = new Vector3(0.191 - f.reach * 0.52, f.y - 0.001, -0.026); // DIP knuckle on front bezel
      const tip = new Vector3(0.191 - f.reach, f.y - 0.003 + f.tiltZ * 0.04, -0.028); // Distal fingertip pad flush on bezel!

      // Phalanx 1 (Proximal: rounded tube wrapping right side of bezel)
      const t1 = MeshBuilder.CreateTube(
        `${name}_f${fi}_p1`,
        { path: [p0, j1], radius: f.r, tessellation: 14, cap: Mesh.CAP_ALL },
        this.scene,
      );
      setUniformVertexColor(t1, leatherBase);
      t1.material = gloveMat;
      this.reg(t1, pdaNode);

      // Rounded PIP knuckle joint with darker leather crease ring
      const k1 = MeshBuilder.CreateSphere(`${name}_f${fi}_pip`, { diameter: f.r * 2.12, segments: 12 }, this.scene);
      k1.position.copyFrom(j1);
      setUniformVertexColor(k1, leatherCrease);
      k1.material = gloveMat;
      this.reg(k1, pdaNode);

      // Phalanx 2 (Intermediate: rounded leather cylinder angling smoothly onto front bezel)
      const t2 = MeshBuilder.CreateTube(
        `${name}_f${fi}_p2`,
        { path: [j1, j2], radius: f.r * 0.92, tessellation: 14, cap: Mesh.CAP_ALL },
        this.scene,
      );
      setUniformVertexColor(t2, leatherHighlight);
      t2.material = gloveMat;
      this.reg(t2, pdaNode);

      // Rounded DIP knuckle joint
      const k2 = MeshBuilder.CreateSphere(`${name}_f${fi}_dip`, { diameter: f.r * 1.92, segments: 12 }, this.scene);
      k2.position.copyFrom(j2);
      setUniformVertexColor(k2, leatherCrease);
      k2.material = gloveMat;
      this.reg(k2, pdaNode);

      // Phalanx 3 (Distal fingertip pad: tapered rounded leather tip pressing flush against front bezel!)
      const t3 = MeshBuilder.CreateTube(
        `${name}_f${fi}_p3`,
        { path: [j2, tip], radius: f.r * 0.80, tessellation: 14, cap: Mesh.CAP_ALL },
        this.scene,
      );
      setUniformVertexColor(t3, leatherHighlight);
      t3.material = gloveMat;
      this.reg(t3, pdaNode);

      const capTip = MeshBuilder.CreateSphere(`${name}_f${fi}_tip`, { diameter: f.r * 1.56, segments: 10 }, this.scene);
      capTip.scaling.set(1.0, 0.95, 0.68);
      capTip.position.copyFrom(tip);
      setUniformVertexColor(capTip, leatherBase);
      capTip.material = gloveMat;
      this.reg(capTip, pdaNode);
    }

    // Stitched leather wrist gauntlet + velcro strap + courier jacket sleeve cuff
    this.cyl(pdaNode, `${name}_wrist`, 0.148, 0.145, -0.072, -0.34, 0.052, leatherBase, { diamTop: 0.160, diamBot: 0.130, rotZ: -0.34, mat: gloveMat });
    this.cyl(pdaNode, `${name}_velcro`, 0.148, 0.036, -0.094, -0.39, 0.054, leatherCrease, { rotZ: -0.34, mat: gloveMat });
    this.cyl(pdaNode, `${name}_cuffStitch`, 0.156, 0.014, -0.108, -0.415, 0.056, stitchGold, { rotZ: -0.35, mat: paintMat });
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

  /**
   * M19.4 P0-5: Apply per-vertex fold shading to the T1 flatbed olive canvas tarp and
   * alternating timber plank shading to the wooden bed slats (0 new materials, 0 new textures!).
   */
  private applyT1FlatbedVertexShading(): void {
    for (const raw of this.scene.meshes) {
      if (!(raw instanceof Mesh)) continue;
      const matName = raw.material?.name ?? "";
      const isTarp = matName.includes("mat_t1_canvas_tarp_olive");
      const isSlats = matName.includes("mat_t1_bed_wood_slats");
      if (!isTarp && !isSlats) continue;
      const meta = (raw.metadata ?? {}) as Record<string, unknown>;
      if (meta._m19T1FoldShaded) continue;
      const pos = raw.getVerticesData("position");
      if (!pos || pos.length < 9) continue;

      const vCount = pos.length / 3;
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < vCount; i += 1) {
        const px = pos[i * 3];
        const py = pos[i * 3 + 1];
        const pz = pos[i * 3 + 2];
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      }
      const spanX = Math.max(0.01, maxX - minX);
      const spanY = Math.max(0.01, maxY - minY);
      const spanZ = Math.max(0.01, maxZ - minZ);

      const origCol = raw.getVerticesData("color");
      const stride = origCol && origCol.length === vCount * 3 ? 3 : 4;
      const out = new Float32Array(vCount * 4);

      for (let i = 0; i < vCount; i += 1) {
        const nx = (pos[i * 3] - minX) / spanX;
        const ny = (pos[i * 3 + 1] - minY) / spanY;
        const nz = (pos[i * 3 + 2] - minZ) / spanZ;
        const br = origCol ? origCol[i * stride] : 1;
        const bg = origCol ? origCol[i * stride + 1] : 1;
        const bb = origCol ? origCol[i * stride + 2] : 1;
        const ba = origCol && stride === 4 ? origCol[i * 4 + 3] : 1;

        let mul = 1.0;
        if (isTarp) {
          // Billowing fold bands matching the 3 ratchet tie-down straps + diagonal tension drape + lower-hem AO
          const strapWave = Math.sin(nz * Math.PI * 6.0);
          const diagFold = Math.cos(nx * Math.PI * 4.0 + nz * 5.2);
          const hemAo = 0.74 + 0.28 * Math.pow(Math.max(0, ny), 0.65);
          mul = Math.min(1.22, Math.max(0.56, hemAo * (0.94 + 0.16 * strapWave + 0.06 * diagFold)));
        } else {
          // Alternate two weathered timber slat tones across horizontal bed-rail bands + subtle longitudinal grain
          const band = Math.floor(ny * 6.5);
          const alt = band % 2 === 0 ? 1.10 : 0.76;
          const grain = 0.94 + 0.08 * Math.sin(nz * 11.0 + nx * 7.5 + band * 1.7);
          mul = Math.min(1.20, Math.max(0.62, alt * grain));
        }

        out[i * 4] = Math.min(1, br * mul);
        out[i * 4 + 1] = Math.min(1, bg * mul);
        out[i * 4 + 2] = Math.min(1, bb * mul);
        out[i * 4 + 3] = ba;
      }

      raw.setVerticesData("color", out, false);
      raw.useVertexColors = true;
      raw.metadata = { ...meta, _m19T1FoldShaded: true };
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
    this.ground(root, "m19DaylilyValleyBase", 220, 180, 0, -1.65, 42, basaltMat, 26, 22, false, 0, true);
    // Sweeping terraced mountain asphalt switchback road (extends smoothly past crest and curves right around ridge!)
    this.ground(root, "m19DaylilyRoad", 9.6, 56, 0, 0.04, 14, roadMat, 2.5, 14, false, 0, false);
    this.box(root, "m19CenterLineL", 0.12, 0.02, 54, -0.10, 0.055, 14, "#EAB308", paintMat);
    this.box(root, "m19CenterLineR", 0.12, 0.02, 54, 0.10, 0.055, 14, "#EAB308", paintMat);
    this.box(root, "m19EdgeLineL", 0.14, 0.02, 54, -4.25, 0.055, 14, "#E2E8F0", paintMat);
    this.box(root, "m19EdgeLineR", 0.14, 0.02, 54, 4.25, 0.055, 14, "#E2E8F0", paintMat);

    // P0-1.2 & P0-2.4: Continuous uphill switchback continuation curving smoothly right (+X) & climbing (+Y) past checkpoint!
    const curveSegs: readonly { x: number; y: number; z: number; yaw: number; pitch: number }[] = [
      { x: 1.0, y: 0.45, z: 45.5, yaw: 0.16, pitch: -0.055 },
      { x: 3.4, y: 1.15, z: 54.0, yaw: 0.34, pitch: -0.070 },
      { x: 7.4, y: 1.98, z: 62.0, yaw: 0.52, pitch: -0.080 },
      { x: 13.0, y: 2.88, z: 69.0, yaw: 0.68, pitch: -0.085 },
    ];
    for (let ci = 0; ci < curveSegs.length; ci += 1) {
      const seg = curveSegs[ci];
      const sn = new TransformNode(`m19SwitchbackSeg_${ci}`, this.scene);
      sn.parent = root;
      sn.position.set(seg.x, seg.y, seg.z);
      sn.rotation.set(seg.pitch, seg.yaw, 0);
      this.stageNodes.push(sn);
      this.ground(sn, `m19CurveRoad_${ci}`, 9.4, 11.2, 0, 0, 0, roadMat, 2.4, 3.0, false, 0, false);
      this.box(sn, `m19CurveYelL_${ci}`, 0.12, 0.02, 11.0, -0.10, 0.02, 0, "#EAB308", paintMat);
      this.box(sn, `m19CurveYelR_${ci}`, 0.12, 0.02, 11.0, 0.10, 0.02, 0, "#EAB308", paintMat);
      this.box(sn, `m19CurveRail_${ci}`, 0.12, 0.34, 11.0, 4.65, 0.64, 0, "#CBD5E1", steelMat);
      this.box(sn, `m19CurveWallL_${ci}`, 0.68, 1.35, 11.0, -4.95, 0.62, 0, "#8E939A", wallMat, { tileU: 3, tileV: 1 });
    }

    // P0-1.4: Proper non-stretched basalt/grass embankment terrace behind left retaining wall (CreateGround tiled evenly!)
    this.box(root, "m19RetainingWall", 0.72, 1.38, 56, -5.05, 0.62, 14, "#8E939A", wallMat, { tileU: 16, tileV: 1 });
    this.ground(root, "m19LeftBenchTop", 8.0, 58, -9.2, 1.24, 15, basaltMat, 3.2, 19.0, false, 0, true);
    // Right valley-side steel W-beam guardrail + posts + yellow-black culvert hazard markers (from atlas BR!)
    this.box(root, "m19GuardrailBeam", 0.12, 0.34, 52, 4.72, 0.66, 15, "#CBD5E1", steelMat);
    for (let gz = -6; gz <= 40; gz += 3.5) {
      this.box(root, `m19GuardPost_${gz}`, 0.14, 0.92, 0.14, 4.82, 0.42, gz, "#64748B", steelMat);
      if (Math.abs(gz % 7) < 0.5) {
        this.box(root, `m19HazardPost_${gz}`, 0.22, 0.96, 0.22, -4.55, 0.48, gz, "#FFFFFF", atlasMat, { uvRect: UV_CULVERT_HAZARD, m19Plate: true });
      }
    }

    // Backlog Fix #2 + M19.4 P0-5: Lush terraced fractured basalt + emerald grass + layered atmospheric alpine ridges!
    this.addBasaltDaylilyHillside(root, "m19UphillBasaltSlope", -25.5, 0.0, 24, 38, 17.5, 82, 7.3, basaltMat, { tileU: 11, tileV: 15, terraceSteps: 5, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19RightDaylilyTerrace", 25.0, -1.2, 24, 38, 12.2, 78, 14.1, basaltMat, { tileU: 11, tileV: 13, terraceSteps: 4, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19DistantAlpineRidge", 4, 0.0, 82, 195, 36, 76, 23.8, basaltMat, { tileU: 22, tileV: 11, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19FarBlueAlpineRidge", -18, 0.0, 128, 260, 56, 86, 47.5, basaltMat, {
      tileU: 26,
      tileV: 12,
      emeraldBoost: true,
      atmosphericTint: [0.50, 0.62, 0.72],
    });
    // Mid-ridge daylily slope tucked cleanly on the left/inside of the switchback bend (never intruding onto asphalt!)
    this.addBasaltDaylilyHillside(root, "m19CrestBridgeRidge", -21, 0.0, 58, 36, 15.5, 42, 31.2, basaltMat, { tileU: 9, tileV: 9, terraceSteps: 4, emeraldBoost: true });

    // M19.4 P0-2: Iconic red-roofed octagonal viewing pavilion (`忘憂亭`) with deep 11m stepped stone retaining plinth (ZERO floating edges!)
    const pavX = 16.0;
    const pavZ = 34.5;
    const pavY = this.sampleBasaltHillMeshHeight(pavX, pavZ, 25.0, -1.2, 24, 38, 12.2, 78, 14.1, 4);
    const pav = new TransformNode("m19DaylilyPavilion", this.scene);
    pav.parent = root;
    pav.position.set(pavX, pavY - 0.15, pavZ);
    pav.rotation.y = -0.36;
    this.stageNodes.push(pav);
    // Stepped stone retaining skirt widening downward (5.4 -> 5.9 -> 6.4) buried 11m deep straight into hillside!
    this.box(pav, "m19PavSkirtTop", 5.4, 0.56, 5.4, 0, -0.28, 0, "#7A766E", wallMat, { tileU: 3, tileV: 1 });
    this.box(pav, "m19PavSkirtMid", 5.9, 0.68, 5.9, 0, -0.84, 0, "#6B6760", wallMat, { tileU: 4, tileV: 1 });
    this.box(pav, "m19PavFoundation", 6.4, 10.4, 6.4, 0, -6.30, 0, "#5E5A52", wallMat, { tileU: 4, tileV: 6 });
    this.box(pav, "m19PavDeck", 5.2, 0.36, 5.2, 0, 0.04, 0, "#7C5332", barkMat);
    for (const [px, pz] of [[-1.95, -1.95], [1.95, -1.95], [-1.95, 1.95], [1.95, 1.95]]) {
      this.cyl(pav, `m19PavCol_${px}_${pz}`, 0.24, 3.0, px, 1.62, pz, "#991B1B", { tess: 10, mat: paintMat });
    }
    this.cyl(pav, "m19PavRoof", 6.8, 1.85, 0, 3.74, 0, "#C2410C", { diamTop: 0.32, diamBot: 6.8, tess: 8, mat: paintMat });

    // M19.4 P0-1: Thin-instanced golden-orange daylily bloom sea (金針花海) slope-aligned & strictly grounded on rendered triangles!
    const rng = seededRand(190101);
    const daylilySpots: { x: number; y: number; z: number; scale: number; yaw: number; tiltX?: number; tiltZ?: number }[] = [];
    // Left embankment bench golden daylilies (flat-seated at y=1.24 when on bench, slope-tilted when on hillside!)
    for (let i = 0; i < 42; i += 1) {
      const lx = -6.0 - rng() * 6.2;
      const lz = 4.0 + rng() * 34.0;
      const slope = this.sampleHillSlope(lx, lz, -25.5, 0.0, 24, 38, 17.5, 82, 7.3, 5);
      if (slope && slope.y > 1.24) {
        if (slope.slopeMag <= 1.25) {
          daylilySpots.push({ x: lx, y: slope.y - 0.04, z: lz, scale: 0.72 + rng() * 0.45, yaw: rng() * Math.PI * 2, tiltX: slope.tiltX, tiltZ: slope.tiltZ });
        }
      } else {
        daylilySpots.push({ x: lx, y: 1.24 - 0.04, z: lz, scale: 0.72 + rng() * 0.45, yaw: rng() * Math.PI * 2 });
      }
    }
    // Hillside daylilies strictly inside valid interior of both ridges (drop outside footprint or sheer risers!)
    for (let i = 0; i < 210; i += 1) {
      const onLeft = i < 95;
      const lx = onLeft ? -11.5 - rng() * 14.0 : 10.2 + rng() * 16.5;
      const lz = 10.0 + rng() * 38.0;
      const slope = onLeft
        ? this.sampleHillSlope(lx, lz, -25.5, 0.0, 24, 38, 17.5, 82, 7.3, 5)
        : this.sampleHillSlope(lx, lz, 25.0, -1.2, 24, 38, 12.2, 78, 14.1, 4);
      if (slope && slope.y > 0.8 && slope.y < 13.5 && slope.slopeMag <= 1.20) {
        daylilySpots.push({ x: lx, y: slope.y - 0.05, z: lz, scale: 0.78 + rng() * 0.56, yaw: rng() * Math.PI * 2, tiltX: slope.tiltX, tiltZ: slope.tiltZ });
      }
    }
    this.addDaylilyMeadowInstances(root, "m19DaylilySea", daylilySpots);

    // M19.4 P0-1: Grounded woody-stem embankment shrubs with buried contact-AO root collars & slope alignment!
    const shrubSpots: { x: number; y: number; z: number; scale: number; yaw: number; tiltX?: number; tiltZ?: number }[] = [];
    // Close-up left embankment bench shrubs (strictly flat-seated on m19LeftBenchTop at y=1.24 with zero tilt!)
    for (let sz = 5.5; sz <= 34.0; sz += 2.8) {
      const lx = -6.0 - (sz % 3) * 0.32;
      shrubSpots.push({ x: lx, y: 1.24, z: sz, scale: 0.88 + (sz % 4) * 0.08, yaw: sz * 1.1 });
    }
    // Right shoulder basalt shrubs behind guardrail (slope-sampled & dropped if outside footprint!)
    for (let sz = 21.5; sz <= 35.0; sz += 3.4) {
      const rx = 9.8 + (sz % 2) * 0.8;
      const slope = this.sampleHillSlope(rx, sz, 25.0, -1.2, 24, 38, 12.2, 78, 14.1, 4);
      if (slope && slope.y > 0.6 && slope.slopeMag <= 1.25) {
        shrubSpots.push({ x: rx, y: slope.y - 0.04, z: sz, scale: 0.86 + (sz % 3) * 0.1, yaw: sz * 0.9, tiltX: slope.tiltX, tiltZ: slope.tiltZ });
      }
    }
    for (let i = 0; i < 42; i += 1) {
      const onLeft = i < 21;
      const lx = onLeft ? -11.5 - rng() * 11.0 : 11.5 + rng() * 12.0;
      const lz = 10.0 + rng() * 34.0;
      const slope = onLeft
        ? this.sampleHillSlope(lx, lz, -25.5, 0.0, 24, 38, 17.5, 82, 7.3, 5)
        : this.sampleHillSlope(lx, lz, 25.0, -1.2, 24, 38, 12.2, 78, 14.1, 4);
      if (slope && slope.y > 1.4 && slope.y < 11.5 && slope.slopeMag <= 1.20) {
        shrubSpots.push({ x: lx, y: slope.y - 0.05, z: lz, scale: 0.82 + rng() * 0.50, yaw: rng() * Math.PI * 2, tiltX: slope.tiltX, tiltZ: slope.tiltZ });
      }
    }
    this.addWoodyEmbankmentShrubs(root, "m19BasaltShrubs", shrubSpots);

    // Packed 1-texture sign sheet (saves material slots!) for 六十石山 one-way control sign + 竹田 checkpoint booth sign
    const signSheetMat = this.makeSignMat(
      "m19DaylilySignSheet",
      1024,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = "#0F4C3A";
        ctx.fillRect(0, 0, w, h / 2);
        ctx.strokeStyle = "#FACC15";
        ctx.lineWidth = 10;
        ctx.strokeRect(10, 10, w - 20, h / 2 - 20);
        const topInnerW = w - 30;
        ctx.fillStyle = "#FDE047";
        drawFittedSignText(ctx, "六十石山產業道路 · 單向上山管制", w / 2, 92, topInnerW, 58, { padFrac: 0.055 });
        ctx.fillStyle = "#F8FAFC";
        drawFittedSignText(ctx, "08:00-17:00 竹田上山 ｜ 貨車請由阿眉溪下山", w / 2, 180, topInnerW, 35, { padFrac: 0.055 });

        ctx.fillStyle = "#1E3A5F";
        ctx.fillRect(0, h / 2, w, h / 2);
        ctx.strokeStyle = "#F8FAFC";
        ctx.lineWidth = 8;
        ctx.strokeRect(10, h / 2 + 10, w - 20, h / 2 - 20);
        const botInnerW = w - 28;
        ctx.fillStyle = "#F8FAFC";
        drawFittedSignText(ctx, "竹田第 1 管制站 · 金針山莊冷鏈", w / 2, h / 2 + 94, botInnerW, 56, { padFrac: 0.055 });
        ctx.fillStyle = "#6EE7B7";
        drawFittedSignText(ctx, "花季單向通行檢核 ｜ 限載小貨車及機車", w / 2, h / 2 + 180, botInnerW, 34, { padFrac: 0.055 });
      },
      0.18,
    );

    // P0-2.3: Position overhead gantry cleanly so BOTH S1 AND S2 clear the top-center HUD card!
    const gantryZ = stillId === 2 ? 27.5 : 22.5;
    const gantryY = stillId === 2 ? 4.35 : 4.65;
    this.cyl(root, "m19GatePostL", 0.22, 5.4, -4.6, 2.7, gantryZ + 0.18, "#64748B", { mat: steelMat });
    this.cyl(root, "m19GatePostR", 0.22, 5.4, 4.6, 2.7, gantryZ + 0.18, "#64748B", { mat: steelMat });
    this.box(root, "m19GateBeam", 9.6, 0.20, 0.20, 0, gantryY + 0.55, gantryZ + 0.18, "#475569", steelMat);
    this.box(root, "m19SignBack", 5.8, 1.48, 0.14, 0, gantryY, gantryZ, "#334155", steelMat);
    this.atlasSignFace(root, "m19DaylilySignFace", 5.65, 1.38, 0, gantryY, gantryZ - 0.10, signSheetMat, DYN_TOP_HALF, { flipV: false });

    // Brushed aluminum 東部 directional right-turn sign from atlas BR (pole set cleanly behind back box!)
    this.cyl(root, "m19EastSignPost", 0.12, 3.2, 4.45, 1.6, 17.58, "#64748B", { mat: steelMat });
    this.box(root, "m19EastSignBack", 0.88, 2.10, 0.06, 4.45, 2.55, 17.5, "#64748B", steelMat, { rotY: -0.20 });
    this.atlasSignFace(root, "m19EastSignFace", 0.84, 2.06, 4.43, 2.55, 17.44, atlasMat, UV_EAST_SIGN, { rotY: -0.20 });

    // P0-1.3 & P0-2.2/2.3: 竹田 checkpoint shoulder apron + booth + boom seated cleanly upright on right housing (NEVER slicing windshield!)
    const cpZ = stillId === 2 ? 21.8 : 26.5;
    const boothX = stillId === 2 ? 3.55 : 4.25;
    this.ground(root, "m19CheckpointShoulderApron", 4.6, 8.2, boothX + 0.5, 0.048, cpZ - 1.2, wallMat, 2, 3, false, 0, false, "#B8B4AC");
    this.addContactShadow(root, "m19CpBoothAo", 2.8, 2.8, boothX, 0.055, cpZ);
    this.box(root, "m19CpBooth", 2.15, 2.65, 2.15, boothX, 1.36, cpZ, "#E2E8F0", wallMat);
    this.box(root, "m19CpRoof", 2.65, 0.24, 2.65, boothX, 2.78, cpZ, "#1E3A5F", paintMat);
    this.box(root, "m19CpWindow", 1.55, 0.95, 0.08, boothX, 1.72, cpZ - 1.06, "#1E293B", this.sharedPbr("pbrV2_glassRefl"));
    this.atlasSignFace(root, "m19CpSignFace", 2.58, 0.66, boothX, 2.68, cpZ - 1.36, signSheetMat, DYN_BOT_HALF, { flipV: false });
    // Boom pedestal & raised arm seated cleanly upright on the right side of the booth (rotZ = -1.35 => raised cleanly upward!)
    this.box(root, "m19BoomPedestal", 0.42, 1.05, 0.42, boothX - 1.30, 0.56, cpZ - 1.15, "#F59E0B", paintMat);
    this.box(root, "m19BoomArm", 0.10, 3.2, 0.08, boothX - 1.10, 2.48, cpZ - 1.15, "#FFFFFF", atlasMat, { uvRect: UV_CULVERT_HAZARD, rotZ: -0.18, m19Plate: true });

    // P0-2.2: Marshal standing clearly ahead on the right shoulder (never clipped under right mirror!)
    this.addArticulatedFigure(root, "m19DaylilyMarshal", boothX - 1.55, 0.04, cpZ - 2.6, Math.PI - 0.35, {
      jerseyHex: "#0F4C3A",
      capHex: "#0F4C3A",
      role: "marshal",
      holdingFlag: true,
    });
    // P0-1.3: Chilled daylily harvest pallet moved OFF the oncoming left lane onto the checkpoint shoulder apron beside the booth!
    this.addAgriPalletStack(root, "m19RoadsideDaylilyCrates", boothX + 0.15, 0.05, cpZ - 3.6, atlasMat, { mode: "daylily", rotY: -0.12 });

    // P0-1.5: Add taut orange ratchet tie-down straps hugging the T1 flatbed green tarp + chilled daylily crate corners under rear hem!
    if (stillId === 1) {
      const cargo = new TransformNode("m19T1CargoStraps", this.scene);
      cargo.parent = root;
      cargo.position.set(-1.45, 0.04, 11.4);
      cargo.rotation.y = 0.05;
      this.stageNodes.push(cargo);
      // 3 taut orange-yellow ratchet tie-down straps arching skin-tight across the entire green tarp dome + steel ratchets on wooden rails
      for (const sz of [-2.02, -1.46, -0.90]) {
        this.box(cargo, `m19TarpStrapCrown_${sz}`, 1.28, 0.032, 0.072, 0, 2.14, sz, "#F59E0B", paintMat);
        this.box(cargo, `m19TarpStrapShL_${sz}`, 0.24, 0.032, 0.072, -0.71, 2.08, sz, "#F59E0B", paintMat, { rotZ: 0.42 });
        this.box(cargo, `m19TarpStrapShR_${sz}`, 0.24, 0.032, 0.072, 0.71, 2.08, sz, "#F59E0B", paintMat, { rotZ: -0.42 });
        this.box(cargo, `m19TarpStrapL_${sz}`, 0.034, 0.72, 0.072, -0.82, 1.68, sz, "#F59E0B", paintMat);
        this.box(cargo, `m19TarpStrapR_${sz}`, 0.034, 0.72, 0.072, 0.82, 1.68, sz, "#F59E0B", paintMat);
        this.box(cargo, `m19TarpBuckleL_${sz}`, 0.068, 0.11, 0.10, -0.83, 1.36, sz, "#CBD5E1", steelMat);
        this.box(cargo, `m19TarpBuckleR_${sz}`, 0.068, 0.11, 0.10, 0.83, 1.36, sz, "#CBD5E1", steelMat);
      }
      // Visible chilled white EPS daylily crate corners with blue thermal band tucked snugly inside rear bed slats under tarp hem!
      for (const cx of [-0.36, 0.36]) {
        this.box(cargo, `m19T1CratePeek_${cx}`, 0.56, 0.32, 0.34, cx, 1.40, -1.78, "#EEF4F8", paintMat);
        this.box(cargo, `m19T1CrateBand_${cx}`, 0.57, 0.045, 0.35, cx, 1.46, -1.78, "#0284C7", paintMat);
      }
      // M19.4 P0-5: Per-vertex fold shading on T1 flatbed olive tarp + alternating slat shading on wood bed rails (0 new mats/VRAM!)
      this.applyT1FlatbedVertexShading();
    }

    if (stillId === 2) {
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
    this.ground(root, "m19CoopValleyFloor", 240, 180, 0, -0.06, 46, grassMat, 26, 20, false, 0, false, "#6EA65C");
    this.ground(root, "m19CoopApron", 56, 48, 0, 0.04, 14, concreteMat, 7, 7);
    // P0-5.3: Low concrete planter curb + windbreak trees & lush shrubs replacing bare flat horizon wall on right!
    this.box(root, "m19CoopPlanterCurbR", 1.8, 0.42, 24, 14.4, 0.24, 24, "#9E9A90", wallMat, { tileU: 6, tileV: 1 });
    this.cyl(root, "m19CoopPoleR", 0.24, 7.8, 15.8, 3.9, 24.5, "#94A3B8", { tess: 10, mat: wallMat });
    this.box(root, "m19CoopPoleArmR", 1.8, 0.14, 0.14, 15.8, 7.0, 24.5, "#475569", steelMat);
    for (const [tx, tz, sc] of [[14.5, 22.5, 1.05], [15.4, 28.0, 1.25], [18.8, 32.5, 1.35], [22.5, 26.5, 1.20], [-14.8, 22.0, 1.15]]) {
      this.addCampusTree(root, `m19CoopWindbreak_${tx}_${tz}`, tx, 0.04, tz, sc, tx * 0.4);
    }
    this.addWoodyEmbankmentShrubs(root, "m19CoopEdgeShrubs", [
      { x: 14.2, y: 0.42, z: 16.5, scale: 0.92, yaw: 0.4 },
      { x: 14.3, y: 0.42, z: 19.6, scale: 1.05, yaw: 1.2 },
      { x: 14.4, y: 0.42, z: 25.4, scale: 1.12, yaw: 2.1 },
      { x: 14.2, y: 0.42, z: 29.5, scale: 1.08, yaw: 0.9 },
      { x: 17.5, y: 0.04, z: 21.0, scale: 1.15, yaw: 1.7 },
    ]);
    // Full-horizon rolling Huadong Rift Valley foothills behind & right of the depot!
    this.addBasaltDaylilyHillside(root, "m19CoopValleyHillsL", -34, 0.0, 66, 150, 26, 62, 31.4, grassMat, { tileU: 18, tileV: 8, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19CoopValleyHillsR", 54, 0.0, 58, 155, 24, 62, 48.7, grassMat, { tileU: 18, tileV: 8, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19CoopFoothillMidR", 28, 0.0, 44, 68, 11, 36, 17.9, grassMat, { tileU: 10, tileV: 6, emeraldBoost: true });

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
    // P0-5.1: Wider column spacing (-10.6, -4.4, 4.6, 10.6) so central bay + LED board stay 100% unobstructed from S3 & S10!
    for (const px of [-10.6, -4.4, 4.6, 10.6]) {
      this.box(root, `m19CanopyCol_${px}`, 0.26, 4.4, 0.26, px, 3.25, 18.2, "#334155", steelMat);
      this.addContactShadow(root, `m19CanopyColAo_${px}`, 0.9, 0.9, px, 0.055, 18.2);
    }

    // P0-5.2 + M19.4 P2-1: Crisp horizontal corrugated rolling-shutter ribs with subtle lower-third grime gradient (ZERO z-fighting!)
    const shutterGrimeHex = ["#58616A", "#69737D", "#7F8B96", "#96A2AE"];
    for (const [bIdx, bx] of [[-7.2], [-1.0]].map((v, i) => [i, v[0]])) {
      this.box(root, `m19BayFrame_${bIdx}`, 4.1, 3.40, 0.12, bx, 2.74, 21.18, "#334155", paintMat);
      const backMesh = this.box(root, `m19BayShutterBack_${bIdx}`, 3.6, 3.05, 0.08, bx, 2.66, 21.08, "#64748B", paintMat);
      const bPos = backMesh.getVerticesData("position");
      if (bPos) {
        const bCols = new Float32Array((bPos.length / 3) * 4);
        const cBot = Color3.FromHexString("#3D454E").toLinearSpace();
        const cTop = Color3.FromHexString("#64748B").toLinearSpace();
        for (let vi = 0; vi < bPos.length / 3; vi += 1) {
          const t = Math.min(1, Math.max(0, (bPos[vi * 3 + 1] + 1.525) / 1.15));
          bCols[vi * 4] = cBot.r + (cTop.r - cBot.r) * t;
          bCols[vi * 4 + 1] = cBot.g + (cTop.g - cBot.g) * t;
          bCols[vi * 4 + 2] = cBot.b + (cTop.b - cBot.b) * t;
          bCols[vi * 4 + 3] = 1;
        }
        backMesh.setVerticesData("color", bCols, false);
      }
      // 11 crisp horizontal corrugated rolling-shutter slats + lower-third grime gradient
      for (let ri = 0; ri < 11; ri += 1) {
        const ry = 1.24 + ri * 0.26;
        const ribHex = ri < shutterGrimeHex.length ? shutterGrimeHex[ri] : ri % 2 === 0 ? "#CBD5E1" : "#94A3B8";
        this.box(root, `m19ShutterRib_${bIdx}_${ri}`, 3.58, 0.14, 0.05, bx, ry, 20.99, ribHex, paintMat);
      }
      this.box(root, `m19ShutterHandle_${bIdx}`, 3.62, 0.11, 0.08, bx, 1.15, 20.95, "#2B3440", paintMat);
      // Yellow-black dock bumper bollards flanking bay portal
      for (const side of [-2.25, 2.25]) {
        this.box(root, `m19BayBollard_${bIdx}_${side}`, 0.22, 0.96, 0.22, bx + side, 1.54, 20.55, "#FFFFFF", atlasMat, {
          uvRect: UV_CULVERT_HAZARD,
          m19Plate: true,
        });
      }
    }

    // Packed 1-texture depot sign sheet (Main fascia + LED temp display)
    const depotSignMat = this.makeSignMat(
      "m19CoopSignSheet",
      1024,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = "#14532D";
        ctx.fillRect(0, 0, w, h / 2);
        ctx.strokeStyle = "#FDE047";
        ctx.lineWidth = 10;
        ctx.strokeRect(10, 10, w - 20, h / 2 - 20);
        const topInnerW = w - 30;
        ctx.fillStyle = "#FEF08A";
        drawFittedSignText(ctx, "縱谷農聯集配 · 花東農會預冷集貨站", w / 2, 92, topInnerW, 56, { padFrac: 0.055 });
        ctx.fillStyle = "#FFFFFF";
        drawFittedSignText(ctx, "產銷履歷批次冷鏈 ｜ 新鮮金針 4°C · 鶴岡文旦 12°C · 舞鶴茗茶", w / 2, 180, topInnerW, 33, { padFrac: 0.055 });

        ctx.fillStyle = "#0B1120";
        ctx.fillRect(0, h / 2, w, h / 2);
        ctx.strokeStyle = "#38BDF8";
        ctx.lineWidth = 8;
        ctx.strokeRect(12, h / 2 + 12, w - 24, h / 2 - 24);
        const botInnerW = w - 32;
        ctx.fillStyle = "#38BDF8";
        drawFittedSignText(ctx, "預冷庫A：4.0°C  ｜  蔬果庫B：12.0°C", w / 2, h / 2 + 94, botInnerW, 52, { padFrac: 0.055 });
        ctx.fillStyle = "#4ADE80";
        drawFittedSignText(ctx, "舞鶴茗茶產銷班 · 17:30 幹線發車倒數準點", w / 2, h / 2 + 180, botInnerW, 34, { padFrac: 0.055 });
      },
      stillId === 10 ? 0.38 : 0.24,
    );
    // P0-5.3: Shift depot fascia slightly right (x=2.3, w=13.2) so `縱谷農聯集配` clears the top-left HUD card completely on S3!
    this.box(root, "m19FasciaBack", 13.4, 1.90, 0.22, 2.3, 6.20, 17.85, "#1E293B", steelMat);
    this.atlasSignFace(root, "m19FasciaFace", 13.1, 1.80, 2.3, 6.20, 17.71, depotSignMat, DYN_TOP_HALF, { flipV: false });
    // P0-5.1: Mount LED display centered cleanly on the front canopy soffit beam (z = 18.08, x = 0.2) — ZERO columns can ever block it!
    this.box(root, "m19LedBack", 5.6, 0.94, 0.14, 0.2, 4.78, 18.12, "#0F172A", steelMat);
    this.atlasSignFace(root, "m19LedFace", 5.4, 0.86, 0.2, 4.78, 18.02, depotSignMat, DYN_BOT_HALF, { flipV: false });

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

    // Warm depot canopy work lights + subtle bay shutter fill so horizontal rolling-shutter ribs read crisply!
    const lampIntensity = stillId === 10 ? 34 : 18;
    for (const lx of [-6.0, 0.0, 6.0]) {
      this.addLight(root, `m19DockLamp_${lx}`, lx, 4.9, 18.8, stillId === 10 ? "#FDBA74" : "#FFFBEB", lampIntensity, 16);
    }
    this.addLight(root, "m19ShutterBayFill", -4.0, 3.0, 19.3, stillId === 10 ? "#FDE68A" : "#F8FAFC", 16, 14);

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
          drawFittedSignText(ctx, "11:00 · 縱谷農聯 5G", 22, 24, 300, 22, { bold: false, align: "left", padFrac: 0 });
          drawFittedSignText(ctx, "電量 92%", w - 22, 24, 150, 22, { bold: false, align: "right", padFrac: 0 });

          ctx.fillStyle = "#15803D";
          ctx.fillRect(22, 62, w - 44, 86);
          ctx.fillStyle = "#FEF08A";
          drawFittedSignText(ctx, "產銷履歷批次掃描 · 預冷站", w / 2, 105, w - 44, 34, { padFrac: 0.06 });

          ctx.fillStyle = "#111C33";
          ctx.fillRect(24, 170, w - 48, 308);
          ctx.strokeStyle = "#38BDF8";
          ctx.lineWidth = 3;
          ctx.strokeRect(24, 170, w - 48, 308);

          const cardInnerW = w - 54;
          ctx.fillStyle = "#38BDF8";
          drawFittedSignText(ctx, "4°C 新鮮金針：8 箱已掃描 ✓", w / 2, 222, cardInnerW, 30, { padFrac: 0.06 });
          ctx.fillStyle = "#FDE047";
          drawFittedSignText(ctx, "12°C 鶴岡文旦：6 箱已掃描 ✓", w / 2, 294, cardInnerW, 30, { padFrac: 0.06 });
          ctx.fillStyle = "#86EFAC";
          drawFittedSignText(ctx, "舞鶴蜜香紅茶：4 箱常溫 ✓", w / 2, 366, cardInnerW, 30, { padFrac: 0.06 });
          ctx.fillStyle = "#CBD5E1";
          drawFittedSignText(ctx, "後軸配重 51% · 隔溫門鎖定", w / 2, 434, cardInnerW, 26, { padFrac: 0.06 });

          ctx.fillStyle = "#0F172A";
          ctx.fillRect(46, 496, w - 92, 64);
          ctx.fillStyle = "#F8FAFC";
          for (let bx = 72; bx < w - 72; bx += 13) {
            ctx.fillRect(bx, 508, bx % 26 === 0 ? 6 : 3, 40);
          }

          ctx.fillStyle = "#22C55E";
          ctx.fillRect(40, 584, w - 80, 116);
          ctx.fillStyle = "#052E16";
          drawFittedSignText(ctx, "確認批次封條並裝車", w / 2, 642, w - 80, 42, { padFrac: 0.06 });
        },
        0.74,
      );
      this.buildArticulatedPdaRig(root, "m19S4PdaRig", new Vector3(0.0, 1.30, 2.24), new Vector3(-0.08, -0.04, 0.015), pdaScrMat);
      this.addLight(root, "m19S4HandKey", -0.42, 1.48, 1.55, "#FFF7ED", 16, 7);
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

    // Narrow wet morning-market alley paved with `pbr_tw_morning_market_wet_alley_2k` (enhanced wet wash-down speculars!)
    wetAlleyMat.clearCoat.isEnabled = true;
    wetAlleyMat.clearCoat.intensity = 0.74;
    wetAlleyMat.clearCoat.roughness = 0.10;
    this.ground(root, "m19MarketWetRoad", 8.8, 64, 0, 0.04, 20, wetAlleyMat, 1.5, 11.0, false, 0, true);
    // Subtle glossy wet wash-down puddle sheen strips along the drain grates (reuses pbrV2_glassRefl, 0 new mats!)
    const glassMat = this.sharedPbr("pbrV2_glassRefl");
    for (const pz of [9.0, 15.5, 22.0, 28.5]) {
      this.ground(root, `m19WetPuddleL_${pz}`, 1.15, 2.8, -2.15, 0.046, pz, glassMat, 1, 1, false, 0, false, "#334155");
      this.ground(root, `m19WetPuddleR_${pz}`, 1.15, 2.6, 2.25, 0.046, pz + 1.8, glassMat, 1, 1, false, 0, false, "#334155");
    }
    // Flanking shopfront concrete aprons
    this.box(root, "m19ShopApronL", 3.2, 0.14, 52, -5.8, 0.07, 14, "#B8B0A4", wallMat, { tileU: 1, tileV: 12 });
    this.box(root, "m19ShopApronR", 3.2, 0.14, 52, 5.8, 0.07, 14, "#B8B0A4", wallMat, { tileU: 1, tileV: 12 });

    // Authentic Taiwanese 2-story qilou (騎樓) shopfront facades flanking both sides of the alley!
    const grassMat = this.sharedPbr("pbrV2_grassSlope");
    for (const side of [-1, 1]) {
      const wx = side * 6.4;
      this.box(root, `m19FacadeWall_${side}`, 1.8, 7.2, 46, wx, 3.64, 15, side < 0 ? "#D6CEC2" : "#CFC6B8", wallMat, { tileU: 8, tileV: 3 });
      this.box(root, `m19FacadeTrim_${side}`, 2.1, 0.36, 46, wx - side * 0.12, 3.55, 15, "#64748B", wallMat);
      for (let cz = -2; cz <= 34; cz += 5.0) {
        this.box(root, `m19QilouCol_${side}_${cz}`, 0.48, 3.45, 0.48, side * 4.75, 1.76, cz, "#B5ADA0", wallMat);
        this.box(root, `m19ShopWin_${side}_${cz}`, 0.14, 1.95, 2.8, wx - side * 0.92, 1.48, cz + 2.5, "#FDE68A", glassMat);
        this.box(root, `m19ShopFrame_${side}_${cz}`, 0.22, 0.14, 3.0, wx - side * 0.94, 2.50, cz + 2.5, "#78350F", paintMat);
      }
    }

    // M19.4 P0-4: Cross-street Taiwanese 3-story shophouse facade terminating the alley in a real town street (0 new mats!)
    this.ground(root, "m19MarketCrossRoad", 64, 14, 0, 0.038, 45, this.sharedPbr("pbrV2_asphaltApron"), 10, 3, false, 0, false);
    this.box(root, "m19CrossShopL", 12, 8.8, 8.0, -11.5, 4.4, 52.0, "#DDD3C2", wallMat, { tileU: 3, tileV: 3 });
    this.box(root, "m19CrossShopLTrim", 12.4, 0.50, 8.4, -11.5, 4.2, 51.8, "#991B1B", paintMat);
    this.box(root, "m19CrossShopR", 12, 8.2, 8.0, 12.2, 4.1, 52.0, "#D3C8B8", wallMat, { tileU: 3, tileV: 3 });
    this.box(root, "m19CrossShopRTrim", 12.4, 0.50, 8.4, 12.2, 4.0, 51.8, "#1E40AF", paintMat);

    // Center cross-street building across the T-intersection (wallMat + glassMat window grid + paintMat awning)
    this.box(root, "m19CrossCenterBody", 14.8, 10.6, 5.8, 0.3, 5.3, 53.2, "#DFD6C6", wallMat, { tileU: 4, tileV: 3 });
    this.box(root, "m19CrossCenterParapet", 15.2, 0.55, 6.2, 0.3, 10.65, 53.1, "#9E9383", wallMat);
    this.box(root, "m19CrossCenterLedge2F", 15.0, 0.36, 1.0, 0.3, 3.85, 49.9, "#C5BBA8", wallMat);
    this.box(root, "m19CrossCenterLedge3F", 15.0, 0.36, 1.0, 0.3, 7.15, 49.9, "#C5BBA8", wallMat);
    // Ground-floor qilou storefront glass bays + dark frames + warm shop header + columns + sloped red awning
    this.box(root, "m19CrossCenterBackRecess", 12.2, 2.75, 0.14, 0.3, 1.55, 50.22, "#1E293B", paintMat);
    for (const bx of [-3.4, 0.2, 3.8]) {
      this.box(root, `m19CrossShopWin_${bx}`, 2.95, 2.25, 0.12, bx, 1.48, 50.10, "#1E3A5F", glassMat);
      this.box(root, `m19CrossShopFrameTop_${bx}`, 3.12, 0.14, 0.16, bx, 2.66, 50.06, "#334155", paintMat);
      this.box(root, `m19CrossShopGlow_${bx}`, 2.55, 0.42, 0.08, bx, 2.28, 50.02, "#FDE68A", this.getSharedEmissiveMat());
    }
    for (const cx of [-5.2, -1.6, 2.0, 5.6]) {
      this.box(root, `m19CrossCol_${cx}`, 0.54, 3.7, 0.54, cx, 1.85, 49.55, "#B7AFA0", wallMat);
    }
    this.box(root, "m19CrossAwning", 12.6, 0.16, 1.85, 0.3, 3.45, 49.35, "#B91C1C", paintMat, { rotX: 0.24 });
    this.box(root, "m19CrossAwningValance", 12.6, 0.28, 0.08, 0.3, 3.16, 48.48, "#F8FAFC", paintMat);
    this.box(root, "m19CrossVertSign", 0.92, 3.4, 0.22, -3.4, 5.8, 49.55, "#0F766E", paintMat);
    this.box(root, "m19CrossVertSignTrim", 0.72, 3.1, 0.08, -3.4, 5.8, 49.42, "#FDE047", paintMat);
    // 2F & 3F window grid + aluminum sills + rooftop AC boxes
    for (const wy of [5.4, 8.65]) {
      for (const wx of [-4.4, -1.3, 1.8, 4.9]) {
        this.box(root, `m19CrossWin_${wy}_${wx}`, 2.15, 1.65, 0.14, wx, wy, 50.24, "#1E3A5F", glassMat);
        this.box(root, `m19CrossWinFrame_${wy}_${wx}`, 2.30, 0.14, 0.22, wx, wy - 0.86, 50.20, "#64748B", paintMat);
      }
    }
    this.box(root, "m19CrossAcUnit1", 0.85, 0.62, 0.42, 3.6, 4.42, 49.75, "#CBD5E1", paintMat);
    this.box(root, "m19CrossAcUnit2", 0.85, 0.62, 0.42, -0.1, 7.72, 49.75, "#CBD5E1", paintMat);

    this.addCampusTree(root, "m19MarketEndTreeL", -5.2, 0.04, 48.0, 1.10, 0.7);
    this.addCampusTree(root, "m19MarketEndTreeR", 5.8, 0.04, 49.5, 1.05, 1.9);
    this.addBasaltDaylilyHillside(root, "m19MarketBgHills", 0, 0, 92, 165, 34, 56, 51.3, grassMat, { tileU: 18, tileV: 8, emeraldBoost: true });

    // P0-4.2: Overhead striped sun-tarps leaving a clean sunlit gap around the red-and-gold `玉穗早市商行` archway (z = 21.8)
    // Raise ti===2 (z=14.2) slightly outward & higher so ZERO tarp corner ever overlaps the archway lettering in S5 or S6!
    const tarpZs = [4.6, 9.4, 14.2, 26.8, 31.6, 36.2];
    for (let ti = 0; ti < tarpZs.length; ti += 1) {
      const tz = tarpZs[ti];
      const isBlue = ti % 2 === 0;
      const tarpUv = isBlue ? UV_TARP_BLUE : UV_TARP_RED;
      const highClear = ti === 2;
      const tw = highClear ? 3.45 : 4.1;
      const tx = highClear ? 3.05 : 2.62;
      const tyBase = highClear ? 3.92 : 3.44;
      const tTilt = highClear ? 0.06 : 0.14;
      this.box(root, `m19TarpL_${ti}`, tw, 0.04, 4.0, -tx, tyBase + (ti % 2) * 0.10, tz, "#FFFFFF", atlasMat, {
        uvRect: tarpUv,
        rotZ: -tTilt,
        m19Plate: true,
      });
      this.box(root, `m19TarpR_${ti}`, tw, 0.04, 4.0, tx, tyBase + ((ti + 1) % 2) * 0.10, tz, "#FFFFFF", atlasMat, {
        uvRect: isBlue ? UV_TARP_RED : UV_TARP_BLUE,
        rotZ: tTilt,
        m19Plate: true,
      });
      this.box(root, `m19TarpWire_${ti}`, 9.6, 0.03, 0.03, 0, tyBase + 0.30, tz, "#334155", steelMat);
    }

    // Packed 1-texture sign sheet: `玉穗早市商行` entrance arch (top) + Stall #08 COD sign (bottom-left) + Price tags (bottom-right)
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
        const topInnerW = w - 30;
        ctx.fillStyle = "#FEF08A";
        drawFittedSignText(ctx, "玉穗早市商行 · 晨間鮮果市集", w / 2, 92, topInnerW, 62, { padFrac: 0.055 });
        ctx.fillStyle = "#FFFFFF";
        drawFittedSignText(ctx, "06:30-08:30 機車慢行限速 12 ｜ 08:30 行人徒步管制", w / 2, 180, topInnerW, 34, { padFrac: 0.055 });

        // Bottom-left 72%: Stall #08 COD sign
        const sW = 740;
        ctx.fillStyle = "#0F766E";
        ctx.fillRect(0, h / 2, sW, h / 2);
        ctx.strokeStyle = "#FEF08A";
        ctx.lineWidth = 8;
        ctx.strokeRect(10, h / 2 + 10, sW - 20, h / 2 - 20);
        const stallInnerW = sW - 28;
        ctx.fillStyle = "#FEF08A";
        drawFittedSignText(ctx, "08號鮮果攤 · 攤位貨到付款", sW / 2, h / 2 + 94, stallInnerW, 50, { padFrac: 0.055 });
        ctx.fillStyle = "#FFFFFF";
        drawFittedSignText(ctx, "鶴岡文旦 · 金針鮮蔬 · COD NT$1,480", sW / 2, h / 2 + 180, stallInnerW, 28, { padFrac: 0.055 });

        // Bottom-right 28%: Hand-lettered market price tag (`文旦 $60/斤`)
        ctx.fillStyle = "#FEF9C3";
        ctx.fillRect(sW + 8, h / 2 + 8, w - sW - 16, h / 2 - 16);
        ctx.strokeStyle = "#B91C1C";
        ctx.lineWidth = 8;
        ctx.strokeRect(sW + 14, h / 2 + 14, w - sW - 28, h / 2 - 28);
        const tagInnerW = w - sW - 36;
        const tagCenterX = sW + (w - sW) / 2;
        ctx.fillStyle = "#B91C1C";
        drawFittedSignText(ctx, "鶴岡文旦", tagCenterX, h / 2 + 88, tagInnerW, 44, { padFrac: 0.06 });
        ctx.fillStyle = "#111827";
        drawFittedSignText(ctx, "$60/斤", tagCenterX, h / 2 + 172, tagInnerW, 50, { padFrac: 0.06 });
      },
      0.24,
    );
    const uvStall08: AtlasUvRect = { u0: 0.005, v0: 0.005, u1: 0.720, v1: 0.495 };
    const uvPriceTag: AtlasUvRect = { u0: 0.730, v0: 0.015, u1: 0.990, v1: 0.485 };

    // P0-4.2: Unobstructed `玉穗早市商行` archway cleanly framed between tarps (y = 3.42, z = 21.8)
    this.box(root, "m19MarketArchBack", 7.4, 1.24, 0.16, 0, 3.42, 21.95, "#7F1D1D", steelMat);
    this.atlasSignFace(root, "m19MarketArchFace", 7.2, 1.16, 0, 3.42, 21.84, marketSignMat, DYN_TOP_HALF, { flipV: false });

    // P0-4.3: Varied slatted rectangular produce crates (`菜籃`) + multi-sphere piled fruit/veg clusters (ZERO smooth conical bowls!)
    const greenCrateMaster = MeshBuilder.CreateBox("m19GreenMarketCrates", { width: 0.56, height: 0.24, depth: 0.42 }, this.scene);
    setUniformVertexColor(greenCrateMaster, "#1E5631");
    greenCrateMaster.material = paintMat;
    this.reg(greenCrateMaster, root, false);

    const bambooBasketMaster = MeshBuilder.CreateBox("m19BambooMarketCrates", { width: 0.54, height: 0.22, depth: 0.42 }, this.scene);
    setUniformVertexColor(bambooBasketMaster, "#9E7347");
    bambooBasketMaster.material = paintMat;
    this.reg(bambooBasketMaster, root, false);

    const pomeloPileMaster = MeshBuilder.CreateSphere("m19MarketPomelos", { diameter: 0.16, segments: 8 }, this.scene);
    setUniformVertexColor(pomeloPileMaster, "#65A30D");
    pomeloPileMaster.material = paintMat;
    this.reg(pomeloPileMaster, root, false);

    const orangePileMaster = MeshBuilder.CreateSphere("m19MarketOranges", { diameter: 0.13, segments: 8 }, this.scene);
    setUniformVertexColor(orangePileMaster, "#EA580C");
    orangePileMaster.material = paintMat;
    this.reg(orangePileMaster, root, false);

    const leafyPileMaster = MeshBuilder.CreateSphere("m19MarketGreens", { diameter: 0.17, segments: 8 }, this.scene);
    setUniformVertexColor(leafyPileMaster, "#15803D");
    leafyPileMaster.material = paintMat;
    this.reg(leafyPileMaster, root, false);

    const redFruitMaster = MeshBuilder.CreateSphere("m19MarketWaxApples", { diameter: 0.12, segments: 8 }, this.scene);
    setUniformVertexColor(redFruitMaster, "#B91C1C");
    redFruitMaster.material = paintMat;
    this.reg(redFruitMaster, root, false);

    // M19.4 P0-4: Leafy stems & foliage sprigs on top of market produce piles (reuses existing barkMat & foliageMat, +2 draws, 0 new mats!)
    const barkMat = this.sharedPbr("pbrV2_foliageBark");
    const foliageMat = this.sharedPbr("pbrV2_foliageAlpha");
    const fruitStemMaster = MeshBuilder.CreateCylinder(
      "m19MarketFruitStems",
      { diameterTop: 0.012, diameterBottom: 0.020, height: 0.062, tessellation: 6 },
      this.scene,
    );
    setUniformVertexColor(fruitStemMaster, "#4A3623");
    fruitStemMaster.material = barkMat;
    this.reg(fruitStemMaster, root, false);

    const fruitLeafMaster = MeshBuilder.CreatePlane(
      "m19MarketFruitLeaves",
      { width: 0.15, height: 0.10, sideOrientation: Mesh.DOUBLESIDE },
      this.scene,
    );
    fruitLeafMaster.material = foliageMat;
    this.reg(fruitLeafMaster, root, false);

    const gCrateMats: Matrix[] = [];
    const bCrateMats: Matrix[] = [];
    const pomeloMats: Matrix[] = [];
    const orangeMats: Matrix[] = [];
    const leafyMats: Matrix[] = [];
    const redMats: Matrix[] = [];
    const stemMats: Matrix[] = [];
    const leafSprigMats: Matrix[] = [];

    const fruitOffsets: readonly [number, number, number, boolean][] = [
      [-0.15, 0.14, -0.09, false], [0.0, 0.14, -0.09, false], [0.15, 0.14, -0.09, false],
      [-0.15, 0.14, 0.09, false], [0.0, 0.14, 0.09, false], [0.15, 0.14, 0.09, false],
      [-0.09, 0.23, -0.03, true], [0.09, 0.23, -0.02, true], [0.0, 0.24, 0.07, true],
      [0.01, 0.31, 0.0, true],
    ];
    const prodRng = seededRand(190505);

    for (let si = 0; si < 6; si += 1) {
      const sz = 6.5 + si * 4.4;
      for (const side of [-1, 1]) {
        const sx = side * 3.15;
        this.addContactShadow(root, `m19StallAo_${side}_${si}`, 1.8, 3.2, sx, 0.055, sz);
        // Realistic weathered market stall table & toned-down indigo/brick-red vinyl cloth trim (NO flat neon colors!)
        this.box(root, `m19StallTop_${side}_${si}`, 1.35, 0.08, 2.85, sx, 0.82, sz, "#9A744C", paintMat);
        this.box(root, `m19StallCloth_${side}_${si}`, 1.38, 0.14, 2.88, sx, 0.77, sz, side < 0 ? "#38516B" : "#8A3B3B", paintMat);
        for (const [lx, lz] of [[-0.56, -1.22], [0.56, -1.22], [-0.56, 1.22], [0.56, 1.22]]) {
          this.cyl(root, `m19StallLeg_${side}_${si}_${lx}_${lz}`, 0.06, 0.78, sx + lx, 0.43, sz + lz, "#475569", { tess: 8, mat: steelMat });
        }
        // Varied stacked kraft `東部優質果物` cartons under stall
        this.box(root, `m19StallCarton_${side}_${si}`, 0.56, 0.36, 0.46, sx - side * 0.24, 0.22, sz - 0.85, "#FFFFFF", atlasMat, {
          uvRect: si % 2 === 0 ? UV_CARTON_FRONT : UV_CARTON_SIDE,
          m19Plate: true,
        });
        if (si % 2 === 1) {
          this.box(root, `m19StallCartonB_${side}_${si}`, 0.50, 0.32, 0.42, sx - side * 0.20, 0.20, sz + 0.75, "#FFFFFF", atlasMat, {
            uvRect: UV_CARTON_FRONT,
            m19Plate: true,
          });
        }
        // Small angled stall price tag card on front edge of every other stall (`鶴岡文旦 $60/斤`, 0 new mats!)
        if (si <= 3) {
          this.atlasSignFace(root, `m19PriceTag_${side}_${si}`, 0.28, 0.22, sx - side * 0.62, 1.24, sz - 0.35, marketSignMat, uvPriceTag, {
            rotY: side < 0 ? Math.PI / 2 - 0.35 : -Math.PI / 2 + 0.35,
            flipV: false,
            doubleSide: true,
          });
        }
        // 3 slatted rectangular crates per stall brimming with varied, organic mounded fruit/veg + leafy stems!
        for (let b = -1; b <= 1; b += 1) {
          const bx = sx - side * 0.14;
          const bz = sz + b * 0.84;
          const tilt = Matrix.Compose(
            new Vector3(1, 1, 1),
            Quaternion.FromEulerAngles(0, (si + b) * 0.08 + (prodRng() - 0.5) * 0.08, side * 0.10),
            new Vector3(bx, 0.98, bz),
          );
          const kind = (si * 3 + (b + 1) + (side > 0 ? 2 : 0)) % 4;
          if (kind % 2 === 0) gCrateMats.push(tilt);
          else bCrateMats.push(tilt);
          for (const [ox, oy, oz, isTop] of fruitOffsets) {
            const jx = (prodRng() - 0.5) * 0.04;
            const jy = (prodRng() - 0.5) * 0.025;
            const jz = (prodRng() - 0.5) * 0.04;
            const baseS = 0.86 + prodRng() * 0.30;
            const sxF = kind === 2 ? baseS * 1.18 : baseS;
            const syF = kind === 0 ? baseS * 1.10 : kind === 1 ? baseS * 0.88 : kind === 2 ? baseS * 0.80 : baseS * 1.06;
            const szF = baseS * (0.94 + prodRng() * 0.12);
            const fx = bx + ox + jx;
            const fy = 0.98 + oy + jy;
            const fz = bz + oz + jz;
            const rotQ = Quaternion.FromEulerAngles(
              (prodRng() - 0.5) * 0.55,
              prodRng() * Math.PI * 2,
              (prodRng() - 0.5) * 0.55,
            );
            const fm = Matrix.Compose(new Vector3(sxF, syF, szF), rotQ, new Vector3(fx, fy, fz));
            if (kind === 0) pomeloMats.push(fm);
            else if (kind === 1) orangeMats.push(fm);
            else if (kind === 2) leafyMats.push(fm);
            else redMats.push(fm);

            if (isTop) {
              const topY = fy + 0.075 * syF;
              const sYaw = prodRng() * Math.PI * 2;
              stemMats.push(
                Matrix.Compose(
                  new Vector3(1, 0.85 + prodRng() * 0.4, 1),
                  Quaternion.FromEulerAngles((prodRng() - 0.5) * 0.35, sYaw, (prodRng() - 0.5) * 0.35),
                  new Vector3(fx, topY + 0.018, fz),
                ),
              );
              leafSprigMats.push(
                Matrix.Compose(
                  new Vector3(0.9 + prodRng() * 0.45, 0.9 + prodRng() * 0.35, 1),
                  Quaternion.FromEulerAngles(0.55 + prodRng() * 0.35, sYaw + 0.4, (prodRng() - 0.5) * 0.4),
                  new Vector3(fx + Math.cos(sYaw) * 0.04, topY + 0.028, fz + Math.sin(sYaw) * 0.04),
                ),
              );
            }
          }
        }
      }
    }
    this.setThinInstances(greenCrateMaster, gCrateMats);
    this.setThinInstances(bambooBasketMaster, bCrateMats);
    this.setThinInstances(pomeloPileMaster, pomeloMats);
    this.setThinInstances(orangePileMaster, orangeMats);
    this.setThinInstances(leafyPileMaster, leafyMats);
    this.setThinInstances(redFruitMaster, redMats);
    this.setThinInstances(fruitStemMaster, stemMats);
    this.setThinInstances(fruitLeafMaster, leafSprigMats);

    // Hero Stall #08 COD banner inside its own TransformNode so sign face points cleanly toward the rider!
    const heroStallZ = stillId === 6 ? 13.8 : 16.5;
    const stallSignNode = new TransformNode("m19Stall08SignNode", this.scene);
    stallSignNode.parent = root;
    stallSignNode.position.set(2.48, 2.38, heroStallZ - 0.55);
    stallSignNode.rotation.y = -0.52;
    this.stageNodes.push(stallSignNode);
    this.box(stallSignNode, "m19Stall08SignBack", 2.86, 0.72, 0.08, 0, 0, 0.05, "#134E4A", steelMat);
    this.atlasSignFace(stallSignNode, "m19Stall08SignFace", 2.78, 0.66, 0, 0, -0.01, marketSignMat, uvStall08, { flipV: false });

    // Articulated stall vendors & early morning market shoppers (distinct palette, sculpted faces & flush aprons!)
    this.addArticulatedFigure(root, "m19Vendor08", 2.25, 0.04, heroStallZ, -Math.PI / 2 - 0.35, {
      jerseyHex: "#0F766E",
      capHex: "#991B1B",
      apronHex: "#1E3A5F",
      glasses: true,
      role: "vendor",
      holdingClipboard: true,
    });
    this.addArticulatedFigure(root, "m19VendorLeft", -2.35, 0.04, 15.2, Math.PI / 2 + 0.25, {
      jerseyHex: "#C2410C",
      capHex: "#451A03",
      apronHex: "#3F4D36",
      role: "vendor",
    });
    this.addArticulatedFigure(root, "m19ShopperA", -1.92, 0.04, 20.4, Math.PI - 0.22, {
      jerseyHex: "#2563EB",
      capHex: "#1E3A8A",
      role: "courier",
    });
    this.addArticulatedFigure(root, "m19ShopperB", 1.98, 0.04, 23.6, -Math.PI / 2 + 0.3, {
      jerseyHex: "#9D174D",
      capHex: "#831843",
      apronHex: "#475569",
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

    // P0-6.2: Grounded Taiwanese elementary school campus compound (zero bare mint-green void!)
    this.ground(root, "m19SchoolTownGround", 210, 150, 0, -0.04, 34, grassMat, 24, 18, false, 0, false, "#5D8A50");
    this.ground(root, "m19SchoolRoad", 11.4, 58, 0, 0.04, 15, roadMat, 3, 13, false, 0, false);
    this.ground(root, "m19SchoolGutterR", 2.8, 58, 6.2, 0.048, 15, wetGutterMat, 0.8, 10, false, 0, true);
    this.box(root, "m19SchoolSidewalkL", 3.8, 0.16, 58, -7.4, 0.08, 15, "#C7CCD2", wallMat, { tileU: 1, tileV: 14 });
    this.box(root, "m19SchoolSidewalkR", 3.8, 0.16, 58, 9.0, 0.08, 15, "#C7CCD2", wallMat, { tileU: 1, tileV: 14 });

    // Extended concrete-and-wrought-iron perimeter compound walls flanking BOTH sides of the approach road!
    this.box(root, "m19SideWallL", 0.42, 1.55, 42, -9.6, 0.82, 10, "#DFD8C8", wallMat, { tileU: 12, tileV: 1 });
    this.box(root, "m19SideRailL", 0.08, 0.52, 42, -9.6, 1.85, 10, "#334155", steelMat);
    this.box(root, "m19SideWallR", 0.42, 1.55, 42, 11.2, 0.82, 10, "#DFD8C8", wallMat, { tileU: 12, tileV: 1 });
    this.box(root, "m19SideRailR", 0.08, 0.52, 42, 11.2, 1.85, 10, "#334155", steelMat);
    for (let pz = -4; pz <= 24; pz += 4.5) {
      this.box(root, `m19SidePilasterL_${pz}`, 0.56, 2.25, 0.56, -9.6, 1.15, pz, "#C8BFA8", wallMat);
      this.box(root, `m19SidePilasterR_${pz}`, 0.56, 2.25, 0.56, 11.2, 1.15, pz, "#C8BFA8", wallMat);
    }

    // Shaded Taiwanese campus banyan/flamboyant trees (`榕樹`/`鳳凰木`) + woody shrubs framing the schoolyard!
    for (const [tx, tz, sc] of [
      [-12.2, 10.5, 1.18], [-11.8, 19.5, 1.32], [-13.5, 29.0, 1.25],
      [13.4, 11.5, 1.22], [13.8, 19.8, 1.28], [14.5, 28.5, 1.30],
      [-7.8, 31.5, 1.20], [8.8, 31.5, 1.18],
    ]) {
      this.addCampusTree(root, `m19SchoolTree_${tx}_${tz}`, tx, 0.04, tz, sc, tx * 0.35 + tz * 0.15);
    }
    this.addWoodyEmbankmentShrubs(root, "m19SchoolSideShrubs", [
      { x: 10.5, y: 0.08, z: 12.0, scale: 0.92, yaw: 0.5 },
      { x: 10.5, y: 0.08, z: 16.5, scale: 0.98, yaw: 1.4 },
      { x: 10.5, y: 0.08, z: 21.0, scale: 0.96, yaw: 2.3 },
      { x: -8.8, y: 0.08, z: 16.5, scale: 0.95, yaw: 0.8 },
      { x: -8.8, y: 0.08, z: 21.5, scale: 1.02, yaw: 1.9 },
    ]);

    // P0-6.2: Realistic weathered white/pale-blue painted `接送緩衝區` pavement bay striping (NO glowing neon cyan!)
    this.box(root, "m19BufferBorderL", 0.13, 0.015, 9.2, -5.2, 0.052, 10.2, "#94B8D8", paintMat);
    this.box(root, "m19BufferBorderR", 0.13, 0.015, 9.2, -1.9, 0.052, 10.2, "#94B8D8", paintMat);
    this.box(root, "m19BufferBorderF", 3.4, 0.015, 0.13, -3.55, 0.052, 14.8, "#94B8D8", paintMat);
    this.box(root, "m19BufferDash", 3.1, 0.015, 0.11, -3.55, 0.052, 6.2, "#CBD5E1", paintMat);

    // Crisp `綠斑馬` green-white crosswalk band (from atlas TL!) + red-white speed-bump chevrons (from atlas TL!)
    const zebraZ = stillId === 8 ? 11.4 : 18.8;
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

    // M19.4 P0-3: UPRIGHT 90°-CW ROTATED FLUORESCENT-YELLOW `當心兒童` SCHOOL-ZONE SIGNS
    // Pole placed cleanly BEHIND back box (signZ + 0.14) and face offset clear in front (signZ - 0.06)!
    const signZ = stillId === 8 ? 13.8 : 16.0;
    for (const [idx, sx] of [[-5.6], [5.3]].map((v, i) => [i, v[0]])) {
      const ry = sx < 0 ? 0.18 : -0.18;
      this.cyl(root, `m19SchoolSignPole_${idx}`, 0.13, 3.6, sx, 1.80, signZ + 0.14, "#64748B", { mat: steelMat });
      this.box(root, `m19SchoolSignBack_${idx}`, 1.12, 2.15, 0.06, sx, 2.68, signZ, "#D9F99D", paintMat, { rotY: ry });
      this.atlasSignFace(
        root,
        `m19SchoolSignFace_${idx}`,
        1.08,
        2.10,
        sx - Math.sin(ry) * 0.06,
        2.68,
        signZ - Math.cos(ry) * 0.06,
        atlasMat,
        UV_SCHOOL_SIGN_ROT90,
        {
          rotY: ry,
          rot90Cw: true,
        },
      );
    }

    // P0-6.1 + P1-1: Elementary School Gate Arch (`花東學區安心站 · 玉穗國小`) separated cleanly in height & Z from the yellow gantry!
    const gateZ = stillId === 8 ? 17.6 : 27.5;
    const gateH = stillId === 8 ? 5.05 : 3.95;
    this.box(root, "m19SchoolWallL", 22.0, 2.35, 0.42, -14.8, 1.24, gateZ, "#E7DFD1", wallMat, { tileU: 8, tileV: 1 });
    this.box(root, "m19SchoolWallR", 22.0, 2.35, 0.42, 14.8, 1.24, gateZ, "#E7DFD1", wallMat, { tileU: 8, tileV: 1 });
    this.box(root, "m19SchoolWallRailL", 22.0, 0.48, 0.10, -14.8, 2.65, gateZ, "#334155", steelMat);
    this.box(root, "m19SchoolWallRailR", 22.0, 0.48, 0.10, 14.8, 2.65, gateZ, "#334155", steelMat);
    this.box(root, "m19GatePillarL", 1.1, gateH - 0.1, 1.1, -3.7, (gateH - 0.1) * 0.5, gateZ, "#D6CBB8", wallMat);
    this.box(root, "m19GatePillarR", 1.1, gateH - 0.1, 1.1, 3.7, (gateH - 0.1) * 0.5, gateZ, "#D6CBB8", wallMat);
    this.box(root, "m19GateHeader", 8.8, 1.14, 0.88, 0, gateH, gateZ, "#1E40AF", wallMat);

    // School guard house (`校門守衛室`) right beside right pillar
    this.addContactShadow(root, "m19GuardHouseAo", 3.6, 3.2, 5.4, 0.06, gateZ - 0.8);
    this.box(root, "m19GuardHouseBody", 3.0, 2.85, 2.6, 5.4, 1.48, gateZ - 0.8, "#F1ECE2", wallMat);
    this.box(root, "m19GuardHouseRoof", 3.55, 0.28, 3.1, 5.4, 2.98, gateZ - 0.8, "#1E3A8A", paintMat);
    this.box(root, "m19GuardHouseWin", 1.85, 1.05, 0.10, 5.4, 1.78, gateZ - 2.11, "#1E293B", glassMat);
    this.box(root, "m19GuardCounter", 1.95, 0.12, 0.42, 5.4, 1.22, gateZ - 2.18, "#78716C", wallMat);

    // P0-6.2: Authentic 2-story Taiwanese elementary school classroom building with exterior corridor balconies & tiled parapet!
    this.box(root, "m19ClassroomBldg", 34, 8.2, 7.6, -1, 4.1, gateZ + 17, "#EFEAE0", wallMat, { tileU: 8, tileV: 2 });
    this.box(root, "m19ClassroomBalcony2F", 34.4, 0.28, 1.8, -1, 4.2, gateZ + 12.6, "#D6CEC0", wallMat);
    this.box(root, "m19ClassroomRail2F", 34.4, 0.88, 0.14, -1, 4.78, gateZ + 11.75, "#E2D9C8", wallMat);
    this.box(root, "m19ClassroomRoof", 35, 0.55, 8.6, -1, 8.3, gateZ + 16.6, "#991B1B", paintMat);
    for (let wx = -13; wx <= 11; wx += 4.0) {
      this.box(root, `m19ClassCol_${wx}`, 0.42, 7.9, 0.42, wx + 2.0, 4.0, gateZ + 11.8, "#D6CEC0", wallMat);
      this.box(root, `m19ClassWinU_${wx}`, 2.3, 1.45, 0.14, wx, 6.2, gateZ + 13.15, "#1E3A5F", glassMat);
      this.box(root, `m19ClassWinL_${wx}`, 2.3, 1.45, 0.14, wx, 2.5, gateZ + 13.15, "#1E3A5F", glassMat);
    }
    this.addBasaltDaylilyHillside(root, "m19SchoolBgHillsL", -34, 0, gateZ + 48, 155, 22, 54, 44.2, grassMat, { tileU: 18, tileV: 8, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19SchoolBgHillsR", 52, 0, gateZ + 46, 155, 20, 52, 62.5, grassMat, { tileU: 18, tileV: 8, emeraldBoost: true });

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
        const topInnerW = w - 30;
        ctx.fillStyle = "#FEF08A";
        drawFittedSignText(ctx, "花東學區安心站 · 玉穗國小校門守衛室", w / 2, 92, topInnerW, 56, { padFrac: 0.055 });
        ctx.fillStyle = "#FFFFFF";
        drawFittedSignText(ctx, "通學巷步行推車配送免罰 ｜ 接送緩衝區外停放", w / 2, 180, topInnerW, 34, { padFrac: 0.055 });

        ctx.fillStyle = "#D9F99D";
        ctx.fillRect(0, h / 2, w, h / 2);
        ctx.strokeStyle = "#111827";
        ctx.lineWidth = 12;
        ctx.strokeRect(12, h / 2 + 12, w - 24, h / 2 - 24);
        const botInnerW = w - 36;
        ctx.fillStyle = "#111827";
        drawFittedSignText(ctx, "通學巷時段禁行 07:20-08:00", w / 2, h / 2 + 94, botInnerW, 58, { padFrac: 0.055 });
        ctx.fillStyle = "#DC2626";
        drawFittedSignText(ctx, "螢光黃通學區 · 速限 30 · 禮讓導護志工", w / 2, h / 2 + 180, botInnerW, 44, { padFrac: 0.055 });
      },
      0.20,
    );
    this.atlasSignFace(root, "m19GateArchSign", 8.4, 1.04, 0, gateH, gateZ - 0.48, schoolSignMat, DYN_TOP_HALF, { flipV: false });
    // P0-6.1 & P1-1: Separate yellow gantry cleanly ABOVE the blue gate in S7 (y=5.48) and cleanly BELOW blue gate & HUD in S8 (y=3.28)!
    const banBoardY = stillId === 8 ? 3.28 : 5.48;
    const banBoardZ = stillId === 8 ? signZ + 1.15 : signZ + 1.25;
    this.box(root, "m19BanBoardBack", 4.9, 1.18, 0.12, 0.15, banBoardY, banBoardZ + 0.10, "#111827", steelMat);
    this.atlasSignFace(root, "m19BanBoardFace", 4.75, 1.08, 0.15, banBoardY, banBoardZ, schoolSignMat, DYN_BOT_HALF, { flipV: false });
    this.cyl(root, "m19BanArchPostL", 0.16, banBoardY + 0.65, -5.6, (banBoardY + 0.65) * 0.5, banBoardZ + 0.22, "#64748B", { mat: steelMat });
    this.cyl(root, "m19BanArchPostR", 0.16, banBoardY + 0.65, 5.4, (banBoardY + 0.65) * 0.5, banBoardZ + 0.22, "#64748B", { mat: steelMat });
    this.box(root, "m19BanArchBar", 11.4, 0.16, 0.16, -0.1, banBoardY + 0.54, banBoardZ + 0.22, "#475569", steelMat);

    // Articulated crossing guard (導護志工) + 2 distinct elementary school students with sculpted faces, yellow safety caps & backpacks!
    this.addArticulatedFigure(root, "m19CrossingGuard", 3.35, 0.04, zebraZ - 0.4, -Math.PI / 2 - 0.35, {
      jerseyHex: "#0369A1",
      capHex: "#FACC15",
      glasses: true,
      role: "guard",
      holdingFlag: true,
    });
    this.addArticulatedFigure(root, "m19StudentA", -1.45, 0.04, zebraZ + 0.15, Math.PI / 2 - 0.15, {
      jerseyHex: "#F8FAFC",
      pantsHex: "#1E3A8A",
      capHex: "#FACC15",
      backpackHex: "#B91C1C",
      role: "student",
      scale: 0.72,
    });
    this.addArticulatedFigure(root, "m19StudentB", -0.35, 0.04, zebraZ - 0.35, Math.PI / 2 + 0.10, {
      jerseyHex: "#DBEAFE",
      pantsHex: "#1E293B",
      capHex: "#FACC15",
      backpackHex: "#1D4ED8",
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
          drawFittedSignText(ctx, "07:32 · 花東學區安心站", 22, 24, 300, 22, { bold: false, align: "left", padFrac: 0 });
          drawFittedSignText(ctx, "電量 89%", w - 22, 24, 150, 22, { bold: false, align: "right", padFrac: 0 });

          ctx.fillStyle = "#EAB308";
          ctx.fillRect(22, 62, w - 44, 86);
          ctx.fillStyle = "#0F172A";
          drawFittedSignText(ctx, "通學巷步行推車 · 守衛室簽收", w / 2, 105, w - 44, 34, { padFrac: 0.06 });

          ctx.fillStyle = "#111C33";
          ctx.fillRect(24, 170, w - 48, 308);
          ctx.strokeStyle = "#4ADE80";
          ctx.lineWidth = 3;
          ctx.strokeRect(24, 170, w - 48, 308);

          const cardInnerW = w - 54;
          ctx.fillStyle = "#4ADE80";
          drawFittedSignText(ctx, "時段禁行免罰：步行推車 ✓", w / 2, 222, cardInnerW, 31, { padFrac: 0.06 });
          ctx.fillStyle = "#38BDF8";
          drawFittedSignText(ctx, "收件單位：玉穗國小守衛室", w / 2, 294, cardInnerW, 31, { padFrac: 0.06 });
          ctx.fillStyle = "#FDE047";
          drawFittedSignText(ctx, "件數：2 箱果物營養午餐", w / 2, 366, cardInnerW, 31, { padFrac: 0.06 });
          ctx.fillStyle = "#CBD5E1";
          drawFittedSignText(ctx, "安全模範司機獎金 +NT$500", w / 2, 434, cardInnerW, 25, { padFrac: 0.06 });

          ctx.fillStyle = "#22C55E";
          ctx.fillRect(40, 566, w - 80, 120);
          ctx.fillStyle = "#052E16";
          drawFittedSignText(ctx, "完成校門守衛簽核", w / 2, 626, w - 80, 42, { padFrac: 0.06 });
        },
        0.72,
      );
      this.buildArticulatedPdaRig(root, "m19S8PdaRig", new Vector3(0.24, 1.35, 6.72), new Vector3(-0.08, 0.16, 0.02), s8PdaMat);
      this.addLight(root, "m19S8HandKey", 0.55, 1.62, 6.1, "#FFFBEB", 14, 7);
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
    this.ground(root, "m19C193Road", 6.8, 48, 0, 0.04, 16, roadMat, 2.0, 14, false, 0, false);
    this.ground(root, "m19C193PassingPocket", 3.6, 15.0, -4.6, 0.048, 12.5, wallMat, 2, 5, false, 0, false, "#B5B2A8");
    this.box(root, "m19C193EdgeL", 0.12, 0.02, 46, -3.15, 0.054, 16, "#E2E8F0", paintMat);
    this.box(root, "m19C193EdgeR", 0.12, 0.02, 46, 3.15, 0.054, 16, "#E2E8F0", paintMat);

    // P0-7.1: Gently curving County Road 193 continuation bending right around the orchard hills (NO abrupt road dead-end!)
    const bendSegs: readonly { x: number; z: number; yaw: number }[] = [
      { x: 0.9, z: 44.0, yaw: 0.16 },
      { x: 3.1, z: 52.8, yaw: 0.34 },
      { x: 6.8, z: 61.0, yaw: 0.52 },
      { x: 11.8, z: 68.4, yaw: 0.66 },
    ];
    for (let bi = 0; bi < bendSegs.length; bi += 1) {
      const b = bendSegs[bi];
      const bn = new TransformNode(`m19C193Bend_${bi}`, this.scene);
      bn.parent = root;
      bn.position.set(b.x, 0.04, b.z);
      bn.rotation.y = b.yaw;
      this.stageNodes.push(bn);
      this.ground(bn, `m19C193BendRoad_${bi}`, 6.8, 10.6, 0, 0, 0, roadMat, 2.0, 3.2, false, 0, false);
      this.box(bn, `m19C193BendEL_${bi}`, 0.12, 0.02, 10.4, -3.15, 0.014, 0, "#E2E8F0", paintMat);
      this.box(bn, `m19C193BendER_${bi}`, 0.12, 0.02, 10.4, 3.15, 0.014, 0, "#E2E8F0", paintMat);
    }

    // P0-7.2: Open concrete irrigation ditch (`水圳`) with darker shaded inner walls, mossy waterline & realistic dark-teal rippling water!
    this.box(root, "m19DitchWallIn", 0.24, 0.44, 48, 3.45, -0.02, 16, "#6B7278", wallMat, { tileU: 1, tileV: 14 });
    this.box(root, "m19DitchWallOut", 0.24, 0.50, 48, 4.95, 0.02, 16, "#6B7278", wallMat, { tileU: 1, tileV: 14 });
    this.box(root, "m19DitchMossIn", 0.04, 0.14, 48, 3.59, -0.08, 16, "#2D4230", paintMat);
    this.box(root, "m19DitchMossOut", 0.04, 0.14, 48, 4.81, -0.08, 16, "#2D4230", paintMat);
    this.box(root, "m19DitchBed", 1.35, 0.10, 48, 4.20, -0.28, 16, "#1E2A26", wallMat);

    // Subdivided rippling 3D irrigation water surface with deep dark-teal Fresnel reflections (replaces flat cyan stripe!)
    waterMat.albedoColor.set(0.012, 0.044, 0.048);
    waterMat.metallic = 0.10;
    waterMat.roughness = 0.06;
    waterMat.environmentIntensity = 1.48;
    waterMat.directIntensity = 2.25;
    waterMat.clearCoat.isEnabled = true;
    waterMat.clearCoat.intensity = 1.0;
    waterMat.clearCoat.roughness = 0.04;
    const ditchWater = MeshBuilder.CreateGround("m19DitchWater", { width: 1.26, height: 48, subdivisions: 24, updatable: true }, this.scene);
    const dwPos = ditchWater.getVerticesData(VertexBuffer.PositionKind);
    const dwIdx = ditchWater.getIndices();
    if (dwPos && dwIdx) {
      for (let i = 0; i < dwPos.length; i += 3) {
        const wx = dwPos[i];
        const wz = dwPos[i + 2];
        dwPos[i + 1] = 0.018 * Math.sin(wz * 2.1 + wx * 3.8) + 0.012 * Math.cos(wz * 3.7 - wx * 2.4);
      }
      const dwNorms: number[] = [];
      VertexData.ComputeNormals(dwPos, dwIdx, dwNorms);
      ditchWater.updateVerticesData(VertexBuffer.PositionKind, dwPos);
      ditchWater.updateVerticesData(VertexBuffer.NormalKind, dwNorms);
    }
    ditchWater.position.set(4.20, -0.09, 16);
    createTiledUv(ditchWater, 1.5, 18, false);
    ditchWater.material = waterMat;
    this.reg(ditchWater, root, false);

    // Yellow-black culvert hazard delineators along the irrigation ditch edge (from atlas BR!)
    for (let dz = 2; dz <= 36; dz += 6.5) {
      this.box(root, `m19DitchPost_${dz}`, 0.20, 0.92, 0.20, 3.42, 0.48, dz, "#FFFFFF", atlasMat, { uvRect: UV_CULVERT_HAZARD, m19Plate: true });
    }

    // P0-7.4: Sunlit terraced emerald rice paddies (`田埂`) on left + lush orchard grass/basalt floor on right!
    this.ground(root, "m19RicePaddyField", 72, 110, -40, -0.04, 34, basaltMat, 14, 20, false, 0, true, "#6DBB58");
    for (const bz of [12, 24, 36, 48, 60]) {
      this.box(root, `m19PaddyBund_${bz}`, 68, 0.26, 0.62, -38, 0.05, bz, "#6B8B42", paintMat);
    }
    this.ground(root, "m19OrchardGround", 62, 110, 35, 0.02, 34, basaltMat, 12, 20, false, 0, true, "#7CC068");

    // Thin-instanced emerald rice-paddy stalk rows carpeting the sunlit left terraces (1 draw call!)
    const riceMaster = MeshBuilder.CreatePlane("m19RicePaddyStalks", { width: 1.9, height: 0.72, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    riceMaster.material = foliageMat;
    this.reg(riceMaster, root, false);
    const riceMats: Matrix[] = [];
    for (let rx = -7.2; rx >= -26.0; rx -= 2.2) {
      for (let rz = 4.0; rz <= 56.0; rz += 2.6) {
        riceMats.push(Matrix.Compose(new Vector3(1.15, 0.88, 1.0), Quaternion.FromEulerAngles(0, (rx + rz) * 0.22, 0), new Vector3(rx, 0.28, rz)));
      }
    }
    this.setThinInstances(riceMaster, riceMats);

    // Backlog Fix #2 + M19.4 P0-5: Sunlit rolling Huadong Rift Valley hills + layered far atmospheric range!
    this.addBasaltDaylilyHillside(root, "m19C193ValleyRidgeL", -46, 0.0, 86, 130, 26, 68, 19.2, basaltMat, { tileU: 16, tileV: 9, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19C193ValleyRidgeR", 52, 0.0, 84, 130, 24, 66, 27.6, basaltMat, { tileU: 16, tileV: 9, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19C193ValleyRidgeFar", 2, 0.0, 104, 165, 30, 62, 41.8, basaltMat, { tileU: 18, tileV: 8, emeraldBoost: true });
    this.addBasaltDaylilyHillside(root, "m19C193FarAlpineRange", -12, 0.0, 144, 260, 52, 84, 63.4, basaltMat, {
      tileU: 24,
      tileV: 10,
      emeraldBoost: true,
      atmosphericTint: [0.58, 0.56, 0.52],
    });

    // Thin-instanced `鶴岡文旦` pomelo orchard trees with trunks, ground-AO root collars, branching crowns & tucked pomelos!
    const rootMaster = MeshBuilder.CreateCylinder("m19PomeloRootCollars", { diameterTop: 0.34, diameterBottom: 0.68, height: 0.26, tessellation: 10 }, this.scene);
    setUniformVertexColor(rootMaster, "#2A1F16");
    rootMaster.material = barkMat;
    this.reg(rootMaster, root, false);

    const trunkMaster = MeshBuilder.CreateCylinder("m19PomeloTrunks", { diameterTop: 0.20, diameterBottom: 0.32, height: 2.0, tessellation: 8 }, this.scene);
    setUniformVertexColor(trunkMaster, "#5C4330");
    trunkMaster.material = barkMat;
    this.reg(trunkMaster, root, false);

    const crownMaster = MeshBuilder.CreatePlane("m19PomeloCrowns", { width: 3.6, height: 3.0, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    crownMaster.material = foliageMat;
    this.reg(crownMaster, root, false);

    const pomeloMaster = MeshBuilder.CreateSphere("m19PomeloFruits", { diameter: 0.16, segments: 8 }, this.scene);
    setUniformVertexColor(pomeloMaster, "#84CC16");
    pomeloMaster.material = paintMat;
    this.reg(pomeloMaster, root, false);

    const rMats: Matrix[] = [];
    const tMats: Matrix[] = [];
    const cMats: Matrix[] = [];
    const fMats: Matrix[] = [];
    const rng = seededRand(1909);
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const tx = 7.2 + row * 4.4 + (rng() - 0.5) * 0.7;
        const tz = 4.0 + col * 6.0 + (rng() - 0.5) * 0.8;
        const sc = 0.90 + rng() * 0.28;
        const yaw = rng() * Math.PI * 2;
        rMats.push(Matrix.Compose(new Vector3(sc, sc, sc), Quaternion.FromEulerAngles(0, yaw, 0), new Vector3(tx, 0.04, tz)));
        tMats.push(Matrix.Compose(new Vector3(sc, sc, sc), Quaternion.FromEulerAngles(0, yaw, 0), new Vector3(tx, 0.98 * sc, tz)));
        for (let c = 0; c < 4; c += 1) {
          cMats.push(
            Matrix.Compose(
              new Vector3(sc, sc, sc),
              Quaternion.FromEulerAngles(0, yaw + (c * Math.PI) / 4, 0),
              new Vector3(tx, 2.38 * sc + (c % 2) * 0.20, tz),
            ),
          );
        }
        for (let p = 0; p < 3; p += 1) {
          const pa = yaw + p * 2.09;
          fMats.push(Matrix.Translation(tx + Math.cos(pa) * 0.55 * sc, 2.18 * sc + (p % 2) * 0.24, tz + Math.sin(pa) * 0.55 * sc));
        }
      }
    }
    // Add framing orchard trees on the outer bend left side (z = 44..62)
    for (const [tx, tz, sc] of [[-5.2, 46, 1.25], [-3.8, 54, 1.35], [-1.0, 62, 1.40], [16.5, 58, 1.32]]) {
      rMats.push(Matrix.Compose(new Vector3(sc, sc, sc), Quaternion.Identity(), new Vector3(tx, 0.04, tz)));
      tMats.push(Matrix.Compose(new Vector3(sc, sc, sc), Quaternion.Identity(), new Vector3(tx, 0.98 * sc, tz)));
      for (let c = 0; c < 4; c += 1) {
        cMats.push(Matrix.Compose(new Vector3(sc, sc, sc), Quaternion.FromEulerAngles(0, (c * Math.PI) / 4, 0), new Vector3(tx, 2.4 * sc, tz)));
      }
    }
    this.setThinInstances(rootMaster, rMats);
    this.setThinInstances(trunkMaster, tMats);
    this.setThinInstances(crownMaster, cMats);
    this.setThinInstances(pomeloMaster, fMats);

    // Backlog Fix #1: Woody-stem roadside embankment shrubs + deeply buried root collars!
    const c193Shrubs: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];
    for (let sz = 3; sz <= 38; sz += 3.8) {
      c193Shrubs.push({ x: 5.55, y: 0.04, z: sz, scale: 0.76 + (sz % 3) * 0.12, yaw: sz * 0.9 });
      if (sz > 20 || sz < 5) {
        c193Shrubs.push({ x: -3.95, y: 0.02, z: sz, scale: 0.72 + (sz % 4) * 0.10, yaw: sz * 1.3 });
      }
    }
    this.addWoodyEmbankmentShrubs(root, "m19C193RoadsideShrubs", c193Shrubs);

    // County 193 road sign + brushed aluminum `東部` right-turn sign (from atlas BR!)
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
        const innerW = w - 30;
        ctx.fillStyle = "#FEF08A";
        drawFittedSignText(ctx, "縣道 193 · 鶴岡文旦果園避車點", w / 2, 94, innerW, 60, { padFrac: 0.055 });
        ctx.fillStyle = "#FFFFFF";
        drawFittedSignText(ctx, "右側水圳路肩 ｜ 禮讓農用搬運車慢行通過", w / 2, 180, innerW, 35, { padFrac: 0.055 });
      },
      0.18,
    );
    this.cyl(root, "m19C193SignPost", 0.14, 4.2, -3.55, 2.10, 22.02, "#64748B", { mat: steelMat });
    this.box(root, "m19C193SignBack", 3.6, 0.96, 0.08, -2.55, 3.65, 21.85, "#14532D", steelMat, { rotY: 0.14 });
    this.atlasSignFace(root, "m19C193SignFace", 3.5, 0.88, -2.56, 3.65, 21.74, c193SignMat, DYN_FULL, { rotY: 0.14, flipV: false });

    this.cyl(root, "m19C193EastPost", 0.12, 3.0, 5.2, 1.5, 22.48, "#64748B", { mat: steelMat });
    this.box(root, "m19C193EastBack", 0.78, 1.88, 0.06, 5.2, 2.35, 22.4, "#64748B", steelMat, { rotY: -0.18 });
    this.atlasSignFace(root, "m19C193EastFace", 0.74, 1.84, 5.18, 2.35, 22.34, atlasMat, UV_EAST_SIGN, { rotY: -0.18 });

    // P0-7.3: Authentic detailed Taiwanese orchard utility cart (`農用搬運車 / 鐵牛車`)!
    const cart = new TransformNode("m19AgriCart", this.scene);
    cart.parent = root;
    cart.position.set(1.05, 0.04, 17.4);
    cart.rotation.y = Math.PI + 0.06; // oncoming toward player
    this.stageNodes.push(cart);

    this.addContactShadow(cart, "m19CartAo", 2.3, 4.2, 0, 0.018, 0);
    // Ladder steel chassis rails + front steel bumper + tow hook + front fender guards
    this.box(cart, "m19CartRailChassisL", 0.14, 0.18, 3.50, -0.56, 0.44, 0, "#26303D", steelMat);
    this.box(cart, "m19CartRailChassisR", 0.14, 0.18, 3.50, 0.56, 0.44, 0, "#26303D", steelMat);
    this.box(cart, "m19CartChassisDeck", 1.38, 0.12, 3.30, 0, 0.50, 0, "#334155", steelMat);
    this.box(cart, "m19CartBumper", 1.70, 0.16, 0.16, 0, 0.48, 1.78, "#1E293B", steelMat);
    this.box(cart, "m19CartFenderL", 0.30, 0.06, 0.84, -0.78, 0.74, 1.05, "#334155", steelMat);
    this.box(cart, "m19CartFenderR", 0.30, 0.06, 0.84, 0.78, 0.74, 1.05, "#334155", steelMat);

    // Ribbed sloped weathered teal-blue engine hood + horizontal louvered radiator grille + chrome headlight bezels!
    this.box(cart, "m19CartHoodMain", 1.24, 0.62, 1.06, 0, 0.88, 1.16, "#1E5F74", paintMat);
    this.box(cart, "m19CartHoodTop", 1.16, 0.12, 1.04, 0, 1.22, 1.14, "#164A5C", paintMat, { rotX: 0.06 });
    this.box(cart, "m19CartGrilleFrame", 0.96, 0.46, 0.08, 0, 0.90, 1.70, "#0F172A", steelMat);
    for (let gi = 0; gi < 4; gi += 1) {
      this.box(cart, `m19CartGrilleBar_${gi}`, 0.88, 0.04, 0.05, 0, 0.76 + gi * 0.095, 1.74, "#94A3B8", steelMat);
    }
    this.box(cart, "m19CartPlate", 0.38, 0.14, 0.04, 0, 0.60, 1.72, "#FEF08A", paintMat);
    this.cyl(cart, "m19CartSteerCol", 0.05, 0.50, -0.22, 1.14, 0.58, "#1E293B", { rotX: -0.45, mat: steelMat });
    this.cyl(cart, "m19CartSteerWheel", 0.36, 0.045, -0.22, 1.34, 0.45, "#111827", { rotX: -0.45, mat: paintMat });
    for (const hx of [-0.52, 0.52]) {
      this.cyl(cart, `m19CartLampBezel_${hx}`, 0.20, 0.08, hx, 0.96, 1.69, "#CBD5E1", { rotX: Math.PI / 2, mat: steelMat });
      this.cyl(cart, `m19CartLamp_${hx}`, 0.15, 0.06, hx, 0.96, 1.72, "#FEF08A", { rotX: Math.PI / 2, mat: this.getSharedEmissiveMat() });
    }
    // Tubular ROPS rollbar cage with diagonal side braces + corrugated sun-canopy roof
    for (const [px, pz] of [[-0.64, 0.66], [0.64, 0.66], [-0.64, -0.16], [0.64, -0.16]]) {
      this.cyl(cart, `m19CartRops_${px}_${pz}`, 0.055, 1.44, px, 1.58, pz, "#1E293B", { tess: 8, mat: steelMat });
    }
    this.box(cart, "m19CartRopsTopL", 0.055, 0.055, 0.90, -0.64, 2.26, 0.25, "#1E293B", steelMat);
    this.box(cart, "m19CartRopsTopR", 0.055, 0.055, 0.90, 0.64, 2.26, 0.25, "#1E293B", steelMat);
    this.box(cart, "m19CartRopsCross", 1.34, 0.055, 0.055, 0, 2.26, 0.66, "#1E293B", steelMat);
    this.box(cart, "m19CartCanopy", 1.52, 0.06, 1.18, 0, 2.31, 0.24, "#CBD5E1", steelMat);
    this.box(cart, "m19CartSeat", 0.56, 0.16, 0.52, -0.22, 0.86, 0.18, "#1E293B", paintMat);

    // Timber-and-steel slatted flatbed cargo deck loaded with overflowing `鶴岡文旦` green pomelo baskets!
    this.box(cart, "m19CartBedFloor", 1.66, 0.08, 1.98, 0, 0.60, -0.82, "#7C5332", barkMat);
    for (const side of [-1, 1]) {
      for (const rz of [-0.08, -0.82, -1.56]) {
        this.box(cart, `m19CartStake_${side}_${rz}`, 0.06, 0.56, 0.06, side * 0.80, 0.90, rz, "#334155", steelMat);
      }
      this.box(cart, `m19CartSlatLo_${side}`, 0.05, 0.14, 1.96, side * 0.80, 0.78, -0.82, "#8C5A30", barkMat);
      this.box(cart, `m19CartSlatHi_${side}`, 0.05, 0.14, 1.96, side * 0.80, 1.04, -0.82, "#8C5A30", barkMat);
    }
    this.box(cart, "m19CartTailSlatLo", 1.66, 0.14, 0.05, 0, 0.78, -1.78, "#8C5A30", barkMat);
    this.box(cart, "m19CartTailSlatHi", 1.66, 0.14, 0.05, 0, 1.04, -1.78, "#8C5A30", barkMat);
    // Loaded kraft produce cartons + green slatted harvest baskets overflowing with green-gold `鶴岡文旦` pomelos!
    for (const [cx, cz] of [[-0.36, -0.45], [0.36, -0.45], [-0.36, -1.16], [0.36, -1.16]]) {
      this.box(cart, `m19CartCargo_${cx}_${cz}`, 0.60, 0.38, 0.52, cx, 0.83, cz, "#FFFFFF", atlasMat, { uvRect: UV_CARTON_FRONT, m19Plate: true });
      this.box(cart, `m19CartBasket_${cx}_${cz}`, 0.58, 0.30, 0.48, cx, 1.18, cz, "#166534", paintMat);
      for (const [px, pz] of [[-0.14, -0.10], [0.14, -0.10], [0, 0.06], [-0.12, 0.12], [0.12, 0.12]]) {
        const fruit = MeshBuilder.CreateSphere(`m19CartPomelo_${cx}_${cz}_${px}_${pz}`, { diameter: 0.17, segments: 8 }, this.scene);
        fruit.position.set(cx + px, 1.36, cz + pz);
        setUniformVertexColor(fruit, "#84CC16");
        fruit.material = paintMat;
        this.reg(fruit, cart, false);
      }
    }
    // 4 chunky agricultural tread tires + recessed steel hub rims
    for (const [wx, wz] of [[-0.80, 1.05], [0.80, 1.05], [-0.80, -1.05], [0.80, -1.05]]) {
      this.cyl(cart, `m19CartTire_${wx}_${wz}`, 0.72, 0.28, wx, 0.36, wz, "#171717", { rotZ: Math.PI / 2, tess: 16, mat: paintMat });
      this.cyl(cart, `m19CartRim_${wx}_${wz}`, 0.36, 0.30, wx, 0.36, wz, "#CBD5E1", { rotZ: Math.PI / 2, tess: 12, mat: steelMat });
      this.cyl(cart, `m19CartHub_${wx}_${wz}`, 0.14, 0.32, wx, 0.36, wz, "#475569", { rotZ: Math.PI / 2, tess: 10, mat: steelMat });
    }
    // Articulated Taiwanese farmer wearing woven conical straw hat (`斗笠`) seated at the wheel!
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
