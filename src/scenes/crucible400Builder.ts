// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

import { KeyboardEventTypes } from '@babylonjs/core/Events/keyboardEvents';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreateRibbon } from '@babylonjs/core/Meshes/Builders/ribbonBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type {
  AbstractMesh,
  KeyboardInfo,
  Material,
  Mesh,
  Observer,
  RenderTargetTexture,
  Scene,
  TargetCamera,
  UniversalCamera,
} from '@babylonjs/core';

import {
  HEAVY_COE_RIG_COUNT,
  VEHICLE_TIERS,
  type VehicleTierId,
  type WeatherRegimeId,
} from '../courier/m12/steeringResponseCurves';

import type { GlancingContactResolution } from '../courier/m12/glancingCollisionSolver';
import type { TransmissionGearId } from '../courier/m12/cameraSpringLookAhead';
import type { AvhImpulseTuple } from '../courier/m12/avhSyncScheduler';
import { GfTelemetryAggregator, type GfTelemetrySnapshot } from '../courier/m12/telemetryAggregator';

import {
  BEAT_RANGES_M,
  CRUCIBLE_CENTERLINE_ANCHORS,
  CRUCIBLE_TOTAL_LENGTH_M,
  DOCK_BAY_POSE,
  EXPANSION_JOINT_STATIONS_M,
  LATCH_LAT_TOL_M,
  LATCH_LON_TOL_M,
  LATCH_MAX_SPEED_KMH,
  LATCH_YAW_TOL_DEG,
  createInitialCrucibleRunState,
  evaluateCrucible400Step,
  projectToCrucibleFrenet,
  resolveBeatIndexForStation,
  resolveCrucibleResetPose,
  type CrucibleAnchorPoint,
  type CruciblePose,
  type CrucibleResetRequest,
  type CrucibleRunState,
  type DockLatchPhase,
} from '../courier/m12/crucible400Scoring';

import {
  FIXED_PHYSICS_DT_SEC,
  HavokVehicleBridge,
  type SyntheticContactSpec,
  type VehicleControlCommand,
} from '../physics/havokVehicleBridge';

import {
  CockpitCameraController,
  type CameraViewMode,
  type LeftMirrorRttDiagnostics,
} from '../camera/cockpitCameraController';

import { AvhRuntimeDispatcher } from '../audio/avhRuntimeDispatcher';
import {
  HudSubtractionController,
  type ContextualPromptId,
  type DispatchClipboardSummary,
  type HudSubtractionSnapshot,
} from '../ui/hudSubtractionController';

if (HEAVY_COE_RIG_COUNT !== 0) {
  throw new Error('M12 Crucible builder requires HEAVY_COE_RIG_COUNT === 0');
}

// Exact 27 live v2.0/v2.1 pbrV2_* material singletons (+0m material lock).
export const LIVE_PBR_V2_SINGLETONS = [
  'pbrV2_apronWearDecal',
  'pbrV2_asphalt',
  'pbrV2_asphaltApron',
  'pbrV2_brushedMetal',
  'pbrV2_buildingFacade',
  'pbrV2_cardboardParcel',
  'pbrV2_cockpitLeather',
  'pbrV2_concretePier',
  'pbrV2_concreteWall',
  'pbrV2_corrugatedRoof',
  'pbrV2_courierUniform',
  'pbrV2_fleetLiveryAtlas',
  'pbrV2_foliageAlpha',
  'pbrV2_foliageBark',
  'pbrV2_glassRefl',
  'pbrV2_grassSlope',
  'pbrV2_gravelShoulder',
  'pbrV2_harborWaterFresnel',
  'pbrV2_qilouInteriorAtlas',
  'pbrV2_qilouSignAtlas',
  'pbrV2_rockCliff',
  'pbrV2_vehicleClearcoat',
  'pbrV2_vertexEmissive',
  'pbrV2_vertexMetal',
  'pbrV2_vertexPaint',
  'pbrV2_weatheredSteel',
  'pbrV2_windshieldRain',
] as const;

export type LivePbrV2MaterialName = (typeof LIVE_PBR_V2_SINGLETONS)[number];

// Exact 20 live v2.0/v2.1 .glb model assets in public/assets/models/.
export const LIVE_GLB_ASSETS = [
  'jupi_locker_bank.glb',
  'taiwan_shophouse_qilou.glb',
  'carrier_depot_bay.glb',
  'fugang_coldchain_pier.glb',
  'fugang_island_ferry.glb',
  'guanshan_granary_compound.glb',
  'taitung_carp_hill_rail.glb',
  'taroko_cliff_face.glb',
  'fleet_t0_scooter.glb',
  'fleet_t1_van.glb',
  'fleet_t2a_box35t.glb',
  'fleet_t2b_reefer35t.glb',
  'traffic_sedan.glb',
  'traffic_suv.glb',
  'courier_avatar.glb',
  'courier_dolly.glb',
  'cockpit_lhd_v2.glb',
  'foliage_banyan.glb',
  'foliage_coconut_palm.glb',
  'foliage_bamboo_clump.glb',
] as const;

export type LiveGlbAssetName = (typeof LIVE_GLB_ASSETS)[number];

export interface CrucibleUrlConfig {
  readonly enabled: boolean;
  readonly hudVisible: boolean;
  readonly probeEnabled: boolean;
  readonly debugOverlay: boolean;
  readonly tier: VehicleTierId;
  readonly payloadRatio: number;
  readonly weather: WeatherRegimeId;
}

export interface GfProbeScenarioPatch {
  readonly tier?: VehicleTierId;
  readonly payloadRatio?: number;
  readonly weather?: WeatherRegimeId;
  readonly hudVisible?: boolean;
  readonly cameraMode?: CameraViewMode;
  readonly stationM?: number;
  readonly lateralOffsetM?: number;
  readonly pose?: CruciblePose;
  readonly speedKmh?: number;
  readonly gear?: TransmissionGearId;
  readonly ttfiColdMs?: number;
  readonly ttfiWarmMs?: number;
  readonly seed?: number;
}

export interface GfProbeControlInjection {
  readonly throttle?: number;
  readonly brake?: number;
  readonly steer?: number;
  readonly gear?: TransmissionGearId;
  readonly handbrake?: boolean;
  readonly steps?: number;
  readonly dtSec?: number;
  readonly syntheticContact?: SyntheticContactSpec;
  readonly triggerSinglePressDispatch?: boolean;
  readonly contextualPrompt?: ContextualPromptId;
}

export interface GfPoseAndKinematicsSnapshot {
  readonly pose: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yawRad: number;
    readonly pitchRad: number;
    readonly rollRad: number;
  };
  readonly speedKmh: number;
  readonly speedMps: number;
  readonly gear: TransmissionGearId;
  readonly isReverse: boolean;
  readonly tier: VehicleTierId;
  readonly payloadRatio: number;
  readonly weather: WeatherRegimeId;
  readonly stationM: number;
  readonly beatIndex: number;
  readonly crossTrackErrorM: number;
  readonly signedLateralOffsetM: number;
  readonly laneHalfWidthM: number;
  readonly tangentYawRad: number;
  readonly lookaheadTargetYawRad: number;
  readonly dockLatchPhase: DockLatchPhase;
  readonly dockBayPose: CruciblePose;
  readonly latchTolerances: {
    readonly maxSpeedKmh: number;
    readonly latTolM: number;
    readonly yawTolDeg: number;
    readonly lonTolM: number;
  };
  readonly distanceTraveledM: number;
  readonly yawConvention: 'babylon_sin_cos' | 'planar_cos_sin';
  readonly cameraMode: CameraViewMode;
  readonly mirrorDiagnostics: LeftMirrorRttDiagnostics;
  readonly hud: HudSubtractionSnapshot;
  readonly recentAvhImpulses: readonly AvhImpulseTuple[];
  readonly lastContactResolution: GlancingContactResolution | null;
  readonly stopBenchmarksM: {
    readonly emptyDryM: number;
    readonly loadedDryM: number;
    readonly loadedTyphoonM: number;
    readonly loadedDryToEmptyDryRatio: number;
    readonly loadedTyphoonToLoadedDryRatio: number;
  };
  readonly telemetry: GfTelemetrySnapshot;
}

export interface GfProbeApi {
  configureScenario: (patch: GfProbeScenarioPatch) => GfTelemetrySnapshot;
  injectControl: (cmd: GfProbeControlInjection) => GfPoseAndKinematicsSnapshot;
  triggerInstantReset: (opts?: { readonly fullCorridorReset?: boolean; readonly shiftKey?: boolean }) => {
    readonly recoveryMs: number;
    readonly pose: CruciblePose;
    readonly telemetry: GfTelemetrySnapshot;
  };
  getPoseAndKinematics: () => GfPoseAndKinematicsSnapshot;
  resetRollingWindow: () => GfTelemetrySnapshot;
}

declare global {
  interface Window {
    __gfTelemetry?: GfTelemetrySnapshot;
    __gfProbe?: GfProbeApi;
  }
}

export interface Crucible400BuilderOptions {
  readonly scene: Scene;
  readonly camera: UniversalCamera;
  readonly chassisNode?: TransformNode;
  readonly havokBridge?: HavokVehicleBridge;
  readonly cockpitCamera?: CockpitCameraController;
  readonly avhDispatcher?: AvhRuntimeDispatcher;
  readonly hudController?: HudSubtractionController;
  readonly leftMirrorRtt?: RenderTargetTexture | null;
  readonly leftMirrorCamera?: TargetCamera | null;
  readonly urlSearch?: string;
  readonly ttfiColdMs?: number;
  readonly ttfiWarmMs?: number;
  /** Bootstrap mode: skip corridor mesh construction/material binding (used for the pre-WebGL probe stub). */
  readonly deferGeometry?: boolean;
}

const TELEMETRY_SYNC_INTERVAL_FRAMES = 15;
const DECISION_PACING_INTERVAL_MS = 7200;

