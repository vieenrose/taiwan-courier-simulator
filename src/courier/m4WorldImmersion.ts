/**
 * M4.2 + M4.4 Diurnal Dusk/Night/Rain Weather, 3 High-Craft Distance-Culled East-Taiwan
 * Landmarks & Living NPC Micro-Interaction System.
 *
 * Budgets:
 *  - +1 shared rain material (`m4_rainMat`, double-cone rain streak ribbon + 2 thin-instanced wheel spray quads)
 *  - +0 extra materials for ALL 3 landmarks & portal lamps (reuses `m4_cockpit_landmark_atlas` + `sharedTrimMat` + `sharedGlowMat`)
 *  - Distance culling strictly disables each landmark root beyond 420 m (`evaluateLandmarkProximity`)
 *  - M4.4 high-craft upgrades:
 *    - `chishang_paddies`: multi-plot terraced golden-green paddies w/ dirt bunds (`田埂`),
 *      paved rural asphalt farm lane (`伯朗大道`), concrete irrigation ditch (`水圳`),
 *      grounded 2-post wooden sign, gnarled branching `奉茶樹` w/ 8 overlapping broadleaf clusters
 *      & ground shadow, upgraded agricultural tractor (large rear tires, exhaust stack, rollbar canopy)
 *    - `chenggong_harbor`: dark slate-teal Pacific harbor water wrapping cleanly around pier,
 *      weathered concrete apron w/ yellow safety edge, mooring bollards (`繫船柱`), covered
 *      `-18.0°C` cold-chain auction bay w/ corrugated roof, seafood totes, roll cage & clerk,
 *      and 2 sculpted `鏢旗魚漁船` w/ tapered bow hulls, cabin windows, bow harpoon pulpits (`鏢台`)
 *    - `hualien_port`: level paved concrete container-yard apron w/ yellow dispatch lanes,
 *      seawall, dusk harbor water, industrial perimeter fence, authentic solid safety-red steel
 *      A-frame gantry crane (NO peppermint barber stripes!), 2-high `海鷗航運` & `東華貨櫃` stacks,
 *      and prominent glowing `花蓮港紅燈塔` breakwater lighthouse
 *    - Night `台30` moonlight fill (`#162238` sky/fog, `#0f1a2c` ground bounce) + 2 warm
 *      sodium-amber portal-approach lamps at `玉長隧道` west portal
 */

import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  Engine,
  HemisphericLight,
  Matrix,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
} from "@babylonjs/core";
import { M4CockpitLandmarkAtlas, M4_ATLAS_RECTS } from "./m4CockpitLandmarkAtlas.ts";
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

export interface PortalLampAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly rx: number;
  readonly rz: number;
}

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

function taperBox(m: Mesh, topScaleX: number, topScaleZ = 1, bottomScaleX = 1, bottomScaleZ = 1): Mesh {
  const p = m.getVerticesData("position");
  if (!p) return m;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < p.length; i += 3) {
    if (p[i]! < minY) minY = p[i]!;
    if (p[i]! > maxY) maxY = p[i]!;
  }
  const span = Math.max(0.01, maxY - minY);
  for (let i = 0; i < p.length; i += 3) {
    const t = (p[i + 1]! - minY) / span;
    p[i] = p[i]! * (bottomScaleX + (topScaleX - bottomScaleX) * t);
    p[i + 2] = p[i + 2]! * (bottomScaleZ + (topScaleZ - bottomScaleZ) * t);
  }
  m.setVerticesData("position", p);
  m.createNormals(false);
  return m;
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

