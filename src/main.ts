import { Engine, Scene } from "@babylonjs/core";
import { initHavok } from "./havok";
import { World } from "./world";
import { preloadPhase16GisAssets } from "./geo/dtmAsset";
import { loadWp2GeoJsonAssets } from "./geo/phase16Wp2Assets";
import { Truck } from "./truck";
import { Hud } from "./hud";
import { GamepadReader } from "./gamepad";
import { ProfileStore, keyLabel } from "./profile";
import { getCargoThumbCacheStats, warmCargoThumbnails } from "./ui/cargoThumbnails";
import { HARDWARE_SCALING, QUALITY } from "./quality";
import { AssetManager } from "./engine/assetManager";
import { createRenderPipeline } from "./engine/renderPipeline";
import {
  getPbrLightingV2Diagnostics,
  getShadowCasterCountV2,
  initPbrLightingV2,
  syncPbrLightingV2Atmosphere,
} from "./rendering/pbrLightingV2";
import { PbrMaterialLibraryV2 } from "./rendering/pbrMaterialLibraryV2";
import { GlbAssetLibrary } from "./assets/glbAssetLibrary";
import { CameraRig, ETS2_CAMERA_BY_DIGIT, type CabSeatConfig } from "./engine/cameraRig";
import { MirrorSystem, type HudMirrorMode } from "./truck/mirrorSystem";
import type { TrailerVariant } from "./truck/trailerVariants";
import type { WiperMode } from "./truck";
import { AudioEngine } from "./audio/audioEngine";
import { SimSession } from "./systems/simSession";
import { pruneUnusedMaterials } from "./engine/meshOptimizer";
import { prewarmWetSurfaceShaders } from "./engine/wetSurfaces";
import { CourierManager } from "./courier/courierManager.ts";
import type { DockingTier, SkillId } from "./career/economy";
import type { AccessoryId, EngineId, GearboxId, PaintId } from "./career/garage";
import type { GarageTab } from "./ui/garageModal";
import type { RouteAdvisorMode, RouteAdvisorTab } from "./hud";

const params = new URLSearchParams(location.search);
const profile = new ProfileStore();
const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
const scene = new Scene(engine);
// Phase-8: High preset renders at the display's true DPR (capped 2×) for crisp 3D
// behind sharp DOM HUD, multiplied by the persisted 0.75×–1.5× live render scale.
const bootDpr = Math.min(window.devicePixelRatio || 1, 2);
const bootBaseScaling = QUALITY === "high" ? 1 / bootDpr : HARDWARE_SCALING;
const bootRenderScale = Math.max(0.75, Math.min(1.5, profile.data.settings.renderScale || 1.0));
engine.setHardwareScalingLevel(bootBaseScaling / bootRenderScale);

init().catch((e) => console.error("[TTS] fatal", e));