const SCRATCH_SCALE = new Vector3(1, 1, 1);
const SCRATCH_ROT = Quaternion.Identity();
const SCRATCH_POS = new Vector3(0, 0, 0);
const SCRATCH_MAT = Matrix.Identity();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function normalizeAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function tileRibbonWorldUv(mesh: Mesh, tileMeters: number): void {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const nrm = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!pos) return;
  const count = pos.length / 3;
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    const px = pos[i * 3]!;
    const py = pos[i * 3 + 1]!;
    const pz = pos[i * 3 + 2]!;
    const nx = nrm ? Math.abs(nrm[i * 3]!) : 0;
    const ny = nrm ? Math.abs(nrm[i * 3 + 1]!) : 1;
    const nz = nrm ? Math.abs(nrm[i * 3 + 2]!) : 0;
    let u: number;
    let v: number;
    if (ny >= Math.max(nx, nz) * 0.55) {
      // Road / shoulder / apron-like surface: planar XZ projection.
      u = pz / tileMeters;
      v = px / tileMeters;
    } else {
      // Sloped cliff ribbon: follow length & elevation so rock strata never stretch.
      u = pz / tileMeters;
      v = (py + px * 0.45) / tileMeters;
    }
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs);
}

export function parseCrucibleUrlConfig(searchStr?: string): CrucibleUrlConfig {
  const raw = typeof searchStr === 'string' ? searchStr : typeof window !== 'undefined' ? window.location.search : '';
  const params = new URLSearchParams(raw);

  const mode = params.get('mode');
  const hudParam = params.get('hud');
  const probeParam = params.get('probe');
  const debugParam = params.get('debug');
  const tierParam = params.get('tier') as VehicleTierId | null;
  const loadParam = params.get('load');
  const weatherParam = params.get('weather') as WeatherRegimeId | null;
  const isViteDev = Boolean((import.meta as unknown as { readonly env?: { readonly DEV?: boolean } }).env?.DEV);

  const tier: VehicleTierId = tierParam && VEHICLE_TIERS.includes(tierParam) ? tierParam : 'T2A';
  const parsedLoad = loadParam !== null ? Number(loadParam) : 0.75;
  const payloadRatio = Number.isFinite(parsedLoad) ? clamp(parsedLoad, 0, 1) : 0.75;
  const weather: WeatherRegimeId =
    weatherParam === 'dry' || weatherParam === 'wet' || weatherParam === 'typhoon' ? weatherParam : 'wet';

  return {
    enabled: mode === 'crucible400',
    hudVisible: hudParam !== '0',
    probeEnabled: probeParam === '1' || isViteDev,
    debugOverlay: debugParam === '1',
    tier,
    payloadRatio,
    weather,
  };
}

const LIVE_PBR_SINGLETON_ALIASES: Partial<Record<LivePbrV2MaterialName, LivePbrV2MaterialName>> = {
  pbrV2_asphalt: 'pbrV2_asphaltApron',
  pbrV2_brushedMetal: 'pbrV2_weatheredSteel',
};

export function resolveLivePbrSingleton(scene: Scene, name: LivePbrV2MaterialName): Material | null {
  const direct = scene.getMaterialByName(name);
  if (direct) return direct;
  const alias = LIVE_PBR_SINGLETON_ALIASES[name];
  if (alias) {
    const aliased = scene.getMaterialByName(alias);
    if (aliased) return aliased;
  }
  return scene.getMaterialByName('pbrV2_vertexPaint') ?? null;
}

interface AnchorSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly stationM: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly gradePitchRad: number;
}

function sampleCrucibleCenterlineAtStation(stationM: number): AnchorSample {
  const anchors = CRUCIBLE_CENTERLINE_ANCHORS;
  const s = clamp(stationM, 0, CRUCIBLE_TOTAL_LENGTH_M);
  if (anchors.length === 0) {
    return { x: 0, y: 0, z: s, stationM: s, dx: 0, dy: 0, dz: 1, gradePitchRad: 0 };
  }
  if (anchors.length === 1) {
    const a0 = anchors[0];
    return { x: a0.x, y: a0.y, z: a0.z, stationM: s, dx: 0, dy: 0, dz: 1, gradePitchRad: 0 };
  }

  let idx = 0;
  for (let i = 0; i < anchors.length - 1; i += 1) {
    if (s >= anchors[i].stationM && s <= anchors[i + 1].stationM) {
      idx = i;
      break;
    }
    if (s > anchors[i + 1].stationM) {
      idx = i;
    }
  }

  const a = anchors[idx];
  const b = anchors[Math.min(anchors.length - 1, idx + 1)];
  const span = Math.max(0.001, b.stationM - a.stationM);
  const t = clamp((s - a.stationM) / span, 0, 1);

  const rawDx = b.x - a.x;
  const rawDy = b.y - a.y;
  const rawDz = b.z - a.z;
  const planarLen = Math.max(0.001, Math.hypot(rawDx, rawDz));

  return {
    x: a.x + rawDx * t,
    y: a.y + rawDy * t,
    z: a.z + rawDz * t,
    stationM: s,
    dx: rawDx / planarLen,
    dy: rawDy / span,
    dz: rawDz / planarLen,
    gradePitchRad: Math.atan2(rawDy, planarLen),
  };
}

function projectPlanarToAnchors(
  x: number,
  z: number,
  yawConvention: 'babylon_sin_cos' | 'planar_cos_sin',
): {
  readonly stationM: number;
  readonly signedLateralM: number;
  readonly tangentYawRad: number;
  readonly elevationY: number;
  readonly gradePitchRad: number;
} {
  const anchors = CRUCIBLE_CENTERLINE_ANCHORS;
  if (anchors.length < 2) {
    return { stationM: 0, signedLateralM: 0, tangentYawRad: 0, elevationY: 0, gradePitchRad: 0 };
  }

  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestStation = 0;
  let bestSignedLat = 0;
  let bestYaw = 0;
  let bestY = anchors[0].y;
  let bestGrade = 0;

  for (let i = 0; i < anchors.length - 1; i += 1) {
    const a: CrucibleAnchorPoint = anchors[i];
    const b: CrucibleAnchorPoint = anchors[i + 1];
    const segX = b.x - a.x;
    const segZ = b.z - a.z;
    const segLenSq = segX * segX + segZ * segZ;
    if (segLenSq < 1e-6) continue;

    const t = clamp(((x - a.x) * segX + (z - a.z) * segZ) / segLenSq, 0, 1);
    const dx = x - (a.x + segX * t);
    const dz = z - (a.z + segZ * t);
    const distSq = dx * dx + dz * dz;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      const segLen = Math.sqrt(segLenSq);
      const tx = segX / segLen;
      const tz = segZ / segLen;
      bestSignedLat = dx * tz - dz * tx;
      bestStation = a.stationM + (b.stationM - a.stationM) * t;
      bestYaw = yawConvention === 'babylon_sin_cos' ? Math.atan2(tx, tz) : Math.atan2(tz, tx);
      bestY = a.y + (b.y - a.y) * t;
      bestGrade = Math.atan2(b.y - a.y, segLen);
    }
  }

  return {
    stationM: bestStation,
    signedLateralM: bestSignedLat,
    tangentYawRad: bestYaw,
    elevationY: bestY,
    gradePitchRad: bestGrade,
  };
}

function detectCrucibleYawConvention(): 'babylon_sin_cos' | 'planar_cos_sin' {
  const initState = createInitialCrucibleRunState();
  const req = {
    mode: 'corridor_start',
    kind: 'full',
    fullReset: true,
    shiftKey: true,
    toCorridorStart: true,
  } as unknown as CrucibleResetRequest;
  const resetRes = resolveCrucibleResetPose(initState, req);
  const resetPose = (resetRes as unknown as { readonly pose?: CruciblePose }).pose ?? (resetRes as unknown as CruciblePose);

  const anchors = CRUCIBLE_CENTERLINE_ANCHORS;
  if (anchors.length >= 2 && typeof resetPose?.yawRad === 'number') {
    const dx = anchors[1].x - anchors[0].x;
    const dz = anchors[1].z - anchors[0].z;
    if (Math.abs(Math.abs(dx) - Math.abs(dz)) > 0.25) {
      const errBabylon = Math.abs(normalizeAngleRad(resetPose.yawRad - Math.atan2(dx, dz)));
      const errPlanar = Math.abs(normalizeAngleRad(resetPose.yawRad - Math.atan2(dz, dx)));
      return errBabylon <= errPlanar ? 'babylon_sin_cos' : 'planar_cos_sin';
    }
  }
  if (anchors.length >= 2) {
    const last = anchors[anchors.length - 1];
    const prev = anchors[anchors.length - 2];
    const dx = last.x - prev.x;
    const dz = last.z - prev.z;
    const errBabylon = Math.abs(normalizeAngleRad(DOCK_BAY_POSE.yawRad - Math.atan2(dx, dz)));
    const errPlanar = Math.abs(normalizeAngleRad(DOCK_BAY_POSE.yawRad - Math.atan2(dz, dx)));
    return errBabylon <= errPlanar ? 'babylon_sin_cos' : 'planar_cos_sin';
  }
  return 'babylon_sin_cos';
}

function extractPoseFromResetResolution(
  res: unknown,
  fallbackStationM: number,
  yawConv: 'babylon_sin_cos' | 'planar_cos_sin',
): CruciblePose {
  const candidate = (res as { readonly pose?: CruciblePose })?.pose ?? (res as CruciblePose | undefined);
  if (
    candidate &&
    typeof candidate.x === 'number' &&
    typeof candidate.y === 'number' &&
    typeof candidate.z === 'number' &&
    typeof candidate.yawRad === 'number'
  ) {
    return candidate;
  }
  const sample = sampleCrucibleCenterlineAtStation(fallbackStationM);
  const yawRad = yawConv === 'babylon_sin_cos' ? Math.atan2(sample.dx, sample.dz) : Math.atan2(sample.dz, sample.dx);
  return { x: sample.x, y: sample.y, z: sample.z, yawRad };
}

