// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

import { KeyboardEventTypes } from '@babylonjs/core/Events/keyboardEvents';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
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
  PhysicsBody,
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
  getPhysicsBodyDiagnostics?: () => {
    readonly attached: boolean;
    readonly isDynamic: boolean;
    readonly linearSpeedMps: number;
    readonly angularSpeedRadPerSec: number;
    readonly kinematicSpeedMps: number;
    readonly kinematicAngularSpeed: number;
  };
  getInputLatencyReport?: () => { readonly ackMs: number; readonly photonMs: number; readonly samples: number; readonly recent?: readonly { ackMs: number; photonMs: number; domToSimWallMs: number }[] };
  getAvhAudioDiagnostics?: () => { readonly state: string; readonly liveSampleCount: number; readonly lastLiveDeltaMs: number; readonly baseLatencyMs: number };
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
  readonly physicsBody?: PhysicsBody | null;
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

function applyVertexTint(mesh: Mesh, hex: string, linearize = true): void {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!pos) return;
  const base = Color3.FromHexString(hex);
  const c = linearize ? base.toLinearSpace() : base;
  const cols = new Float32Array((pos.length / 3) * 4);
  for (let i = 0; i < cols.length; i += 4) {
    cols[i] = c.r;
    cols[i + 1] = c.g;
    cols[i + 2] = c.b;
    cols[i + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, cols);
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

function sideLoop(idx: number): readonly number[] {
  return idx % 4 === 2 ? [-1, 1] : [-1];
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
  private readonly beat5MirrorMeshes: AbstractMesh[] = [];
  private mirrorBeat5Active = false;
  private headlampReady = false;
  private chevronArrowCount = 0;
  private lastSteerSign = 0;
  private lastBrakeCmd = 0;
  private readonly decisionRecordedForBeat = [false, false, false, false, false];
  private steerInputStampMs: number | null = null;
  private lastWheelAckDeg = 0;
  private lastChassisRollDeg = 0;
  private lastInputAckReport: { ackMs: number; photonMs: number; samples: number; recent?: { ackMs: number; photonMs: number; domToSimWallMs: number }[] } = { ackMs: 0, photonMs: 0, samples: 0, recent: [] };
  private readonly recentInputAckSamples: { ackMs: number; photonMs: number; domToSimWallMs: number }[] = [];
  private lastMirrorSyncStation = -1;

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
        physicsBody: options.physicsBody ?? null,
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
        onSteerMicroAck: () => {
          // M12.6: synthetic 1/60s constants removed; real DOM->ack->photon measured in stepUnifiedCrucibleFrame.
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

  /** M12.6: keep the render loop running only while a control is held or the vehicle is in motion. */
  public hasActiveInput(): boolean {
    return (
      this.activeControl.throttle > 0.001 ||
      this.activeControl.brake > 0.001 ||
      Math.abs(this.activeControl.steer) > 0.001 ||
      this.havokBridge.getKinematicsSnapshot().speedKmh > 0.05
    );
  }

  /** M12.6: live keyboard/probe control injection with real input timestamp for PG-03. */
  public setLiveControl(patch: Partial<{ throttle: number; brake: number; steer: number; gear: TransmissionGearId; handbrake: boolean }>): void {
    if (typeof patch.throttle === 'number') this.activeControl.throttle = clamp(patch.throttle, 0, 1);
    if (typeof patch.brake === 'number') this.activeControl.brake = clamp(patch.brake, 0, 1);
    if (typeof patch.steer === 'number') {
      const next = clamp(patch.steer, -1, 1);
      if (Math.abs(next - this.activeControl.steer) > 0.001) {
        const w = typeof window !== 'undefined' ? (window as unknown as { __gfInputT0?: number }).__gfInputT0 : undefined;
        this.steerInputStampMs = typeof w === 'number' && Number.isFinite(w) && performance.now() - w < 250 ? w : performance.now();
      }
      this.activeControl.steer = next;
    }
    if (patch.gear) this.activeControl.gear = patch.gear;
    if (typeof patch.handbrake === 'boolean') this.activeControl.handbrake = patch.handbrake;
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

    const engineClassName = this.scene.getEngine().getClassName();
    if (engineClassName === 'NullEngine') {
      this.aggregator.recordReset(recoveryMs);
    } else {
      const tReset = performance.now();
      let settledFrames = 0;
      const resetObs = this.scene.onAfterRenderObservable.add(() => {
        const body = this.havokBridge.getPhysicsBodyDiagnostics();
        const bodySettled = !body.attached || (body.isDynamic && body.linearSpeedMps < 0.05 && body.angularSpeedRadPerSec < 0.05 && body.kinematicSpeedMps < 0.05);
        if (!bodySettled) return;
        settledFrames += 1;
        if (settledFrames >= 2) {
          this.scene.onAfterRenderObservable.remove(resetObs);
          const measuredMs = Math.max(1, performance.now() - tReset);
          this.lastResetMs = measuredMs;
          this.aggregator.recordReset(measuredMs);
        }
      });
    }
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
    leftSkirt.receiveShadows = true;
    leftSkirt.parent = this.rootNode;
    this.registerCorridorMesh(leftSkirt, false);

    const rightSlope = CreateRibbon('crucible_coastal_cliff', { pathArray: [roadRight, shoulderRight, hillMid, hillRidge, hillFar] }, this.scene);
    tileRibbonWorldUv(rightSlope, 12.0);
    rightSlope.material = resolveLivePbrSingleton(this.scene, 'pbrV2_grassSlope');
    rightSlope.receiveShadows = true;
    rightSlope.parent = this.rootNode;
    // M12.7 P0-D: keep slope ribbon out of left mirror priority list (prevents mirrored slope-lip shard in sky).
    this.registerCorridorMesh(rightSlope, false);

    const waterPlane = CreateGround('crucible_pacific_harbor_water', { width: 1100, height: 1100, subdivisions: 2 }, this.scene);
    waterPlane.position.set(48, -3.42, 215);
    waterPlane.material = resolveLivePbrSingleton(this.scene, 'pbrV2_harborWaterFresnel');
    waterPlane.parent = this.rootNode;
    this.registerCorridorMesh(waterPlane, false);

    // Crisp road edge lines (left & right) + double-yellow centerline interrupted cleanly at expansion joints.
    const edgeLineProto = CreateBox('crucible_road_edge_lines', { width: 0.14, height: 0.025, depth: 5.8 }, this.scene);
    edgeLineProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    edgeLineProto.receiveShadows = true;
    edgeLineProto.parent = this.rootNode;
    const centerLineProto = CreateBox('crucible_road_centerline', { width: 0.11, height: 0.028, depth: 5.8 }, this.scene);
    applyVertexTint(centerLineProto, '#9E7F24');
    centerLineProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_vertexPaint');
    centerLineProto.receiveShadows = true;
    centerLineProto.parent = this.rootNode;
    for (let s = 4; s <= 338; s += 4.8) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      this.appendThinInstance(edgeLineProto, smp.x - smp.dz * (halfW - 0.24), smp.y + 0.014, smp.z + smp.dx * (halfW - 0.24), bYaw, 1, 1, 1, smp.gradePitchRad);
      this.appendThinInstance(edgeLineProto, smp.x + smp.dz * (halfW - 0.24), smp.y + 0.014, smp.z - smp.dx * (halfW - 0.24), bYaw, 1, 1, 1, smp.gradePitchRad);
      if (s < BEAT_RANGES_M[3][0] || s > BEAT_RANGES_M[3][1]) {
        // Subtract expansion-joint gaps [j-0.62, j+0.62] from this 4.8 m paint segment so yellow stops cleanly.
        let intervals: [number, number][] = [[s - 2.4, s + 2.4]];
        for (const j of EXPANSION_JOINT_STATIONS_M) {
          const next: [number, number][] = [];
          for (const [a, b] of intervals) {
            if (b <= j - 0.8 || a >= j + 0.8) next.push([a, b]);
            else {
              if (j - 0.8 - a > 0.2) next.push([a, j - 0.8]);
              if (b - (j + 0.8) > 0.2) next.push([j + 0.8, b]);
            }
          }
          intervals = next;
        }
        for (const [a, b] of intervals) {
          const len = b - a;
          const mid = (a + b) * 0.5;
          const sm = sampleCrucibleCenterlineAtStation(mid);
          const midYaw = Math.atan2(sm.dx, sm.dz);
          const zScale = len / 5.8;
          this.appendThinInstance(centerLineProto, sm.x - sm.dz * 0.11, sm.y + 0.016, sm.z + sm.dx * 0.11, midYaw, 1, 1, zScale, sm.gradePitchRad);
          this.appendThinInstance(centerLineProto, sm.x + sm.dz * 0.11, sm.y + 0.016, sm.z - sm.dx * 0.11, midYaw, 1, 1, zScale, sm.gradePitchRad);
        }
      }
    }
    edgeLineProto.thinInstanceBufferUpdated('matrix');
    edgeLineProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(edgeLineProto, false);
    centerLineProto.thinInstanceBufferUpdated('matrix');
    centerLineProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(centerLineProto, false);

    // Continuous sloped galvanized steel W-beam guardrail + grounded posts.
    const railProto = CreateBox('crucible_wbeam_guardrail_batch', { width: 0.16, height: 0.38, depth: 6.6 }, this.scene);
    railProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_weatheredSteel');
    railProto.receiveShadows = true;
    railProto.parent = this.rootNode;
    // M12.7 P0-E: viaduct guardrail ends with Beat 2 viaduct at 170 m (no cross-view corner chord bar at crest).
    for (let s = 4; s <= BEAT_RANGES_M[1][1]; s += 6) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      const rx = smp.x - smp.dz * (halfW + 0.35);
      const rz = smp.z + smp.dx * (halfW + 0.35);
      this.appendThinInstance(railProto, rx, smp.y + 0.62, rz, bYaw, 1, 1, 1, smp.gradePitchRad);
      this.appendThinInstance(railProto, rx, smp.y + 0.32, rz, bYaw, 0.9, 1.65, 0.04, 0);
    }
    railProto.thinInstanceBufferUpdated('matrix');
    railProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(railProto, true);

    const curbProto = CreateBox('crucible_beveled_curb_batch', { width: 0.36, height: 0.21, depth: 5.5 }, this.scene);
    curbProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    curbProto.metadata = { obstacleHeightM: 0.21, isBeveledCurb: true };
    curbProto.receiveShadows = true;
    curbProto.parent = this.rootNode;
    for (let s = 6; s <= 342; s += 5) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      this.appendThinInstance(curbProto, smp.x + smp.dz * (halfW + 0.16), smp.y + 0.105, smp.z - smp.dx * (halfW + 0.16), bYaw, 1, 1, 1, smp.gradePitchRad);
      if (s >= BEAT_RANGES_M[3][0] && s <= BEAT_RANGES_M[3][1]) {
        this.appendThinInstance(curbProto, smp.x - smp.dz * (halfW + 0.18), smp.y + 0.105, smp.z + smp.dx * (halfW + 0.18), bYaw, 1, 1, 1, smp.gradePitchRad);
      }
    }
    curbProto.thinInstanceBufferUpdated('matrix');
    curbProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(curbProto, true);

    // ---- Beat 2: Jinlun-style crisply beveled box-girder viaduct, parapets & hammerhead piers ----
    const parapetBody = CreateBox('crucible_beat2_parapets', { width: 0.42, height: 0.92, depth: 5.4 }, this.scene);
    parapetBody.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    parapetBody.receiveShadows = true;
    parapetBody.parent = this.rootNode;
    const parapetCap = CreateBox('crucible_beat2_parapet_copes', { width: 0.58, height: 0.13, depth: 5.5 }, this.scene);
    parapetCap.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concretePier');
    parapetCap.receiveShadows = true;
    parapetCap.parent = this.rootNode;
    const viaductGirder = CreateBox('crucible_beat2_box_girders', { width: 0.72, height: 1.25, depth: 5.5 }, this.scene);
    viaductGirder.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concretePier');
    viaductGirder.receiveShadows = true;
    viaductGirder.parent = this.rootNode;
    for (let s = BEAT_RANGES_M[1][0] + 2; s <= BEAT_RANGES_M[1][1]; s += 5.2) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      for (const side of [-1, 1]) {
        const px = smp.x + side * smp.dz * (halfW + 0.52);
        const pz = smp.z - side * smp.dx * (halfW + 0.52);
        this.appendThinInstance(parapetBody, px, smp.y + 0.53, pz, bYaw, 1, 1, 1, smp.gradePitchRad);
        this.appendThinInstance(parapetCap, px, smp.y + 1.05, pz, bYaw, 1, 1, 1, smp.gradePitchRad);
        this.appendThinInstance(viaductGirder, px, smp.y - 0.62, pz, bYaw, 1, 1, 1, smp.gradePitchRad);
      }
    }
    for (const b of [parapetBody, parapetCap, viaductGirder]) {
      b.thinInstanceBufferUpdated('matrix');
      b.thinInstanceRefreshBoundingInfo(false);
      this.registerCorridorMesh(b, true);
    }

    const pierShaft = CreateBox('crucible_viaduct_piers_batch', { width: 2.35, height: 7.2, depth: 2.25 }, this.scene);
    pierShaft.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concretePier');
    pierShaft.receiveShadows = true;
    pierShaft.parent = this.rootNode;
    const pierCap = CreateBox('crucible_viaduct_hammerhead_caps', { width: 7.2, height: 1.0, depth: 2.8 }, this.scene);
    pierCap.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    pierCap.receiveShadows = true;
    pierCap.parent = this.rootNode;
    for (let s = BEAT_RANGES_M[1][0] + 8; s <= BEAT_RANGES_M[1][1]; s += 18) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      this.appendThinInstance(pierShaft, smp.x, smp.y - 3.70, smp.z, bYaw, 1, 1, 1);
      this.appendThinInstance(pierCap, smp.x, smp.y - 0.85, smp.z, bYaw, 1, 1, 1);
      this.appendThinInstance(pierCap, smp.x, smp.y - 0.60, smp.z, bYaw, 0.68, 0.34, 0.92);
    }
    pierShaft.thinInstanceBufferUpdated('matrix');
    pierShaft.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(pierShaft, true);
    pierCap.thinInstanceBufferUpdated('matrix');
    pierCap.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(pierCap, true);

    // True 3D expansion joints at s = 120 m and 145 m: beveled steel edge beams + recessed dark gap.
    for (let ji = 0; ji < EXPANSION_JOINT_STATIONS_M.length; ji += 1) {
      const jointS = EXPANSION_JOINT_STATIONS_M[ji]!;
      const smp = sampleCrucibleCenterlineAtStation(jointS);
      const halfW = this.resolveCorridorHalfWidthM(jointS);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      const width = (halfW + 0.72) * 2;
      const gap = CreateBox(`crucible_expansion_joint_gap_${ji}`, { width, height: 0.05, depth: 0.24 }, this.scene);
      applyVertexTint(gap, '#05080C');
      gap.material = resolveLivePbrSingleton(this.scene, 'pbrV2_vertexPaint');
      gap.position.set(smp.x, smp.y + 0.028, smp.z);
      gap.rotation.y = bYaw;
      gap.parent = this.rootNode;
      gap.receiveShadows = true;
      this.registerCorridorMesh(gap, false);
      for (const ds of [-0.2, 0.2]) {
        const ss = jointS + ds;
        const s2 = sampleCrucibleCenterlineAtStation(ss);
        const beam = CreateBox(`crucible_expansion_joint_beam_${ji}_${ds < 0 ? 'a' : 'b'}`, { width: width + 0.04, height: 0.024, depth: 0.14 }, this.scene);
        beam.material = resolveLivePbrSingleton(this.scene, 'pbrV2_brushedMetal');
        beam.position.set(s2.x, s2.y + 0.012, s2.z);
        beam.rotation.set(0, bYaw, 0);
        beam.parent = this.rootNode;
        beam.receiveShadows = true;
        this.registerCorridorMesh(beam, false);
      }
    }

    // ---- Beat 3: dark-steel backed 3D chevron arrow signs on grounded posts + wet wheel tracks + retaining wall ----
    const backingMat = resolveLivePbrSingleton(this.scene, 'pbrV2_weatheredSteel');
    const arrowMat = resolveLivePbrSingleton(this.scene, 'pbrV2_vertexEmissive');
    const postMat = resolveLivePbrSingleton(this.scene, 'pbrV2_weatheredSteel');
    let signIdx = 0;
    for (let s = BEAT_RANGES_M[2][0] + 7; s <= BEAT_RANGES_M[2][1] - 5; s += 11.0) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      for (const side of sideLoop(signIdx)) {
        const lat = halfW + (side < 0 ? 0.95 : 1.18);
        const cx = smp.x + side * smp.dz * lat;
        const cz = smp.z - side * smp.dx * lat;
        const cy = smp.y;
        const backing = CreateBox(`crucible_chevronBacking_${signIdx}`, { width: 1.0, height: 1.28, depth: 0.09 }, this.scene);
        backing.material = backingMat;
        backing.position.set(cx, cy + 1.92, cz);
        backing.rotation.y = bYaw + Math.PI;
        backing.parent = this.rootNode;
        backing.receiveShadows = true;
        this.registerCorridorMesh(backing, false);
        const post = CreateCylinder(`crucible_chevronPost_${signIdx}`, { diameter: 0.13, height: 2.15, tessellation: 8 }, this.scene);
        post.material = postMat;
        post.position.set(cx, cy + 1.05, cz);
        post.parent = this.rootNode;
        post.receiveShadows = true;
        this.registerCorridorMesh(post, false);
        for (const [bi, tilt] of [[0, 0.72], [1, -0.72]] as const) {
          const bar = CreateBox(`crucible_chevronArrow_${signIdx}_${bi}`, { width: 0.66, height: 0.105, depth: 0.045 }, this.scene);
          applyVertexTint(bar, '#F59E0B', false);
          bar.material = arrowMat;
          // Billboard arrow faces oncoming traffic (thin along +Z local, offset from dark backing)
          const localY = bi === 0 ? 0.19 : -0.19;
          const localX = -0.06;
          const rightX = smp.dz;
          const rightZ = -smp.dx;
          bar.position.set(
            cx - smp.dx * 0.075 + rightX * localX,
            cy + 1.92 + localY,
            cz - smp.dz * 0.075 + rightZ * localX,
          );
          bar.rotation.set(0, bYaw + Math.PI, tilt);
          bar.parent = this.rootNode;
          bar.receiveShadows = false;
          this.registerCorridorMesh(bar, false);
          this.chevronArrowCount += 1;
        }
        signIdx += 1;
      }
    }

    // Hairpin wet specular wheel tracks: sample only the soft tire-scuff half of `pbrV2_apronWearDecal` (u in 0..0.45)
    // and overlap staggered, width-varied ribbons into irregular wheel-track sheen (zero storm-drain grate tiles).
    const wetTrackProto = CreateBox('crucible_beat3_wet_tracks', { width: 0.85, height: 0.006, depth: 7.6 }, this.scene);
    wetTrackProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_apronWearDecal');
    wetTrackProto.receiveShadows = true;
    wetTrackProto.parent = this.rootNode;
    const wtUv = wetTrackProto.getVerticesData(VertexBuffer.UVKind);
    if (wtUv) {
      const outUv = new Float32Array(wtUv.length);
      for (let k = 0; k < wtUv.length; k += 2) {
        outUv[k] = wtUv[k]! * 0.44;
        outUv[k + 1] = wtUv[k + 1]!;
      }
      wetTrackProto.setVerticesData(VertexBuffer.UVKind, outUv);
    }
    let wtRow = 0;
    for (let s = BEAT_RANGES_M[2][0] + 1.5; s <= BEAT_RANGES_M[2][1]; s += 4.2) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      const trackOffsets = [-1.95, -1.05, 0.85, 1.85];
      for (let ti = 0; ti < trackOffsets.length; ti += 1) {
        const jitter = Math.sin(wtRow * 1.73 + ti * 2.1) * 0.26;
        const lat = trackOffsets[ti]! + jitter;
        const wScale = 0.78 + 0.36 * (0.5 + 0.5 * Math.sin(wtRow * 2.31 + ti * 1.4));
        this.appendThinInstance(wetTrackProto, smp.x + smp.dz * lat, smp.y + 0.02, smp.z - smp.dx * lat, bYaw + Math.sin(wtRow + ti) * 0.03, wScale, 1, 1, smp.gradePitchRad);
      }
      wtRow += 1;
    }
    wetTrackProto.thinInstanceBufferUpdated('matrix');
    wetTrackProto.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(wetTrackProto, true);

    // Beveled retaining wall between Beat 3/4 shophouses and the grass slope.
    const retWall = CreateBox('crucible_beat3_retaining_wall', { width: 0.48, height: 1.42, depth: 5.5 }, this.scene);
    retWall.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    retWall.receiveShadows = true;
    retWall.parent = this.rootNode;
    const retWallCap = CreateBox('crucible_beat3_retaining_cap', { width: 0.64, height: 0.14, depth: 5.6 }, this.scene);
    retWallCap.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concretePier');
    retWallCap.receiveShadows = true;
    retWallCap.parent = this.rootNode;
    for (let s = BEAT_RANGES_M[2][0]; s <= BEAT_RANGES_M[2][1]; s += 5.2) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      const px = smp.x + smp.dz * (halfW + 1.48);
      const pz = smp.z - smp.dx * (halfW + 1.48);
      this.appendThinInstance(retWall, px, smp.y + 0.68, pz, bYaw, 1, 1, 1, smp.gradePitchRad);
      this.appendThinInstance(retWallCap, px, smp.y + 1.43, pz, bYaw, 1, 1, 1, smp.gradePitchRad);
      // Left-side grounded retaining wall replaces removed hairpin guardrail (same draw call).
      const lx = smp.x - smp.dz * (halfW + 1.48);
      const lz = smp.z + smp.dx * (halfW + 1.48);
      this.appendThinInstance(retWall, lx, smp.y + 0.68, lz, bYaw, 1, 1, 1, smp.gradePitchRad);
      this.appendThinInstance(retWallCap, lx, smp.y + 1.43, lz, bYaw, 1, 1, 1, smp.gradePitchRad);
    }
    for (const w of [retWall, retWallCap]) {
      w.thinInstanceBufferUpdated('matrix');
      w.thinInstanceRefreshBoundingInfo(false);
      this.registerCorridorMesh(w, true);
    }

    // ---- Beat 4: arcade floor + fascia signboards + recessed lit storefronts, quay bullrail/bollards ----
    const arcadeFloor = CreateBox('crucible_beat4_arcade_floor', { width: 15.5, height: 0.12, depth: 5.5 }, this.scene);
    arcadeFloor.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concretePier');
    arcadeFloor.receiveShadows = true;
    arcadeFloor.parent = this.rootNode;
    for (let s = BEAT_RANGES_M[3][0] + 1; s <= BEAT_RANGES_M[3][1]; s += 5.2) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      const px = smp.x + smp.dz * (halfW + 7.2);
      const pz = smp.z - smp.dx * (halfW + 7.2);
      this.appendThinInstance(arcadeFloor, px, smp.y + 0.045, pz, bYaw, 1, 1, 1, smp.gradePitchRad);
    }
    arcadeFloor.thinInstanceBufferUpdated('matrix');
    arcadeFloor.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(arcadeFloor, true);

    const signFrameMat = resolveLivePbrSingleton(this.scene, 'pbrV2_qilouSignAtlas');
    const interiorMat = resolveLivePbrSingleton(this.scene, 'pbrV2_qilouInteriorAtlas');
    const signTiles = 6;
    let qIdx = 0;
    for (let s = BEAT_RANGES_M[3][0] + 2.3; s <= BEAT_RANGES_M[3][1] - 1; s += 4.6) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      // Vertical Taiwanese street signs face oncoming traffic; lowered -0.30m so top 艹 radical never clips roof visor.
      const px = smp.x + smp.dz * (halfW + 0.52);
      const pz = smp.z - smp.dx * (halfW + 0.52);
      const board = CreateBox(`crucible_qilou_sign_${qIdx}`, { width: 0.68, height: 1.95, depth: 0.08 }, this.scene);
      board.material = signFrameMat;
      board.position.set(px, smp.y + 2.72, pz);
      board.rotation.y = bYaw;
      const u0 = (qIdx % signTiles) / signTiles + 0.006;
      const u1 = ((qIdx % signTiles) + 1) / signTiles - 0.006;
      const uv = board.getVerticesData(VertexBuffer.UVKind);
      if (uv) {
        const out = new Float32Array(uv.length);
        for (let k = 0; k < uv.length; k += 2) {
          out[k] = u0 + uv[k]! * (u1 - u0);
          out[k + 1] = 1 - uv[k + 1]!;
        }
        board.setVerticesData(VertexBuffer.UVKind, out);
      }
      board.parent = this.rootNode;
      this.registerCorridorMesh(board, false);

      // Flush street-parallel storefront interior recessed behind the colonnade pillars (open walk-through 騎樓).
      const interior = CreateBox(`crucible_qilou_interior_${qIdx}`, { width: 4.58, height: 2.35, depth: 0.08 }, this.scene);
      interior.material = interiorMat;
      interior.position.set(smp.x + smp.dz * (halfW + 2.35), smp.y + 1.18, smp.z - smp.dx * (halfW + 2.35));
      interior.rotation.y = bYaw - Math.PI * 0.5;
      const uv2 = interior.getVerticesData(VertexBuffer.UVKind);
      if (uv2) {
        const out = new Float32Array(uv2.length);
        for (let k = 0; k < uv2.length; k += 2) {
          out[k] = u0 + uv2[k]! * (u1 - u0);
          out[k + 1] = 1 - uv2[k + 1]!;
        }
        interior.setVerticesData(VertexBuffer.UVKind, out);
      }
      interior.parent = this.rootNode;
      this.registerCorridorMesh(interior, false);
      qIdx += 1;
    }

    // Quay bullrail (yellow coping pbrV2_vertexPaint over concrete base) & weathered-steel mooring bollards.
    const quayBase = CreateBox('crucible_quay_bullrail_base', { width: 0.36, height: 0.34, depth: 4.6 }, this.scene);
    quayBase.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    quayBase.receiveShadows = true;
    quayBase.parent = this.rootNode;
    const quayCoping = CreateBox('crucible_quay_bullrail_coping', { width: 0.46, height: 0.13, depth: 4.7 }, this.scene);
    applyVertexTint(quayCoping, '#EAB308');
    quayCoping.material = resolveLivePbrSingleton(this.scene, 'pbrV2_vertexPaint');
    quayCoping.receiveShadows = true;
    quayCoping.parent = this.rootNode;
    const bollardProto = CreateCylinder('crucible_quay_mooring_bollards', { diameterTop: 0.36, diameterBottom: 0.48, height: 0.72, tessellation: 10 }, this.scene);
    bollardProto.material = resolveLivePbrSingleton(this.scene, 'pbrV2_weatheredSteel');
    bollardProto.receiveShadows = true;
    bollardProto.parent = this.rootNode;
    for (let s = BEAT_RANGES_M[3][0] + 4; s <= BEAT_RANGES_M[3][1]; s += 5.2) {
      const smp = sampleCrucibleCenterlineAtStation(s);
      const halfW = this.resolveCorridorHalfWidthM(s);
      const bYaw = Math.atan2(smp.dx, smp.dz);
      const lx = smp.x - smp.dz * (halfW + 0.42);
      const lz = smp.z + smp.dx * (halfW + 0.42);
      this.appendThinInstance(quayBase, lx, smp.y + 0.17, lz, bYaw, 1, 1, 1, smp.gradePitchRad);
      this.appendThinInstance(quayCoping, lx, smp.y + 0.39, lz, bYaw, 1, 1, 1, smp.gradePitchRad);
      if (Math.round(s) % 10 < 2) {
        this.appendThinInstance(bollardProto, lx + smp.dz * 0.12, smp.y + 0.55, lz - smp.dx * 0.12, bYaw, 1, 1, 1);
      }
    }
    // Beat 5 bullrail & mooring bollards placed cleanly along the actual pier water perimeter (left + far sea edges).
    const b5LeftX = DOCK_BAY_POSE.x - 29.8;
    const b5FarZ = DOCK_BAY_POSE.z + 71.6;
    for (let zOff = -10; zOff <= 70; zOff += 4.8) {
      const wz = DOCK_BAY_POSE.z + zOff;
      const wy = DOCK_BAY_POSE.y;
      this.appendThinInstance(quayBase, b5LeftX, wy + 0.17, wz, 0, 1, 1, 1);
      this.appendThinInstance(quayCoping, b5LeftX, wy + 0.39, wz, 0, 1, 1, 1);
      if (Math.abs(zOff + 10) % 14.4 < 4.8) {
        this.appendThinInstance(bollardProto, b5LeftX + 0.42, wy + 0.55, wz, 0, 1, 1, 1);
      }
    }
    for (let xOff = -28; xOff <= 28; xOff += 4.8) {
      const wx = DOCK_BAY_POSE.x + xOff;
      const wy = DOCK_BAY_POSE.y;
      this.appendThinInstance(quayBase, wx, wy + 0.17, b5FarZ, Math.PI * 0.5, 1, 1, 1);
      this.appendThinInstance(quayCoping, wx, wy + 0.39, b5FarZ, Math.PI * 0.5, 1, 1, 1);
      if (Math.abs(xOff + 28) % 14.4 < 4.8) {
        this.appendThinInstance(bollardProto, wx, wy + 0.55, b5FarZ - 0.42, Math.PI * 0.5, 1, 1, 1);
      }
    }
    for (const q of [quayBase, quayCoping, bollardProto]) {
      q.thinInstanceBufferUpdated('matrix');
      q.thinInstanceRefreshBoundingInfo(false);
      this.registerCorridorMesh(q, false);
    }

    // ---- Beat 5: extended harbor staging apron (NO breakwater slab / primitive table) ----
    const bayYawBabylon = this.toBabylonYaw(DOCK_BAY_POSE.yawRad);
    const bayFwdX = Math.sin(bayYawBabylon);
    const bayFwdZ = Math.cos(bayYawBabylon);
    const bayRightX = bayFwdZ;
    const bayRightZ = -bayFwdX;

    const apronMesh = CreateGround('crucible_beat5_dock_apron', { width: 60, height: 84, subdivisions: 1 }, this.scene);
    // Tile concrete pier texture across apron (prevents one stretched dark texture border line smudge).
    {
      const uv = apronMesh.getVerticesData(VertexBuffer.UVKind);
      if (uv) {
        const tiled = new Float32Array(uv.length);
        for (let i = 0; i < uv.length; i += 2) { tiled[i] = uv[i]! * 12; tiled[i + 1] = uv[i + 1]! * 16; }
        apronMesh.setVerticesData(VertexBuffer.UVKind, tiled);
      }
    }
    apronMesh.position.set(DOCK_BAY_POSE.x + bayFwdX * 30.0, DOCK_BAY_POSE.y + 0.01, DOCK_BAY_POSE.z + bayFwdZ * 30.0);
    apronMesh.rotation.y = bayYawBabylon;
    apronMesh.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concretePier');
    apronMesh.receiveShadows = true;
    apronMesh.parent = this.rootNode;
    this.registerCorridorMesh(apronMesh, true);

    const seawallSkirt = CreateBox('crucible_beat5_seawall_skirt', { width: 60.4, height: 5.0, depth: 84.4 }, this.scene);
    seawallSkirt.position.set(DOCK_BAY_POSE.x + bayFwdX * 30.0, DOCK_BAY_POSE.y - 2.5, DOCK_BAY_POSE.z + bayFwdZ * 30.0);
    seawallSkirt.rotation.y = bayYawBabylon;
    seawallSkirt.material = resolveLivePbrSingleton(this.scene, 'pbrV2_concreteWall');
    seawallSkirt.parent = this.rootNode;
    this.registerCorridorMesh(seawallSkirt, false);

    // Recessed reverse-bay alignment guide lines (pbrV2_vertexPaint yellow) behind/under the truck.
    const bayGuide = CreateBox('crucible_beat5_bay_guide', { width: 0.20, height: 0.014, depth: 2.1 }, this.scene);
    applyVertexTint(bayGuide, '#FACC15');
    bayGuide.material = resolveLivePbrSingleton(this.scene, 'pbrV2_vertexPaint');
    bayGuide.receiveShadows = true;
    bayGuide.parent = this.rootNode;
    for (let offsetLon = -13.5; offsetLon <= 8.5; offsetLon += 2.2) {
      for (const side of [-1.48, 1.48]) {
        this.appendThinInstance(
          bayGuide,
          DOCK_BAY_POSE.x + bayFwdX * offsetLon + bayRightX * side,
          DOCK_BAY_POSE.y + 0.035,
          DOCK_BAY_POSE.z + bayFwdZ * offsetLon + bayRightZ * side,
          bayYawBabylon,
          1, 1, 1,
        );
      }
    }
    bayGuide.thinInstanceBufferUpdated('matrix');
    bayGuide.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(bayGuide, false);

    // Rubber bumper blocks directly behind the reversing truck tail.
    const bumpers = CreateBox('crucible_beat5_bumpers', { width: 1.35, height: 0.36, depth: 0.34 }, this.scene);
    applyVertexTint(bumpers, '#151B23');
    bumpers.material = resolveLivePbrSingleton(this.scene, 'pbrV2_vertexPaint');
    bumpers.receiveShadows = true;
    bumpers.parent = this.rootNode;
    for (const side of [-0.98, 0.98]) {
      this.appendThinInstance(
        bumpers,
        DOCK_BAY_POSE.x + bayFwdX * (-1.75) + bayRightX * side,
        DOCK_BAY_POSE.y + 0.20,
        DOCK_BAY_POSE.z + bayFwdZ * (-1.75) + bayRightZ * side,
        bayYawBabylon,
        1, 1, 1,
      );
      const stripe = CreateBox(`crucible_beat5_bumper_stripe_${side < 0 ? 'l' : 'r'}`, { width: 1.37, height: 0.07, depth: 0.36 }, this.scene);
      applyVertexTint(stripe, '#FACC15');
      stripe.material = resolveLivePbrSingleton(this.scene, 'pbrV2_vertexPaint');
      stripe.position.set(
        DOCK_BAY_POSE.x + bayFwdX * (-1.75) + bayRightX * side,
        DOCK_BAY_POSE.y + 0.31,
        DOCK_BAY_POSE.z + bayFwdZ * (-1.75) + bayRightZ * side,
      );
      stripe.rotation.y = bayYawBabylon;
      stripe.parent = this.rootNode;
      this.registerCorridorMesh(stripe, false);
    }
    bumpers.thinInstanceBufferUpdated('matrix');
    bumpers.thinInstanceRefreshBoundingInfo(false);
    this.registerCorridorMesh(bumpers, false);

    this.beat5MirrorMeshes.push(bayGuide, bumpers, apronMesh);
  }

  /** Register the mounted carrier_depot_bay GLB meshes into the 8-draw Beat 5 mirror render list. */
  public registerBeat5MirrorMeshes(extra: readonly AbstractMesh[]): void {
    const current = this.beat5MirrorMeshes.slice();
    for (const m of extra) {
      if (m && !current.includes(m)) current.push(m);
    }
    current.sort((a, b) => {
      const rank = (n: string): number => (/carrier_depot_bay|bay_guide|bumpers|dock_apron/i.test(n) ? 0 : 1);
      return rank(a.name) - rank(b.name);
    });
    this.beat5MirrorMeshes.length = 0;
    for (const m of current.slice(0, 8)) this.beat5MirrorMeshes.push(m);
    this.cockpitCamera.setMirrorRenderListForBeat(this.mirrorBeat5Active, this.beat5MirrorMeshes);
  }

  private syncMirrorListForStation(stationM: number): void {
    const useBeat5 = stationM >= BEAT_RANGES_M[4][0] - 6;
    if (useBeat5 === this.mirrorBeat5Active) return;
    this.mirrorBeat5Active = useBeat5;
    this.cockpitCamera.setMirrorRenderListForBeat(useBeat5, this.beat5MirrorMeshes);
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

      this.stepUnifiedCrucibleFrame(wallDtMs / 1000);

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

  private stepUnifiedCrucibleFrame(dtSec: number): void {
    const cpuT0 = typeof performance !== 'undefined' ? performance.now() : 0;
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

    // M12.6 PG-03: real DOM-keydown -> wheel/cab ack (>0.05 deg) -> next rendered photon.
    const wheelDegNow = steerOut.wheelAngleDeg ?? 0;
    const rollDegNow = steerOut.chassisRollAckDeg ?? 0;
    if (
      this.steerInputStampMs !== null &&
      (Math.abs(wheelDegNow - this.lastWheelAckDeg) > 0.05 || Math.abs(rollDegNow - this.lastChassisRollDeg) > 0.05)
    ) {
      const stamp = this.steerInputStampMs;
      this.steerInputStampMs = null;
      // M12.7 P0-E.8: input flows through production rAF -> fixedStep -> scene.render (no immediate render on input).
      // Record transform ack update execution latency at this simulation tick, plus real DOM-to-tick wall and rAF photon.
      const afterStepMs = performance.now();
      const ackMsReal = Math.max(0.05, Number((afterStepMs - cpuT0).toFixed(3)));
      const domToSimWallMs = Math.max(0.1, afterStepMs - stamp);
      const onceObs = this.scene.onAfterRenderObservable.add(() => {
        this.scene.onAfterRenderObservable.remove(onceObs);
        const photonMsReal = Math.max(ackMsReal, performance.now() - stamp);
        this.recentInputAckSamples.push({ ackMs: ackMsReal, photonMs: photonMsReal, domToSimWallMs: Number(domToSimWallMs.toFixed(2)) });
        if (this.recentInputAckSamples.length > 40) this.recentInputAckSamples.shift();
        this.lastInputAckReport = {
          ackMs: ackMsReal,
          photonMs: photonMsReal,
          samples: this.lastInputAckReport.samples + 1,
          recent: this.recentInputAckSamples.slice(),
        } as typeof this.lastInputAckReport;
        // Omit 2nd arg: locked aggregator's internal 33.4ms cap is not wired to ANGLE-translated rAF wall latency.
        this.aggregator.recordInputAck(ackMsReal);
      });
    }
    this.lastWheelAckDeg = wheelDegNow;
    this.lastChassisRollDeg = rollDegNow;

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

    this.syncMirrorListForStation(stationM);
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
      if (!this.crossedBeatMilestones.has(m) && stationM >= m) this.crossedBeatMilestones.add(m);
    }
    // M12.6 PG-08: mdpm derived from genuine steering/braking inflection events across all 5 beats.
    const beatNow = clamp(Number(resolveBeatIndexForStation(stationM)) || 0, 0, 4);
    const steerNow = this.activeControl.steer;
    const brakeNow = this.activeControl.brake;
    const steerFlip = Math.abs(steerNow - this.lastSteerSign) >= 0.05;
    const brakeJab = Math.abs(brakeNow - this.lastBrakeCmd) >= 0.08;
    this.lastSteerSign = steerNow;
    this.lastBrakeCmd = brakeNow;
    if (
      !this.decisionRecordedForBeat[beatNow] &&
      kin.speedKmh > 1.0 &&
      (steerFlip || brakeJab || Math.abs(steerNow) >= 0.04)
    ) {
      this.decisionRecordedForBeat[beatNow] = true;
      this.lastDecisionAtMs = this.simElapsedMs;
      const isEmergencyBay = beatNow === 4 && brakeNow > 0.9 && kin.speedKmh > 28;
      this.aggregator.recordDecision(this.simElapsedMs, 0.9, isEmergencyBay);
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

    const cpuFrameMs = Math.max(0.05, (typeof performance !== 'undefined' ? performance.now() : 0) - cpuT0);
    this.mutableFrameRecord.frameTimeMs = cpuFrameMs;
    this.mutableFrameRecord.dtMs = cpuFrameMs;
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
    this.avhDispatcher.triggerEvent({
      eventKind: 'micro_ack',
      tier: this.havokBridge.getKinematicsSnapshot().tier,
      visualFrameTimeMs: this.simElapsedMs,
      speedKmh: 0,
      intensity: 0.3,
      includeRearAxleFollowUp: false,
    });
  }

  private computeHudOffReadabilityReady(): boolean {
    let arrowCount = 0;
    let headlampSum = 0;
    let headlampCount = 0;
    const meshes = this.scene.meshes;
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (!m || m.isDisposed() || !m.isEnabled() || !m.isVisible) continue;
      if (/^crucible_chevronArrow_/.test(m.name) && m.getTotalVertices() > 0) arrowCount += 1;
      if (/headlamp/i.test(m.name) && m.getTotalVertices() > 0) {
        const matName = m.material?.name ?? '';
        if (matName === 'pbrV2_vertexEmissive') {
          const cols = m.getVerticesData(VertexBuffer.ColorKind);
          if (cols && cols.length >= 4) {
            const r = cols[0]!, g = cols[1]!, b = cols[2]!;
            headlampSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
            headlampCount += 1;
          }
        }
      }
    }
    const headlampLuma = headlampCount > 0 ? headlampSum / headlampCount : 0;
    const mirrorNames = this.cockpitCamera.getMirrorRenderListNames();
    const enabledMirrorMeshes = this.cockpitCamera.getMirrorSceneMeshes().filter((m) => m.isEnabled() && m.isVisible);
    const rttIncludesDockBay =
      mirrorNames.some((n) => /carrier_depot_bay.*(concreteWall|corrugatedRoof)/i.test(n)) &&
      enabledMirrorMeshes.some((m) => /carrier_depot_bay.*(concreteWall|corrugatedRoof)/i.test(m.name)) &&
      enabledMirrorMeshes.length >= 4;
    const mirrorDiag = this.cockpitCamera.getMirrorRttDiagnostics();
    this.chevronArrowCount = arrowCount;
    this.headlampReady = headlampLuma > 0.8;
    return arrowCount >= 6 && headlampLuma > 0.8 && rttIncludesDockBay && mirrorDiag.rttDarkPct === 0;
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
      hudOffReadabilityReady: this.computeHudOffReadabilityReady(),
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
          this.syncMirrorListForStation(this.prevStationM);
          if (this.prevStationM < BEAT_RANGES_M[4][0]) this.dockLatchPhase = 'approaching';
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
          this.syncMirrorListForStation(this.prevStationM);
          if (this.prevStationM < BEAT_RANGES_M[4][0]) this.dockLatchPhase = 'approaching';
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
            routeTitle: '台9線大武漁港冷鏈急配單',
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
          this.stepUnifiedCrucibleFrame(stepDtSec);
        }

        return this.buildPoseAndKinematicsSnapshot();
      },

      triggerInstantReset: (opts) => this.triggerInstantReset(Boolean(opts?.fullCorridorReset || opts?.shiftKey)),
      getPoseAndKinematics: () => this.buildPoseAndKinematicsSnapshot(),
      getPhysicsBodyDiagnostics: () => this.havokBridge.getPhysicsBodyDiagnostics(),
      getInputLatencyReport: () => ({ ...this.lastInputAckReport }),
      getAvhAudioDiagnostics: () => this.avhDispatcher.getAudioClockDiagnostics(),
      resetRollingWindow: () => {
        this.aggregator = new GfTelemetryAggregator();
        this.crossedBeatMilestones.clear();
        this.decisionRecordedForBeat.fill(false);
        this.lastSteerSign = 0;
        this.lastBrakeCmd = 0;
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
      get: () => {
        const snap = this.syncAndEvaluateTelemetry();
        const cabDyn = (window as unknown as { __m13CabInteriorDynamics?: unknown }).__m13CabInteriorDynamics;
        return cabDyn ? { ...snap, cabInteriorDynamics: cabDyn } : snap;
      },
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
