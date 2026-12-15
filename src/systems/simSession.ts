import { Engine, Scene, Vector3 } from "@babylonjs/core";
import type { World } from "../world";
import type { RoutePreference, RouteResult, TurnAction, RoadRouteCode } from "../world/roadGraph";
import { Truck, type DriveInput, type TruckTelemetry } from "../truck";
import { Jobs } from "../jobs";
import type { Hud } from "../hud";
import type { GamepadReader, PadState } from "../gamepad";
import { ProfileStore, keyLabel, type Keybinds } from "../profile";
import {
  SIM_CONFIG, DISTANCE_SCALE_KM, clampPct, fuelLitresPerSec, damageFromImpact, SpeedTrapTracker,
} from "../sim";
import { QUALITY, IS_LOW, USE_ENV, qualityLabel, type Quality } from "../quality";
import { clamp, wrapAngle, worldRightFromYaw } from "../engine/coords";
import type { CameraRig, CameraMode } from "../engine/cameraRig";
import type { IAudioEngine, VehicleCameraAnchor } from "./interfaces";
import type { AssetManager } from "../engine/assetManager";
import type { RenderPipelineBundle } from "../engine/renderPipeline";

export interface SimSessionDeps {
  engine: Engine;
  scene: Scene;
  canvas: HTMLCanvasElement;
  world: World;
  truck: Truck;
  hud: Hud;
  profile: ProfileStore;
  pad: GamepadReader;
  cameraRig: CameraRig;
  audio: IAudioEngine;
  assetManager: AssetManager;
  renderPipeline: RenderPipelineBundle;
  havokEnabled: boolean;
  havokError: string;
  keys: Set<string>;
}

export interface NextTurnHint {
  readonly action: TurnAction;
  readonly distM: number;
  readonly nodeNameZh: string;
  readonly nextRouteCode: RoadRouteCode;
  readonly nextEdgeNameZh: string;
}

/**
 * Driving session controller managing jobs, RoadGraph A* navigation, multi-edge pure-pursuit
 * autopilot, fuel/damage/fatigue/fines simulation, hold-to-service zones, world map overlay,
 * profile persistence, teleports, and telemetry reporting.
 */
export class SimSession {
  readonly deps: SimSessionDeps;
  readonly jobs: Jobs;

  started = false;
  paused = false;
  autopilot = false;
  photoMode = false;
  worldMapOpen = false;
  routePreference: RoutePreference = "fastest";
  activeRoute: RouteResult | null = null;
  padState: PadState | null = null;
  lastDrawCalls = 0;

  readonly lastInputSnapshot: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

  private fuelLitres: number;
  private truckDamagePct: number;
  private fatiguePct: number;
  private cargoDamagePct = 0;
  private jobFinesNT = 0;
  private cashCarrierNT = 0;
  private simTimeSec = 0;
  private damageCooldownSec = 0;
  private towTimerSec = 0;
  private lowFuelWarned = false;
  private restProgressSec = 0;
  private holdKind: "" | "fuel" | "repair" | "rest" = "";
  private holdStartMissing = 0;
  private holdCostNT = 0;
  private servicePromptCurrent = "";
  private serviceProgressCurrent = 0;
  private currentSpeedLimitKmh: number | null = null;
  private lastFineInfo: { cameraId: string; limitKmh: number; speedKmh: number; fineNT: number; simTimeSec: number } | null = null;
  private trapTracker = new SpeedTrapTracker();
  private wasHit = false;
  private inTunnelNow = false;
  private routeTargetDepotId = "";
  private routeCursor = 0;
  private routeCheckAccum = 0;
  private rerouteCooldownSec = 0;
  private remainingRouteDistM = 0;
  private nextTurnHint: NextTurnHint | null = null;

  constructor(deps: SimSessionDeps) {
    this.deps = deps;
    const { world, truck, hud, profile, pad, audio, renderPipeline } = deps;

    this.fuelLitres = profile.data.vehicle.fuelLitres;
    this.truckDamagePct = profile.data.vehicle.truckDamagePct;
    this.fatiguePct = profile.data.vehicle.fatiguePct;

    // Bind dynamic chunk shadow casters into RenderPipeline's ShadowCasterManager
    world.setShadowCasterCallback((casters) => {
      renderPipeline.shadowManager.replaceStaticCandidates(casters);
    });

    // Bind 3D ground elevation provider so Truck conforms to 3-8% mountain grades, bridges & tunnel!
    truck.setGroundHeightProvider((x, z) => world.getGroundHeight(x, z));

    // Spawn at Hualien Port depot zone (first pickup)
    const spawnDepot = world.depots[0];
    world.ensureLoadedAround(spawnDepot.zoneCenter.x, spawnDepot.zoneCenter.z);
    truck.setPose(spawnDepot.zoneCenter.x, spawnDepot.zoneCenter.z, spawnDepot.yaw);
    deps.cameraRig.snapChase(this.cameraAnchor());

    this.jobs = new Jobs(world, {
      onMessage: (m, kind) => hud.toast(m, kind === "warn" ? "warn" : "info"),
      onLoaded: () => {
        this.cargoDamagePct = 0;
        this.recomputeActiveRoute(true);
      },
      onDelivered: (job) => {
        profile.data.money = this.jobs.money;
        profile.data.lifetime.deliveries = job.deliveriesCompleted;
        profile.data.lifetime.totalEarningsNT += job.lastPayment;
        profile.data.lifetime.totalDistanceKm += job.distanceKmShown;
        this.syncVehicleToProfile();
        profile.save();
        hud.refreshSettings(profile.data);
        hud.showSummary(job, this.jobs.money);
        pad.rumble(420, 0.55, 0.75);
        audio.playSfx("deliver");
      },
    });
    this.jobs.money = profile.data.money;
    this.jobs.state.deliveriesCompleted = profile.data.lifetime.deliveries;
    this.recomputeActiveRoute(true);

    pad.onConnect = (id) => {
      hud.toast(`🎮 控制器已連接：${id.slice(0, 60)}`);
      hud.setPadStatus(`🎮 ${id.slice(0, 70)}`);
    };
    pad.onDisconnect = (id) => {
      hud.toast(`🎮 控制器已斷線：${id.slice(0, 50)}`, "warn");
      hud.setPadStatus("🎮 控制器已斷線 — 按任意鍵盤或重新連接");
    };

    this.wireHudCallbacks();
  }

  binds(): Keybinds {
    return this.deps.profile.data.keybinds;
  }

  cameraAnchor(): VehicleCameraAnchor {
    const t = this.deps.truck;
    return {
      x: t.x,
      y: t.y,
      z: t.z,
      yaw: t.yaw,
      pitch: t.pitch,
      inTunnel: this.inTunnelNow,
      trailerX: t.trailerX,
      trailerZ: t.trailerZ,
      trailerYaw: t.trailerYaw,
      speedMps: t.speed,
      offroad: t.offroad,
    };
  }