/** Build a crisp tapered ship bow prism pointing along +Z. */
function buildBoatBowHull(name: string, w: number, h: number, depth: number, scene: Scene): Mesh {
  const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth }, scene);
  const pos = m.getVerticesData("position")!;
  for (let i = 0; i < pos.length; i += 3) {
    const z = pos[i + 2]!;
    const y = pos[i + 1]!;
    if (z > depth * 0.1) {
      // Narrow sharply toward bow tip & flare slightly upward
      pos[i] = pos[i]! * 0.08;
      if (y < 0) pos[i + 2] = z - depth * 0.16;
    }
  }
  m.setVerticesData("position", pos);
  m.createNormals(false);
  return m;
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
  private readonly portalLampRoot: TransformNode | null = null;
  private readonly portalAnchor: PortalLampAnchor | null = null;
  private chishangTractorMesh: Mesh | null = null;
  private chishangTractorBase = { x: 0, y: 0, z: 0 };
  private tractorPhase = 0;
  private hualienBeaconMesh: Mesh | null = null;
  private hualienBeaconFlareMesh: Mesh | null = null;
  private hualienVolumetricPivot: TransformNode | null = null;
  private hualienVolumetricCones: Mesh | null = null;
  private hualienVolumetricHalo: Mesh | null = null;
  private volumetricBeaconEnabled = false;
  private additiveBeamTex: DynamicTexture | null = null;
  private additiveBeamMat: StandardMaterial | null = null;
  private baseFoliageAlbedo: Color3 | null = null;
  private baseBillboardAlbedo: Color3 | null = null;
  private baseFleetEmissive: Color3 | null = null;

  clockMinutes = 615;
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
    portalAnchor?: PortalLampAnchor,
  ) {
    this.scene = scene;
    this.atlas = M4CockpitLandmarkAtlas.forScene(scene);
    this.getGroundY = getGroundY;
    this.portalAnchor = portalAnchor ?? null;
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
    // 2. 3 High-Craft Distance-Culled East-Taiwan Landmarks (+0 extra mats!)
    // -----------------------------------------------------------------------
    this.buildHualienPort(sharedTrimMat, sharedGlowMat);
    this.buildChishangPaddies(sharedTrimMat);
    this.buildChenggongHarbor(sharedTrimMat, sharedGlowMat);

    // -----------------------------------------------------------------------
    // 3. 2 Warm Sodium-Amber Portal-Approach Lamps at `玉長隧道` West Portal (+0 mats!)
    // -----------------------------------------------------------------------
    if (portalAnchor) {
      const pNode = new TransformNode("m4_ta30PortalLamps", scene);
      pNode.parent = this.root;
      const poleParts: Mesh[] = [];
      const bulbParts: Mesh[] = [];
      for (const side of [-1, 1] as const) {
        const distBack = 8.0;
        const lx = portalAnchor.x - portalAnchor.tx * distBack + portalAnchor.rx * side * 9.2;
        const lz = portalAnchor.z - portalAnchor.tz * distBack + portalAnchor.rz * side * 9.2;
        const ly = portalAnchor.y;
        const pole = vtx(MeshBuilder.CreateCylinder(`pl_pole_${side}`, { diameterTop: 0.16, diameterBottom: 0.24, height: 7.4, tessellation: 8 }, scene), "#475569");
        pole.position.set(lx, ly + 3.7, lz);
        poleParts.push(pole);
        const arm = vtx(MeshBuilder.CreateBox(`pl_arm_${side}`, { width: 1.5, height: 0.14, depth: 0.14 }, scene), "#64748B");
        arm.position.set(lx - portalAnchor.rx * side * 0.72, ly + 7.25, lz - portalAnchor.rz * side * 0.72);
        arm.rotation.y = Math.atan2(portalAnchor.rx, portalAnchor.rz) + Math.PI * 0.5;
        poleParts.push(arm);
        const head = vtx(MeshBuilder.CreateBox(`pl_hd_${side}`, { width: 0.78, height: 0.22, depth: 0.38 }, scene), "#334155");
        head.position.set(lx - portalAnchor.rx * side * 1.35, ly + 7.18, lz - portalAnchor.rz * side * 1.35);
        poleParts.push(head);
        const bulb = MeshBuilder.CreateSphere(`pl_bulb_${side}`, { diameter: 0.82, segments: 10 }, scene);
        bulb.position.set(lx - portalAnchor.rx * side * 1.35, ly + 6.92, lz - portalAnchor.rz * side * 1.35);
        this.atlas.applyUv(bulb, "paddy_golden_waves"); // M5.0 warm sodium-amber #ffb347 bulb swatch!
        bulbParts.push(bulb);
      }
      const polesMesh = mergeSafely(poleParts, "m4_portalLampPoles");
      polesMesh.material = sharedTrimMat;
      polesMesh.parent = pNode;
      const bulbsMesh = mergeSafely(bulbParts, "m4_portalLampBulbs");
      // M5.0: Warm sodium-amber (#ffb347) emissive swatch via m4_cockpit_landmark_atlas (+0 new mats!)
      bulbsMesh.material = this.atlas.material;
      bulbsMesh.parent = pNode;
      pNode.setEnabled(false);
      this.portalLampRoot = pNode;
    }

    this.lastSample = sampleDiurnalAtmosphere(this.clockMinutes, this.weatherKind, false);
    this.lastProximity = evaluateLandmarkProximity({ x: 0, z: 0 });
  }

  private buildHualienPort(trimMat: StandardMaterial, glowMat: StandardMaterial): void {
    const spec = EAST_TAIWAN_M4_LANDMARKS.find((l) => l.id === "hualien_port")!;
    const node = new TransformNode("m4_landmark_hualien_port", this.scene);
    node.parent = this.root;
    const baseY = Math.max(2.0, this.getGroundY(spec.centerXZ.x, spec.centerXZ.z));
    node.position.set(spec.centerXZ.x, baseY, spec.centerXZ.z);

    // Draw 1: Level paved concrete container-yard apron w/ painted yellow dispatch lane (`port_yard_apron`) + solid skirt
    const apron = MeshBuilder.CreateBox("hp_yardApron", { width: 88, height: 14.0, depth: 56 }, this.scene);
    apron.position.set(0, -6.4, 0);
    this.atlas.applyUv(apron, "port_yard_apron");
    apron.material = this.atlas.material;
    apron.parent = node;

    // Draw 2: Dusk harbor water wrapping seaward side + seawall + industrial perimeter fence + white machinery house
    const yardParts: Mesh[] = [];
    const water = vtx(MeshBuilder.CreateBox("hp_water", { width: 320, height: 0.4, depth: 220 }, this.scene), "#1E3A52");
    water.position.set(0, -0.85, 118);
    yardParts.push(water);
    // Concrete quay seawall edge coping
    const coping = vtx(MeshBuilder.CreateBox("hp_coping", { width: 88, height: 0.5, depth: 1.4 }, this.scene), "#CBD5E1");
    coping.position.set(0, 0.72, 27.6);
    yardParts.push(coping);
    // Low concrete + steel perimeter fence keeping inland trees visually outside the industrial yard
    const wallBack = vtx(MeshBuilder.CreateBox("hp_wallBack", { width: 88, height: 2.4, depth: 0.6 }, this.scene), "#64748B");
    wallBack.position.set(0, 1.8, -27.5);
    yardParts.push(wallBack);
    const wallLeft = vtx(MeshBuilder.CreateBox("hp_wallLeft", { width: 0.6, height: 2.4, depth: 55 }, this.scene), "#64748B");
    wallLeft.position.set(-43.7, 1.8, 0);
    yardParts.push(wallLeft);
    // Mooring bollards along seaward quay wall
    for (let bx = -32; bx <= 32; bx += 16) {
      const bol = vtx(MeshBuilder.CreateCylinder(`hp_bol_${bx}`, { diameterTop: 0.55, diameterBottom: 0.72, height: 0.85, tessellation: 8 }, this.scene), "#334155");
      bol.position.set(bx, 1.15, 26.8);
      yardParts.push(bol);
    }
    // M5.0: Painted yellow gantry crane-rail tracks + dark steel wheel bogie blocks beneath all 4 A-frame legs (+0 mats!)
    for (const rz of [6.6, 17.4] as const) {
      const railStripe = vtx(MeshBuilder.CreateBox(`hp_crRailYel_${rz}`, { width: 84, height: 0.05, depth: 0.92 }, this.scene), "#EAB308");
      railStripe.position.set(0, 0.62, rz);
      yardParts.push(railStripe);
      const railSteel = vtx(MeshBuilder.CreateBox(`hp_crRailSt_${rz}`, { width: 84, height: 0.16, depth: 0.24 }, this.scene), "#334155");
      railSteel.position.set(0, 0.70, rz);
      yardParts.push(railSteel);
    }
    for (const bx of [-13.5, -2.5] as const) {
      for (const bz of [6.6, 17.4] as const) {
        const bogie = vtx(MeshBuilder.CreateBox(`hp_bogie_${bx}_${bz}`, { width: 4.2, height: 0.78, depth: 1.48 }, this.scene), "#1E293B");
        bogie.position.set(bx, 1.10, bz);
        yardParts.push(bogie);
        const bogieTrim = vtx(MeshBuilder.CreateBox(`hp_bogieT_${bx}_${bz}`, { width: 4.35, height: 0.16, depth: 1.54 }, this.scene), "#FACC15");
        bogieTrim.position.set(bx, 1.46, bz);
        yardParts.push(bogieTrim);
        for (const wx of [-1.4, -0.5, 0.5, 1.4] as const) {
          const wh = vtx(MeshBuilder.CreateCylinder(`hp_bw_${bx}_${bz}_${wx}`, { diameter: 0.56, height: 0.36, tessellation: 10 }, this.scene), "#475569");
          wh.rotation.x = Math.PI / 2;
          wh.position.set(bx + wx, 0.88, bz);
          yardParts.push(wh);
        }
      }
    }
    // Concrete breakwater jetty extending to the lighthouse!
    const jetty = vtx(MeshBuilder.CreateBox("hp_jetty", { width: 12, height: 2.8, depth: 28 }, this.scene), "#64748B");
    jetty.position.set(34, -0.2, 24);
    yardParts.push(jetty);
    // Slender vertical mullions framing the exposed upper lantern room glass
    for (let mi = 0; mi < 4; mi++) {
      const ang = mi * Math.PI * 0.5 + Math.PI * 0.25;
      const mull = vtx(MeshBuilder.CreateCylinder(`hp_lhMull_${mi}`, { diameter: 0.16, height: 2.35, tessellation: 6 }, this.scene), "#1E293B");
      mull.position.set(34 + Math.cos(ang) * 1.45, 18.25, 24 + Math.sin(ang) * 1.45);
      yardParts.push(mull);
    }
    // Crane white machinery house, operator cab & hanging spreader cables (no peppermint stripes!)
    const machHouse = vtx(MeshBuilder.CreateBox("hp_machHouse", { width: 5.4, height: 3.4, depth: 9.2 }, this.scene), "#E2E8F0");
    machHouse.position.set(-8, 22.8, 12.0);
    yardParts.push(machHouse);
    const opCab = vtx(MeshBuilder.CreateBox("hp_opCab", { width: 2.2, height: 2.4, depth: 2.8 }, this.scene), "#F8FAFC");
    opCab.position.set(-5.0, 17.8, 20.5);
    yardParts.push(opCab);
    const trolley = vtx(MeshBuilder.CreateBox("hp_trolley", { width: 3.6, height: 1.2, depth: 3.8 }, this.scene), "#334155");
    trolley.position.set(-8, 20.1, 20.5);
    yardParts.push(trolley);
    for (const cx of [-9.0, -7.0] as const) {
      const cable = vtx(MeshBuilder.CreateCylinder(`hp_cab_${cx}`, { diameter: 0.10, height: 11.5, tessellation: 6 }, this.scene), "#1E293B");
      cable.position.set(cx, 14.2, 20.5);
      yardParts.push(cable);
    }
    const spreader = vtx(MeshBuilder.CreateBox("hp_spreader", { width: 6.2, height: 0.55, depth: 2.5 }, this.scene), "#EAB308");
    spreader.position.set(-8, 8.6, 20.5);
    yardParts.push(spreader);
    const yardMesh = mergeSafely(yardParts, "hp_seawallAndMachinery");
    yardMesh.material = trimMat;
    yardMesh.parent = node;

    // M6.0: Map horizontal (0°) container decal strictly along long Z-facing side walls;
    // keep short X-facing end walls & roof on clean corrugated steel (no rotated 90° vertical text!).
    const applyContainerUv = (mesh: Mesh, regionId: "container_side_blue" | "container_side_orange", w: number, h: number, d: number) => {
      const r = M4_ATLAS_RECTS[regionId];
      const pos = mesh.getVerticesData("position");
      const norm = mesh.getVerticesData("normal");
      const uvs = mesh.getVerticesData("uv");
      if (!pos || !norm || !uvs) {
        this.atlas.applyUv(mesh, regionId);
        return;
      }
      const out = new Float32Array(uvs.length);
      const uSpan = r.u1 - r.u0;
      const vSpan = r.vTop - r.vBot;
      for (let i = 0; i < pos.length / 3; i++) {
        const px = pos[i * 3]!;
        const py = pos[i * 3 + 1]!;
        const pz = pos[i * 3 + 2]!;
        const nx = norm[i * 3]!;
        const nz = norm[i * 3 + 2]!;
        const vn = Math.max(0, Math.min(1, (py + h * 0.5) / h));
        if (Math.abs(nz) > 0.7) {
          // Long flank: upright horizontal 0° decal!
          const unRaw = Math.max(0, Math.min(1, (px + w * 0.5) / w));
          const un = nz > 0 ? 1 - unRaw : unRaw;
          out[i * 2] = r.u0 + un * uSpan;
          out[i * 2 + 1] = r.vBot + vn * vSpan;
        } else if (Math.abs(nx) > 0.7) {
          // Short end wall: clean corrugated left strip (no vertical rotated lettering!)
          const en = Math.max(0, Math.min(1, (pz + d * 0.5) / d));
          out[i * 2] = r.u0 + (0.04 + en * 0.10) * uSpan;
          out[i * 2 + 1] = r.vBot + vn * vSpan;
        } else {
          // Roof / underside: corrugated top steel band
          out[i * 2] = r.u0 + 0.08 * uSpan;
          out[i * 2 + 1] = r.vBot + 0.88 * vSpan;
        }
      }
      mesh.setVerticesData("uv", out);
    };

    // Draw 3: Thin-instanced ocean-teal containers (`海鷗航運 GULL`), neatly 2-high away from central lane
    const contBlue = MeshBuilder.CreateBox("hp_contBlue", { width: 6.1, height: 2.6, depth: 2.45 }, this.scene);
    applyContainerUv(contBlue, "container_side_blue", 6.1, 2.6, 2.45);
    contBlue.material = this.atlas.material;
    contBlue.parent = node;
    const bCoords: readonly [number, number, number][] = [
      [-28, 1.9, -12], [-21.5, 1.9, -12], [-28, 4.5, -12], [-21.5, 4.5, -12],
      [-28, 1.9, -8.5], [-21.5, 1.9, -8.5], [-28, 4.5, -8.5],
      [14, 1.9, -15], [20.5, 1.9, -15], [14, 4.5, -15],
    ];
    const bBuf = new Float32Array(bCoords.length * 16);
    bCoords.forEach(([x, y, z], i) => {
      Matrix.Translation(x, y, z).copyToArray(bBuf, i * 16);
    });
    contBlue.thinInstanceSetBuffer("matrix", bBuf, 16, false);
    contBlue.thinInstanceCount = bCoords.length;

    // Draw 4: Solid safety-red A-frame gantry crane + terracotta containers + 花蓮港紅燈塔 merged!
    const crParts: Mesh[] = [];
    // Authentic A-frame crane legs with diagonal X-bracing (solid industrial safety red — NO barber stripes!)
    for (const sx of [-13.5, -2.5] as const) {
      const legFront = MeshBuilder.CreateBox(`hp_aF_${sx}`, { width: 1.15, height: 22.8, depth: 1.15 }, this.scene);
      legFront.position.set(sx, 11.4, 15.8);
      legFront.rotation.x = -0.14;
      this.atlas.applyUv(legFront, "crane_steel_red");
      crParts.push(legFront);
      const legRear = MeshBuilder.CreateBox(`hp_aR_${sx}`, { width: 1.15, height: 22.8, depth: 1.15 }, this.scene);
      legRear.position.set(sx, 11.4, 8.2);
      legRear.rotation.x = 0.14;
      this.atlas.applyUv(legRear, "crane_steel_red");
      crParts.push(legRear);
      // Lower & mid sill beams + diagonal X-bracing
      const sillLow = MeshBuilder.CreateBox(`hp_sL_${sx}`, { width: 1.0, height: 0.9, depth: 10.6 }, this.scene);
      sillLow.position.set(sx, 1.2, 12.0);
      this.atlas.applyUv(sillLow, "crane_steel_red");
      crParts.push(sillLow);
      const braceA = MeshBuilder.CreateBox(`hp_xA_${sx}`, { width: 0.45, height: 0.45, depth: 13.0 }, this.scene);
      braceA.position.set(sx, 11.8, 12.0);
      braceA.rotation.x = 0.72;
      this.atlas.applyUv(braceA, "crane_steel_red");
      crParts.push(braceA);
      const braceB = MeshBuilder.CreateBox(`hp_xB_${sx}`, { width: 0.45, height: 0.45, depth: 13.0 }, this.scene);
      braceB.position.set(sx, 11.8, 12.0);
      braceB.rotation.x = -0.72;
      this.atlas.applyUv(braceB, "crane_steel_red");
      crParts.push(braceB);
    }
    // Portal crossbeam & upper apex A-frame tower
    const portalCross = MeshBuilder.CreateBox("hp_pCross", { width: 13.0, height: 1.6, depth: 1.6 }, this.scene);
    portalCross.position.set(-8, 11.5, 14.5);
    this.atlas.applyUv(portalCross, "crane_steel_red");
    crParts.push(portalCross);
    const apex = MeshBuilder.CreateBox("hp_apex", { width: 11.5, height: 1.6, depth: 1.5 }, this.scene);
    apex.position.set(-8, 30.8, 12.0);
    this.atlas.applyUv(apex, "crane_steel_red");
    crParts.push(apex);
    for (const sx of [-12.5, -3.5] as const) {
      const topPost = MeshBuilder.CreateBox(`hp_tp_${sx}`, { width: 0.85, height: 9.8, depth: 0.85 }, this.scene);
      topPost.position.set(sx, 26.2, 12.0);
      this.atlas.applyUv(topPost, "crane_steel_red");
      crParts.push(topPost);
      // Diagonal forestay cables from apex down to horizontal boom tip
      const fStay = MeshBuilder.CreateBox(`hp_fs_${sx}`, { width: 0.24, height: 0.24, depth: 23.0 }, this.scene);
      fStay.position.set(sx * 0.1 + (-8) * 0.9, 26.0, 22.8);
      fStay.rotation.x = 0.44;
      this.atlas.applyUv(fStay, "crane_steel_red");
      crParts.push(fStay);
    }
    // Long horizontal ship-to-shore boom spanning seaward over harbor water!
    const boom = MeshBuilder.CreateBox("hp_crBoom", { width: 3.2, height: 1.55, depth: 38.0 }, this.scene);
    boom.position.set(-8, 21.4, 21.0);
    this.atlas.applyUv(boom, "crane_steel_red");
    crParts.push(boom);

    // Secondary terracotta container stack (`東華貨櫃 PORT`) adding authentic color contrast (shifted left clear of blue stack!)
    for (const [ox, oy, oz] of [[-14.5, 1.9, -15.5], [-14.5, 4.5, -15.5], [6.2, 1.9, -11.5]] as const) {
      const oc = MeshBuilder.CreateBox(`hp_cO_${ox}_${oy}_${oz}`, { width: 6.1, height: 2.6, depth: 2.45 }, this.scene);
      oc.position.set(ox, oy, oz);
      applyContainerUv(oc, "container_side_orange", 6.1, 2.6, 2.45);
      crParts.push(oc);
    }

    // Iconic red/white 花蓮港紅燈塔 breakwater lighthouse on jetty (M5.0: open exposed lantern room!)
    const lhTower = MeshBuilder.CreateCylinder("hp_lighthouse", { diameterTop: 2.95, diameterBottom: 5.0, height: 15.8, tessellation: 16 }, this.scene);
    lhTower.position.set(34.0, 9.0, 24.0);
    this.atlas.applyUv(lhTower, "lighthouse_stripe");
    crParts.push(lhTower);
    const lhGallery = MeshBuilder.CreateCylinder("hp_lhGal", { diameter: 4.15, height: 0.45, tessellation: 16 }, this.scene);
    lhGallery.position.set(34.0, 17.05, 24.0);
    this.atlas.applyUv(lhGallery, "wiper_trim");
    crParts.push(lhGallery);
    const lhCap = MeshBuilder.CreateCylinder("hp_lhCap", { diameterTop: 0.4, diameterBottom: 3.55, height: 2.2, tessellation: 14 }, this.scene);
    lhCap.position.set(34.0, 20.45, 24.0);
    this.atlas.applyUv(lhCap, "crane_steel_red");
    crParts.push(lhCap);

    const craneLh = mergeSafely(crParts, "hp_craneAndLighthouse");
    craneLh.material = this.atlas.material;
    craneLh.parent = node;

    // Draw 5: Unoccluded glowing warm-white lantern glass room + crisp concentric Fresnel lens rings!
    const beacon = MeshBuilder.CreateCylinder("hp_lhBeacon", { diameter: 2.75, height: 2.25, tessellation: 16 }, this.scene);
    beacon.position.set(34.0, 18.25, 24.0);
    beacon.material = glowMat;
    beacon.parent = node;
    this.hualienBeaconMesh = beacon;

    // Clean concentric glowing Fresnel lens collar wrapping the lantern glass (no opaque propeller bars!)
    const ringA = MeshBuilder.CreateTorus("hp_lhRingA", { diameter: 3.12, thickness: 0.24, tessellation: 18 }, this.scene);
    ringA.position.set(34.0, 18.25, 24.0);
    const ringB = MeshBuilder.CreateTorus("hp_lhRingB", { diameter: 2.98, thickness: 0.16, tessellation: 18 }, this.scene);
    ringB.position.set(34.0, 18.78, 24.0);
    const flareHalo = mergeSafely([ringA, ringB], "hp_lhBeaconFlare");
    flareHalo.material = glowMat;
    flareHalo.parent = node;
    flareHalo.isPickable = false;
    flareHalo.setEnabled(false);
    this.hualienBeaconFlareMesh = flareHalo;

    // M6.1: Pivot prepared for lazy rotating volumetric light cones + soft radial halo
    const volPivot = new TransformNode("hp_lhVolumetricPivot", this.scene);
    volPivot.parent = node;
    volPivot.position.set(34.0, 18.25, 24.0);
    volPivot.setEnabled(false);
    this.hualienVolumetricPivot = volPivot;

    node.setEnabled(false);
    this.landmarkRoots.set("hualien_port", node);
  }

  /** Lazily create the single shared additive glow/beam material (`m6_additiveBeamMat`, ALPHA_ADD). */
  ensureAdditiveBeamMat(): StandardMaterial {
    if (this.additiveBeamMat) return this.additiveBeamMat;
    const tex = new DynamicTexture("m6_additiveBeamTex", { width: 256, height: 256 }, this.scene, false);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 256);
    const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
    grad.addColorStop(0.0, "rgba(255, 232, 168, 0.92)");
    grad.addColorStop(0.32, "rgba(255, 206, 118, 0.48)");
    grad.addColorStop(0.72, "rgba(255, 182, 86, 0.14)");
    grad.addColorStop(1.0, "rgba(255, 170, 70, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    tex.update(false);

    const mat = new StandardMaterial("m6_additiveBeamMat", this.scene);
    mat.diffuseColor = Color3.Black();
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.emissiveColor = new Color3(1.0, 0.84, 0.50);
    mat.alpha = 0.72;
    mat.alphaMode = Engine.ALPHA_ADD;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    this.additiveBeamTex = tex;
    this.additiveBeamMat = mat;
    return mat;
  }

  /** Enable M6.1/M6.4 rotating open-ended dual volumetric warm-gold lighthouse beams + soft radial halo (+1 shared mat max). */
  setVolumetricBeaconEnabled(enabled: boolean): void {
    this.volumetricBeaconEnabled = enabled;
    if (enabled && this.hualienVolumetricPivot && !this.hualienVolumetricCones) {
      const mat = this.ensureAdditiveBeamMat();
      const coneParts: Mesh[] = [];
      for (const side of [-1, 1] as const) {
        // Open-ended cone (cap: Mesh.NO_CAP) with subdivisions for smooth quadratic fade to exact 0 at far tip!
        const coneH = 38.0;
        const cone = MeshBuilder.CreateCylinder(
          `hp_lhVolCone_${side}`,
          {
            diameterTop: 0.45,
            diameterBottom: 10.6,
            height: coneH,
            tessellation: 20,
            subdivisions: 6,
            cap: Mesh.NO_CAP,
            sideOrientation: Mesh.DOUBLESIDE,
          },
          this.scene,
        );
        // Bake vertex-color taper: bright warm-gold at apex (+coneH/2) -> exact black (0 additive) at open far tip (-coneH/2)!
        const pos = cone.getVerticesData("position");
        if (pos) {
          const n = pos.length / 3;
          const cols = new Float32Array(n * 4);
          for (let i = 0; i < n; i++) {
            const ly = pos[i * 3 + 1]!;
            const t = Math.max(0, Math.min(1, (ly + coneH * 0.5) / coneH));
            const fade = Math.pow(t, 2.35);
            cols[i * 4 + 0] = 1.0 * fade;
            cols[i * 4 + 1] = 0.88 * fade;
            cols[i * 4 + 2] = 0.56 * fade;
            cols[i * 4 + 3] = 1.0;
          }
          cone.setVerticesData("color", cols);
        }
        cone.rotation.z = side > 0 ? Math.PI * 0.5 - 0.10 : -Math.PI * 0.5 + 0.10;
        cone.position.set(side * 19.2, -1.6, 0);
        coneParts.push(cone);
      }
      const mergedCones = mergeSafely(coneParts, "hp_lhVolumetricCones");
      mergedCones.material = mat;
      mergedCones.parent = this.hualienVolumetricPivot;
      mergedCones.isPickable = false;
      this.hualienVolumetricCones = mergedCones;

      const halo = MeshBuilder.CreatePlane("hp_lhVolumetricHalo", { width: 11.5, height: 11.5 }, this.scene);
      halo.material = mat;
      halo.parent = this.hualienVolumetricPivot;
      halo.isPickable = false;
      this.hualienVolumetricHalo = halo;
    }
    this.applyAtmosphere(false);
  }

  private buildChishangPaddies(trimMat: StandardMaterial): void {
    const spec = EAST_TAIWAN_M4_LANDMARKS.find((l) => l.id === "chishang_paddies")!;
    const node = new TransformNode("m4_landmark_chishang_paddies", this.scene);
    node.parent = this.root;
    const baseY = this.getGroundY(spec.centerXZ.x, spec.centerXZ.z);
    node.position.set(spec.centerXZ.x, baseY, spec.centerXZ.z);

    // Draw 1: Authentic terraced multi-plot `池上伯朗大道` paddies + narrow paved asphalt farm lane!
    const groundParts: Mesh[] = [];
    // Wide flat terraced golden-green rice paddies left & right of the farm lane
    const paddyL = MeshBuilder.CreateBox("cs_paddyL", { width: 58, height: 0.28, depth: 92 }, this.scene);
    paddyL.position.set(-32, 0.08, 0);
    this.atlas.applyUv(paddyL, "paddy_terraced_grid");
    groundParts.push(paddyL);
    const paddyR = MeshBuilder.CreateBox("cs_paddyR", { width: 58, height: 0.28, depth: 92 }, this.scene);
    paddyR.position.set(32, 0.02, 0);
    this.atlas.applyUv(paddyR, "paddy_terraced_grid");
    groundParts.push(paddyR);
    // Actual narrow paved rural asphalt farm lane bisecting the paddies (aligned along Z!)
    const farmLane = MeshBuilder.CreateBox("cs_farmLane", { width: 5.8, height: 0.34, depth: 92 }, this.scene);
    farmLane.position.set(0, 0.17, 0);
    farmLane.rotation.y = Math.PI * 0.5;
    this.atlas.applyUv(farmLane, "rural_farm_lane");
    // Swap dimensions so rotated box stays 5.8 wide in X and extends far along Z into valley fog!
    groundParts.push(
      (() => {
        farmLane.dispose();
        const lane = MeshBuilder.CreateBox("cs_farmLane2", { width: 230, height: 0.34, depth: 5.8 }, this.scene);
        this.atlas.applyUv(lane, "rural_farm_lane");
        lane.rotation.y = Math.PI * 0.5;
        lane.position.set(0, 0.17, 68);
        return lane;
      })(),
    );
    // Grounded wooden pastoral sign (`池上稻浪・奉茶樹`) beside the paved lane shoulder
    const signBoard = MeshBuilder.CreateBox("cs_signBoard", { width: 3.4, height: 1.9, depth: 0.18 }, this.scene);
    signBoard.position.set(-5.2, 2.05, -10.5);
    this.atlas.applyUvFrontZ(signBoard, "pastoral_sign_chishang", 3.4, 1.9);
    groundParts.push(signBoard);
    const atlasGround = mergeSafely(groundParts, "cs_paddiesAndLane");
    atlasGround.material = this.atlas.material;
    atlasGround.parent = node;

    // Draw 2: Raised earthen dirt bunds (`田埂`), concrete irrigation ditch (`水圳`),
    // wooden sign posts/roof cap & upgraded gnarled branching `奉茶樹` w/ 8 broadleaf clusters!
    const detailParts: Mesh[] = [];
    // Concrete irrigation ditch (`水圳`) running beside the farm lane left shoulder + crossing slab
    const ditchL = vtx(MeshBuilder.CreateBox("cs_ditchL", { width: 0.26, height: 0.48, depth: 112 }, this.scene), "#9AA4AF");
    ditchL.position.set(-3.12, 0.24, 10);
    detailParts.push(ditchL);
    const ditchR = vtx(MeshBuilder.CreateBox("cs_ditchR", { width: 0.26, height: 0.48, depth: 112 }, this.scene), "#9AA4AF");
    ditchR.position.set(-4.22, 0.24, 10);
    detailParts.push(ditchR);
    const ditchFloor = vtx(MeshBuilder.CreateBox("cs_ditchFlr", { width: 1.36, height: 0.14, depth: 112 }, this.scene), "#7C8794");
    ditchFloor.position.set(-3.67, 0.08, 10);
    detailParts.push(ditchFloor);
    const ditchWater = vtx(MeshBuilder.CreateBox("cs_ditchW", { width: 0.84, height: 0.16, depth: 112 }, this.scene), "#3B7080");
    ditchWater.position.set(-3.67, 0.22, 10);
    detailParts.push(ditchWater);
    const ditchBridge = vtx(MeshBuilder.CreateBox("cs_ditchBrg", { width: 1.85, height: 0.14, depth: 3.4 }, this.scene), "#B0B9C2");
    ditchBridge.position.set(-3.67, 0.48, -10.5);
    detailParts.push(ditchBridge);
    // Raised dirt bunds (`田埂`) crossing the paddies
    for (const bz of [-28, -8, 12, 32] as const) {
      const bL = vtx(MeshBuilder.CreateBox(`cs_bL_${bz}`, { width: 58, height: 0.34, depth: 0.65 }, this.scene), "#6A5D3B");
      bL.position.set(-33, 0.22, bz);
      detailParts.push(bL);
      const bR = vtx(MeshBuilder.CreateBox(`cs_bR_${bz}`, { width: 58, height: 0.34, depth: 0.65 }, this.scene), "#6A5D3B");
      bR.position.set(32, 0.16, bz);
      detailParts.push(bR);
    }
    // Sign twin timber posts + pitched wood rain cap
    for (const px of [-6.5, -3.9] as const) {
      const post = vtx(MeshBuilder.CreateBox(`cs_sp_${px}`, { width: 0.20, height: 3.1, depth: 0.20 }, this.scene), "#4E3422");
      post.position.set(px, 1.55, -10.5);
      detailParts.push(post);
    }
    const signCap = vtx(MeshBuilder.CreateBox("cs_sCap", { width: 4.0, height: 0.16, depth: 0.56 }, this.scene), "#4A301F");
    signCap.position.set(-5.2, 3.12, -10.5);
    detailParts.push(signCap);

    // Gnarled branching `奉茶樹` trunk + 4 limbs + 8 varied-shade overlapping broadleaf clusters + contact shadow!
    const tx = -9.5, tz = -1.5;
    const shadow = vtx(MeshBuilder.CreateCylinder("cs_treeAo", { diameter: 9.2, height: 0.04, tessellation: 18 }, this.scene), "#363B22");
    shadow.position.set(tx + 0.6, 0.25, tz);
    detailParts.push(shadow);
    const trunk = vtx(MeshBuilder.CreateCylinder("cs_trunk", { diameterTop: 0.44, diameterBottom: 0.96, height: 4.4, tessellation: 10 }, this.scene), "#4F3B2B");
    trunk.position.set(tx, 2.2, tz);
    trunk.rotation.z = 0.06;
    detailParts.push(trunk);
    const limbs: readonly [number, number, number, number, number, number][] = [
      [tx - 1.2, 4.1, tz + 0.4, 0.62, 0.25, 2.8],
      [tx + 1.3, 4.2, tz - 0.3, -0.58, -0.22, 2.9],
      [tx + 0.2, 4.3, tz + 1.1, 0.15, 0.62, 2.4],
      [tx - 0.3, 4.0, tz - 1.1, -0.18, -0.58, 2.3],
    ];
    limbs.forEach(([lx, ly, lz, rz, rx, h], i) => {
      const bm = vtx(MeshBuilder.CreateCylinder(`cs_limb_${i}`, { diameterTop: 0.20, diameterBottom: 0.36, height: h, tessellation: 8 }, this.scene), "#594330");
      bm.position.set(lx, ly, lz);
      bm.rotation.set(rx, 0, rz);
      detailParts.push(bm);
    });
    const clusters: readonly [number, number, number, number, number, string][] = [
      [tx, 6.4, tz, 6.2, 3.2, "#467532"],
      [tx - 2.9, 5.5, tz + 0.8, 4.8, 2.6, "#396328"],
      [tx + 3.0, 5.6, tz - 0.6, 5.0, 2.7, "#507F38"],
      [tx - 1.4, 6.9, tz - 1.6, 4.5, 2.4, "#5A8A3E"],
      [tx + 1.5, 6.7, tz + 1.7, 4.4, 2.4, "#3E6B2B"],
      [tx + 0.3, 7.6, tz - 0.1, 4.2, 2.1, "#659344"],
      [tx - 3.6, 4.9, tz - 1.0, 3.8, 2.1, "#436E30"],
      [tx + 3.5, 4.8, tz + 1.4, 3.6, 2.0, "#355C26"],
    ];
    clusters.forEach(([lx, ly, lz, d, h, hex], i) => {
      const sp = vtx(MeshBuilder.CreateIcoSphere(`cs_cl_${i}`, { radius: d * 0.5, subdivisions: 2 }, this.scene), hex);
      sp.scaling.set(1.08, h / d, 0.96);
      sp.position.set(lx, ly, lz);
      detailParts.push(sp);
    });
    const treeAndBunds = mergeSafely(detailParts, "cs_teaTreeAndBunds");
    treeAndBunds.material = trimMat;
    treeAndBunds.parent = node;

    // Draw 3: Upgraded agricultural tractor (`農用曳引機`) w/ large rear tires, smaller front tires,
    // tapered red hood, chrome exhaust stack & 4-post rollbar canopy!
    const trParts: Mesh[] = [];
    const trChassis = vtx(MeshBuilder.CreateBox("cs_trCh", { width: 1.55, height: 0.46, depth: 3.1 }, this.scene), "#334155");
    trChassis.position.set(0, 0.72, 0);
    trParts.push(trChassis);
    const trHood = taperBox(vtx(MeshBuilder.CreateBox("cs_trHood", { width: 1.05, height: 0.78, depth: 1.85 }, this.scene), "#DC2626"), 0.86, 0.96, 1.0);
    trHood.position.set(0, 1.24, 0.65);
    trParts.push(trHood);
    const trGrille = vtx(MeshBuilder.CreateBox("cs_trGrl", { width: 0.86, height: 0.54, depth: 0.08 }, this.scene), "#1E293B");
    trGrille.position.set(0, 1.22, 1.58);
    trParts.push(trGrille);
    // Vertical chrome exhaust stack
    const exhaust = vtx(MeshBuilder.CreateCylinder("cs_trExh", { diameter: 0.11, height: 1.38, tessellation: 8 }, this.scene), "#CBD5E1");
    exhaust.position.set(0.42, 2.02, 1.02);
    trParts.push(exhaust);
    // Driver seat & rear implement box
    const seat = vtx(MeshBuilder.CreateBox("cs_trSeat", { width: 0.68, height: 0.55, depth: 0.55 }, this.scene), "#1E293B");
    seat.position.set(0, 1.38, -0.58);
    trParts.push(seat);
    const hitch = vtx(MeshBuilder.CreateBox("cs_trHitch", { width: 1.8, height: 0.52, depth: 0.75 }, this.scene), "#B45309");
    hitch.position.set(0, 0.76, -1.85);
    trParts.push(hitch);
    // 4-post rollbar canopy frame & roof
    for (const px of [-0.68, 0.68] as const) {
      for (const pz of [-1.05, -0.15] as const) {
        const rp = vtx(MeshBuilder.CreateCylinder(`cs_trP_${px}_${pz}`, { diameter: 0.075, height: 1.48, tessellation: 6 }, this.scene), "#334155");
        rp.position.set(px, 1.88, pz);
        trParts.push(rp);
      }
    }
    const canopy = vtx(MeshBuilder.CreateBox("cs_trCan", { width: 1.58, height: 0.12, depth: 1.38 }, this.scene), "#F8FAFC");
    canopy.position.set(0, 2.66, -0.60);
    trParts.push(canopy);
    // Large lugged rear tires + smaller steerable front tires w/ bright silver rims
    for (const sx of [-0.96, 0.96] as const) {
      const rw = vtx(MeshBuilder.CreateCylinder(`cs_rw_${sx}`, { diameter: 1.46, height: 0.48, tessellation: 14 }, this.scene), "#1E2226");
      rw.rotation.z = Math.PI / 2;
      rw.position.set(sx, 0.73, -0.82);
      trParts.push(rw);
      const rRim = vtx(MeshBuilder.CreateCylinder(`cs_rRim_${sx}`, { diameter: 0.78, height: 0.52, tessellation: 10 }, this.scene), "#CBD5E1");
      rRim.rotation.z = Math.PI / 2;
      rRim.position.set(sx, 0.73, -0.82);
      trParts.push(rRim);
      const fw = vtx(MeshBuilder.CreateCylinder(`cs_fw_${sx}`, { diameter: 0.86, height: 0.30, tessellation: 12 }, this.scene), "#1E2226");
      fw.rotation.z = Math.PI / 2;
      fw.position.set(sx * 0.82, 0.43, 1.05);
      trParts.push(fw);
      const fRim = vtx(MeshBuilder.CreateCylinder(`cs_fRim_${sx}`, { diameter: 0.44, height: 0.34, tessellation: 10 }, this.scene), "#CBD5E1");
      fRim.rotation.z = Math.PI / 2;
      fRim.position.set(sx * 0.82, 0.43, 1.05);
      trParts.push(fRim);
    }
    const tractor = mergeSafely(trParts, "cs_farmTractor");
    tractor.material = trimMat;
    tractor.parent = node;
    this.chishangTractorBase = { x: 1.4, y: 0.34, z: 6.5 };
    tractor.position.set(1.4, 0.34, 6.5);
    this.chishangTractorMesh = tractor;

    // Draw 4 (M5.0): 360° East Rift Valley Horizon Skirt, Mountain Ridge Ring (`中央山脈` + `海岸山脈`),
    // Distant Tree-Line & Utility-Pole Silhouette Band (+1 draw, +0 mats!)
    const hzParts: Mesh[] = [];
    // Broad golden-green valley floor transition ring closing the 420m tabletop edge 360°
    const valleyRing = vtx(
      MeshBuilder.CreateCylinder("cs_valleySkirt", { diameterTop: 340, diameterBottom: 380, height: 3.4, tessellation: 32 }, this.scene),
      "#7E8B4B",
    );
    valleyRing.position.set(0, -1.78, 0);
    hzParts.push(valleyRing);
    // 360° smooth East-Taiwan mountain ridge curtains (M6.1: tessellation 18 + averaged smooth normals
    // + vertical height-fog vertex tint eliminating Mach-band facets!)
    const segCount = 32;
    for (let i = 0; i < segCount; i++) {
      const ang = (i / segCount) * Math.PI * 2;
      const dist = 178 + ((i * 29) % 28);
      const px = Math.cos(ang) * dist;
      const pz = Math.sin(ang) * dist;
      const isCentralRange = Math.cos(ang) < 0;
      const baseH = isCentralRange ? 26 : 19;
      const h = baseH + Math.abs(Math.sin(i * 1.15 + 0.4)) * (isCentralRange ? 18 : 12);
      const spanW = 92 + ((i * 17) % 24);
      const ridge = MeshBuilder.CreateCylinder(
        `cs_rdg_${i}`,
        { diameterTop: spanW * 0.46, diameterBottom: spanW * 1.72, height: h, tessellation: 18 },
        this.scene,
      );
      ridge.scaling.set(1.38, 1.0, 0.76);
      ridge.position.set(px, h * 0.34 - 4.0, pz);
      ridge.rotation.y = ang + Math.PI * 0.5;
      ridge.createNormals(false);
      // Apply vertical height-fog vertex tint (blending base seamlessly into golden-hour valley mist!)
      const rPos = ridge.getVerticesData("position");
      if (rPos) {
        const cols = new Float32Array((rPos.length / 3) * 4);
        const crestC = Color3.FromHexString(isCentralRange ? "#5F6E6E" : "#647664");
        const mistC = Color3.FromHexString("#B4957A");
        for (let vi = 0; vi < rPos.length / 3; vi++) {
          const ly = rPos[vi * 3 + 1]!;
          const t = Math.max(0, Math.min(1, (ly + h * 0.5) / h));
          const blend = Math.pow(t, 0.85);
          cols[vi * 4 + 0] = mistC.r + (crestC.r - mistC.r) * blend;
          cols[vi * 4 + 1] = mistC.g + (crestC.g - mistC.g) * blend;
          cols[vi * 4 + 2] = mistC.b + (crestC.b - mistC.b) * blend;
          cols[vi * 4 + 3] = 1;
        }
        ridge.setVerticesData("color", cols);
      }
      hzParts.push(ridge);
    }
    // M6.1: Randomized scale & yaw across perimeter hedgerow instances wrapping far paddy edge
    for (let i = 0; i < 42; i++) {
      const ang = (i / 42) * Math.PI * 2;
      if (Math.abs(Math.sin(ang) - 1) < 0.025 && Math.cos(ang) > -0.1 && Math.cos(ang) < 0.1) continue;
      const hashA = ((i * 1103515245 + 12345) >>> 0) / 0xffffffff;
      const hashB = (((i + 17) * 1664525 + 1013904223) >>> 0) / 0xffffffff;
      const dist = 94 + hashA * 22;
      const rad = 4.6 + hashB * 4.2;
      const th = 2.8 + hashA * 2.8;
      const olivePalette = ["#445A36", "#4E653B", "#3B502F", "#566B41"];
      const clump = vtx(
        MeshBuilder.CreateIcoSphere(`cs_hzClump_${i}`, { radius: rad, subdivisions: 2 }, this.scene),
        olivePalette[i % olivePalette.length]!,
      );
      clump.scaling.set(1.15 + hashB * 0.55, th / (rad * 2), 0.78 + hashA * 0.35);
      clump.position.set(Math.cos(ang) * dist, th * 0.24 - 0.15, Math.sin(ang) * dist);
      clump.rotation.y = ang + hashB * Math.PI * 2;
      hzParts.push(clump);
    }
    // Subtle distant rural utility poles receding alongside the farm lane into valley haze
    for (let pz = 38; pz <= 118; pz += 26) {
      const up = vtx(MeshBuilder.CreateCylinder(`cs_hzPole_${pz}`, { diameter: 0.22, height: 6.8, tessellation: 6 }, this.scene), "#4C4740");
      up.position.set(4.8, 3.2, pz);
      hzParts.push(up);
      const arm = vtx(MeshBuilder.CreateBox(`cs_hzArm_${pz}`, { width: 1.5, height: 0.14, depth: 0.14 }, this.scene), "#4C4740");
      arm.position.set(4.8, 6.2, pz);
      hzParts.push(arm);
    }
    const horizonMesh = mergeSafely(hzParts, "cs_horizonMountains");
    horizonMesh.material = trimMat;
    horizonMesh.parent = node;

    node.setEnabled(false);
    this.landmarkRoots.set("chishang_paddies", node);
  }

  private buildChenggongHarbor(trimMat: StandardMaterial, glowMat: StandardMaterial): void {
    const spec = EAST_TAIWAN_M4_LANDMARKS.find((l) => l.id === "chenggong_harbor")!;
    const node = new TransformNode("m4_landmark_chenggong_harbor", this.scene);
    node.parent = this.root;
    const baseY = Math.max(1.8, this.getGroundY(spec.centerXZ.x, spec.centerXZ.z));
    node.position.set(spec.centerXZ.x, baseY, spec.centerXZ.z);

    // Draw 1: Weathered concrete pier deck w/ yellow safety edge striping (`harbor_concrete_apron`) + deep skirt
    const deck = MeshBuilder.CreateBox("cg_deck", { width: 64, height: 10.0, depth: 36 }, this.scene);
    deck.position.set(0, -4.4, 0);
    this.atlas.applyUv(deck, "harbor_concrete_apron");
    deck.material = this.atlas.material;
    deck.parent = node;

    // Draw 2: Full wrap-around dark slate-teal Pacific harbor water, seawall, bollards,
    // covered cold-chain auction roof, seafood totes, roll cage & auction clerk!
    const dockParts: Mesh[] = [];
    const water = vtx(MeshBuilder.CreateBox("cg_water", { width: 320, height: 0.4, depth: 320 }, this.scene), "#1B3B4B");
    water.position.set(0, -0.95, 34);
    dockParts.push(water);
    // Concrete seawall edge coping & 6 cast-iron mooring bollards (`繫船柱`)
    const coping = vtx(MeshBuilder.CreateBox("cg_coping", { width: 64, height: 0.45, depth: 1.2 }, this.scene), "#94A3B8");
    coping.position.set(0, 0.72, 17.5);
    dockParts.push(coping);
    for (let bx = -24; bx <= 24; bx += 9.6) {
      const bol = vtx(MeshBuilder.CreateCylinder(`cg_bol_${bx}`, { diameterTop: 0.48, diameterBottom: 0.64, height: 0.78, tessellation: 8 }, this.scene), "#334155");
      bol.position.set(bx, 1.12, 17.2);
      dockParts.push(bol);
    }
    // Covered cold-chain fish auction bay (corrugated steel roof + fascia + H-columns)
    const roof = vtx(MeshBuilder.CreateBox("cg_roof", { width: 26, height: 0.55, depth: 14 }, this.scene), "#0369A1");
    roof.position.set(-10, 5.8, -2);
    dockParts.push(roof);
    const fascia = vtx(MeshBuilder.CreateBox("cg_fascia", { width: 26.4, height: 0.48, depth: 14.4 }, this.scene), "#E0F2FE");
    fascia.position.set(-10, 5.45, -2);
    dockParts.push(fascia);
    for (let rx = -22; rx <= 2; rx += 2.4) {
      const rib = vtx(MeshBuilder.CreateBox(`cg_rib_${rx}`, { width: 0.28, height: 0.14, depth: 14.0 }, this.scene), "#0284C7");
      rib.position.set(rx, 6.12, -2);
      dockParts.push(rib);
    }
    for (const px of [-22, -10, 2] as const) {
      for (const pz of [-8, 4] as const) {
        const col = vtx(MeshBuilder.CreateBox(`cg_col_${px}_${pz}`, { width: 0.55, height: 5.8, depth: 0.55 }, this.scene), "#64748B");
        col.position.set(px, 2.9, pz);
        dockParts.push(col);
      }
    }
    // Cyan `-18.0°C` insulated seafood totes + steel roll cage staged on the bay apron!
    for (const [tx, tz] of [[-14, 0], [-12.2, 0], [-13.1, -2.2], [-6.5, 1.5], [-4.8, 1.5]] as const) {
      const tote = vtx(MeshBuilder.CreateBox(`cg_tote_${tx}_${tz}`, { width: 1.4, height: 0.92, depth: 1.1 }, this.scene), "#38BDF8");
      tote.position.set(tx, 1.06, tz);
      dockParts.push(tote);
      const lid = vtx(MeshBuilder.CreateBox(`cg_tLid_${tx}_${tz}`, { width: 1.46, height: 0.14, depth: 1.16 }, this.scene), "#E0F2FE");
      lid.position.set(tx, 1.58, tz);
      dockParts.push(lid);
    }
    // Wire roll cage frame next to truck tail-lift
    const rcBase = vtx(MeshBuilder.CreateBox("cg_rcB", { width: 1.05, height: 0.12, depth: 0.85 }, this.scene), "#475569");
    rcBase.position.set(-2.2, 0.72, -1.8);
    dockParts.push(rcBase);
    for (const sx of [-0.48, 0.48] as const) {
      for (const sz of [-0.38, 0.38] as const) {
        const rp = vtx(MeshBuilder.CreateBox(`cg_rcP_${sx}_${sz}`, { width: 0.06, height: 1.62, depth: 0.06 }, this.scene), "#64748B");
        rp.position.set(-2.2 + sx, 1.56, -1.8 + sz);
        dockParts.push(rp);
      }
    }
    const rcBox = vtx(MeshBuilder.CreateBox("cg_rcBox", { width: 0.82, height: 0.72, depth: 0.68 }, this.scene), "#0EA5E9");
    rcBox.position.set(-2.2, 1.14, -1.8);
    dockParts.push(rcBox);
    // Sculpted harbor auction clerk wearing hi-vis teal/yellow vest & cap!
    const clLegs = vtx(MeshBuilder.CreateBox("cg_clL", { width: 0.38, height: 0.82, depth: 0.24 }, this.scene), "#1E293B");
    clLegs.position.set(-8.2, 1.01, 2.2);
    dockParts.push(clLegs);
    const clTorso = vtx(MeshBuilder.CreateBox("cg_clT", { width: 0.46, height: 0.62, depth: 0.28 }, this.scene), "#FACC15");
    clTorso.position.set(-8.2, 1.72, 2.2);
    dockParts.push(clTorso);
    const clHead = vtx(MeshBuilder.CreateSphere("cg_clH", { diameter: 0.28, segments: 8 }, this.scene), "#EBC4A6");
    clHead.position.set(-8.2, 2.18, 2.2);
    dockParts.push(clHead);
    const clCap = vtx(MeshBuilder.CreateBox("cg_clC", { width: 0.30, height: 0.12, depth: 0.34 }, this.scene), "#0284C7");
    clCap.position.set(-8.2, 2.30, 2.22);
    dockParts.push(clCap);

    const dockMesh = mergeSafely(dockParts, "cg_auctionDock");
    dockMesh.material = trimMat;
    dockMesh.parent = node;

    // Draw 3: 2 sculpted East-Taiwan `鏢旗魚漁船` (billfish boats) w/ tapered bow hulls,
    // cabin windows, bow harpoon pulpits (`鏢台`) w/ steel railings, masts & outriggers!
    const boatParts: Mesh[] = [];
    for (const bx of [-10, 12] as const) {
      // Main stern/mid hull + tapered bow hull pointing along +Z
      const hullMid = MeshBuilder.CreateBox(`cg_hullM_${bx}`, { width: 4.4, height: 1.9, depth: 9.2 }, this.scene);
      hullMid.position.set(bx, 0.22, 22.8);
      this.atlas.applyUv(hullMid, "boat_hull_detailed");
      boatParts.push(hullMid);
      const hullBow = buildBoatBowHull(`cg_hullB_${bx}`, 4.4, 2.1, 5.2, this.scene);
      hullBow.position.set(bx, 0.32, 29.8);
      this.atlas.applyUv(hullBow, "boat_hull_detailed");
      boatParts.push(hullBow);
      // White wheelhouse cabin w/ dark tinted cabin windows
      const wheelhouse = MeshBuilder.CreateBox(`cg_wh_${bx}`, { width: 3.1, height: 2.3, depth: 4.2 }, this.scene);
      wheelhouse.position.set(bx, 2.25, 22.2);
      this.atlas.applyUv(wheelhouse, "boat_hull_detailed");
      boatParts.push(wheelhouse);
      const whRoof = MeshBuilder.CreateBox(`cg_whR_${bx}`, { width: 3.5, height: 0.22, depth: 4.8 }, this.scene);
      whRoof.position.set(bx, 3.45, 22.2);
      this.atlas.applyUv(whRoof, "boat_hull_white");
      boatParts.push(whRoof);
      // Iconic extending bow harpoon pulpit (`鏢台`) + steel guard railings!
      const pulpit = MeshBuilder.CreateBox(`cg_pul_${bx}`, { width: 0.58, height: 0.16, depth: 5.4 }, this.scene);
      pulpit.position.set(bx, 1.55, 32.8);
      this.atlas.applyUv(pulpit, "crane_steel_red");
      boatParts.push(pulpit);
      for (const rx of [-0.28, 0.28] as const) {
        const rail = MeshBuilder.CreateBox(`cg_pRail_${bx}_${rx}`, { width: 0.06, height: 0.06, depth: 5.2 }, this.scene);
        rail.position.set(bx + rx, 2.35, 32.8);
        this.atlas.applyUv(rail, "wiper_trim");
        boatParts.push(rail);
        for (const rz of [30.8, 32.8, 34.8] as const) {
          const post = MeshBuilder.CreateBox(`cg_pP_${bx}_${rx}_${rz}`, { width: 0.06, height: 0.85, depth: 0.06 }, this.scene);
          post.position.set(bx + rx, 1.95, rz);
          this.atlas.applyUv(post, "wiper_trim");
          boatParts.push(post);
        }
      }
      // Tall mast + cross yard + angled outrigger poles
      const mast = MeshBuilder.CreateCylinder(`cg_mast_${bx}`, { diameter: 0.22, height: 6.4, tessellation: 8 }, this.scene);
      mast.position.set(bx, 5.4, 22.4);
      this.atlas.applyUv(mast, "wiper_trim");
      boatParts.push(mast);
      const yard = MeshBuilder.CreateBox(`cg_yard_${bx}`, { width: 3.4, height: 0.14, depth: 0.14 }, this.scene);
      yard.position.set(bx, 7.2, 22.4);
      this.atlas.applyUv(yard, "wiper_trim");
      boatParts.push(yard);
    }
    const boats = mergeSafely(boatParts, "cg_billfishBoats");
    boats.material = this.atlas.material;
    boats.parent = node;

    // Draw 4: Cold-chain auction bay sign (`成功漁港 鏢旗魚拍賣 -18.0°C`)
    const sign = MeshBuilder.CreateBox("cg_auctionSign", { width: 7.4, height: 2.4, depth: 0.24 }, this.scene);
    sign.position.set(-10, 7.1, -9.1);
    this.atlas.applyUvFrontZ(sign, "auction_sign_chenggong", 7.4, 2.4);
    sign.material = this.atlas.material;
    sign.parent = node;

    // Draw 5: Dock overhead warm-white LED strip glow
    const glowBar = MeshBuilder.CreateBox("cg_ledStrip", { width: 22, height: 0.22, depth: 0.6 }, this.scene);
    glowBar.position.set(-10, 5.38, -2);
    glowBar.material = glowMat;
    glowBar.parent = node;

    // Draw 6 (M5.0): 8 thin-instanced cyan/white insulated seafood fish bins breaking up right foreground pier (+1 draw, +0 mats!)
    const binParts: Mesh[] = [];
    const binBody = vtx(MeshBuilder.CreateBox("cg_fBinB", { width: 1.38, height: 0.88, depth: 1.04 }, this.scene), "#2EA8D8");
    binBody.position.set(0, 0.44, 0);
    binParts.push(binBody);
    const binLid = vtx(MeshBuilder.CreateBox("cg_fBinL", { width: 1.44, height: 0.14, depth: 1.10 }, this.scene), "#EBF5FA");
    binLid.position.set(0, 0.94, 0);
    binParts.push(binLid);
    const binSkid = vtx(MeshBuilder.CreateBox("cg_fBinS", { width: 1.28, height: 0.10, depth: 0.94 }, this.scene), "#1E293B");
    binSkid.position.set(0, 0.05, 0);
    binParts.push(binSkid);
    const fishBinMaster = mergeSafely(binParts, "cg_fishBinsExtra");
    fishBinMaster.material = trimMat;
    fishBinMaster.parent = node;
    const binPlacements: readonly [number, number, number, number][] = [
      [13.8, 0.60, -8.5, 0.08],
      [15.6, 0.60, -8.4, -0.04],
      [17.4, 0.60, -8.6, 0.12],
      [14.7, 1.61, -8.45, 0.03],
      [12.4, 0.60, -2.5, 0.18],
      [14.2, 0.60, -2.1, -0.10],
      [18.8, 0.60, 1.2, 0.05],
      [20.6, 0.60, 1.3, -0.08],
    ];
    const binBuf = new Float32Array(binPlacements.length * 16);
    binPlacements.forEach(([bx, by, bz, ry], i) => {
      Matrix.RotationY(ry).multiply(Matrix.Translation(bx, by, bz)).copyToArray(binBuf, i * 16);
    });
    fishBinMaster.thinInstanceSetBuffer("matrix", binBuf, 16, false);
    fishBinMaster.thinInstanceCount = binPlacements.length;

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

    // M4.4: Soft moonlight twilight-blue night fill (#162238 sky/fog, #0f1a2c ground bounce)
    // and misty golden-violet horizon tint for golden_hour (`池上` Coastal Range!)
    if (s.phase === "night") {
      this.scene.clearColor = new Color4(0.086, 0.133, 0.220, 1); // #162238
      this.scene.fogMode = Scene.FOGMODE_EXP2;
      this.scene.fogDensity = Math.min(0.0028, s.fogDensityExp2);
      this.scene.fogColor.set(0.086, 0.133, 0.220);
    } else if (s.phase === "golden_hour") {
      // M5.0: Smooth warm golden-hour valley mist dissolving farm lane & apron perimeter seamlessly
      this.scene.clearColor = new Color4(0.68, 0.56, 0.46, 1);
      this.scene.fogMode = Scene.FOGMODE_EXP2;
      this.scene.fogDensity = 0.0072;
      this.scene.fogColor.set(0.70, 0.57, 0.46);
    } else {
      this.scene.clearColor = new Color4(s.skyHorizonRgb.r, s.skyHorizonRgb.g, s.skyHorizonRgb.b, 1);
      this.scene.fogMode = Scene.FOGMODE_EXP2;
      this.scene.fogDensity = s.fogDensityExp2;
      this.scene.fogColor.set(s.skyHorizonRgb.r, s.skyHorizonRgb.g, s.skyHorizonRgb.b);
      // WP20.5d: Typhoon / monsoon daylight — lift the crushed charcoal horizon fog (#454A50) to a luminous
      // misty blue-grey aerial-perspective haze matching the rain-sky dome, and cap EXP2 density so the forward
      // coastal massif keeps readable rock/forest relief instead of collapsing into a dead-flat #262628 slab.
      if (this.weatherKind === "monsoon_rain" || this.weatherKind === "light_rain") {
        const mist = { r: 0.60, g: 0.66, b: 0.72 };
        const k = this.weatherKind === "monsoon_rain" ? 0.72 : 0.5;
        const fr = s.skyHorizonRgb.r + (mist.r - s.skyHorizonRgb.r) * k;
        const fg = s.skyHorizonRgb.g + (mist.g - s.skyHorizonRgb.g) * k;
        const fb = s.skyHorizonRgb.b + (mist.b - s.skyHorizonRgb.b) * k;
        this.scene.fogColor.set(fr, fg, fb);
        this.scene.clearColor = new Color4(fr, fg, fb, 1);
        this.scene.fogDensity = Math.min(s.fogDensityExp2, 0.0027);
      }
    }

    const hemi = this.scene.lights.find((l): l is HemisphericLight => l instanceof HemisphericLight);
    if (hemi) {
      if (s.phase === "night") {
        hemi.intensity = 0.42;
        hemi.diffuse.set(0.32, 0.44, 0.68);
        hemi.groundColor.set(0.059, 0.102, 0.173); // #0f1a2c ground bounce
      } else {
        hemi.intensity = Math.max(0.24, s.hemisphericDiffuseIntensity * 0.80);
        // WP20.5d: brighter hemispheric sky fill on terrain under typhoon rain (no ambient crush on the massif)
        if (this.weatherKind === "monsoon_rain" || this.weatherKind === "light_rain") hemi.intensity = Math.max(hemi.intensity, 0.62);
        hemi.diffuse.set(
          Math.min(1, s.skyZenithRgb.r * 1.3 + 0.16),
          Math.min(1, s.skyZenithRgb.g * 1.25 + 0.16),
          Math.min(1, s.skyZenithRgb.b * 1.2 + 0.22),
        );
        hemi.groundColor.set(
          0.24 * s.hemisphericGroundIntensity + 0.18,
          0.26 * s.hemisphericGroundIntensity + 0.18,
          0.24 * s.hemisphericGroundIntensity + 0.18,
        );
      }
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
      sun.intensity = s.phase === "night" ? 0.52 : s.phase === "dusk" || s.phase === "golden_hour" ? 1.55 : 1.95;
      if (s.phase === "golden_hour" || s.phase === "dusk") {
        sun.diffuse.set(1.0, 0.72, 0.48);
      } else if (s.phase === "night") {
        sun.diffuse.set(0.46, 0.60, 0.86);
      } else {
        sun.diffuse.set(1.0, 0.96, 0.88);
      }
    }

    const emBoost = s.emissiveAutoFactor;
    for (const { mat, baseR, baseG, baseB } of this.glowMats) {
      const mult = 1.0 + emBoost * 0.28;
      mat.emissiveColor.set(
        Math.min(1.35, baseR * mult),
        Math.min(1.35, baseG * (emBoost > 0.2 ? mult * 0.94 : mult)),
        Math.min(1.35, baseB * (emBoost > 0.2 ? mult * 0.80 : mult)),
      );
    }

    // M5.0: Explicitly light up 花蓮港紅燈塔 beacon lantern glass + flare when dusk/night emissive active
    const beaconActive = emBoost >= 0.5 || s.phase === "dusk" || s.phase === "night";
    if (this.hualienBeaconMesh) {
      this.hualienBeaconMesh.setEnabled(true);
      this.hualienBeaconMesh.visibility = beaconActive ? 1.0 : 0.72;
    }
    if (this.hualienBeaconFlareMesh) {
      this.hualienBeaconFlareMesh.setEnabled(beaconActive);
    }
    if (this.hualienVolumetricPivot) {
      this.hualienVolumetricPivot.setEnabled(this.volumetricBeaconEnabled && beaconActive);
    }

    // M6.1: Lower night ambient bounce on T2B rear cargo doors (~35-45% luma) so red tail-lamps & tape pop!
    const t2Mat = this.scene.getMaterialByName("fleet_liveryMat") as { emissiveColor?: Color3 } | null;
    if (t2Mat?.emissiveColor) {
      if (!this.baseFleetEmissive) this.baseFleetEmissive = t2Mat.emissiveColor.clone();
      if (s.phase === "night") {
        t2Mat.emissiveColor.set(0.20, 0.22, 0.26);
      } else {
        t2Mat.emissiveColor.copyFrom(this.baseFleetEmissive);
      }
    }

    // M5.0/M6.1: Tone coastal shrubs & match hillside canopy night fog softly to terrain albedo!
    const folMat = this.scene.getMaterialByName("eastTaiwanFoliagePbrMat") as { albedoColor?: Color3; environmentIntensity?: number } | null;
    if (folMat?.albedoColor) {
      if (!this.baseFoliageAlbedo) this.baseFoliageAlbedo = folMat.albedoColor.clone();
      if (s.phase === "dusk") {
        folMat.albedoColor.set(0.28, 0.30, 0.27);
        if (typeof folMat.environmentIntensity === "number") folMat.environmentIntensity = 0.14;
      } else if (s.phase === "night") {
        folMat.albedoColor.set(0.14, 0.19, 0.24);
        if (typeof folMat.environmentIntensity === "number") folMat.environmentIntensity = 0.10;
      } else {
        folMat.albedoColor.copyFrom(this.baseFoliageAlbedo);
        if (typeof folMat.environmentIntensity === "number") folMat.environmentIntensity = 0.56;
      }
    }
    const bbMat = this.scene.getMaterialByName("eastTaiwanBillboardPbrMat") as { albedoColor?: Color3; environmentIntensity?: number } | null;
    if (bbMat?.albedoColor) {
      if (!this.baseBillboardAlbedo) this.baseBillboardAlbedo = bbMat.albedoColor.clone();
      if (s.phase === "dusk") {
        bbMat.albedoColor.set(0.32, 0.34, 0.31);
        if (typeof bbMat.environmentIntensity === "number") bbMat.environmentIntensity = 0.14;
      } else if (s.phase === "night") {
        bbMat.albedoColor.set(0.16, 0.21, 0.26);
        if (typeof bbMat.environmentIntensity === "number") bbMat.environmentIntensity = 0.10;
      } else {
        bbMat.albedoColor.copyFrom(this.baseBillboardAlbedo);
        if (typeof bbMat.environmentIntensity === "number") bbMat.environmentIntensity = 0.56;
      }
    }

    return s;
  }

  /** Step clock, rain ribbon, rear-wheel spray, 420m landmark culling, tractor spline, portal lamps & NPCs. */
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
    // WP20.5c-1: Hide `m4_rainStreakCone` whenever inside 1P cab so 4 vertical cylinder streaks
    // never drop straight across the dark cab header / rear-view mirror!
    const cab1pOn = Boolean(
      this.scene.getTransformNodeByName("m4_cab1pRoot")?.isEnabled() ||
      this.scene.getTransformNodeByName("m4_scooter1pRoot")?.isEnabled(),
    );
    const rain01 = this.lastSample.rainStreakIntensity01;
    const showRain = rain01 > 0.05 && !params.inTunnel && !cab1pOn;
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
        Matrix.Translation(
          params.playerX - fx * 2.15 + rx * side,
          params.playerY + 0.48,
          params.playerZ - fz * 2.15 + rz * side,
        ).copyToArray(this.sprayMatBuf, i * 16);
      });
      this.wheelSprayMesh.thinInstanceBufferUpdated("matrix");
    }

    // Distance-cull all 3 East-Taiwan landmarks strictly beyond 420 m!
    const prox = evaluateLandmarkProximity({ x: params.playerX, z: params.playerZ });
    this.lastProximity = prox;
    for (const [id, node] of this.landmarkRoots.entries()) {
      node.setEnabled(prox.activeZoneIds.includes(id));
    }
    if (this.portalLampRoot && this.portalAnchor) {
      const pd = Math.hypot(params.playerX - this.portalAnchor.x, params.playerZ - this.portalAnchor.z);
      this.portalLampRoot.setEnabled(pd <= 320);
    }

    if (prox.ambientAudioCueId && prox.ambientAudioCueId !== this.lastAmbientCue) {
      this.lastAmbientCue = prox.ambientAudioCueId;
      params.onLandmarkAudioCue?.(prox.ambientAudioCueId);
    } else if (!prox.ambientAudioCueId) {
      this.lastAmbientCue = null;
    }

    // M6.1: Rotate dual volumetric warm-gold lighthouse cones around Y at dusk/night!
    if (this.hualienVolumetricPivot?.isEnabled()) {
      this.hualienVolumetricPivot.rotation.y += Math.max(0.012, safeDt) * 0.72;
      if (this.hualienVolumetricHalo && this.scene.activeCamera) {
        const cam = this.scene.activeCamera;
        const hp = this.hualienVolumetricPivot.getAbsolutePosition();
        this.hualienVolumetricHalo.rotation.y = Math.atan2(cam.position.x - hp.x, cam.position.z - hp.z) - this.hualienVolumetricPivot.rotation.y;
      }
    }

    // Gentle agricultural tractor motion cleanly along `chishang_paddies` paved farm lane
    if (this.chishangTractorMesh && this.landmarkRoots.get("chishang_paddies")?.isEnabled()) {
      this.tractorPhase += safeDt * 0.22;
      const off = Math.sin(this.tractorPhase) * 14.0;
      this.chishangTractorMesh.position.set(
        this.chishangTractorBase.x,
        this.chishangTractorBase.y,
        this.chishangTractorBase.z + off,
      );
      this.chishangTractorMesh.rotation.y = Math.cos(this.tractorPhase) >= 0 ? 0 : Math.PI;
    }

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

  getHualienBeaconStatus(): { readonly visible: boolean; readonly flareEnabled: boolean; readonly volumetricConeEnabled: boolean; readonly emissiveAutoFactor: number; readonly activeAtDusk: boolean } {
    const emBoost = this.lastSample.emissiveAutoFactor;
    const vis = Boolean(this.hualienBeaconMesh?.isEnabled() && (this.hualienBeaconMesh?.isVisible ?? false));
    const flare = Boolean(this.hualienBeaconFlareMesh?.isEnabled());
    const vol = Boolean(this.hualienVolumetricPivot?.isEnabled() && this.hualienVolumetricCones?.isEnabled());
    return {
      visible: vis,
      flareEnabled: flare,
      volumetricConeEnabled: vol,
      emissiveAutoFactor: emBoost,
      activeAtDusk: vis && flare && emBoost >= 0.5,
    };
  }

  dispose(): void {
    this.root.dispose(false, true);
    this.rainConeMesh.dispose();
    this.wheelSprayMesh.dispose();
    this.rainMat.dispose();
    this.rainTex.dispose();
    this.additiveBeamMat?.dispose();
    this.additiveBeamTex?.dispose();
  }
}
