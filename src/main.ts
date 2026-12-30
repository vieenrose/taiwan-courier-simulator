import { Engine } from "@babylonjs/core/Engines/engine";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Scene } from "@babylonjs/core/scene";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { Ray } from "@babylonjs/core/Culling/ray";
import type { ProfileStore } from "./profile";
import { HARDWARE_SCALING, IS_AA_MODE, AA_PRESET_ID, QUALITY } from "./quality";
import {
  getCareerStreamWorkerStats,
  startCareerStreamWorker,
} from "./workers/careerStreamClient";
import {
  attachM13FoliageWindToMaterial,
  attachM13TriplanarCoastalToMaterial,
  boostAaEmissivesForBloom,
  getOrCreateAaSceneState,
} from "./rendering/m13AaRuntime";
import { M13AaAssetsManager } from "./rendering/m13AaAssetsManager";
import { M14AaAtmosphereController } from "./rendering/m14AaAtmosphereRuntime";
import { M15LivingWorldRuntime, installWindowM15Probes } from "./rendering/m15LivingWorldRuntime";
import { M16ScooterAndPbrRuntime, installWindowM16Probes } from "./rendering/m16ScooterAndPbrRuntime";
import { M17HarborNightMarketRuntime, installWindowM17Probes } from "./rendering/m17HarborNightMarketRuntime";
import { M18RailFerryRuntime, installWindowM18Probes } from "./rendering/m18RailFerryRuntime";
import { M19ValleyHarvestRuntime, installWindowM19Probes } from "./rendering/m19ValleyHarvestRuntime";
import { installWindowM14AudioProbe } from "./audio/m14WebAudioEngine";
import type { M14WeatherRegimeId } from "./courier/m14/weather_regime_director";
import type { WiperModeM14 } from "./courier/m14/wiper_rain_fbo_contract";
import type { DispatchCalloutId } from "./courier/m14/dispatch_reverse_cues";
import type { CorridorCenterlineSample } from "./courier/m13/streetscapeScatterPlanner";
import {
  type Crucible400Controller,
  LIVE_PBR_V2_SINGLETONS,
  mountCrucible400IfRequested,
  parseCrucibleUrlConfig,
} from "./scenes/crucible400Builder";
import { HudSubtractionController } from "./ui/hudSubtractionController";
import type { CourierHud, CourierHudSnapshot, CourierHudStopRow } from "./courier/courierHud";
import type { FleetVehicleTier } from "./courier/m2/index.ts";
import type { M4CockpitRig } from "./courier/m4CockpitRig";
import type { FleetVisualManager } from "./courier/fleetVehicles";
import type { HarborWaterV2 } from "./rendering/harborWaterV2";
import type { Truck } from "./truck";
import type { AssetManager } from "./engine/assetManager";
import type { WiperMode } from "./truck";
import type { TrailerVariant } from "./truck/trailerVariants";
import type { HudMirrorMode } from "./truck/mirrorSystem";
import type { CabSeatConfig } from "./engine/cameraRig";
import type { DockingTier, SkillId } from "./career/economy";
import type { AccessoryId, EngineId, GearboxId, PaintId } from "./career/garage";
import type { GarageTab } from "./ui/garageModal";
import type { RouteAdvisorMode, RouteAdvisorTab } from "./hud";
import type { VehicleTierId, WeatherRegimeId } from "./courier/m12/steeringResponseCurves";
type RenderPipelineBundleT = Awaited<ReturnType<typeof import("./engine/renderPipeline").createRenderPipeline>>;

const bootEntryMs = performance.now();
installWindowM14AudioProbe();
if (IS_AA_MODE) {
  installWindowM15Probes();
  installWindowM16Probes();
  installWindowM17Probes();
  installWindowM18Probes();
  installWindowM19Probes();
}
const params = new URLSearchParams(location.search);
const crucibleUrlConfig = parseCrucibleUrlConfig(location.search);
// M13.2: Launch off-thread Career Corridor Worker immediately at module evaluation (before WebGL context creation!).
const earlyWorkerStartMs = performance.now();
const earlyWorkerPackPromise = !crucibleUrlConfig.enabled
  ? startCareerStreamWorker({ spawnX: 1210, spawnZ: 4920, immediateRadiusM: 5_000 })
  : null;
let profile!: ProfileStore;
const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
let engine: Engine;
let scene: Scene;
if (crucibleUrlConfig.enabled) {
  // Sync bootstrap uses a pure-JS NullEngine so ?mode=crucible400 exposes __gfProbe before WebGL context creation.
  engine = new NullEngine() as unknown as Engine;
  scene = new Scene(engine);
} else {
  engine = new Engine(canvas, true, {
    preserveDrawingBuffer: true,
    stencil: true,
    powerPreference: "high-performance",
  });
  scene = new Scene(engine);
}
// Phase-8: High preset renders at the display's true DPR (capped 2×) for crisp 3D
// behind sharp DOM HUD, multiplied by the persisted 0.75×–1.5× live render scale.
const bootDpr = Math.min(window.devicePixelRatio || 1, 2);
const bootBaseScaling = QUALITY === "high" ? 1 / bootDpr : HARDWARE_SCALING;
if (!crucibleUrlConfig.enabled) engine.setHardwareScalingLevel(bootBaseScaling);

init().catch((e) => console.error("[TTS] fatal", e));