  startGame(): void {
    if (this.started) return;
    this.started = true;
    this.deps.hud.hideStart();
    this.deps.audio.init();
    this.deps.audio.resume();
    this.deps.cameraRig.snapChase(this.cameraAnchor());
    this.recomputeActiveRoute(true);
    this.deps.hud.toast("歡迎駕駛台灣花東貨運！按 M 開啟花東公路地圖 · 停進綠色區域裝貨");
  }

  setPaused(v: boolean): void {
    if (this.photoMode && v) this.togglePhotoMode(false);
    if (this.worldMapOpen && v) this.toggleWorldMap(false);
    this.paused = v;
    this.deps.hud.setPaused(v);
    if (v) {
      this.deps.hud.refreshSettings(this.deps.profile.data);
      this.updateLowfxNote();
    } else {
      this.deps.hud.setCapturing(null);
    }
  }

  toggleWorldMap(force?: boolean): void {
    const next = force ?? !this.worldMapOpen;
    if (next && this.photoMode) this.togglePhotoMode(false);
    if (next && this.paused) this.setPaused(false);
    this.worldMapOpen = next;
    if (next) this.recomputeActiveRoute(true);
    this.deps.hud.setWorldMapOpen(next);
  }

  setRoutePreference(pref: RoutePreference): void {
    if (pref !== "fastest" && pref !== "coastal" && pref !== "valley") return;
    this.routePreference = pref;
    this.recomputeActiveRoute(true);
    const label = pref === "coastal" ? "🌊 台11線 海岸優先" : pref === "valley" ? "🌾 台9線 縱谷優先" : "⚡ 最快路線";
    this.deps.hud.toast(`導航偏好：${label}`);
  }

  togglePhotoMode(force?: boolean): void {
    const next = force ?? !this.photoMode;
    if (next && this.paused) this.setPaused(false);
    if (next && this.worldMapOpen) this.toggleWorldMap(false);
    this.photoMode = next;
    this.deps.hud.setPhotoMode(next);
    if (!next) this.deps.cameraRig.snapChase(this.cameraAnchor());
  }

  applyCameraMode(mode: string): void {
    const m: CameraMode = mode === "cab" ? "cab" : mode === "hood" ? "hood" : mode === "orbit" ? "orbit" : "chase";
    this.deps.cameraRig.setMode(m, this.cameraAnchor());
    this.deps.truck.setCabVisible(m !== "cab");
  }

  toggleCameraMode(): void {
    const next = this.deps.cameraRig.toggleDriveMode(this.cameraAnchor());
    this.deps.truck.setCabVisible(next !== "cab");
    this.deps.hud.toast(next === "cab" ? "駕駛室視角 CAB VIEW（左駕 LHD）" : "追逐視角 CHASE VIEW");
  }

