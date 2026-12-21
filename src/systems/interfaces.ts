import type { DriveInput, TruckTelemetry } from "../truck";
import type { DepotDef, ServicePointDef, SpeedCameraDef } from "../world";
import type { JobState, SimSnapshotForJob } from "../jobs";
import type { HudSnapshot } from "../hud";
import type { ProfileData } from "../profile";

/**
 * Graph-ready subsystem boundaries for Taiwan Courier Simulator (Phases 0-5).
 *
 * Notice that NONE of these interfaces leak 1D spline/loop sample indices:
 * Phase 1's multi-corridor RoadGraph (台11線 + 台9線 + 玉長公路/光豐公路)
 * and Phase 2's 3D raycast suspension implement these exact contracts cleanly.
 */

export interface RoadQueryResult {
  /** Nearest road centreline position in world XZ. */
  x: number;
  z: number;
  /** Road forward tangent heading in Babylon LH yaw (0 = +Z North, +π/2 = +X East). */
  headingYaw: number;
  /** Signed lateral distance from road centreline (+ = road left, - = road right). */
  lateralOffset: number;
  /** Applicable speed limit (km/h) at this road location, or null if unsigned. */
  speedLimitKmh: number | null;
  /** True when outside paved road + depot apron envelope. */
  offroad: boolean;
  /** True when moving forward significantly opposite the road direction. */
  wrongWay: boolean;
  /** Optional graph edge/corridor identifier (populated by Phase 1 RoadGraph). */
  roadEdgeId?: string;
}

export interface MinimapGeometry {
  polylineXZ: readonly { x: number; z: number }[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface IWorldMap {
  getGroundHeight(x: number, z: number): number;
  queryRoad(x: number, z: number, headingYaw: number, speedMps: number): RoadQueryResult;
  getDepots(): readonly DepotDef[];
  getServicePoints(): readonly ServicePointDef[];
  getSpeedCameras(): readonly SpeedCameraDef[];
  getMinimapGeometry(): MinimapGeometry;
  update(dt: number, vehicleX: number, vehicleZ: number, vehicleSpeed: number, vehicleYaw: number): void;
}

export interface VehicleCameraAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch?: number;
  roll?: number;
  cabHeaveY?: number;
  cabPitch?: number;
  cabRoll?: number;
  steerAngle?: number;
  inTunnel?: boolean;
  coupled?: boolean;
  trailerKingpinX?: number;
  trailerKingpinZ?: number;
  trailerX: number;
  trailerZ: number;
  trailerYaw: number;
  speedMps: number;
  offroad: boolean;
}

export interface IVehicleController {
  setPose(x: number, z: number, yaw: number): void;
  step(dt: number, input: DriveInput, context: { offroad: boolean; wrongWay: boolean }): void;
  getTelemetry(): TruckTelemetry;
  getCameraAnchor(): VehicleCameraAnchor;
  setCabExteriorVisible(visible: boolean): void;
  setBrakeGlow(amount: number): void;
  setIndicator(steer: number): void;
}

export interface IJobSystem {
  getState(): JobState;
  update(dt: number, x: number, z: number, speedMps: number, sim?: SimSnapshotForJob): boolean;
  interact(x: number, z: number, speedMps: number): boolean;
  acceptNextJob(): void;
  accruedPenaltyNT(sim?: SimSnapshotForJob): number;
}

export type AudioSfxKind = "collision" | "ui" | "fine" | "deliver" | "airBrake" | "couple" | "shift" | "blinker" | "gpsChime" | "shutter"
  | "jointThump" | "parkingBrake" | "wiperSwipe" | "beamClick";

export interface AudioEngineUpdateExtra {
  turboBar?: number;
  retarderStage?: number;
  speedMps?: number;
  inTunnel?: boolean;
  coastalProximity?: number;
  gradePct?: number;
  cabView?: boolean;
  /** Phase 10: wiper mode/sweep + rain/mist/wind layers. */
  wiperMode?: "off" | "int" | "slow" | "fast";
  wiperSweep?: number;
  wiperSweepVel?: number;
  wiperMoving?: boolean;
  rainIntensity?: number;
  weatherMist?: number;
  weatherWind?: number;
  wetness?: number;
  throttle?: number;
}

export interface IAudioEngine {
  init(): void;
  resume(): void;
  updateEngine(
    rpm: number,
    throttle: number,
    horn: boolean,
    active: boolean,
    extra?: AudioEngineUpdateExtra,
  ): void;
  playSfx(kind: AudioSfxKind): void;
  setFuelPump?(active: boolean): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  getTelemetry?(): unknown;
  dispose(): void;
}

export interface IUIManager {
  update(snapshot: HudSnapshot): void;
  toast(message: string, kind?: "info" | "good" | "warn"): void;
  setPaused(paused: boolean): void;
  setPhotoMode(active: boolean): void;
  setFps(label: string | null): void;
  showSummary(job: JobState, money: number): void;
  hideSummary(): void;
  hideStart(): void;
  refreshSettings(profile: ProfileData): void;
}
