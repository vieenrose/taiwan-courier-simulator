/**
 * M4.2 Diurnal Dusk/Night/Rain Weather, 3 Distance-Culled East-Taiwan Landmarks &
 * Living NPC Micro-Interaction System.
 *
 * Budgets:
 *  - +1 shared rain material (`m4_rainMat`, double-cone rain streak ribbon + 2 thin-instanced wheel spray quads)
 *  - +0 extra materials for ALL 3 landmarks (reuses `m4_cockpit_landmark_atlas` + `sharedTrimMat` + `sharedGlowMat`)
 *  - Distance culling strictly disables each landmark root beyond 420 m (`evaluateLandmarkProximity`)
 *    - `hualien_port` (`花蓮港紅燈塔與貨櫃碼頭`): <= 4 draws active
 *    - `chishang_paddies` (`池上稻浪與奉茶樹景觀區`): <= 4 draws active
 *    - `chenggong_harbor` (`成功漁港鏢旗魚拍賣低溫理貨場`): <= 5 draws active
 */

import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Matrix,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { M4CockpitLandmarkAtlas } from "./m4CockpitLandmarkAtlas.ts";
import {
  EAST_TAIWAN_M4_LANDMARKS,
  advanceShiftClock,
  evaluateLandmarkProximity,
  sampleDiurnalAtmosphere,
  stepNpcMicroInteractions,
  type DiurnalLightingSample,
  type HandoffStage,
  type LandmarkProximityResult,
  type LandmarkZoneId,
  type NpcAgentInput,
  type NpcMicroInteractionState,
  type WeatherKind,
} from "./m4/index.ts";

function vtx(mesh: Mesh, hex: string): Mesh {
  const c = Color3.FromHexString(hex);
  const n = mesh.getTotalVertices();
  const buf = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    buf[i * 4 + 0] = c.r;
    buf[i * 4 + 1] = c.g;
    buf[i * 4 + 2] = c.b;
    buf[i * 4 + 3] = 1;
  }
  mesh.setVerticesData("color", buf);
  return mesh;
}

function mergeSafely(parts: Mesh[], name: string): Mesh {
  const m = Mesh.MergeMeshes(
    parts.filter((p) => p.getTotalVertices() > 0),
    true,
    true,
    undefined,
    false,
    false,
  );
  if (!m) throw new Error(`m4WorldImmersion: failed merging ${name}`);
  m.name = name;
  m.receiveShadows = true;
  return m;
}

function paintRainStreakTexture(tex: DynamicTexture): void {
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 256, 256);
  let seed = 42019;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 86; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const len = 18 + rand() * 34;
    const g = ctx.createLinearGradient(x, y, x + 3, y + len);
    g.addColorStop(0, "rgba(210,232,250,0)");
    g.addColorStop(0.5, "rgba(215,236,252,0.52)");
    g.addColorStop(1, "rgba(210,232,250,0)");
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 3, y + len);
    ctx.stroke();
  }
  tex.update(false);
}

export class M4WorldImmersionSystem {
  readonly scene: Scene;
  readonly atlas: M4CockpitLandmarkAtlas;
  readonly root: TransformNode;
  readonly rainTex: DynamicTexture;
  readonly rainMat: StandardMaterial;
  readonly rainConeMesh: Mesh;
  readonly wheelSprayMesh: Mesh;
  private readonly sprayMatBuf = new Float32Array(2 * 16);

  readonly landmarkRoots = new Map<LandmarkZoneId, TransformNode>();
  private chishangTractorMesh: Mesh | null = null;
  private chishangTractorBase = { x: 0, y: 0, z: 0 };
  private tractorPhase = 0;

  clockMinutes = 615; // 10:15 morning default
  weatherKind: WeatherKind = "clear";
  diurnalEnabled = false;
  lastSample: DiurnalLightingSample;
  lastProximity: LandmarkProximityResult;
  lastNpcStates: readonly NpcMicroInteractionState[] = [];
  maxCvsDoorAperture01 = 0;
  private elapsedSec = 0;
  private lastAmbientCue: string | null = null;
  private readonly getGroundY: (x: number, z: number) => number;
  private readonly glowMats: readonly { mat: StandardMaterial; baseR: number; baseG: number; baseB: number }[];

