import {
  Engine, Scene, Vector3, Color3, Color4, FreeCamera, HemisphericLight, DirectionalLight,
  ShadowGenerator, DefaultRenderingPipeline, ImageProcessingConfiguration, DynamicTexture,
  MeshBuilder, StandardMaterial,
} from "@babylonjs/core";
import { initHavok } from "./havok";
import { World } from "./world";
import { Truck, clamp, wrapAngle, type DriveInput } from "./truck";
import { Jobs, DISTANCE_SCALE_KM } from "./jobs";
import { Hud } from "./hud";
import { GamepadReader, type PadState } from "./gamepad";

const params = new URLSearchParams(location.search);
const LOWFX = params.get("lowfx") === "1";
const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
const scene = new Scene(engine);
scene.clearColor = new Color4(0.55, 0.68, 0.8, 1);
scene.fogMode = Scene.FOGMODE_EXP2;
scene.fogDensity = 0.00045;
scene.fogColor = new Color3(0.82, 0.78, 0.66);

// --- sky dome: vertical canvas gradient (zenith -> warm golden horizon) ---
{
  const skyTex = new DynamicTexture("skyGradient", { width: 1024, height: 512 }, scene, true);
  const sx = skyTex.getContext() as CanvasRenderingContext2D;
  // canvas y is flipped when uploaded (sphere v runs bottom-to-top in texture space)
  const grad = sx.createLinearGradient(0, 512, 0, 0);
  grad.addColorStop(0, "#2e5f8a");
  grad.addColorStop(0.42, "#6fa3c8");
  grad.addColorStop(0.68, "#b9cdd3");
  grad.addColorStop(0.84, "#f2c98d");
  grad.addColorStop(0.92, "#e8a96b");
  grad.addColorStop(1, "#7d8b84");
  sx.fillStyle = grad;
  sx.fillRect(0, 0, 1024, 512);
  // soft warm glow patch low on the horizon (east)
  const glow = sx.createRadialGradient(760, 452, 8, 760, 452, 260);
  glow.addColorStop(0, "rgba(255,214,150,0.85)");
  glow.addColorStop(1, "rgba(255,214,150,0)");
  sx.fillStyle = glow;
  sx.fillRect(0, 0, 1024, 512);
  skyTex.update();
  const skyMat = new StandardMaterial("skyMat", scene);
  skyMat.diffuseTexture = skyTex;
  skyMat.emissiveColor = new Color3(1, 1, 1);
  skyMat.disableLighting = true;
  skyMat.backFaceCulling = false;
  skyMat.fogEnabled = false;
  const sky = MeshBuilder.CreateSphere("skyDome", { diameter: 2400, segments: 24 }, scene);
  sky.material = skyMat;
  sky.isPickable = false;
  if (LOWFX) sky.isVisible = false; // clearColor + fog carry the lowfx sky
  sky.alwaysSelectAsActiveMesh = true;
}

const camera = new FreeCamera("camera", new Vector3(0, 30, 40), scene);
camera.fov = 0.95;
camera.minZ = 0.3;
camera.maxZ = 2500;
camera.inputs.clear();

const hemi = new HemisphericLight("hemi", new Vector3(0.12, 1, 0.06), scene);
hemi.intensity = 0.85;
hemi.diffuse = new Color3(0.62, 0.72, 0.88);
hemi.groundColor = new Color3(0.42, 0.4, 0.3);

// golden-hour sun, low in the east (ocean side) so vehicle/depot shadows rake westward
const sun = new DirectionalLight("sun", new Vector3(-0.85, -0.42, 0.25), scene);
sun.diffuse = new Color3(1.0, 0.83, 0.6);
sun.specular = new Color3(1.0, 0.9, 0.75);
sun.intensity = 2.35;
sun.position.set(190, 95, -55);
sun.orthoLeft = -78; sun.orthoRight = 78; sun.orthoTop = 78; sun.orthoBottom = -78;
sun.shadowMinZ = 10; sun.shadowMaxZ = 600;
const shadowGen: ShadowGenerator | null = LOWFX ? null : new ShadowGenerator(2048, sun);
if (shadowGen) {
  shadowGen.useBlurExponentialShadowMap = true;
  shadowGen.blurKernel = 16;
  shadowGen.setTransparencyShadow(true);
  shadowGen.bias = 0.001;
  shadowGen.normalBias = 1.0;
}
if (LOWFX) { engine.setHardwareScalingLevel(2.2); sun.intensity = 2.3; }