async function init(): Promise<void> {
  // Phase 12 WP12.4: pre-render 128x72 cargo/trailer thumbnails once at boot & cache.
  warmCargoThumbnails();
  const assetManager = new AssetManager(scene);
  const cameraRig = new CameraRig(scene, "camera");
  // Phase 16 WP16.1: fetch + hard-validate the 16-bit MOI DTM and OSM coastline assets
  // before World/TerrainField construction (never decodes PNG via canvas/Image).
  const gisAssetsPromise = Promise.all([preloadPhase16GisAssets(), loadWp2GeoJsonAssets()]);
  const renderPipeline = await createRenderPipeline(scene, cameraRig.camera, assetManager);
  // WP20.1: Activate v2.0 PBR lighting, 3-cascade soft directional shadows, SSAO2, ACES & 1K WebP PBR library.
  initPbrLightingV2(scene, renderPipeline);
  const pbrLibV2 = PbrMaterialLibraryV2.forScene(scene);
  pbrLibV2.ensureAll();
  const glbLibV2 = GlbAssetLibrary.forScene(scene);

  const havok = await initHavok(scene);
  await gisAssetsPromise;
  const world = new World(scene, havok.enabled);
  const hud = new Hud(world);
  const truck = new Truck(scene);
  const pad = new GamepadReader({
    deadzone: profile.data.settings.gamepadDeadzone,
    nonLinearity: profile.data.settings.steeringNonLinearity,
  });
  const audio = new AudioEngine({
    volume: profile.data.settings.volume,
    muted: profile.data.settings.muted,
  });

  // Load binary glTF 2.0 (.glb) world props AND all 6 Phase-3 hero truck/interior/trailer GLBs in parallel!
  try {
    await Promise.all([
      world.loadGlbProps(assetManager),
      truck.loadHeroAssets(assetManager),
    ]);
  } catch (err) {
    console.error("[TTS] GLB asset load failed:", err);
  }
  // Phase 14 gate: drop orphaned GLB materials after the merged container/atlas swaps.
  // WP20.2: keep the shared pbrV2_* singleton pool registered (WP20.1 pruned it here, which
  // under-reported material telemetry while the detached singletons kept rendering).
  pruneUnusedMaterials(scene, new Set(pbrLibV2.allocatedMaterials()));

  // Instantiate working 3D RenderTargetTexture (RTT) external & F2 virtual HUD mirrors
  const mirrorSystem = new MirrorSystem(scene, truck, world, cameraRig.camera);

  // Register ONLY structural hero + nearby static meshes with distance-culled CSM shadow manager
  renderPipeline.shadowManager.registerHeroCasters(truck.getHeroShadowCasters());
  renderPipeline.shadowManager.registerStaticCandidates(world.getStaticShadowCandidates());
  renderPipeline.shadowManager.update(truck.x, truck.z, performance.now());

  const keys = new Set<string>();
  const session = new SimSession({
    engine, scene, canvas, world, truck, hud, profile, pad,
    cameraRig, mirrorSystem, audio, assetManager, renderPipeline,
    havokEnabled: havok.enabled, havokError: havok.error ?? "", keys,
  });

  // East-Taiwan B2C Courier M1 Manager (7-stop Morning Sweep, on-foot Havok capsule,
  // 5 modular stop kits, CurbParkingJudge, PDA/COD HUD & Shift Settlement Sheet).
  const courier = new CourierManager(scene, world, truck, havok.enabled);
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
    // Wait until the first render frame initializes SSAO2 / geometry buffers before starting gameplay loop.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      courier.dismissLobby();
      session.startGame();
    }));
  }

  // Keyboard bindings & keybind-capture listener
  window.addEventListener("keydown", (e) => {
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

  // Phase 14 gate: pre-compile PBR wet-clearcoat variants off the first rain frame.
  try { await prewarmWetSurfaceShaders(scene); } catch { /* ignore */ }

  // Main render loop (clamped dt + live FPS & draw-call telemetry)
  let fpsFrames = 0;
  let fpsTimer = 0;
  let frameSeq = 0;
  let lastFrameStats = { draws: 0, mats: 0, frame: 0, activeMeshes: 0, hook: "post-warmup-render-frame" };
  engine.runRenderLoop(() => {
    const rawDt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    const onFootActive = courier.onFoot.isOnFootOrTransitioning();
    if (!onFootActive) {
      session.stepFrame(rawDt);
    }
    if (session.started) {
      courier.setHudVisible(true);
      courier.stepFrame(rawDt, keys, cameraRig.camera as never, cameraRig.hasOverride());
    }
    syncPbrLightingV2Atmosphere(scene, renderPipeline);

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
    simulatePad: (partial: Parameters<GamepadReader["simulate"]>[0]) => pad.simulate(partial ?? null),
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
    courier: courier.getDebugApi(),
    heavyCoeRigCount: () => truck.heavyCoeRigCount,
    camera: cameraRig.camera, cameraRig, mirrorSystem, assetManager, renderPipeline,
  };
  (window as unknown as { __ttsCourierDebug?: unknown }).__ttsCourierDebug = courier.getDebugApi();

  console.log(
    `[TTS] ready. Havok: ${havok.enabled ? "enabled" : "UNAVAILABLE"} | GLBs: ${assetManager.glbLoadedCount} | Materials: ${scene.materials.length} | Meshes: ${scene.meshes.length}`,
  );
}

export { engine, scene };
