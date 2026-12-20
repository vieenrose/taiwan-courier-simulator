/**
 * Phase 10: Live 3D Orbiting Truck Configurator Preview.
 *
 * Runs in a small secondary Babylon scene inside the 3D Truck Configurator tab
 * (only instantiated when the tab opens, so it adds ZERO cost at Launchpad or
 * gameplay budget poses). Renders the real coe-tractor.glb with:
 *   - Live localized paint liveries (cab vertex-colour clearcoat recolor)
 *   - Live chassis & rear-axle configuration (4×2 / 6×2 / 6×4 wheel + diff visuals)
 *   - Toggleable exterior accessories (deflector, bullbar, LED bar, twin exhaust, etc.)
 *   - Custom DynamicTexture company decal on cab doors & roof header
 *   - Pointer-drag / wheel zoom interactive orbit + gentle auto-rotation
 */

import {
  Engine,
  Scene,
  FreeCamera,
  HemisphericLight,
  DirectionalLight,
  Color3,
  Color4,
  Vector3,
  Mesh,
  TransformNode,
  MeshBuilder,
  Matrix,
  Quaternion,
  StandardMaterial,
  DynamicTexture,
  PBRMaterial,
  VertexBuffer,
  SceneLoader,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { resolveAssetUrl } from "../engine/assetManager";
import { buildEnvironment } from "../sky";
import {
  getPaintSpec,
  CAB_ACCESSORIES,
  type AccessoryId,
  type ChassisId,
  type PaintId,
} from "../career/garage";

export type PreviewAccessoryId = AccessoryId;

export interface TruckPreviewState {
  chassisId: ChassisId;
  paintId: PaintId;
  accessories: readonly AccessoryId[];
  companyName: string;
}

const GLTF_ROOT_MATRIX = Matrix.Scaling(1, 1, -1).multiply(Matrix.RotationY(Math.PI));
const LEFT_WHEEL_FLIP_MATRIX = Matrix.RotationY(Math.PI);
const WHEEL_MAT_R_0 = GLTF_ROOT_MATRIX.clone();
const WHEEL_MAT_L_0 = GLTF_ROOT_MATRIX.multiply(LEFT_WHEEL_FLIP_MATRIX);
const WHEEL_MAT_R_OUT = GLTF_ROOT_MATRIX.multiply(Matrix.Translation(0.155, 0, 0));
const WHEEL_MAT_R_IN = GLTF_ROOT_MATRIX.multiply(Matrix.Translation(-0.155, 0, 0));
const WHEEL_MAT_L_OUT = WHEEL_MAT_L_0.multiply(Matrix.Translation(-0.155, 0, 0));
const WHEEL_MAT_L_IN = WHEEL_MAT_L_0.multiply(Matrix.Translation(0.155, 0, 0));

const TRACTOR_WHEEL_STATIONS: readonly [number, number][] = [
  [-1.02, 3.90], [1.02, 3.90],
  [-0.95, 0.75], [0.95, 0.75],
  [-0.95, -0.62], [0.95, -0.62],
];

function splitUrl(url: string): { rootUrl: string; fileName: string } {
  const idx = url.lastIndexOf("/");
  return idx < 0 ? { rootUrl: "./", fileName: url } : { rootUrl: url.slice(0, idx + 1), fileName: url.slice(idx + 1) };
}

function createGltfWrapper(name: string, parent: TransformNode, scene: Scene): TransformNode {
  const w = new TransformNode(name, scene);
  w.rotationQuaternion = new Quaternion(0, 1, 0, 0);
  w.scaling.set(1, 1, -1);
  w.parent = parent;
  return w;
}

function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function hexToLin(hex: string): [number, number, number] {
  const c = Color3.FromHexString(hex);
  return [srgbToLinear(c.r), srgbToLinear(c.g), srgbToLinear(c.b)];
}

function blendHex(a: string, b: string, t: number): string {
  const ca = Color3.FromHexString(a).toLinearSpace();
  const cb = Color3.FromHexString(b).toLinearSpace();
  const c = Color3.Lerp(ca, cb, t).toGammaSpace();
  return "#" + c.toHexString().slice(1);
}

export class TruckConfiguratorPreview {
  readonly canvas: HTMLCanvasElement;
  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private camera: FreeCamera | null = null;
  private truckRoot: TransformNode | null = null;
  private tireMesh: Mesh | null = null;
  private rimMesh: Mesh | null = null;
  private cabPaintMesh: Mesh | null = null;
  private cabPaintBaseColors: Float32Array | null = null;
  private readonly accessoryMeshes = new Map<AccessoryId, Mesh>();
  private readonly axleMeshes = new Map<ChassisId, Mesh>();
  private decalMat: StandardMaterial | null = null;
  private decalTex: DynamicTexture | null = null;
  private decalText = "";
  private loaded = false;
  private disposed = false;
  private active = false;
  private loadError = "";
  private state: TruckPreviewState = { chassisId: "6x4", paintId: "ivory_emerald", accessories: [], companyName: "榮聯貨運 RONG-LIAN" };
  private yaw = 0.68;
  private pitch = 0.20;
  private radius = 10.4;
  private dragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private framesRendered = 0;
  private studioBackdropMeshes = 0;
  private studioRollUpDoors = 0;
  private studioToolCabinets = 0;
  private studioPitGrates = 0;
  private studioBackdrop = "enclosed-3bay-garage";
  private modelTrimHex = "#1f8a5a";
  private lastWheelTireCount = 0;
  private onLoadedCb: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.attachPointerControls();
  }

  setOnLoaded(cb: () => void): void { this.onLoadedCb = cb; }

  private attachPointerControls(): void {
    this.canvas.addEventListener("pointerdown", (ev) => {
      this.dragging = true;
      this.lastPointerX = ev.clientX;
      this.lastPointerY = ev.clientY;
      try { this.canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    });
    this.canvas.addEventListener("pointermove", (ev) => {
      if (!this.dragging) return;
      const dx = ev.clientX - this.lastPointerX;
      const dy = ev.clientY - this.lastPointerY;
      this.lastPointerX = ev.clientX;
      this.lastPointerY = ev.clientY;
      this.yaw -= dx * 0.008;
      this.pitch = Math.max(0.04, Math.min(0.72, this.pitch + dy * 0.006));
      this.updateCamera();
    });
    const end = (ev: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      try { this.canvas.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
    };
    this.canvas.addEventListener("pointerup", end);
    this.canvas.addEventListener("pointercancel", end);
    this.canvas.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      this.radius = Math.max(7.4, Math.min(13.6, this.radius + ev.deltaY * 0.008));
      this.updateCamera();
    }, { passive: false });
  }

  setActive(active: boolean): void {
    this.active = Boolean(active);
    if (!this.active) {
      this.engine?.stopRenderLoop();
      return;
    }
    if (!this.engine) this.init();
    if (this.engine) {
      this.engine.resize();
      this.startLoop();
    }
  }

  setState(state: TruckPreviewState): void {
    this.state = {
      chassisId: state.chassisId,
      paintId: state.paintId,
      accessories: [...state.accessories],
      companyName: state.companyName,
    };
    if (this.loaded) this.applyState();
  }

  private init(): void {
    if (this.engine || this.disposed) return;
    try {
      this.engine = new Engine(this.canvas, true, { preserveDrawingBuffer: true, stencil: true, alpha: false });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.engine.setHardwareScalingLevel(1 / dpr);
      const scene = new Scene(this.engine);
      this.scene = scene;
      scene.clearColor = new Color4(0.035, 0.045, 0.052, 1);
      // Filmic ACES tone mapping prevents bright white cab panels & roof fairings from clipping to #FFFFFF.
      scene.imageProcessingConfiguration.toneMappingEnabled = true;
      scene.imageProcessingConfiguration.toneMappingType = 1;
      scene.imageProcessingConfiguration.exposure = 0.96;
      scene.imageProcessingConfiguration.contrast = 1.14;
      try { buildEnvironment(scene); scene.environmentIntensity = 0.50; } catch { /* ignore */ }
      const cam = new FreeCamera("previewCam", new Vector3(7, 4, 10), scene);
      cam.fov = 0.72;
      cam.minZ = 0.1;
      cam.maxZ = 120;
      cam.inputs.clear();
      this.camera = cam;
      scene.activeCamera = cam;

      const hemi = new HemisphericLight("previewHemi", new Vector3(0.2, 1, 0.15), scene);
      hemi.intensity = 0.40;
      hemi.diffuse = new Color3(0.76, 0.84, 0.96);
      hemi.groundColor = new Color3(0.08, 0.10, 0.12);
      const key = new DirectionalLight("previewKey", new Vector3(-0.62, -0.66, -0.42).normalize(), scene);
      key.intensity = 1.08;
      key.diffuse = new Color3(1.0, 0.95, 0.88);
      const rim = new DirectionalLight("previewRim", new Vector3(0.65, -0.35, 0.55).normalize(), scene);
      rim.intensity = 0.48;
      rim.diffuse = new Color3(0.62, 0.80, 1.0);

      // Phase 14 WP14.1: enclosed 3-bay owned-garage studio backdrop (replaces black void turntable)
      this.buildStudioBackdrop(scene);

      this.updateCamera();
      void this.loadTruck();
      this.startLoop();
    } catch (err) {
      this.loadError = String(err);
    }
  }

  /** Phase 14 WP14.1: enclosed 3-bay garage studio backdrop for the 3D Configurator. */
  private buildStudioBackdrop(scene: Scene): void {
    const root = new TransformNode("configuratorStudioBackdrop", scene);
    const meshParts: Mesh[] = [];
    const makeCanvasTex = (name: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): DynamicTexture => {
      const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      draw(ctx, w, h);
      tex.wrapU = 2; tex.wrapV = 2;
      tex.update();
      return tex;
    };
    // Weathered workshop floor concrete with expansion joints + oil stains
    const floorTex = makeCanvasTex("studioFloorTex", 512, 512, (ctx, w, h) => {
      ctx.fillStyle = "#6f7476"; ctx.fillRect(0, 0, w, h);
      let rs = 9127;
      const rr = () => { rs = (Math.imul(rs, 1664525) + 1013904223) | 0; return (rs >>> 0) / 4294967296; };
      for (let i = 0; i < 4200; i++) {
        ctx.fillStyle = rr() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.07)";
        ctx.fillRect(rr() * w, rr() * h, 2, 2);
      }
      for (let i = 0; i < 16; i++) {
        const x = rr() * w, y = rr() * h;
        const g = ctx.createRadialGradient(x, y, 1, x, y, 20 + rr() * 44);
        g.addColorStop(0, "rgba(20,22,24,0.24)"); g.addColorStop(1, "rgba(20,22,24,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, 16 + rr() * 25, 8 + rr() * 14, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = "rgba(25,27,28,0.55)"; ctx.lineWidth = 4;
      for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo((w / 4) * k, 0); ctx.lineTo((w / 4) * k, h); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, (h / 4) * k); ctx.lineTo(w, (h / 4) * k); ctx.stroke(); }
    });
    // Corrugated workshop wall sheets
    const wallTex = makeCanvasTex("studioWallTex", 512, 256, (ctx, w, h) => {
      ctx.fillStyle = "#9aa5a8"; ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 16) {
        ctx.fillStyle = "rgba(24,30,34,0.30)"; ctx.fillRect(x, 0, 4, h);
        ctx.fillStyle = "rgba(240,244,246,0.26)"; ctx.fillRect(x + 4, 0, 4, h);
      }
      ctx.fillStyle = "#73787a"; ctx.fillRect(0, h - 56, w, 56);
      ctx.fillStyle = "rgba(30,32,32,0.45)"; ctx.fillRect(0, h - 58, w, 4);
      for (let i = 0; i < 18; i++) {
        const x = (i * 79) % w;
        ctx.fillStyle = "rgba(110,72,48,0.16)"; ctx.fillRect(x, 20, 3 + (i % 3), 60 + (i % 5) * 18);
      }
    });
    // Roll-up shutter slats
    const shutterTex = makeCanvasTex("studioShutterTex", 256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#5b656b"; ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 24) {
        ctx.fillStyle = "rgba(12,16,18,0.55)"; ctx.fillRect(0, y, w, 5);
        ctx.fillStyle = "rgba(220,228,232,0.22)"; ctx.fillRect(0, y + 5, w, 4);
        ctx.fillStyle = "rgba(10,12,14,0.20)"; ctx.fillRect(0, y + 16, w, 4);
      }
    });
    const floorMat = new StandardMaterial("studioFloorMat", scene);
    floorMat.diffuseTexture = floorTex; floorMat.specularColor = new Color3(0.22, 0.24, 0.26); floorMat.specularPower = 42;
    const wallMat = new StandardMaterial("studioWallMat", scene);
    wallMat.diffuseTexture = wallTex; wallMat.specularColor = new Color3(0.18, 0.20, 0.22); wallMat.specularPower = 28;
    const roofMat = new StandardMaterial("studioRoofMat", scene);
    roofMat.diffuseColor = new Color3(0.16, 0.19, 0.20); roofMat.specularColor = new Color3(0.12, 0.14, 0.16);
    const trimMat = new StandardMaterial("studioTrimMat", scene);
    trimMat.diffuseColor = new Color3(0.22, 0.26, 0.29); trimMat.specularColor = new Color3(0.3, 0.32, 0.34); trimMat.specularPower = 40;
    const yellowMat = new StandardMaterial("studioYellowMat", scene);
    yellowMat.diffuseColor = new Color3(0.88, 0.68, 0.16); yellowMat.emissiveColor = new Color3(0.16, 0.11, 0.02);
    const shutterMat = new StandardMaterial("studioShutterMat", scene);
    shutterMat.diffuseTexture = shutterTex; shutterMat.specularColor = new Color3(0.24, 0.26, 0.28); shutterMat.specularPower = 34;
    const redMat = new StandardMaterial("studioCabinetRedMat", scene);
    redMat.diffuseColor = new Color3(0.52, 0.15, 0.12); redMat.specularColor = new Color3(0.18, 0.12, 0.12);
    const blueMat = new StandardMaterial("studioCabinetBlueMat", scene);
    blueMat.diffuseColor = new Color3(0.12, 0.26, 0.42); blueMat.specularColor = new Color3(0.12, 0.16, 0.22);
    const darkMat = new StandardMaterial("studioDarkMat", scene);
    darkMat.diffuseColor = new Color3(0.05, 0.06, 0.07); darkMat.specularColor = new Color3(0.05, 0.05, 0.05);
    const lightMat = new StandardMaterial("studioLightMat", scene);
    lightMat.diffuseColor = new Color3(1, 0.88, 0.64); lightMat.emissiveColor = new Color3(1.0, 0.78, 0.44); lightMat.disableLighting = true;
    const pegMat = new StandardMaterial("studioPegboardMat", scene);
    pegMat.diffuseColor = new Color3(0.28, 0.35, 0.31);

    const pushBox = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: StandardMaterial, ry = 0) => {
      const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      m.material = mat;
      m.isPickable = false;
      m.parent = root;
      meshParts.push(m);
      return m;
    };

    // Floor slab + 3 bay outlines + recessed service pit grates (one per bay)
    pushBox("studioFloor", 30, 0.24, 30, 0, -0.13, 2, floorMat);
    const bayX = [-5.6, 0, 5.6];
    for (let bi = 0; bi < 3; bi++) {
      const bx = bayX[bi];
      for (const sgn of [-1, 1]) pushBox("studioBayLine", 0.14, 0.012, 10.4, bx + sgn * 2.35, 0.012, 1.0, yellowMat);
      pushBox("studioBayFront", 4.84, 0.012, 0.14, bx, 0.012, -4.2, yellowMat);
      // Service pit frame/well + steel grate bars
      pushBox("studioPitFrame", 1.92, 0.025, 2.86, bx, 0.022, 0.6, yellowMat);
      pushBox("studioPitWell", 1.72, 0.03, 2.66, bx, 0.032, 0.6, darkMat);
      for (let gb = 0; gb < 7; gb++) pushBox("studioPitBar", 0.075, 0.036, 2.58, bx - 0.72 + gb * 0.24, 0.048, 0.6, trimMat);
      for (let gb = 0; gb < 3; gb++) pushBox("studioPitCross", 1.70, 0.036, 0.07, bx, 0.050, -0.35 + gb * 0.95, trimMat);
      this.studioPitGrates++;
    }
    // Rear wall with 3 roll-up doors + side walls + roof trusses/roof
    pushBox("studioRearWall", 30, 7.4, 0.5, 0, 3.7, -9.2, wallMat);
    for (let bi = 0; bi < 3; bi++) {
      const bx = bayX[bi];
      pushBox("studioDoorFrame", 5.15, 5.55, 0.35, bx, 2.9, -8.88, trimMat);
      const door = pushBox("studioRollUpDoor", 4.82, 5.24, 0.18, bx, 2.86, -8.66, shutterMat);
      if (bi === 1) door.position.y += 1.65; // center bay partially raised, revealing shop depth
      for (const sgn of [-1, 1]) pushBox("studioDoorJamb", 0.18, 5.4, 0.34, bx + sgn * 2.48, 2.88, -8.84, yellowMat);
      pushBox("studioDoorLintel", 5.16, 0.22, 0.36, bx, 5.66, -8.84, trimMat);
      this.studioRollUpDoors++;
    }
    pushBox("studioSideWallL", 0.5, 7.4, 30, -13.8, 3.7, 2, wallMat);
    pushBox("studioSideWallR", 0.5, 7.4, 30, 13.8, 3.7, 2, wallMat);
    pushBox("studioFrontHeader", 27.6, 1.4, 0.5, 0, 6.55, 13.8, wallMat);
    pushBox("studioRoof", 29.5, 0.35, 29.5, 0, 7.55, 2, roofMat);
    for (let ti = -3; ti <= 3; ti++) {
      pushBox("studioRoofTruss", 27.2, 0.28, 0.26, 0, 7.18, 2 + ti * 3.3, trimMat);
      pushBox("studioRoofBeam", 0.34, 0.50, 26, ti * 4.4, 7.10, 2, trimMat);
    }
    // Warm overhead LED strip luminaires over each bay
    for (const bx of bayX) {
      pushBox("studioLampHousing", 3.4, 0.14, 0.42, bx, 6.86, 1.5, trimMat);
      pushBox("studioLampStrip", 3.1, 0.06, 0.28, bx, 6.77, 1.5, lightMat);
    }
    // Tool cabinets, workbench & pegboards along both side walls + oil drums
    const cabMats = [redMat, blueMat, trimMat];
    for (let side = -1; side <= 1; side += 2) {
      const wx = side * 12.35;
      for (let k = 0; k < 4; k++) {
        const cz = -5.6 + k * 2.35;
        const cab = pushBox("studioToolCabinet", 0.78, 1.85, 1.85, wx, 0.94, cz, cabMats[(k + (side > 0 ? 1 : 0)) % 3]);
        pushBox("studioToolCabTop", 0.84, 0.10, 1.92, wx, 1.91, cz, trimMat);
        for (let dr = 0; dr < 3; dr++) {
          pushBox("studioToolDrawer", 0.04, 0.44, 1.64, wx - side * 0.41, 0.42 + dr * 0.54, cz, floorMat);
          void cab;
        }
        this.studioToolCabinets++;
      }
      pushBox("studioWorkbench", 0.9, 0.12, 4.8, wx - side * 0.15, 0.94, 4.2, floorMat);
      for (const lz of [2.0, 6.4]) pushBox("studioBenchLeg", 0.7, 0.88, 0.16, wx - side * 0.15, 0.44, lz, trimMat);
      pushBox("studioPegboard", 0.10, 1.55, 4.9, wx + side * 0.18, 2.25, 4.2, pegMat);
      for (const oz of [6.2, 7.0]) pushBox("studioOilDrum", 1.05, 1.35, 1.05, wx - side * 1.0, 0.68, oz, blueMat);
    }
    // Subtle warm workshop fill light (restrained so white cabs retain sculpted mid-tone shading)
    const l1 = new HemisphericLight("studioFill", new Vector3(0, 1, 0), scene);
    l1.intensity = 0.10; l1.diffuse = new Color3(1.0, 0.85, 0.62); l1.groundColor = new Color3(0.04, 0.05, 0.06);
    root.metadata = {
      studioBackdrop: this.studioBackdrop,
      rollUpDoors: this.studioRollUpDoors,
      toolCabinets: this.studioToolCabinets,
      pitGrates: this.studioPitGrates,
      meshes: meshParts.length,
    };
    this.studioBackdropMeshes = meshParts.length;
  }

  private startLoop(): void {
    if (!this.engine || !this.scene) return;
    this.engine.stopRenderLoop();
    this.engine.runRenderLoop(() => {
      if (!this.active || !this.scene) return;
      this.framesRendered++;
      const dt = Math.min(0.05, this.engine!.getDeltaTime() / 1000);
      if (!this.dragging) this.yaw += dt * 0.15;
      this.updateCamera();
      this.scene.render();
    });
  }

  private updateCamera(): void {
    if (!this.camera) return;
    const target = new Vector3(0, 1.85, 1.9);
    const cp = Math.cos(this.pitch);
    const pos = new Vector3(
      target.x + Math.sin(this.yaw) * cp * this.radius,
      target.y + Math.sin(this.pitch) * this.radius + 0.35,
      target.z + Math.cos(this.yaw) * cp * this.radius,
    );
    this.camera.position.copyFrom(pos);
    this.camera.setTarget(target);
  }

  private async loadTruck(): Promise<void> {
    const scene = this.scene;
    if (!scene) return;
    try {
      const url = resolveAssetUrl("models/coe-tractor.glb");
      const { rootUrl, fileName } = splitUrl(url);
      const container = await SceneLoader.LoadAssetContainerAsync(rootUrl, fileName, scene, undefined, ".glb");
      if (this.disposed || !this.scene) { container.dispose(); return; }
      const inst = container.instantiateModelsToScene((n) => `pv_${n}`, false);
      const all: Mesh[] = [];
      for (const r of inst.rootNodes) {
        for (const n of [r, ...r.getDescendants(false)]) {
          if (n instanceof Mesh && n.getTotalVertices() > 0) all.push(n);
        }
      }
      const root = new TransformNode("previewTruckRoot", scene);
      this.truckRoot = root;
      const cabWrap = createGltfWrapper("pvCabWrap", root, scene);
      const chWrap = createGltfWrapper("pvChassisWrap", root, scene);
      const findByName = (tok: string) => all.filter((m) => m.name.includes(tok) || (m.parent?.name ?? "").includes(tok));
      const cabMeshes = findByName("TractorCab");
      const chassisMeshes = findByName("TractorChassis");
      const wiperMeshes = [...findByName("WiperLeft"), ...findByName("WiperRight"), ...findByName("WiperCenter")];
      const tireMeshes = findByName("WheelTire");
      const rimMeshes = findByName("WheelRim");

      // Tune preview materials by semantic name (separate scene, no main budget impact).
      for (const mat of scene.materials) {
        if (mat instanceof PBRMaterial) {
          mat.maxSimultaneousLights = 4;
          const nm = mat.name;
          if (nm.includes("TruckClearcoatPaint")) {
            mat.metallic = 0.10; mat.roughness = 0.48;
            mat.clearCoat.isEnabled = true; mat.clearCoat.intensity = 0.62; mat.clearCoat.roughness = 0.20;
            mat.environmentIntensity = 0.62;
          } else if (nm.includes("TruckMetallic")) {
            mat.metallic = 0.72; mat.roughness = 0.28; mat.environmentIntensity = 1.25;
          } else if (nm.includes("TruckGlassClear")) {
            mat.alpha = 0.42; mat.backFaceCulling = false; mat.metallic = 0.55; mat.roughness = 0.06;
            mat.clearCoat.isEnabled = true; mat.clearCoat.intensity = 0.85;
          } else {
            mat.environmentIntensity = 0.52;
          }
        }
      }

      for (const m of cabMeshes) {
        m.parent = cabWrap; m.isPickable = false; m.receiveShadows = false;
        if (m.material?.name.includes("TruckClearcoatPaint") && m.isVerticesDataPresent(VertexBuffer.ColorKind)) {
          const raw = m.getVerticesData(VertexBuffer.ColorKind);
          if (raw) { this.cabPaintMesh = m; this.cabPaintBaseColors = new Float32Array(raw); }
        }
      }
      for (const m of chassisMeshes) { m.parent = chWrap; m.isPickable = false; m.receiveShadows = false; }
      for (const m of wiperMeshes) { m.parent = chWrap; m.isPickable = false; m.receiveShadows = false; }

      const proto = (arr: Mesh[]): Mesh | null => {
        const m = arr[0] ?? null;
        if (!m) return null;
        m.parent = null; m.position.set(0, 0, 0); m.rotationQuaternion = null; m.rotation.set(0, 0, 0); m.scaling.set(1, 1, 1);
        m.isPickable = false; m.receiveShadows = false; m.alwaysSelectAsActiveMesh = true;
        return m;
      };
      this.tireMesh = proto(tireMeshes);
      this.rimMesh = proto(rimMeshes);

      this.buildPreviewAccessories(root);
      this.buildPreviewAxles(root);
      this.buildPreviewDecalMat(scene);
      this.loaded = true;
      this.applyState();
      for (const r of inst.rootNodes) { try { r.dispose(); } catch { /* ignore */ } }
      this.onLoadedCb?.();
    } catch (err) {
      this.loadError = String(err);
      // Keep stage visible with error flag in telemetry.
    }
  }

  private buildPreviewDecalMat(scene: Scene): void {
    const tex = new DynamicTexture("previewCompanyDecalTex", { width: 512, height: 128 }, scene, true);
    const mat = new StandardMaterial("previewCompanyDecalMat", scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.62, 0.62, 0.62);
    mat.specularColor = new Color3(0, 0, 0);
    mat.backFaceCulling = false;
    this.decalTex = tex;
    this.decalMat = mat;
  }

  private redrawDecal(text: string): void {
    if (!this.decalTex || !this.decalMat) return;
    const ctx = this.decalTex.getContext() as CanvasRenderingContext2D;
    const w = 512, h = 128;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#0a4f36"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#f2e3a8"; ctx.lineWidth = 8; ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = "#fff8e6"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    let fs = 40;
    ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
    while (ctx.measureText(text).width > w - 36 && fs > 16) {
      fs -= 2; ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
    }
    ctx.fillText(text, w / 2, h / 2 + 2);
    this.decalTex.update();
    const root = this.truckRoot;
    if (!root) return;
    const existing = root.getChildMeshes(false).find((m) => m.name === "previewCompanyDecal");
    if (existing) { existing.dispose(false, false); }
    const planes: Mesh[] = [];
    for (const sx of [-1, 1]) {
      const p = MeshBuilder.CreatePlane(`pvd_side_${sx}`, { width: 1.52, height: 0.42 }, this.scene!);
      p.position.set(sx * 1.258, 2.02, 2.55);
      p.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      planes.push(p);
    }
    const roof = MeshBuilder.CreatePlane("pvd_roof", { width: 1.86, height: 0.34 }, this.scene!);
    roof.position.set(0, 3.18, 4.712);
    roof.rotation.set(-0.16, Math.PI, 0);
    planes.push(roof);
    for (const p of planes) p.computeWorldMatrix(true);
    const merged = Mesh.MergeMeshes(planes, true, true, undefined, false, false);
    if (merged) {
      merged.name = "previewCompanyDecal";
      merged.material = this.decalMat;
      merged.isPickable = false;
      merged.parent = root;
    }
    this.decalText = text;
  }

  private buildPreviewAccessories(root: TransformNode): void {
    const scene = this.scene!;
    const metalMat = scene.materials.find((m) => m.name.includes("TruckMetallic")) ?? scene.materials[0] ?? null;
    if (!metalMat) return;
    const paintVerts = (m: Mesh, r: number, g: number, b: number) => {
      const vc = m.getTotalVertices();
      const cols = new Float32Array(vc * 4);
      for (let i = 0; i < vc; i++) { cols[i * 4] = r; cols[i * 4 + 1] = g; cols[i * 4 + 2] = b; cols[i * 4 + 3] = 1; }
      m.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
    };
    const add = (id: AccessoryId, build: (parts: Mesh[]) => void) => {
      if (!CAB_ACCESSORIES.some((a) => a.id === id)) return;
      const parts: Mesh[] = [];
      build(parts);
      if (parts.length === 0) return;
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
      if (!merged) return;
      merged.name = `previewAcc_${id}`;
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.isPickable = false;
      merged.parent = root;
      merged.setEnabled(false);
      this.accessoryMeshes.set(id, merged);
    };
    add("roof_lightbar", (parts) => {
      const bar = MeshBuilder.CreateCylinder("pvRlbBar", { diameter: 0.085, height: 2.16, tessellation: 10 }, scene);
      bar.rotation.z = Math.PI * 0.5; bar.position.set(0, 3.36, 4.38); paintVerts(bar, 0.90, 0.93, 0.97); parts.push(bar);
      for (const sx of [-0.96, 0.96]) {
        const leg = MeshBuilder.CreateCylinder(`pvRlbLeg${sx}`, { diameter: 0.065, height: 0.24, tessellation: 8 }, scene);
        leg.position.set(sx, 3.24, 4.34); paintVerts(leg, 0.84, 0.88, 0.92); parts.push(leg);
      }
      for (const lx of [-0.72, -0.24, 0.24, 0.72]) {
        const pod = MeshBuilder.CreateCylinder(`pvRlbPod${lx}`, { diameter: 0.24, height: 0.14, tessellation: 12 }, scene);
        pod.rotation.x = Math.PI * 0.5; pod.position.set(lx, 3.49, 4.44); paintVerts(pod, 0.86, 0.90, 0.95); parts.push(pod);
        const lens = MeshBuilder.CreateCylinder(`pvRlbLens${lx}`, { diameter: 0.195, height: 0.04, tessellation: 12 }, scene);
        lens.rotation.x = Math.PI * 0.5; lens.position.set(lx, 3.49, 4.52); paintVerts(lens, 1.0, 0.98, 0.88); parts.push(lens);
      }
    });
    add("front_bullbar", (parts) => {
      for (const by of [0.82, 1.18, 1.54]) {
        const h = MeshBuilder.CreateCylinder(`pvBbH${by}`, { diameter: 0.08, height: 2.18, tessellation: 10 }, scene);
        h.rotation.z = Math.PI * 0.5; h.position.set(0, by, 5.14); paintVerts(h, 0.88, 0.91, 0.95); parts.push(h);
      }
      for (const bx of [-0.52, 0.52, -1.06, 1.06]) {
        const v = MeshBuilder.CreateCylinder(`pvBbV${bx}`, { diameter: 0.085, height: 0.92, tessellation: 10 }, scene);
        v.position.set(bx, 1.18, 5.10); paintVerts(v, 0.86, 0.90, 0.94); parts.push(v);
      }
    });
    add("sun_visor", (parts) => {
      const blade = MeshBuilder.CreateBox("pvSvBlade", { width: 2.34, height: 0.14, depth: 0.26 }, scene);
      blade.position.set(0, 3.04, 4.66); blade.rotation.x = 0.24; paintVerts(blade, 0.88, 0.92, 0.96); parts.push(blade);
    });
    add("roof_deflector", (parts) => {
      const main = MeshBuilder.CreateBox("pvRwdMain", { width: 2.30, height: 0.56, depth: 1.42 }, scene);
      main.position.set(0, 3.54, 3.38); main.rotation.x = -0.26; paintVerts(main, 0.20, 0.23, 0.26); parts.push(main);
      for (const sx of [-1.16, 1.16]) {
        const cheek = MeshBuilder.CreateBox(`pvRwdCheek${sx}`, { width: 0.10, height: 0.46, depth: 1.26 }, scene);
        cheek.position.set(sx, 3.47, 3.40); cheek.rotation.x = -0.26; paintVerts(cheek, 0.78, 0.82, 0.86); parts.push(cheek);
      }
      const lip = MeshBuilder.CreateBox("pvRwdLip", { width: 2.36, height: 0.09, depth: 0.18 }, scene);
      lip.position.set(0, 3.79, 4.06); paintVerts(lip, 0.86, 0.90, 0.94); parts.push(lip);
    });
    add("led_aux_bar", (parts) => {
      const bar = MeshBuilder.CreateBox("pvLedBar", { width: 1.92, height: 0.13, depth: 0.13 }, scene);
      bar.position.set(0, 1.72, 5.16); paintVerts(bar, 0.18, 0.20, 0.22); parts.push(bar);
      for (let i = 0; i < 6; i++) {
        const lx = -0.77 + i * 0.308;
        const pod = MeshBuilder.CreateCylinder(`pvLedPod${i}`, { diameter: 0.17, height: 0.10, tessellation: 10 }, scene);
        pod.rotation.x = Math.PI * 0.5; pod.position.set(lx, 1.73, 5.23); paintVerts(pod, 0.22, 0.24, 0.26); parts.push(pod);
        const lens = MeshBuilder.CreateCylinder(`pvLedLens${i}`, { diameter: 0.135, height: 0.035, tessellation: 10 }, scene);
        lens.rotation.x = Math.PI * 0.5; lens.position.set(lx, 1.73, 5.29); paintVerts(lens, 1.0, 0.98, 0.90); parts.push(lens);
      }
    });
    add("twin_exhaust", (parts) => {
      for (const sx of [-1.14, 1.14]) {
        const stack = MeshBuilder.CreateCylinder(`pvExhStack${sx}`, { diameter: 0.15, height: 2.45, tessellation: 12 }, scene);
        stack.position.set(sx, 2.18, 1.72); paintVerts(stack, 0.92, 0.94, 0.97); parts.push(stack);
        const shield = MeshBuilder.CreateCylinder(`pvExhShield${sx}`, { diameter: 0.20, height: 1.15, tessellation: 12 }, scene);
        shield.position.set(sx, 2.06, 1.72); paintVerts(shield, 0.20, 0.22, 0.24); parts.push(shield);
      }
    });
  }

  private buildPreviewAxles(root: TransformNode): void {
    const scene = this.scene!;
    const metalMat = scene.materials.find((m) => m.name.includes("TruckMetallic")) ?? scene.materials[0] ?? null;
    if (!metalMat) return;
    const paintVerts = (m: Mesh, r: number, g: number, b: number) => {
      const vc = m.getTotalVertices();
      const cols = new Float32Array(vc * 4);
      for (let i = 0; i < vc; i++) { cols[i * 4] = r; cols[i * 4 + 1] = g; cols[i * 4 + 2] = b; cols[i * 4 + 3] = 1; }
      m.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
    };
    const addDiff = (parts: Mesh[], z: number, tag = false) => {
      const pumpkin = MeshBuilder.CreateSphere(`pvAxDiff${z}`, { diameter: tag ? 0.44 : 0.52, segments: 10 }, scene);
      pumpkin.scaling.set(1.15, 0.92, 1.0); pumpkin.position.set(0, 0.60, z);
      paintVerts(pumpkin, tag ? 0.58 : 0.18, tag ? 0.60 : 0.19, tag ? 0.62 : 0.21); parts.push(pumpkin);
      const beam = MeshBuilder.CreateCylinder(`pvAxBeam${z}`, { diameter: 0.11, height: 1.62, tessellation: 10 }, scene);
      beam.rotation.z = Math.PI * 0.5; beam.position.set(0, 0.525, z); paintVerts(beam, 0.23, 0.24, 0.26); parts.push(beam);
      if (tag) {
        const lift = MeshBuilder.CreateCylinder(`pvAxLift${z}`, { diameter: 0.16, height: 0.30, tessellation: 10 }, scene);
        lift.position.set(0.48, 0.76, z); paintVerts(lift, 0.84, 0.86, 0.88); parts.push(lift);
      }
    };
    const make = (id: ChassisId, build: (parts: Mesh[]) => void) => {
      const parts: Mesh[] = [];
      build(parts);
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
      if (!merged) return;
      merged.name = `previewAxle_${id}`;
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.isPickable = false;
      merged.parent = root;
      merged.setEnabled(false);
      this.axleMeshes.set(id, merged);
    };
    make("4x2", (parts) => addDiff(parts, -0.62));
    make("6x2", (parts) => { addDiff(parts, -0.62); addDiff(parts, 0.75, true); });
    make("6x4", (parts) => { addDiff(parts, -0.62); addDiff(parts, 0.75); });
  }

  private updatePreviewWheels(chassisId: ChassisId): void {
    if (!this.tireMesh || !this.rimMesh) return;
    const tireBuf = new Float32Array(20 * 16);
    const rimBuf = new Float32Array(12 * 16);
    let tIdx = 0, rIdx = 0;
    const pushTire = (base: Matrix, lx: number, lz: number) => {
      const m = base.multiply(Matrix.Translation(lx, 0.525, lz));
      m.copyToArray(tireBuf, tIdx * 16); tIdx++;
    };
    const pushRim = (base: Matrix, lx: number, lz: number) => {
      const m = base.multiply(Matrix.Translation(lx, 0.525, lz));
      m.copyToArray(rimBuf, rIdx * 16); rIdx++;
    };
    for (let i = 0; i < TRACTOR_WHEEL_STATIONS.length; i++) {
      const [lx, lz] = TRACTOR_WHEEL_STATIONS[i];
      const isLeft = i % 2 === 0;
      const isSteer = i < 2;
      const isTag = i === 2 || i === 3;
      if (chassisId === "4x2" && isTag) continue;
      if (isSteer) {
        pushTire(isLeft ? WHEEL_MAT_L_0 : WHEEL_MAT_R_0, lx, lz);
        pushRim(isLeft ? WHEEL_MAT_L_0 : WHEEL_MAT_R_0, lx, lz);
      } else if (chassisId === "6x2" && isTag) {
        pushTire(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, lx, lz);
        pushRim(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, lx, lz);
      } else {
        pushTire(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, lx, lz);
        pushTire(isLeft ? WHEEL_MAT_L_IN : WHEEL_MAT_R_IN, lx, lz);
        pushRim(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, lx, lz);
      }
    }
    this.lastWheelTireCount = tIdx;
    this.tireMesh.thinInstanceSetBuffer("matrix", tireBuf.subarray(0, tIdx * 16), 16, false);
    this.rimMesh.thinInstanceSetBuffer("matrix", rimBuf.subarray(0, rIdx * 16), 16, false);
  }

  private applyCabPaint(paintId: PaintId): void {
    if (!this.cabPaintMesh || !this.cabPaintBaseColors) return;
    const spec = getPaintSpec(paintId);
    const [pr, pg, pb] = hexToLin(spec.primaryHex);
    let accentHex = spec.accentHex;
    if (paintId === "ivory_emerald") accentHex = this.modelTrimHex;
    const finalAccent = blendHex(accentHex, this.modelTrimHex, 0.35);
    const finalStripe = blendHex(spec.stripeHex, this.modelTrimHex, 0.55);
    const [ar, ag, ab] = hexToLin(finalAccent);
    const [sr, sg, sb] = hexToLin(finalStripe);
    const base = this.cabPaintBaseColors;
    const out = new Float32Array(base.length);
    for (let i = 0; i < base.length; i += 4) {
      const r = base[i], g = base[i + 1], b = base[i + 2], a = base[i + 3];
      if (r > 0.45 && g > 0.45 && b > 0.45) { out[i] = pr; out[i + 1] = pg; out[i + 2] = pb; out[i + 3] = a; }
      else if (g > 0.05 && g > r * 2.0) { out[i] = ar; out[i + 1] = ag; out[i + 2] = ab; out[i + 3] = a; }
      else if (r > 0.45 && g > 0.25 && b < 0.12) { out[i] = sr; out[i + 1] = sg; out[i + 2] = sb; out[i + 3] = a; }
      else { out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = a; }
    }
    this.cabPaintMesh.setVerticesData(VertexBuffer.ColorKind, out, true, 4);
  }

  private applyState(): void {
    this.updatePreviewWheels(this.state.chassisId);
    for (const [id, mesh] of this.axleMeshes) mesh.setEnabled(id === this.state.chassisId);
    this.applyCabPaint(this.state.paintId);
    const accSet = new Set(this.state.accessories);
    for (const [id, mesh] of this.accessoryMeshes) mesh.setEnabled(accSet.has(id));
    const name = (this.state.companyName || "榮聯貨運 RONG-LIAN").trim().slice(0, 28);
    if (name !== this.decalText || !this.truckRoot?.getChildMeshes(false).some((m) => m.name === "previewCompanyDecal")) {
      this.redrawDecal(name);
    }
  }

  getTelemetry(): {
    initialized: boolean;
    loaded: boolean;
    active: boolean;
    error: string;
    chassisId: ChassisId;
    paintId: PaintId;
    tireCount: number;
    accessoriesVisible: string[];
    companyText: string;
    framesRendered: number;
    orbitYaw: number;
    orbitPitch: number;
    sceneMeshes: number;
    sceneMaterials: number;
    studioBackdrop: string;
    studioBackdropMeshes: number;
    studioRollUpDoors: number;
    studioToolCabinets: number;
    studioPitGrates: number;
  } {
    const accVisible: string[] = [];
    for (const [id, mesh] of this.accessoryMeshes) if (mesh.isEnabled()) accVisible.push(id);
    return {
      initialized: Boolean(this.engine),
      loaded: this.loaded,
      active: this.active,
      error: this.loadError,
      chassisId: this.state.chassisId,
      paintId: this.state.paintId,
      tireCount: this.lastWheelTireCount,
      accessoriesVisible: accVisible,
      companyText: this.decalText,
      framesRendered: this.framesRendered,
      orbitYaw: +this.yaw.toFixed(3),
      orbitPitch: +this.pitch.toFixed(3),
      sceneMeshes: this.scene?.meshes.length ?? 0,
      sceneMaterials: this.scene?.materials.length ?? 0,
      studioBackdrop: this.studioBackdrop,
      studioBackdropMeshes: this.studioBackdropMeshes,
      studioRollUpDoors: this.studioRollUpDoors,
      studioToolCabinets: this.studioToolCabinets,
      studioPitGrates: this.studioPitGrates,
    };
  }

  dispose(): void {
    this.disposed = true;
    try { this.engine?.stopRenderLoop(); } catch { /* ignore */ }
    try { this.scene?.dispose(); } catch { /* ignore */ }
    try { this.engine?.dispose(); } catch { /* ignore */ }
    this.engine = null;
    this.scene = null;
  }
}