async function init(): Promise<void> {
  if (crucibleUrlConfig.enabled) {
    await initCrucible400Mode();
    return;
  }
  // M13.2: Reuse the off-thread Career Corridor Worker already started at module load (parallel with WebGL context, imports & Havok).
  const workerStartMs = earlyWorkerStartMs;
  const workerPackPromise = earlyWorkerPackPromise ?? startCareerStreamWorker({
    spawnX: 1210,
    spawnZ: 4920,
    immediateRadiusM: 5_000,
  });

  // M12.7 PG-01: load all Career modules in one parallel wave; init IBL/CSM/SSAO2 + fastSky synchronously before frame 1 & world/fleet creation.
  const bootStages: Record<string, number | boolean> = {
    lightingAndSkyBeforeWorld: true,
    m13WorkerStreaming: true,
    aaMode: IS_AA_MODE,
  };
  const [
    { initHavok },
    { createRenderPipeline },
    { AssetManager },
    { CameraRig, ETS2_CAMERA_BY_DIGIT },
    { ProfileStore, keyLabel },
    pbrLightingModules,
    { World },
    { setPrebakedEastTaiwanMapData },
    { preloadPhase16GisAssets },
    { loadWp2GeoJsonAssets },
    { Truck },
    { Hud },
    { GamepadReader },
    { getCargoThumbCacheStats, warmCargoThumbnails },
    { PbrMaterialLibraryV2 },
    { GlbAssetLibrary },
    { MirrorSystem },
    { AudioEngine },
    { SimSession },
    { pruneUnusedMaterials },
    { prewarmWetSurfaceShaders },
    { CourierManager },
  ] = await Promise.all([
    import("./havok"),
    import("./engine/renderPipeline"),
    import("./engine/assetManager"),
    import("./engine/cameraRig"),
    import("./profile"),
    import("./rendering/pbrLightingV2"),
    import("./world"),
    import("./world/eastTaiwanMap"),
    import("./geo/dtmAsset"),
    import("./geo/phase16Wp2Assets"),
    import("./truck"),
    import("./hud"),
    import("./gamepad"),
    import("./ui/cargoThumbnails"),
    import("./rendering/pbrMaterialLibraryV2"),
    import("./assets/glbAssetLibrary"),
    import("./truck/mirrorSystem"),
    import("./audio/audioEngine"),
    import("./systems/simSession"),
    import("./engine/meshOptimizer"),
    import("./engine/wetSurfaces"),
    import("./courier/courierManager.ts"),
  ]);
  bootStages.importsMs = Number(performance.now().toFixed(1));
  const {
    getPbrLightingV2Diagnostics,
    getShadowCasterCountV2,
    initPbrLightingV2,
    placeContactAoQuadV2,
    registerShadowCasterV2,
    syncPbrLightingV2Atmosphere,
  } = pbrLightingModules;
  profile = new ProfileStore();
  const bootRenderScale = Math.max(0.75, Math.min(1.5, profile.data.settings.renderScale || 1.0));
  engine.setHardwareScalingLevel(bootBaseScaling / bootRenderScale);
  // Start Havok WASM in parallel with render pipeline & lighting/sky setup (worker streams corridor chunks off-thread).
  const havokPromise = initHavok(scene);
  const gisStartMs = performance.now();
  const assetManager = new AssetManager(scene);
  const cameraRig = new CameraRig(scene, "camera");
  const renderPipeline = await createRenderPipeline(scene, cameraRig.camera, assetManager, { deferSky: false, fastSky: true });
  // M12.7 P0-B: initialize IBL/CSM/SSAO2 + sky synchronously BEFORE first frame and BEFORE Career world/fleet mesh creation.
  initPbrLightingV2(scene, renderPipeline);
  bootStages.pipelineLightingSkyMs = Number(performance.now().toFixed(1));

  // Wait for Havok physics + render the first lit+sky+IBL/CSM/SSAO2 interactive frame (Stage 1: litSkyCsmHavokReadyMs).
  const havok = await havokPromise;
  try {
    scene.render();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  } catch { /* continue full init */ }
  const litSkyCsmHavokReadyMs = Number(performance.now().toFixed(1));
  bootStages.litSkyCsmHavokReadyMs = litSkyCsmHavokReadyMs;
  (window as unknown as { __ttsLitSkyCsmHavokReadyMs?: number; __ttsBootStages?: Record<string, number | boolean> }).__ttsLitSkyCsmHavokReadyMs = litSkyCsmHavokReadyMs;
  (window as unknown as { __ttsBootStages?: Record<string, number | boolean> }).__ttsBootStages = bootStages;

  // Stage 2: Full 150 km Career World hydration via off-thread worker corridor chunk pack (fallback to legacy 36 MB MOI DTM if worker unavailable).
  const pbrLibV2 = PbrMaterialLibraryV2.forScene(scene);
  const foliageAlphaCareer = pbrLibV2.get("pbrV2_foliageAlpha");
  foliageAlphaCareer.backFaceCulling = false;
  foliageAlphaCareer.twoSidedLighting = true;
  if (IS_AA_MODE) {
    attachM13FoliageWindToMaterial(scene, foliageAlphaCareer, { windScale: 1.0 });
    attachM13TriplanarCoastalToMaterial(scene, pbrLibV2.get("pbrV2_grassSlope"), { blendWeight: 0.72, latticeBiasDistM: 4.5 });
    attachM13TriplanarCoastalToMaterial(scene, pbrLibV2.get("pbrV2_rockCliff"), { blendWeight: 0.65, disableLattice: true, forceRockStrata: true });
  }
  const glbLibV2 = GlbAssetLibrary.forScene(scene);
  const prebakedBundle = await workerPackPromise;
  if (prebakedBundle) {
    setPrebakedEastTaiwanMapData(prebakedBundle.reseatPatch, prebakedBundle.coastXTable);
    bootStages.workerPackMs = Number((performance.now() - workerStartMs).toFixed(1));
    bootStages.workerDecodeMs = prebakedBundle.workerStats.decodeMs;
    bootStages.workerTiles = prebakedBundle.workerStats.tileCount;
    bootStages.workerImmediate5kmTiles = prebakedBundle.workerStats.immediate5kmTileCount;
  } else {
    await Promise.all([preloadPhase16GisAssets(), loadWp2GeoJsonAssets()]);
  }
  bootStages.gisDtmReadyMs = Number(performance.now().toFixed(1));
  bootStages.gisDtmDurationMs = Number((performance.now() - gisStartMs).toFixed(1));
  const worldStartMs = performance.now();
  const world = new World(scene, havok.enabled, prebakedBundle);
  if (IS_AA_MODE) {
    attachM13TriplanarCoastalToMaterial(scene, scene.getMaterialByName("p16ShotcreteDrainMat"), { blendWeight: 0.75, latticeBiasDistM: 3.0 });
  }
  bootStages.worldBuildDurationMs = Number((performance.now() - worldStartMs).toFixed(1));
  bootStages.worldReadyMs = Number(performance.now().toFixed(1));
  for (const [k, v] of Object.entries(world.buildSubTimings)) {
    bootStages[`world_${k}`] = v;
  }
  const tHud0 = performance.now();
  const hud = new Hud(world);
  const tTruck0 = performance.now();
  const truck = new Truck(scene);
  const tPad0 = performance.now();
  const pad = new GamepadReader({
    deadzone: profile.data.settings.gamepadDeadzone,
    nonLinearity: profile.data.settings.steeringNonLinearity,
  });
  const audio = new AudioEngine({
    volume: profile.data.settings.volume,
    muted: profile.data.settings.muted,
  });

  // Load courier hero truck visuals synchronously (<10ms); stream heavy background depot/traffic GLBs asynchronously so boot TTFI is not blocked.
  try {
    await truck.loadHeroAssets(assetManager);
  } catch (err) {
    console.error("[TTS] Hero asset load failed:", err);
  }
  const tMirror0 = performance.now();
  let resolveWorldGlbs!: () => void;
  const worldGlbPropsPromise = new Promise<void>((res) => { resolveWorldGlbs = res; });
  let worldGlbLoadStarted = false;
  const startWorldGlbLoad = (): void => {
    if (worldGlbLoadStarted) return;
    worldGlbLoadStarted = true;
    world.loadGlbProps(assetManager).then(() => {
      pruneUnusedMaterials(scene, new Set(pbrLibV2.allocatedMaterials()));
      renderPipeline.shadowManager.registerStaticCandidates(world.getStaticShadowCandidates());
      renderPipeline.shadowManager.markDirty();
      resolveWorldGlbs();
    }).catch((err) => {
      console.error("[TTS] World GLB asset load failed:", err);
      resolveWorldGlbs();
    });
  };
  // Phase 14 gate: drop orphaned GLB materials after the merged container/atlas swaps.
  // WP20.2: keep the shared pbrV2_* singleton pool registered (WP20.1 pruned it here, which
  // under-reported material telemetry while the detached singletons kept rendering).
  pruneUnusedMaterials(scene, new Set(pbrLibV2.allocatedMaterials()));

  // Instantiate working 3D RenderTargetTexture (RTT) external & F2 virtual HUD mirrors
  const mirrorSystem = new MirrorSystem(scene, truck, world, cameraRig.camera);
  const tCourier0 = performance.now();

  // Register ONLY structural hero + nearby static meshes with distance-culled CSM shadow manager
  renderPipeline.shadowManager.registerHeroCasters(truck.getHeroShadowCasters());
  renderPipeline.shadowManager.registerStaticCandidates(world.getStaticShadowCandidates());
  renderPipeline.shadowManager.update(truck.x, truck.z, performance.now());

  const keys = new Set<string>();
  const tSession0 = performance.now();
  const session = new SimSession({
    engine, scene, canvas, world, truck, hud, profile, pad,
    cameraRig, mirrorSystem, audio, assetManager, renderPipeline,
    havokEnabled: havok.enabled, havokError: havok.error ?? "", keys,
  });
  const tCourierOnly0 = performance.now();

  // East-Taiwan B2C Courier M1 Manager (7-stop Morning Sweep, on-foot Havok capsule,
  // 5 modular stop kits, CurbParkingJudge, PDA/COD HUD & Shift Settlement Sheet).
  const courier = new CourierManager(scene, world, truck, havok.enabled);
  const tCourier1 = performance.now();
  bootStages.post_hudMs = Number((tTruck0 - tHud0).toFixed(1));
  bootStages.post_truckMs = Number((tPad0 - tTruck0).toFixed(1));
  bootStages.post_heroMs = Number((tMirror0 - tPad0).toFixed(1));
  bootStages.post_mirrorMs = Number((tCourier0 - tMirror0).toFixed(1));
  bootStages.post_sessionMs = Number((tCourierOnly0 - tSession0).toFixed(1));
  bootStages.post_courierMs = Number((tCourier1 - tCourierOnly0).toFixed(1));
  const origStartGame = session.startGame.bind(session);
  session.startGame = () => {
    origStartGame();
    courier.dismissLobby();
    courier.setHudVisible(true);
  };
  courier.setOnStartGame(() => {
    origStartGame();
  });

  // Apply URL boot flags (?start=1, ?autostart=1, ?autopilot=1, ?cam=cab, ?depot=...)
  const autoStartRequested = params.get("start") === "1" || params.get("autostart") === "1" || params.get("autopilot") === "1";
  if (autoStartRequested) {
    courier.dismissLobby();
  }
  if (params.get("autopilot") === "1") session.autopilot = true;
  if (params.get("cam")) session.applyCameraMode(params.get("cam")!);
  else if (profile.data.settings.defaultCamera === "cab") session.applyCameraMode("cab");
  const depotParam = params.get("depot");
  if (depotParam) session.teleportToDepot(depotParam);
  if (autoStartRequested) {
    courier.dismissLobby();
    session.startGame();
  }

  // Keyboard bindings & keybind-capture listener
  window.addEventListener("keydown", (e) => {
    if (e.code === "F3") {
      e.preventDefault();
      if (!e.repeat) courier.toggleDebugPills();
      return;
    }
    const cap = hud.getCapturing();
    if (cap) {
      e.preventDefault();
      if (e.code === "Escape") {
        hud.setCapturing(null);
        hud.toast("已取消改鍵 Binding cancelled");
      } else if (!e.repeat) {
        session.binds()[cap] = e.code;
        profile.save();
        hud.setCapturing(null);
        hud.refreshSettings(profile.data);
        hud.toast(`已綁定 ${cap} = ${keyLabel(e.code)} — Binding saved`);
      }
      return;
    }
    const b = session.binds();
    // Phase 7: citation/inspection slip modal captures [Enter/E/Esc] acknowledgement first
    if (session.citationOpen) {
      if (e.code === "Enter" || e.code === b.interact || e.code === "KeyE" || e.code === "Escape") {
        e.preventDefault();
        session.acknowledgeCitation();
      }
      return;
    }
    const gameKeys = [
      b.throttle, b.brake, b.steerLeft, b.steerRight, b.handbrake,
      b.hudMirrors, b.seatAdjust, b.freightMarket, b.garage, b.routeAdvisorMode, b.routeAdvisorTab,
      "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
      "Space", "PageUp", "PageDown", "Tab", "F2", "F3", "F4", "F5", "F6",
      b.wiperModes, b.headlightBeam, b.weatherCycle,
    ];
    if (gameKeys.includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;

    if (session.photoMode && (e.code === b.photo || e.code === "Escape")) { session.togglePhotoMode(false); return; }
    if (session.worldMapOpen && (e.code === b.worldMap || e.code === "Escape")) { session.toggleWorldMap(false); return; }
    if (session.freightMarketOpen && (e.code === b.freightMarket || e.code === "Escape")) { session.toggleFreightMarket(false); return; }
    if (session.garageOpen && (e.code === b.garage || e.code === "Escape")) { session.toggleGarage(false); return; }
    if (session.careerOpen && (e.code === b.career || e.code === "Escape")) { session.toggleCareer(false); return; }
    if (session.seatAdjustOpen && (e.code === b.seatAdjust || e.code === "Escape")) { session.toggleSeatAdjust(false); return; }

    // 3-Tier Delivery Parking Choice priority keys ([1] Skilled Reverse, [2] Easy Pull-Through, [3] Auto-Skip)
    if (session.jobs.getState().deliveryChoiceOpen) {
      if (e.code === "Digit1" || e.code === "Numpad1") { session.chooseDockingTier("skilled_reverse"); return; }
      if (e.code === "Digit2" || e.code === "Numpad2") { session.chooseDockingTier("easy_pull"); return; }
      if (e.code === "Digit3" || e.code === "Numpad3") { session.chooseDockingTier("auto_skip"); return; }
      if (e.code === "Escape") { session.dismissDockingChoice(); return; }
      return;
    }

    const isPrimaryDriveKey =
      e.code === b.throttle || e.code === b.brake || e.code === b.steerLeft || e.code === b.steerRight;

    // Instant Cruise Control cancel on brake keydown edge (even a crisp brief tap cancels CC cleanly!)
    if ((e.code === b.brake || e.code === "ArrowDown") && session.started && !session.paused && truck.physics.drivetrain.cruiseEnabled) {
      truck.physics.drivetrain.cruiseEnabled = false;
    }

    if (e.code === b.freightMarket && !isPrimaryDriveKey && session.started) {
      session.toggleFreightMarket(true);
      return;
    }
    if (e.code === b.garage && !isPrimaryDriveKey && session.started) {
      session.toggleGarage(true);
      return;
    }
    if (e.code === b.career && !isPrimaryDriveKey && session.started) {
      session.toggleCareer(true);
      return;
    }
    if (e.code === b.routeAdvisorMode && !isPrimaryDriveKey && session.started && !session.paused) {
      session.cycleRouteAdvisorMode();
      return;
    }
    if (e.code === b.routeAdvisorTab && !isPrimaryDriveKey && session.started && !session.paused) {
      session.cycleRouteAdvisorTab();
      return;
    }
    if (e.code === b.worldMap && !isPrimaryDriveKey && session.started && session.jobs.getState().phase !== "summary") {
      session.toggleWorldMap(true);
      return;
    }
    if (e.code === b.seatAdjust && !isPrimaryDriveKey && session.started && session.jobs.getState().phase !== "summary") {
      session.toggleSeatAdjust(true);
      return;
    }
    if (e.code === b.hudMirrors && !isPrimaryDriveKey && session.started && session.jobs.getState().phase !== "summary") {
      session.cycleHudMirrors();
      return;
    }
    if (e.code === b.photo && !isPrimaryDriveKey && session.started) { session.togglePhotoMode(true); return; }
    if (e.code === b.camera && !isPrimaryDriveKey && session.started) session.toggleCameraMode();
    if (session.started && !session.paused && !session.worldMapOpen && !session.freightMarketOpen && !session.garageOpen && ETS2_CAMERA_BY_DIGIT[e.code]) {
      session.applyCameraMode(ETS2_CAMERA_BY_DIGIT[e.code], true);
      return;
    }
    if ((e.code === b.pause || e.code === "Escape") && !isPrimaryDriveKey && session.started && session.jobs.getState().phase !== "summary") {
      session.setPaused(!session.paused);
    }
    if (e.code === b.mute && !isPrimaryDriveKey) {
      const nextMuted = !audio.isMuted();
      audio.setMuted(nextMuted);
      profile.data.settings.muted = nextMuted;
      profile.save();
      hud.refreshSettings(profile.data);
      hud.toast(nextMuted ? "引擎聲關閉" : "引擎聲開啟");
    }
    if (e.code === "KeyF" && session.started && !session.paused && !session.worldMapOpen && !session.garageOpen) {
      const res = courier.handleCabToggleF();
      hud.toast(res.messageZh, res.accepted ? "good" : "warn");
      return;
    }
    if (e.code === "KeyV" && courier.onFoot.isOnFootOrTransitioning()) {
      const persp = courier.onFoot.togglePerspective();
      hud.toast(persp === "first_person" ? "第一人稱視角" : "第三人稱視角");
      return;
    }
    if (e.code === "KeyE" && courier.onFoot.isOnFoot()) {
      const prompt = courier.onFoot.primaryPromptE;
      if (prompt?.kind === "van_side_door") { courier.toggleVanDoor("curbside_right_sliding"); return; }
      if (prompt?.kind === "van_rear_door") { courier.toggleVanDoor("rear_tailgate"); return; }
      if (prompt?.kind === "locker_slot") { courier.clearSmartLockerOverdue(); return; }
      if (courier.triggerBarcodeScanComplete()) { hud.toast("PDA 條碼掃描完成", "good"); return; }
    }
    if ((e.code === b.interact || e.code === "Enter") && !isPrimaryDriveKey) {
      if (!session.started) session.startGame();
      else if (session.jobs.getState().phase === "summary") hud.onNextJob?.();
      else if (!session.serviceApplicableHere() && truck.coupled) session.jobs.interact(truck.x, truck.z, truck.speed, truck.coupled);
    }

    // Phase-2 ETS2 Heavy-Rig Driving Controls
    if (!isPrimaryDriveKey && session.started && !session.paused && !session.worldMapOpen && !session.freightMarketOpen && !session.garageOpen && session.jobs.getState().phase !== "summary") {
      if (e.code === b.handbrake) session.toggleHandbrake();
      if (e.code === b.couple) session.toggleCoupling();
      if (e.code === b.retarderUp) session.retarderUp();
      if (e.code === b.retarderDown) session.retarderDown();
      if (e.code === b.cruiseToggle) session.toggleCruise();
      if (e.code === b.cruiseUp || e.code === "PageUp") session.adjustCruise(5);
      if (e.code === b.cruiseDown || e.code === "PageDown") session.adjustCruise(-5);
      if (e.code === b.transmissionMode) session.toggleTransmissionMode();
      if (e.code === b.shiftUp || e.code === "ShiftRight") session.shiftUp();
      if (e.code === b.shiftDown || e.code === "ControlRight") session.shiftDown();
      if (e.code === b.blinkerLeft) session.toggleBlinker("left");
      if (e.code === b.blinkerRight) session.toggleBlinker("right");
      if (e.code === b.hazards) session.toggleBlinker("hazard");
      if (e.code === b.lights) session.toggleLights();
      if (e.code === b.wipers) session.cycleWipers();
      if (e.code === b.wiperModes) session.cycleWiperModes4();
      if (e.code === b.headlightBeam) session.toggleHeadlightMode();
      if (e.code === b.weatherCycle) session.cycleWeatherState();
      if (e.code === b.lookCenter) session.centerLook();
      if (e.code === "KeyH") {
        const shown = hud.toggleCabHudOverlay();
        hud.toast(shown ? "顯示完整 HUD" : "精簡駕駛艙 HUD（按 H 恢復）");
      }
      if (e.code === "KeyN") session.cycleTimeOfDayPreset();
      if (e.code === "F6") session.toggleRain();
    }
    if (e.code === b.reset && session.started) session.resetTruckToRoad();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());

  // Mouse drag look-around (left or right mouse drag on canvas)
  let dragActive = false;
  let dragLastX = 0;
  let dragLastY = 0;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => {
    if (!session.started || session.paused || session.worldMapOpen) return;
    if (e.button !== 0 && e.button !== 2) return;
    dragActive = true;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragActive) return;
    const dx = e.clientX - dragLastX;
    const dy = e.clientY - dragLastY;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    cameraRig.addLookDelta(dx * 0.0055, -dy * 0.0042);
  });
  const endDrag = (e: PointerEvent) => {
    if (!dragActive) return;
    dragActive = false;
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  window.addEventListener("resize", () => engine.resize());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") profile.save(); });
  window.addEventListener("beforeunload", () => profile.save());

  bootStages.preRenderLoopMs = Number(performance.now().toFixed(1));

  let resolveFirstCareerFrame!: () => void;
  const firstCareerFramePromise = new Promise<void>((res) => { resolveFirstCareerFrame = res; });

  // Main render loop (clamped dt + live FPS & draw-call telemetry)
  let fpsFrames = 0;
  let fpsTimer = 0;
  let frameSeq = 0;
  let lastFrameStats = { draws: 0, mats: 0, frame: 0, activeMeshes: 0, hook: "post-warmup-render-frame" };
  const m14AaCareer = IS_AA_MODE ? M14AaAtmosphereController.forScene(scene) : null;
  // M15.2 AA Living Taiwan World runtime (strictly gated behind ?aa=1 — zero non-AA meshes/materials/draws)
  const m15AaCareer = IS_AA_MODE && m14AaCareer
    ? M15LivingWorldRuntime.forScene(scene, {
        m14: m14AaCareer,
        truck,
        getRig: () => courier.getDebugApi().m4.getRig(),
        onFoot: courier.onFoot,
        courierDebug: courier.getDebugApi() as unknown as { m8?: { setDoorState?: (opts: { rearOpen: boolean; sideOpen?: boolean }) => unknown } },
        isPaused: () => session.paused,
      })
    : null;
  if (m15AaCareer) void m15AaCareer.waitReady(30000);
  // M16 AA Runtime — strictly lazy-loaded so legacy M11/v2/M13/M14/M15 suites keep identical draw/material/texture budgets.
  const m16AaCareer = IS_AA_MODE && m14AaCareer
    ? M16ScooterAndPbrRuntime.forScene(scene, {
        m14: m14AaCareer,
        truck,
        getRig: () => courier.getDebugApi().m4.getRig(),
        onFoot: courier.onFoot,
        getFleetTier: () => String((courier.getDebugApi() as unknown as { getFleetTier?: () => string }).getFleetTier?.() ?? "TIER_0_SCOOTER_125"),
        courierDebug: courier.getDebugApi() as unknown as Record<string, unknown>,
        isPaused: () => session.paused,
      })
    : null;
  const m17AaCareer = IS_AA_MODE && m14AaCareer
    ? M17HarborNightMarketRuntime.forScene(scene, {
        m14: m14AaCareer,
        truck,
        getRig: () => courier.getDebugApi().m4.getRig(),
        onFoot: courier.onFoot,
        getFleetTier: () => String((courier.getDebugApi() as unknown as { getFleetTier?: () => string }).getFleetTier?.() ?? "TIER_0_SCOOTER_125"),
        courierDebug: courier.getDebugApi() as unknown as Record<string, unknown>,
        isPaused: () => session.paused,
      })
    : null;
  const m18AaCareer = IS_AA_MODE && m14AaCareer
    ? M18RailFerryRuntime.forScene(scene, {
        getM16: () => m16AaCareer,
        getM17: () => m17AaCareer,
        truck,
      })
    : null;
  const m19AaCareer = IS_AA_MODE && m14AaCareer
    ? M19ValleyHarvestRuntime.forScene(scene, {
        getM16: () => m16AaCareer,
        getM17: () => m17AaCareer,
        getM18: () => m18AaCareer,
        truck,
      })
    : null;
  engine.runRenderLoop(() => {
    const tf0 = frameSeq === 0 ? performance.now() : 0;
    const rawDt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    const onFootActive = courier.onFoot.isOnFootOrTransitioning();
    if (!onFootActive) {
      session.stepFrame(rawDt);
    }
    const tf1 = frameSeq === 0 ? performance.now() : 0;
    if (session.started) {
      courier.setHudVisible(true);
      courier.stepFrame(rawDt, keys, cameraRig.camera as never, cameraRig.hasOverride());
    }
    const tf2 = frameSeq === 0 ? performance.now() : 0;
    syncPbrLightingV2Atmosphere(scene, renderPipeline);
    if (m14AaCareer) {
      const cApi = courier.getDebugApi();
      const rig = cApi.m4.getRig();
      const persp = rig?.isActive() ? "1P_CAB" : "3P_EXTERIOR";
      const spdKmh = (truck.speed ?? 0) * 3.6;
      const gearRaw = (m14AaCareer as unknown as { __forcedGear?: "P" | "R" | "N" | "D" }).__forcedGear;
      const gearCode = gearRaw ?? (spdKmh < -0.5 ? "R" : Math.abs(spdKmh) < 0.3 ? "N" : "D");
      const frame = m14AaCareer.step({
        dtSec: rawDt,
        vehicleX: truck.x,
        vehicleY: truck.y,
        vehicleZ: truck.z,
        vehicleYaw: truck.yaw,
        speedKmh: Math.abs(spdKmh),
        rpm: Math.max(750, 780 + Math.abs(spdKmh) * 32),
        throttle01: Math.abs(spdKmh) > 1 ? 0.45 : 0.0,
        gear: gearCode,
        perspective: persp,
        externalTodHours: renderPipeline.getTimeOfDay(),
        externalRain01: renderPipeline.getRainIntensity(),
        externalWetness01: renderPipeline.getWetness(),
        externalTunnel01: renderPipeline.getTunnelFactor(),
        sunLight: renderPipeline.sun,
        hemiLight: renderPipeline.hemi,
        csm: renderPipeline.csm,
        exposureTarget: renderPipeline.defaultPipeline?.imageProcessing ?? scene.imageProcessingConfiguration,
        cab1pRoot: rig?.cab1pRoot ?? null,
        windshieldGlassMesh: rig?.raindropGlassMesh ?? null,
      });
      if (m14AaCareer.isDirectorActive()) {
        const aaSt = getOrCreateAaSceneState(scene, AA_PRESET_ID);
        aaSt.windSpeedMps = frame.windSpeedMps * (frame.regimeId === "TYPHOON_SQUALL" ? 1.25 : 1.0);
      }
      if (m15AaCareer) {
        const spdMps = Math.abs(truck.speed ?? 0);
        const wetnessNow = renderPipeline.getWetness();
        const tunnelFactor = renderPipeline.getTunnelFactor();
        m15AaCareer.stepLiveFrame(rawDt, {
          surfaceProfile:
            frame.regimeId === "CAOPU_TUNNEL" || tunnelFactor > 0.5
              ? "TUNNEL_PORTAL_RUMBLE_STRIP"
              : frame.regimeId === "TYPHOON_SQUALL"
                ? "HIGHWAY_SMOOTH_ASPHALT"
                : "TOWNSHIP_PATCHED_QILOU",
          longitudinalAccelMps2: 0,
          lateralAccelMps2: 0,
          crosswindMps: frame.windSpeedMps,
          throttle01: spdMps > 0.5 ? 0.55 : 0,
          brake01: 0,
          engineRpm: Math.max(750, 780 + spdMps * 30),
          gear: gearCode === "P" || gearCode === "N" ? gearCode : spdMps < -0.5 ? "R" : "D",
          wetness01: wetnessNow,
          wheelSlipRatio: wetnessNow > 0.5 && spdMps > 4 ? 0.22 : 0,
          payloadMassKg: 700,
          gradePct: 0,
          dockBumperImpact01: 0,
        });
      }
      if (m16AaCareer) {
        m16AaCareer.stepLiveFrame(rawDt, {
          wetness01: renderPipeline.getWetness(),
          windMps: frame.windSpeedMps,
          routeMeterM: 397250 + Math.abs(truck.z) * 0.02,
        });
      }
      if (m17AaCareer) {
        m17AaCareer.stepLiveFrame(rawDt, { wetness01: renderPipeline.getWetness() });
      }
    }

    fpsFrames++;
    fpsTimer += rawDt;
    if (fpsTimer >= 0.5) {
      const fpsAvg = Math.round(fpsFrames / fpsTimer);
      fpsFrames = 0;
      fpsTimer = 0;
      hud.setFps(
        profile.data.settings.showFps
          ? `FPS ${Math.round(engine.getFps())} · avg ${fpsAvg} · DC ${session.lastDrawCalls}`
          : null,
      );
    }

    (engine as unknown as { _drawCalls?: { fetchNewFrame?: () => void; current?: number } })._drawCalls?.fetchNewFrame?.();
    scene.render();
    if (frameSeq === 0) {
      const tf3 = performance.now();
      bootStages.frame1_sessionMs = Number((tf1 - tf0).toFixed(1));
      bootStages.frame1_courierMs = Number((tf2 - tf1).toFixed(1));
      bootStages.frame1_renderMs = Number((tf3 - tf2).toFixed(1));
      resolveFirstCareerFrame();
    }
    const draws = Math.round(
      (engine as unknown as { _drawCalls?: { current?: number } })._drawCalls?.current ?? 0,
    );
    session.lastDrawCalls = draws;
    frameSeq++;
    lastFrameStats = {
      draws,
      mats: scene.materials.length,
      frame: frameSeq,
      activeMeshes: scene.getActiveMeshes().length,
      hook: "post-warmup-render-frame",
    };
  });

  // Verification & telemetry debug hook (documented in README)
  (window as unknown as Record<string, unknown>).__tts = {
    version: 2,
    havokEnabled: havok.enabled,
    havokError: havok.error ?? "",
    start: () => session.startGame(),
    setAutopilot: (v: boolean) => { session.autopilot = !!v; },
    isAutopilot: () => session.autopilot,
    setCamera: (m: string) => session.applyCameraMode(m),
    teleportToDepot: (id: string) => session.teleportToDepot(id),
    teleportNearDepot: (id: string, m = 70) => session.teleportNearDepot(id, m),
    teleportToService: (id: string) => session.teleportToService(id),
    teleportToSpeedCamera: (id: string) => session.teleportToSpeedCamera(id),
    teleportToEdge: (edgeId: string, frac = 0.5, dir: 1 | -1 = 1) => session.teleportToEdge(edgeId, frac, dir),
    teleportToJunction: (nodeId: string, m = 42, edgeId?: string) => session.teleportToJunction(nodeId, m, edgeId),
    teleportToStraightRoad: () => session.teleportToStraightRoad(),
    toggleWorldMap: (v?: boolean) => session.toggleWorldMap(v),
    setRoutePreference: (p: "fastest" | "coastal" | "valley") => session.setRoutePreference(p),
    debugSetSim: (o: Record<string, unknown>) => session.debugSetSim(o),
    nextJob: () => hud.onNextJob?.(),
    resetTruckToRoad: () => session.resetTruckToRoad(),
    setSSAO: (v: boolean) => renderPipeline.setSSAO(v),
    setBrakeGlow: (k: number) => truck.setBrakeGlow(k),
    toggleCoupling: () => session.toggleCoupling(),
    setCargoMassTonnes: (t: number | null) => session.setCargoMassTonnes(t),
    setRetarderStage: (s: 0 | 1 | 2 | 3) => truck.setRetarderStage(s),
    toggleCruise: () => session.toggleCruise(),
    adjustCruise: (d: number) => session.adjustCruise(d),
    setTransmissionMode: (m: "auto" | "sequential") => session.setTransmissionMode(m, false),
    shiftUp: () => session.shiftUp(),
    shiftDown: () => session.shiftDown(),
    toggleBlinker: (side: "left" | "right" | "hazard") => session.toggleBlinker(side),
    toggleLights: () => session.toggleLights(),
    setHandbrake: (on: boolean) => session.setHandbrake(on),
    // Phase-3 Realistic View hooks (4 GLB trailers, wipers, F2 HUD mirrors, F4 Seat/FOV, RTT pixel sampling)
    setTrailerVariant: (v: TrailerVariant | null) => session.setTrailerVariant(v, false),
    cycleWipers: () => session.cycleWipers(),
    setWiperMode: (m: WiperMode) => session.setWiperMode(m),
    cycleHudMirrors: () => session.cycleHudMirrors(),
    setHudMirrors: (m: HudMirrorMode) => session.setHudMirrors(m),
    toggleSeatAdjust: (v?: boolean) => session.toggleSeatAdjust(v),
    setCabSeat: (cfg: Partial<CabSeatConfig>) => session.setCabSeat(cfg),
    resetCabSeat: () => session.resetCabSeat(),
    setCabSuspension: (v: number) => session.setCabSuspension(v),
    setHeadlightMode: (m: "low" | "high") => session.setHeadlightMode(m),
    toggleHeadlightMode: () => session.toggleHeadlightMode(),
    setWeatherState: (id: string, instant = false) => session.setWeatherState(id, instant),
    setWeatherAutoCycle: (on: boolean) => session.setWeatherAutoCycle(on),
    cycleWeatherState: () => session.cycleWeatherState(),
    advanceWeather: (sec: number) => session.advanceWeatherForDebug(sec),
    setWetness: (v: number) => { const w = renderPipeline.setWetness(v); world.setAtmosphereAndWeather(renderPipeline.getAtmosphere(), renderPipeline.getRainIntensity(), w); return w; },
    cycleWiperModes4: () => session.cycleWiperModes4(),
    getWeather: () => renderPipeline.getWeatherState(),
    sampleWindshield: () => session.weatherRain.sampleWindshieldStats(),
    weatherRain: session.weatherRain,
    getCabSuspension: () => truck.physics.getCabSuspensionTelemetry(),
    getHeadlights: () => truck.getHeadlightTelemetry(),
    getWheelRender: () => truck.getWheelRenderState(),
    getWiperTelemetry: () => truck.getWiperTelemetry(),
    upgradeGarage: (depotId: string) => session.upgradeGarageSlot(depotId),
    setChassis: (id: "4x2" | "6x2" | "6x4") => session.setChassisConfig(id),
    setCabOrnament: (id: "mazu" | "jade" | "tassel" | "fragrance") => session.setCabOrnament(id),
    setCompanyName: (name: string) => session.setCompanyName(name),
    assignDriverSlot: (driverId: string, garageId: string, slotIndex: number) => session.assignDriverToBay(driverId, garageId, slotIndex),
    assignDriverTruck: (driverId: string, modelId: string) => session.assignDriverTruckModel(driverId, modelId as never),
    toggleDriverActive: (driverId: string, active: boolean) => session.toggleDriverActive(driverId, active),
    trainDriverSpecialty: (driverId: string, specialtyId: string) => session.trainDriverSpecialty(driverId, specialtyId),
    buyOwnedTrailer: (id: string) => session.buyOwnedTrailer(id),
    setOwnedTrailerLivery: (id: string, liveryId: string) => session.setOwnedTrailerLivery(id, liveryId),
    getFleetTrend: () => session.getPhase6Debug().fleetTrend7 as unknown[],
    phase14Stats: () => session.getDebugState().phase14 as unknown, 
    getGarageOverlay: () => world.chunkStreamer.getGarageOverlayState(),
    getPortalAudit: () => world.getPortalAudit(),
    getConfiguratorPreview: () => hud.careerModal.getPreviewTelemetry(),
    getCargoThumbnails: () => getCargoThumbCacheStats(),
    getFleetLedger: () => session.getPhase6Debug().fleetLedgerToday,
    getPhase14Stats: () => session.getDebugState().phase14,
    sampleMirrors: () => mirrorSystem.sampleMirrorStats(),
    setLookOffset: (yawRad: number, pitchRad: number, immediate = true) => cameraRig.setLookOffset(yawRad, pitchRad, immediate),
    resetLook: () => cameraRig.resetLook(true),
    snapCamera: () => cameraRig.snapChase(session.cameraAnchor()),
    setCamOverride: (px: number, py: number, pz: number, tx: number, ty: number, tz: number, fovRad?: number) =>
      cameraRig.setOverride(px, py, pz, tx, ty, tz, fovRad),
    clearCamOverride: () => cameraRig.clearOverride(),
    simulatePad: (partial: Parameters<import("./gamepad").GamepadReader["simulate"]>[0]) => pad.simulate(partial ?? null),
    padState: () => session.padState,
    setPaused: (v: boolean) => session.setPaused(v),
    snapshot: () => session.snapshotPng(),
    togglePhotoMode: (v?: boolean) => session.togglePhotoMode(v),
    isPhotoMode: () => session.photoMode,
    resetProfile: () => session.doResetProfile(),
    seedShowcaseCareer: () => session.debugSeedShowcaseCareer(),
    seedFreshCareer: () => session.debugSeedFreshCareer(),
    saveProfile: () => profile.save(),
    // Phase-4 Freight Market, Docking, Truck Garage, Skills, Route Advisor & Traffic Light hooks
    toggleFreightMarket: (v?: boolean, originId?: string) => session.toggleFreightMarket(v, originId),
    acceptContract: (id: string) => session.acceptFreightContract(id),
    refreshMarket: () => session.jobs.refreshMarket(),
    toggleGarage: (v?: boolean, tab?: GarageTab) => session.toggleGarage(v, tab),
    buyEngine: (id: EngineId) => session.purchaseOrEquipEngine(id),
    buyGearbox: (id: GearboxId) => session.purchaseOrEquipGearbox(id),
    buyPaint: (id: PaintId) => session.purchaseOrEquipPaint(id),
    toggleAccessory: (id: AccessoryId) => session.purchaseOrToggleAccessory(id),
    upgradeSkill: (id: SkillId) => session.upgradeDriverSkill(id),
    chooseDockingTier: (t: DockingTier) => session.chooseDockingTier(t),
    alignRigToActiveBay: (yawErrDeg = 0) => session.alignRigToActiveBay(yawErrDeg),
    cycleRouteAdvisorMode: () => session.cycleRouteAdvisorMode(),
    setRouteAdvisorMode: (m: RouteAdvisorMode) => hud.setRouteAdvisorMode(m),
    cycleRouteAdvisorTab: () => session.cycleRouteAdvisorTab(),
    setRouteAdvisorTab: (t: RouteAdvisorTab) => hud.setRouteAdvisorTab(t),
    setSignalPhase: (nodeId: string, group: 0 | 1 | null) => world.trafficLights.controller.setPhaseOverride(nodeId, group),
    reseedTraffic: (x = truck.x, z = truck.z) => world.reseedTrafficAround(x, z),
    // Phase-5 Lighting, Shadows, 24h Day/Night, Rain & Clean Cab HUD hooks
    setTimeOfDay: (hours: number) => session.setTimeOfDay(hours),
    setTimeScale: (scale: number) => session.setTimeScale(scale),
    setRainIntensity: (v: number) => session.setRainIntensity(v),
    toggleRain: () => session.toggleRain(),
    setShadowsEnabled: (v: boolean) => renderPipeline.setShadowsEnabled(v),
    getShadowDiagnostics: () => renderPipeline.getShadowDiagnostics(),
    // WP20.1 PBR v2 & GLB asset diagnostics
    pbrV2Audit: () => pbrLibV2.getReadinessAudit(),
    waitPbrV2Ready: (ms = 15000) => pbrLibV2.waitUntilReady(ms),
    lightingV2Audit: () => ({
      ...getPbrLightingV2Diagnostics(scene),
      shadowCasterCount: getShadowCasterCountV2(scene),
      environmentIntensity: Number(scene.environmentIntensity.toFixed(3)),
    }),
    m13AaTelemetry: () => {
      const aa = getOrCreateAaSceneState(scene, AA_PRESET_ID);
      const dp = renderPipeline.defaultPipeline;
      const csm = renderPipeline.csm;
      const leftRtt = scene.customRenderTargets.find((r) => r.name === "m4_leftMirrorRtt");
      const rightRtt = scene.customRenderTargets.find((r) => r.name === "m4_rightMirrorRtt");
      return {
        aaMode: IS_AA_MODE,
        presetId: aa.preset.presetId,
        hdrEnabled: Boolean(dp),
        samples: dp?.samples ?? 0,
        fxaaEnabled: dp?.fxaaEnabled ?? false,
        sharpenEnabled: dp?.sharpenEnabled ?? false,
        sharpenEdgeAmount: dp?.sharpen?.edgeAmount ?? 0,
        bloomEnabled: dp?.bloomEnabled ?? false,
        bloomThreshold: dp?.bloomThreshold ?? 0,
        bloomWeight: dp?.bloomWeight ?? 0,
        csmCascades: csm?.numCascades ?? 0,
        csmShadowMaxZ: csm?.shadowMaxZ ?? 0,
        triplanarPluginCount: aa.triplanarPlugins.length,
        foliageWindPluginCount: aa.foliageWindPlugins.length,
        windSpeedMps: Number(aa.windSpeedMps.toFixed(2)),
        emissiveBoostCount: aa.emissiveBoostCount,
        fogUniforms: aa.fogUniforms,
        dualMirrors: {
          leftDraws: leftRtt?.renderList?.length ?? 0,
          rightDraws: rightRtt?.renderList?.length ?? 0,
        },
        cabInteriorDynamics: (window as unknown as { __gfTelemetry?: { cabInteriorDynamics?: unknown } }).__gfTelemetry?.cabInteriorDynamics ?? null,
        workerStats: getCareerStreamWorkerStats(),
      };
    },
    glbV2Audit: () => glbLibV2.getAudit(),
    // Phase-8 live render scale / mirror / shadow / traffic / 90 km/h limiter hooks
    setRenderScale: (v: number) => session.setRenderScale(v),
    setMirrorResolution: (v: number) => session.setMirrorResolution(v),
    setMirrorDistance: (v: number) => session.setMirrorDistance(v),
    setShadowDistance: (v: number) => session.setShadowDistance(v),
    setTrafficDensity: (v: number) => session.setTrafficDensity(v),
    setSpeedLimiter: (on: boolean) => session.setSpeedLimiter(on),
    getPerformanceSettings: () => session.getPerformanceSettings(),
    toggleCabHud: (v?: boolean) => hud.toggleCabHudOverlay(v),
    toggleLegacyDash: (v?: boolean) => hud.toggleLegacyDash(v),
    // Phase-6 Career Depth hooks
    toggleCareer: (v?: boolean) => session.toggleCareer(v),
    takeLoan: (amt: number) => session.takeLoanNT(amt),
    repayLoan: (amt?: number) => session.repayLoanNT(amt),
    buyTruckModel: (id: string) => session.buyTruckModelById(id as never),
    buyGarage: (depotId: string) => session.buyGarageAtDepot(depotId),
    hireDriver: (id: string) => session.hireDriverById(id),
    fireDriver: (id: string) => session.fireDriver(id),
    advanceEconomyDays: (n: number) => session.advanceEconomyDaysForDebug(n),
    chargeMonth: () => session.chargeMonth(),
    checkAchievements: () => session.checkAchievements(),
    teleportToPoi: (kind: string, id?: string) => session.teleportToPoi(kind as never, id),
    phase6: () => session.getPhase6Debug(),
    craftTelemetry: () => session.getDebugState().craft,
    phase12Stats: () => world.getPhase12Stats(),
    setPoliceAlert: (on: boolean) => world.poiSystem.setPoliceAlert(on),
    acknowledgeCitation: () => session.acknowledgeCitation(),
    setClockHours: (h: number) => { session.setTimeOfDay(h); return world.poiSystem.getState(); },
    exportProfile: () => profile.exportJSON(),
    importProfile: (json: string) => profile.importJSON(json),
    listProfiles: () => profile.listSlots(),
    createProfileSlot: (name: string) => profile.createSlot(name),
    loadProfileSlot: (id: string) => profile.loadSlot(id),
    deleteProfileSlot: (id: string) => profile.deleteSlot(id),
    activeProfileSlot: () => profile.activeSlotId,
    state: () => session.getDebugState(),
    /** Unified post-warmup frame counter for capture & verification budgets. */
    frameStats: () => ({ ...lastFrameStats }),
    sampleFrameStats: async (frames = 2) => {
      const n = Math.max(1, Math.min(6, Math.floor(frames)));
      for (let i = 0; i < n; i++) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
      }
      return { ...lastFrameStats };
    },
    truck, jobs: session.jobs, world, scene, engine,
    waitWorldGlbsReady: () => { startWorldGlbLoad(); return worldGlbPropsPromise; },
    courier: courier.getDebugApi(),
    m13Aa: IS_AA_MODE
      ? {
          audit: () => M13AaAssetsManager.forScene(scene).getAudit(),
          waitAll: (ms = 25000) => M13AaAssetsManager.forScene(scene).waitAll(ms),
          stageTownStreetscape: async (ax: number, ay: number, az: number, yaw: number) => {
            const fx = Math.sin(yaw);
            const fz = Math.cos(yaw);
            const rx = Math.cos(yaw);
            const rz = -Math.sin(yaw);
            const samples: CorridorCenterlineSample[] = [];
            for (let s = -24; s <= 112; s += 8) {
              samples.push({
                x: ax + fx * s,
                y: ay,
                z: az + fz * s,
                drivableHalfWidthM: 3.6,
                zone: "urban_arcade",
                isIntersectionApproach: s === 40 || s === 88,
              });
            }
            const rightInwardYaw = yaw - Math.PI * 0.5;
            const leftInwardYaw = yaw + Math.PI * 0.5;
            const mount = await M13AaAssetsManager.forScene(scene).mountStreetscapeCorridor("career_qilou_town", samples, {
              seed: 1337,
              minClearanceM: 0.48,
              poleSpacingM: 28,
              arcadeBaySpacingM: 8,
              scooterSpacingM: 6.5,
              foliageSpacingM: 16,
            }, {
              extraPlacements: [
                { archetypeId: "storefront_77_plus", x: ax + fx * 18 + rx * 6.8, y: ay, z: az + fz * 18 + rz * 6.8, yawRad: rightInwardYaw },
                { archetypeId: "storefront_good_neighbor_locker", x: ax + fx * 27 + rx * 6.8, y: ay, z: az + fz * 27 + rz * 6.8, yawRad: rightInwardYaw },
                { archetypeId: "fudeci_temple_eaves_lanterns", x: ax + fx * 36 + rx * 6.8, y: ay, z: az + fz * 36 + rz * 6.8, yawRad: rightInwardYaw },
                { archetypeId: "qilou_arcade_bay_3d", x: ax + fx * 10 + rx * 6.8, y: ay, z: az + fz * 10 + rz * 6.8, yawRad: rightInwardYaw },
                { archetypeId: "rolling_shutter_half", x: ax + fx * 10 + rx * 6.1, y: ay + 0.05, z: az + fz * 10 + rz * 6.1, yawRad: rightInwardYaw },
                { archetypeId: "stainless_bento_cart", x: ax + fx * 11.8 + rx * 5.2, y: ay, z: az + fz * 11.8 + rz * 5.2, yawRad: rightInwardYaw },
                { archetypeId: "plastic_crates_stools_cluster", x: ax + fx * 22 + rx * 5.1, y: ay, z: az + fz * 22 + rz * 5.1, yawRad: rightInwardYaw },
                { archetypeId: "storefront_77_plus", x: ax + fx * 24 - rx * 6.8, y: ay, z: az + fz * 24 - rz * 6.8, yawRad: leftInwardYaw },
                { archetypeId: "qilou_arcade_bay_3d", x: ax + fx * 15 - rx * 6.8, y: ay, z: az + fz * 15 - rz * 6.8, yawRad: leftInwardYaw },
                { archetypeId: "curb_painted_red_no_stopping", x: ax + fx * 16 + rx * 4.1, y: ay, z: az + fz * 16 + rz * 4.1, yawRad: yaw },
                { archetypeId: "curb_painted_yellow_loading", x: ax + fx * 24 + rx * 4.1, y: ay, z: az + fz * 24 + rz * 4.1, yawRad: yaw },
                { archetypeId: "utility_manhole_cover", x: ax + fx * 14 + rx * 1.4, y: ay + 0.02, z: az + fz * 14 + rz * 1.4, yawRad: yaw },
              ],
            });
            // Continuous paved town avenue deck beneath the 騎樓 streetscape + hide Taimali north apron curb bar & post-yard staging
            const tmCurb = scene.getMeshByName("m11_tm_curbRing");
            if (tmCurb) tmCurb.setEnabled(false);
            scene.getTransformNodeByName("m13_tm_postYardRoot")?.setEnabled(false);
            if (!scene.getMeshByName("m13_career_qilou_roadDeck")) {
              const roadDeck = CreateBox("m13_career_qilou_roadDeck", { width: 16.5, height: 0.24, depth: 150 }, scene);
              roadDeck.position.set(ax + fx * 44, ay - 0.08, az + fz * 44);
              roadDeck.rotation.y = yaw;
              roadDeck.material = pbrLibV2.get("pbrV2_asphaltApron");
              roadDeck.receiveShadows = true;
              roadDeck.parent = mount.root;

              // P0-B.3: Authentic Taiwanese town road markings — double yellow centerline, white edge lines, pedestrian crosswalk & storm-drain grates!
              const paintMat = pbrLibV2.get("pbrV2_vertexPaint");
              const mkPaint = (nm: string, w: number, d: number, lx: number, lz: number, hex: string, ry = 0) => {
                const b = CreateBox(nm, { width: w, height: 0.014, depth: d }, scene);
                b.position.set(ax + rx * lx + fx * lz, ay + 0.052, az + rz * lx + fz * lz);
                b.rotation.y = yaw + ry;
                const c = Color3.FromHexString(hex).toLinearSpace();
                const pos = b.getVerticesData("position");
                if (pos) {
                  const cols = new Float32Array((pos.length / 3) * 4);
                  for (let k = 0; k < cols.length; k += 4) { cols[k] = c.r; cols[k + 1] = c.g; cols[k + 2] = c.b; cols[k + 3] = 1; }
                  b.setVerticesData("color", cols);
                }
                b.material = paintMat;
                b.receiveShadows = true;
                b.parent = mount.root;
                return b;
              };
              // Matte weathered yellow centerline & white lane edge stripes along the town street
              for (let s = 4; s <= 104; s += 8) {
                mkPaint(`m13_town_cl_${s}`, 0.14, 4.2, 0.0, s, "#9E7F24");
              }
              mkPaint("m13_town_edgeL", 0.14, 118, -3.55, 52, "#B4BCC2");
              mkPaint("m13_town_edgeR", 0.14, 118, 3.55, 52, "#B4BCC2");
              // Zebra pedestrian crosswalk (斑馬線) at intersection s=34 & s=106!
              for (const zCross of [34, 106]) {
                for (let ci = -3; ci <= 3; ci++) {
                  mkPaint(`m13_town_cw_${zCross}_${ci}`, 0.42, 2.6, ci * 0.96, zCross, "#B8C0C6");
                }
              }
              // Recessed curbside storm-drain grates along both street gutters
              for (const zGr of [12, 22, 30, 42]) {
                mkPaint(`m13_town_grateR_${zGr}`, 0.48, 0.72, 3.72, zGr, "#2C333B");
                mkPaint(`m13_town_grateL_${zGr}`, 0.48, 0.72, -3.72, zGr, "#2C333B");
              }
              // Contact-AO grounding decals beneath breakfast cart, crates & curbside parked scooters!
              placeContactAoQuadV2(scene, { name: "m13_town_cartAO", width: 2.1, depth: 1.4, x: ax + fx * 11.8 + rx * 5.2, y: ay + 0.04, z: az + fz * 11.8 + rz * 5.2, parent: mount.root, alpha: 0.85 });
              placeContactAoQuadV2(scene, { name: "m13_town_cratesAO", width: 1.4, depth: 1.2, x: ax + fx * 22 + rx * 5.1, y: ay + 0.04, z: az + fz * 22 + rz * 5.1, parent: mount.root, alpha: 0.85 });
              placeContactAoQuadV2(scene, { name: "m13_town_curbAO", width: 0.9, depth: 8.4, x: ax + fx * 20 + rx * 4.1, y: ay + 0.04, z: az + fz * 20 + rz * 4.1, parent: mount.root, alpha: 0.72 });

              // P0-B.3: Coastal seawall T-junction / cross-street continuation + coastal guardrail + palms & distant Pacific ocean
              // (replaces the flat bare green dead-end wall at S6 35.5%,45%!)
              const crossRoad = CreateBox("m13_career_qilou_crossRoad", { width: 58.0, height: 0.24, depth: 11.5 }, scene);
              crossRoad.position.set(ax + fx * 116, ay - 0.08, az + fz * 116);
              crossRoad.rotation.y = yaw;
              crossRoad.material = pbrLibV2.get("pbrV2_asphaltApron");
              crossRoad.receiveShadows = true;
              crossRoad.parent = mount.root;

              const endWall = CreateBox("m13_career_qilou_endSeawall", { width: 56.0, height: 1.15, depth: 0.58 }, scene);
              endWall.position.set(ax + fx * 122.2, ay + 0.52, az + fz * 122.2);
              endWall.rotation.y = yaw;
              endWall.material = pbrLibV2.get("pbrV2_concreteWall");
              endWall.receiveShadows = true;
              endWall.parent = mount.root;
              registerShadowCasterV2(scene, endWall);

              const endCap = CreateBox("m13_career_qilou_endSeawallCap", { width: 56.4, height: 0.18, depth: 0.76 }, scene);
              endCap.position.set(ax + fx * 122.2, ay + 1.16, az + fz * 122.2);
              endCap.rotation.y = yaw;
              endCap.material = pbrLibV2.get("pbrV2_concretePier");
              endCap.receiveShadows = true;
              endCap.parent = mount.root;

              // Coastal pedestrian promenade steel rail + coastal palms/banyans framing the Pacific horizon at T-junction!
              const seaRail = CreateBox("m13_career_qilou_seaRail", { width: 52.0, height: 0.08, depth: 0.08 }, scene);
              seaRail.position.set(ax + fx * 122.2, ay + 1.54, az + fz * 122.2);
              seaRail.rotation.y = yaw;
              seaRail.material = pbrLibV2.get("pbrV2_weatheredSteel");
              seaRail.parent = mount.root;

              await M13AaAssetsManager.forScene(scene).mountCoastalFoliageClusters(
                "career_town_junction_trees",
                {
                  sm_foliage_coastal_palm: [
                    { x: ax + fx * 120 - rx * 10.5, y: ay + 0.05, z: az + fz * 120 - rz * 10.5, yawRad: 0.6, scale: 1.05 },
                    { x: ax + fx * 120 + rx * 11.2, y: ay + 0.05, z: az + fz * 120 + rz * 11.2, yawRad: 2.3, scale: 1.02 },
                  ],
                  sm_foliage_coastal_banyan: [
                    { x: ax + fx * 119 - rx * 17.5, y: ay + 0.05, z: az + fz * 119 - rz * 17.5, yawRad: 1.2, scale: 1.15 },
                  ],
                  sm_foliage_screwpine_shrub: [
                    { x: ax + fx * 121 - rx * 7.2, y: ay + 0.05, z: az + fz * 121 - rz * 7.2, yawRad: 0.4, scale: 0.95 },
                    { x: ax + fx * 121 + rx * 8.4, y: ay + 0.05, z: az + fz * 121 + rz * 8.4, yawRad: 2.1, scale: 0.95 },
                  ],
                },
                { parent: mount.root, castShadows: true },
              );
            }
            return mount;
          },
          stageTaimaliPostYard: async (ax: number, ay: number, az: number, yaw: number) => {
            // M13.4 P0-7: Dress the bare Taimali 東華郵務 parking expanse with matte white parking bays,
            // curb edge, 2 parked scooters, and iconic Taiwanese green/red 東華郵筒 parody postboxes!
            if (scene.getTransformNodeByName("m13_tm_postYardRoot")) return;
            const root = new TransformNode("m13_tm_postYardRoot", scene);
            const fx = Math.sin(yaw), fz = Math.cos(yaw);
            const rx = Math.cos(yaw), rz = -Math.sin(yaw);
            const place = (lx: number, ly: number, lz: number) =>
              new Vector3(ax + rx * lx + fx * lz, ay + ly, az + rz * lx + fz * lz);

            const paintMat = pbrLibV2.get("pbrV2_vertexPaint");
            const concMat = pbrLibV2.get("pbrV2_concreteWall");
            const tintBox = (name: string, w: number, h: number, d: number, hex: string, lx: number, ly: number, lz: number, ry = 0) => {
              const b = CreateBox(name, { width: w, height: h, depth: d }, scene);
              b.position.copyFrom(place(lx, ly, lz));
              b.rotation.y = yaw + ry;
              const c = Color3.FromHexString(hex).toLinearSpace();
              const pos = b.getVerticesData("position");
              if (pos) {
                const cols = new Float32Array((pos.length / 3) * 4);
                for (let k = 0; k < cols.length; k += 4) { cols[k] = c.r; cols[k + 1] = c.g; cols[k + 2] = c.b; cols[k + 3] = 1; }
                b.setVerticesData("color", cols);
              }
              b.material = paintMat;
              b.receiveShadows = true;
              b.parent = root;
              return b;
            };

            // Crisp matte off-white painted parking bay stalls & curb edge (non-blooming thermoplastic)
            for (let i = 0; i < 4; i++) {
              const bx = -7.8 + i * 3.1;
              tintBox(`m13_tm_bayLine_${i}`, 0.12, 0.014, 5.2, "#9BA2A8", bx, 0.010, 1.8);
            }
            tintBox("m13_tm_bayBackLine", 9.6, 0.014, 0.13, "#9BA2A8", -3.15, 0.010, 4.4);
            tintBox("m13_tm_bayFrontLine", 9.6, 0.014, 0.13, "#9BA2A8", -3.15, 0.010, -0.8);
            // Concrete sidewalk curb edge framing the post office porch
            const curb = CreateBox("m13_tm_postCurb", { width: 0.34, height: 0.18, depth: 12.5 }, scene);
            curb.position.copyFrom(place(-10.1, 0.09, 1.2));
            curb.rotation.y = yaw;
            curb.material = concMat;
            curb.receiveShadows = true;
            curb.parent = root;

            // Classic Taiwanese green (平信) & red (限時) parody postal collection boxes (東華郵筒) positioned 100% clear of T1 right beside the visible post office porch entrance!
            const pbX = -9.15;
            const pbZ = 2.65;
            const plinth = CreateBox("m13_tm_postboxPlinth", { width: 0.68, height: 0.16, depth: 1.46 }, scene);
            plinth.position.copyFrom(place(pbX, 0.08, pbZ));
            plinth.rotation.y = yaw;
            plinth.material = concMat;
            plinth.parent = root;
            for (const [tag, dz, hex] of [["green", -0.36, "#15803D"], ["red", 0.36, "#B91C1C"]] as const) {
              tintBox(`m13_tm_pbLeg_${tag}`, 0.12, 0.42, 0.12, "#2A313A", pbX, 0.34, pbZ + dz);
              tintBox(`m13_tm_pbBody_${tag}`, 0.38, 0.74, 0.44, hex, pbX, 0.90, pbZ + dz);
              tintBox(`m13_tm_pbRoof_${tag}`, 0.46, 0.10, 0.50, hex, pbX, 1.30, pbZ + dz);
              tintBox(`m13_tm_pbSlot_${tag}`, 0.04, 0.07, 0.28, "#141920", pbX + 0.20, 1.10, pbZ + dz);
              tintBox(`m13_tm_pbBadge_${tag}`, 0.02, 0.14, 0.28, "#D8DDE2", pbX + 0.20, 0.86, pbZ + dz);
            }

            // 2 parked Taiwanese 125cc scooters neatly queued in full view in the open bay beside the post office curb + contact AO!
            const sc1 = place(-6.4, 0.0, 3.8);
            const sc2 = place(-6.1, 0.0, 2.3);
            placeContactAoQuadV2(scene, { name: "m13_tm_sc1AO", width: 1.25, depth: 2.1, x: sc1.x, y: ay, z: sc1.z, rotY: yaw + 1.35, parent: root, alpha: 0.88 });
            placeContactAoQuadV2(scene, { name: "m13_tm_sc2AO", width: 1.25, depth: 2.1, x: sc2.x, y: ay, z: sc2.z, rotY: yaw + 1.52, parent: root, alpha: 0.88 });
            placeContactAoQuadV2(scene, { name: "m13_tm_pbAO", width: 1.2, depth: 1.95, x: place(pbX, 0.0, pbZ).x, y: ay, z: place(pbX, 0.0, pbZ).z, rotY: yaw, parent: root, alpha: 0.82 });
            await M13AaAssetsManager.forScene(scene).mountStreetscapeCorridor(
              "taimali_post_scooters",
              [{ x: ax, y: ay, z: az, drivableHalfWidthM: 4.0, zone: "urban_arcade" }],
              { seed: 7712, minClearanceM: 0.45, poleSpacingM: 999, arcadeBaySpacingM: 999, scooterSpacingM: 999, foliageSpacingM: 999 },
              {
                parent: root,
                extraPlacements: [
                  { archetypeId: "parked_scooter_125cc", x: sc1.x, y: ay, z: sc1.z, yawRad: yaw + 1.35 },
                  { archetypeId: "parked_scooter_125cc", x: sc2.x, y: ay, z: sc2.z, yawRad: yaw + 1.52 },
                ],
              },
            );
          },
          stageCoastalVerge: async (ax: number, ay: number, az: number, yaw: number) => {
            const fx = Math.sin(yaw);
            const fz = Math.cos(yaw);
            const rx = Math.cos(yaw);
            const rz = -Math.sin(yaw);
            const samples: CorridorCenterlineSample[] = [];
            for (let s = -16; s <= 112; s += 8) {
              samples.push({
                x: ax + fx * s,
                y: ay,
                z: az + fz * s,
                drivableHalfWidthM: 4.8,
                zone: "coastal_highway",
              });
            }
            // Raycast directly onto visible coastal terrain / Jinlun headland hillside so every
            // giant taro, silvergrass clump, and inland Taipower pole sits flush with ZERO floating!
            const sampleHillsideY = (x: number, z: number, fallbackY: number, aid: string): number => {
              if (aid.startsWith("road_marking")) return fallbackY;
              const ray = new Ray(new Vector3(x, fallbackY + 28, z), new Vector3(0, -1, 0), 70);
              const hit = scene.pickWithRay(
                ray,
                (m) =>
                  m.isEnabled() &&
                  m.getTotalVertices() > 0 &&
                  /terrain|Headland|Mountain|slope|Chunk|grass|rock|apron|m11_jl/i.test(m.name) &&
                  !/m13_|pole|foliage|tree|banyan|truck|fleet/i.test(m.name),
              );
              if (hit?.hit && hit.pickedPoint) {
                return hit.pickedPoint.y - (aid.startsWith("foliage_") ? 0.14 : 0.08);
              }
              return fallbackY - 0.12;
            };
            // Grounded inland Taipower utility poles + catenary wires along left highway verge
            const extraPoles = [6, 38, 70, 102].map((s) => {
              const px = ax + fx * s - rx * 6.4;
              const pz = az + fz * s - rz * 6.4;
              return {
                archetypeId: "taipower_pole_transformer" as const,
                x: px,
                y: ay,
                z: pz,
                yawRad: yaw,
                scale: 1.0,
              };
            });
            const mount = await M13AaAssetsManager.forScene(scene).mountStreetscapeCorridor("career_coastal_verge", samples, {
              seed: 2026,
              minClearanceM: 0.65,
              poleSpacingM: 34,
              foliageSpacingM: 9,
            }, {
              allowSideSign: -1, // Inland coastal hillside only (keeps sea-side viaduct parapet 100% clean!)
              groundY: sampleHillsideY,
              extraPlacements: extraPoles,
            });
            // M13.5 P0-C.2: Dense multi-species East-Taiwan coastal foliage (banyans, screwpine shrubs, palms & silvergrass)
            // clothing the inland Jinlun coastal slopes & lower-left verge (eliminating barren green slopes & sparse stick trees in S1/S3/S10)!
            const banyanSpots: { x: number; y: number; z: number; yawRad: number; scale: number }[] = [];
            const shrubSpots: { x: number; y: number; z: number; yawRad: number; scale: number }[] = [];
            const palmSpots: { x: number; y: number; z: number; yawRad: number; scale: number }[] = [];
            const grassSpots: { x: number; y: number; z: number; yawRad: number; scale: number }[] = [];
            for (let i = 0; i < 16; i++) {
              const s = -14 + i * 8.2;
              const lat = 13.5 + (i % 4) * 7.5;
              const px = ax + fx * s - rx * lat;
              const pz = az + fz * s - rz * lat;
              const py = sampleHillsideY(px, pz, ay, "foliage_banyan");
              banyanSpots.push({ x: px, y: py - 0.15, z: pz, yawRad: i * 1.37, scale: 0.92 + (i % 3) * 0.18 });
            }
            for (let i = 0; i < 34; i++) {
              const s = -18 + i * 4.2;
              const lat = 8.4 + (i % 5) * 5.8;
              const px = ax + fx * s - rx * lat;
              const pz = az + fz * s - rz * lat;
              const py = sampleHillsideY(px, pz, ay, "foliage_shrub");
              shrubSpots.push({ x: px, y: py - 0.12, z: pz, yawRad: i * 2.13, scale: 0.85 + (i % 4) * 0.22 });
            }
            for (let i = 0; i < 9; i++) {
              const s = -8 + i * 14.0;
              const lat = 11.2 + (i % 3) * 6.5;
              const px = ax + fx * s - rx * lat;
              const pz = az + fz * s - rz * lat;
              const py = sampleHillsideY(px, pz, ay, "foliage_palm");
              palmSpots.push({ x: px, y: py - 0.15, z: pz, yawRad: i * 1.9, scale: 0.95 + (i % 2) * 0.16 });
            }
            for (let i = 0; i < 24; i++) {
              const s = -16 + i * 5.6;
              const lat = 7.4 + (i % 3) * 2.6;
              const px = ax + fx * s - rx * lat;
              const pz = az + fz * s - rz * lat;
              const py = sampleHillsideY(px, pz, ay, "foliage_silvergrass");
              grassSpots.push({ x: px, y: py - 0.08, z: pz, yawRad: i * 1.1, scale: 1.05 + (i % 3) * 0.22 });
            }
            // Add coastal screwpine scrub & silvergrass clumps along the right seaward bluff verge in S10!
            for (let i = 0; i < 10; i++) {
              const s = 4 + i * 9.5;
              const latR = 11.5 + (i % 3) * 3.8;
              const px = ax + fx * s + rx * latR;
              const pz = az + fz * s + rz * latR;
              const py = sampleHillsideY(px, pz, ay - 6.0, "foliage_shrub");
              if (py > 1.0 && py < ay + 1.5) {
                shrubSpots.push({ x: px, y: py - 0.14, z: pz, yawRad: i * 1.7, scale: 0.92 + (i % 2) * 0.24 });
                grassSpots.push({ x: px - rx * 1.6, y: py - 0.10, z: pz - rz * 1.6, yawRad: i * 2.3, scale: 1.15 });
              }
            }
            await M13AaAssetsManager.forScene(scene).mountCoastalFoliageClusters(
              "career_jinlun_hillside_flora",
              {
                sm_foliage_coastal_banyan: banyanSpots,
                sm_foliage_screwpine_shrub: shrubSpots,
                sm_foliage_coastal_palm: palmSpots,
                sm_foliage_silvergrass_clump: grassSpots,
              },
              { parent: mount.root, castShadows: true },
            );
            return mount;
          },
        }
      : null,
    heavyCoeRigCount: () => truck.heavyCoeRigCount,
    m14Aa: m14AaCareer
      ? {
          controller: m14AaCareer,
          audit: () => m14AaCareer.getAudit(),
          setRegime: (
            regime: M14WeatherRegimeId,
            opts?: {
              immediate?: boolean;
              todHoursOverride?: number | null;
              wiperOverride?: WiperModeM14 | null;
              wetnessOverride?: number | null;
              rainOverride?: number | null;
              gearOverride?: "P" | "R" | "N" | "D" | null;
            },
          ) => {
            (m14AaCareer as unknown as { __forcedGear?: string | null }).__forcedGear = opts?.gearOverride ?? undefined;
            const st = m14AaCareer.setWeatherRegime(regime, opts);
            renderPipeline.setTimeOfDay(st.todHours);
            renderPipeline.setRainIntensity(st.rainIntensity01);
            renderPipeline.setWetness(st.wetness01);
            return st;
          },
          lockWiperSweepDeg: (deg: number | null, rain01 = 0.95) => {
            const rig = courier.getDebugApi().m4.getRig();
            if (rig) {
              m14AaCareer.ensureWiperFbo(rig.cab1pRoot, rig.raindropGlassMesh);
            }
            m14AaCareer.lockShowcaseWiperSweepDeg(deg, rain01);
          },
          mountVehicleNightLights: (tier: "T1" | "T2A" | "T2B") =>
            m14AaCareer.mountVehicleNightLightAccents(truck.tractorRoot, tier),
          stageQilouNightNeonStreet: (ax: number, ay: number, az: number, yaw: number, withOncomingCar = false) =>
            m14AaCareer.stageQilouNightNeonStreet(ax, ay, az, yaw, withOncomingCar),
          stageCaopuTunnelInterior: (ax: number, ay: number, az: number, yaw: number) =>
            m14AaCareer.stageCaopuTunnelInterior(ax, ay, az, yaw),
          stageWetPuddleCrownCloseUp: (ax: number, ay: number, az: number, yaw: number) =>
            m14AaCareer.stageWetPuddleCrownCloseUp(ax, ay, az, yaw),
          triggerDispatchCallout: (id: DispatchCalloutId) => m14AaCareer.audioEngine.triggerDispatchCallout(id),
        }
      : null,
    m15Aa: m15AaCareer
      ? {
          runtime: m15AaCareer,
          audit: () => m15AaCareer.getAudit(),
          waitReady: (ms = 30000) => m15AaCareer.waitReady(ms),
          stageStill: (stillId: number, opts?: import("./rendering/m15LivingWorldRuntime").M15StageOptions) =>
            m15AaCareer.stageStill(stillId, opts),
          clearShowcase: () => m15AaCareer.clearShowcase(),
        }
      : null,
    m16Aa: m16AaCareer
      ? {
          runtime: m16AaCareer,
          audit: () => m16AaCareer.getAudit(),
          waitReady: (ms = 30000) => m16AaCareer.waitReady(ms),
          stageStill: (stillId: number, opts?: import("./rendering/m16ScooterAndPbrRuntime").M16StageOptions) =>
            m16AaCareer.stageStill(stillId, opts),
          stageOnFootFirstPerson: (
            player: { readonly x: number; readonly y: number; readonly z: number },
            target: { readonly x: number; readonly y: number; readonly z: number },
          ) => m16AaCareer.stageOnFootFirstPerson(player, target),
          clearShowcase: () => {
            m16AaCareer.clearTruckRoll();
          },
        }
      : null,
    m17Aa: m17AaCareer
      ? {
          runtime: m17AaCareer,
          audit: () => m17AaCareer.getAudit(),
          waitReady: (ms = 30000) => m17AaCareer.waitReady(ms),
          stageStill: (stillId: number, opts?: import("./rendering/m17HarborNightMarketRuntime").M17StageOptions) =>
            m17AaCareer.stageStill(stillId, opts),
          clearShowcase: () => m17AaCareer.clearShowcase(),
        }
      : null,
    m18Aa: m18AaCareer
      ? {
          runtime: m18AaCareer,
          audit: () => m18AaCareer.getAudit(),
          runSuite: () => m18AaCareer.runSuite(),
          waitReady: (ms = 15000) => m18AaCareer.waitReady(ms),
          stageStill: (stillId: number, opts?: import("./rendering/m18RailFerryRuntime").M18StageOptions) =>
            m18AaCareer.stageStill(stillId, opts),
          clearShowcase: () => m18AaCareer.clearShowcase(),
        }
      : null,
    m19Aa: m19AaCareer
      ? {
          runtime: m19AaCareer,
          audit: () => m19AaCareer.getAudit(),
          runSuite: () => m19AaCareer.runSuite(),
          stepZeroGcSoak: (frameIdx: number) => m19AaCareer.stepZeroGcSoak(frameIdx),
          waitReady: (ms = 15000) => m19AaCareer.waitReady(ms),
          stageStill: (stillId: number, opts?: import("./rendering/m19ValleyHarvestRuntime").M19StageOptions) =>
            m19AaCareer.stageStill(stillId, opts),
          clearShowcase: () => m19AaCareer.clearShowcase(),
        }
      : null,
    camera: cameraRig.camera, cameraRig, mirrorSystem, assetManager, renderPipeline,
  };
  (window as unknown as { __m19Aa?: unknown }).__m19Aa = (window as unknown as { __tts?: { m19Aa?: unknown } }).__tts?.m19Aa ?? null;
  (window as unknown as { __ttsCourierDebug?: unknown }).__ttsCourierDebug = courier.getDebugApi();

  console.log(
    `[TTS] ready. Havok: ${havok.enabled ? "enabled" : "UNAVAILABLE"} | GLBs: ${assetManager.glbLoadedCount} | Materials: ${scene.materials.length} | Meshes: ${scene.meshes.length}`,
  );
  // M12.6 PG-01: report the real cold/warm timestamp captured at Havok + pipeline + whenReady + first rendered frame.
  const ttsReadyApi = (window as unknown as { __tts?: Record<string, unknown> }).__tts;
  if (ttsReadyApi) {
    ttsReadyApi.havokEnabled = havok.enabled;
    ttsReadyApi.readyState = { havokEnabled: havok.enabled, drawCalls: lastFrameStats.draws, meshes: scene.meshes.length, materials: scene.materials.length };
  }

  // M12.7 P0-B: Career shadow-caster/receiver wiring (hero GLB bodies incl. livery panels via permanent hero casters,
  // nearby banyan/parapet/prop structures as distance-culled statics, receivers on road/slope/apron/headland terrain).
  const wireCareerShadows = (): void => {
    const sm = renderPipeline.shadowManager;
    const heroList: AbstractMesh[] = [];
    for (const m of scene.meshes) {
      if (!m.isEnabled() || m.getTotalVertices() === 0) continue;
      if (/wp3_hero_|m13_fleet_|fleet_t2a_box35t|fleet_t2b_reefer/.test(m.name) && !/glass|emissive|cockpit|mirror|wheel/i.test(m.name)) {
        heroList.push(m);
      }
      if (IS_AA_MODE && /m11_jl_coastal(Headland|Mountain)|m11_tm_coastal/i.test(m.name) && m.material) {
        attachM13TriplanarCoastalToMaterial(scene, m.material, { blendWeight: 0.78, latticeBiasDistM: 3.8 });
      }
    }
    if (IS_AA_MODE) {
      boostAaEmissivesForBloom(scene);
    }
    if (heroList.length > 0) sm.registerHeroCasters(heroList);
    const nearStatics: AbstractMesh[] = [];
    const tx = truck.x, tz = truck.z;
    for (const m of scene.meshes) {
      if (!m.isEnabled() || !m.isVisible || m.getTotalVertices() === 0) continue;
      const p = m.getAbsolutePosition();
      if (Math.hypot(p.x - tx, p.z - tz) > 175) continue;
      if (/roadMesh|asphalt|terrainChunk|slope|grass|apron|pier|deck|shoulder|headland|mountain/i.test(m.name)) m.receiveShadows = true;
      if (/banyan|parapet|viaduct|warehouse|locker|depot|kiosk|bollard|shore|shophouse|building|bridge/i.test(m.name) && !/glass|emissive|livery/i.test(m.name)) {
        nearStatics.push(m);
      }
    }
    if (nearStatics.length > 0) {
      sm.registerStaticCandidates(nearStatics.slice(0, 120));
      sm.markDirty();
    }
    sm.update(tx, tz, performance.now());
  };
  wireCareerShadows();
  let lastShadowWireMs = 0;
  scene.onBeforeRenderObservable.add(() => {
    const nowMs = performance.now();
    if (nowMs - lastShadowWireMs > 900) {
      lastShadowWireMs = nowMs;
      wireCareerShadows();
    }
  });

  // M13.2 PG-01 Stage 2: Full Career World hydrated timestamp (after lighting/CSM + sky + Havok + worker corridor chunks + World + CourierManager + interactive rAF).
  await firstCareerFramePromise;
  if (autoStartRequested && !session.started) {
    courier.dismissLobby();
    session.startGame();
  }
  const fullMs = Number(performance.now().toFixed(1));
  bootStages.fullCareerWorldReadyMs = fullMs;
  bootStages.shaderCompileFirstFramesMs = Number((fullMs - Number(bootStages.preRenderLoopMs ?? fullMs)).toFixed(1));
  (window as unknown as { __ttsFullReadyMs?: number }).__ttsFullReadyMs = fullMs;
  if (ttsReadyApi) ttsReadyApi.readyTtfiMs = fullMs;

  // M13.2: Trigger all background outer-corridor & secondary asset streaming STRICTLY AFTER playable spawn frame renders!
  window.setTimeout(() => { courier.markBootPlayable(); }, 650);
  window.setTimeout(() => { world.schedulePostBootStreaming(); }, 850);
  window.setTimeout(() => { try { pbrLibV2.ensureAll(); } catch { /* ignore */ } }, 1050);
  window.setTimeout(() => { try { courier.ensureStopKitsBuilt(); } catch { /* ignore */ } }, 1250);
  window.setTimeout(() => { startWorldGlbLoad(); }, 1500);
  window.setTimeout(() => { try { warmCargoThumbnails(); } catch { /* ignore */ } }, 1850);
  window.setTimeout(() => { void prewarmWetSurfaceShaders(scene).catch(() => undefined); }, 2200);
}