  constructor(
    scene: Scene,
    sharedTrimMat: StandardMaterial,
    sharedGlowMat: StandardMaterial,
    getGroundY: (x: number, z: number) => number,
    glowMats: readonly StandardMaterial[],
  ) {
    this.scene = scene;
    this.atlas = M4CockpitLandmarkAtlas.forScene(scene);
    this.getGroundY = getGroundY;
    this.glowMats = glowMats.map((mat) => ({
      mat,
      baseR: mat.emissiveColor.r,
      baseG: mat.emissiveColor.g,
      baseB: mat.emissiveColor.b,
    }));
    this.root = new TransformNode("m4_worldImmersionRoot", scene);

    // -----------------------------------------------------------------------
    // 1. Shared Rain Streak Ribbon + 2 Thin-Instanced Rear-Wheel Wet Spray Quads (+1 mat)
    // -----------------------------------------------------------------------
    this.rainTex = new DynamicTexture("m4_rainStreakTex", { width: 256, height: 256 }, scene, false);
    this.rainTex.hasAlpha = true;
    paintRainStreakTexture(this.rainTex);

    this.rainMat = new StandardMaterial("m4_rainMat", scene);
    this.rainMat.diffuseTexture = this.rainTex;
    this.rainMat.emissiveTexture = this.rainTex;
    this.rainMat.opacityTexture = this.rainTex;
    this.rainMat.useAlphaFromDiffuseTexture = true;
    this.rainMat.emissiveColor = new Color3(0.84, 0.91, 0.98);
    this.rainMat.alpha = 0.0;
    this.rainMat.disableLighting = true;
    this.rainMat.backFaceCulling = false;

    const cOuter = MeshBuilder.CreateCylinder("m4_rainOuter", { diameterTop: 9.0, diameterBottom: 15.0, height: 14.0, tessellation: 12, openEnded: true } as never, scene);
    const cInner = MeshBuilder.CreateCylinder("m4_rainInner", { diameterTop: 4.5, diameterBottom: 7.5, height: 11.0, tessellation: 10, openEnded: true } as never, scene);
    this.rainConeMesh = mergeSafely([cOuter, cInner], "m4_rainStreakCone");
    this.rainConeMesh.material = this.rainMat;
    this.rainConeMesh.isPickable = false;
    this.rainConeMesh.setEnabled(false);

    this.wheelSprayMesh = MeshBuilder.CreatePlane("m4_wheelSprayQuads", { width: 0.95, height: 1.45 }, scene);
    this.wheelSprayMesh.material = this.rainMat;
    this.wheelSprayMesh.isPickable = false;
    this.wheelSprayMesh.thinInstanceSetBuffer("matrix", this.sprayMatBuf, 16, false);
    this.wheelSprayMesh.thinInstanceCount = 2;
    this.wheelSprayMesh.setEnabled(false);

    // -----------------------------------------------------------------------
    // 2. 3 Distance-Culled East-Taiwan Landmarks (+0 extra mats, culled > 420 m!)
    // -----------------------------------------------------------------------
    this.buildHualienPort(sharedTrimMat, sharedGlowMat);
    this.buildChishangPaddies(sharedTrimMat);
    this.buildChenggongHarbor(sharedTrimMat, sharedGlowMat);

    this.lastSample = sampleDiurnalAtmosphere(this.clockMinutes, this.weatherKind, false);
    this.lastProximity = evaluateLandmarkProximity({ x: 0, z: 0 });
  }

