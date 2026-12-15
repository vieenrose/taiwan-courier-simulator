import { Engine, Scene, Vector3 } from "@babylonjs/core";
import type { World } from "../world";
import { Truck, type DriveInput, type TruckTelemetry } from "../truck";
import { Jobs } from "../jobs";
import type { Hud } from "../hud";
import type { GamepadReader, PadState } from "../gamepad";
import { ProfileStore, keyLabel, type Keybinds } from "../profile";
import {
  SIM_CONFIG, DISTANCE_SCALE_KM, clampPct, fuelLitresPerSec, damageFromImpact, SpeedTrapTracker,
} from "../sim";
import { QUALITY, IS_LOW, USE_ENV, qualityLabel, type Quality } from "../quality";
import { clamp, wrapAngle, worldForwardFromYaw } from "../engine/coords";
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

/**
 * Driving session controller managing jobs, fuel/damage/fatigue/fines simulation,
 * hold-to-service zones, autopilot pure-pursuit, profile persistence, teleports,
 * and telemetry reporting — keeping src/main.ts a thin <250-line bootstrapper.
 */
export class SimSession {
  readonly deps: SimSessionDeps;
  readonly jobs: Jobs;

  started = false;
  paused = false;
  autopilot = false;
  photoMode = false;
  truckRoadIndex = 0;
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