  snapshotPng(): void {
    const { canvas, scene, hud } = this.deps;
    try {
      scene.render();
      canvas.toBlob((blob) => {
        if (!blob) { hud.toast("截圖失敗 Snapshot failed", "warn"); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = `tts-photo-${Date.now()}.png`; a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        hud.toast("📸 已儲存截圖 Snapshot PNG saved");
      }, "image/png");
    } catch {
      hud.toast("截圖失敗 Snapshot failed", "warn");
    }
  }

  doResetProfile(): void {
    const { profile, hud, audio } = this.deps;
    profile.reset();
    audio.setMuted(profile.data.settings.muted);
    audio.setVolume(profile.data.settings.volume);
    this.jobs.money = profile.data.money;
    this.jobs.state.deliveriesCompleted = 0;
    this.applySimReset();
    hud.setCapturing(null);
    this.applyCameraMode(profile.data.settings.defaultCamera);
    hud.setFps(null);
    hud.refreshSettings(profile.data);
    this.updateLowfxNote();
    hud.toast("檔案已重置 Profile reset — NT$ 5,000、滿油、無疲勞");
  }

  private placeTruckAndRefresh(x: number, z: number, yaw: number): void {
    const { world, truck, cameraRig, renderPipeline } = this.deps;
    world.ensureLoadedAround(x, z);
    const rq = world.queryRoadGraph(x, z);
    this.inTunnelNow = Boolean(rq?.inTunnel);
    truck.setPose(x, z, yaw);
    truck.speed = 0;
    this.recomputeActiveRoute(true);
    cameraRig.snapChase(this.cameraAnchor());
    renderPipeline.shadowManager.markDirty();
  }

  resetTruckToRoad(): void {
    const { world, truck, hud } = this.deps;
    const rq = world.queryRoadGraph(truck.x, truck.z);
    if (!rq) return;
    const laneOff = rq.laneWidth * 0.56;
    const x = rq.point.x + rq.rightNormal.x * laneOff;
    const z = rq.point.z + rq.rightNormal.z * laneOff;
    this.placeTruckAndRefresh(x, z, rq.yaw);
    hud.toast("🚛 已重置到馬路上 Reset to road");
  }

  teleportToDepot(id: string): void {
    const { world } = this.deps;
    const dep = world.depots.find((d) => d.id === id) ?? world.depots[0];
    this.placeTruckAndRefresh(dep.zoneCenter.x, dep.zoneCenter.z, dep.yaw);
  }

  teleportToService(id: string): void {
    const { world } = this.deps;
    const sp = world.servicePoints.find((s) => s.id === id) ?? world.servicePoints[0];
    if (!sp) return;
    this.placeTruckAndRefresh(sp.x, sp.z, sp.yaw);
  }

  teleportToSpeedCamera(id: string): void {
    const { world } = this.deps;
    const cam = world.speedCameras.find((c) => c.id === id) ?? world.speedCameras[0];
    if (!cam) return;
    const edge = world.graph.getEdge(cam.edgeId);
    if (!edge) return;
    const samp = world.graph.sampleEdgeAtS(edge, cam.edgeS);
    const laneOff = edge.laneWidth * 0.56;
    this.placeTruckAndRefresh(samp.x + samp.rx * laneOff, samp.z + samp.rz * laneOff, samp.yaw);
  }

  teleportNearDepot(id: string, metresBefore = 70): void {
    const { world } = this.deps;
    const dep = world.depots.find((d) => d.id === id) ?? world.depots[0];
    const edge = world.graph.getEdge(dep.edgeId);
    if (!edge) { this.teleportToDepot(id); return; }
    const s = clamp(dep.edgeS - metresBefore, 10, edge.length - 10);
    const samp = world.graph.sampleEdgeAtS(edge, s);
    const laneOff = edge.laneWidth * 0.56;
    this.placeTruckAndRefresh(samp.x + samp.rx * laneOff, samp.z + samp.rz * laneOff, samp.yaw);
  }

  /** Place truck cleanly in the right-hand lane of ANY RoadGraph edge (0..1 fraction, dir +1 or -1). */
  teleportToEdge(edgeId: string, frac = 0.5, dir: 1 | -1 = 1): void {
    const { world } = this.deps;
    const edge = world.graph.getEdge(edgeId) ?? world.graph.edges[0];
    const s = clamp(frac, 0.04, 0.96) * edge.length;
    const samp = world.graph.sampleEdgeAtS(edge, s);
    const yaw = dir === 1 ? samp.yaw : wrapAngle(samp.yaw + Math.PI);
    const right = worldRightFromYaw(yaw);
    const laneOff = edge.laneWidth * 0.56;
    this.placeTruckAndRefresh(samp.x + right.x * laneOff, samp.z + right.z * laneOff, yaw);
  }

  /** Place truck approaching a named junction node along an incoming edge. */
  teleportToJunction(nodeId: string, metresBefore = 42, incomingEdgeId?: string): void {
    const { world } = this.deps;
    const connected = world.graph.getConnectedEdges(nodeId);
    if (connected.length === 0) return;
    const adj = (incomingEdgeId ? connected.find((c) => c.edge.id === incomingEdgeId) : null) ?? connected[0];
    const isStart = adj.direction === 1;
    const s = isStart ? Math.min(adj.edge.length - 8, adj.edge.trimStart + metresBefore) : Math.max(8, adj.edge.length - adj.edge.trimEnd - metresBefore);
    const samp = world.graph.sampleEdgeAtS(adj.edge, s);
    const yaw = isStart ? wrapAngle(samp.yaw + Math.PI) : samp.yaw;
    const right = worldRightFromYaw(yaw);
    const laneOff = adj.edge.laneWidth * 0.56;
    this.placeTruckAndRefresh(samp.x + right.x * laneOff, samp.z + right.z * laneOff, yaw);
  }

  teleportToStraightRoad(): { x: number; y: number; z: number; yaw: number; edgeId: string } {
    const pose = this.deps.world.getStraightHighwayPose();
    this.autopilot = false;
    this.deps.pad.simulate(null);
    this.placeTruckAndRefresh(pose.x, pose.z, pose.yaw);
    return pose;
  }

  handleInteractTap(): void {
    if (!this.started) { this.startGame(); return; }
    const job = this.jobs.getState();
    if (job.phase === "summary") { this.deps.hud.onNextJob?.(); return; }
    if (!this.serviceApplicableHere() && this.jobs.interact(this.deps.truck.x, this.deps.truck.z, this.deps.truck.speed)) {
      this.deps.hud.toast(job.phase === "toPickup" ? "裝貨中… Loading" : "卸貨中… Unloading");
    }
  }

  debugSetSim(o: Record<string, unknown> | null | undefined) {
    if (o && typeof o === "object") {
      if (typeof o.fuel === "number") this.fuelLitres = clamp(o.fuel, 0, SIM_CONFIG.tankCapacityLitres);
      if (typeof o.dmg === "number") this.truckDamagePct = clampPct(o.dmg);
      if (typeof o.cargoDmg === "number") this.cargoDamagePct = clampPct(o.cargoDmg);
      if (typeof o.fatigue === "number") this.fatiguePct = clampPct(o.fatigue);
      if (typeof o.money === "number") this.setMoneyNT(o.money);
      if (typeof o.speedKmh === "number" && Number.isFinite(o.speedKmh)) this.deps.truck.speed = o.speedKmh / 3.6;
      if (typeof o.speed === "number" && Number.isFinite(o.speed)) this.deps.truck.speed = o.speed;
      this.syncVehicleToProfile();
      this.deps.profile.save();
    }
    return this.simStateValues();
  }

  /** Recompute the active A* route from the truck's current position to the current job target depot. */
  recomputeActiveRoute(force = false): void {
    const { world, truck } = this.deps;
    const job = this.jobs.getState();
    const target = job.phase === "toDeliver" || job.phase === "unloading" ? job.to : job.from;
    if (!force && this.activeRoute && this.routeTargetDepotId === target.id) return;
    this.routeTargetDepotId = target.id;
    this.activeRoute = world.findRouteFromPosToDepot(truck.x, truck.z, target.id, this.routePreference);
    this.routeCursor = 0;
    this.rerouteCooldownSec = 2.5;
    this.updateRouteProgress(false);
  }

  private updateRouteProgress(allowReroute = true): void {
    const { truck } = this.deps;
    const route = this.activeRoute;
    const job = this.jobs.getState();
    const target = job.phase === "toDeliver" || job.phase === "unloading" ? job.to : job.from;
    const straightDist = Math.hypot(target.zoneCenter.x - truck.x, target.zoneCenter.z - truck.z);

    if (!route || !route.found || route.polyline.length === 0) {
      this.remainingRouteDistM = straightDist;
      this.nextTurnHint = null;
      return;
    }

    const poly = route.polyline;
    // Search in a generous window around routeCursor so progress is monotonic & fast
    let bestIdx = this.routeCursor;
    let bestDistSq = Infinity;
    const lo = Math.max(0, this.routeCursor - 14);
    const hi = Math.min(poly.length - 1, this.routeCursor + 48);
    for (let i = lo; i <= hi; i++) {
      const dx = poly[i].x - truck.x;
      const dz = poly[i].z - truck.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    // If far from local window, scan full polyline
    if (bestDistSq > 95 * 95) {
      for (let i = 0; i < poly.length; i++) {
        const dx = poly[i].x - truck.x;
        const dz = poly[i].z - truck.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    this.routeCursor = bestIdx;
    const progressM = poly[bestIdx].distAlongRouteM;
    this.remainingRouteDistM = Math.max(straightDist < 85 ? straightDist : 0, route.totalLengthM - progressM);

    // Find next upcoming turn instruction ahead of current progressM
    let hint: NextTurnHint | null = null;
    for (const inst of route.instructions) {
      const dAhead = inst.distanceAlongRouteM - progressM;
      if (dAhead >= -15) {
        hint = {
          action: inst.action,
          distM: Math.max(0, dAhead),
          nodeNameZh: inst.nodeNameZh,
          nextRouteCode: inst.nextRouteCode,
          nextEdgeNameZh: inst.nextEdgeNameZh,
        };
        break;
      }
    }
    this.nextTurnHint = hint;

    // Auto-reroute if player drove > 75 m off the planned route (never recursively, and with 2.5s cooldown when off-road!)
    if (allowReroute && this.rerouteCooldownSec <= 0 && Math.sqrt(bestDistSq) > 75 && straightDist > 60) {
      this.recomputeActiveRoute(true);
    }
  }

  stepFrame(rawDt: number): void {
    const dt = this.paused ? 0 : rawDt;
    const { pad, world, truck, audio, cameraRig, renderPipeline, keys } = this.deps;

    this.padState = pad.poll(rawDt);
    this.handlePadEdgeActions();

    let tele = truck.telemetry();
    if (!this.paused) {
      const rq = world.queryRoadGraph(truck.x, truck.z);
      const roadEval = world.queryRoad(truck.x, truck.z, truck.yaw, truck.speed);
      const offroad = roadEval.offroad;
      const wrongWay = roadEval.wrongWay;
      this.inTunnelNow = Boolean(rq?.inTunnel);

      // Keep active A* route synced with target depot & player progress
      const jobPhase = this.jobs.getState().phase;
      const targetDep = jobPhase === "toDeliver" || jobPhase === "unloading"
        ? this.jobs.getState().to
        : this.jobs.getState().from;
      if (targetDep.id !== this.routeTargetDepotId) {
        this.recomputeActiveRoute(true);
      }
      if (this.rerouteCooldownSec > 0) this.rerouteCooldownSec = Math.max(0, this.rerouteCooldownSec - dt);
      this.routeCheckAccum += dt;
      if (this.routeCheckAccum >= 0.12) {
        this.routeCheckAccum = 0;
        this.updateRouteProgress(true);
      }

      let input = this.gatherInput();
      if (!this.started || jobPhase === "summary" || this.worldMapOpen) {
        input = { throttle: 0, brake: 0, steer: 0, handbrake: true };
      }
      this.lastInputSnapshot.throttle = input.throttle;
      this.lastInputSnapshot.brake = input.brake;
      this.lastInputSnapshot.steer = input.steer;
      this.lastInputSnapshot.handbrake = input.handbrake;

      if (this.started) {
        if (jobPhase !== "summary") {
          truck.update(dt, input, {
            offroad,
            wrongWay,
            colliders: world.colliders,
            cones: world.cones,
            onKnockCone: (c, fx, fz) => world.knockCone(c, fx, fz),
            getGroundHeight: (x, z) => world.getGroundHeight(x, z),
          });
        }
        this.jobs.update(dt, truck.x, truck.z, truck.speed, this.simSnapshotForJob());
        truck.setBrakeGlow(input.brake);
        truck.setIndicator(input.steer);
        this.stepSim(dt, input, truck.telemetry());
      }

      world.update(dt, truck.x, truck.z, truck.speed, truck.yaw, cameraRig.camera.position);
      tele = truck.telemetry();
      tele.offroad = offroad;
      tele.wrongWay = wrongWay;
      if (tele.hitSomething && !this.wasHit) {
        pad.rumble(260, 0.8, 0.4);
        audio.playSfx("collision");
      }
      this.wasHit = tele.hitSomething;

      const hornActive = !!(this.padState?.horn || keys.has(this.binds().horn));
      audio.updateEngine(tele.rpm, input.throttle, hornActive, this.started && !this.paused);
    }

    cameraRig.update(dt, this.cameraAnchor(), { started: this.started });
    renderPipeline.update(truck.x, truck.z, performance.now(), truck.y, this.inTunnelNow);
    this.updateHud(tele);
  }

  getDebugState() {
    const { world, truck, scene, engine, profile, cameraRig, assetManager, renderPipeline, havokEnabled, havokError } = this.deps;
    const job = this.jobs.getState();
    const rq = world.queryRoadGraph(truck.x, truck.z);
    const tele = truck.telemetry();
    const chunkStats = world.chunkStreamer.getStats();

    // Verify all active AI traffic vehicles are strictly in their right-hand lane
    let trafficRightLaneCount = 0;
    let trafficDirPos = 0;
    let trafficDirNeg = 0;
    for (const v of world.traffic) {
      if (v.direction === 1) trafficDirPos++;
      else trafficDirNeg++;
      const vq = world.graph.queryNearestRoad(v.pos.x, v.pos.z, 20);
      if (vq) {
        // If traveling along edge (+1), right lane has lateralOffset < 0; if opposite (-1), lateralOffset > 0
        const onRight = v.direction === 1 ? vq.lateralOffset < -0.3 : vq.lateralOffset > 0.3;
        if (onRight) trafficRightLaneCount++;
      }
    }

    return {
      started: this.started,
      paused: this.paused,
      worldMapOpen: this.worldMapOpen,
      cameraMode: cameraRig.getMode(),
      autopilot: this.autopilot,
      havokEnabled,
      havokError,
      money: profile.data.money,
      truck: {
        x: truck.x, y: truck.y, z: truck.z,
        yaw: truck.yaw, pitch: truck.pitch,
        speed: truck.speed, speedKmh: truck.speed * 3.6,
        rpm: tele.rpm, gear: tele.gear,
        trailerX: truck.trailerX, trailerY: truck.trailerY, trailerZ: truck.trailerZ,
        trailerYaw: truck.trailerYaw, trailerPitch: truck.trailerPitch,
        jackknife: Math.abs(wrapAngle(truck.yaw - truck.trailerYaw)),
      },
      input: { ...this.lastInputSnapshot },
      road: {
        edgeId: rq?.edgeId ?? "",
        routeCode: rq?.edge.routeCode ?? "",
        style: rq?.style ?? "",
        s: rq?.s ?? 0,
        lateral: rq?.lateralOffset ?? 0,
        dist: rq?.distance ?? 999,
        gradePct: rq ? +(rq.grade * 100).toFixed(2) : 0,
        elevation: rq?.point.y ?? 0,
        inTunnel: Boolean(rq?.inTunnel),
        onBridge: Boolean(rq?.onBridge),
        totalLength: world.totalLength,
      },
      route: this.activeRoute ? {
        found: this.activeRoute.found,
        preference: this.routePreference,
        totalLengthM: Math.round(this.activeRoute.totalLengthM),
        remainingM: Math.round(this.remainingRouteDistM),
        stepCount: this.activeRoute.steps.length,
        corridors: Array.from(new Set(this.activeRoute.steps.map((s) => s.edge.routeCode))),
        nextTurn: this.nextTurnHint,
      } : null,
      chunks: chunkStats,
      traffic: {
        total: world.traffic.length,
        rightLaneCount: trafficRightLaneCount,
        dirPos: trafficDirPos,
        dirNeg: trafficDirNeg,
      },
      job: {
        phase: job.phase, cargoZh: job.cargoZh, cargoEn: job.cargoEn,
        from: job.from.id, fromZh: job.from.nameZh, to: job.to.id, toZh: job.to.nameZh,
        payment: job.payment, lastPayment: job.lastPayment, distanceM: job.distanceM,
        grossPay: job.lastGrossPay, cargoPenaltyNT: job.lastCargoPenaltyNT,
        fatiguePenaltyNT: job.lastFatiguePenaltyNT, finesNT: job.lastFinesNT, netPay: job.lastNetPay,
        elapsed: job.elapsed, zoneTimer: job.zoneTimer, deliveriesCompleted: job.deliveriesCompleted,
        targetId: (job.phase === "toDeliver" ? job.to : job.from).id,
      },
      depots: world.depots.map((d) => ({ id: d.id, zh: d.nameZh, corridor: d.corridor, x: d.zoneCenter.x, y: d.elevation, z: d.zoneCenter.z })),
      conesKnocked: world.cones.filter((c) => c.knocked).length,
      pad: this.padState ? {
        connected: this.padState.connected, id: this.padState.id, mapping: this.padState.mapping,
        steer: this.padState.steer, throttle: this.padState.throttle, brake: this.padState.brake,
      } : null,
      fps: Math.round(engine.getFps()),
      photoMode: this.photoMode,
      profile: JSON.parse(JSON.stringify(profile.data)),
      fuelLitres: this.fuelLitres,
      fuelPct: (this.fuelLitres / SIM_CONFIG.tankCapacityLitres) * 100,
      truckDamagePct: this.truckDamagePct,
      cargoDamagePct: this.cargoDamagePct,
      fatiguePct: this.fatiguePct,
      jobFinesNT: this.jobFinesNT,
      accruedPenaltyNT: this.jobs.accruedPenaltyNT(this.simSnapshotForJob()),
      speedLimitKmh: this.currentSpeedLimitKmh,
      lastFine: this.lastFineInfo,
      simConfig: SIM_CONFIG,
      servicePoints: world.servicePoints.map((s) => ({
        id: s.id, labelZh: s.labelZh, kind: s.kind, depotId: s.depotId ?? null,
        x: s.x, y: s.y, z: s.z, radiusM: s.radiusM, yaw: s.yaw,
      })),
      speedCameras: world.speedCameras.map((c) => ({
        id: c.id, labelZh: c.labelZh, edgeId: c.edgeId, edgeS: c.edgeS,
        x: c.x, y: c.y, z: c.z, limitKmh: c.limitKmh, radiusM: c.radiusM,
      })),
      meshes: scene.meshes.length,
      totalMeshes: scene.meshes.length,
      activeMeshes: scene.getActiveMeshes().length,
      materials: scene.materials.length,
      drawCalls: this.lastDrawCalls,
      shadowCasters: renderPipeline.shadowManager.activeCasterCount,
      glbLoadedCount: assetManager.glbLoadedCount,
      glbInstanceCount: assetManager.glbInstanceCount,
      quality: QUALITY,
      environment: USE_ENV,
    };
  }

  // ---------------------------------------------------------------- internals

  private wireHudCallbacks(): void {
    const { hud, profile, audio } = this.deps;
    hud.handlers = {
      onVolume: (v) => {
        const clamped = clamp(v, 0, 1);
        profile.data.settings.volume = clamped;
        audio.setVolume(clamped);
        profile.save();
      },
      onMuted: (m) => {
        profile.data.settings.muted = m;
        audio.setMuted(m);
        profile.save();
        hud.refreshSettings(profile.data);
      },
      onDefaultCamera: (m) => {
        profile.data.settings.defaultCamera = m === "cab" ? "cab" : "chase";
        profile.save();
        this.applyCameraMode(m);
      },
      onLowfx: (v) => {
        profile.data.settings.lowfx = v;
        profile.data.settings.quality = v ? "low" : (profile.data.settings.quality === "low" ? "medium" : profile.data.settings.quality);
        profile.save();
        this.updateLowfxNote();
        hud.refreshSettings(profile.data);
      },
      onQuality: (q: Quality) => {
        profile.data.settings.quality = q;
        profile.data.settings.lowfx = q === "low";
        profile.save();
        this.updateLowfxNote();
        hud.refreshSettings(profile.data);
        hud.toast(`🖼 畫質設為 ${qualityLabel(q)} — 重新整理後套用 (reload to apply)`);
      },
      onShowFps: (v) => {
        profile.data.settings.showFps = v;
        profile.save();
        if (!v) hud.setFps(null);
      },
      onResetProfile: () => this.doResetProfile(),
      onPhoto: () => this.togglePhotoMode(),
      onSnapshot: () => this.snapshotPng(),
      onCaptureStart: () => { /* capture state lives in Hud */ },
      onRoutePreference: (pref) => this.setRoutePreference(pref),
      onToggleWorldMap: (open) => this.toggleWorldMap(open),
    };
    hud.refreshSettings(profile.data);
    this.updateLowfxNote();

    hud.onStart = () => this.startGame();
    hud.onNextJob = () => {
      if (this.jobs.getState().phase === "summary") {
        hud.hideSummary();
        this.jobs.acceptNextJob();
        this.cargoDamagePct = 0;
        this.jobFinesNT = 0;
        this.recomputeActiveRoute(true);
        const j = this.jobs.getState();
        hud.toast(`新工作：${j.cargoZh} ${j.from.nameZh} → ${j.to.nameZh}`);
      }
    };
  }

  private updateLowfxNote(): void {
    const boot = QUALITY;
    const sel = this.deps.profile.data.settings.quality;
    this.deps.hud.setLowfxNote(sel !== boot
      ? `⚠ 畫質變更將在重新整理後套用（目前 ${qualityLabel(boot)} → 下次 ${qualityLabel(sel)}）— takes effect on reload`
      : `目前畫質 Preset: ${qualityLabel(boot)}${boot === "low" ? " (old lowfx path)" : boot === "high" ? " (PBR + HDR IBL + 3-cascade CSM + SSAO)" : " (PBR + HDR IBL + 2-cascade CSM)"}.`);
  }

  private handlePadEdgeActions(): void {
    const ps = this.padState;
    if (!ps) return;
    if (ps.interact) this.handleInteractTap();
    if (ps.camera && this.started) this.toggleCameraMode();
    if (ps.pause && this.started && this.jobs.getState().phase !== "summary") {
      if (this.photoMode) this.togglePhotoMode(false);
      else if (this.worldMapOpen) this.toggleWorldMap(false);
      else this.setPaused(!this.paused);
    }
    if (ps.reset && this.started) this.resetTruckToRoad();
  }

  private interactHeldNow(): boolean {
    const { keys } = this.deps;
    return keys.has(this.binds().interact) || keys.has("Enter") || Boolean(this.padState?.interactHeld);
  }

  private gatherInput(): DriveInput {
    if (this.autopilot) return this.autopilotInput();
    const b = this.binds();
    const { keys, hud } = this.deps;
    const t = hud.touch;
    const left = keys.has(b.steerLeft) || keys.has("ArrowLeft") || t.left;
    const right = keys.has(b.steerRight) || keys.has("ArrowRight") || t.right;
    const kbSteer = (left ? 1 : 0) + (right ? -1 : 0);
    const kbThrottle = (keys.has(b.throttle) || keys.has("ArrowUp") || t.up) ? 1 : 0;
    const kbBrake = (keys.has(b.brake) || keys.has("ArrowDown") || t.down) ? 1 : 0;
    const ps = this.padState;
    return {
      throttle: Math.max(kbThrottle, ps?.throttle ?? 0),
      brake: Math.max(kbBrake, ps?.brake ?? 0),
      steer: kbSteer !== 0 ? kbSteer : (ps?.steer ?? 0),
      handbrake: keys.has(b.handbrake) || t.handbrake || (ps?.handbrake ?? false),
    };
  }

  /**
   * Multi-edge RoadGraph A* pure-pursuit autopilot:
   * Follows `activeRoute.polyline` in the right-hand lane across corridors, junctions,
   * 3–8% mountain climbs, bridges, and `玉長隧道`, slowing for sharp bends & speed cameras,
   * and smoothly turning into the destination depot driveway!
   */
  private autopilotInput(): DriveInput {
    const zero: DriveInput = { throttle: 0, brake: 1, steer: 0, handbrake: false };
    const job = this.jobs.getState();
    if (!this.started || this.paused || job.phase === "summary") return zero;
    const { truck } = this.deps;
    const target = job.phase === "toPickup" || job.phase === "loading" ? job.from : job.to;

    const dxZ = target.zoneCenter.x - truck.x;
    const dzZ = target.zoneCenter.z - truck.z;
    const distZone = Math.hypot(dxZ, dzZ);

    // Arrived in loading/unloading zone: stop cleanly!
    if (distZone < 9.5 && Math.abs(truck.speed) < 1.5) {
      return { throttle: 0, brake: 1, steer: 0, handbrake: true };
    }

    let tx: number;
    let tz: number;
    let desiredSpeed: number;

    const route = this.activeRoute;
    if (distZone < 62 || !route || !route.found || route.polyline.length < 2) {
      // Smooth depot driveway turn-in & deceleration
      tx = target.zoneCenter.x;
      tz = target.zoneCenter.z;
      desiredSpeed = clamp((distZone - 4.5) * 0.22, 1.8, 9.5);
    } else {
      this.updateRouteProgress();
      const poly = route.polyline;
      const curPt = poly[this.routeCursor];
      const lookDist = clamp(16 + Math.abs(truck.speed) * 1.15, 16, 32);
      const targetDist = curPt.distAlongRouteM + lookDist;

      let lookIdx = this.routeCursor;
      while (lookIdx < poly.length - 1 && poly[lookIdx].distAlongRouteM < targetDist) {
        lookIdx++;
      }
      const lookPt = poly[lookIdx];
      tx = lookPt.x;
      tz = lookPt.z;

      // Scan ahead ~70 m for sharp curves or junction turns to slow safely
      let maxBend = 0;
      let minLimitKmh = lookPt.speedLimitKmh;
      const scanEnd = curPt.distAlongRouteM + 85;
      for (let i = lookIdx; i < poly.length && poly[i].distAlongRouteM <= scanEnd; i++) {
        const dyaw = Math.abs(wrapAngle(poly[i].yaw - curPt.yaw));
        if (dyaw > maxBend) maxBend = dyaw;
        if (poly[i].speedLimitKmh < minLimitKmh) minLimitKmh = poly[i].speedLimitKmh;
      }

      // Respect speed limits (staying 4 km/h below camera limit so zero speeding fines!)
      const limitMps = Math.max(9, (minLimitKmh - 4) / 3.6);
      const bendCap = maxBend > 0.9 ? 9.2 : maxBend > 0.45 ? 12.2 : maxBend > 0.22 ? 15.5 : 20.0;
      desiredSpeed = Math.min(limitMps, bendCap);
    }

    const desiredYaw = Math.atan2(tx - truck.x, tz - truck.z);
    const diff = wrapAngle(desiredYaw - truck.yaw);
    const steer = clamp(-diff / 0.44, -1, 1);

    // Ease off throttle in tight turns
    if (Math.abs(diff) > 0.55) desiredSpeed = Math.min(desiredSpeed, 8.5);

    let throttle = 0;
    let brake = 0;
    if (truck.speed < desiredSpeed - 0.4) throttle = 1;
    else if (truck.speed > desiredSpeed + 1.1) brake = 1;
    if (distZone < 22 && truck.speed > 2.6) brake = 1;
    return { throttle, brake, steer, handbrake: false };
  }

  private syncVehicleToProfile(): void {
    const v = this.deps.profile.data.vehicle;
    v.fuelLitres = this.fuelLitres;
    v.truckDamagePct = this.truckDamagePct;
    v.fatiguePct = this.fatiguePct;
  }

  private setMoneyNT(v: number): void {
    this.deps.profile.data.money = Math.round(v);
    this.jobs.money = this.deps.profile.data.money;
  }

  private spendNT(amount: number): number {
    if (amount <= 0) return 0;
    this.cashCarrierNT += amount;
    const whole = Math.floor(this.cashCarrierNT + 1e-9);
    if (whole <= 0) return 0;
    this.cashCarrierNT -= whole;
    this.setMoneyNT(this.deps.profile.data.money - whole);
    return whole;
  }

  private applySimReset(): void {
    const v = this.deps.profile.data.vehicle;
    this.fuelLitres = v.fuelLitres;
    this.truckDamagePct = v.truckDamagePct;
    this.fatiguePct = v.fatiguePct;
    this.cargoDamagePct = 0; this.jobFinesNT = 0; this.cashCarrierNT = 0;
    this.restProgressSec = 0; this.holdKind = ""; this.holdCostNT = 0;
    this.lowFuelWarned = false; this.lastFineInfo = null;
    this.trapTracker.reset();
  }

  private isLoadedNow(): boolean {
    return this.jobs.getState().phase === "toDeliver";
  }

  private simSnapshotForJob() {
    return { cargoDamagePct: this.cargoDamagePct, fatiguePct: this.fatiguePct, jobFinesNT: this.jobFinesNT };
  }

  private simStateValues() {
    return {
      fuelLitres: this.fuelLitres,
      truckDamagePct: this.truckDamagePct,
      cargoDamagePct: this.cargoDamagePct,
      fatiguePct: this.fatiguePct,
      jobFinesNT: this.jobFinesNT,
      accruedPenaltyNT: this.jobs.accruedPenaltyNT(this.simSnapshotForJob()),
      money: this.deps.profile.data.money,
    };
  }

  private currentServicePoint() {
    const { world, truck } = this.deps;
    let best: (typeof world.servicePoints)[number] | null = null;
    let bestD = Infinity;
    for (const sp of world.servicePoints) {
      const d = Math.hypot(sp.x - truck.x, sp.z - truck.z);
      if (d <= sp.radiusM && d < bestD) { best = sp; bestD = d; }
    }
    return best;
  }

  private serviceDesiredKind(sp: ReturnType<SimSession["currentServicePoint"]>): "" | "fuel" | "repair" | "rest" {
    if (!sp) return "";
    if (sp.kind === "fuel") return this.fuelLitres < SIM_CONFIG.tankCapacityLitres - 0.05 ? "fuel" : "";
    if (this.truckDamagePct > 0.05) return "repair";
    if (this.fuelLitres < SIM_CONFIG.tankCapacityLitres - 0.05) return "fuel";
    if (this.fatiguePct > 0.05) return "rest";
    return "";
  }

  serviceApplicableHere(): boolean {
    if (!this.started || Math.abs(this.deps.truck.speed) >= 0.6) return false;
    return this.serviceDesiredKind(this.currentServicePoint()) !== "";
  }

  private doTow(): void {
    const { world, truck, profile, hud, pad } = this.deps;
    let dep = world.depots[0]; let bd = Infinity;
    for (const d of world.depots) {
      const dd = Math.hypot(d.zoneCenter.x - truck.x, d.zoneCenter.z - truck.z);
      if (dd < bd) { bd = dd; dep = d; }
    }
    this.setMoneyNT(profile.data.money - SIM_CONFIG.towFeeNT);
    this.fuelLitres = SIM_CONFIG.towFuelLitres;
    this.lowFuelWarned = false; this.towTimerSec = 0;
    this.placeTruckAndRefresh(dep.zoneCenter.x, dep.zoneCenter.z, dep.yaw);
    this.syncVehicleToProfile();
    profile.save();
    hud.toast(`⛽ 沒油了！拖車費 NT$ ${SIM_CONFIG.towFeeNT.toLocaleString()} — 送往 ${dep.nameZh} 補給 ${SIM_CONFIG.towFuelLitres}L`, "warn");
    pad.rumble(300, 0.6, 0.5);
  }

  private endHold(saveIt = true): void {
    this.holdKind = ""; this.holdCostNT = 0; this.restProgressSec = 0;
    if (saveIt) { this.syncVehicleToProfile(); this.deps.profile.save(); }
  }

  private stepServices(dt: number): void {
    const { truck, hud, profile } = this.deps;
    const sp = this.currentServicePoint();
    if (!sp || Math.abs(truck.speed) >= 0.6 || this.jobs.getState().phase === "summary") {
      if (this.holdKind !== "") this.endHold();
      return;
    }
    const desired = this.serviceDesiredKind(sp);
    const keyTxt = keyLabel(this.binds().interact);
    if (!desired) {
      this.servicePromptCurrent = sp.kind === "fuel"
        ? `⛽ 加油站 Fuel station — 油已滿 (${Math.round(this.fuelLitres)}L)`
        : `🔧 維修/休息站 Service point — 無需維修/加油，疲勞 ${Math.round(this.fatiguePct)}%`;
      if (this.holdKind !== "") this.endHold();
      return;
    }
    this.servicePromptCurrent = desired === "fuel"
      ? `⛽ 按住 ${keyTxt} 加油 NT$${SIM_CONFIG.fuelPriceNTperLitre}/L（${Math.round(this.fuelLitres)}L）— Hold to refuel`
      : desired === "repair"
        ? `🔧 按住 ${keyTxt} 維修 NT$${SIM_CONFIG.repairPriceNTperPct}/%（車損 ${this.truckDamagePct.toFixed(1)}%）— Hold to repair`
        : `😴 按住 ${keyTxt} 休息 ${SIM_CONFIG.restDurationSec} 秒（疲勞 ${Math.round(this.fatiguePct)}%）— Hold to rest`;
    if (!this.interactHeldNow()) {
      if (desired === "rest" && this.restProgressSec > 0) {
        this.restProgressSec = Math.max(0, this.restProgressSec - dt * 2);
        this.serviceProgressCurrent = this.restProgressSec / SIM_CONFIG.restDurationSec;
      }
      if (this.holdKind !== "") this.endHold();
      return;
    }
    if (this.holdKind !== desired) {
      this.holdKind = desired; this.holdCostNT = 0;
      this.holdStartMissing = desired === "fuel" ? SIM_CONFIG.tankCapacityLitres - this.fuelLitres
        : desired === "repair" ? this.truckDamagePct : SIM_CONFIG.restDurationSec;
      if (desired !== "rest") this.restProgressSec = 0;
    }
    if (desired === "fuel") {
      let add = Math.min(SIM_CONFIG.refuelRateLitresPerSec * dt, SIM_CONFIG.tankCapacityLitres - this.fuelLitres);
      let cost = add * SIM_CONFIG.fuelPriceNTperLitre;
      const affordableNT = profile.data.money + this.cashCarrierNT;
      if (cost > affordableNT) { add = Math.max(0, affordableNT / SIM_CONFIG.fuelPriceNTperLitre); cost = add * SIM_CONFIG.fuelPriceNTperLitre; }
      if (add > 0.0001) { this.fuelLitres += add; this.holdCostNT += this.spendNT(cost); }
      this.serviceProgressCurrent = this.holdStartMissing > 0.01
        ? clamp((this.holdStartMissing - (SIM_CONFIG.tankCapacityLitres - this.fuelLitres)) / this.holdStartMissing, 0, 1) : 1;
      this.servicePromptCurrent = add > 0.0001
        ? `⛽ 加油中 Refuelling… ${Math.round(this.fuelLitres)}L（本段 -NT$ ${this.holdCostNT.toLocaleString()}）`
        : `⛽ 錢不足無法加油 Insufficient NT$ for fuel`;
      if (SIM_CONFIG.tankCapacityLitres - this.fuelLitres < 0.05) {
        hud.toast(`⛽ 加滿油 ${Math.round(this.fuelLitres)}L（-NT$ ${this.holdCostNT.toLocaleString()}）`, "good");
        this.endHold();
      }
    } else if (desired === "repair") {
      let fix = Math.min(SIM_CONFIG.repairRatePctPerSec * dt, this.truckDamagePct);
      let cost = fix * SIM_CONFIG.repairPriceNTperPct;
      const affordableNT = profile.data.money + this.cashCarrierNT;
      if (cost > affordableNT) { fix = Math.max(0, affordableNT / SIM_CONFIG.repairPriceNTperPct); cost = fix * SIM_CONFIG.repairPriceNTperPct; }
      if (fix > 0.0001) { this.truckDamagePct -= fix; this.holdCostNT += this.spendNT(cost); }
      this.serviceProgressCurrent = this.holdStartMissing > 0.01
        ? clamp((this.holdStartMissing - this.truckDamagePct) / this.holdStartMissing, 0, 1) : 1;
      this.servicePromptCurrent = fix > 0.0001
        ? `🔧 維修中 Repairing… 車損 ${this.truckDamagePct.toFixed(1)}%（本段 -NT$ ${this.holdCostNT.toLocaleString()}）`
        : `🔧 錢不足無法維修 Insufficient NT$ for repair`;
      if (this.truckDamagePct <= 0.05) {
        this.truckDamagePct = 0;
        hud.toast(`🔧 維修完成！車損歸零（-NT$ ${this.holdCostNT.toLocaleString()}）`, "good");
        this.endHold();
      }
    } else {
      this.restProgressSec += dt;
      this.serviceProgressCurrent = Math.min(1, this.restProgressSec / SIM_CONFIG.restDurationSec);
      this.servicePromptCurrent = `😴 休息中 Resting… ${Math.ceil(Math.max(0, SIM_CONFIG.restDurationSec - this.restProgressSec))}s`;
      if (this.restProgressSec >= SIM_CONFIG.restDurationSec) {
        this.fatiguePct = 0;
        hud.toast("😴 休息完畢！精神飽滿 — Fatigue reset to 0%", "good");
        this.endHold();
      }
    }
  }

  private stepSim(dt: number, input: DriveInput, teleNow: TruckTelemetry): void {
    const { world, truck, hud, pad, audio } = this.deps;
    this.simTimeSec += dt;
    this.damageCooldownSec -= dt;
    this.servicePromptCurrent = "";
    this.serviceProgressCurrent = 0;

    if (teleNow.hitSomething && this.damageCooldownSec <= 0) {
      const dmg = damageFromImpact(teleNow.impactKmh);
      if (dmg > 0) {
        this.truckDamagePct = clampPct(this.truckDamagePct + dmg);
        this.damageCooldownSec = 1;
        let extra = "";
        if (this.isLoadedNow()) {
          const cd = Math.min(12, dmg * 0.75);
          this.cargoDamagePct = clampPct(this.cargoDamagePct + cd);
          extra = ` · 貨損 +${cd.toFixed(1)}%`;
        }
        hud.toast(`💥 碰撞！車損 +${dmg.toFixed(1)}%（共 ${this.truckDamagePct.toFixed(0)}%）${extra}`, "warn");
      }
    }

    const loaded = this.isLoadedNow();
    if (this.fuelLitres > 0) {
      this.fuelLitres = Math.max(0, this.fuelLitres - fuelLitresPerSec({
        speedMps: truck.speed, throttle: input.throttle, rpm: teleNow.rpm, loaded,
      }) * dt);
    }
    const fuelPctNow = (this.fuelLitres / SIM_CONFIG.tankCapacityLitres) * 100;
    if (fuelPctNow < SIM_CONFIG.lowFuelPct && this.fuelLitres > 0 && !this.lowFuelWarned) {
      this.lowFuelWarned = true;
      hud.toast(`⛽ 低油警告！剩餘 ${Math.round(this.fuelLitres)}L — 請前往加油站`, "warn");
    }
    if (fuelPctNow >= SIM_CONFIG.lowFuelPct + 2) this.lowFuelWarned = false;

    if (this.fuelLitres <= 0 && Math.abs(truck.speed) < 0.3) {
      this.towTimerSec += dt;
      if (this.towTimerSec >= 1) this.doTow();
    } else {
      this.towTimerSec = 0;
    }

    if (Math.abs(truck.speed) > 1 && this.jobs.getState().phase !== "summary") {
      this.fatiguePct = clampPct(this.fatiguePct + SIM_CONFIG.fatigueRatePctPerSec * (IS_LOW ? 2 : 1) * dt);
    }

    this.currentSpeedLimitKmh = null;
    for (const cam of world.speedCameras) {
      const dx = truck.x - cam.x, dz = truck.z - cam.z;
      if (dx * dx + dz * dz <= cam.radiusM * cam.radiusM) { this.currentSpeedLimitKmh = cam.limitKmh; break; }
    }
    const fine = this.trapTracker.update(dt, world.speedCameras, truck.x, truck.z, Math.abs(truck.speed * 3.6), this.simTimeSec);
    if (fine) {
      this.jobFinesNT += fine.fineNT;
      this.lastFineInfo = {
        cameraId: fine.cameraId, limitKmh: fine.limitKmh, speedKmh: Math.round(fine.speedKmh),
        fineNT: fine.fineNT, simTimeSec: Math.round(this.simTimeSec * 10) / 10,
      };
      hud.toast(`📷 超速照相罰單！速限 ${fine.limitKmh} km/h · 時速 ${Math.round(fine.speedKmh)} — 罰款 NT$ ${fine.fineNT.toLocaleString()}（計入本趟）`, "warn");
      pad.rumble(220, 0.5, 0.5);
      audio.playSfx("fine");
    }
    this.stepServices(dt);
    this.syncVehicleToProfile();
  }

  private updateHud(tele: TruckTelemetry): void {
    const { world, truck, hud, cameraRig } = this.deps;
    const job = this.jobs.getState();
    const target = job.phase === "toDeliver" || job.phase === "unloading" ? job.to : job.from;
    const dx = target.zoneCenter.x - truck.x, dz = target.zoneCenter.z - truck.z;
    const distM = Math.hypot(dx, dz);
    const stopped = Math.abs(truck.speed) < 0.6;
    const inZoneNow = this.jobs.inZone(target, truck.x, truck.z);
    let prompt = "";
    if (this.started && job.phase !== "summary") {
      if (inZoneNow && !stopped) prompt = job.phase === "toPickup" ? "🅿 慢下來並停在綠色區內裝貨 — Stop in the zone" : "🅿 慢下來並停在卸貨區內 — Stop in the delivery zone";
      else if (inZoneNow && stopped && job.zoneTimer > 0) prompt = job.phase === "toPickup" ? "裝貨中… Loading — stay stopped" : "卸貨中… Unloading — stay stopped";
      else if (distM < 45) prompt = job.phase === "toPickup" ? "裝貨區就在前方 ▸ Depot ahead" : "卸貨區就在前方 ▸ Delivery ahead";
    }
    if (this.servicePromptCurrent) prompt = this.servicePromptCurrent;
    else if (this.currentSpeedLimitKmh && Math.abs(truck.speed * 3.6) > this.currentSpeedLimitKmh) {
      prompt = `📷 測速照相！速限 ${this.currentSpeedLimitKmh} km/h — 時速 ${Math.round(Math.abs(truck.speed * 3.6))}（超速將罰款）`;
    }

    const rq = world.queryRoadGraph(truck.x, truck.z);
    const routeDistM = this.activeRoute?.found ? this.remainingRouteDistM : distM;

    hud.update({
      speedKmh: tele.speedKmh, gear: tele.gear, rpm: tele.rpm,
      fuelLitres: this.fuelLitres, fuelCapacityLitres: SIM_CONFIG.tankCapacityLitres,
      truckDamagePct: this.truckDamagePct, fatiguePct: this.fatiguePct, cargoDamagePct: this.cargoDamagePct,
      money: this.jobs.money, job,
      targetX: target.zoneCenter.x, targetZ: target.zoneCenter.z,
      truckX: truck.x, truckZ: truck.z, truckYaw: truck.yaw,
      distanceKmShown: routeDistM * DISTANCE_SCALE_KM,
      offroad: tele.offroad, wrongWay: tele.wrongWay, hit: tele.hitSomething,
      loadingProgress: this.serviceProgressCurrent > 0 ? this.serviceProgressCurrent : job.zoneTimer > 0 ? clamp(job.zoneTimer / 1.4, 0, 1) : 0,
      prompt, cameraMode: cameraRig.getMode(),
      activeRoute: this.activeRoute,
      routePreference: this.routePreference,
      nextTurn: this.nextTurnHint,
      currentRouteCode: rq?.edge.routeCode ?? null,
      currentRoadSpeedLimit: rq?.speedLimitKmh ?? null,
      gradePct: rq ? rq.grade * 100 : 0,
      elevationM: truck.y,
    });
  }
}
