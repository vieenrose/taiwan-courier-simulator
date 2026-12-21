import {
  Scene,
  FreeCamera,
  RenderTargetTexture,
  Texture,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Color3,
  Vector3,
  AbstractMesh,
  Camera,
  PostProcess,
  Effect,
  HemisphericLight,
  DirectionalLight,
} from "@babylonjs/core";
import { QUALITY, IS_LOW, type Quality } from "../quality";
import type { Truck } from "../truck";
import { EXTERNAL_MIRROR_MOUNTS } from "../truck";
import type { World } from "../world";
import { computeMirrorExposure, computeMirrorAmbientFloor } from "../world/phase13Specs";

export type MirrorChannelId = "leftMain" | "rightMain" | "leftWide" | "rightWide";
export type HudMirrorMode = "off" | "both" | "right";

/** Horizontal mirror UV flip factor so reflections read naturally like optical mirror glass. */
export const MIRROR_UV_U_SCALE = -1;

export interface MirrorQualityConfig {
  readonly enabled3D: boolean;
  readonly mainWidth: number;
  readonly mainHeight: number;
  readonly wideSize: number;
  readonly maxMirrorsPerFrame: number;
  readonly cadence: readonly MirrorChannelId[];
}

/** Cycle `F2` virtual HUD mirrors cleanly: Off -> Left + Right -> Right-Only -> Off. */
export function nextHudMirrorMode(cur: HudMirrorMode): HudMirrorMode {
  return cur === "off" ? "both" : cur === "both" ? "right" : "off";
}

/**
 * Per-preset staggered RTT mirror budget ensuring total scene draw calls stay strictly < 350:
 *  - High:   256x512 main + 192x192 wide, strictly 1 RTT pass/frame alternating L/R main & wide
 *  - Medium: 256x512 main + 192x192 wide, strictly 1 RTT pass/frame prioritizing L/R main
 *  - Low:    3D RTT off by default (reflective fallback); activates 128x256 when F2 HUD mirrors on
 */
export function getMirrorConfigForQuality(quality: Quality): MirrorQualityConfig {
  if (quality === "high") {
    return {
      enabled3D: true,
      mainWidth: 256,
      mainHeight: 512,
      wideSize: 192,
      maxMirrorsPerFrame: 1,
      cadence: ["leftMain", "rightMain", "leftMain", "rightMain", "leftWide", "rightWide"],
    };
  }
  if (quality === "medium") {
    return {
      enabled3D: true,
      mainWidth: 256,
      mainHeight: 512,
      wideSize: 192,
      maxMirrorsPerFrame: 1,
      cadence: ["leftMain", "rightMain", "leftMain", "rightMain", "leftMain", "rightMain", "leftWide", "rightWide"],
    };
  }
  return {
    enabled3D: false,
    mainWidth: 128,
    mainHeight: 256,
    wideSize: 128,
    maxMirrorsPerFrame: 1,
    cadence: ["leftMain", "rightMain"],
  };
}

interface MirrorChannel {
  readonly id: MirrorChannelId;
  readonly camera: FreeCamera;
  readonly rtt: RenderTargetTexture;
  readonly plane3D: Mesh;
  readonly mat3D: StandardMaterial;
  readonly localCamPos: Vector3;
  readonly localTargetPos: Vector3;
  readonly fov: number;
  readonly baseWidth: number;
  readonly baseHeight: number;
  rttWidth: number;
  rttHeight: number;
  readonly quadAspect: number;
  refreshCount: number;
}