// --- post-processing (full mode only; lowfx headless path stays direct) ---
// ACES tonemapping + exposure/contrast + vignette + FXAA via the default
// pipeline. SSAO is intentionally not enabled: at this scene scale it was
// not performant enough in SwiftShader/typical integrated GPUs, and the
// task gates it behind the lowfx path anyway.
if (!LOWFX) {
  const pipeline = new DefaultRenderingPipeline("defaultPipeline", true, scene, [camera]);
  pipeline.fxaaEnabled = true;
  const ip = pipeline.imageProcessing;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = 1.34;
  ip.contrast = 1.07;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = 0.42;
  ip.vignetteStretch = 0.85;
}

let started = false;
let paused = false;
let cameraMode: "chase" | "cab" = "chase";
let autopilot = false;
let muted = false;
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

  // spawn at the Hualien depot zone (first pickup)
  const spawnDepot = world.depots[0];
  truck.setPose(spawnDepot.zoneCenter.x, spawnDepot.zoneCenter.z, spawnDepot.yaw);
  truckRoadIndex = spawnDepot.sampleIndex;
  camYaw = truck.yaw;
  camPos = new Vector3(truck.x - Math.sin(camYaw) * 17, 9.2, truck.z - Math.cos(camYaw) * 17);

  const jobs = new Jobs(world, {
    onMessage: (m, kind) => hud.toast(m, kind === "warn" ? "warn" : kind === "good" ? "info" : "info"),
    onLoaded: () => { /* toast already shown */ },
    onDelivered: (job) => { hud.showSummary(job, jobs.money); pad.rumble(420, 0.55, 0.75); },
  });
  const pad = new GamepadReader();
  pad.onConnect = (id) => { hud.toast(`🎮 控制器已連接：${id.slice(0, 60)}`); hud.setPadStatus(`🎮 ${id.slice(0, 70)}`); };
  pad.onDisconnect = (id) => { hud.toast(`🎮 控制器已斷線：${id.slice(0, 50)}`, "warn"); hud.setPadStatus("🎮 控制器已斷線 — 按任意鍵盤或重新連接"); };
  let padState: PadState | null = null;
  let wasHit = false;

  hud.onNextJob = () => {
    if (jobs.getState().phase === "summary") {
      hud.hideSummary();
      jobs.acceptNextJob();
      hud.toast(`新工作：${jobs.getState().cargoZh} ${jobs.getState().from.nameZh} → ${jobs.getState().to.nameZh}`);
    }
  };

  // shadows: cast for most meshes except ground/road/ocean/zones/beacons/clouds/sky bits
  const noCast = (name: string) =>
    /ground|roadMesh|ocean|zone|beacon|cloudPuff|shore|road$|pad$|riceStrip|riceWater|skyDome|powerWires/i.test(name);
  for (const m of scene.meshes) {
    m.receiveShadows = true;
    if (!noCast(m.name) && m.isVisible) {
      try { shadowGen?.addShadowCaster(m); } catch (e) { /* non-mesh roots ignored */ }
    }
  }
  // instanced trees cast too (nice long shadows) — already included above unless name matched

  // -------------------------------------------------------------- input
  const keys = new Set<string>();
  const gameKeys = ["KeyW","KeyA","KeyS","KeyD","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"];
  window.addEventListener("keydown", (e) => {
    if (gameKeys.includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === "KeyC" && started) {
      cameraMode = cameraMode === "chase" ? "cab" : "chase";
      truck.setCabVisible(cameraMode !== "cab");
      hud.toast(cameraMode === "cab" ? "駕駛艙鏡頭 CAB" : "追逐鏡頭 CHASE CAM");
      if (cameraMode === "chase") snapChaseCamera();
    }
    if ((e.code === "KeyP" || e.code === "Escape") && started && jobs.getState().phase !== "summary") {
      paused = !paused;
      hud.setPaused(paused);
    }
    if (e.code === "KeyM") { muted = !muted; hud.toast(muted ? "引擎聲關閉" : "引擎聲開啟"); }
    if (e.code === "Enter" || e.code === "KeyE") {
      if (!started) startGame();
      else if (jobs.getState().phase === "summary") hud.onNextJob?.();
      else jobs.interact(truck.x, truck.z, truck.speed);
    }
    if (e.code === "KeyR" && started) resetTruckToRoad();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());

  function snapChaseCamera() {
    camYaw = truck.yaw;
    camPos.set(truck.x - Math.sin(camYaw) * 17, 9.2, truck.z - Math.cos(camYaw) * 17);
  }

  function gatherInput(): DriveInput {
    if (autopilot) return autopilotInput();
    const t = hud.touch;
    const left = keys.has("KeyA") || keys.has("ArrowLeft") || t.left;
    const right = keys.has("KeyD") || keys.has("ArrowRight") || t.right;
    const kbSteer = (left ? 1 : 0) + (right ? -1 : 0);
    const kbThrottle = (keys.has("KeyW") || keys.has("ArrowUp") || t.up) ? 1 : 0;
    const kbBrake = (keys.has("KeyS") || keys.has("ArrowDown") || t.down) ? 1 : 0;
    const ps = padState;
    return {
      // keyboard works at the same time as the pad; take the stronger demand
      throttle: Math.max(kbThrottle, ps?.throttle ?? 0),
      brake: Math.max(kbBrake, ps?.brake ?? 0),
      steer: kbSteer !== 0 ? kbSteer : (ps?.steer ?? 0),
      handbrake: keys.has("Space") || t.handbrake || (ps?.handbrake ?? false),
    };
  }

  /** Edge-triggered pad/keyboard actions: camera, pause, reset, interact. */
  function handleEdgeActions() {
    const ps = padState;
    const doInteract = () => {
      if (!started) { startInteract(); return; }
      const job = jobs.getState();
      if (job.phase === "summary") { hud.onNextJob?.(); return; }
      if (jobs.interact(truck.x, truck.z, truck.speed)) {
        hud.toast(jobs.getState().phase === "toPickup" ? "裝貨中… Loading" : "卸貨中… Unloading");
      }
    };
    const doCamera = () => {
      if (!started) return;
      cameraMode = cameraMode === "chase" ? "cab" : "chase";
      truck.setCabVisible(cameraMode !== "cab");
      hud.toast(cameraMode === "cab" ? "駕駛艙鏡頭 CAB" : "追逐鏡頭 CHASE CAM");
      if (cameraMode === "chase") snapChaseCamera();
    };
    const doPause = () => {
      if (!started || jobs.getState().phase === "summary") return;
      paused = !paused;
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
    const steer = clamp(diff / 0.42, -1, 1);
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
    engineGain.gain.setTargetAtTime(muted || !started || paused ? 0 : 0.035 + throttle * 0.05, audioCtx.currentTime, 0.1);
    if (hornGain && audioCtx) hornGain.gain.setTargetAtTime(horn && !muted && started ? 0.12 : 0, audioCtx.currentTime, 0.03);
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
  if (params.get("cam") === "cab") { cameraMode = "cab"; truck.setCabVisible(false); }

  const depotParam = params.get("depot");
  if (depotParam) teleportToDepot(depotParam);

  function teleportToDepot(id: string) {
    const dep = world.depots.find((d) => d.id === id) ?? world.depots[0];
    truck.setPose(dep.zoneCenter.x, dep.zoneCenter.z, dep.yaw);
    truck.speed = 0;
    truckRoadIndex = dep.sampleIndex;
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
        const delivered = jobs.update(dt, truck.x, truck.z, truck.speed);
        void delivered;
      }
      world.update(dt, new Vector3(truck.x, 0, truck.z), truck.speed, truck.yaw);
      tele = truck.telemetry();
      tele.offroad = offroad;
      tele.wrongWay = wrongWay;
      if (tele.hitSomething && !wasHit) pad.rumble(260, 0.8, 0.4);
      wasHit = tele.hitSomething;
      updateAudio(tele.rpm, input.throttle, !!(padState?.horn || keys.has("KeyH")));
    }

    updateCamera(dt);
    updateHud(tele);
    scene.render();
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
      // LHD driver eye: local +X is the vehicle's left (steering wheel,
      // seat and dash cluster sit at x+0.62, z~3.1-3.8 in truck space)
      const fx = Math.sin(truck.yaw), fz = Math.cos(truck.yaw);
      const rx = Math.cos(truck.yaw), rz = -Math.sin(truck.yaw);
      const eye = new Vector3(
        truck.x + fx * 3.15 + rx * 0.62,
        3.14,
        truck.z + fz * 3.15 + rz * 0.62,
      );
      camera.position.copyFrom(eye);
      camera.setTarget(new Vector3(eye.x + fx * 30, 2.5, eye.z + fz * 30));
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
    sun.position.set(truck.x + 190, 95, truck.z - 55);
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
    hud.update({
      speedKmh: tele.speedKmh, gear: tele.gear, rpm: tele.rpm,
      money: jobs.money, job,
      targetX: target.zoneCenter.x, targetZ: target.zoneCenter.z,
      truckX: truck.x, truckZ: truck.z, truckYaw: truck.yaw,
      distanceKmShown: distM * DISTANCE_SCALE_KM,
      offroad: tele.offroad, wrongWay: tele.wrongWay, hit: tele.hitSomething,
      loadingProgress: job.zoneTimer > 0 ? clamp(job.zoneTimer / 1.4, 0, 1) : 0,
      prompt, cameraMode,
    });
  }

  window.addEventListener("resize", () => engine.resize());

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
    nextJob: () => hud.onNextJob?.(),
    resetTruckToRoad: () => resetTruckToRoad(),
    snapCamera: () => snapChaseCamera(),
    setCamOverride: (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => {
      camOverride = { pos: new Vector3(px, py, pz), tgt: new Vector3(tx, ty, tz) };
    },
    clearCamOverride: () => { camOverride = null; },
    simulatePad: (partial: any) => pad.simulate(partial ?? null),
    padState: () => padState,
    setPaused: (v: boolean) => { paused = !!v; hud.setPaused(paused); },
    state: () => {
      const job = jobs.getState();
      const near = world.nearestIndex(truck.x, truck.z, truckRoadIndex);
      return {
        started, paused, cameraMode, autopilot, havokEnabled, havokError,
        money: jobs.money,
        truck: { x: truck.x, z: truck.z, yaw: truck.yaw, speed: truck.speed, speedKmh: truck.speed * 3.6, trailerX: truck.trailerX, trailerZ: truck.trailerZ, trailerYaw: truck.trailerYaw, jackknife: Math.abs(wrapAngle(truck.yaw - truck.trailerYaw)) },
        road: { index: near.index, lateral: near.lateral, dist: near.dist, totalLength: world.totalLength },
        job: {
          phase: job.phase, cargoZh: job.cargoZh, cargoEn: job.cargoEn,
          from: job.from.id, fromZh: job.from.nameZh, to: job.to.id, toZh: job.to.nameZh,
          payment: job.payment, lastPayment: job.lastPayment, distanceM: job.distanceM,
          elapsed: job.elapsed, zoneTimer: job.zoneTimer, deliveriesCompleted: job.deliveriesCompleted,
          targetId: (job.phase === "toDeliver" ? job.to : job.from).id,
        },
        depots: world.depots.map((d) => ({ id: d.id, zh: d.nameZh, x: d.zoneCenter.x, z: d.zoneCenter.z })),
        conesKnocked: world.cones.filter((c) => c.knocked).length,
        pad: padState ? { connected: padState.connected, id: padState.id, mapping: padState.mapping, steer: padState.steer, throttle: padState.throttle, brake: padState.brake } : null,
        fps: Math.round(engine.getFps()),
        meshes: scene.meshes.length,
        activeMeshes: scene.getActiveMeshes().length,
      };
    },
    truck, jobs, world, scene, engine, camera,
  };
  console.log("[TTS] ready. Havok:", havokEnabled ? "enabled" : "UNAVAILABLE — " + havokError);
}

export { engine, scene };