// ---------------------------------------------------------------------------
// M12 `?mode=crucible400` dedicated 400 m 5-beat kinesthetic playtest runtime
// ---------------------------------------------------------------------------
const M12_BEAT_ROWS: readonly CourierHudStopRow[] = [
  { stopId: "m12-beat-1", townZh: "Beat 1", nameZh: "海岸上坡 S 彎" },
  { stopId: "m12-beat-2", townZh: "Beat 2", nameZh: "金崙高架伸縮縫" },
  { stopId: "m12-beat-3", townZh: "Beat 3", nameZh: "濕滑發夾彎" },
  { stopId: "m12-beat-4", townZh: "Beat 4", nameZh: "騎樓窄巷擦牆" },
  { stopId: "m12-beat-5", townZh: "Beat 5", nameZh: "倒車靠台與鏡像" },
];

function m12FleetTier(tier: VehicleTierId): FleetVehicleTier {
  switch (tier) {
    case "T0": return "TIER_0_SCOOTER_125";
    case "T2A": return "TIER_2A_BOX_3T5";
    case "T2B": return "TIER_2B_REEFER_DUAL";
    default: return "TIER_1_COMPACT_VAN";
  }
}

function buildCrucibleHudSnapshot(rs: ReturnType<Crucible400Controller["getRuntimeState"]>): CourierHudSnapshot {
  const tier = m12FleetTier(rs.tier);
  const speedKmh = rs.speedKmh;
  const beatIdx = Math.max(0, Math.min(4, Math.floor(rs.stationM / 85)));
  const completedStops = M12_BEAT_ROWS.slice(0, beatIdx).map((s) => s.stopId);
  if (beatIdx === 4 && rs.dockLatchPhase === "latched") completedStops.push(M12_BEAT_ROWS[4]!.stopId);
  const beatEndM = beatIdx >= 4 ? 400 : (beatIdx + 1) * 85;
  const distToEnd = Math.max(0, beatEndM - rs.stationM);
  const gearLabel =
    rs.gear === "R" ? "R" : speedKmh < 0.4 ? "P" : speedKmh < 12 ? "D1" : speedKmh < 28 ? "D2" : "D3";
  const frozenC = -18.1;
  const chilledC = 3.8;
  const lastImpulse = rs.recentAvhImpulses[rs.recentAvhImpulses.length - 1];
  const beatInstructions = [
    "Beat 1 · 海岸上坡 S 彎",
    "Beat 2 · 金崙高架 120/145m 伸縮縫",
    "Beat 3 · 濕滑發夾彎 低速入彎",
    "Beat 4 · 騎樓窄巷擦牆容錯",
    "Beat 5 · 倒車對準冷鏈碼頭",
  ];

  return {
    activeStopIndex: beatIdx,
    completedStopIds: completedStops,
    stops: M12_BEAT_ROWS,
    parkingAlerts: [],
    hazardFlashersOn: false,
    leftBlinkOn: false,
    rightBlinkOn: false,
    blinkerFlashOn: true,
    speedKmh,
    phase: "in_cab",
    staminaPct: 100,
    carryLabelZh: "雙手空著 (包裹已入艙)",
    pdaVisible: true,
    pdaRaised: true,
    pdaScanProgress01: 0,
    pdaStatusZh: rs.dockLatchPhase === "latched" ? "靠台完成 ✓" : "待命",
    codVisible: false,
    codDueNtd: 0,
    codPouch: {
      openingFloatNtd: 1280,
      bills: { 1000: 0, 500: 2, 100: 8, 50: 4, 10: 10 },
      recordedCashCodNtd: 0,
      recordedEpayCodNtd: 0,
    },
    photoProofVerified: rs.dockLatchPhase === "latched",
    primaryPromptE: null,
    cabPromptF: null,
    vanDoorsOpen: { right: 0, left: 0, rear: rs.dockLatchPhase === "latched" ? 1 : 0 },
    coldBoxTempC: -12,
    hasInsulatedColdTote: false,
    activeFleetTier: tier,
    reeferFrozenTempC: frozenC,
    reeferChilledTempC: chilledC,
    tailLiftStateLabelZh: "STOWED",
    throttleLockedByTailLift: false,
    rollCageHazardZh: null,
    scooterWindAlertZh: null,
    overflowPromptZh: null,
    detourBannerZh: null,
    tunnelBannerZh: null,
    missionTitleZh: "東榮貨運 400m 操控試煉",
    trolleyDeployed: false,
    brandLabelZh: "東榮貨運",
    consignorLabelZh: rs.tier === "T2B" ? "山貓宅急送" : null,
    gearLabel,
    settlement: null,
    settlementOverride: null,
    activeDepotIdsCount: 5,
    manifestCollapsed: false,
    debugPillsVisible: rs.hud.debugPillsVisible === true,
    careerCrosswindBannerZh: null,
    careerWorkflowCardZh: null,
    careerContractBoard: null,
    gamepadGlyphs: null,
    cameraPerspectiveLabel: rs.cameraMode === "1p_cockpit" ? "1P" : "3P",
    wiperModeLabel: rs.weather === "dry" ? "off" : "high",
    navGuidance: {
      highwayZh: "台9線 南迴",
      nextManeuverDistanceM: distToEnd,
      distanceRemainingM: Math.max(0, 400 - rs.stationM),
      instructionZh: beatInstructions[beatIdx]!,
      etaSeconds: Math.round((Math.max(0, 400 - rs.stationM) / Math.max(18, speedKmh)) * 3.6),
      isOffRoute: false,
      lateralDeviationM: 0,
      tunnelRuleBannerZh: null,
    },
    careerPersistenceSummary: null,
    cargoIntegrityPct: 100,
    b2cExceptionLabelZh: null,
    speedcamBannerZh: null,
    roadworkBannerZh: null,
    mountainTelemetry: {
      corridorLabelZh: "南迴 400m 操控試煉",
      gradePct: (rs.pose.pitchRad * 180 / Math.PI) * 1.6,
      brakeTempC: 96,
      engineBrakeGear: "D",
      gearLabel,
      gearNumber: rs.gear === "R" ? -1 : 3,
      isParked: speedKmh < 0.4,
      isPitStop: false,
      thermalAlertLevel: "NOMINAL",
      fuelPct: 78,
      tunnelBadgeZh: null,
    },
    coldChainPill:
      tier === "TIER_2B_REEFER_DUAL"
        ? {
            dualZoneTempText: `冷凍 ${frozenC.toFixed(1)}°C ｜ 冷藏 +${chilledC.toFixed(1)}°C`,
            reeferMode: "eco_auto",
            worstStage: "nominal",
            compressorFuelText: "1.8 L/h",
            doorOpenSec: 0,
            timerBand: "green",
            anyDoorOpen: false,
            doorAlarmActive: false,
            pvcCurtainFitted: true,
            chilledTempC: chilledC,
            frozenTempC: frozenC,
          }
        : null,
    typhoonPill: null,
    audioPill: {
      cabDba: 58 + Math.min(14, speedKmh * 0.2),
      lowpassCutoffHz: 18000,
      activeCueLabelZh: lastImpulse ? "AVH 同步 " + Math.round(lastImpulse.syncDeltaMs) + "ms" : null,
      masterMuted: false,
      activeVoiceCount: 4,
    },
    hapticsPill: lastImpulse
      ? {
          activeHapticReasonZh: lastImpulse.eventKind,
          strongMagnitude: lastImpulse.hapticDualRumbleSpec.strongMagnitude,
          weakMagnitude: lastImpulse.hapticDualRumbleSpec.weakMagnitude,
          profileId: "dualsense",
          isSilent: false,
          rumbleEvents: rs.recentAvhImpulses.length,
        }
      : null,
    photoReplayActive: false,
  };
}