  private buildHualienPort(trimMat: StandardMaterial, glowMat: StandardMaterial): void {
    const spec = EAST_TAIWAN_M4_LANDMARKS.find((l) => l.id === "hualien_port")!;
    const node = new TransformNode("m4_landmark_hualien_port", this.scene);
    node.parent = this.root;
    const baseY = Math.max(2.0, this.getGroundY(spec.centerXZ.x, spec.centerXZ.z));
    node.position.set(spec.centerXZ.x, baseY, spec.centerXZ.z);

    // Draw 1: Concrete quay pier apron
    const pier = vtx(MeshBuilder.CreateBox("hp_pier", { width: 68, height: 2.2, depth: 36 }, this.scene), "#94A3B8");
    pier.position.set(0, -0.5, 0);
    pier.material = trimMat;
    pier.parent = node;

    // Draw 2: Thin-instanced shipping containers (`container_side_blue`)
    const contBlue = MeshBuilder.CreateBox("hp_contBlue", { width: 6.1, height: 2.6, depth: 2.45 }, this.scene);
    this.atlas.applyUv(contBlue, "container_side_blue");
    contBlue.material = this.atlas.material;
    contBlue.parent = node;
    const bCoords: readonly [number, number, number][] = [
      [-18, 1.9, -4], [-11, 1.9, -4], [-18, 4.5, -4], [-11, 4.5, -4],
      [-18, 1.9, 2], [-11, 1.9, 2], [12, 1.9, -6], [19, 1.9, -6],
    ];
    const bBuf = new Float32Array(bCoords.length * 16);
    bCoords.forEach(([x, y, z], i) => {
      const m = Matrix.Translation(x, y, z);
      m.copyToArray(bBuf, i * 16);
    });
    contBlue.thinInstanceSetBuffer("matrix", bBuf, 16, false);
    contBlue.thinInstanceCount = bCoords.length;

    // Draw 3: Red/white container gantry crane + breakwater red lighthouse merged!
    const crParts: Mesh[] = [];
    // Tall red/white ship-to-shore gantry crane silhouette
    for (const lx of [-6.5, 6.5] as const) {
      for (const lz of [-8.0, 4.0] as const) {
        const leg = MeshBuilder.CreateBox(`hp_cl_${lx}_${lz}`, { width: 1.4, height: 22.0, depth: 1.4 }, this.scene);
        leg.position.set(lx, 11.6, lz);
        this.atlas.applyUv(leg, "harbor_crane_red");
        crParts.push(leg);
      }
    }
    const cross = MeshBuilder.CreateBox("hp_crCross", { width: 16.0, height: 1.8, depth: 14.0 }, this.scene);
    cross.position.set(0, 22.8, -2.0);
    this.atlas.applyUv(cross, "harbor_crane_red");
    crParts.push(cross);
    const boom = MeshBuilder.CreateBox("hp_crBoom", { width: 2.8, height: 1.6, depth: 36.0 }, this.scene);
    boom.position.set(0, 21.8, 10.0);
    this.atlas.applyUv(boom, "harbor_crane_red");
    crParts.push(boom);

    // Iconic red/white 花蓮港紅燈塔 breakwater lighthouse!
    const lhTower = MeshBuilder.CreateCylinder("hp_lighthouse", { diameterTop: 2.8, diameterBottom: 4.8, height: 16.5, tessellation: 14 }, this.scene);
    lhTower.position.set(24.0, 8.8, 10.0);
    this.atlas.applyUv(lhTower, "lighthouse_stripe");
    crParts.push(lhTower);
    const lhCap = MeshBuilder.CreateCylinder("hp_lhCap", { diameterTop: 0.4, diameterBottom: 3.4, height: 2.2, tessellation: 12 }, this.scene);
    lhCap.position.set(24.0, 18.2, 10.0);
    this.atlas.applyUv(lhCap, "harbor_crane_red");
    crParts.push(lhCap);

    const craneLh = mergeSafely(crParts, "hp_craneAndLighthouse");
    craneLh.material = this.atlas.material;
    craneLh.parent = node;

    // Draw 4: Warm glowing lighthouse beacon lamp (prominent lantern room ring!)
    const beacon = MeshBuilder.CreateSphere("hp_lhBeacon", { diameter: 3.1, segments: 10 }, this.scene);
    beacon.position.set(24.0, 16.9, 10.0);
    beacon.material = glowMat;
    beacon.parent = node;

    node.setEnabled(false);
    this.landmarkRoots.set("hualien_port", node);
  }

