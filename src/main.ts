import {
  Engine, Scene, Vector3, Color3, Color4, FreeCamera, HemisphericLight, DirectionalLight,
  ShadowGenerator, DefaultRenderingPipeline, ImageProcessingConfiguration, DynamicTexture,
  MeshBuilder, StandardMaterial, SSAO2RenderingPipeline,
} from "@babylonjs/core";
import { initHavok } from "./havok";
// Side-effect import required by Babylon's ES module build: without it the
// ShadowGenerator class exists but its scene component (which registers the
// shadow-map render target) is stubbed out, so shadows silently never render.
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { World } from "./world";
import { Truck, clamp, wrapAngle, type DriveInput } from "./truck";
import { Jobs, DISTANCE_SCALE_KM } from "./jobs";
import { Hud } from "./hud";
import { GamepadReader, type PadState } from "./gamepad";
import { ProfileStore, keyLabel, type Keybinds } from "./profile";
import {
  SIM_CONFIG, clampPct, fuelLitresPerSec, damageFromImpact, SpeedTrapTracker,
} from "./sim";
import {
  QUALITY, IS_LOW, IS_HIGH, USE_SHADOWS, SHADOW_MAP_SIZE, USE_SSAO, USE_ENV,
  HARDWARE_SCALING, qualityLabel, type Quality,
} from "./quality";
import { buildSky, buildEnvironment } from "./sky";
import { LHD_DRIVER_LOCAL_X, worldForwardFromYaw, worldRightFromYaw } from "./engine/coords";

const params = new URLSearchParams(location.search);
const profile = new ProfileStore();
// v5 Graphics Quality preset (Low/Medium/High) resolved once in quality.ts
// from ?quality=, the legacy ?lowfx= switch, or the persisted profile. Low is
// the old lowfx path; the headless suite boots with ?lowfx=1.
const LOWFX = IS_LOW;
const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
const scene = new Scene(engine);
scene.clearColor = new Color4(0.55, 0.68, 0.8, 1);
scene.fogMode = Scene.FOGMODE_EXP2;
scene.fogDensity = IS_LOW ? 0.00045 : 0.00042;
scene.fogColor = new Color3(0.86, 0.8, 0.66);
if (HARDWARE_SCALING !== 1) engine.setHardwareScalingLevel(HARDWARE_SCALING);

// --- sky dome: procedural equirect sky (gradient + sun disc + cirrus) ---
// Low keeps the old lowfx look: clearColor + fog only, no dome.
if (!IS_LOW) {
  buildSky(scene);
  scene.clearColor = new Color4(0.62, 0.72, 0.82, 1);
}

// Procedural cube environment for PBR reflections (sky/sun/warm ground).
// PBR is gated to Medium/High, so Low never pays for it.
if (USE_ENV) buildEnvironment(scene);

const camera = new FreeCamera("camera", new Vector3(0, 30, 40), scene);
camera.fov = 0.95;
camera.minZ = 0.3;
camera.maxZ = 2500;
camera.inputs.clear();

const hemi = new HemisphericLight("hemi", new Vector3(0.12, 1, 0.06), scene);
// v6: the v5 ambient stack (hemi .42 + env .32 + two fills) was as bright as
// the sun on horizontal surfaces, so the cast shadow map was there but
// invisible. The sun is now the dominant source and ambient is a real fill.
hemi.intensity = IS_LOW ? 0.85 : 0.30;
hemi.diffuse = new Color3(0.66, 0.72, 0.82);
hemi.groundColor = new Color3(0.5, 0.42, 0.3);

// golden-hour sun, low in the east (ocean side) so vehicle/depot shadows rake westward
const sun = new DirectionalLight("sun", IS_LOW ? new Vector3(-0.85, -0.42, 0.25) : new Vector3(-0.904, -0.336, 0.267), scene);
sun.diffuse = IS_LOW ? new Color3(1.0, 0.83, 0.6) : new Color3(1.0, 0.8, 0.54);
sun.specular = IS_LOW ? new Color3(1.0, 0.9, 0.75) : new Color3(1.0, 0.86, 0.64);
sun.intensity = IS_LOW ? 2.3 : 4.0;
sun.position.set(190, 95, -55);
sun.orthoLeft = -78; sun.orthoRight = 78; sun.orthoTop = 78; sun.orthoBottom = -78;
sun.shadowMinZ = 10; sun.shadowMaxZ = 600;
// Two shadowless fill lights (Medium/High only) keep the shadow side of
// the truck, foliage and sign backs readable without washing out the key.
if (!IS_LOW) {
  const fillA = new DirectionalLight("fillA", new Vector3(0.38, -0.42, -0.82), scene);
  fillA.intensity = 0.18;
  fillA.diffuse = new Color3(0.7, 0.68, 0.64);
  fillA.specular = new Color3(0.05, 0.06, 0.08);
  const fillB = new DirectionalLight("fillB", new Vector3(-0.65, -0.3, 0.7), scene);
  fillB.intensity = 0.10;
  fillB.diffuse = new Color3(0.82, 0.68, 0.5);
  fillB.specular = new Color3(0.03, 0.03, 0.02);
}
const shadowGen: ShadowGenerator | null = USE_SHADOWS ? new ShadowGenerator(SHADOW_MAP_SIZE, sun) : null;
if (shadowGen) {
  // Keep the light's own tight ortho box: auto-extends grows the frustum to
  // every caster on the map (measured 1.2 km wide here), which turns a 4096
  // map into 0.3 m/texel and makes local shadows vanish. The sun follows the
  // truck, so a 156 m box is all we need.
  sun.autoUpdateExtends = false;
  sun.autoCalcShadowZBounds = false;
  shadowGen.bias = 0.0012;
  shadowGen.normalBias = 0.03;
  shadowGen.setTransparencyShadow(true);
  if (IS_HIGH) {
    // High: 4096 PCF (soft contact) + a small blur; stable at the golden-hour
    // raking angle and more predictable than close-ESM on thin truck panels.
    shadowGen.usePercentageCloserFiltering = true;
    shadowGen.filteringQuality = ShadowGenerator.QUALITY_HIGH;
    shadowGen.darkness = 0.07;
  } else {
    shadowGen.usePercentageCloserFiltering = true;
    shadowGen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    shadowGen.darkness = 0.11;
  }
}

let ssaoPipeline: SSAO2RenderingPipeline | null = null;
// --- post-processing (Medium/High; Low stays direct as the old lowfx path) ---
// ACES tonemapping + exposure/contrast + vignette + FXAA via the default
// pipeline. SSAO2 is added on High only (radius/intensity tuned for the
// scale of this scene, ratio halved for performance).
if (!LOWFX) {
  const pipeline = new DefaultRenderingPipeline("defaultPipeline", true, scene, [camera]);
  pipeline.fxaaEnabled = true;
  const ip = pipeline.imageProcessing;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = 1.10;
  ip.contrast = 1.14;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = 0.42;
  ip.vignetteStretch = 0.85;
  if (USE_SSAO) {
    const ssao = new SSAO2RenderingPipeline("ssao2", scene, { ssaoRatio: 0.9, blurRatio: 1 }, [camera], false);
    ssaoPipeline = ssao;
    ssao.radius = 3.6;
    ssao.totalStrength = 2.4;
    ssao.samples = 24;
    ssao.maxZ = 200;
    ssao.minZAspect = 0.15;
    ssao.expensiveBlur = true;
    ssao.bilateralSamples = 16;
    ssao.bilateralSoften = 0.6;
    ssao.bilateralTolerance = 0.05;
  }
}