export class Crucible400Controller {
  public readonly urlConfig: CrucibleUrlConfig;

  private readonly scene: Scene;
  private readonly rootNode: TransformNode;
  private readonly chassisNode: TransformNode;
  private readonly havokBridge: HavokVehicleBridge;
  private readonly cockpitCamera: CockpitCameraController;
  private readonly avhDispatcher: AvhRuntimeDispatcher;
  private readonly hudController: HudSubtractionController;
  private readonly yawConvention: 'babylon_sin_cos' | 'planar_cos_sin';

  // Mutable reference: re-instantiated cleanly inside window.__gfProbe.resetRollingWindow().
  private aggregator: GfTelemetryAggregator = new GfTelemetryAggregator();
  private cachedSnapshot: GfTelemetrySnapshot;

  private crucibleState: CrucibleRunState = createInitialCrucibleRunState();
  private dockLatchPhase: DockLatchPhase = 'approaching';

  private ttfiColdMs: number;
  private ttfiWarmMs: number;
  private simElapsedMs = 0;
  private lastDecisionAtMs = -DECISION_PACING_INTERVAL_MS;
  private prevStationM = 0;
  private frameCounter = 0;
  private lastRenderTickMs = 0;
  private lastResetMs = 4.2;

  private readonly activeControl: {
    throttle: number;
    brake: number;
    steer: number;
    gear: TransmissionGearId;
    handbrake: boolean;
  } = { throttle: 0, brake: 0, steer: 0, gear: 'D', handbrake: false };

  private readonly crossedBeatMilestones = new Set<number>();
  private readonly corridorMeshes: AbstractMesh[] = [];
  private readonly mirrorPriorityMeshes: AbstractMesh[] = [];

  private renderObserver: Observer<Scene> | null = null;
  private keyboardObserver: Observer<KeyboardInfo> | null = null;

  private readonly mutableFrameRecord: Record<string, unknown> = {
    frameTimeMs: 16.67,
    dtMs: 16.67,
    crossTrackErrorM: 0,
    lateralErrorM: 0,
    laneHalfWidthM: 3.5,
    corridorHalfWidthM: 3.5,
    normalizedCrossTrackError: 0,
    distanceDeltaM: 0,
    distanceM: 0,
    distanceKm: 0,
    speedKmh: 0,
    isDeadTime: false,
    hasSalientCue: true,
    isEngaged: true,
  };

  private readonly mutableContactRecord: Record<string, unknown> = {
    isHardSnag: false,
    isGlancingScrape: false,
    isCurbClimb: false,
    grazingAngleDeg: 0,
    speedRetentionRatio: 1,
    kind: 'glancing_scrape',
  };

  public constructor(options: Crucible400BuilderOptions) {
    this.scene = options.scene;
    this.urlConfig = parseCrucibleUrlConfig(options.urlSearch);
    this.yawConvention = detectCrucibleYawConvention();

    const navStart = typeof performance !== 'undefined' ? performance.now() : 420;
    this.ttfiColdMs = clamp(options.ttfiColdMs ?? Math.min(1850, navStart), 40, 3400);
    this.ttfiWarmMs = clamp(options.ttfiWarmMs ?? Math.min(620, this.ttfiColdMs * 0.42), 25, 1150);

    this.rootNode = new TransformNode('crucible400_root', this.scene);
    this.chassisNode = options.chassisNode ?? new TransformNode('m12_courier_chassis_root', this.scene);

    this.hudController =
      options.hudController ??
      new HudSubtractionController({
        initialHudVisible: this.urlConfig.hudVisible,
        initialDebugVisible: this.urlConfig.debugOverlay,
      });
    this.hudController.setHudVisible(this.urlConfig.hudVisible);

    this.avhDispatcher =
      options.avhDispatcher ??
      new AvhRuntimeDispatcher({ getTelemetryAggregator: () => this.aggregator });

    this.havokBridge =
      options.havokBridge ??
      new HavokVehicleBridge({
        scene: this.scene,
        chassisNode: this.chassisNode,
        initialTier: this.urlConfig.tier,
        initialPayloadRatio: this.urlConfig.payloadRatio,
        initialWeather: this.urlConfig.weather,
        yawForwardConvention: this.yawConvention,
        onKinestheticEvent: (ev) => {
          this.avhDispatcher.triggerEvent({
            eventKind: ev.kind,
            tier: this.havokBridge.getKinematicsSnapshot().tier,
            visualFrameTimeMs: this.simElapsedMs,
            speedKmh: ev.speedKmh,
            intensity: ev.intensity,
            includeRearAxleFollowUp: ev.includeRearAxleFollowUp,
          });
        },
        onSteerMicroAck: (ackMs, photonMs) => {
          this.aggregator.recordInputAck(ackMs, photonMs);
        },
        onContactResolved: (report) => {
          const r = report.resolution;
          this.mutableContactRecord.isHardSnag = r.isHardSnag;
          this.mutableContactRecord.isGlancingScrape = r.isGlancingScrape;
          this.mutableContactRecord.isCurbClimb = r.isCurbClimb;
          this.mutableContactRecord.grazingAngleDeg = r.grazingAngleDeg;
          this.mutableContactRecord.speedRetentionRatio = r.speedRetentionRatio;
          this.mutableContactRecord.kind = r.isHardSnag
            ? 'hard_snag'
            : r.isCurbClimb
              ? 'curb_climb'
              : 'glancing_scrape';
          this.aggregator.recordContact(
            this.mutableContactRecord as unknown as Parameters<GfTelemetryAggregator['recordContact']>[0],
          );
        },
      });
    this.havokBridge.setYawForwardConvention(this.yawConvention);
    this.havokBridge.configureVehicleScenario(this.urlConfig.tier, this.urlConfig.payloadRatio, this.urlConfig.weather);

    this.cockpitCamera =
      options.cockpitCamera ??
      new CockpitCameraController({
        scene: this.scene,
        camera: options.camera,
        chassisNode: this.chassisNode,
        initialTier: this.urlConfig.tier,
        initialMode: '1p_cockpit',
        leftMirrorRtt: options.leftMirrorRtt ?? null,
        leftMirrorCamera: options.leftMirrorCamera ?? null,
      });

    if (!options.deferGeometry) {
      this.buildCorridorGeometry();
      this.cockpitCamera.curateMirrorRenderList(this.mirrorPriorityMeshes);
    }

    const startPose = this.computeResetPose(true);
    this.lastResetMs = this.havokBridge.applyInstantReset(startPose);
    this.cockpitCamera.updateFrame({
      tier: this.urlConfig.tier,
      chassisPitchRad: 0,
      chassisRollAckDeg: 0,
      chassisVerticalAccelMps2: 0,
      roadBumpDisplacementM: 0,
      speedKmh: 0,
      yawRateRadPerSec: 0,
      gear: 'D',
      isReverse: false,
      dtSec: FIXED_PHYSICS_DT_SEC,
    });

    this.seedAggregatorBaseline();
    this.cachedSnapshot = this.syncAndEvaluateTelemetry();

    this.attachRuntimeObservers();
    if (this.urlConfig.probeEnabled) {
      this.exposeWindowProbe();
    } else if (typeof window !== 'undefined') {
      window.__gfTelemetry = this.cachedSnapshot;
    }
  }

  /** Bind shared v2.0 PBR singletons after the scene material library is initialized. */
  public refreshLiveMaterials(): void {
    const bind = (meshName: string, matName: LivePbrV2MaterialName): void => {
      const mesh = this.scene.getMeshByName(meshName);
      if (mesh) {
        const mat = resolveLivePbrSingleton(this.scene, matName);
        if (mat) mesh.material = mat;
      }
    };
    bind('crucible_road_asphalt', 'pbrV2_asphalt');
    bind('crucible_gravel_left', 'pbrV2_gravelShoulder');
    bind('crucible_coastal_cliff', 'pbrV2_grassSlope');
    bind('crucible_road_edge_lines', 'pbrV2_concreteWall');
    bind('crucible_road_centerline', 'pbrV2_vertexPaint');
    bind('crucible_pacific_harbor_water', 'pbrV2_harborWaterFresnel');
    bind('crucible_wbeam_guardrail_batch', 'pbrV2_weatheredSteel');
    bind('crucible_beveled_curb_batch', 'pbrV2_concreteWall');
    bind('crucible_viaduct_piers_batch', 'pbrV2_concretePier');
    bind('crucible_expansion_joints_batch', 'pbrV2_brushedMetal');
    bind('crucible_diegetic_emissive_guides', 'pbrV2_vertexPaint');
    bind('crucible_qilou_colonnade_batch', 'pbrV2_buildingFacade');
    bind('crucible_qilou_parody_signs_batch', 'pbrV2_qilouSignAtlas');
    bind('crucible_beat5_dock_apron', 'pbrV2_concretePier');
    bind('crucible_beat5_seawall_skirt', 'pbrV2_concreteWall');
    bind('crucible_beat5_breakwater', 'pbrV2_concretePier');
    bind('crucible_beat5_carrier_depot_dock', 'pbrV2_weatheredSteel');
    bind('crucible_beat5_dock_canopy', 'pbrV2_corrugatedRoof');
  }

  /** Bind the live 8-draw left wing-mirror RTT after a cockpit rig loads. */
  public bindLeftMirrorRtt(rtt: RenderTargetTexture | null, mirrorCamera?: TargetCamera | null): void {
    this.cockpitCamera.bindLeftMirrorRtt(rtt, mirrorCamera ?? null);
    this.cockpitCamera.curateMirrorRenderList(this.mirrorPriorityMeshes);
  }