  private buildChishangPaddies(trimMat: StandardMaterial): void {
    const spec = EAST_TAIWAN_M4_LANDMARKS.find((l) => l.id === "chishang_paddies")!;
    const node = new TransformNode("m4_landmark_chishang_paddies", this.scene);
    node.parent = this.root;
    const baseY = this.getGroundY(spec.centerXZ.x, spec.centerXZ.z);
    node.position.set(spec.centerXZ.x, baseY, spec.centerXZ.z);

    // Draw 1: Golden-green 池上稻浪 paddy field slab
    const paddy = MeshBuilder.CreateBox("cs_paddySlab", { width: 96, height: 0.25, depth: 72 }, this.scene);
    paddy.position.set(0, 0.14, 0);
    this.atlas.applyUv(paddy, "paddy_golden_waves");
    paddy.material = this.atlas.material;
    paddy.parent = node;

    // Draw 2: Iconic solitary 奉茶樹 tree (tapered trunk + 3-lobe broadleaf crown!)
    const tParts: Mesh[] = [];
    const trunk = vtx(MeshBuilder.CreateCylinder("cs_trunk", { diameterTop: 0.42, diameterBottom: 0.85, height: 4.8, tessellation: 10 }, this.scene), "#5C4735");
    trunk.position.set(-10, 2.4, 2);
    tParts.push(trunk);
    const lobes: readonly [number, number, number, number, number][] = [
      [-10, 6.2, 2, 7.6, 4.8],
      [-12.6, 5.5, 3.2, 5.2, 3.6],
      [-7.2, 5.6, 0.8, 5.4, 3.8],
    ];
    lobes.forEach(([lx, ly, lz, d, h], i) => {
      const sp = vtx(MeshBuilder.CreateSphere(`cs_lobe_${i}`, { diameter: d, segments: 10 }, this.scene), i === 0 ? "#4D7C35" : "#3E6B2B");
      sp.scaling.y = h / d;
      sp.position.set(lx, ly, lz);
      tParts.push(sp);
    });
    const tree = mergeSafely(tParts, "cs_teaTree");
    tree.material = trimMat;
    tree.parent = node;

    // Draw 3: Wooden pastoral landmark sign (`池上稻浪 奉茶樹`)
    const sign = MeshBuilder.CreateBox("cs_pastoralSign", { width: 4.2, height: 2.2, depth: 0.22 }, this.scene);
    sign.position.set(-4.0, 2.1, -8.5);
    this.atlas.applyUvFrontZ(sign, "pastoral_sign_chishang", 4.2, 2.2);
    sign.material = this.atlas.material;
    sign.parent = node;

    // Draw 4: Slow agricultural tractor moving cleanly along paddy dike road
    const trParts: Mesh[] = [];
    const trBody = vtx(MeshBuilder.CreateBox("cs_trB", { width: 1.85, height: 1.15, depth: 3.2 }, this.scene), "#DC2626");
    trBody.position.set(0, 1.05, 0);
    trParts.push(trBody);
    const trCab = vtx(MeshBuilder.CreateBox("cs_trC", { width: 1.62, height: 1.05, depth: 1.45 }, this.scene), "#F8FAFC");
    trCab.position.set(0, 2.02, -0.55);
    trParts.push(trCab);
    for (const sx of [-0.95, 0.95] as const) {
      const rw = vtx(MeshBuilder.CreateCylinder(`cs_rw_${sx}`, { diameter: 1.28, height: 0.42, tessellation: 12 }, this.scene), "#1E293B");
      rw.rotation.z = Math.PI / 2;
      rw.position.set(sx, 0.64, -0.78);
      trParts.push(rw);
      const fw = vtx(MeshBuilder.CreateCylinder(`cs_fw_${sx}`, { diameter: 0.78, height: 0.28, tessellation: 10 }, this.scene), "#1E293B");
      fw.rotation.z = Math.PI / 2;
      fw.position.set(sx * 0.92, 0.39, 1.08);
      trParts.push(fw);
    }
    const tractor = mergeSafely(trParts, "cs_farmTractor");
    tractor.material = trimMat;
    tractor.parent = node;
    this.chishangTractorBase = { x: 10, y: 0.28, z: -12 };
    tractor.position.set(10, 0.28, -12);
    this.chishangTractorMesh = tractor;

    node.setEnabled(false);
    this.landmarkRoots.set("chishang_paddies", node);
  }