let started = false;
const lastInputSnapshot: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
let paused = false;
let cameraMode: "chase" | "cab" = "chase";
let autopilot = false;
let muted = profile.data.settings.muted;
let photoMode = false;
let menuAngle = 0;
let camYaw = 0;
let camPos = new Vector3(0, 8, -20);
let camOverride: { pos: Vector3; tgt: Vector3 } | null = null;
let truckRoadIndex = 0;
let havokEnabled = false;
let havokError = "";


// ---------------------------------------------------------------- lifecycle
init().catch((e) => console.error("[TTS] fatal", e));

async function init() {
  const havok = await initHavok(scene);
  havokEnabled = havok.enabled;
  havokError = havok.error ?? "";

  const world = new World(scene, havokEnabled);
  const hud = new Hud(world);
  const truck = new Truck(scene);
  // v6: the cabin is lit through emissive interior materials and the
  // windshield hint canvas instead of a fifth scene light (materials cap at
  // four simultaneous lights, so a cab point light was silently dropped).

  // spawn at the Hualien depot zone (first pickup)
  const spawnDepot = world.depots[0];
  truck.setPose(spawnDepot.zoneCenter.x, spawnDepot.zoneCenter.z, spawnDepot.yaw);
  truckRoadIndex = spawnDepot.sampleIndex;
  camYaw = truck.yaw;
  camPos = new Vector3(truck.x - Math.sin(camYaw) * 17, 9.2, truck.z - Math.cos(camYaw) * 17);

  const jobs = new Jobs(world, {
    onMessage: (m, kind) => hud.toast(m, kind === "warn" ? "warn" : kind === "good" ? "info" : "info"),
    onLoaded: () => { cargoDamagePct = 0; /* fresh cargo; toast already shown */ },
    onDelivered: (job) => {
      // profile money is the single source of truth; jobs.money was credited
      // with NET pay inside Jobs, mirror it + lifetime stats, then persist.
      profile.data.money = jobs.money;
      profile.data.lifetime.deliveries = job.deliveriesCompleted;
      profile.data.lifetime.totalEarningsNT += job.lastPayment;
      profile.data.lifetime.totalDistanceKm += job.distanceKmShown;
      syncVehicleToProfile();
      profile.save();
      hud.refreshSettings(profile.data);
      hud.showSummary(job, jobs.money); pad.rumble(420, 0.55, 0.75);
    },
  });
  jobs.money = profile.data.money;
  jobs.state.deliveriesCompleted = profile.data.lifetime.deliveries;
  const pad = new GamepadReader();
  pad.onConnect = (id) => { hud.toast(`🎮 控制器已連接：${id.slice(0, 60)}`); hud.setPadStatus(`🎮 ${id.slice(0, 70)}`); };
  pad.onDisconnect = (id) => { hud.toast(`🎮 控制器已斷線：${id.slice(0, 50)}`, "warn"); hud.setPadStatus("🎮 控制器已斷線 — 按任意鍵盤或重新連接"); };
  let padState: PadState | null = null;
  let wasHit = false;

  // ---------------------------------------------------------- Phase-1 sim state
  // Tunables: SIM_CONFIG in sim.ts. Money lives in the profile (jobs.money
  // is kept in sync); vehicle state mirrors profile.data.vehicle and is
  // written back on every explicit save (delivery/purchase/settings/hide).
  let fuelLitres = profile.data.vehicle.fuelLitres;
  let truckDamagePct = profile.data.vehicle.truckDamagePct;
  let fatiguePct = profile.data.vehicle.fatiguePct;
  let cargoDamagePct = 0;
  let jobFinesNT = 0;
  let cashCarrierNT = 0; // fractional NT$ carried between service ticks (charges stay integer)
  let simTimeSec = 0;
  let damageCooldownSec = 0;
  let towTimerSec = 0;
  let lowFuelWarned = false;
  let restProgressSec = 0;
  let holdKind: "" | "fuel" | "repair" | "rest" = "";
  let holdStartMissing = 0;
  let holdCostNT = 0;
  let servicePromptCurrent = "";
  let serviceProgressCurrent = 0;
  let currentSpeedLimitKmh: number | null = null;
  let lastFineInfo: { cameraId: string; limitKmh: number; speedKmh: number; fineNT: number; simTimeSec: number } | null = null;
  const trapTracker = new SpeedTrapTracker();

  function syncVehicleToProfile() {
    profile.data.vehicle.fuelLitres = fuelLitres;
    profile.data.vehicle.truckDamagePct = truckDamagePct;
    profile.data.vehicle.fatiguePct = fatiguePct;
  }
  function setMoneyNT(v: number) {
    profile.data.money = Math.round(v);
    jobs.money = profile.data.money;
  }
  /** Deduct a (possibly fractional) NT$ amount, keeping the balance integer. */
  function spendNT(amount: number): number {
    if (amount <= 0) return 0;
    cashCarrierNT += amount;
    const whole = Math.floor(cashCarrierNT + 1e-9);
    if (whole <= 0) return 0;
    cashCarrierNT -= whole;
    setMoneyNT(profile.data.money - whole);
    return whole;
  }
  function applySimReset() {
    fuelLitres = profile.data.vehicle.fuelLitres;
    truckDamagePct = profile.data.vehicle.truckDamagePct;
    fatiguePct = profile.data.vehicle.fatiguePct;
    cargoDamagePct = 0; jobFinesNT = 0; cashCarrierNT = 0;
    restProgressSec = 0; holdKind = ""; holdCostNT = 0; lowFuelWarned = false; lastFineInfo = null;
    trapTracker.reset();
  }
  function isLoadedNow(): boolean { return jobs.getState().phase === "toDeliver"; }
  function simSnapshotForJob() { return { cargoDamagePct, fatiguePct, jobFinesNT }; }
  function simStateValues() {
    return {
      fuelLitres, truckDamagePct, cargoDamagePct, fatiguePct, jobFinesNT,
      accruedPenaltyNT: jobs.accruedPenaltyNT(simSnapshotForJob()),
      money: profile.data.money,
    };
  }
  function currentServicePoint() {
    let best: (typeof world.servicePoints)[number] | null = null; let bestD = Infinity;
    for (const sp of world.servicePoints) {
      const dx = sp.x - truck.x, dz = sp.z - truck.z;
      const d = Math.hypot(dx, dz);
      if (d <= sp.radiusM && d < bestD) { best = sp; bestD = d; }
    }
    return best;
  }
  function serviceDesiredKind(sp: ReturnType<typeof currentServicePoint>): "" | "fuel" | "repair" | "rest" {
    if (!sp) return "";
    if (sp.kind === "fuel") return fuelLitres < SIM_CONFIG.tankCapacityLitres - 0.05 ? "fuel" : "";
    if (truckDamagePct > 0.05) return "repair";
    if (fuelLitres < SIM_CONFIG.tankCapacityLitres - 0.05) return "fuel";
    if (fatiguePct > 0.05) return "rest";
    return "";
  }
  function serviceApplicableHere(): boolean {
    if (!started || Math.abs(truck.speed) >= 0.6) return false;
    return serviceDesiredKind(currentServicePoint()) !== "";
  }
  function doTow() {
    let dep = world.depots[0]; let bd = Infinity;
    for (const d of world.depots) {
      const dd = Math.hypot(d.zoneCenter.x - truck.x, d.zoneCenter.z - truck.z);
      if (dd < bd) { bd = dd; dep = d; }
    }
    setMoneyNT(profile.data.money - SIM_CONFIG.towFeeNT);
    fuelLitres = SIM_CONFIG.towFuelLitres;
    lowFuelWarned = false; towTimerSec = 0;
    truck.setPose(dep.zoneCenter.x, dep.zoneCenter.z, dep.yaw);
    truck.speed = 0;
    truckRoadIndex = dep.sampleIndex;
    snapChaseCamera();
    syncVehicleToProfile();
    profile.save();
    hud.toast(`⛽ 沒油了！拖車費 NT$ ${SIM_CONFIG.towFeeNT.toLocaleString()} — 送往 ${dep.nameZh} 補給 ${SIM_CONFIG.towFuelLitres}L`, "warn");
    pad.rumble(300, 0.6, 0.5);
  }
  function endHold(saveIt = true) {
    holdKind = ""; holdCostNT = 0; restProgressSec = 0;
    if (saveIt) { syncVehicleToProfile(); profile.save(); }
  }
  function stepServices(dt: number) {
    const sp = currentServicePoint();
    if (!sp || Math.abs(truck.speed) >= 0.6 || jobs.getState().phase === "summary") {
      if (holdKind !== "") endHold();
      return;
    }
    const desired = serviceDesiredKind(sp);
    const keyTxt = keyLabel(binds().interact);
    if (!desired) {
      servicePromptCurrent = sp.kind === "fuel"
        ? `⛽ 加油站 Fuel station — 油已滿 (${Math.round(fuelLitres)}L)`
        : `🔧 維修/休息站 Service point — 無需維修/加油，疲勞 ${Math.round(fatiguePct)}%`;
      if (holdKind !== "") endHold();
      return;
    }
    servicePromptCurrent = desired === "fuel"
      ? `⛽ 按住 ${keyTxt} 加油 NT$${SIM_CONFIG.fuelPriceNTperLitre}/L（${Math.round(fuelLitres)}L）— Hold to refuel`
      : desired === "repair"
        ? `🔧 按住 ${keyTxt} 維修 NT$${SIM_CONFIG.repairPriceNTperPct}/%（車損 ${truckDamagePct.toFixed(1)}%）— Hold to repair`
        : `😴 按住 ${keyTxt} 休息 ${SIM_CONFIG.restDurationSec} 秒（疲勞 ${Math.round(fatiguePct)}%）— Hold to rest`;
    if (!interactHeldNow()) {
      if (desired === "rest" && restProgressSec > 0) {
        restProgressSec = Math.max(0, restProgressSec - dt * 2);
        serviceProgressCurrent = restProgressSec / SIM_CONFIG.restDurationSec;
      }
      if (holdKind !== "") endHold();
      return;
    }
    if (holdKind !== desired) {
      holdKind = desired; holdCostNT = 0;
      holdStartMissing = desired === "fuel" ? SIM_CONFIG.tankCapacityLitres - fuelLitres
        : desired === "repair" ? truckDamagePct : SIM_CONFIG.restDurationSec;
      if (desired !== "rest") restProgressSec = 0;
    }
    if (desired === "fuel") {
      let add = Math.min(SIM_CONFIG.refuelRateLitresPerSec * dt, SIM_CONFIG.tankCapacityLitres - fuelLitres);
      let cost = add * SIM_CONFIG.fuelPriceNTperLitre;
      const affordableNT = profile.data.money + cashCarrierNT;
      if (cost > affordableNT) { add = Math.max(0, affordableNT / SIM_CONFIG.fuelPriceNTperLitre); cost = add * SIM_CONFIG.fuelPriceNTperLitre; }
      if (add > 0.0001) { fuelLitres += add; holdCostNT += spendNT(cost); }
      serviceProgressCurrent = holdStartMissing > 0.01
        ? Math.max(0, Math.min(1, (holdStartMissing - (SIM_CONFIG.tankCapacityLitres - fuelLitres)) / holdStartMissing)) : 1;
      servicePromptCurrent = add > 0.0001
        ? `⛽ 加油中 Refuelling… ${Math.round(fuelLitres)}L（本段 -NT$ ${holdCostNT.toLocaleString()}）`
        : `⛽ 錢不足無法加油 Insufficient NT$ for fuel`;
      if (SIM_CONFIG.tankCapacityLitres - fuelLitres < 0.05) {
        hud.toast(`⛽ 加滿油 ${Math.round(fuelLitres)}L（-NT$ ${holdCostNT.toLocaleString()}）`, "good");
        endHold();
      }
    } else if (desired === "repair") {
      let fix = Math.min(SIM_CONFIG.repairRatePctPerSec * dt, truckDamagePct);
      let cost = fix * SIM_CONFIG.repairPriceNTperPct;
      const affordableNT = profile.data.money + cashCarrierNT;
      if (cost > affordableNT) { fix = Math.max(0, affordableNT / SIM_CONFIG.repairPriceNTperPct); cost = fix * SIM_CONFIG.repairPriceNTperPct; }
      if (fix > 0.0001) { truckDamagePct -= fix; holdCostNT += spendNT(cost); }
      serviceProgressCurrent = holdStartMissing > 0.01
        ? Math.max(0, Math.min(1, (holdStartMissing - truckDamagePct) / holdStartMissing)) : 1;
      servicePromptCurrent = fix > 0.0001
        ? `🔧 維修中 Repairing… 車損 ${truckDamagePct.toFixed(1)}%（本段 -NT$ ${holdCostNT.toLocaleString()}）`
        : `🔧 錢不足無法維修 Insufficient NT$ for repair`;
      if (truckDamagePct <= 0.05) {
        truckDamagePct = 0;
        hud.toast(`🔧 維修完成！車損歸零（-NT$ ${holdCostNT.toLocaleString()}）`, "good");
        endHold();
      }
    } else {
      restProgressSec += dt;
      serviceProgressCurrent = Math.min(1, restProgressSec / SIM_CONFIG.restDurationSec);
      servicePromptCurrent = `😴 休息中 Resting… ${Math.round(serviceProgressCurrent * 100)}%（放開中斷）`;
      if (restProgressSec >= SIM_CONFIG.restDurationSec) {
        fatiguePct = 0;
        hud.toast("😴 休息完成 — 疲勞歸零 Rested", "good");
        endHold();
      }
    }
  }
  function stepSim(dt: number, input: DriveInput, teleNow: ReturnType<Truck["telemetry"]>) {
    simTimeSec += dt;
    damageCooldownSec -= dt;
    servicePromptCurrent = "";
    serviceProgressCurrent = 0;
    // collision damage from closing speed (1 s cooldown avoids scrape stacking)
    if (teleNow.hitSomething && damageCooldownSec <= 0) {
      const dmg = damageFromImpact(teleNow.impactKmh);
      if (dmg > 0) {
        truckDamagePct = clampPct(truckDamagePct + dmg);
        damageCooldownSec = 1;
        let extra = "";
        if (isLoadedNow()) {
          const cd = Math.min(12, dmg * 0.75);
          cargoDamagePct = clampPct(cargoDamagePct + cd);
          extra = ` · 貨損 +${cd.toFixed(1)}%`;
        }
        hud.toast(`💥 碰撞！車損 +${dmg.toFixed(1)}%（共 ${truckDamagePct.toFixed(0)}%）${extra}`, "warn");
      }
    }
    // fuel burn
    const loaded = isLoadedNow();
    if (fuelLitres > 0) {
      fuelLitres = Math.max(0, fuelLitres - fuelLitresPerSec({
        speedMps: truck.speed, throttle: input.throttle, rpm: teleNow.rpm, loaded,
      }) * dt);
    }
    const fuelPctNow = (fuelLitres / SIM_CONFIG.tankCapacityLitres) * 100;
    if (fuelPctNow < SIM_CONFIG.lowFuelPct && fuelLitres > 0 && !lowFuelWarned) {
      lowFuelWarned = true;
      hud.toast(`⛽ 低油警告！剩餘 ${Math.round(fuelLitres)}L — 請前往加油站`, "warn");
    }
    if (fuelPctNow >= SIM_CONFIG.lowFuelPct + 2) lowFuelWarned = false;
    // empty tank: coast to a stop, then tow (throttle is cut in the loop)
    if (fuelLitres <= 0 && Math.abs(truck.speed) < 0.3) {
      towTimerSec += dt;
      if (towTimerSec >= 1) doTow();
    } else towTimerSec = 0;
    // fatigue while driving (LOWFX test boots run the rate 2x faster)
    if (Math.abs(truck.speed) > 1 && jobs.getState().phase !== "summary") {
      fatiguePct = clampPct(fatiguePct + SIM_CONFIG.fatigueRatePctPerSec * (LOWFX ? 2 : 1) * dt);
    }
    // signed speed cameras
    currentSpeedLimitKmh = null;
    for (const cam of world.speedCameras) {
      const dx = truck.x - cam.x, dz = truck.z - cam.z;
      if (dx * dx + dz * dz <= cam.radiusM * cam.radiusM) { currentSpeedLimitKmh = cam.limitKmh; break; }
    }
    const fine = trapTracker.update(dt, world.speedCameras, truck.x, truck.z, Math.abs(truck.speed * 3.6), simTimeSec);
    if (fine) {
      jobFinesNT += fine.fineNT;
      lastFineInfo = { cameraId: fine.cameraId, limitKmh: fine.limitKmh, speedKmh: Math.round(fine.speedKmh), fineNT: fine.fineNT, simTimeSec: Math.round(simTimeSec * 10) / 10 };
      hud.toast(`📷 超速照相罰單！速限 ${fine.limitKmh} km/h · 時速 ${Math.round(fine.speedKmh)} — 罰款 NT$ ${fine.fineNT.toLocaleString()}（計入本趟）`, "warn");
      pad.rumble(220, 0.5, 0.5);
    }
    stepServices(dt);
    syncVehicleToProfile();
  }

  // ---------------------------------------------------------- settings / profile wiring
  const binds = (): Keybinds => profile.data.keybinds;
  function applyCameraMode(m: string) {
    cameraMode = m === "cab" ? "cab" : "chase";
    truck.setCabVisible(cameraMode !== "cab");
    if (cameraMode === "chase") snapChaseCamera();
  }
  function toggleCameraMode() {
    applyCameraMode(cameraMode === "chase" ? "cab" : "chase");
    hud.toast(cameraMode === "cab" ? "駕駛艙鏡頭 CAB" : "追逐鏡頭 CHASE CAM");
  }
  function updateLowfxNote() {
    const boot = QUALITY;
    const sel = profile.data.settings.quality;
    hud.setLowfxNote(sel !== boot
      ? `⚠ 畫質變更將在重新整理後套用（目前 ${qualityLabel(boot)} → 下次 ${qualityLabel(sel)}）— takes effect on reload`
      : `目前畫質 Preset: ${qualityLabel(boot)}${boot === "low" ? " (old lowfx path)" : boot === "high" ? " (PBR + SSAO + 4096 shadows)" : " (PBR + environment)"}.`);
  }
  function togglePhotoMode(v?: boolean) {
    if (!started && v !== false) return;
    photoMode = v ?? !photoMode;
    if (photoMode) { paused = false; hud.setPaused(false); hud.setCapturing(null); }
    hud.setPhotoMode(photoMode);
    hud.toast(photoMode ? "📸 照片模式 Photo mode — F / Esc 離開" : "照片模式結束 Photo mode off");
  }
  function snapshotPng() {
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
    } catch { hud.toast("截圖失敗 Snapshot failed", "warn"); }
  }
  function doResetProfile() {
    profile.reset();
    muted = profile.data.settings.muted;
    jobs.money = profile.data.money;
    jobs.state.deliveriesCompleted = 0;
    applySimReset();
    hud.setCapturing(null);
    applyCameraMode(profile.data.settings.defaultCamera);
    hud.setFps(null);
    hud.refreshSettings(profile.data);
    updateLowfxNote();
    hud.toast("檔案已重置 Profile reset — NT$ 5,000、滿油、無疲勞");
  }
  hud.handlers = {
    onVolume: (v) => { profile.data.settings.volume = Math.max(0, Math.min(1, v)); profile.save(); },
    onMuted: (m) => { muted = m; profile.data.settings.muted = m; profile.save(); hud.refreshSettings(profile.data); },
    onDefaultCamera: (m) => { profile.data.settings.defaultCamera = m === "cab" ? "cab" : "chase"; profile.save(); applyCameraMode(m); },
    onLowfx: (v) => {
      // legacy checkbox maps onto the new preset (Low = old lowfx path)
      profile.data.settings.lowfx = v;
      profile.data.settings.quality = v ? "low" : (profile.data.settings.quality === "low" ? "medium" : profile.data.settings.quality);
      profile.save(); updateLowfxNote(); hud.refreshSettings(profile.data);
    },
    onQuality: (q: Quality) => {
      profile.data.settings.quality = q;
      profile.data.settings.lowfx = q === "low";
      profile.save(); updateLowfxNote(); hud.refreshSettings(profile.data);
      hud.toast(`🖼 畫質設為 ${qualityLabel(q)} — 重新整理後套用 (reload to apply)`);
    },
    onShowFps: (v) => { profile.data.settings.showFps = v; profile.save(); if (!v) hud.setFps(null); },
    onResetProfile: () => doResetProfile(),
    onPhoto: () => togglePhotoMode(),
    onSnapshot: () => snapshotPng(),
    onCaptureStart: () => { /* capture state lives in Hud; keydown handler reads it */ },
  };
  hud.refreshSettings(profile.data);
  updateLowfxNote();

  hud.onNextJob = () => {
    if (jobs.getState().phase === "summary") {
      hud.hideSummary();
      jobs.acceptNextJob();
      cargoDamagePct = 0; jobFinesNT = 0; // per-job penalties reset for the new job
      hud.toast(`新工作：${jobs.getState().cargoZh} ${jobs.getState().from.nameZh} → ${jobs.getState().to.nameZh}`);
    }
  };

  // shadows: cast for most meshes except ground/road/ocean/zones/beacons/clouds/sky bits
  const noCast = (name: string) =>
    /ground|roadMesh|ocean|zone|beacon|cloudPuff|shore|road$|pad$|riceStrip|riceWater|skyDome|sunDisc|contactShadow|archShadow|PanelDecal|powerWires/i.test(name);
  for (const m of scene.meshes) {
    m.receiveShadows = true;
    if (!noCast(m.name) && m.isVisible) {
      try { shadowGen?.addShadowCaster(m); } catch (e) { /* non-mesh roots ignored */ }
    }
  }
  // instanced trees cast too (nice long shadows) — already included above unless name matched

  // -------------------------------------------------------------- input
  const keys = new Set<string>();
  window.addEventListener("keydown", (e) => {
    // keybind capture (from Settings) consumes the next key entirely:
    // Esc cancels, any other code becomes the new binding (stored as
    // KeyboardEvent.code). Test hooks / autopilot paths are unaffected.
    const cap = hud.getCapturing();
    if (cap) {
      e.preventDefault();
      if (e.code === "Escape") {
        hud.setCapturing(null);
        hud.toast("已取消改鍵 Binding cancelled");
      } else if (!e.repeat) {
        binds()[cap] = e.code;
        profile.save();
        hud.setCapturing(null);
        hud.refreshSettings(profile.data);
        hud.toast(`已綁定 ${cap} = ${keyLabel(e.code)} — Binding saved`);
      }
      return;
    }
    const b = binds();
    const gameKeys = [b.throttle, b.brake, b.steerLeft, b.steerRight, b.handbrake, "KeyW","KeyA","KeyS","KeyD","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"];
    if (gameKeys.includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    // photo mode exit takes precedence over pause (Esc/F)
    if (photoMode && (e.code === b.photo || e.code === "Escape")) { togglePhotoMode(false); return; }
    if (e.code === b.photo && started) { togglePhotoMode(true); return; }
    if (e.code === b.camera && started) toggleCameraMode();
    if ((e.code === b.pause || e.code === "Escape") && started && jobs.getState().phase !== "summary") {
      paused = !paused;
      if (paused) hud.refreshSettings(profile.data);
      hud.setPaused(paused);
    }
    if (e.code === b.mute) {
      muted = !muted; profile.data.settings.muted = muted; profile.save();
      hud.refreshSettings(profile.data);
      hud.toast(muted ? "引擎聲關閉" : "引擎聲開啟");
    }
    if (e.code === b.interact || e.code === "Enter") {
      if (!started) startGame();
      else if (jobs.getState().phase === "summary") hud.onNextJob?.();
      else if (!serviceApplicableHere()) jobs.interact(truck.x, truck.z, truck.speed);
      // else: at a service point — holding the key runs fuel/repair/rest in stepServices
    }
    if (e.code === b.reset && started) resetTruckToRoad();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());

  function snapChaseCamera() {
    camYaw = truck.yaw;
    camPos.set(truck.x - Math.sin(camYaw) * 17, 9.2, truck.z - Math.cos(camYaw) * 17);
  }

  function gatherInput(): DriveInput {
    if (autopilot) return autopilotInput();
    const b = binds();
    const t = hud.touch;
    // bound primary keys + permanent arrow-key alternates (arrows always work)
    const left = keys.has(b.steerLeft) || keys.has("ArrowLeft") || t.left;
    const right = keys.has(b.steerRight) || keys.has("ArrowRight") || t.right;
    const kbSteer = (left ? 1 : 0) + (right ? -1 : 0);
    const kbThrottle = (keys.has(b.throttle) || keys.has("ArrowUp") || t.up) ? 1 : 0;
    const kbBrake = (keys.has(b.brake) || keys.has("ArrowDown") || t.down) ? 1 : 0;
    const ps = padState;
    return {
      // keyboard works at the same time as the pad; take the stronger demand
      throttle: Math.max(kbThrottle, ps?.throttle ?? 0),
      brake: Math.max(kbBrake, ps?.brake ?? 0),
      steer: kbSteer !== 0 ? kbSteer : (ps?.steer ?? 0),
      handbrake: keys.has(b.handbrake) || t.handbrake || (ps?.handbrake ?? false),
    };
  }

  /** Interact held down (bound key / Enter / pad A held) — hold-to-service. */
  function interactHeldNow(): boolean {
    return keys.has(binds().interact) || keys.has("Enter") || !!(padState?.interactHeld);
  }

  /** Edge-triggered pad/keyboard actions: camera, pause, reset, interact. */
  function handleEdgeActions() {
    const ps = padState;
    const doInteract = () => {
      if (!started) { startInteract(); return; }
      const job = jobs.getState();
      if (job.phase === "summary") { hud.onNextJob?.(); return; }
      if (!serviceApplicableHere() && jobs.interact(truck.x, truck.z, truck.speed)) {
        hud.toast(jobs.getState().phase === "toPickup" ? "裝貨中… Loading" : "卸貨中… Unloading");
      }
    };
    const doCamera = () => { if (started) toggleCameraMode(); };
    const doPause = () => {
      if (!started || jobs.getState().phase === "summary") return;
      if (photoMode) { togglePhotoMode(false); return; }
      paused = !paused;
      if (paused) hud.refreshSettings(profile.data);
      hud.setPaused(paused);
    };
    if (ps?.interact) doInteract();
    if (ps?.camera) doCamera();
    if (ps?.pause) doPause();
    if (ps?.reset) resetTruckToRoad();
    return { doInteract, doCamera, doPause };
  }

  let startInteract = () => { startGame(); };
  function resetTruckToRoad() {
    const near = world.nearestIndex(truck.x, truck.z, truckRoadIndex);
    const s = world.sampleAtFloat(near.index);
    const x = s.pos.x - s.perp.x * 3.6, z = s.pos.z - s.perp.z * 3.6;
    truck.setPose(x, z, s.yaw);
    truck.speed = 0;
    truckRoadIndex = near.index;
    snapChaseCamera();
    hud.toast("🚛 已重置到馬路上 Reset to road");
  }

  function autopilotInput(): DriveInput {
    const zero: DriveInput = { throttle: 0, brake: 1, steer: 0, handbrake: false };
    const job = jobs.getState();
    if (!started || paused || job.phase === "summary") return zero;
    const target = job.phase === "toPickup" || job.phase === "loading" ? job.from : job.to;
    const dxZ = target.zoneCenter.x - truck.x, dzZ = target.zoneCenter.z - truck.z;
    const distZone = Math.hypot(dxZ, dzZ);
    // loading / unloading: just hold still
    if (distZone < 10 && Math.abs(truck.speed) < 1.4) return { throttle: 0, brake: 1, steer: 0, handbrake: true }; // well inside the 12.5 m job zone
    let tx: number, tz: number, desiredSpeed: number;
    if (distZone < 80) {
      tx = target.zoneCenter.x; tz = target.zoneCenter.z;
      desiredSpeed = clamp((distZone - 5) * 0.2, 1.8, 9); // creep into the zone, then hold-still branch brakes to a stop inside
    } else {
      // pure-pursuit lookahead ~10 m + 1.4 s of travel (samples are ~2.1 m apart) — long enough to be smooth, short enough not to cut corners across the grass
      const look = Math.max(6, Math.round((10 + Math.abs(truck.speed) * 1.4) / 2.11));
      const s = world.sampleAtFloat(truckRoadIndex + look);
      tx = s.pos.x - s.perp.x * 3.6;
      tz = s.pos.z - s.perp.z * 3.6;
      // slow for bends ahead
      const sAhead = world.sampleAtFloat(truckRoadIndex + look + 40);
      const bend = Math.abs(wrapAngle(sAhead.yaw - s.yaw));
      desiredSpeed = bend > 0.5 ? 10.5 : 17;
    }
    const desiredYaw = Math.atan2(tx - truck.x, tz - truck.z);
    const diff = wrapAngle(desiredYaw - truck.yaw);
    // Autopilot works in yaw space (diff>0 = need yaw increase), but the
    // truck layer maps DriveInput.steer +1 (player left) to a yaw DECREASE
    // (Babylon LH: yaw+ is screen-right — see Truck.update), so negate.
    const steer = clamp(-diff / 0.42, -1, 1);
    let throttle = 0, brake = 0;
    if (truck.speed < desiredSpeed - 0.4) throttle = 1;
    else if (truck.speed > desiredSpeed + 1.2) brake = 1;
    if (distZone < 22 && truck.speed > 2.5) brake = 1;
    return { throttle, brake, steer, handbrake: false };
  }

  // -------------------------------------------------------------- audio
  let audioCtx: AudioContext | null = null;
  let engineOsc: OscillatorNode | null = null;
  let engineOsc2: OscillatorNode | null = null;
  let engineGain: GainNode | null = null;
  function initAudio() {
    try {
      audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const filter = audioCtx.createBiquadFilter();
      filter.type = "lowpass"; filter.frequency.value = 420;
      engineGain = audioCtx.createGain(); engineGain.gain.value = 0;
      engineOsc = audioCtx.createOscillator(); engineOsc.type = "sawtooth"; engineOsc.frequency.value = 55;
      engineOsc2 = audioCtx.createOscillator(); engineOsc2.type = "square"; engineOsc2.frequency.value = 28;
      const g2 = audioCtx.createGain(); g2.gain.value = 0.5;
      engineOsc.connect(filter); engineOsc2.connect(g2); g2.connect(filter);
      filter.connect(engineGain); engineGain.connect(audioCtx.destination);
      engineOsc.start(); engineOsc2.start();
      const hornOsc = audioCtx.createOscillator(); hornOsc.type = "square"; hornOsc.frequency.value = 392;
      const hornOscB = audioCtx.createOscillator(); hornOscB.type = "square"; hornOscB.frequency.value = 494;
      hornGain = audioCtx.createGain(); hornGain.gain.value = 0;
      hornOsc.connect(hornGain); hornOscB.connect(hornGain); hornGain.connect(audioCtx.destination);
      hornOsc.start(); hornOscB.start();
    } catch (e) { audioCtx = null; }
  }
  let hornGain: GainNode | null = null;
  function updateAudio(rpm: number, throttle: number, horn = false) {
    if (!audioCtx || !engineOsc || !engineGain) return;
    const f = 42 + (rpm / 2200) * 95;
    engineOsc.frequency.setTargetAtTime(f, audioCtx.currentTime, 0.08);
    engineOsc2?.frequency.setTargetAtTime(f / 2, audioCtx.currentTime, 0.08);
    const vol = profile.data.settings.volume;
    engineGain.gain.setTargetAtTime(muted || !started || paused ? 0 : (0.035 + throttle * 0.05) * vol, audioCtx.currentTime, 0.1);
    if (hornGain && audioCtx) hornGain.gain.setTargetAtTime(horn && !muted && started ? 0.12 * vol : 0, audioCtx.currentTime, 0.03);
  }

  // -------------------------------------------------------------- start
  function startGame() {
    if (started) return;
    started = true;
    hud.hideStart();
    initAudio();
    if (audioCtx?.state === "suspended") void audioCtx.resume();
    hud.toast(`歡迎來到東部海岸公路！先在${jobs.getState().from.nameZh}裝貨，再送往${jobs.getState().to.nameZh}`, "info");
  }
  hud.onStart = startGame;
  if (params.get("start") === "1" || params.get("autopilot") === "1") startGame();
  if (params.get("autopilot") === "1") autopilot = true;
  if (params.get("cam")) { cameraMode = params.get("cam") === "cab" ? "cab" : "chase"; truck.setCabVisible(cameraMode !== "cab"); }
  else if (profile.data.settings.defaultCamera === "cab") { cameraMode = "cab"; truck.setCabVisible(false); }

  const depotParam = params.get("depot");
  if (depotParam) teleportToDepot(depotParam);

  function teleportToDepot(id: string) {
    const dep = world.depots.find((d) => d.id === id) ?? world.depots[0];
    truck.setPose(dep.zoneCenter.x, dep.zoneCenter.z, dep.yaw);
    truck.speed = 0;
    truckRoadIndex = dep.sampleIndex;
    snapChaseCamera();
  }
  function teleportToService(id: string) {
    const sp = world.servicePoints.find((s) => s.id === id) ?? world.servicePoints[0];
    if (!sp) return;
    truck.setPose(sp.x, sp.z, sp.yaw);
    truck.speed = 0;
    snapChaseCamera();
  }
  function teleportToSpeedCamera(id: string) {
    const cam = world.speedCameras.find((c) => c.id === id) ?? world.speedCameras[0];
    if (!cam) return;
    const s = world.sampleAtFloat(cam.sampleIndex);
    truck.setPose(s.pos.x - s.perp.x * 3.6, s.pos.z - s.perp.z * 3.6, s.yaw);
    truck.speed = 0;
    truckRoadIndex = cam.sampleIndex;
    snapChaseCamera();
  }
  function teleportNearDepot(id: string, metresBefore = 70) {
    const dep = world.depots.find((d) => d.id === id) ?? world.depots[0];
    const spacing = world.totalLength / world.samples.length;
    const backSamples = Math.round(metresBefore / spacing);
    const s = world.sampleAtFloat(dep.sampleIndex - backSamples);
    const x = s.pos.x - s.perp.x * 3.6, z = s.pos.z - s.perp.z * 3.6;
    truck.setPose(x, z, s.yaw);
    truck.speed = 0;
    truckRoadIndex = world.wrapIdx(dep.sampleIndex - backSamples);
    snapChaseCamera();
  }

  // -------------------------------------------------------------- main loop
  let fpsFrames = 0; let fpsTimer = 0; let fpsAvg = 0;
  let lastDrawCalls = 0;
  engine.runRenderLoop(() => {
    const rawDt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    const dt = paused ? 0 : rawDt;
    padState = pad.poll(Math.max(rawDt, 0.001));
    handleEdgeActions();
    let tele = truck.telemetry();

    if (dt > 0) {
      // road context for current tractor position
      const near = world.nearestIndex(truck.x, truck.z, truckRoadIndex);
      truckRoadIndex = near.index;
      const onPad = world.depots.some((d) => {
        const dx = d.zoneCenter.x - truck.x, dz = d.zoneCenter.z - truck.z;
        return dx * dx + dz * dz < 30 * 30;
      });
      const offroad = Math.abs(near.lateral) > world.roadHalfWidth + 1.4 && !onPad;
      const tangent = world.tangents[near.index];
      const fwdDot = Math.sin(truck.yaw) * tangent.x + Math.cos(truck.yaw) * tangent.z;
      const wrongWay = truck.speed > 2 && fwdDot < -0.35 && !onPad;

      const jobPhase = jobs.getState().phase;
      let input = gatherInput();
      if (!started || jobPhase === "summary") input = { throttle: 0, brake: 1, steer: 0, handbrake: started };
      if (started && fuelLitres <= 0) input = { ...input, throttle: 0 }; // empty tank: no acceleration
      lastInputSnapshot.throttle = input.throttle;
      lastInputSnapshot.brake = input.brake;
      lastInputSnapshot.steer = input.steer;
      lastInputSnapshot.handbrake = input.handbrake;
      if (started) {
        const colliders = [...world.colliders];
        for (const car of world.traffic) colliders.push({ x: car.pos.x, z: car.pos.z, r: 2.7, label: "traffic" });
        const sub = 2;
        const h = dt / sub;
        for (let i = 0; i < sub; i++) {
          truck.update(h, input, {
            offroad, wrongWay, colliders, cones: world.cones,
            onKnockCone: (c, fx, fz) => world.knockCone(c, fx, fz),
          });
        }
        const delivered = jobs.update(dt, truck.x, truck.z, truck.speed, simSnapshotForJob());
        void delivered;
        truck.setBrakeGlow(input.brake);
        truck.setIndicator(input.steer);
        stepSim(dt, input, truck.telemetry());
      }
      world.update(dt, new Vector3(truck.x, 0, truck.z), truck.speed, truck.yaw);
      tele = truck.telemetry();
      tele.offroad = offroad;
      tele.wrongWay = wrongWay;
      if (tele.hitSomething && !wasHit) pad.rumble(260, 0.8, 0.4);
      wasHit = tele.hitSomething;
      updateAudio(tele.rpm, input.throttle, !!(padState?.horn || keys.has(binds().horn)));
    }

    updateCamera(dt);
    updateHud(tele);
    // FPS counter (Settings toggle): current engine FPS + 0.5 s average
    fpsFrames++; fpsTimer += rawDt;
    if (fpsTimer >= 0.5) {
      fpsAvg = Math.round(fpsFrames / fpsTimer); fpsFrames = 0; fpsTimer = 0;
      hud.setFps(profile.data.settings.showFps ? `FPS ${Math.round(engine.getFps())} · avg ${fpsAvg}` : null);
    }
    (engine as any)._drawCalls?.fetchNewFrame?.();
    scene.render();
    lastDrawCalls = Math.round((engine as any)._drawCalls?.current ?? 0);
  });

  function updateCamera(dt: number) {
    if (camOverride) {
      camera.position.copyFrom(camOverride.pos);
      camera.setTarget(camOverride.tgt);
      return;
    }
    if (!started) {
      menuAngle += dt * 0.12;
      const cx = truck.x + Math.cos(menuAngle) * 30;
      const cz = truck.z + Math.sin(menuAngle) * 30;
      camera.position.set(cx, 11, cz);
      camera.setTarget(new Vector3(truck.x, 2.5, truck.z));
      return;
    }
    if (cameraMode === "cab") {
      // True Taiwan LHD driver eye: local -X (LHD_DRIVER_LOCAL_X = -0.62) is vehicle LEFT.
      const fwd = worldForwardFromYaw(truck.yaw);
      const right = worldRightFromYaw(truck.yaw);
      const eye = new Vector3(
        truck.x + fwd.x * 3.15 + right.x * LHD_DRIVER_LOCAL_X,
        3.14,
        truck.z + fwd.z * 3.15 + right.z * LHD_DRIVER_LOCAL_X,
      );
      camera.position.copyFrom(eye);
      camera.setTarget(new Vector3(eye.x + fwd.x * 30, 2.55, eye.z + fwd.z * 30));
      return;
    }
    // chase
    camYaw += wrapAngle(truck.yaw - camYaw) * Math.min(1, dt * 3.2 + (dt === 0 ? 1 : 0));
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const desired = new Vector3(truck.x - fx * 17, 9.2, truck.z - fz * 17);
    const k = dt === 0 ? 0 : 1 - Math.exp(-dt * 5);
    camPos.addInPlace(desired.subtract(camPos).scaleInPlace(k));
    camera.position.copyFrom(camPos);
    if (teleRef.offroad && Math.abs(teleRef.speed) > 2) {
      camera.position.y += Math.sin(performance.now() / 55) * 0.06;
    }
    camera.setTarget(new Vector3(truck.x + Math.sin(truck.yaw) * 5, 2.2, truck.z + Math.cos(truck.yaw) * 5));
  }

  // sun shadow frustum follows the truck for crisp local shadows (low golden-hour angle)
  let teleRef = truck.telemetry();
  scene.onBeforeRenderObservable.add(() => {
    sun.position.set(truck.x + (IS_LOW ? 190 : 210), IS_LOW ? 95 : 78, truck.z + (IS_LOW ? -55 : -62));
    sun.setDirectionToTarget(new Vector3(truck.x, 0, truck.z));
  });

  function updateHud(tele: ReturnType<Truck["telemetry"]>) {
    teleRef = tele;
    const job = jobs.getState();
    const target = job.phase === "toDeliver" || job.phase === "unloading" ? job.to : job.from;
    const dx = target.zoneCenter.x - truck.x, dz = target.zoneCenter.z - truck.z;
    const distM = Math.hypot(dx, dz);
    const stopped = Math.abs(truck.speed) < 0.6;
    const inZoneNow = jobs.inZone(target, truck.x, truck.z);
    let prompt = "";
    if (started && job.phase !== "summary") {
      if (inZoneNow && !stopped) prompt = job.phase === "toPickup" ? "🅿 慢下來並停在綠色區內裝貨 — Stop in the zone" : "🅿 慢下來並停在卸貨區內 — Stop in the delivery zone";
      else if (inZoneNow && stopped && job.zoneTimer > 0) prompt = job.phase === "toPickup" ? "裝貨中… Loading — stay stopped" : "卸貨中… Unloading — stay stopped";
      else if (distM < 45) prompt = job.phase === "toPickup" ? "裝貨區就在前方 ▸ Depot ahead" : "卸貨區就在前方 ▸ Delivery ahead";
    }
    if (servicePromptCurrent) prompt = servicePromptCurrent;
    else if (currentSpeedLimitKmh && Math.abs(truck.speed * 3.6) > currentSpeedLimitKmh) {
      prompt = `📷 測速照相！速限 ${currentSpeedLimitKmh} km/h — 時速 ${Math.round(Math.abs(truck.speed * 3.6))}（超速將罰款）`;
    }
    hud.update({
      speedKmh: tele.speedKmh, gear: tele.gear, rpm: tele.rpm,
      fuelLitres, fuelCapacityLitres: SIM_CONFIG.tankCapacityLitres,
      truckDamagePct, fatiguePct, cargoDamagePct,
      money: jobs.money, job,
      targetX: target.zoneCenter.x, targetZ: target.zoneCenter.z,
      truckX: truck.x, truckZ: truck.z, truckYaw: truck.yaw,
      distanceKmShown: distM * DISTANCE_SCALE_KM,
      offroad: tele.offroad, wrongWay: tele.wrongWay, hit: tele.hitSomething,
      loadingProgress: serviceProgressCurrent > 0 ? serviceProgressCurrent : job.zoneTimer > 0 ? clamp(job.zoneTimer / 1.4, 0, 1) : 0,
      prompt, cameraMode,
    });
  }

  window.addEventListener("resize", () => engine.resize());
  // persist profile on tab hide / unload (settings & purchases save immediately;
  // this catches money/state changes that happened since the last explicit save)
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") profile.save(); });
  window.addEventListener("beforeunload", () => profile.save());

  // -------------------------------------------------------------- test hooks (documented in README)
  (window as any).__tts = {
    version: 1,
    havokEnabled,
    havokError,
    start: () => startGame(),
    setAutopilot: (v: boolean) => { autopilot = !!v; },
    isAutopilot: () => autopilot,
    setCamera: (m: string) => {
      cameraMode = m === "cab" ? "cab" : "chase";
      truck.setCabVisible(cameraMode !== "cab");
      if (cameraMode === "chase") snapChaseCamera();
    },
    teleportToDepot,
    teleportNearDepot,
    teleportToService,
    teleportToSpeedCamera,
    /** TEST-ONLY debug setter for the Phase-1 sim (not gameplay):
     *  debugSetSim({fuel, dmg, cargoDmg, fatigue, money, speedKmh}) sets
     *  truck.speed directly when speedKmh is given. Persists profile. */
    debugSetSim: (o: any) => {
      if (o && typeof o === "object") {
        if (typeof o.fuel === "number") fuelLitres = Math.max(0, Math.min(SIM_CONFIG.tankCapacityLitres, o.fuel));
        if (typeof o.dmg === "number") truckDamagePct = clampPct(o.dmg);
        if (typeof o.cargoDmg === "number") cargoDamagePct = clampPct(o.cargoDmg);
        if (typeof o.fatigue === "number") fatiguePct = clampPct(o.fatigue);
        if (typeof o.money === "number") setMoneyNT(o.money);
        if (typeof o.speedKmh === "number" && Number.isFinite(o.speedKmh)) truck.speed = o.speedKmh / 3.6;
        if (typeof o.speed === "number" && Number.isFinite(o.speed)) truck.speed = o.speed;
        syncVehicleToProfile();
        profile.save();
      }
      return simStateValues();
    },
    nextJob: () => hud.onNextJob?.(),
    resetTruckToRoad: () => resetTruckToRoad(),
    /** Documentation/verification hook: toggle the High-preset SSAO pipeline. */
    setSSAO: (v: boolean) => {
      if (!ssaoPipeline) return false;
      if (v) scene.postProcessRenderPipelineManager.attachCamerasToRenderPipeline("ssao2", camera);
      else scene.postProcessRenderPipelineManager.detachCamerasFromRenderPipeline("ssao2", camera);
      return true;
    },
    /** Documentation/verification hook: drive the brake-light glow without a key. */
    setBrakeGlow: (k: number) => truck.setBrakeGlow(k),
    snapCamera: () => snapChaseCamera(),
    setCamOverride: (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => {
      camOverride = { pos: new Vector3(px, py, pz), tgt: new Vector3(tx, ty, tz) };
    },
    clearCamOverride: () => { camOverride = null; },
    simulatePad: (partial: any) => pad.simulate(partial ?? null),
    padState: () => padState,
    setPaused: (v: boolean) => { paused = !!v; if (paused) hud.refreshSettings(profile.data); hud.setPaused(paused); },
    snapshot: () => snapshotPng(),
    togglePhotoMode: (v?: boolean) => togglePhotoMode(v),
    isPhotoMode: () => photoMode,
    resetProfile: () => doResetProfile(),
    saveProfile: () => profile.save(),
    state: () => {
      const job = jobs.getState();
      const near = world.nearestIndex(truck.x, truck.z, truckRoadIndex);
      return {
        started, paused, cameraMode, autopilot, havokEnabled, havokError,
        money: profile.data.money,
        truck: { x: truck.x, z: truck.z, yaw: truck.yaw, speed: truck.speed, speedKmh: truck.speed * 3.6, trailerX: truck.trailerX, trailerZ: truck.trailerZ, trailerYaw: truck.trailerYaw, jackknife: Math.abs(wrapAngle(truck.yaw - truck.trailerYaw)) },
        input: { throttle: lastInputSnapshot.throttle, brake: lastInputSnapshot.brake, steer: lastInputSnapshot.steer, handbrake: lastInputSnapshot.handbrake },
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
        pad: padState ? { connected: padState.connected, id: padState.id, mapping: padState.mapping, steer: padState.steer, throttle: padState.throttle, brake: padState.brake } : null,
        fps: Math.round(engine.getFps()),
        photoMode,
        profile: JSON.parse(JSON.stringify(profile.data)),
        // Phase-1 sim state
        fuelLitres, fuelPct: (fuelLitres / SIM_CONFIG.tankCapacityLitres) * 100,
        truckDamagePct, cargoDamagePct, fatiguePct, jobFinesNT,
        accruedPenaltyNT: jobs.accruedPenaltyNT(simSnapshotForJob()),
        speedLimitKmh: currentSpeedLimitKmh,
        lastFine: lastFineInfo,
        simConfig: SIM_CONFIG,
        servicePoints: world.servicePoints.map((s) => ({ id: s.id, labelZh: s.labelZh, kind: s.kind, depotId: s.depotId ?? null, x: s.x, z: s.z, radiusM: s.radiusM, yaw: s.yaw })),
        speedCameras: world.speedCameras.map((c) => ({ id: c.id, labelZh: c.labelZh, x: c.x, z: c.z, limitKmh: c.limitKmh, radiusM: c.radiusM, sampleIndex: c.sampleIndex })),
        meshes: scene.meshes.length,
        activeMeshes: scene.getActiveMeshes().length,
        materials: scene.materials.length,
        drawCalls: lastDrawCalls,
        quality: QUALITY,
        environment: USE_ENV,
      };
    },
    truck, jobs, world, scene, engine, camera,
  };
  console.log("[TTS] ready. Havok:", havokEnabled ? "enabled" : "UNAVAILABLE — " + havokError);
}

export { engine, scene };