  constructor(deps: SimSessionDeps) {
    this.deps = deps;
    const { world, truck, hud, profile, pad, audio } = deps;

    this.fuelLitres = profile.data.vehicle.fuelLitres;
    this.truckDamagePct = profile.data.vehicle.truckDamagePct;
    this.fatiguePct = profile.data.vehicle.fatiguePct;

    // Spawn at Hualien depot zone (first pickup)
    const spawnDepot = world.depots[0];
    truck.setPose(spawnDepot.zoneCenter.x, spawnDepot.zoneCenter.z, spawnDepot.yaw);
    this.truckRoadIndex = spawnDepot.sampleIndex;
    deps.cameraRig.snapChase(this.cameraAnchor());

    this.jobs = new Jobs(world, {
      onMessage: (m, kind) => hud.toast(m, kind === "warn" ? "warn" : "info"),
      onLoaded: () => { this.cargoDamagePct = 0; },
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
      y: this.deps.world.getGroundHeight(t.x, t.z),
      z: t.z,
      yaw: t.yaw,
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
    const j = this.jobs.getState();
    this.deps.hud.toast(`歡迎來到東部海岸公路！先在${j.from.nameZh}裝貨，再送往${j.to.nameZh}`, "info");
  }

  applyCameraMode(mode: string): void {
    const next: CameraMode = mode === "cab" ? "cab" : mode === "hood" ? "hood" : mode === "orbit" ? "orbit" : "chase";
    this.deps.cameraRig.setMode(next, this.cameraAnchor());
    this.deps.truck.setCabVisible(next !== "cab");
  }

  toggleCameraMode(): void {
    const next = this.deps.cameraRig.toggleDriveMode(this.cameraAnchor());
    this.deps.truck.setCabVisible(next !== "cab");
    this.deps.hud.toast(next === "cab" ? "駕駛艙鏡頭 CAB" : "追逐鏡頭 CHASE CAM");
  }

  setPaused(v: boolean): void {
    this.paused = !!v;
    if (this.paused) this.deps.hud.refreshSettings(this.deps.profile.data);
    this.deps.hud.setPaused(this.paused);
  }

  togglePhotoMode(v?: boolean): void {
    this.photoMode = v === undefined ? !this.photoMode : !!v;
    this.deps.hud.setPhotoMode(this.photoMode);
    this.deps.hud.toast(this.photoMode ? "📸 照片模式 Photo mode — F / Esc 離開" : "照片模式結束 Photo mode off");
  }

  snapshotPng(): void {
    const { scene, canvas, hud } = this.deps;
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

  resetTruckToRoad(): void {
    const { world, truck, hud, cameraRig, renderPipeline } = this.deps;
    const near = world.nearestIndex(truck.x, truck.z, this.truckRoadIndex);
    const s = world.sampleAtFloat(near.index);
    const x = s.pos.x - s.perp.x * 3.6, z = s.pos.z - s.perp.z * 3.6;
    truck.setPose(x, z, s.yaw);
    truck.speed = 0;
    this.truckRoadIndex = near.index;
    cameraRig.snapChase(this.cameraAnchor());
    renderPipeline.shadowManager.markDirty();
    hud.toast("🚛 已重置到馬路上 Reset to road");
  }

  teleportToDepot(id: string): void {
    const { world, truck, cameraRig, renderPipeline } = this.deps;
    const dep = world.depots.find((d) => d.id === id) ?? world.depots[0];
    truck.setPose(dep.zoneCenter.x, dep.zoneCenter.z, dep.yaw);
    truck.speed = 0;
    this.truckRoadIndex = dep.sampleIndex;
    cameraRig.snapChase(this.cameraAnchor());
    renderPipeline.shadowManager.markDirty();
  }

  teleportToService(id: string): void {
    const { world, truck, cameraRig, renderPipeline } = this.deps;
    const sp = world.servicePoints.find((s) => s.id === id) ?? world.servicePoints[0];
    if (!sp) return;
    truck.setPose(sp.x, sp.z, sp.yaw);
    truck.speed = 0;
    cameraRig.snapChase(this.cameraAnchor());
    renderPipeline.shadowManager.markDirty();
  }

  teleportToSpeedCamera(id: string): void {
    const { world, truck, cameraRig, renderPipeline } = this.deps;
    const cam = world.speedCameras.find((c) => c.id === id) ?? world.speedCameras[0];
    if (!cam) return;
    const s = world.sampleAtFloat(cam.sampleIndex);
    truck.setPose(s.pos.x - s.perp.x * 3.6, s.pos.z - s.perp.z * 3.6, s.yaw);
    truck.speed = 0;
    this.truckRoadIndex = cam.sampleIndex;
    cameraRig.snapChase(this.cameraAnchor());
    renderPipeline.shadowManager.markDirty();
  }

  teleportNearDepot(id: string, metresBefore = 70): void {
    const { world, truck, cameraRig, renderPipeline } = this.deps;
    const dep = world.depots.find((d) => d.id === id) ?? world.depots[0];
    const spacing = world.totalLength / world.samples.length;
    const backSamples = Math.round(metresBefore / spacing);
    const s = world.sampleAtFloat(dep.sampleIndex - backSamples);
    const x = s.pos.x - s.perp.x * 3.6, z = s.pos.z - s.perp.z * 3.6;
    truck.setPose(x, z, s.yaw);
    truck.speed = 0;
    this.truckRoadIndex = world.wrapIdx(dep.sampleIndex - backSamples);
    cameraRig.snapChase(this.cameraAnchor());
    renderPipeline.shadowManager.markDirty();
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

  stepFrame(rawDt: number): void {
    const dt = this.paused ? 0 : rawDt;
    const { pad, world, truck, audio, cameraRig, renderPipeline, keys } = this.deps;

    this.padState = pad.poll(Math.max(rawDt, 0.001));
    this.handlePadEdgeActions();

    let tele = truck.telemetry();

    if (dt > 0) {
      const near = world.nearestIndex(truck.x, truck.z, this.truckRoadIndex);
      this.truckRoadIndex = near.index;
      const onPad = world.depots.some((d) => {
        const dx = d.zoneCenter.x - truck.x, dz = d.zoneCenter.z - truck.z;
        return dx * dx + dz * dz < 30 * 30;
      });
      const offroad = Math.abs(near.lateral) > world.roadHalfWidth + 1.4 && !onPad;
      const tangent = world.tangents[near.index];
      const fwd = worldForwardFromYaw(truck.yaw);
      const fwdDot = fwd.x * tangent.x + fwd.z * tangent.z;
      const wrongWay = truck.speed > 2 && fwdDot < -0.35 && !onPad;

      const jobPhase = this.jobs.getState().phase;
      let input = this.gatherInput();
      if (!this.started || jobPhase === "summary") {
        input = { throttle: 0, brake: 1, steer: 0, handbrake: this.started };
      }
      if (this.started && this.fuelLitres <= 0) {
        input = { ...input, throttle: 0 };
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
          });
        }
        this.jobs.update(dt, truck.x, truck.z, truck.speed, this.simSnapshotForJob());
        truck.setBrakeGlow(input.brake);
        truck.setIndicator(input.steer);
        this.stepSim(dt, input, truck.telemetry());
      }

      world.update(dt, new Vector3(truck.x, 0, truck.z), truck.speed, truck.yaw);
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
    renderPipeline.update(truck.x, truck.z, performance.now());
    this.updateHud(tele);
  }

  getDebugState() {
    const { world, truck, scene, engine, profile, cameraRig, assetManager, renderPipeline, havokEnabled, havokError } = this.deps;
    const job = this.jobs.getState();
    const near = world.nearestIndex(truck.x, truck.z, this.truckRoadIndex);
    const tele = truck.telemetry();
    return {
      started: this.started,
      paused: this.paused,
      cameraMode: cameraRig.getMode(),
      autopilot: this.autopilot,
      havokEnabled,
      havokError,
      money: profile.data.money,
      truck: {
        x: truck.x, z: truck.z, yaw: truck.yaw,
        speed: truck.speed, speedKmh: truck.speed * 3.6,
        rpm: tele.rpm, gear: tele.gear,
        trailerX: truck.trailerX, trailerZ: truck.trailerZ, trailerYaw: truck.trailerYaw,
        jackknife: Math.abs(wrapAngle(truck.yaw - truck.trailerYaw)),
      },
      input: { ...this.lastInputSnapshot },
      road: { index: near.index, lateral: near.lateral, dist: near.dist, totalLength: world.totalLength },
      job: {
        phase: job.phase, cargoZh: job.cargoZh, cargoEn: job.cargoEn,
        from: job.from.id, fromZh: job.from.nameZh, to: job.to.id, toZh: job.to.nameZh,
        payment: job.payment, lastPayment: job.lastPayment, distanceM: job.distanceM,
        grossPay: job.lastGrossPay, cargoPenaltyNT: job.lastCargoPenaltyNT,
        fatiguePenaltyNT: job.lastFatiguePenaltyNT, finesNT: job.lastFinesNT, netPay: job.lastNetPay,
        elapsed: job.elapsed, zoneTimer: job.zoneTimer, deliveriesCompleted: job.deliveriesCompleted,
        targetId: (job.phase === "toDeliver" ? job.to : job.from).id,
      },
      depots: world.depots.map((d) => ({ id: d.id, zh: d.nameZh, x: d.zoneCenter.x, z: d.zoneCenter.z })),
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
        x: s.x, z: s.z, radiusM: s.radiusM, yaw: s.yaw,
      })),
      speedCameras: world.speedCameras.map((c) => ({
        id: c.id, labelZh: c.labelZh, x: c.x, z: c.z,
        limitKmh: c.limitKmh, radiusM: c.radiusM, sampleIndex: c.sampleIndex,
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

  private autopilotInput(): DriveInput {
    const zero: DriveInput = { throttle: 0, brake: 1, steer: 0, handbrake: false };
    const job = this.jobs.getState();
    if (!this.started || this.paused || job.phase === "summary") return zero;
    const { world, truck } = this.deps;
    const target = job.phase === "toPickup" || job.phase === "loading" ? job.from : job.to;
    const dxZ = target.zoneCenter.x - truck.x, dzZ = target.zoneCenter.z - truck.z;
    const distZone = Math.hypot(dxZ, dzZ);
    if (distZone < 10 && Math.abs(truck.speed) < 1.4) {
      return { throttle: 0, brake: 1, steer: 0, handbrake: true };
    }
    let tx: number, tz: number, desiredSpeed: number;
    if (distZone < 80) {
      tx = target.zoneCenter.x; tz = target.zoneCenter.z;
      desiredSpeed = clamp((distZone - 5) * 0.2, 1.8, 9);
    } else {
      const look = Math.max(6, Math.round((10 + Math.abs(truck.speed) * 1.4) / 2.11));
      const s = world.sampleAtFloat(this.truckRoadIndex + look);
      tx = s.pos.x - s.perp.x * 3.6;
      tz = s.pos.z - s.perp.z * 3.6;
      const sAhead = world.sampleAtFloat(this.truckRoadIndex + look + 40);
      const bend = Math.abs(wrapAngle(sAhead.yaw - s.yaw));
      desiredSpeed = bend > 0.5 ? 10.5 : 17;
    }
    const desiredYaw = Math.atan2(tx - truck.x, tz - truck.z);
    const diff = wrapAngle(desiredYaw - truck.yaw);
    const steer = clamp(-diff / 0.42, -1, 1);
    let throttle = 0, brake = 0;
    if (truck.speed < desiredSpeed - 0.4) throttle = 1;
    else if (truck.speed > desiredSpeed + 1.2) brake = 1;
    if (distZone < 22 && truck.speed > 2.5) brake = 1;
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
    const { world, truck, profile, hud, pad, cameraRig, renderPipeline } = this.deps;
    let dep = world.depots[0]; let bd = Infinity;
    for (const d of world.depots) {
      const dd = Math.hypot(d.zoneCenter.x - truck.x, d.zoneCenter.z - truck.z);
      if (dd < bd) { bd = dd; dep = d; }
    }
    this.setMoneyNT(profile.data.money - SIM_CONFIG.towFeeNT);
    this.fuelLitres = SIM_CONFIG.towFuelLitres;
    this.lowFuelWarned = false; this.towTimerSec = 0;
    truck.setPose(dep.zoneCenter.x, dep.zoneCenter.z, dep.yaw);
    truck.speed = 0;
    this.truckRoadIndex = dep.sampleIndex;
    cameraRig.snapChase(this.cameraAnchor());
    renderPipeline.shadowManager.markDirty();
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
      this.servicePromptCurrent = `😴 休息中 Resting… ${Math.round(this.serviceProgressCurrent * 100)}%（放開中斷）`;
      if (this.restProgressSec >= SIM_CONFIG.restDurationSec) {
        this.fatiguePct = 0;
        hud.toast("😴 休息完成 — 疲勞歸零 Rested", "good");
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
    const { truck, hud, cameraRig } = this.deps;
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
    hud.update({
      speedKmh: tele.speedKmh, gear: tele.gear, rpm: tele.rpm,
      fuelLitres: this.fuelLitres, fuelCapacityLitres: SIM_CONFIG.tankCapacityLitres,
      truckDamagePct: this.truckDamagePct, fatiguePct: this.fatiguePct, cargoDamagePct: this.cargoDamagePct,
      money: this.jobs.money, job,
      targetX: target.zoneCenter.x, targetZ: target.zoneCenter.z,
      truckX: truck.x, truckZ: truck.z, truckYaw: truck.yaw,
      distanceKmShown: distM * DISTANCE_SCALE_KM,
      offroad: tele.offroad, wrongWay: tele.wrongWay, hit: tele.hitSomething,
      loadingProgress: this.serviceProgressCurrent > 0 ? this.serviceProgressCurrent : job.zoneTimer > 0 ? clamp(job.zoneTimer / 1.4, 0, 1) : 0,
      prompt, cameraMode: cameraRig.getMode(),
    });
  }
}