  private buildChenggongHarbor(trimMat: StandardMaterial, glowMat: StandardMaterial): void {
    const spec = EAST_TAIWAN_M4_LANDMARKS.find((l) => l.id === "chenggong_harbor")!;
    const node = new TransformNode("m4_landmark_chenggong_harbor", this.scene);
    node.parent = this.root;
    const baseY = Math.max(1.5, this.getGroundY(spec.centerXZ.x, spec.centerXZ.z));
    node.position.set(spec.centerXZ.x, baseY, spec.centerXZ.z);

    // Draw 1: Concrete seawall pier deck + covered cold-chain fish auction roof + seafood totes
    const dockParts: Mesh[] = [];
    const deck = vtx(MeshBuilder.CreateBox("cg_deck", { width: 58, height: 2.0, depth: 34 }, this.scene), "#CBD5E1");
    deck.position.set(0, -0.4, 0);
    dockParts.push(deck);
    const roof = vtx(MeshBuilder.CreateBox("cg_roof", { width: 26, height: 0.55, depth: 14 }, this.scene), "#0369A1");
    roof.position.set(-8, 5.8, -4);
    dockParts.push(roof);
    const fascia = vtx(MeshBuilder.CreateBox("cg_fascia", { width: 26.4, height: 0.45, depth: 14.4 }, this.scene), "#E0F2FE");
    fascia.position.set(-8, 5.45, -4);
    dockParts.push(fascia);
    for (let rx = -20; rx <= 4; rx += 2.4) {
      const rib = vtx(MeshBuilder.CreateBox(`cg_rib_${rx}`, { width: 0.28, height: 0.14, depth: 14.0 }, this.scene), "#0284C7");
      rib.position.set(rx, 6.12, -4);
      dockParts.push(rib);
    }
    for (const [tx, tz] of [[-12, -2], [-10.2, -2], [-11, -4.5], [-4, -2], [-2.2, -2]] as const) {
      const tote = vtx(MeshBuilder.CreateBox(`cg_tote_${tx}_${tz}`, { width: 1.4, height: 0.9, depth: 1.1 }, this.scene), "#7DD3FC");
      tote.position.set(tx, 1.05, tz);
      dockParts.push(tote);
    }
    for (const px of [-20, -8, 4] as const) {
      for (const pz of [-10, 2] as const) {
        const col = vtx(MeshBuilder.CreateBox(`cg_col_${px}_${pz}`, { width: 0.55, height: 5.8, depth: 0.55 }, this.scene), "#64748B");
        col.position.set(px, 2.9, pz);
        dockParts.push(col);
      }
    }
    const dockMesh = mergeSafely(dockParts, "cg_auctionDock");
    dockMesh.material = trimMat;
    dockMesh.parent = node;

    // Draw 2: 2 Taiwanese billfish boats (`鏢旗魚漁船`) w/ iconic bow harpoon pulpits!
    const boatParts: Mesh[] = [];
    for (const bx of [-6, 10] as const) {
      const hull = MeshBuilder.CreateBox(`cg_hull_${bx}`, { width: 4.2, height: 1.9, depth: 12.6 }, this.scene);
      hull.position.set(bx, 0.25, 19.5);
      this.atlas.applyUv(hull, "boat_hull_white");
      boatParts.push(hull);
      const wheelhouse = MeshBuilder.CreateBox(`cg_wh_${bx}`, { width: 3.1, height: 2.4, depth: 3.8 }, this.scene);
      wheelhouse.position.set(bx, 2.3, 18.0);
      this.atlas.applyUv(wheelhouse, "boat_hull_white");
      boatParts.push(wheelhouse);
      // Iconic bow harpoon pulpit (`鏢台`) jutting forward over bow!
      const pulpit = MeshBuilder.CreateBox(`cg_pul_${bx}`, { width: 0.55, height: 0.16, depth: 4.8 }, this.scene);
      pulpit.position.set(bx, 1.55, 27.6);
      this.atlas.applyUv(pulpit, "harbor_crane_red");
      boatParts.push(pulpit);
      const mast = MeshBuilder.CreateCylinder(`cg_mast_${bx}`, { diameter: 0.22, height: 6.2, tessellation: 8 }, this.scene);
      mast.position.set(bx, 5.2, 18.2);
      this.atlas.applyUv(mast, "wiper_trim");
      boatParts.push(mast);
    }
    const boats = mergeSafely(boatParts, "cg_billfishBoats");
    boats.material = this.atlas.material;
    boats.parent = node;

    // Draw 3: Cold-chain auction bay sign (`成功漁港 鏢旗魚拍賣 -18.0°C`)
    const sign = MeshBuilder.CreateBox("cg_auctionSign", { width: 7.4, height: 2.4, depth: 0.24 }, this.scene);
    sign.position.set(-8, 6.9, -11.1);
    this.atlas.applyUvFrontZ(sign, "auction_sign_chenggong", 7.4, 2.4);
    sign.material = this.atlas.material;
    sign.parent = node;

    // Draw 4: Dock overhead LED strip glow
    const glowBar = MeshBuilder.CreateBox("cg_ledStrip", { width: 22, height: 0.22, depth: 0.6 }, this.scene);
    glowBar.position.set(-8, 5.38, -4);
    glowBar.material = glowMat;
    glowBar.parent = node;

    node.setEnabled(false);
    this.landmarkRoots.set("chenggong_harbor", node);
  }