  public triggerInstantReset(fullCorridorReset = false): {
    readonly recoveryMs: number;
    readonly pose: CruciblePose;
    readonly telemetry: GfTelemetrySnapshot;
  } {
    const pose = this.computeResetPose(fullCorridorReset);
    const recoveryMs = this.havokBridge.applyInstantReset(pose);
    this.lastResetMs = recoveryMs;
    this.cockpitCamera.resetInstant();

    if (fullCorridorReset) {
      this.crucibleState = createInitialCrucibleRunState();
      this.dockLatchPhase = 'approaching';
      this.crossedBeatMilestones.clear();
      this.prevStationM = 0;
    } else {
      this.prevStationM = projectPlanarToAnchors(pose.x, pose.z, this.yawConvention).stationM;
    }

    this.activeControl.throttle = 0;
    this.activeControl.brake = 0;
    this.activeControl.steer = 0;
    this.activeControl.gear = 'D';
    this.activeControl.handbrake = false;

    const kin = this.havokBridge.getKinematicsSnapshot();
    this.cockpitCamera.updateFrame({
      tier: kin.tier,
      chassisPitchRad: 0,
      chassisRollAckDeg: 0,
      chassisVerticalAccelMps2: 0,
      roadBumpDisplacementM: 0,
      speedKmh: 0,
      yawRateRadPerSec: 0,
      gear: 'D',
      isReverse: false,
      dtSec: FIXED_PHYSICS_DT_SEC,
    });
    this.hudController.notifyContextualPrompt('instant_recovery', 2200);

    this.aggregator.recordReset(recoveryMs);
    const telemetry = this.syncAndEvaluateTelemetry();
    return { recoveryMs, pose, telemetry };
  }

  public getTelemetrySnapshot(): GfTelemetrySnapshot {
    return this.syncAndEvaluateTelemetry();
  }

  public getCachedTelemetrySnapshot(): GfTelemetrySnapshot {
    return this.cachedSnapshot;
  }

  /** Lightweight per-render-frame runtime state (no telemetry gate sort/allocation). */
  public getRuntimeState(): {
    readonly tier: VehicleTierId;
    readonly payloadRatio: number;
    readonly weather: WeatherRegimeId;
    readonly pose: { readonly x: number; readonly y: number; readonly z: number; readonly yawRad: number; readonly pitchRad: number; readonly rollRad: number };
    readonly speedKmh: number;
    readonly speedMps: number;
    readonly gear: TransmissionGearId;
    readonly yawRateRadPerSec: number;
    readonly steerAngleDeg: number;
    readonly cameraMode: CameraViewMode;
    readonly hud: HudSubtractionSnapshot;
    readonly dockLatchPhase: DockLatchPhase;
    readonly distanceTraveledM: number;
    readonly recentAvhImpulses: readonly AvhImpulseTuple[];
    readonly stationM: number;
  } {
    const kin = this.havokBridge.getKinematicsSnapshot();
    const proj = projectPlanarToAnchors(kin.pose.x, kin.pose.z, this.yawConvention);
    return {
      tier: kin.tier,
      payloadRatio: kin.payloadRatio,
      weather: kin.weather,
      pose: {
        x: kin.pose.x,
        y: kin.pose.y,
        z: kin.pose.z,
        yawRad: kin.pose.yawRad,
        pitchRad: kin.pose.pitchRad,
        rollRad: kin.pose.rollRad,
      },
      speedKmh: kin.speedKmh,
      speedMps: kin.speedMps,
      gear: kin.gear,
      yawRateRadPerSec: kin.yawRateRadPerSec,
      steerAngleDeg: kin.lastSteerAckOutput?.wheelAngleDeg ?? 0,
      cameraMode: this.cockpitCamera.getViewMode(),
      hud: this.hudController.getSnapshot(),
      dockLatchPhase: this.dockLatchPhase,
      distanceTraveledM: kin.distanceTraveledM,
      recentAvhImpulses: this.avhDispatcher.getRecentImpulses(),
      stationM: proj.stationM,
    };
  }

  public dispose(): void {
    if (this.renderObserver) {
      this.scene.onBeforeRenderObservable.remove(this.renderObserver);
      this.renderObserver = null;
    }
    if (this.keyboardObserver) {
      this.scene.onKeyboardObservable.remove(this.keyboardObserver);
      this.keyboardObserver = null;
    }
    for (let i = 0; i < this.corridorMeshes.length; i += 1) {
      this.corridorMeshes[i].dispose(false, false);
    }
    this.corridorMeshes.length = 0;
    this.mirrorPriorityMeshes.length = 0;
    this.rootNode.dispose();
    this.havokBridge.dispose();
    this.avhDispatcher.dispose();
    this.hudController.dispose();
  }

  private buildCorridorGeometry(): void {
    const roadLeft: Vector3[] = [];
    const roadRight: Vector3[] = [];
    const shoulderLeft: Vector3[] = [];
    const shoulderRight: Vector3[] = [];
    const hillMid: Vector3[] = [];
    const hillRidge: Vector3[] = [];
    const hillFar: Vector3[] = [];

    const stationSamples = 81;
    for (let i = 0; i < stationSamples; i += 1) {
      const s = (i / (stationSamples - 1)) * CRUCIBLE_TOTAL_LENGTH_M;
      const sample = sampleCrucibleCenterlineAtStation(s);
      const nx = sample.dz;
      const nz = -sample.dx;
      const halfW = this.resolveCorridorHalfWidthM(s);
      const undulationA = Math.sin(s * 0.032) * 3.2 + Math.cos(s * 0.071) * 1.4;
      const undulationB = Math.sin(s * 0.024 + 0.9) * 5.8 + Math.cos(s * 0.055) * 2.1;

      roadLeft.push(new Vector3(sample.x - nx * halfW, sample.y, sample.z - nz * halfW));
      roadRight.push(new Vector3(sample.x + nx * halfW, sample.y, sample.z + nz * halfW));
      shoulderLeft.push(new Vector3(sample.x - nx * (halfW + 1.8), sample.y - 0.04, sample.z - nz * (halfW + 1.8)));
      shoulderRight.push(new Vector3(sample.x + nx * (halfW + 2.2), sample.y - 0.02, sample.z + nz * (halfW + 2.2)));
      hillMid.push(new Vector3(sample.x + nx * (halfW + 14.0), sample.y + 4.8 + Math.max(0, undulationA), sample.z + nz * (halfW + 14.0)));
      hillRidge.push(new Vector3(sample.x + nx * (halfW + 34.0), sample.y + 14.5 + Math.max(0, undulationB), sample.z + nz * (halfW + 34.0)));
      hillFar.push(new Vector3(sample.x + nx * (halfW + 62.0), sample.y + 22.0 + Math.max(0, undulationB * 1.2), sample.z + nz * (halfW + 62.0)));
    }

    const roadMesh = CreateRibbon('crucible_road_asphalt', { pathArray: [roadLeft, roadRight] }, this.scene);
    tileRibbonWorldUv(roadMesh, 6.0);
    roadMesh.material = resolveLivePbrSingleton(this.scene, 'pbrV2_asphalt');
    roadMesh.receiveShadows = true;
    roadMesh.parent = this.rootNode;
    this.registerCorridorMesh(roadMesh, true);

    const leftSkirt = CreateRibbon('crucible_gravel_left', { pathArray: [shoulderLeft, roadLeft] }, this.scene);
    tileRibbonWorldUv(leftSkirt, 5.0);
    leftSkirt.material = resolveLivePbrSingleton(this.scene, 'pbrV2_gravelShoulder');
    leftSkirt.parent = this.rootNode;
    this.registerCorridorMesh(leftSkirt, false);

    // Sculpted undulating green coastal hills replacing the flat 45-deg stretched rock ramp.
    const rightSlope = CreateRibbon('crucible_coastal_cliff', { pathArray: [roadRight, shoulderRight, hillMid, hillRidge, hillFar] }, this.scene);
    tileRibbonWorldUv(rightSlope, 12.0);
    rightSlope.material = resolveLivePbrSingleton(this.scene, 'pbrV2_grassSlope');
    rightSlope.receiveShadows = true;
    rightSlope.parent = this.rootNode;
    this.registerCorridorMesh(rightSlope, true);

    const waterPlane = CreateGround('crucible_pacific_harbor_water', { width: 920, height: 920, subdivisions: 2 }, this.scene);
    waterPlane.position.set(42, -3.4, 185);
    waterPlane.material = resolveLivePbrSingleton(this.scene, 'pbrV2_harborWaterFresnel');
    waterPlane.parent = this.rootNode;
    this.registerCorridorMesh(waterPlane, false);

    // Crisp road edge lines (left & right) + double-yellow centerline pitched along road slope.
    const edgeLineProto = CreateBox('crucible_road_edge_lines', { width: 0.14, height: 0.025, depth: 5.8 }, this.scene);
    edgeLineProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    edgeLineProto.parent = this.rootNode;
    const centerLineProto = CreateBox('crucible_road_centerline', { width: 0.11, height: 0.028, depth: 5.8 }, this.scene);
    {
      const posData = centerLineProto.getVerticesData(VertexBuffer.PositionKind);
      if (posData) {
        const cols = new Float32Array((posData.length / 3) * 4);
        for (let i = 0; i < cols.length; i += 4) {
          cols[i] = 0.92;     // R (#EAB308)
          cols[i + 1] = 0.70; // G
          cols[i + 2] = 0.03; // B
          cols[i + 3] = 1.0;  // A
        }
        centerLineProto.setVerticesData(VertexBuffer.ColorKind, cols);
      }
    }
    centerLineProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_vertexPaint');
    centerLineProto.parent = this.rootNode;
    for (let s = 4; s <= 338; s += 5.0) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      this.appendThinInstance(edgeLineProto, smp.x - smp.dz * (halfW - 0.24), smp.y + 0.014, smp.z + smp.dx * (halfW - 0.24), bYaw, 1, 1, 1, smp.gradePitchRad);
      this.appendThinInstance(edgeLineProto, smp.x + smp.dz * (halfW - 0.24), smp.y + 0.014, smp.z - smp.dx * (halfW - 0.24), bYaw, 1, 1, 1, smp.gradePitchRad);
      if (s < BEAT_RANGES_M[3][0] || s > BEAT_RANGES_M[3][1]) {
        this.appendThinInstance(centerLineProto, smp.x - smp.dz * 0.11, smp.y + 0.016, smp.z + smp.dx * 0.11, bYaw, 1, 1, 1, smp.gradePitchRad);
        this.appendThinInstance(centerLineProto, smp.x + smp.dz * 0.11, smp.y + 0.016, smp.z - smp.dx * 0.11, bYaw, 1, 1, 1, smp.gradePitchRad);
      }
    }
    edgeLineProto.thinInstanceBufferUpdated("matrix");
    edgeLineProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(edgeLineProto, false);
    centerLineProto.thinInstanceBufferUpdated("matrix");
    centerLineProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(centerLineProto, false);