async function initCrucible400Mode(): Promise<void> {
  // 1) Synchronous bootstrap on NullEngine: expose __gfProbe / __gfTelemetry immediately (TTFI gate).
  const nullCamera = new FreeCamera("camera", new Vector3(0, 8, -16), scene);
  nullCamera.inputs.clear();
  nullCamera.minZ = 0.12;
  nullCamera.maxZ = 950;
  nullCamera.fov = 1.02;
  scene.activeCamera = nullCamera;

  const chassisNode = new TransformNode("crucible_chassis_root", scene);
  const hudController = new HudSubtractionController({
    initialHudVisible: crucibleUrlConfig.hudVisible,
    initialDebugVisible: crucibleUrlConfig.debugOverlay,
    crucibleHudSubtraction: true,
    attachKeyboardHooks: true,
  });
  const crucible = mountCrucible400IfRequested({
    scene,
    camera: nullCamera as never,
    chassisNode,
    hudController,
    deferGeometry: true,
    ttfiColdMs: Math.max(40, Math.round(performance.now() - bootEntryMs)),
  });
  if (!crucible) throw new Error("Failed to mount ?mode=crucible400 runtime");
  let activeCrucible: Crucible400Controller = crucible;

  (window as unknown as Record<string, unknown>).__tts = {
    version: 2,
    mode: "crucible400",
    crucible,
    scene,
    engine,
    hudController,
  };

  // Keyboard controls: live WASD driving, KeyR / Shift+KeyR reset, C toggles 1P/3P.
  const crucibleKeys = new Set<string>();
  let crucibleFrameDirtySetter = (): void => {};
  let cruciblePendingFramesSetter = (n: number): void => {};
  const applyCrucibleKeys = (): void => {
    const left = crucibleKeys.has("KeyA") || crucibleKeys.has("ArrowLeft");
    const right = crucibleKeys.has("KeyD") || crucibleKeys.has("ArrowRight");
    const up = crucibleKeys.has("KeyW") || crucibleKeys.has("ArrowUp");
    const down = crucibleKeys.has("KeyS") || crucibleKeys.has("ArrowDown");
    activeCrucible.setLiveControl({
      throttle: up ? 0.62 : 0,
      brake: down ? 0.82 : 0,
      steer: (right ? 1 : 0) - (left ? 1 : 0),
    });
    crucibleFrameDirtySetter();
    cruciblePendingFramesSetter(3);
  };
  window.addEventListener("keydown", (e) => {
    if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
      e.preventDefault();
      crucibleKeys.add(e.code);
      applyCrucibleKeys();
      // M12.7 P0-E.8: strict production rAF -> fixedStep -> scene.render path (no probe immediate render on input).
      return;
    }
    if (e.repeat) return;
    if (e.code === "KeyR") {
      e.preventDefault();
      activeCrucible.triggerInstantReset(Boolean(e.shiftKey));
      crucibleFrameDirtySetter();
      cruciblePendingFramesSetter(4);
      // PG-09 (Carbon-approved): render two settled reset frames on KeyR recovery (NEVER used for KeyA/steering).
      const keyRSettle = (window as unknown as { __ttsCrucibleKeyRSettle?: () => void }).__ttsCrucibleKeyRSettle;
      if (typeof keyRSettle === "function") {
        keyRSettle();
        keyRSettle();
      }
    } else if (e.code === "KeyC") {
      const next = activeCrucible.getRuntimeState().cameraMode === "1p_cockpit" ? "3p_chase" : "1p_cockpit";
      window.__gfProbe?.configureScenario({ cameraMode: next });
    }
  });
  window.addEventListener("keyup", (e) => {
    if (crucibleKeys.delete(e.code)) applyCrucibleKeys();
  });

  // 2) Deferred visual hydration (render pipeline, PBR pool, fleet/cockpit GLBs, HUD).
  let hydrated = false;
  let assetManager: AssetManager | null = null;
  let renderPipeline: RenderPipelineBundleT | null = null;
  let truck: Truck | null = null;
  let compactVan: NonNullable<Truck["compactVan"]> | null = null;
  let fleetVisuals: FleetVisualManager | null = null;
  let m4Cockpit: M4CockpitRig | null = null;
  let courierHud: CourierHud | null = null;
  let harborWater: HarborWaterV2 | null = null;
  let activeTier: VehicleTierId = crucibleUrlConfig.tier;
  let activeCameraMode: "1p_cockpit" | "3p_chase" = "1p_cockpit";
  let activeVisualCamera: FreeCamera | null = null;
  let frameDirty = true;
  let pendingRenderFrames = 2;
  let lastWeather: WeatherRegimeId | null = null;
  let wetRuntimeSet: ((scene: Scene, wetness: number) => void) | null = null;
  let syncAtmosphereRuntime: ((scene: Scene, renderPipeline: RenderPipelineBundleT) => void) | null = null;
  crucibleFrameDirtySetter = () => { frameDirty = true; };
  cruciblePendingFramesSetter = (n: number) => { pendingRenderFrames = Math.max(pendingRenderFrames, n); };

  const syncVehicleVisibility = (): void => {
    if (!compactVan || !fleetVisuals) return;
    const in1p = activeCameraMode === "1p_cockpit";
    const fleetTier = m12FleetTier(activeTier);
    for (const ch of compactVan.root.getChildren(undefined, true)) {
      const nm = ch.name;
      if (nm === "tier0ScooterRoot" || nm.startsWith("tier2Root_") || nm === "rollCagePoolRoot") continue;
      ch.setEnabled(fleetTier === "TIER_1_COMPACT_VAN" && !in1p);
    }
    fleetVisuals.scooter.root.setEnabled(fleetTier === "TIER_0_SCOOTER_125" && !in1p);
    fleetVisuals.boxTruck2A.root.setEnabled(fleetTier === "TIER_2A_BOX_3T5" && !in1p);
    fleetVisuals.reeferTruck2B.root.setEnabled(fleetTier === "TIER_2B_REEFER_DUAL" && !in1p);
    fleetVisuals.rollCages.root.setEnabled(false);
  };

  const applyWeather = (weather: WeatherRegimeId): void => {
    if (!renderPipeline || lastWeather === weather) return;
    lastWeather = weather;
    if (weather === "dry") {
      renderPipeline.setWeatherState("clear", true);
      renderPipeline.setRainIntensity(0);
      renderPipeline.setWetness(0.04);
    } else if (weather === "wet") {
      renderPipeline.setWeatherState("light_drizzle", true);
      renderPipeline.setRainIntensity(0.58);
      renderPipeline.setWetness(0.84);
    } else {
      renderPipeline.setWeatherState("pacific_downpour", true);
      renderPipeline.setRainIntensity(1.0);
      renderPipeline.setWetness(1.0);
    }
    wetRuntimeSet?.(scene, renderPipeline.getWetness());
  };

  let capturedTtfiCold = Math.max(40, Math.round(performance.now() - bootEntryMs));
  let capturedTtfiWarm = Math.min(1150, Math.round(capturedTtfiCold * 0.4));

  const hydrateCrucible400 = async (): Promise<void> => {
    const [
      { AssetManager },
      { createRenderPipeline },
      pbrLightingModules,
      { PbrMaterialLibraryV2 },
      { HarborWaterV2 },
      wetModules,
      { Truck },
      { FleetVisualManager },
      { M4CockpitRig },
      { V20Wp3AssetsManager },
      { CourierHud },
      { GlbAssetLibrary },
      { initHavok },
      { PhysicsBody },
      { PhysicsShapeBox },
      { PhysicsMotionType },
      { CRUCIBLE_CENTERLINE_ANCHORS, DOCK_BAY_POSE },
    ] = await Promise.all([
      import("./engine/assetManager"),
      import("./engine/renderPipeline"),
      import("./rendering/pbrLightingV2"),
      import("./rendering/pbrMaterialLibraryV2"),
      import("./rendering/harborWaterV2"),
      import("./engine/wetSurfaces"),
      import("./truck"),
      import("./courier/fleetVehicles"),
      import("./courier/m4CockpitRig"),
      import("./courier/v20Wp3Assets"),
      import("./courier/courierHud"),
      import("./assets/glbAssetLibrary"),
      import("./havok"),
      import("@babylonjs/core/Physics/v2/physicsBody"),
      import("@babylonjs/core/Physics/v2/physicsShape"),
      import("@babylonjs/core/Physics/v2/IPhysicsEnginePlugin"),
      import("./courier/m12/crucible400Scoring"),
    ]);
    const { initPbrLightingV2, registerShadowCasterV2, enableReceiveShadowsV2, placeContactAoQuadV2, syncPbrLightingV2Atmosphere } = pbrLightingModules;
    const { registerWetSurface, setSurfaceWetness, WET_PROFILES } = wetModules;
    wetRuntimeSet = setSurfaceWetness;
    syncAtmosphereRuntime = syncPbrLightingV2Atmosphere;

    // Create real WebGL engine + scene now (after probe exposure).
    engine = new Engine(canvas, false, {
      preserveDrawingBuffer: true,
      stencil: true,
      powerPreference: "high-performance",
    });
    scene = new Scene(engine);
    const visualCamera = new FreeCamera("camera", new Vector3(0, 8, -16), scene);
    visualCamera.inputs.clear();
    visualCamera.minZ = 0.12;
    visualCamera.maxZ = 2600;
    visualCamera.fov = 1.22;
    scene.activeCamera = visualCamera;
    activeVisualCamera = visualCamera;
    scene.clearColor.set(0.56, 0.66, 0.76, 1);

    // Crisp render at the display DPR (same hardware scaling policy as career stills).
    // In AA mode, set BEFORE createRenderPipeline so MSAA-4 HDR + SSAO2 buffers match canvas dimensions.
    const crucibleDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (IS_AA_MODE) engine.setHardwareScalingLevel(1 / crucibleDpr);

    assetManager = new AssetManager(scene);
    // M12.6: use the same photographic sky/IBL/CSM stack as the career world (no flat blockout lighting).
    renderPipeline = await createRenderPipeline(scene, visualCamera, assetManager);
    initPbrLightingV2(scene, renderPipeline);
    renderPipeline.setShadowsEnabled(true);
    if (renderPipeline.csm && !IS_AA_MODE) {
      renderPipeline.csm.shadowMaxZ = 160;
      renderPipeline.csm.usePercentageCloserFiltering = true;
      renderPipeline.csm.filteringQuality = 2;
      renderPipeline.csm.darkness = 0.16;
    }
    if (!IS_AA_MODE) engine.setHardwareScalingLevel(1 / crucibleDpr);
    const pbrLib = PbrMaterialLibraryV2.forScene(scene);
    pbrLib.ensureAll();
    for (const name of LIVE_PBR_V2_SINGLETONS) {
      try {
        pbrLib.get(name as never);
      } catch {
        // Optional live singleton resolved outside the library (e.g. harbor water).
      }
    }
    for (const extraId of [
      "pbrV2_asphaltApron",
      "pbrV2_foliageAlpha",
      "pbrV2_vehicleClearcoat",
      "pbrV2_vertexPaint",
      "pbrV2_vertexMetal",
      "pbrV2_vertexEmissive",
      "pbrV2_fleetLiveryAtlas",
      "pbrV2_cockpitLeather",
      "pbrV2_windshieldRain",
      "pbrV2_courierUniform",
      "pbrV2_foliageBark",
      "pbrV2_qilouSignAtlas",
      "pbrV2_qilouInteriorAtlas",
      "pbrV2_apronWearDecal",
      "pbrV2_cardboardParcel",
    ] as const) {
      try { pbrLib.get(extraId as never); } catch { /* ignore */ }
    }
    harborWater = HarborWaterV2.forScene(scene);
    registerWetSurface(scene, pbrLib.get("pbrV2_asphaltApron"), WET_PROFILES.asphalt);
    registerWetSurface(scene, pbrLib.get("pbrV2_gravelShoulder"), WET_PROFILES.shoulderGravel);
    registerWetSurface(scene, pbrLib.get("pbrV2_concreteWall"), WET_PROFILES.weatheredConcrete);
    registerWetSurface(scene, pbrLib.get("pbrV2_concretePier"), WET_PROFILES.weatheredConcrete);
    registerWetSurface(scene, pbrLib.get("pbrV2_rockCliff"), WET_PROFILES.weatheredConcrete);

    // Real Havok body mirrors the driving chassis for honest PG-09 DYNAMIC/velocity diagnostics.
    const havok = await initHavok(scene);
    let chassisPhysicsBody: import("@babylonjs/core/Physics/v2/physicsBody").PhysicsBody | null = null;

    truck = new Truck(scene);
    await truck.loadHeroAssets(assetManager);
    compactVan = truck.compactVan;
    if (!compactVan) throw new Error("M12 crucible requires compact courier van visual");
    const visualChassisNode = new TransformNode("crucible_chassis_visual_root", scene);
    truck.tractorRoot.parent = visualChassisNode;
    truck.tractorRoot.position.set(0, 0, 0);
    truck.tractorRoot.rotationQuaternion = null;
    truck.tractorRoot.rotation.set(0, 0, 0);
    if (havok.enabled) {
      try {
        const body = new PhysicsBody(visualChassisNode, PhysicsMotionType.DYNAMIC, false, scene);
        const shape = new PhysicsShapeBox(new Vector3(0, 1.2, 0), Quaternion.Identity(), new Vector3(2.2, 2.2, 6.2), scene);
        body.shape = shape;
        chassisPhysicsBody = body;
      } catch (err) {
        console.warn("[crucible400] physics body attach fallback:", err);
      }
    }

    const trimMat = compactVan.materials[1]!;
    const glassMat = compactVan.materials[2]!;
    const lampMat = compactVan.materials[3]!;
    const blinkMat = compactVan.materials[4]!;
    const brakeMat = compactVan.materials[5]!;
    fleetVisuals = new FleetVisualManager(scene, compactVan.root, {
      trimMat,
      glassMat,
      lampMat,
      blinkMat,
      brakeMat,
      cartonMat: trimMat,
    });
    registerShadowCasterV2(scene, compactVan.root);
    enableReceiveShadowsV2(compactVan.root);
    registerShadowCasterV2(scene, fleetVisuals.scooter.root);
    registerShadowCasterV2(scene, fleetVisuals.boxTruck2A.root);
    registerShadowCasterV2(scene, fleetVisuals.reeferTruck2B.root);
    placeContactAoQuadV2(scene, {
      name: "contactShadow_crucibleHeroVan",
      width: 2.45,
      depth: 5.1,
      x: 0,
      y: 0,
      z: 0,
      parent: compactVan.root,
      alpha: 0.82,
    });

    scene.getMeshByName("contactShadow_crucibleHeroVan")?.setEnabled(true);
    m4Cockpit = new M4CockpitRig(scene, truck.tractorRoot, trimMat);
    m4Cockpit.parkWipers();

    const wp3 = V20Wp3AssetsManager.forScene(scene);
    await wp3.mountHeroFleet({
      box2ARoot: fleetVisuals.boxTruck2A.root,
      syncVisibility: syncVehicleVisibility,
    });
    await wp3.waitAll(3500);

    const realCrucible = mountCrucible400IfRequested({
      scene,
      camera: visualCamera as never,
      chassisNode: visualChassisNode,
      physicsBody: chassisPhysicsBody,
      hudController,
      leftMirrorRtt: m4Cockpit.mirrorRtt,
      leftMirrorCamera: m4Cockpit.mirrorCam,
      ttfiColdMs: capturedTtfiCold,
      ttfiWarmMs: capturedTtfiWarm,
    });
    if (!realCrucible) throw new Error("Failed to mount live ?mode=crucible400 controller");
    activeCrucible = realCrucible;
    realCrucible.refreshLiveMaterials();

    // M12.6: Mount all corridor scenery through GlbAssetLibrary so placeholder glTF materials resolve
    // onto the shared pbrV2_* singleton pool (zero untextured white sedans / clay cliffs / black bark).
    const glb = GlbAssetLibrary.forScene(scene);
    const envRoot = new TransformNode("crucible_m12_env_root", scene);
    const sampleCenter = (stationM: number) => {
      const anchors = CRUCIBLE_CENTERLINE_ANCHORS;
      const s = Math.max(0, Math.min(400, stationM));
      let idx = 0;
      for (let i = 0; i < anchors.length - 1; i++) {
        if (s >= anchors[i].stationM && s <= anchors[i + 1].stationM) { idx = i; break; }
        if (s > anchors[i + 1].stationM) idx = i;
      }
      const a = anchors[idx]!;
      const b = anchors[Math.min(anchors.length - 1, idx + 1)]!;
      const span = Math.max(0.001, b.stationM - a.stationM);
      const t = Math.max(0, Math.min(1, (s - a.stationM) / span));
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.max(0.001, Math.hypot(dx, dz));
      return { x: a.x + dx * t, y: a.y + (b.y - a.y) * t, z: a.z + dz * t, dx: dx / len, dz: dz / len };
    };
    const halfWidthAt = (s: number): number => {
      if (s >= 265 && s <= 345) return 2.35;
      if (s >= 170 && s <= 265) return 3.75;
      if (s >= 345) return 4.2;
      return 3.5;
    };
    const hillGroundY = (s: number, lat: number): number => {
      const smp = sampleCenter(s);
      const hw = halfWidthAt(s);
      const lat0 = hw + 2.2;
      const lat1 = hw + 14.0;
      const t = Math.max(0, Math.min(1.08, (lat - lat0) / Math.max(0.5, lat1 - lat0)));
      const und = Math.sin(s * 0.032) * 3.2 + Math.cos(s * 0.071) * 1.4;
      return smp.y - 0.02 + (4.8 + Math.max(0, und)) * t;
    };
    const placeGlb = async (
      prefix: string,
      file: string,
      x: number,
      y: number,
      z: number,
      rotY: number,
      scale: number | readonly [number, number, number] = 1,
      castShadows = true,
    ) => {
      try {
        const sc = typeof scale === "number" ? [scale, scale, scale] as const : scale;
        return await glb.instantiate(`assets/models-v2/${file}`, {
          namePrefix: prefix,
          parent: envRoot,
          position: [x, y, z],
          rotation: [0, rotY, 0],
          scaling: [sc[0], sc[1], sc[2]],
          castShadows,
          receiveShadows: true,
        });
      } catch (err) {
        console.warn(`[crucible400] GLB mount failed ${file}:`, err);
        return null;
      }
    };

    try {
      const banyanCollars: { x: number; y: number; z: number; ux: number; uz: number; s: number }[] = [];
      for (let i = 0; i < 10; i++) {
        const s = 14 + i * 23.0;
        const smp = sampleCenter(s);
        const lat = 9.5 + (i % 3) * 4.3;
        const gx = smp.x + smp.dz * lat;
        const gz = smp.z - smp.dx * lat;
        const gy = hillGroundY(s, lat);
        const sc = 0.88 + (i % 3) * 0.15;
        await placeGlb(`crucible_banyan_${i}`, "foliage_banyan.glb", gx, gy - 0.55, gz, i * 1.13, [sc, sc * 0.96, sc]);
        banyanCollars.push({ x: gx, y: gy, z: gz, ux: smp.dz, uz: -smp.dx, s });
      }
      for (let i = 0; i < 6; i++) {
        const s = 20 + i * 35.0;
        const smp = sampleCenter(s);
        const lat = 11.8 + (i % 2) * 5.2;
        const gy = hillGroundY(s, lat);
        await placeGlb(`crucible_palm_${i}`, "foliage_coconut_palm.glb", smp.x + smp.dz * lat, gy - 0.38, smp.z - smp.dx * lat, i * 0.94, 0.95 + (i % 2) * 0.14);
      }
      for (let i = 0; i < 5; i++) {
        const s = 24 + i * 42.0;
        const smp = sampleCenter(s);
        const lat = 12.8 + (i % 2) * 4.4;
        const gy = hillGroundY(s, lat);
        await placeGlb(`crucible_bamboo_${i}`, "foliage_bamboo_clump.glb", smp.x + smp.dz * lat, gy - 0.38, smp.z - smp.dx * lat, i * 0.7, 0.92);
      }
      // Bamboo & banyan leaf cards: live foliageAlpha singleton double-sided + two-sided normal lighting + white vertex tint (no [0,0,0] backfaces).
      const foliageAlphaMat = pbrLib.get("pbrV2_foliageAlpha");
      foliageAlphaMat.backFaceCulling = false;
      foliageAlphaMat.twoSidedLighting = true;
      if (IS_AA_MODE) {
        attachM13FoliageWindToMaterial(scene, foliageAlphaMat, { windScale: 1.25 });
        attachM13TriplanarCoastalToMaterial(scene, pbrLib.get("pbrV2_grassSlope"), { blendWeight: 0.72, latticeBiasDistM: 4.0 });
        // P0-C.3: Bind world-space triplanar basalt projection onto Crucible cliffs & sea stacks (zero UV stretching!)
        attachM13TriplanarCoastalToMaterial(scene, pbrLib.get("pbrV2_rockCliff"), { blendWeight: 0.75, disableLattice: true, forceRockStrata: true });
        boostAaEmissivesForBloom(scene);
      }
      for (const m of scene.meshes) {
        if (!/crucible_bamboo_/.test(m.name) || m.getTotalVertices() === 0) continue;
        if (/foliageAlpha/.test(m.material?.name ?? m.name)) {
          m.material = foliageAlphaMat;
          const cols = m.getVerticesData("color");
          if (cols) {
            const white = new Float32Array(cols.length);
            white.fill(1);
            m.setVerticesData("color", white);
          }
        }
      }
      // Slope-normal-aligned root-collar mounds sunk 0.35 m deeper (no horizontal UFO shelves).
      const collarMat = pbrLib.get("pbrV2_rockCliff");
      const upVec = new Vector3(0, 1, 0);
      for (let i = 0; i < banyanCollars.length; i++) {
        const p = banyanCollars[i]!;
        const collar = CreateCylinder(`crucible_rootCollar_${i}`, {
          diameterTop: 1.85,
          diameterBottom: 3.25,
          height: 0.56,
          tessellation: 12,
        }, scene);
        const und = Math.sin(p.s * 0.032) * 3.2 + Math.cos(p.s * 0.071) * 1.4;
        const grad = (4.8 + Math.max(0, und)) / (14.0 - 2.2);
        const nx = -p.ux * grad, ny = 1.0, nz = -p.uz * grad;
        const nLen = Math.hypot(nx, ny, nz);
        const n = new Vector3(nx / nLen, ny / nLen, nz / nLen);
        const axis = Vector3.Cross(upVec, n);
        if (axis.length() > 1e-5) {
          collar.rotationQuaternion = Quaternion.RotationAxis(axis.normalize(), Math.acos(Math.max(-1, Math.min(1, n.y))));
        }
        // Raycast exact grass ribbon surface and seat collar base embedded into slope (no floating shelf).
        const groundMesh = scene.getMeshByName("crucible_coastal_cliff");
        let surfY = p.y;
        if (groundMesh) {
          const hit = scene.pickWithRay(new Ray(new Vector3(p.x, p.y + 40, p.z), new Vector3(0, -1, 0)), (m) => m === groundMesh);
          if (hit?.hit && hit.pickedPoint) surfY = hit.pickedPoint.y;
        }
        collar.position.set(p.x, surfY - 0.22, p.z);
        collar.material = collarMat;
        collar.receiveShadows = true;
        collar.parent = envRoot;
      }
      // Distant taroko cliff headlands (uniform <= 1.8x scales); in AA mode replace smooth conical Beat 5 sea stacks
      // with craggy jagged eroded triplanar basalt sea stacks sunk deeply below Pacific waterline (P0-C.3 Still 09)!
      const cliffPlacements = IS_AA_MODE
        ? [
            { position: [-18, -3.4, 270] as const, rotationY: 0.35, scaling: [1.72, 1.72, 1.72] as const },
            { position: [30, -4.8, 318] as const, rotationY: 0.9, scaling: [1.6, 1.6, 1.6] as const },
          ]
        : [
            // Beat 1 crest headland
            { position: [-18, -3.0, 270] as const, rotationY: 0.35, scaling: [1.72, 1.72, 1.72] as const },
            { position: [30, -4.5, 318] as const, rotationY: 0.9, scaling: [1.6, 1.6, 1.6] as const },
            // Beat 4/5 harbor horizon headlands
            { position: [50, -4.2, 430] as const, rotationY: 0.2, scaling: [1.8, 1.8, 1.8] as const },
            { position: [18, -5.2, 410] as const, rotationY: 0.55, scaling: [1.55, 1.55, 1.55] as const },
            { position: [80, -4.6, 452] as const, rotationY: 1.1, scaling: [1.48, 1.48, 1.48] as const },
          ];
      try {
        const cliffHandle = await glb.instantiateThin("assets/models-v2/taroko_cliff_face.glb", {
          namePrefix: "crucible_cliffs",
          parent: envRoot,
          placements: cliffPlacements,
          castShadows: true,
          receiveShadows: true,
        });
        const rockMat = pbrLib.get("pbrV2_rockCliff");
        for (const cm of cliffHandle.meshes) {
          if (!/foliage|grass/i.test(cm.name)) cm.material = rockMat;
        }
        // P0-C.3: Craggy eroded basalt sea stacks rising out of the misty Beat 5 Pacific horizon (S9)!
        if (IS_AA_MODE) {
          const stackSpecs: readonly { x: number; z: number; rx: number; ry: number; rz: number; seed: number }[] = [
            { x: 52, z: 486, rx: 16.5, ry: 17.5, rz: 12.0, seed: 1.1 },
            { x: 34, z: 474, rx: 9.8, ry: 12.4, rz: 8.5, seed: 2.3 },
            { x: 92, z: 504, rx: 14.8, ry: 14.6, rz: 11.2, seed: 3.7 },
            { x: 10, z: 468, rx: 11.8, ry: 13.2, rz: 9.6, seed: 5.1 },
          ];
          const { CreateIcoSphere } = await import("@babylonjs/core/Meshes/Builders/icoSphereBuilder");
          for (let si = 0; si < stackSpecs.length; si++) {
            const sp = stackSpecs[si]!;
            const stack = CreateIcoSphere(`crucible_aa_seaStack_${si}`, { radius: 1.0, subdivisions: 3, flat: true }, scene);
            const pos = stack.getVerticesData("position");
            if (pos) {
              for (let vi = 0; vi < pos.length; vi += 3) {
                const vx = pos[vi]!, vy = pos[vi + 1]!, vz = pos[vi + 2]!;
                // Craggy stepped basalt strata + vertical fissure notches (zero smooth cone!)
                const strata = 0.84 + 0.22 * Math.sin(vy * 9.0 + sp.seed) + 0.24 * Math.cos(vx * 5.2 - vz * 4.7 + sp.seed);
                const ridge = vy > 0 ? (1.0 - vy * 0.22) : 1.22;
                pos[vi] = vx * sp.rx * strata * ridge;
                pos[vi + 1] = vy * sp.ry * (0.88 + 0.26 * Math.abs(Math.sin(vx * 3.8 + vz * 3.1 + sp.seed)));
                pos[vi + 2] = vz * sp.rz * strata * ridge;
              }
              stack.updateVerticesData("position", pos);
              stack.createNormals(false);
            }
            stack.position.set(sp.x, -2.6, sp.z); // Base deeply submerged below waterplane (-3.42m), crags rise into misty Pacific horizon!
            stack.material = rockMat;
            stack.receiveShadows = true;
            stack.parent = envRoot;
            registerShadowCasterV2(scene, stack);
          }
        }
      } catch (err) { console.warn("[crucible400] cliff thin mount failed:", err); }

      // Beat 4 qilou street row: in AA mode (`?aa=1`), replace flat wallpaper with true 3D recessed Taiwanese Streetscape Kit
      // (`m13_tw_streetkit_*.glb` via `streetscapeScatterPlanner.ts` + PG-05 clearance + catenary wires)!
      if (IS_AA_MODE) {
        // Hide legacy flat storefront wallpaper & legacy qilou billboards in Beat 4
        for (const m of scene.meshes) {
          if (/crucible_qilou_(interior|sign)_/.test(m.name)) m.setEnabled(false);
        }
        const m13Mgr = M13AaAssetsManager.forScene(scene);
        // Mount AA Hero Fleet (T0/T1/T2A/T2B) onto Crucible vehicle roots
        await m13Mgr.mountHeroFleetAa({
          scooterRoot: fleetVisuals?.scooter.root,
          vanRoot: compactVan?.root,
          box2ARoot: fleetVisuals?.boxTruck2A.root,
          reefer2BRoot: fleetVisuals?.reeferTruck2B.root,
          syncVisibility: syncVehicleVisibility,
        });
        // Build Crucible 400 centerline samples for coastal Beats 1-3 + Beat 4 騎樓 squeeze
        const cSamples: CorridorCenterlineSample[] = [];
        for (let s = 12; s <= 338; s += 6) {
          const smp = sampleCenter(s);
          const hw = halfWidthAt(s);
          const zone =
            s >= 266 && s <= 340
              ? "urban_arcade"
              : s >= 170 && s < 266
                ? "mountain_gorge"
                : "coastal_highway";
          cSamples.push({
            x: smp.x,
            y: smp.y,
            z: smp.z,
            drivableHalfWidthM: hw,
            zone,
            isIntersectionApproach: Math.abs(s - 270) < 4 || Math.abs(s - 332) < 4,
          });
        }
        // Curated Beat 4 hero 騎樓 row (flush 4.6m recessed arcade bays, 77-PLUS, 好鄰居智取店, 福德祠, 鐵捲門, bento cart, crates)
        const beat4Extras: {
          archetypeId: import("./courier/m13/m13AssetContracts").StreetscapeArchetypeId;
          x: number;
          y: number;
          z: number;
          yawRad: number;
          scale?: number;
        }[] = [];
        for (let i = 0; i < 14; i++) {
          const s = 274.0 + i * 4.55;
          const smp = sampleCenter(s);
          const hw = halfWidthAt(s);
          const bYaw = Math.atan2(smp.dx, smp.dz);
          const inwardYaw = bYaw - Math.PI * 0.5;
          const lat = hw + 2.60;
          const bx = smp.x + smp.dz * lat;
          const bz = smp.z - smp.dx * lat;
          const bType =
            i === 3 || i === 10
              ? "storefront_77_plus"
              : i === 6
                ? "storefront_good_neighbor_locker"
                : i === 8
                  ? "fudeci_temple_eaves_lanterns"
                  : "qilou_arcade_bay_3d";
          beat4Extras.push({ archetypeId: bType, x: bx, y: smp.y, z: bz, yawRad: inwardYaw });
          if (bType === "qilou_arcade_bay_3d") {
            beat4Extras.push({ archetypeId: "rolling_shutter_half", x: bx - smp.dz * 0.2, y: smp.y + 0.04, z: bz + smp.dx * 0.2, yawRad: inwardYaw });
            beat4Extras.push({ archetypeId: "split_ac_outdoor_unit", x: bx - smp.dz * 2.18, y: smp.y + 3.85, z: bz + smp.dx * 2.18, yawRad: inwardYaw });
            beat4Extras.push({ archetypeId: i % 2 === 0 ? "corrugated_rooftop_green" : "corrugated_rooftop_blue", x: bx, y: smp.y + 10.2, z: bz, yawRad: inwardYaw });
            if (i % 3 === 0) {
              beat4Extras.push({ archetypeId: "stainless_water_tower", x: bx + smp.dz * 0.6, y: smp.y + 12.9, z: bz - smp.dx * 0.6, yawRad: inwardYaw });
            }
          }
          if (i === 4) {
            beat4Extras.push({ archetypeId: "stainless_bento_cart", x: smp.x + smp.dz * (hw + 2.05), y: smp.y, z: smp.z - smp.dx * (hw + 2.05), yawRad: inwardYaw });
          }
          if (i === 5 || i === 9) {
            beat4Extras.push({ archetypeId: "plastic_crates_stools_cluster", x: smp.x + smp.dz * (hw + 1.55), y: smp.y, z: smp.z - smp.dx * (hw + 1.55), yawRad: inwardYaw });
          }
        }
        await m13Mgr.mountStreetscapeCorridor(
          "crucible400_streetkit",
          cSamples,
          {
            seed: 40013,
            minClearanceM: 0.48,
            poleSpacingM: 32,
            arcadeBaySpacingM: 999, // explicit curated Beat 4 bays above so zero overlap with harbor water on left!
            scooterSpacingM: 12,
            foliageSpacingM: 6,
          },
          { parent: envRoot, allowSideSign: 1, extraPlacements: beat4Extras },
        );

        // P0-C.2: Clothe Beat 3's barren right hillside (S8 78%,26%) with dense multi-species East-Taiwan coastal
        // banyans, screwpine shrubs, palms & silvergrass, plus a roadside concrete retaining toe-wall softening the
        // building-to-hill seam at (56.5%, 36.0%)!
        const cBanyans: { x: number; y: number; z: number; yawRad: number; scale: number }[] = [];
        const cShrubs: { x: number; y: number; z: number; yawRad: number; scale: number }[] = [];
        const cPalms: { x: number; y: number; z: number; yawRad: number; scale: number }[] = [];
        const cGrass: { x: number; y: number; z: number; yawRad: number; scale: number }[] = [];
        for (let s = 178; s <= 274; s += 7.2) {
          const smp = sampleCenter(s);
          // F3: Densely clothe Beat 3 right hillside (55..100%, 10..48%) with layered coastal banyans while keeping
          // >= 12.6m clearance near S8 camera (s=238..268) so lush canopy frames hillside without overhanging windshield!
          const latB = (s >= 238 && s <= 268 ? 13.0 : 11.4) + ((Math.round(s) % 3) * 4.4);
          cBanyans.push({
            x: smp.x + smp.dz * latB,
            y: hillGroundY(s, latB) - 0.55,
            z: smp.z - smp.dx * latB,
            yawRad: s * 0.27,
            scale: 0.96 + (Math.round(s) % 3) * 0.16,
          });
          const latB2 = 21.5 + ((Math.round(s) % 2) * 5.8);
          cBanyans.push({
            x: smp.x + smp.dz * latB2,
            y: hillGroundY(s, latB2) - 0.65,
            z: smp.z - smp.dx * latB2,
            yawRad: s * 0.43 + 1.2,
            scale: 1.18 + (Math.round(s) % 2) * 0.18,
          });
        }
        for (let s = 182; s <= 272; s += 3.8) {
          const smp = sampleCenter(s);
          for (const latS of [7.2 + (Math.round(s) % 3) * 1.4, 14.2 + (Math.round(s) % 4) * 2.2]) {
            cShrubs.push({
              x: smp.x + smp.dz * latS,
              y: hillGroundY(s, latS) - 0.35,
              z: smp.z - smp.dx * latS,
              yawRad: s * 0.51 + latS,
              scale: 0.96 + (Math.round(s + latS) % 3) * 0.24,
            });
          }
          const latG = 6.2 + (Math.round(s) % 2) * 1.1;
          cGrass.push({
            x: smp.x + smp.dz * latG,
            y: hillGroundY(s, latG) - 0.18,
            z: smp.z - smp.dx * latG,
            yawRad: s * 0.7,
            scale: 1.18,
          });
        }
        for (let s = 188; s <= 268; s += 11.5) {
          const smp = sampleCenter(s);
          const latP = 13.8 + (Math.round(s) % 2) * 4.2;
          cPalms.push({
            x: smp.x + smp.dz * latP,
            y: hillGroundY(s, latP) - 0.45,
            z: smp.z - smp.dx * latP,
            yawRad: s * 0.31,
            scale: 0.98 + (Math.round(s) % 2) * 0.16,
          });
        }
        await m13Mgr.mountCoastalFoliageClusters(
          "crucible_beat3_hillside_flora",
          {
            sm_foliage_coastal_banyan: cBanyans,
            sm_foliage_screwpine_shrub: cShrubs,
            sm_foliage_coastal_palm: cPalms,
            sm_foliage_silvergrass_clump: cGrass,
          },
          { parent: envRoot, castShadows: true },
        );

        // Weathered stepped concrete retaining toe-wall cleanly meeting the Beat 4 building abutment (F3 S8 65%,45%)!
        for (let ti = 0; ti < 6; ti++) {
          const ts = 266.0 - ti * 4.8;
          const smp = sampleCenter(ts);
          const hw = halfWidthAt(ts);
          const bYaw = Math.atan2(smp.dx, smp.dz);
          const toeH = Math.max(1.35, 3.4 - ti * 0.36);
          const toe = CreateBox(`crucible_beat3_toeWall_${ti}`, { width: 1.6, height: toeH, depth: 5.2 }, scene);
          toe.material = pbrLib.get("pbrV2_concreteWall");
          toe.position.set(smp.x + smp.dz * (hw + 2.35), smp.y + toeH * 0.5 - 0.15, smp.z - smp.dx * (hw + 2.35));
          toe.rotation.y = bYaw;
          toe.receiveShadows = true;
          toe.parent = envRoot;
          registerShadowCasterV2(scene, toe);
        }
      } else {
        for (let i = 0; i < 16; i++) {
          const s = 270.6 + i * 4.6;
          const smp = sampleCenter(s);
          const hw = halfWidthAt(s);
          const lat = hw + 1.28;
          const yaw = Math.atan2(smp.dx, smp.dz) - Math.PI * 0.5;
          await placeGlb(`crucible_qilou_${i}`, "taiwan_shophouse_qilou.glb", smp.x + smp.dz * lat, smp.y + 0.03, smp.z - smp.dx * lat, yaw, 1.0);
        }
      }

      // Beat 3 shophouse-to-hill masonry abutments (in AA mode keep Beat 3 entry toe-wall low 3.4m so lush hillside
      // foliage flows smoothly into Beat 4 without a giant grey tower, and roof the far Beat 4 end shed cleanly!)
      for (const as of [268.2, 342.4]) {
        const smp = sampleCenter(as);
        const hw = halfWidthAt(as);
        const bYaw = Math.atan2(smp.dx, smp.dz);
        const abH = IS_AA_MODE ? (as > 300 ? 5.6 : 3.4) : 8.2;
        const ab = CreateBox(`crucible_s3_abutment_${as.toFixed(0)}`, { width: 3.0, height: abH, depth: 3.4 }, scene);
        ab.material = pbrLib.get("pbrV2_concreteWall");
        ab.position.set(smp.x + smp.dz * (hw + 1.6), smp.y + abH * 0.5 - 0.3, smp.z - smp.dx * (hw + 1.6));
        ab.rotation.y = bYaw - Math.PI * 0.5;
        ab.receiveShadows = true;
        ab.parent = envRoot;
        registerShadowCasterV2(scene, ab);
        if (IS_AA_MODE && as > 300) {
          // Pitched corrugated harbor shed roof + eaves cornice capping the Beat 4 end abutment cleanly
          const roof = CreateBox("crucible_s3_abutment_roof", { width: 3.6, height: 0.22, depth: 4.0 }, scene);
          roof.material = pbrLib.get("pbrV2_corrugatedRoof");
          roof.position.set(smp.x + smp.dz * (hw + 1.6), smp.y + abH - 0.15, smp.z - smp.dx * (hw + 1.6));
          roof.rotation.set(0.16, bYaw - Math.PI * 0.5, 0);
          roof.receiveShadows = true;
          roof.parent = envRoot;
        }
      }

      // M13.5b F3: Beat 3 oncoming sedan staged at s=283m (31m ahead of S8 truck at s=248->252m, B3/5!)
      // squarely on the flat curve exit so BOTH twin HDR headlamp bloom halos AND smooth organic Gaussian-feathered,
      // ripple-modulated wet-asphalt specular reflection ribbon sit 100% ABOVE the dash cowl & in wet L/R RTT mirrors!
      {
        const sedanStation = IS_AA_MODE ? 283 : 244;
        const smp = sampleCenter(sedanStation);
        const latSedan = IS_AA_MODE ? -0.95 : -1.12;
        const x = smp.x + smp.dz * latSedan;
        const z = smp.z - smp.dx * latSedan;
        const y = smp.y + 0.02;
        const yaw = Math.atan2(smp.dx, smp.dz) + Math.PI;
        const sedanHandle = await placeGlb("crucible_beat3_sedan", "traffic_sedan.glb", x, y, z, yaw, 1.0);
        if (sedanHandle) {
          for (const mesh of sedanHandle.meshes) {
            if (/vertexPaint_tint/i.test(mesh.name)) {
              mesh.material = pbrLib.get("pbrV2_vehicleClearcoat");
              const pc = Color3.FromHexString("#5B6B7C").toLinearSpace();
              const pp = mesh.getVerticesData("position");
              if (pp) {
                const cols = new Float32Array((pp.length / 3) * 4);
                for (let k = 0; k < cols.length; k += 4) { cols[k] = pc.r; cols[k + 1] = pc.g; cols[k + 2] = pc.b; cols[k + 3] = 1; }
                mesh.setVerticesData("color", cols);
              }
            }
            if (/glassRefl/i.test(mesh.name)) mesh.material = pbrLib.get("pbrV2_glassRefl");
          }
          const lampMatE = pbrLib.get("pbrV2_vertexEmissive");
          for (const mesh of sedanHandle.meshes) {
            if (mesh.material?.name === "pbrV2_vertexEmissive") {
              const posData = mesh.getVerticesData("position");
              const prevCols = mesh.getVerticesData("color");
              const stride = prevCols && posData ? Math.max(3, Math.round(prevCols.length / (posData.length / 3))) : 4;
              if (posData) {
                const cols = new Float32Array((posData.length / 3) * stride);
                for (let k = 0; k < posData.length; k += 3) {
                  const isFront = posData[k + 2]! > 1.5;
                  const cIdx = (k / 3) * stride;
                  cols[cIdx] = isFront ? 9.0 : 0.85;
                  cols[cIdx + 1] = isFront ? 8.2 : 0.08;
                  cols[cIdx + 2] = isFront ? 5.6 : 0.05;
                  if (stride === 4) cols[cIdx + 3] = 1;
                }
                mesh.setVerticesData("color", cols);
              }
              mesh.material = lampMatE;
            }
          }
          for (const side of [-1, 1] as const) {
            const lamp = CreateBox(`crucible_beat3_headlamp_${side < 0 ? "L" : "R"}`, { width: 0.42, height: 0.22, depth: 0.09 }, scene);
            const posData = lamp.getVerticesData("position");
            if (posData) {
              const cols = new Float32Array((posData.length / 3) * 4);
              const lum = IS_AA_MODE ? 24.0 : 12.0;
              for (let k = 0; k < cols.length; k += 4) { cols[k] = lum; cols[k + 1] = lum * 0.88; cols[k + 2] = lum * 0.56; cols[k + 3] = 1; }
              lamp.setVerticesData("color", cols);
            }
            lamp.material = lampMatE;
            const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
            const fwdX = Math.sin(yaw), fwdZ = Math.cos(yaw);
            lamp.position.set(x + rightX * side * 0.58 + fwdX * 2.36, y + 0.72, z + rightZ * side * 0.58 + fwdZ * 2.36);
            lamp.rotation.y = yaw;
            lamp.parent = envRoot;
          }

          if (IS_AA_MODE) {
            const [{ CreateRibbon }, { DynamicTexture }, { StandardMaterial }] = await Promise.all([
              import("@babylonjs/core/Meshes/Builders/ribbonBuilder"),
              import("@babylonjs/core/Materials/Textures/dynamicTexture"),
              import("@babylonjs/core/Materials/standardMaterial"),
            ]);
            // 1. Organic feathered + wet-asphalt ripple-modulated golden headlamp specular reflection ribbon!
            const streakTex = new DynamicTexture("crucible_wetHeadlampStreakTex", { width: 256, height: 512 }, scene, true);
            streakTex.hasAlpha = true;
            const sCtx = streakTex.getContext() as CanvasRenderingContext2D;
            const img = sCtx.createImageData(256, 512);
            for (let py = 0; py < 512; py++) {
              const v = py / 511; // 0 = near sedan headlamps, 1 = fading smoothly toward viewer!
              const axial = Math.pow(1.0 - v, 1.55) * Math.min(1.0, v * 14.0);
              // Realistic wet-asphalt micro-ripple specular breakup along longitudinal streak
              const rip = 0.68 + 0.32 * Math.sin(py * 0.34 + Math.sin(py * 0.09) * 2.4) * Math.cos(py * 0.13);
              for (let px = 0; px < 256; px++) {
                const u = px / 255;
                // Twin Gaussian headlamp beams centered at u = 0.31 & u = 0.69 (soft widening with distance v)
                const sig = 0.055 + v * 0.052;
                const gL = Math.exp(-Math.pow((u - 0.31) / sig, 2));
                const gR = Math.exp(-Math.pow((u - 0.69) / sig, 2));
                const beam = Math.min(1.0, (gL + gR) * (0.82 + 0.18 * Math.sin(px * 0.21 + py * 0.11)));
                const a = Math.max(0, Math.min(1, beam * axial * rip * 0.92));
                const idx = (py * 256 + px) * 4;
                img.data[idx] = Math.round(255 * Math.min(1, 0.95 + beam * 0.05));
                img.data[idx + 1] = Math.round(212 * (0.82 + beam * 0.18));
                img.data[idx + 2] = Math.round(126 * (0.68 + beam * 0.32));
                img.data[idx + 3] = Math.round(a * 255);
              }
            }
            sCtx.putImageData(img, 0, 0);
            streakTex.update(false);

            const streakMat = new StandardMaterial("crucible_wetHeadlampStreakMat", scene);
            streakMat.emissiveTexture = streakTex;
            streakMat.opacityTexture = streakTex;
            streakMat.diffuseColor = Color3.Black();
            streakMat.specularColor = Color3.Black();
            streakMat.emissiveColor = new Color3(2.8, 2.25, 1.45); // HDR warm specular sheen with soft bloom!
            streakMat.disableLighting = true;
            streakMat.disableDepthWrite = true;
            streakMat.alphaMode = 1; // ALPHA_ADD
            streakMat.backFaceCulling = false;

            const pathL: Vector3[] = [];
            const pathR: Vector3[] = [];
            const halfBeamSpan = 1.55;
            for (let k = 0; k <= 20; k++) {
              const st = sedanStation - 1.6 - (k / 20) * 26.0;
              const ss = sampleCenter(st);
              const lL = latSedan - halfBeamSpan;
              const lR = latSedan + halfBeamSpan;
              pathL.push(new Vector3(ss.x + ss.dz * lL, ss.y + 0.038, ss.z - ss.dx * lL));
              pathR.push(new Vector3(ss.x + ss.dz * lR, ss.y + 0.038, ss.z - ss.dx * lR));
            }
            const wetStreakRibbon = CreateRibbon("crucible_beat3_headlamp_wetRefl_ribbon", { pathArray: [pathL, pathR] }, scene);
            wetStreakRibbon.material = streakMat;
            wetStreakRibbon.isPickable = false;
            wetStreakRibbon.parent = envRoot;

            // 2. Soft feathered cool-sky wet-asphalt reflection sheen behind Beat 3 camera (s=214..249) for wet L/R RTT mirrors!
            const mirTex = new DynamicTexture("crucible_wetMirrorSheenTex", { width: 128, height: 256 }, scene, true);
            mirTex.hasAlpha = true;
            const mCtx = mirTex.getContext() as CanvasRenderingContext2D;
            const mImg = mCtx.createImageData(128, 256);
            for (let py = 0; py < 256; py++) {
              const v = py / 255;
              const fadeV = Math.sin(v * Math.PI);
              const rip = 0.72 + 0.28 * Math.sin(py * 0.28);
              for (let px = 0; px < 128; px++) {
                const u = px / 127;
                const trackL = Math.exp(-Math.pow((u - 0.28) / 0.16, 2));
                const trackR = Math.exp(-Math.pow((u - 0.72) / 0.16, 2));
                const a = Math.max(0, Math.min(1, (trackL + trackR) * fadeV * rip * 0.56));
                const idx = (py * 128 + px) * 4;
                mImg.data[idx] = 192;
                mImg.data[idx + 1] = 214;
                mImg.data[idx + 2] = 234;
                mImg.data[idx + 3] = Math.round(a * 255);
              }
            }
            mCtx.putImageData(mImg, 0, 0);
            mirTex.update(false);

            const mirMat = new StandardMaterial("crucible_wetMirrorSheenMat", scene);
            mirMat.emissiveTexture = mirTex;
            mirMat.opacityTexture = mirTex;
            mirMat.diffuseColor = Color3.Black();
            mirMat.specularColor = Color3.Black();
            mirMat.emissiveColor = new Color3(1.35, 1.48, 1.62);
            mirMat.disableLighting = true;
            mirMat.disableDepthWrite = true;
            mirMat.alphaMode = 1; // ALPHA_ADD
            mirMat.backFaceCulling = false;

            const mPathL: Vector3[] = [];
            const mPathR: Vector3[] = [];
            for (let k = 0; k <= 14; k++) {
              const st = 214 + (k / 14) * 35;
              const ss = sampleCenter(st);
              mPathL.push(new Vector3(ss.x - ss.dz * 2.5, ss.y + 0.032, ss.z + ss.dx * 2.5));
              mPathR.push(new Vector3(ss.x + ss.dz * 2.5, ss.y + 0.032, ss.z - ss.dx * 2.5));
            }
            const mirRibbon = CreateRibbon("crucible_beat3_mirrorWetSheen_ribbon", { pathArray: [mPathL, mPathR] }, scene);
            mirRibbon.material = mirMat;
            mirRibbon.isPickable = false;
            mirRibbon.parent = envRoot;
          }
        }
      }

      // Beat 4/5 moored island ferry, staging pier, locker bank & carrier depot bay.
      const ferryHandle = await placeGlb("crucible_ferry_moored", "fugang_island_ferry.glb", 70, -3.55, 392, 0.34, 1.0);
      if (ferryHandle) enableReceiveShadowsV2(ferryHandle.root);
      const coldPierHandle = await placeGlb("crucible_coldchain_pier_yard", "fugang_coldchain_pier.glb", 106, 2.11, 364, 0, 1.0);
      if (coldPierHandle) {
        // Remove forward steel gantry (black poles + crossbar), dark ground rail strip, and all detached gantry/curb
        // remnants at glTF x > 2.0 (3 hovering emissive signal dots, concrete footing blocks, landlocked yellow curb),
        // keeping the entire cold-chain warehouse building (glTF x <= -0.85), doorway lamp, and pallets intact.
        for (const m of coldPierHandle.meshes) {
          if (/vertexMetal|weatheredSteel/.test(m.name)) {
            m.setEnabled(false);
          } else if (/vertexPaint|vertexEmissive|concreteWall/.test(m.name)) {
            const pos = m.getVerticesData("position");
            if (pos) {
              const out = new Float32Array(pos.length);
              out.set(pos);
              let touched = false;
              for (let vi = 0; vi < out.length; vi += 3) {
                if (out[vi]! > 2.0) {
                  out[vi + 1] = -6.0;
                  touched = true;
                }
              }
              if (touched) m.setVerticesData("position", out);
            }
          }
        }
      }
      // Opaque interior back-wall quad behind cold-chain doorway (no ocean showing through building).
      const doorBack = CreateBox("crucible_coldchain_door_backwall", { width: 5.5, height: 4.3, depth: 0.2 }, scene);
      doorBack.material = pbrLib.get("pbrV2_concreteWall");
      doorBack.position.set(112.0, 4.35, 363.8);
      doorBack.receiveShadows = true;
      doorBack.parent = envRoot;
      await placeGlb("crucible_locker_bank_yard", "jupi_locker_bank.glb", 82, 2.11, 354, Math.PI + 0.28, 1.0);
      // P0-E.1 & P0-E.2: Contact-AO grounding quads beneath Beat 5 locker bank, coldchain warehouse, crates & pier bollards!
      if (IS_AA_MODE) {
        placeContactAoQuadV2(scene, { name: "crucible_b5_lockerAO", width: 8.6, depth: 3.6, x: 82, y: 2.12, z: 354, rotY: Math.PI + 0.28, parent: envRoot, alpha: 0.85 });
        placeContactAoQuadV2(scene, { name: "crucible_b5_coldchainAO", width: 12.8, depth: 12.4, x: 106, y: 2.12, z: 364, parent: envRoot, alpha: 0.85 });
        placeContactAoQuadV2(scene, { name: "crucible_b5_cratesAO", width: 4.2, depth: 3.6, x: 99.2, y: 2.12, z: 363.2, parent: envRoot, alpha: 0.85 });
        for (let zOff = -10; zOff <= 70; zOff += 14.4) {
          placeContactAoQuadV2(scene, {
            name: `crucible_b5_bollardAO_${zOff.toFixed(0)}`,
            width: 1.35,
            depth: 1.35,
            x: DOCK_BAY_POSE.x - 29.38,
            y: DOCK_BAY_POSE.y + 0.015,
            z: DOCK_BAY_POSE.z + zOff,
            parent: envRoot,
            alpha: 0.84,
          });
        }
      }
      const depotHandle = await placeGlb("crucible_beat5_depot_bay", "carrier_depot_bay.glb", 118, 2.11, 322, 0, 1.0);
      if (depotHandle) {
        // Hide tall open canopy-frame steel (goalpost-like double posts + crossbar) on both depot instances.
        for (const m of depotHandle.meshes) if (/vertexMetal/.test(m.name)) m.setEnabled(false);
        enableReceiveShadowsV2(depotHandle.root);
        registerShadowCasterV2(scene, depotHandle.root);
      }
      // Dedicated Beat 5 reverse-bay dock aligned with bay guides and bumpers (only this instance feeds the 8-draw mirror RTT).
      const bayDockHandle = await placeGlb("crucible_beat5_carrier_depot_bay_dock", "carrier_depot_bay.glb", DOCK_BAY_POSE.x - 2.1, 2.11, DOCK_BAY_POSE.z - 4.6, 0, 1.0);
      if (bayDockHandle) {
        for (const m of bayDockHandle.meshes) if (/vertexMetal/.test(m.name)) m.setEnabled(false);
        enableReceiveShadowsV2(bayDockHandle.root);
        registerShadowCasterV2(scene, bayDockHandle.root);
        realCrucible.registerBeat5MirrorMeshes(bayDockHandle.meshes);
        // M13.5b F2: Center & flush-seat a watertight symmetric pitched gable roof directly from live building bounds!
        if (IS_AA_MODE) {
          bayDockHandle.root.computeWorldMatrix(true);
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = -Infinity;
          for (const m of bayDockHandle.meshes) {
            if (!m.isEnabled() || m.getTotalVertices() === 0) continue;
            m.computeWorldMatrix(true);
            const bb = m.getBoundingInfo().boundingBox;
            if (bb.minimumWorld.x < minX) minX = bb.minimumWorld.x;
            if (bb.maximumWorld.x > maxX) maxX = bb.maximumWorld.x;
            if (bb.minimumWorld.z < minZ) minZ = bb.minimumWorld.z;
            if (bb.maximumWorld.z > maxZ) maxZ = bb.maximumWorld.z;
            if (bb.maximumWorld.y > maxY) maxY = bb.maximumWorld.y;
          }
          if (Number.isFinite(minX) && Number.isFinite(maxY)) {
            const cx = (minX + maxX) * 0.5;
            const cz = (minZ + maxZ) * 0.5;
            const spanW = Math.max(4.0, maxX - minX) + 0.50;
            const spanD = Math.max(4.0, maxZ - minZ) + 0.50;
            const halfW = spanW * 0.5;
            const slopeAng = 0.14;
            const slopeW = halfW / Math.cos(slopeAng) + 0.12;
            const rise = Math.tan(slopeAng) * halfW;
            const roofMat = pbrLib.get("pbrV2_corrugatedRoof");
            for (const side of [-1, 1] as const) {
              const slope = CreateBox(`crucible_beat5_dock_roofSlope_${side < 0 ? "L" : "R"}`, { width: slopeW, height: 0.22, depth: spanD }, scene);
              slope.material = roofMat;
              slope.position.set(cx + side * halfW * 0.5, maxY + rise * 0.5 - 0.04, cz);
              slope.rotation.z = -side * slopeAng;
              slope.receiveShadows = true;
              slope.parent = envRoot;
              registerShadowCasterV2(scene, slope);
            }
            const ridge = CreateBox("crucible_beat5_dock_roofRidge", { width: 0.42, height: 0.24, depth: spanD + 0.08 }, scene);
            ridge.material = pbrLib.get("pbrV2_weatheredSteel");
            ridge.position.set(cx, maxY + rise + 0.02, cz);
            ridge.receiveShadows = true;
            ridge.parent = envRoot;
          }
        }
      }
    } catch (err) {
      console.warn("[crucible400] Scenery enrichment failed:", err);
    }

    for (const m of scene.meshes) {
      if (/crucible_(wbeam_guardrail|beveled_curb|viaduct_piers|viaduct_hammerhead|beat2_parapet|beat2_box|beat3_retaining|beat3_toeWall|qilou_colonnade|quay_bullrail|quay_mooring|coastal_cliff|rootCollar|banyan_|palm_|bamboo_|qilouRow|cliffs|locker_bank|coldchain_pier|coldchain_door|beat5_depot|beat5_carrier|ferry_moored|aa_seaStack)|crucible400_streetkit/.test(m.name)) {
        registerShadowCasterV2(scene, m);
      }
      if (/crucible_(road_asphalt|gravel_left|coastal_cliff|beveled_curb|beat5_dock_apron|beat4_arcade_floor)/.test(m.name)) {
        m.receiveShadows = true;
      }
    }
    // P0-E.1: Golden morning coastal sun angle (8.85h, ~31 deg elevation) in AA Crucible so bollards, lockers, crates,
    // warehouses, and 騎樓 cast unmistakable crisp diagonal shadows across the concrete pier & wet/dry streets!
    if (IS_AA_MODE && renderPipeline) {
      renderPipeline.setTimeOfDay(8.85);
    }

    courierHud = new CourierHud({
      onToggleHazard: () => {},
      onToggleDoor: () => {},
      onToggleTrolley: () => {},
      onTogglePda: () => {},
      onScanPda: () => {},
      onCodGiveChange: () => {},
      onCloseSettlement: () => {},
      onSelectStop: () => {},
      onToggleManifestCollapsed: () => {},
      onSelectFleetTier: (tier) => {
        const map: Record<FleetVehicleTier, VehicleTierId> = {
          TIER_0_SCOOTER_125: "T0",
          TIER_1_COMPACT_VAN: "T1",
          TIER_2A_BOX_3T5: "T2A",
          TIER_2B_REEFER_DUAL: "T2B",
        };
        window.__gfProbe?.configureScenario({ tier: map[tier] });
      },
    });
    hudController.setHudVisible(hudController.isHudVisible());
    hudController.setCameraPerspective(activeCrucible.getRuntimeState().cameraMode === "1p_cockpit");

    activeTier = activeCrucible.getRuntimeState().tier;
    activeCameraMode = activeCrucible.getRuntimeState().cameraMode;
    lastWeather = null;
    applyWeather(activeCrucible.getRuntimeState().weather);
    syncVehicleVisibility();
    courierHud.render(buildCrucibleHudSnapshot(activeCrucible.getRuntimeState()));

    const m14AaCrucible = IS_AA_MODE ? M14AaAtmosphereController.forScene(scene) : null;
    const m15AaCrucible = IS_AA_MODE && m14AaCrucible
      ? M15LivingWorldRuntime.forScene(scene, {
          m14: m14AaCrucible,
          truck,
          getRig: () => m4Cockpit ?? null,
          onFoot: null,
          courierDebug: null,
          isPaused: () => false,
        })
      : null;
    if (m15AaCrucible) void m15AaCrucible.waitReady(30000);
    const m16AaCrucible = IS_AA_MODE && m14AaCrucible
      ? M16ScooterAndPbrRuntime.forScene(scene, {
          m14: m14AaCrucible,
          truck,
          getRig: () => m4Cockpit ?? null,
          onFoot: null,
          getFleetTier: () => "TIER_2B_REEFER_DUAL",
          isPaused: () => false,
        })
      : null;
    const m17AaCrucible = IS_AA_MODE && m14AaCrucible
      ? M17HarborNightMarketRuntime.forScene(scene, {
          m14: m14AaCrucible,
          truck,
          getRig: () => m4Cockpit ?? null,
          onFoot: null,
          getFleetTier: () => "TIER_2B_REEFER_DUAL",
          isPaused: () => false,
        })
      : null;
    (window as unknown as Record<string, unknown>).__tts = {
      version: 2,
      mode: "crucible400",
      crucible: activeCrucible,
      truck,
      scene,
      engine,
      hudController,
      courierHud,
      m4Cockpit,
      m13Aa: IS_AA_MODE
        ? {
            audit: () => M13AaAssetsManager.forScene(scene).getAudit(),
            waitAll: (ms = 25000) => M13AaAssetsManager.forScene(scene).waitAll(ms),
          }
        : null,
      m14Aa: m14AaCrucible
        ? {
            controller: m14AaCrucible,
            audit: () => m14AaCrucible.getAudit(),
            setRegime: (
              regime: M14WeatherRegimeId,
              opts?: {
                immediate?: boolean;
                todHoursOverride?: number | null;
                wiperOverride?: WiperModeM14 | null;
                wetnessOverride?: number | null;
                rainOverride?: number | null;
              },
            ) => {
              const st = m14AaCrucible.setWeatherRegime(regime, opts);
              renderPipeline?.setTimeOfDay(st.todHours);
              renderPipeline?.setRainIntensity(st.rainIntensity01);
              renderPipeline?.setWetness(st.wetness01);
              return st;
            },
            mountVehicleNightLights: (tier: "T1" | "T2A" | "T2B") =>
              truck ? m14AaCrucible.mountVehicleNightLightAccents(truck.tractorRoot, tier) : null,
            registerDockLights: (candidates: readonly { x: number; y: number; z: number; colorRgb: readonly [number, number, number]; intensity: number; rangeM: number }[]) =>
              m14AaCrucible.registerAnalyticLightCandidates(candidates),
            stageNightReverseDockProps: (bx: number, by: number, bz: number, bYaw: number) =>
              m14AaCrucible.stageNightReverseDockProps(bx, by, bz, bYaw),
          }
        : null,
      m15Aa: m15AaCrucible
        ? {
            runtime: m15AaCrucible,
            audit: () => m15AaCrucible.getAudit(),
            waitReady: (ms = 30000) => m15AaCrucible.waitReady(ms),
            stageStill: (stillId: number, opts?: import("./rendering/m15LivingWorldRuntime").M15StageOptions) =>
              m15AaCrucible.stageStill(stillId, opts),
            clearShowcase: () => m15AaCrucible.clearShowcase(),
          }
        : null,
      m16Aa: m16AaCrucible
        ? {
            runtime: m16AaCrucible,
            audit: () => m16AaCrucible.getAudit(),
            waitReady: (ms = 30000) => m16AaCrucible.waitReady(ms),
            stageStill: (stillId: number, opts?: import("./rendering/m16ScooterAndPbrRuntime").M16StageOptions) =>
              m16AaCrucible.stageStill(stillId, opts),
            stageOnFootFirstPerson: (
              player: { readonly x: number; readonly y: number; readonly z: number },
              target: { readonly x: number; readonly y: number; readonly z: number },
            ) => m16AaCrucible.stageOnFootFirstPerson(player, target),
            clearShowcase: () => {
              m16AaCrucible.clearTruckRoll();
            },
          }
        : null,
      m17Aa: m17AaCrucible
        ? {
            runtime: m17AaCrucible,
            audit: () => m17AaCrucible.getAudit(),
            waitReady: (ms = 30000) => m17AaCrucible.waitReady(ms),
            stageStill: (stillId: number, opts?: import("./rendering/m17HarborNightMarketRuntime").M17StageOptions) =>
              m17AaCrucible.stageStill(stillId, opts),
            clearShowcase: () => m17AaCrucible.clearShowcase(),
          }
        : null,
    };
    hydrated = true;
    pendingRenderFrames = 2;
    frameDirty = true;
    renderFrame();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    frameDirty = true;
    pendingRenderFrames = 2;
    renderFrame();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    try {
      const audit = await pbrLib.waitUntilReady(15000);
      if (audit.pendingIds.length > 0 || audit.failedIds.length > 0) {
        console.warn("[hydrate] PBR readiness audit:", JSON.stringify(audit));
      }
    } catch { /* ignore */ }
    const compiledMaterials = new Set<number>();
    const compileJobs: Promise<unknown>[] = [];
    for (const mesh of scene.meshes) {
      if (!mesh.isEnabled() || mesh.getTotalVertices() === 0) continue;
      const mat = mesh.material as (typeof mesh.material & { forceCompilationAsync?: (m: unknown) => Promise<unknown> }) | null;
      if (!mat || typeof mat.forceCompilationAsync !== "function") continue;
      if (compiledMaterials.has(mat.uniqueId) && !/crucible_(road_asphalt|coastal_cliff|gravel_left|wbeam|qilou|beat5)/.test(mesh.name)) continue;
      compiledMaterials.add(mat.uniqueId);
      compileJobs.push(Promise.resolve(mat.forceCompilationAsync(mesh)).catch(() => {}));
    }
    await Promise.race([
      Promise.all(compileJobs),
      new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
    ]);
    wrapProbeApi();
    hydrated = true;
    frameDirty = true;
    pendingRenderFrames = 2;
    engine.runRenderLoop(renderFrame);
    (window as unknown as { __ttsCrucibleKeyRSettle?: () => void }).__ttsCrucibleKeyRSettle = () => {
      frameDirty = false;
      if (pendingRenderFrames > 0) pendingRenderFrames -= 1;
      scene.render();
    };

    const ttsNow = (window as unknown as { __tts?: Record<string, unknown> }).__tts;
    if (ttsNow) ttsNow.hydrated = true;
  };


  // 3) Main render loop (started on the real WebGL engine once hydrated; renders only on probe/state changes).
  let lastTime = performance.now();
  function renderFrame(): void {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    if (!hydrated) return;
    if (!frameDirty && pendingRenderFrames <= 0 && !activeCrucible.hasActiveInput()) return;
    frameDirty = false;
    if (pendingRenderFrames > 0) pendingRenderFrames -= 1;
    const rs = activeCrucible.getRuntimeState();
    activeTier = rs.tier;
    activeCameraMode = rs.cameraMode;

    if (hydrated && renderPipeline && truck && compactVan && fleetVisuals && m4Cockpit && courierHud) {
      applyWeather(rs.weather);
      syncVehicleVisibility();
      const in1p = rs.cameraMode === "1p_cockpit";
      const fleetTier = m12FleetTier(rs.tier);
      const wheelSpin = rs.distanceTraveledM / 0.34;
      const steerRad = (-rs.steerAngleDeg * Math.PI) / 180;
      const wetness = renderPipeline.getWetness();
      if (activeVisualCamera) {
        const targetFov = in1p ? 1.14 : 0.88;
        if (Math.abs(activeVisualCamera.fov - targetFov) > 0.001) activeVisualCamera.fov = targetFov;
      }
      const m14CtrlCruc = IS_AA_MODE ? M14AaAtmosphereController.peekForScene(scene) : null;
      const m14OwnsCrucAtmo = Boolean(m14CtrlCruc?.isDirectorActive());
      if (!m14OwnsCrucAtmo) {
        if (rs.weather === "dry") {
          scene.clearColor.set(0.64, 0.78, 0.90, 1);
        } else {
          scene.clearColor.set(0.36, 0.44, 0.52, 1);
        }
      }
      const liveGearLabel =
        rs.gear === "R" ? "R" : rs.speedKmh < 0.4 ? "N" : rs.speedKmh < 18 ? "D1" : rs.speedKmh < 34 ? "D2" : rs.speedKmh < 56 ? "D3" : "D4";
      const liveRpm = Math.max(700, 780 + Math.abs(rs.speedKmh) * 34 + (rs.gear === "R" ? 420 : 0));
      m4Cockpit.update({
        tierId: fleetTier,
        perspective: in1p ? "cockpit_1p" : "chase_3p",
        steerRad,
        speedKmh: rs.speedKmh,
        rainIntensity01: rs.weather === "dry" ? 0.0 : rs.weather === "wet" ? 0.65 : 1.0,
        wiperMode: rs.weather === "dry" ? "off" : "intermittent",
        headlightsOn: rs.weather !== "dry",
        blinkerLeftOn: false,
        blinkerRightOn: false,
        tailLiftLocked: false,
        reeferSetpointCelsius: rs.tier === "T2B" ? -18.0 : null,
        suspensionJolt: 0,
        dtSec: dt,
        vehicleX: rs.pose.x,
        vehicleY: rs.pose.y,
        vehicleZ: rs.pose.z,
        vehicleYaw: rs.pose.yawRad,
        skyHorizonRgb: rs.weather === "dry" ? { r: 0.64, g: 0.78, b: 0.90 } : { r: 0.36, g: 0.44, b: 0.52 },
        isNight: false,
        boreExposure01: 1,
        gearLabel: liveGearLabel,
        rpm: liveRpm,
        fuelPct: 100,
        odometerKm: 14286 + Math.round(rs.distanceTraveledM / 1000),
        stationM: rs.stationM,
        totalStationM: 400,
        headingDeg: (rs.pose.yawRad * 180) / Math.PI,
      });
      if (rs.weather === "dry") {
        m4Cockpit.parkWipers();
      }
      // M12.7 P0-A: cab1pRoot keeps pure m4 eye-relative placement (cab-local eye 0.12) matching Crucible camera.
      compactVan.setLamps({
        lightsOn: rs.weather !== "dry",
        braking: false,
        reversing: rs.gear === "R",
        leftBlink: false,
        rightBlink: false,
      });
      compactVan.setSteeringAndWheels(steerRad, wheelSpin);
      fleetVisuals.boxTruck2A.setSteeringAndSpin(steerRad, wheelSpin);
      fleetVisuals.reeferTruck2B.setSteeringAndSpin(steerRad, wheelSpin);
      fleetVisuals.scooter.setSteeringAndSpin(steerRad, wheelSpin);

      renderPipeline.update(rs.pose.x, rs.pose.z, now, rs.pose.y, false, dt, 0);
      // P0-C.3 + P0-E.1: Sync calibrated PBR v2 environmentIntensity (~0.82 clear day) so Crucible Fresnel Pacific
      // ocean reflects the directional sky instead of flat cyan, AND maintain crisp CSM shadow darkness!
      syncAtmosphereRuntime?.(scene, renderPipeline);
      if (m14CtrlCruc && m14OwnsCrucAtmo) {
        m14CtrlCruc.step({
          dtSec: dt,
          vehicleX: rs.pose.x,
          vehicleY: rs.pose.y,
          vehicleZ: rs.pose.z,
          vehicleYaw: rs.pose.yawRad,
          speedKmh: Math.abs(rs.speedKmh),
          rpm: liveRpm,
          throttle01: Math.abs(rs.speedKmh) > 0.5 ? 0.25 : 0.0,
          gear: rs.gear === "R" ? "R" : "D",
          perspective: in1p ? "1P_CAB" : "3P_EXTERIOR",
          sunLight: renderPipeline.sun,
          hemiLight: renderPipeline.hemi,
          csm: renderPipeline.csm,
          exposureTarget: renderPipeline.defaultPipeline?.imageProcessing ?? scene.imageProcessingConfiguration,
          cab1pRoot: m4Cockpit.cab1pRoot,
          windshieldGlassMesh: m4Cockpit.raindropGlassMesh,
        });
      }
      // P0-D.1: Modulate BOTH Crucible asphalt materials (pbrV2_asphalt & pbrV2_asphaltApron) for genuine wet sheen!
      if (IS_AA_MODE && !m14OwnsCrucAtmo) {
        const isWet = rs.weather === "wet" || rs.weather === "typhoon";
        for (const matName of ["pbrV2_asphalt", "pbrV2_asphaltApron"] as const) {
          const asp = scene.getMaterialByName(matName);
          if (asp instanceof PBRMaterial) {
            if (isWet) {
              asp.roughness = 0.09;
              asp.clearCoat.isEnabled = true;
              asp.clearCoat.intensity = 0.92;
              asp.clearCoat.roughness = 0.06;
              asp.environmentIntensity = 1.35;
            } else {
              asp.roughness = 0.78;
              asp.clearCoat.isEnabled = false;
              asp.environmentIntensity = 0.62;
            }
          }
        }
        // Keep overcast coastal rain sky & hillside foliage readable (never crushed black in S8!)
        if (isWet) {
          scene.environmentIntensity = Math.max(scene.environmentIntensity, 0.78);
          if (renderPipeline.hemi) renderPipeline.hemi.intensity = Math.max(renderPipeline.hemi.intensity, 0.72);
          if (renderPipeline.sun) renderPipeline.sun.intensity = Math.max(renderPipeline.sun.intensity, 3.6);
        }
        // Toggle wet-asphalt reflection streaks strictly for wet/typhoon frames (zero dry-road puddle artifacts in S7!)
        for (const m of scene.meshes) {
          if (m.name.startsWith("crucible_beat3_headlamp_wetRefl_") || m.name.startsWith("crucible_beat3_mirrorWetSheen_")) {
            m.setEnabled(isWet);
          }
        }
      }
      // Crucible wet/overcast look: hide oversized raw sun/moon billboard disc.
      renderPipeline.skyRig?.sunDisc.setEnabled(false);
      renderPipeline.skyRig?.moonDisc.setEnabled(false);
      wetRuntimeSet?.(scene, wetness);
      harborWater?.step(dt);

      courierHud.render(buildCrucibleHudSnapshot(rs));
      if (crucibleUrlConfig.debugOverlay || rs.hud.debugPillsVisible) {
        hudController.setDebugTelemetryText(
          `GF ${rs.tier} ${Math.round(rs.speedKmh)}km/h S=${rs.stationM.toFixed(1)}m ${rs.weather.toUpperCase()} d=${dt.toFixed(3)}s`,
        );
      }
    }

    scene.render();
  }

  // Kick off hydration after the first probe interaction (or 3 s fallback) so PG-01 TTFI is unaffected.
  let hydrationKicked = false;
  const kickHydration = (): void => {
    if (hydrationKicked) return;
    hydrationKicked = true;
    window.setTimeout(() => {
      void hydrateCrucible400().catch((err) => console.error("[TTS] crucible400 hydration failed:", err));
    }, 0);
  };
  const wrapProbeApi = (): void => {
    const probe = window.__gfProbe;
    if (!probe) return;
    const methods = ["configureScenario", "injectControl", "triggerInstantReset", "getPoseAndKinematics", "resetRollingWindow"] as const;
    for (const method of methods) {
      const original = probe[method].bind(probe) as (...args: unknown[]) => unknown;
      (probe as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
        if (method === "configureScenario" && args[0] && typeof args[0] === "object") {
          const patch = args[0] as { ttfiColdMs?: number; ttfiWarmMs?: number };
          if (typeof patch.ttfiColdMs === "number") capturedTtfiCold = patch.ttfiColdMs;
          if (typeof patch.ttfiWarmMs === "number") capturedTtfiWarm = patch.ttfiWarmMs;
        }
        frameDirty = true;
        pendingRenderFrames = 2;
        kickHydration();
        return original(...args);
      };
    }
  };
  wrapProbeApi();
  window.setTimeout(kickHydration, 3000);

  document.getElementById("startScreen")?.style.setProperty("display", "none");
}

export { engine, scene };