  /** Set diurnal shift clock (minutes 0..1440) and weather kind, applying scene atmosphere. */
  setClockAndWeather(clockMinutes: number, weatherKind: WeatherKind, inTunnel = false): DiurnalLightingSample {
    this.diurnalEnabled = true;
    this.clockMinutes = ((clockMinutes % 1440) + 1440) % 1440;
    this.weatherKind = weatherKind;
    return this.applyAtmosphere(inTunnel);
  }

  applyAtmosphere(inTunnel = false): DiurnalLightingSample {
    const s = sampleDiurnalAtmosphere(this.clockMinutes, this.weatherKind, inTunnel);
    this.lastSample = s;

    this.scene.clearColor = new Color4(s.skyHorizonRgb.r, s.skyHorizonRgb.g, s.skyHorizonRgb.b, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = s.fogDensityExp2;
    this.scene.fogColor.set(s.skyHorizonRgb.r, s.skyHorizonRgb.g, s.skyHorizonRgb.b);

    const hemi = this.scene.lights.find((l): l is HemisphericLight => l instanceof HemisphericLight);
    if (hemi) {
      hemi.intensity = Math.max(0.18, s.hemisphericDiffuseIntensity * 0.78);
      hemi.diffuse.set(
        Math.min(1, s.skyZenithRgb.r * 1.3 + 0.16),
        Math.min(1, s.skyZenithRgb.g * 1.25 + 0.16),
        Math.min(1, s.skyZenithRgb.b * 1.2 + 0.22),
      );
      hemi.groundColor.set(0.24 * s.hemisphericGroundIntensity + 0.08, 0.26 * s.hemisphericGroundIntensity + 0.08, 0.24 * s.hemisphericGroundIntensity + 0.08);
    }
    const sun = this.scene.lights.find((l): l is DirectionalLight => l instanceof DirectionalLight);
    if (sun) {
      const elRad = (s.sunElevationDeg * Math.PI) / 180;
      const azRad = (s.sunAzimuthDeg * Math.PI) / 180;
      sun.direction.set(
        -Math.cos(elRad) * Math.sin(azRad),
        -Math.max(0.18, Math.sin(elRad)),
        -Math.cos(elRad) * Math.cos(azRad),
      );
      sun.intensity = s.phase === "night" ? 0.28 : s.phase === "dusk" || s.phase === "golden_hour" ? 1.45 : 1.95;
      if (s.phase === "golden_hour" || s.phase === "dusk") {
        sun.diffuse.set(1.0, 0.72, 0.44);
      } else if (s.phase === "night") {
        sun.diffuse.set(0.46, 0.56, 0.78);
      } else {
        sun.diffuse.set(1.0, 0.96, 0.88);
      }
    }

    // Zero-mat emissiveAutoFactor lift for warm dusk/night windows, signs & beacons!
    const emBoost = s.emissiveAutoFactor;
    for (const { mat, baseR, baseG, baseB } of this.glowMats) {
      const mult = 1.0 + emBoost * 0.28;
      mat.emissiveColor.set(
        Math.min(1.35, baseR * mult),
        Math.min(1.35, baseG * (emBoost > 0.2 ? mult * 0.94 : mult)),
        Math.min(1.35, baseB * (emBoost > 0.2 ? mult * 0.80 : mult)),
      );
    }

    return s;
  }

  /** Step clock, rain ribbon, rear-wheel spray, 420m landmark culling, tractor spline & NPCs. */
  step(params: {
    readonly dtSec: number;
    readonly advanceClock: boolean;
    readonly inTunnel: boolean;
    readonly playerX: number;
    readonly playerY: number;
    readonly playerZ: number;
    readonly playerYaw: number;
    readonly speedKmh: number;
    readonly activeStopId: string | null;
    readonly handoffStage: HandoffStage;
    readonly npcs: readonly NpcAgentInput[];
    readonly onLandmarkAudioCue?: (cue: "harbor_gulls" | "paddy_wind" | "fish_auction") => void;
  }): {
    readonly proximity: LandmarkProximityResult;
    readonly npcStates: readonly NpcMicroInteractionState[];
  } {
    const safeDt = Math.max(0, Math.min(0.08, params.dtSec));
    this.elapsedSec += safeDt;

    if (this.diurnalEnabled && params.advanceClock) {
      this.clockMinutes = advanceShiftClock(this.clockMinutes, safeDt, 20);
      this.applyAtmosphere(params.inTunnel);
    }

    // Rain streak ribbon & 2 rear-wheel wet spray quads (+1 shared material!)
    const rain01 = this.lastSample.rainStreakIntensity01;
    const showRain = rain01 > 0.05 && !params.inTunnel;
    this.rainConeMesh.setEnabled(showRain);
    if (showRain) {
      const cam = this.scene.activeCamera;
      if (cam) {
        this.rainConeMesh.position.set(cam.position.x, cam.position.y, cam.position.z);
      }
      this.rainMat.alpha = Math.min(0.58, rain01 * 0.45);
      this.rainTex.vOffset = (this.elapsedSec * (1.8 + rain01 * 1.4)) % 1;
    }
    const spray01 = this.lastSample.tireSprayIntensity01;
    const showSpray = spray01 > 0.05 && params.speedKmh > 12 && !params.inTunnel;
    this.wheelSprayMesh.setEnabled(showSpray);
    if (showSpray) {
      const fx = Math.sin(params.playerYaw), fz = Math.cos(params.playerYaw);
      const rx = Math.cos(params.playerYaw), rz = -Math.sin(params.playerYaw);
      [-0.78, 0.78].forEach((side, i) => {
        const m = Matrix.Translation(
          params.playerX - fx * 2.15 + rx * side,
          params.playerY + 0.48,
          params.playerZ - fz * 2.15 + rz * side,
        );
        m.copyToArray(this.sprayMatBuf, i * 16);
      });
      this.wheelSprayMesh.thinInstanceBufferUpdated("matrix");
    }

    // Distance-cull all 3 East-Taiwan landmarks strictly beyond 420 m!
    const prox = evaluateLandmarkProximity({ x: params.playerX, z: params.playerZ });
    this.lastProximity = prox;
    for (const [id, node] of this.landmarkRoots.entries()) {
      node.setEnabled(prox.activeZoneIds.includes(id));
    }
    if (prox.ambientAudioCueId && prox.ambientAudioCueId !== this.lastAmbientCue) {
      this.lastAmbientCue = prox.ambientAudioCueId;
      params.onLandmarkAudioCue?.(prox.ambientAudioCueId);
    } else if (!prox.ambientAudioCueId) {
      this.lastAmbientCue = null;
    }

    // Gentle agricultural tractor spline inside `chishang_paddies`
    if (this.chishangTractorMesh && this.landmarkRoots.get("chishang_paddies")?.isEnabled()) {
      this.tractorPhase += safeDt * 0.25;
      const off = Math.sin(this.tractorPhase) * 18.0;
      this.chishangTractorMesh.position.set(
        this.chishangTractorBase.x + off,
        this.chishangTractorBase.y,
        this.chishangTractorBase.z,
      );
      this.chishangTractorMesh.rotation.y = Math.cos(this.tractorPhase) >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    }

    // Living NPC micro-interactions (facing yaw, wave/bow/clipboard & CVS sliding door aperture!)
    const npcStates = stepNpcMicroInteractions(
      params.npcs,
      { x: params.playerX, z: params.playerZ },
      params.activeStopId,
      params.handoffStage,
      this.elapsedSec,
    );
    this.lastNpcStates = npcStates;
    for (const st of npcStates) {
      if (st.cvsDoorAperture01 > this.maxCvsDoorAperture01) {
        this.maxCvsDoorAperture01 = st.cvsDoorAperture01;
      }
    }

    return { proximity: prox, npcStates };
  }

  dispose(): void {
    this.root.dispose(false, true);
    this.rainConeMesh.dispose();
    this.wheelSprayMesh.dispose();
    this.rainMat.dispose();
    this.rainTex.dispose();
  }
}