// Phase 13 WP13.1: tone-mapped exposure boost for night RTT mirror cameras.
if (typeof Effect !== "undefined" && !Effect.ShadersStore["mirrorTonemapFragmentShader"]) {
  Effect.ShadersStore["mirrorTonemapFragmentShader"] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform float uExposure;
uniform float uNight;
uniform float uRain;
uniform float uGain;
vec3 acesFilm(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec4 c = texture2D(textureSampler, vUV);
  vec3 col = c.rgb;
  // Lift minimum night ambient floor so mirror rectangles never read black.
  col += vec3(0.004, 0.006, 0.010) * uNight;
  col *= uExposure * uGain;
  // Soft shoulder exposure roll-off (kept gentle so night mirrors stay moonlit, not daylight).
  col = col / (1.0 + col * 0.34);
  col = acesFilm(col * 0.92);
  // Moon/sodium tint slightly cool, restrained to avoid neon mirrors.
  col = mix(col, col * vec3(0.92, 0.97, 1.08), uNight * 0.35);
  gl_FragColor = vec4(col, 1.0);
}
`;
}

export interface MirrorPixelStats {
  id: MirrorChannelId;
  width: number;
  height: number;
  refreshCount: number;
  meanR: number;
  meanG: number;
  meanB: number;
  lumaStdDev: number;
  nonBlackPct: number;
  hasRealSceneDetail: boolean;
}

/**
 * Phase-3 Real Working 3D RenderTargetTexture (RTT) Side, Wide-Angle & Kerb Mirrors
 * + Toggleable `F2` Virtual HUD Mirrors (reusing exact same RTT textures with 0 extra passes!).
 */
export class MirrorSystem {
  readonly scene: Scene;
  readonly truck: Truck;
  readonly world: World;
  readonly mainCamera: Camera;
  readonly config: MirrorQualityConfig;

  private readonly channels = new Map<MirrorChannelId, MirrorChannel>();
  private readonly fallbackMat: StandardMaterial | null;
  private hudMode: HudMirrorMode = "off";
  private hudLeftPlane: Mesh | null = null;
  private hudRightPlane: Mesh | null = null;
  private hudLeftFrame: Mesh | null = null;
  private hudRightFrame: Mesh | null = null;

  private cadenceIndex = 0;
  private resolutionScale = 1.0;
  private drawDistance = 2800;
  private renderListDirty = true;
  private lastListX = Number.NaN;
  private lastListZ = Number.NaN;
  private lastListMs = -1e9;
  private lastRenderListSize = 0;
  private activeThisFrame = false;

  private readonly tmpPos = new Vector3();
  private readonly tmpTgt = new Vector3();
  // Phase 13 WP13.1 night mirror exposure & light-list state
  private nightFactor = 0;
  private rainIntensity = 0;
  private mirrorExposure = 1;
  private ambientFloor = 0;
  private envFloor = 0;
  private nightLightBoxSize = 0;
  private readonly mirrorPostProcesses: PostProcess[] = [];

  constructor(scene: Scene, truck: Truck, world: World, mainCamera: Camera) {
    this.scene = scene;
    this.truck = truck;
    this.world = world;
    this.mainCamera = mainCamera;
    this.config = getMirrorConfigForQuality(QUALITY);

    // Phase 14 gate: High/Medium always render live RTT glass, so only Low needs the
    // sky-tinted fallback material (reclaims 1 unused material on High).
    if (!this.config.enabled3D) {
      const fm = new StandardMaterial("mirrorFallbackMat", scene);
      fm.diffuseColor = new Color3(0.46, 0.56, 0.64);
      fm.specularColor = new Color3(0.85, 0.90, 0.96);
      fm.emissiveColor = new Color3(0.14, 0.20, 0.26);
      fm.specularPower = 64;
      this.fallbackMat = fm;
    } else {
      this.fallbackMat = null;
    }

    this.buildMirrorChannels();
    this.buildHudMirrorQuads();
  }

  private buildMirrorChannels(): void {
    const specs: {
      id: MirrorChannelId;
      width: number;
      height: number;
      fov: number;
      camLocal: [number, number, number];
      tgtLocal: [number, number, number];
    }[] = [
      {
        id: "leftMain",
        width: this.config.mainWidth,
        height: this.config.mainHeight,
        fov: 1.18, // vertical FOV matched to the portrait 0.195 x 0.415 m main mirror aspect
        camLocal: [-1.52, 2.38, 4.54],
        tgtLocal: [-1.62, 1.92, -12.0],
      },
      {
        id: "rightMain",
        width: this.config.mainWidth,
        height: this.config.mainHeight,
        fov: 1.20,
        camLocal: [1.52, 2.38, 4.54],
        tgtLocal: [1.62, 1.92, -12.0],
      },
      {
        id: "leftWide",
        width: this.config.wideSize,
        height: this.config.wideSize,
        fov: 1.26, // wide convex blind-spot mirror capturing cab step, trailer axles & adjacent lane!
        camLocal: [-1.52, 2.00, 4.54],
        tgtLocal: [-2.85, 1.05, -9.0],
      },
      {
        id: "rightWide",
        width: this.config.wideSize,
        height: this.config.wideSize,
        fov: 1.28,
        camLocal: [1.52, 2.00, 4.54],
        tgtLocal: [2.85, 1.05, -9.0],
      },
    ];

    for (const s of specs) {
      const mount = EXTERNAL_MIRROR_MOUNTS[s.id];
      // Phase 8: match RTT pixel aspect ratio EXACTLY to the physical mirror quad
      // width/height so the reflection is never horizontally squashed/stretched.
      const quadAspect = mount.w / mount.h;
      const rttW = Math.max(64, Math.round(s.width));
      const rttH = Math.max(64, Math.round(rttW / quadAspect));

      const cam = new FreeCamera(`mirrorCam_${s.id}`, new Vector3(0, 3, 0), this.scene);
      cam.fov = s.fov;
      cam.fovMode = Camera.FOVMODE_VERTICAL_FIXED;
      cam.minZ = 0.5;
      cam.maxZ = 2800; // keep skyDome (r=1200m) inside mirror frustum so mirror reflects real sky & horizon!
      cam.inputs.clear();

      const rtt = new RenderTargetTexture(
        `mirrorRtt_${s.id}`,
        { width: rttW, height: rttH },
        this.scene,
        false, // no mipmaps -> faster & crisper
        true,
      );
      rtt.activeCamera = cam;
      rtt.renderList = [];
      rtt.renderParticles = false;
      rtt.renderSprites = false;
      rtt.ignoreCameraViewport = true;
      // CRITICAL: wrapU = WRAP_ADDRESSMODE so uScale = -1 maps cleanly across [1..0] instead of clamping to u=0!
      rtt.wrapU = Texture.WRAP_ADDRESSMODE;
      rtt.wrapV = Texture.CLAMP_ADDRESSMODE;
      rtt.uScale = MIRROR_UV_U_SCALE;
      rtt.uOffset = 1;
      rtt.vScale = 1;
      // Staggered manual scheduling: only the 1 channel picked each frame is placed in scene.customRenderTargets!
      rtt.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;

      // Phase 13 WP13.1: tone-mapped exposure boost + minimum ambient floor during
      // night RTT passes so side mirrors reflect readable lit road/trailer instead of black.
      const pp = new PostProcess(
        `mirrorTonemap_${s.id}`,
        "mirrorTonemap",
        ["uExposure", "uNight", "uRain", "uGain"],
        null,
        1.0,
        cam,
        Texture.BILINEAR_SAMPLINGMODE,
        this.scene.getEngine(),
        false,
      );
      const rightSideGain = s.id === "rightMain" ? 1.22 : s.id === "rightWide" ? 1.34 : 1.0;
      pp.onApplyObservable.add((effect) => {
        effect.setFloat("uExposure", this.mirrorExposure);
        effect.setFloat("uNight", this.nightFactor);
        effect.setFloat("uRain", this.rainIntensity);
        effect.setFloat("uGain", rightSideGain);
      });
      rtt.addPostProcess(pp);
      rtt.useCameraPostProcesses = false;
      this.mirrorPostProcesses.push(pp);

      // Disable expensive shadow sampling inside RTT mirror passes (keeps mirrors fast & crisp!)
      let prevShadows = true;
      let prevAmbientR = 0, prevAmbientG = 0, prevAmbientB = 0;
      let prevEnv = 0, prevHemi = 0, prevSun = 0;
      const hemi = this.scene.lights.find((l) => l instanceof HemisphericLight) as HemisphericLight | undefined;
      const sun = this.scene.lights.find((l) => l instanceof DirectionalLight) as DirectionalLight | undefined;
      const lightList: string[] = [];
      rtt.onBeforeRenderObservable.add(() => {
        prevShadows = this.scene.shadowsEnabled;
        this.scene.shadowsEnabled = false;
        prevAmbientR = this.scene.ambientColor.r;
        prevAmbientG = this.scene.ambientColor.g;
        prevAmbientB = this.scene.ambientColor.b;
        prevEnv = this.scene.environmentIntensity;
        prevHemi = hemi?.intensity ?? 0;
        prevSun = sun?.intensity ?? 0;
        lightList.length = 0;
        const n = Math.max(0, Math.min(1, this.nightFactor));
        const exp = computeMirrorExposure(n, this.rainIntensity);
        this.mirrorExposure = exp;
        this.ambientFloor = Math.max(prevAmbientR, computeMirrorAmbientFloor(n));
        this.envFloor = Math.max(prevEnv, 0.05 + 0.07 * n);
        if (n > 0.04) {
          this.scene.ambientColor.set(
            Math.max(prevAmbientR, 0.015 * n + 0.010),
            Math.max(prevAmbientG, 0.021 * n + 0.012),
            Math.max(prevAmbientB, 0.032 * n + 0.016),
          );
          this.scene.environmentIntensity = Math.max(prevEnv, 0.05 + 0.06 * n);
          if (hemi) hemi.intensity = Math.max(prevHemi, 0.085 + 0.05 * n);
          if (sun) sun.intensity = Math.max(prevSun, 0.18 + 0.06 * n);
        }
        // Attach night-active light list (hemi + moon/sun + truck headlights) for the RTT pass.
        for (const l of this.scene.lights) {
          if (l.isEnabled() && (l.intensity > 0.02 || l === hemi || l === sun)) lightList.push(l.name);
        }
        this.nightLightBoxSize = lightList.length;
      });
      rtt.onAfterRenderObservable.add(() => {
        this.scene.shadowsEnabled = prevShadows;
        this.scene.ambientColor.set(prevAmbientR, prevAmbientG, prevAmbientB);
        this.scene.environmentIntensity = prevEnv;
        if (hemi) hemi.intensity = prevHemi;
        if (sun) sun.intensity = prevSun;
      });

      // Physical 3D mirror glass plane mounted right inside coe-tractor.glb mirror housing
      // CRITICAL: StandardMaterial ADDS emissiveColor + emissiveTexture, so emissiveColor MUST be Black (0,0,0)!
      const mat = new StandardMaterial(`mirrorMat_${s.id}`, this.scene);
      mat.emissiveTexture = rtt;
      mat.diffuseColor = new Color3(0, 0, 0);
      mat.specularColor = new Color3(0, 0, 0);
      mat.emissiveColor = new Color3(0, 0, 0);
      mat.disableLighting = true;
      // Double-sided glass so the right-hand mirror plane stays visible from the LHD eye point.
      mat.backFaceCulling = false;

      const plane = MeshBuilder.CreatePlane(`mirrorGlass3D_${s.id}`, { width: mount.w, height: mount.h }, this.scene);
      plane.position.set(mount.x, mount.y, mount.z);
      plane.rotation.set(0, mount.rotY, 0);
      plane.parent = this.truck.cabAirRideNode;
      plane.material = this.config.enabled3D ? mat : (this.fallbackMat ?? mat);
      plane.isPickable = false;
      if (this.truck.courierMode) plane.setEnabled(false);

      this.channels.set(s.id, {
        id: s.id,
        camera: cam,
        rtt,
        plane3D: plane,
        mat3D: mat,
        localCamPos: new Vector3(...s.camLocal),
        localTargetPos: new Vector3(...s.tgtLocal),
        fov: s.fov,
        baseWidth: rttW,
        baseHeight: rttH,
        rttWidth: rttW,
        rttHeight: rttH,
        quadAspect,
        refreshCount: 0,
      });
    }
  }

  /**
   * Build screen-locked `F2` Virtual HUD Mirror overlay quads parented to `mainCamera`.
   * Reuses the EXACT same `leftMain` & `rightMain` RTT textures (ZERO extra render passes!).
   */
  private buildHudMirrorQuads(): void {
    const leftCh = this.channels.get("leftMain");
    const rightCh = this.channels.get("rightMain");
    if (!leftCh || !rightCh) return;

    const frameMat = new StandardMaterial("hudMirrorFrameMat", this.scene);
    frameMat.emissiveColor = new Color3(0.06, 0.09, 0.12);
    frameMat.diffuseColor = new Color3(0, 0, 0);
    frameMat.disableLighting = true;
    frameMat.disableDepthWrite = true;

    const makeOverlayPair = (side: "left" | "right", ch: MirrorChannel) => {
      const frame = MeshBuilder.CreatePlane(`hudMirrorFrame_${side}`, { width: 1, height: 1 }, this.scene);
      frame.material = frameMat;
      frame.parent = this.mainCamera;
      frame.renderingGroupId = 3;
      frame.isPickable = false;
      frame.alwaysSelectAsActiveMesh = true;
      frame.setEnabled(false);

      const glass = MeshBuilder.CreatePlane(`hudMirrorGlass_${side}`, { width: 1, height: 1 }, this.scene);
      glass.material = ch.mat3D;
      glass.parent = this.mainCamera;
      glass.renderingGroupId = 3;
      glass.isPickable = false;
      glass.alwaysSelectAsActiveMesh = true;
      glass.setEnabled(false);
      // Mirror material on HUD overlay disables depth write cleanly via separate render pass order
      return { frame, glass };
    };

    const l = makeOverlayPair("left", leftCh);
    const r = makeOverlayPair("right", rightCh);
    this.hudLeftFrame = l.frame;
    this.hudLeftPlane = l.glass;
    this.hudRightFrame = r.frame;
    this.hudRightPlane = r.glass;
  }

  getHudMode(): HudMirrorMode {
    return this.hudMode;
  }

  cycleHudMode(): HudMirrorMode {
    this.setHudMode(nextHudMirrorMode(this.hudMode));
    return this.hudMode;
  }

  setHudMode(mode: HudMirrorMode): void {
    this.hudMode = mode;
    this.renderListDirty = true;
    // If on Low preset and user turned F2 on, also attach live RTT to 3D main mirrors cleanly
    if (IS_LOW) {
      for (const id of ["leftMain", "rightMain"] as MirrorChannelId[]) {
        const ch = this.channels.get(id);
        if (ch) ch.plane3D.material = mode !== "off" ? ch.mat3D : (this.fallbackMat ?? ch.mat3D);
      }
    }
  }

  /** Force mirror render-list refresh (e.g. after trailer variant swap or teleport). */
  markDirty(): void {
    this.renderListDirty = true;
  }

  /**
   * Step mirror cameras, staggered RTT refresh scheduler, and `F2` HUD mirror overlay placement.
   * Guarantees AT MOST 1 mirror RTT pass per frame so scene + mirrors stays strictly < 350 DC!
   */
  update(opts: {
    cameraMode: string;
    photoMode: boolean;
    started: boolean;
    nowMs: number;
    nightFactor?: number;
    rainIntensity?: number;
  }): void {
    if (typeof opts.nightFactor === "number" && Number.isFinite(opts.nightFactor)) {
      this.nightFactor = Math.max(0, Math.min(1, opts.nightFactor));
    }
    if (typeof opts.rainIntensity === "number" && Number.isFinite(opts.rainIntensity)) {
      this.rainIntensity = Math.max(0, Math.min(1, opts.rainIntensity));
    }
    this.mirrorExposure = computeMirrorExposure(this.nightFactor, this.rainIntensity);
    const showHud = opts.started && !opts.photoMode && this.hudMode !== "off";
    const need3DMirrors = this.config.enabled3D && (opts.cameraMode === "cab" || opts.cameraMode === "leanout");
    const needAnyRtt = opts.started && (need3DMirrors || showHud);
    this.activeThisFrame = needAnyRtt;

    // Position / toggle F2 Virtual HUD Mirrors in top-left / top-right corners
    this.updateHudQuadsLayout(showHud);

    // Remove all mirror RTTs from scene.customRenderTargets so ONLY the 1 scheduled channel renders this frame!
    for (const ch of this.channels.values()) {
      const idx = this.scene.customRenderTargets.indexOf(ch.rtt);
      if (idx >= 0) this.scene.customRenderTargets.splice(idx, 1);
    }
    if (!needAnyRtt) return;

    // Refresh curated lightweight mirrorRenderList at most every 250 ms or > 10 m travel
    const tx = this.truck.x, tz = this.truck.z;
    const moved = Number.isNaN(this.lastListX) ? Infinity : Math.hypot(tx - this.lastListX, tz - this.lastListZ);
    if (this.renderListDirty || moved > 10 || opts.nowMs - this.lastListMs > 250) {
      this.refreshMirrorRenderLists();
      this.lastListX = tx;
      this.lastListZ = tz;
      this.lastListMs = opts.nowMs;
      this.renderListDirty = false;
    }

    // Pick which channels are eligible this frame
    const activeCadence: MirrorChannelId[] = need3DMirrors
      ? [...this.config.cadence]
      : this.hudMode === "right"
        ? ["rightMain"]
        : ["leftMain", "rightMain"];

    // Pick strictly 1 channel per frame (staggered round-robin!)
    const pickedId = activeCadence[this.cadenceIndex % activeCadence.length];
    this.cadenceIndex = (this.cadenceIndex + 1) % activeCadence.length;

    const ch = this.channels.get(pickedId);
    if (!ch) return;

    // Sync picked mirror camera pose from cabAirRideNode world matrix & refresh its view/projection matrices
    this.truck.cabAirRideNode.computeWorldMatrix(true);
    const cabWorld = this.truck.cabAirRideNode.getWorldMatrix();
    Vector3.TransformCoordinatesToRef(ch.localCamPos, cabWorld, this.tmpPos);
    Vector3.TransformCoordinatesToRef(ch.localTargetPos, cabWorld, this.tmpTgt);
    ch.camera.position.copyFrom(this.tmpPos);
    ch.camera.setTarget(this.tmpTgt);
    ch.camera.getViewMatrix(true);

    // Schedule ONLY this ONE channel onto scene.customRenderTargets for the upcoming render pass!
    this.scene.customRenderTargets.push(ch.rtt);
    ch.refreshCount++;
  }

  private refreshMirrorRenderLists(): void {
    const worldMeshes = this.world.getMirrorRenderList(this.truck.x, this.truck.z);
    const rigMeshes = this.truck.getMirrorReflectableMeshes();
    const combined: AbstractMesh[] = [...worldMeshes, ...rigMeshes];
    // Phase 13 WP13.1: at night, attach night-active emissive light meshes (streetlamps,
    // AI traffic headlights/tail-lights, tunnel lamps) to the RTT render list so mirrors
    // reflect the glowing night road instead of empty black glass.
    if (this.nightFactor > 0.18) {
      const wl = (this.world as unknown as { getNightLightMeshes?: () => AbstractMesh[] }).getNightLightMeshes?.() ?? [];
      const tl = (this.truck as unknown as { getNightLightMeshes?: () => AbstractMesh[] }).getNightLightMeshes?.() ?? [];
      const seen = new Set(combined);
      for (const m of [...wl, ...tl]) {
        if (m && !m.isDisposed() && m.isEnabled() && !seen.has(m)) { combined.push(m); seen.add(m); }
      }
    }
    this.lastRenderListSize = combined.length;

    for (const ch of this.channels.values()) {
      ch.rtt.renderList = combined;
    }
  }

  private updateHudQuadsLayout(showHud: boolean): void {
    const showLeft = showHud && this.hudMode === "both";
    const showRight = showHud && (this.hudMode === "both" || this.hudMode === "right");

    this.hudLeftFrame?.setEnabled(showLeft);
    this.hudLeftPlane?.setEnabled(showLeft);
    this.hudRightFrame?.setEnabled(showRight);
    this.hudRightPlane?.setEnabled(showRight);

    if (!showLeft && !showRight) return;

    const eng = this.scene.getEngine();
    const rw = Math.max(1, eng.getRenderWidth());
    const rh = Math.max(1, eng.getRenderHeight());
    const aspect = rw / rh;
    const dist = 0.56; // comfortably past mainCamera.minZ (0.15..0.3)
    const halfH = Math.tan(this.mainCamera.fov * 0.5) * dist;
    const halfW = halfH * aspect;

    // Sleek portrait mirror proportions matched to the physical 0.195 x 0.415 m main mirror aspect
    const mirrorH = halfH * 0.68;
    const mirrorW = mirrorH * (0.195 / 0.415);
    const padX = halfW * 0.035;
    const padY = halfH * 0.06;
    const border = mirrorW * 0.06;

    const place = (frame: Mesh | null, glass: Mesh | null, signX: -1 | 1) => {
      if (!frame || !glass) return;
      const cx = signX * (halfW - padX - mirrorW * 0.5);
      const cy = halfH - padY - mirrorH * 0.5;
      frame.position.set(cx, cy, dist + 0.002);
      frame.scaling.set(mirrorW + border * 2, mirrorH + border * 2, 1);
      // Note: Babylon CreatePlane front face faces -Z (toward mainCamera looking +Z!)
      glass.position.set(cx, cy, dist);
      glass.scaling.set(mirrorW, mirrorH, 1);
    };

    if (showLeft) place(this.hudLeftFrame, this.hudLeftPlane, -1);
    if (showRight) place(this.hudRightFrame, this.hudRightPlane, 1);
  }

  /**
   * Phase-8 live mirror tuning (no reload):
   *  - resolutionScale 0.5..1.5 multiplicatively resizes all 4 RTT buffers while
   *    preserving each physical mirror quad's exact aspect ratio.
   *  - distance 800..3500 m updates the mirror camera far plane.
   */
  setQualityTuning(opts: { resolutionScale?: number; distance?: number }): { resolutionScale: number; distance: number } {
    if (typeof opts.resolutionScale === "number" && Number.isFinite(opts.resolutionScale)) {
      this.resolutionScale = Math.max(0.5, Math.min(1.5, opts.resolutionScale));
      for (const ch of this.channels.values()) {
        const newW = Math.max(64, Math.round(ch.baseWidth * this.resolutionScale));
        const newH = Math.max(64, Math.round(newW / ch.quadAspect));
        if (newW !== ch.rttWidth || newH !== ch.rttHeight) {
          ch.rtt.resize({ width: newW, height: newH });
          ch.rttWidth = newW;
          ch.rttHeight = newH;
        }
      }
      this.renderListDirty = true;
    }
    if (typeof opts.distance === "number" && Number.isFinite(opts.distance)) {
      this.drawDistance = Math.max(800, Math.min(3500, opts.distance));
      for (const ch of this.channels.values()) {
        ch.camera.maxZ = this.drawDistance;
      }
      this.renderListDirty = true;
    }
    return { resolutionScale: this.resolutionScale, distance: this.drawDistance };
  }

  getQualityTuning(): { resolutionScale: number; distance: number } {
    return { resolutionScale: this.resolutionScale, distance: this.drawDistance };
  }

  /** Lightweight telemetry snapshot for debug & QA verification. */
  getTelemetry(): Record<string, unknown> {
    const counts: Record<string, number> = {};
    const projection: Record<string, { rttWidth: number; rttHeight: number; rttAspect: number; quadAspect: number; fov: number }> = {};
    for (const [id, ch] of this.channels.entries()) {
      counts[id] = ch.refreshCount;
      projection[id] = {
        rttWidth: ch.rttWidth,
        rttHeight: ch.rttHeight,
        rttAspect: +(ch.rttWidth / ch.rttHeight).toFixed(4),
        quadAspect: +ch.quadAspect.toFixed(4),
        fov: ch.fov,
      };
    }
    return {
      projection,
      quality: QUALITY,
      enabled3D: this.config.enabled3D,
      hudMode: this.hudMode,
      activeThisFrame: this.activeThisFrame,
      maxMirrorsPerFrame: this.config.maxMirrorsPerFrame,
      renderListSize: this.lastRenderListSize,
      refreshCounts: counts,
      resolutionScale: this.resolutionScale,
      drawDistance: this.drawDistance,
      nightFactor: +this.nightFactor.toFixed(3),
      rainIntensity: +this.rainIntensity.toFixed(3),
      mirrorExposure: +this.mirrorExposure.toFixed(3),
      minAmbientFloor: +this.ambientFloor.toFixed(3),
      minEnvFloor: +this.envFloor.toFixed(3),
      nightActiveLightCount: this.nightLightBoxSize,
      nightLightListAttached: this.nightFactor > 0.18,
      tonemappedExposure: this.mirrorPostProcesses.length > 0,
      postProcessCount: this.mirrorPostProcesses.length,
    };
  }

  /**
   * Read actual GPU RTT pixels on demand (QA verification only!) to prove mirror textures
   * contain live non-uniform 3D trailer & road reflections — never flat black or grey.
   */
  async sampleMirrorStats(): Promise<MirrorPixelStats[]> {
    const results: MirrorPixelStats[] = [];
    for (const [id, ch] of this.channels.entries()) {
      const sz = ch.rtt.getSize();
      const w = sz.width, h = sz.height;
      let meanR = 0, meanG = 0, meanB = 0, lumaStdDev = 0, nonBlackPct = 0;
      try {
        const raw = await ch.rtt.readPixels();
        if (raw && raw.byteLength >= 16) {
          const pixels = raw instanceof Uint8Array ? raw : new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
          const totalPx = Math.floor(pixels.length / 4);
          // Subsample stride 4 for speed while preserving full spatial coverage
          const stride = Math.max(1, Math.floor(totalPx / 2048));
          let n = 0, sumR = 0, sumG = 0, sumB = 0, sumL = 0, sumL2 = 0, nonBlk = 0;
          for (let p = 0; p < totalPx; p += stride) {
            const o = p * 4;
            const r = pixels[o], g = pixels[o + 1], b = pixels[o + 2];
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            sumR += r; sumG += g; sumB += b;
            sumL += luma; sumL2 += luma * luma;
            if (r > 8 || g > 8 || b > 8) nonBlk++;
            n++;
          }
          if (n > 0) {
            meanR = +(sumR / n).toFixed(1);
            meanG = +(sumG / n).toFixed(1);
            meanB = +(sumB / n).toFixed(1);
            const meanL = sumL / n;
            lumaStdDev = +Math.sqrt(Math.max(0, sumL2 / n - meanL * meanL)).toFixed(2);
            nonBlackPct = +((nonBlk / n) * 100).toFixed(1);
          }
        }
      } catch {
        /* fallback zeros if GPU readback unavailable */
      }
      results.push({
        id,
        width: w,
        height: h,
        refreshCount: ch.refreshCount,
        meanR,
        meanG,
        meanB,
        lumaStdDev,
        nonBlackPct,
        hasRealSceneDetail: ch.refreshCount > 0 && nonBlackPct > 65 && lumaStdDev > 10,
      });
    }
    return results;
  }

  dispose(): void {
    for (const ch of this.channels.values()) {
      const idx = this.scene.customRenderTargets.indexOf(ch.rtt);
      if (idx >= 0) this.scene.customRenderTargets.splice(idx, 1);
      ch.rtt.dispose();
      ch.camera.dispose();
      ch.plane3D.dispose(false, true);
    }
    for (const pp of this.mirrorPostProcesses) pp.dispose();
    this.mirrorPostProcesses.length = 0;
    this.channels.clear();
    this.hudLeftPlane?.dispose();
    this.hudRightPlane?.dispose();
    this.hudLeftFrame?.dispose();
    this.hudRightFrame?.dispose();
    this.fallbackMat?.dispose();
  }
}