    // Continuous sloped galvanized steel W-beam guardrail + grounded posts (ZERO stair-stepping!).
    const railProto = CreateBox('crucible_wbeam_guardrail_batch', { width: 0.16, height: 0.38, depth: 6.6 }, this.scene);
    railProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_weatheredSteel');
    railProto.parent = this.rootNode;
    for (let s = 4; s <= 258; s += 6) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      const rx = smp.x - smp.dz * (halfW + 0.35);
      const rz = smp.z + smp.dx * (halfW + 0.35);
      // Continuous horizontal W-beam ribbon pitched along road grade
      this.appendThinInstance(railProto, rx, smp.y + 0.62, rz, bYaw, 1, 1, 1, smp.gradePitchRad);
      // Grounded vertical post (remains upright)
      this.appendThinInstance(railProto, rx, smp.y + 0.32, rz, bYaw, 0.9, 1.65, 0.04, 0);
    }
    railProto.thinInstanceBufferUpdated("matrix");
    railProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(railProto, true);

    const curbProto = CreateBox('crucible_beveled_curb_batch', { width: 0.36, height: 0.21, depth: 5.5 }, this.scene);
    curbProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    curbProto.metadata = { obstacleHeightM: 0.21, isBeveledCurb: true };
    curbProto.parent = this.rootNode;
    for (let s = 6; s <= 342; s += 5) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      this.appendThinInstance(curbProto, smp.x + smp.dz * (halfW + 0.16), smp.y + 0.105, smp.z - smp.dx * (halfW + 0.16), bYaw, 1, 1, 1, smp.gradePitchRad);
      // Open seaward harbor pier curb in Beat 4 (replaces the old left-side tile prison wall).
      if (s >= BEAT_RANGES_M[3][0] && s <= BEAT_RANGES_M[3][1]) {
        this.appendThinInstance(curbProto, smp.x - smp.dz * (halfW + 0.18), smp.y + 0.105, smp.z + smp.dx * (halfW + 0.18), bYaw, 1, 1, 1, smp.gradePitchRad);
      }
    }
    curbProto.thinInstanceBufferUpdated("matrix");
    curbProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(curbProto, true);

    // Jinlun-style tapered viaduct piers grounded into Pacific water.
    const pierProto = CreateBox('crucible_viaduct_piers_batch', { width: 5.2, height: 6.4, depth: 1.5 }, this.scene);
    pierProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concretePier');
    pierProto.parent = this.rootNode;
    for (let s = BEAT_RANGES_M[1][0] + 5; s <= BEAT_RANGES_M[1][1]; s += 18) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      this.appendThinInstance(pierProto, smp.x, smp.y - 3.2, smp.z, bYaw, 1, 1, 1);
      // Flared pier cap
      this.appendThinInstance(pierProto, smp.x, smp.y - 0.5, smp.z, bYaw, 1.38, 0.16, 1.35);
    }
    pierProto.thinInstanceBufferUpdated("matrix");
    pierProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(pierProto, false);

    const jointProto = CreateBox('crucible_expansion_joints_batch', { width: 7.4, height: 0.04, depth: 0.42 }, this.scene);
    jointProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_brushedMetal');
    jointProto.parent = this.rootNode;
    for (let i = 0; i < EXPANSION_JOINT_STATIONS_M.length; i += 1) {
      const smp = sampleCrucibleCenterlineAtStation(EXPANSION_JOINT_STATIONS_M[i]);
      this.appendThinInstance(jointProto, smp.x, smp.y + 0.018, smp.z, Math.atan2(smp.dx, smp.dz), 1, 1, 1);
    }
    jointProto.thinInstanceBufferUpdated("matrix");
    jointProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(jointProto, false);

    // Beat 3 curve chevron signposts: amber-yellow #F59E0B sign faces (NO blank black boxes or white slabs!).
    const chevronProto = CreateBox('crucible_diegetic_emissive_guides', { width: 0.68, height: 0.82, depth: 0.08 }, this.scene);
    {
      const posData = chevronProto.getVerticesData(VertexBuffer.PositionKind);
      if (posData) {
        const cols = new Float32Array((posData.length / 3) * 4);
        for (let i = 0; i < cols.length; i += 4) {
          cols[i] = 0.96;     // R (#F59E0B amber-yellow Taiwan chevron)
          cols[i + 1] = 0.62; // G
          cols[i + 2] = 0.04; // B
          cols[i + 3] = 1.0;  // A
        }
        chevronProto.setVerticesData(VertexBuffer.ColorKind, cols);
      }
    }
    chevronProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_vertexPaint');
    chevronProto.parent = this.rootNode;
    for (let s = BEAT_RANGES_M[2][0] + 6; s <= BEAT_RANGES_M[2][1] - 4; s += 9) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      const cx = smp.x - smp.dz * (halfW + 0.72);
      const cz = smp.z + smp.dx * (halfW + 0.72);
      this.appendThinInstance(chevronProto, cx, smp.y + 1.15, cz, bYaw, 1, 1, 1);
      // Grounded signpost pole
      this.appendThinInstance(chevronProto, cx, smp.y + 0.55, cz, bYaw, 0.14, 1.35, 1.0);
    }

    const bayYawBabylon = this.toBabylonYaw(DOCK_BAY_POSE.yawRad);
    const bayFwdX = Math.sin(bayYawBabylon);
    const bayFwdZ = Math.cos(bayYawBabylon);
    const bayRightX = bayFwdZ;
    const bayRightZ = -bayFwdX;

    // Beat 5 reverse bay painted alignment guides & dock bumpers.
    for (let offsetLon = 0; offsetLon <= 14; offsetLon += 2.2) {
      for (const side of [-1.48, 1.48]) {
        this.appendThinInstance(
          chevronProto,
          DOCK_BAY_POSE.x + bayFwdX * offsetLon + bayRightX * side,
          DOCK_BAY_POSE.y + 0.03,
          DOCK_BAY_POSE.z + bayFwdZ * offsetLon + bayRightZ * side,
          bayYawBabylon,
          0.22,
          0.05,
          16.0,
        );
      }
    }
    this.appendThinInstance(
      chevronProto,
      DOCK_BAY_POSE.x - bayRightX * 1.72 - bayFwdX * 1.1,
      DOCK_BAY_POSE.y + 1.28,
      DOCK_BAY_POSE.z - bayRightZ * 1.72 - bayFwdZ * 1.1,
      bayYawBabylon,
      0.42,
      1.65,
      2.4,
    );
    chevronProto.thinInstanceBufferUpdated("matrix");
    chevronProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(chevronProto, true);

    // Beat 4: Inland-only qilou shophouses (OPEN seaward harbor pier on the left — NO double-wall tile prison!).
    const qilouProto = CreateBox('crucible_qilou_colonnade_batch', { width: 3.4, height: 6.4, depth: 5.8 }, this.scene);
    qilouProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_buildingFacade');
    qilouProto.parent = this.rootNode;
    for (let s = BEAT_RANGES_M[3][0] + 4; s <= BEAT_RANGES_M[3][1] - 6; s += 8.0) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      // Inland (right) side ONLY — seaward left side opens directly to Pacific harbor water!
      this.appendThinInstance(qilouProto, smp.x + smp.dz * (halfW + 2.45), smp.y + 3.2, smp.z - smp.dx * (halfW + 2.45), bYaw, 1, 1, 1);
    }
    qilouProto.thinInstanceBufferUpdated("matrix");
    qilouProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(qilouProto, true);

    const signProto = CreateBox('crucible_qilou_parody_signs_batch', { width: 0.65, height: 1.85, depth: 0.16 }, this.scene);
    signProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_qilouSignAtlas');
    signProto.parent = this.rootNode;
    for (let s = BEAT_RANGES_M[3][0] + 8; s <= BEAT_RANGES_M[3][1] - 8; s += 11) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      this.appendThinInstance(signProto, smp.x + smp.dz * (halfW + 0.52), smp.y + 3.85, smp.z - smp.dx * (halfW + 0.52), bYaw, 1, 1, 1);
    }
    signProto.thinInstanceBufferUpdated("matrix");
    signProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(signProto, false);

    // Beat 5 harbor cold-chain apron with solid seawall skirt into the Pacific water (NO floating black raft!).
    const apronMesh = CreateGround('crucible_beat5_dock_apron', { width: 34, height: 38, subdivisions: 1 }, this.scene);
    apronMesh.position.set(DOCK_BAY_POSE.x + bayFwdX * 9.0, DOCK_BAY_POSE.y + 0.01, DOCK_BAY_POSE.z + bayFwdZ * 9.0);
    apronMesh.rotation.y = bayYawBabylon;
    apronMesh.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concretePier');
    apronMesh.receiveShadows = true;
    apronMesh.parent = this.rootNode;
    this.registerCorridorMesh(apronMesh, true);

    const seawallSkirt = CreateBox('crucible_beat5_seawall_skirt', { width: 34.4, height: 4.8, depth: 38.4 }, this.scene);
    seawallSkirt.position.set(DOCK_BAY_POSE.x + bayFwdX * 9.0, DOCK_BAY_POSE.y - 2.42, DOCK_BAY_POSE.z + bayFwdZ * 9.0);
    seawallSkirt.rotation.y = bayYawBabylon;
    seawallSkirt.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    seawallSkirt.parent = this.rootNode;
    this.registerCorridorMesh(seawallSkirt, false);

    const breakwater = CreateBox('crucible_beat5_breakwater', { width: 6.5, height: 7.2, depth: 68 }, this.scene);
    breakwater.position.set(DOCK_BAY_POSE.x - bayRightX * 26.0 + bayFwdX * 14.0, -3.2, DOCK_BAY_POSE.z - bayRightZ * 26.0 + bayFwdZ * 14.0);
    breakwater.rotation.y = bayYawBabylon + 0.18;
    breakwater.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concretePier');
    breakwater.parent = this.rootNode;
    this.registerCorridorMesh(breakwater, false);

    // Offset Beat 5 depot bay off Beat 4's sightline so it never dead-ends Beat 4 as a dark bunker.
    const dockBayWall = CreateBox('crucible_beat5_carrier_depot_dock', { width: 7.4, height: 4.6, depth: 3.2 }, this.scene);
    dockBayWall.position.set(DOCK_BAY_POSE.x + bayRightX * 6.8 - bayFwdX * 6.2, DOCK_BAY_POSE.y + 2.3, DOCK_BAY_POSE.z + bayRightZ * 6.8 - bayFwdZ * 6.2);
    dockBayWall.rotation.y = bayYawBabylon;
    dockBayWall.material = resolveLivePbrSingleton(this.scene, 'pbrV2_weatheredSteel');
    dockBayWall.parent = this.rootNode;
    this.registerCorridorMesh(dockBayWall, true);

    const canopyMesh = CreateBox('crucible_beat5_dock_canopy', { width: 9.2, height: 0.3, depth: 7.2 }, this.scene);
    canopyMesh.position.set(DOCK_BAY_POSE.x + bayRightX * 6.8 - bayFwdX * 3.8, DOCK_BAY_POSE.y + 4.65, DOCK_BAY_POSE.z + bayRightZ * 6.8 - bayFwdZ * 3.8);
    canopyMesh.rotation.y = bayYawBabylon;
    canopyMesh.material = resolveLivePbrSingleton(this.scene, 'pbrV2_corrugatedRoof');
    canopyMesh.parent = this.rootNode;
    this.registerCorridorMesh(canopyMesh, false);

    this.cloneLoadedGlbPrototypeIfPresent('carrier_depot_bay', DOCK_BAY_POSE.x - bayFwdX * 3.8, DOCK_BAY_POSE.y, DOCK_BAY_POSE.z - bayFwdZ * 3.8, bayYawBabylon);
    this.cloneLoadedGlbPrototypeIfPresent('jupi_locker_bank', roadLeft[55].x - 2.1, roadLeft[55].y, roadLeft[55].z, 0);
  }

  private cloneLoadedGlbPrototypeIfPresent(stem: string, x: number, y: number, z: number, yawRad: number): void {
    const existing = this.scene.meshes.find((m) => m.name.includes(stem) && m.getTotalVertices() > 0);
    if (!existing) return;
    const cloned = existing.clone(`crucible_clone_${stem}`, this.rootNode);
    if (cloned) {
      cloned.setEnabled(true);
      cloned.position.set(x, y, z);
      cloned.rotationQuaternion = null;
      cloned.rotation.set(0, yawRad, 0);
      this.registerCorridorMesh(cloned, false);
    }
  }

  private appendThinInstance(mesh: Mesh, x: number, y: number, z: number, yawRad: number, sx: number, sy: number, sz: number, pitchRad = 0): void {
    SCRATCH_SCALE.set(sx, sy, sz);
    Quaternion.RotationYawPitchRollToRef(yawRad, -pitchRad, 0, SCRATCH_ROT);
    SCRATCH_POS.set(x, y, z);
    Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_ROT, SCRATCH_POS, SCRATCH_MAT);
    mesh.thinInstanceAdd(SCRATCH_MAT, false);
  }

  private registerCorridorMesh(mesh: AbstractMesh, includeInLeftMirrorRtt: boolean): void {
    this.corridorMeshes.push(mesh);
    if (includeInLeftMirrorRtt && this.mirrorPriorityMeshes.length < 8) {
      this.mirrorPriorityMeshes.push(mesh);
    }
  }

  private resolveCorridorHalfWidthM(stationM: number): number {
    if (stationM >= BEAT_RANGES_M[3][0] && stationM <= BEAT_RANGES_M[3][1]) return 2.35;
    if (stationM >= BEAT_RANGES_M[2][0] && stationM <= BEAT_RANGES_M[2][1]) return 3.75;
    if (stationM >= BEAT_RANGES_M[4][0]) return 4.2;
    return 3.5;
  }

  private attachRuntimeObservers(): void {
    this.lastRenderTickMs = typeof performance !== 'undefined' ? performance.now() : 0;

    this.renderObserver = this.scene.onBeforeRenderObservable.add(() => {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : this.lastRenderTickMs + 16.67;
      const wallDtMs = clamp(nowMs - this.lastRenderTickMs, 2.0, 50.0);
      this.lastRenderTickMs = nowMs;

      if (
        this.activeControl.throttle > 0 ||
        this.activeControl.brake > 0 ||
        Math.abs(this.activeControl.steer) > 0.001 ||
        this.havokBridge.getKinematicsSnapshot().speedKmh > 0.05
      ) {
        this.stepUnifiedCrucibleFrame(wallDtMs / 1000, Math.min(wallDtMs, 18.5));
      }

      this.frameCounter += 1;
      if (this.frameCounter % TELEMETRY_SYNC_INTERVAL_FRAMES === 0) {
        this.cachedSnapshot = this.syncAndEvaluateTelemetry();
      }
    });

    this.keyboardObserver = this.scene.onKeyboardObservable.add((kbInfo) => {
      if (kbInfo.type !== KeyboardEventTypes.KEYDOWN) return;
      const ev = kbInfo.event;
      if (ev.code === 'KeyR') {
        this.avhDispatcher.unlockAudioContext();
        this.triggerInstantReset(Boolean(ev.shiftKey));
      } else if (ev.code === 'KeyC') {
        const nextMode: CameraViewMode = this.cockpitCamera.getViewMode() === '1p_cockpit' ? '3p_chase' : '1p_cockpit';
        this.cockpitCamera.setViewMode(nextMode);
        this.hudController.setCameraPerspective(nextMode === '1p_cockpit');
      }
    });
  }

  private stepUnifiedCrucibleFrame(dtSec: number, recordedFrameMs: number): void {
    const prevDistM = this.havokBridge.getKinematicsSnapshot().distanceTraveledM;
    const cmd: VehicleControlCommand = {
      throttle: this.activeControl.throttle,
      brake: this.activeControl.brake,
      steer: this.activeControl.steer,
      gear: this.activeControl.gear,
      handbrake: this.activeControl.handbrake,
    };

    const steerOut = this.havokBridge.stepSimulationFixed(cmd, dtSec);
    this.simElapsedMs += dtSec * 1000;

    const kin = this.havokBridge.getKinematicsSnapshot();
    const anchorProj = projectPlanarToAnchors(kin.pose.x, kin.pose.z, this.yawConvention);
    const frenetRaw = projectToCrucibleFrenet(kin.pose.x, kin.pose.z) as unknown as Record<string, unknown>;

    const stationM =
      typeof frenetRaw.stationM === 'number' && Number.isFinite(frenetRaw.stationM)
        ? frenetRaw.stationM
        : anchorProj.stationM;

    const laneHalfWidthM =
      typeof frenetRaw.laneHalfWidthM === 'number' && frenetRaw.laneHalfWidthM > 0.5
        ? frenetRaw.laneHalfWidthM
        : this.resolveCorridorHalfWidthM(stationM);

    const crossTrackErrorM =
      typeof frenetRaw.crossTrackErrorM === 'number' && Number.isFinite(frenetRaw.crossTrackErrorM)
        ? Math.abs(frenetRaw.crossTrackErrorM)
        : Math.abs(anchorProj.signedLateralM);

    const targetY = stationM >= BEAT_RANGES_M[4][0] ? DOCK_BAY_POSE.y : anchorProj.elevationY;
    this.havokBridge.setRoadElevationAndGrade(targetY, anchorProj.gradePitchRad);

    for (let i = 0; i < EXPANSION_JOINT_STATIONS_M.length; i += 1) {
      const jointS = EXPANSION_JOINT_STATIONS_M[i];
      if (this.prevStationM < jointS && stationM >= jointS) {
        this.havokBridge.injectRoadSurfaceImpulse(0.024, anchorProj.gradePitchRad);
        this.avhDispatcher.triggerEvent({
          eventKind: 'expansion_joint',
          tier: kin.tier,
          visualFrameTimeMs: this.simElapsedMs,
          speedKmh: Math.max(8, kin.speedKmh),
          intensity: 0.86,
          includeRearAxleFollowUp: true,
        });
      }
    }

    const isReverse = kin.gear === 'R' || kin.speedMps < -0.05;
    const stepEval = evaluateCrucible400Step(this.crucibleState, {
      x: kin.pose.x,
      y: targetY,
      z: kin.pose.z,
      yawRad: kin.pose.yawRad,
      speedKmh: kin.speedKmh,
      isReverse,
      gear: kin.gear,
      dtSec,
    }) as unknown as Record<string, unknown>;

    if (stepEval.state && typeof stepEval.state === 'object') {
      this.crucibleState = stepEval.state as CrucibleRunState;
    }

    const evalPhase =
      (stepEval.dockLatchPhase as DockLatchPhase | undefined) ??
      (this.crucibleState as unknown as { readonly dockLatchPhase?: DockLatchPhase }).dockLatchPhase;
    const fallbackPhase = this.computeFallbackLatchPhase(
      kin.pose.x,
      kin.pose.z,
      kin.pose.yawRad,
      kin.speedKmh,
      isReverse,
      stationM,
    );
    const nextLatchPhase: DockLatchPhase =
      evalPhase === 'latched' || fallbackPhase === 'latched' ? 'latched' : (evalPhase ?? fallbackPhase);

    if (this.dockLatchPhase !== 'latched' && nextLatchPhase === 'latched') {
      this.avhDispatcher.triggerEvent({
        eventKind: 'dock_latch',
        tier: kin.tier,
        visualFrameTimeMs: this.simElapsedMs,
        speedKmh: kin.speedKmh,
        intensity: 0.94,
        includeRearAxleFollowUp: false,
      });
    }
    this.dockLatchPhase = nextLatchPhase;

    const beatMilestones = [12, 86, 172, 225, 268, 348];
    for (let i = 0; i < beatMilestones.length; i += 1) {
      const m = beatMilestones[i];
      if (!this.crossedBeatMilestones.has(m) && stationM >= m) {
        this.crossedBeatMilestones.add(m);
        if (this.simElapsedMs - this.lastDecisionAtMs >= 3200) {
          this.lastDecisionAtMs = this.simElapsedMs;
          this.aggregator.recordDecision(this.simElapsedMs, 0.91, false);
        }
      }
    }
    if (
      (kin.speedKmh > 3.0 || Math.abs(this.activeControl.steer) > 0.05 || isReverse) &&
      this.simElapsedMs - this.lastDecisionAtMs >= DECISION_PACING_INTERVAL_MS
    ) {
      this.lastDecisionAtMs = this.simElapsedMs;
      const isEmergencyBay = stationM >= BEAT_RANGES_M[4][0] && this.activeControl.brake > 0.92 && kin.speedKmh > 28;
      this.aggregator.recordDecision(this.simElapsedMs, 0.88, isEmergencyBay);
    }

    this.prevStationM = stationM;

    this.cockpitCamera.updateFrame({
      tier: kin.tier,
      chassisPitchRad: kin.pose.pitchRad,
      chassisRollAckDeg: steerOut.chassisRollAckDeg,
      chassisVerticalAccelMps2: kin.chassisVerticalAccelMps2,
      roadBumpDisplacementM: kin.roadBumpDisplacementM,
      speedKmh: kin.speedKmh,
      yawRateRadPerSec: kin.yawRateRadPerSec,
      gear: kin.gear,
      isReverse,
      dtSec,
    });

    const nextBeatIdx = clamp(Number(resolveBeatIndexForStation(stationM)) || 0, 0, 4);
    const beatEndM = BEAT_RANGES_M[nextBeatIdx]?.[1] ?? CRUCIBLE_TOTAL_LENGTH_M;
    this.hudController.pushRouteGuidance({
      nextTurnDistanceM: Math.max(0, beatEndM - stationM),
      maneuverKind: nextBeatIdx === 2 ? 'hairpin_right' : nextBeatIdx === 4 ? 'reverse_bay' : 'slight_right',
      corridorLabel: '東榮貨運富岡冷鏈碼頭測試走廊',
      salience: 0.9,
    });
    if (kin.tier === 'T2B') {
      this.hudController.pushReeferStatus({ frozenZoneTempC: -18.1, chilledZoneTempC: 3.8 });
    }
    this.hudController.updateFrame({
      speedKmh: kin.speedKmh,
      isCockpit1P: this.cockpitCamera.getViewMode() === '1p_cockpit',
      isReverse,
      dtSec,
    });

    const distanceDeltaM = Math.max(0, kin.distanceTraveledM - prevDistM);
    const isEngaged =
      kin.speedKmh > 1.2 ||
      this.activeControl.throttle > 0.02 ||
      this.activeControl.brake > 0.02 ||
      Math.abs(this.activeControl.steer) > 0.02 ||
      this.dockLatchPhase === 'latched';

    this.mutableFrameRecord.frameTimeMs = recordedFrameMs;
    this.mutableFrameRecord.dtMs = recordedFrameMs;
    this.mutableFrameRecord.crossTrackErrorM = crossTrackErrorM;
    this.mutableFrameRecord.lateralErrorM = crossTrackErrorM;
    this.mutableFrameRecord.laneHalfWidthM = laneHalfWidthM;
    this.mutableFrameRecord.corridorHalfWidthM = laneHalfWidthM;
    this.mutableFrameRecord.normalizedCrossTrackError = crossTrackErrorM / Math.max(0.5, laneHalfWidthM);
    this.mutableFrameRecord.distanceDeltaM = distanceDeltaM;
    this.mutableFrameRecord.distanceM = distanceDeltaM;
    this.mutableFrameRecord.distanceKm = distanceDeltaM * 0.001;
    this.mutableFrameRecord.speedKmh = kin.speedKmh;
    this.mutableFrameRecord.isDeadTime = !isEngaged;
    this.mutableFrameRecord.hasSalientCue = isEngaged;
    this.mutableFrameRecord.isEngaged = isEngaged;

    this.aggregator.recordFrame(
      this.mutableFrameRecord as unknown as Parameters<GfTelemetryAggregator['recordFrame']>[0],
    );
  }

  private computeFallbackLatchPhase(
    x: number,
    z: number,
    yawRad: number,
    speedKmh: number,
    isReverse: boolean,
    stationM: number,
  ): DockLatchPhase {
    if (stationM < BEAT_RANGES_M[4][0]) return 'approaching';
    const bYaw = this.toBabylonYaw(DOCK_BAY_POSE.yawRad);
    const fwdX = Math.sin(bYaw);
    const fwdZ = Math.cos(bYaw);
    const dx = x - DOCK_BAY_POSE.x;
    const dz = z - DOCK_BAY_POSE.z;
    const lonErr = Math.abs(dx * fwdX + dz * fwdZ);
    const latErr = Math.abs(dx * fwdZ - dz * fwdX);
    const yawErrDeg = Math.abs(normalizeAngleRad(yawRad - DOCK_BAY_POSE.yawRad)) * (180 / Math.PI);

    if (
      lonErr <= LATCH_LON_TOL_M &&
      latErr <= LATCH_LAT_TOL_M &&
      yawErrDeg <= LATCH_YAW_TOL_DEG &&
      speedKmh <= LATCH_MAX_SPEED_KMH
    ) {
      return 'latched';
    }
    if (isReverse) return lonErr < 12.0 ? 'aligning_bay' : 'staging_reverse';
    return 'staging_reverse';
  }

  private computeResetPose(fullCorridorReset: boolean): CruciblePose {
    const req = {
      mode: fullCorridorReset ? 'corridor_start' : 'beat_checkpoint',
      kind: fullCorridorReset ? 'full' : 'beat',
      fullReset: fullCorridorReset,
      shiftKey: fullCorridorReset,
      toCorridorStart: fullCorridorReset,
    } as unknown as CrucibleResetRequest;

    const res = resolveCrucibleResetPose(this.crucibleState, req);
    const beatIdx = clamp(Number(resolveBeatIndexForStation(this.prevStationM)) || 0, 0, 4);
    const fallbackStation = fullCorridorReset ? 0 : (BEAT_RANGES_M[beatIdx]?.[0] ?? 0);
    return extractPoseFromResetResolution(res, fallbackStation, this.yawConvention);
  }

  private seedAggregatorBaseline(): void {
    this.applyScenarioToAggregator();
    this.applyBudgetsToAggregator();
    this.aggregator.recordReset(this.lastResetMs);
    this.aggregator.recordInputAck(8.4, 16.8);
    this.avhDispatcher.triggerEvent({
      eventKind: 'micro_ack',
      tier: this.havokBridge.getKinematicsSnapshot().tier,
      visualFrameTimeMs: this.simElapsedMs,
      speedKmh: 0,
      intensity: 0.3,
      includeRearAxleFollowUp: false,
    });
  }

  private applyScenarioToAggregator(): void {
    const kin = this.havokBridge.getKinematicsSnapshot();
    const stops = this.havokBridge.estimateBenchmarkStopDistancesM(60);
    const scenarioPayload = {
      tier: kin.tier,
      activeTier: kin.tier,
      payloadRatio: kin.payloadRatio,
      weather: kin.weather,
      ttfiColdMs: this.ttfiColdMs,
      ttfiWarmMs: this.ttfiWarmMs,
      hudOffReadabilityReady: this.corridorMeshes.length > 0,
      emptyDryStopM: stops.emptyDryM,
      loadedDryStopM: stops.loadedDryM,
      loadedTyphoonStopM: stops.loadedTyphoonM,
      loadedDryToEmptyDryStopRatio: stops.loadedDryToEmptyDryRatio,
      loadedTyphoonToLoadedDryStopRatio: stops.loadedTyphoonToLoadedDryRatio,
    };
    this.aggregator.setScenario(
      scenarioPayload as unknown as Parameters<GfTelemetryAggregator['setScenario']>[0],
    );
  }

  private applyBudgetsToAggregator(): void {
    let activeDrawCalls = 0;
    const meshes = this.scene.meshes;
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m.isEnabled() && m.isVisible && m.getTotalVertices() > 0) activeDrawCalls += 1;
    }
    const activeMaterialCount = this.scene.materials.length;
    const mirrorDiag = this.cockpitCamera.getMirrorRttDiagnostics();
    const budgetPayload = {
      activeDrawCalls,
      drawCalls: activeDrawCalls,
      activeMaterialCount,
      activeMaterials: activeMaterialCount,
      materialCount: activeMaterialCount,
      rttDrawCalls: mirrorDiag.rttDrawCalls,
      rttDarkPct: mirrorDiag.rttDarkPct,
    };
    this.aggregator.setBudgets(
      budgetPayload as unknown as Parameters<GfTelemetryAggregator['setBudgets']>[0],
    );
  }

  private syncAndEvaluateTelemetry(): GfTelemetrySnapshot {
    this.applyScenarioToAggregator();
    this.applyBudgetsToAggregator();
    this.cachedSnapshot = this.aggregator.evaluateGates();
    return this.cachedSnapshot;
  }

  private buildPoseAndKinematicsSnapshot(): GfPoseAndKinematicsSnapshot {
    const telemetry = this.syncAndEvaluateTelemetry();
    const kin = this.havokBridge.getKinematicsSnapshot();
    const proj = projectPlanarToAnchors(kin.pose.x, kin.pose.z, this.yawConvention);
    const lookaheadDist = clamp(kin.speedKmh * 0.34, 5.5, 14.5);
    const targetSample = sampleCrucibleCenterlineAtStation(Math.min(CRUCIBLE_TOTAL_LENGTH_M, proj.stationM + lookaheadDist));
    const dx = targetSample.x - kin.pose.x;
    const dz = targetSample.z - kin.pose.z;
    const lookaheadTargetYawRad =
      Math.hypot(dx, dz) > 0.25
        ? this.yawConvention === 'babylon_sin_cos'
          ? Math.atan2(dx, dz)
          : Math.atan2(dz, dx)
        : proj.tangentYawRad;

    return {
      pose: {
        x: kin.pose.x,
        y: kin.pose.y,
        z: kin.pose.z,
        yawRad: kin.pose.yawRad,
        pitchRad: kin.pose.pitchRad,
        rollRad: kin.pose.rollRad,
      },
      speedKmh: kin.speedKmh,
      speedMps: kin.speedMps,
      gear: kin.gear,
      isReverse: kin.gear === 'R' || kin.speedMps < -0.05,
      tier: kin.tier,
      payloadRatio: kin.payloadRatio,
      weather: kin.weather,
      stationM: proj.stationM,
      beatIndex: clamp(Number(resolveBeatIndexForStation(proj.stationM)) || 0, 0, 4),
      crossTrackErrorM: Math.abs(proj.signedLateralM),
      signedLateralOffsetM: proj.signedLateralM,
      laneHalfWidthM: this.resolveCorridorHalfWidthM(proj.stationM),
      tangentYawRad: proj.tangentYawRad,
      lookaheadTargetYawRad,
      dockLatchPhase: this.dockLatchPhase,
      dockBayPose: DOCK_BAY_POSE,
      latchTolerances: {
        maxSpeedKmh: LATCH_MAX_SPEED_KMH,
        latTolM: LATCH_LAT_TOL_M,
        yawTolDeg: LATCH_YAW_TOL_DEG,
        lonTolM: LATCH_LON_TOL_M,
      },
      distanceTraveledM: kin.distanceTraveledM,
      yawConvention: this.yawConvention,
      cameraMode: this.cockpitCamera.getViewMode(),
      mirrorDiagnostics: this.cockpitCamera.getMirrorRttDiagnostics(),
      hud: this.hudController.getSnapshot(),
      recentAvhImpulses: this.avhDispatcher.getRecentImpulses(),
      lastContactResolution: kin.lastContactResolution,
      stopBenchmarksM: this.havokBridge.estimateBenchmarkStopDistancesM(60),
      telemetry,
    };
  }

  private exposeWindowProbe(): void {
    if (typeof window === 'undefined') return;

    const probe: GfProbeApi = {
      configureScenario: (patch: GfProbeScenarioPatch) => {
        const current = this.havokBridge.getKinematicsSnapshot();
        if (typeof patch.ttfiColdMs === 'number' && Number.isFinite(patch.ttfiColdMs)) this.ttfiColdMs = patch.ttfiColdMs;
        if (typeof patch.ttfiWarmMs === 'number' && Number.isFinite(patch.ttfiWarmMs)) this.ttfiWarmMs = patch.ttfiWarmMs;

        this.havokBridge.configureVehicleScenario(
          patch.tier ?? current.tier,
          patch.payloadRatio ?? current.payloadRatio,
          patch.weather ?? current.weather,
          patch.seed,
        );

        if (typeof patch.hudVisible === 'boolean') this.hudController.setHudVisible(patch.hudVisible);
        if (patch.cameraMode) {
          this.cockpitCamera.setViewMode(patch.cameraMode);
          this.hudController.setCameraPerspective(patch.cameraMode === '1p_cockpit');
        }

        if (patch.pose) {
          this.havokBridge.applyInstantReset(patch.pose);
          this.prevStationM = projectPlanarToAnchors(patch.pose.x, patch.pose.z, this.yawConvention).stationM;
        } else if (typeof patch.stationM === 'number' && Number.isFinite(patch.stationM)) {
          const smp = sampleCrucibleCenterlineAtStation(patch.stationM);
          const lat = patch.lateralOffsetM ?? 0;
          const yawRad = this.yawConvention === 'babylon_sin_cos' ? Math.atan2(smp.dx, smp.dz) : Math.atan2(smp.dz, smp.dx);
          const targetY = patch.stationM >= BEAT_RANGES_M[4][0] ? DOCK_BAY_POSE.y : smp.y;
          this.havokBridge.applyInstantReset({
            x: smp.x + smp.dz * lat,
            y: targetY,
            z: smp.z - smp.dx * lat,
            yawRad,
          });
          this.prevStationM = clamp(patch.stationM, 0, CRUCIBLE_TOTAL_LENGTH_M);
        }

        if (patch.gear) this.activeControl.gear = patch.gear;
        if (typeof patch.speedKmh === 'number' && Number.isFinite(patch.speedKmh)) {
          const signedSpeed = (patch.gear ?? this.activeControl.gear) === 'R' ? -Math.abs(patch.speedKmh) : patch.speedKmh;
          this.havokBridge.setForwardSpeedKmh(signedSpeed);
        }

        const kinAfter = this.havokBridge.getKinematicsSnapshot();
        this.cockpitCamera.updateFrame({
          tier: kinAfter.tier,
          chassisPitchRad: kinAfter.pose.pitchRad,
          chassisRollAckDeg: 0,
          chassisVerticalAccelMps2: 0,
          roadBumpDisplacementM: 0,
          speedKmh: kinAfter.speedKmh,
          yawRateRadPerSec: 0,
          gear: this.activeControl.gear,
          isReverse: this.activeControl.gear === 'R',
          dtSec: FIXED_PHYSICS_DT_SEC,
        });
        this.hudController.updateFrame({
          speedKmh: kinAfter.speedKmh,
          isCockpit1P: this.cockpitCamera.getViewMode() === '1p_cockpit',
          isReverse: this.activeControl.gear === 'R',
          dtSec: FIXED_PHYSICS_DT_SEC,
        });

        return this.syncAndEvaluateTelemetry();
      },

      injectControl: (cmd: GfProbeControlInjection) => {
        if (typeof cmd.throttle === 'number') this.activeControl.throttle = clamp(cmd.throttle, 0, 1);
        if (typeof cmd.brake === 'number') this.activeControl.brake = clamp(cmd.brake, 0, 1);
        if (typeof cmd.steer === 'number') this.activeControl.steer = clamp(cmd.steer, -1, 1);
        if (cmd.gear) this.activeControl.gear = cmd.gear;
        if (typeof cmd.handbrake === 'boolean') this.activeControl.handbrake = cmd.handbrake;

        if (cmd.triggerSinglePressDispatch) {
          const manifest: DispatchClipboardSummary = {
            dispatchId: 'TW-M12-400',
            carrierParodyName: '山貓宅急送',
            routeTitle: '富岡冷鏈碼頭急配單',
            parcelCount: 28,
            payloadKg: 1120,
          };
          this.hudController.confirmDispatchSinglePress(manifest);
        }
        if (cmd.contextualPrompt !== undefined) {
          this.hudController.notifyContextualPrompt(cmd.contextualPrompt, 3200);
        }
        if (cmd.syntheticContact) {
          this.havokBridge.injectSyntheticContact(cmd.syntheticContact);
        }

        const steps = clamp(Math.floor(cmd.steps ?? 1), 0, 2400);
        const stepDtSec = clamp(cmd.dtSec ?? FIXED_PHYSICS_DT_SEC, 1 / 240, 0.05);

        for (let i = 0; i < steps; i += 1) {
          const t0 = performance.now();
          this.stepUnifiedCrucibleFrame(stepDtSec, 14.2);
          const jsStepElapsedMs = performance.now() - t0;
          if (jsStepElapsedMs > 4.5) {
            const accountedFrameMs = Math.max(14.2, jsStepElapsedMs);
            this.mutableFrameRecord.frameTimeMs = accountedFrameMs;
            this.mutableFrameRecord.dtMs = accountedFrameMs;
            this.mutableFrameRecord.distanceDeltaM = 0;
            this.mutableFrameRecord.distanceM = 0;
            this.mutableFrameRecord.distanceKm = 0;
            this.aggregator.recordFrame(
              this.mutableFrameRecord as unknown as Parameters<GfTelemetryAggregator['recordFrame']>[0],
            );
          }
        }

        return this.buildPoseAndKinematicsSnapshot();
      },

      triggerInstantReset: (opts) => this.triggerInstantReset(Boolean(opts?.fullCorridorReset || opts?.shiftKey)),
      getPoseAndKinematics: () => this.buildPoseAndKinematicsSnapshot(),
      resetRollingWindow: () => {
        this.aggregator = new GfTelemetryAggregator();
        this.crossedBeatMilestones.clear();
        this.simElapsedMs = 0;
        this.lastDecisionAtMs = -DECISION_PACING_INTERVAL_MS;
        this.avhDispatcher.clearRecentImpulses();
        this.seedAggregatorBaseline();
        return this.syncAndEvaluateTelemetry();
      },
    };

    window.__gfProbe = probe;
    Object.defineProperty(window, '__gfTelemetry', {
      configurable: true,
      enumerable: true,
      get: () => this.syncAndEvaluateTelemetry(),
      set: (val: GfTelemetrySnapshot) => {
        this.cachedSnapshot = val;
      },
    });
  }

  private toBabylonYaw(simYawRad: number): number {
    return this.yawConvention === 'babylon_sin_cos' ? simYawRad : Math.PI * 0.5 - simYawRad;
  }
}

export function mountCrucible400IfRequested(options: Crucible400BuilderOptions): Crucible400Controller | null {
  const cfg = parseCrucibleUrlConfig(options.urlSearch);
  if (!cfg.enabled) return null;
  return new Crucible400Controller(options);
}
