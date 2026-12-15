import {
  Scene, Vector3, MeshBuilder, StandardMaterial, Color3, VertexData, TransformNode,
  Curve3, Mesh, AbstractMesh, PhysicsAggregate, PhysicsShapeType, PhysicsMotionType, Quaternion,
  Texture, VertexBuffer,
} from "@babylonjs/core";
import {
  asphaltMaterial, grassMaterial, buildingMaterial, signMaterial, shopSignMaterial, solidMaterial, paddyMaterial, wetSandMaterial,
  sandMaterial, concreteMaterial, rockMaterial, corrugatedMaterial, rollerDoorMaterial, gravelMaterial, oceanMaterial,
  foamMaterial, metalMaterial, plateMaterial,
} from "./textures";
import { buildSceneryDetail } from "./scenery";
import { worldLeftFromYaw, worldRightFromYaw } from "./engine/coords";
import type { AssetManager, SpawnGlbTransform } from "./engine/assetManager";
import { MaterialRegistry } from "./engine/materialRegistry";
import { mergeNodeChildrenByMaterial, optimizeStaticWorldMeshes } from "./engine/meshOptimizer";
import { SignAtlas } from "./engine/signAtlas";

export interface DepotDef {
  id: string; nameZh: string; nameEn: string;
  sampleIndex: number; roadPoint: Vector3; tangent: Vector3; outward: Vector3;
  zoneCenter: Vector3; yaw: number;
}
export interface Collider { x: number; z: number; r: number; label: string }
export interface TrafficCar {
  node: TransformNode; indexFloat: number; speed: number; cruise: number;
  lane: number; pos: Vector3; yaw: number; len: number;
}
export interface ServicePointDef {
  id: string; labelZh: string; kind: "depot" | "fuel"; depotId?: string;
  x: number; z: number; radiusM: number; yaw: number;
}
export interface SpeedCameraDef {
  id: string; labelZh: string; x: number; z: number;
  limitKmh: number; radiusM: number; sampleIndex: number;
}
export interface ConeProp {
  node: TransformNode; x: number; z: number; knocked: boolean;
  fallDir: number; fallAmt: number; yaw: number;
}

// Canonical Babylon LH East Taiwan loop:
// North = +Z (Hualien), South = -Z (Chenggong), East = +X (Pacific Ocean), West = -X (Coastal Range).
// Driving +index (Hualien -> Fengbin -> Chenggong -> Taitung) heads SOUTH along the east coast (x ≈ +232),
// placing the Pacific Ocean (+X) on the driver's LEFT and Coastal Range mountains (-X) on the driver's RIGHT.
const CONTROL_POINTS: [number, number][] = [
  [0, 260], [120, 232], [212, 122], [232, -28], [172, -150],
  [58, -222], [-72, -232], [-182, -160], [-242, -38], [-212, 112], [-112, 212],
];

export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class World {
  scene: Scene;
  havokEnabled: boolean;
  samples: Vector3[] = [];
  tangents: Vector3[] = [];
  cumulative: number[] = [];
  totalLength = 0;
  roadHalfWidth = 7;
  depots: DepotDef[] = [];
  colliders: Collider[] = [];
  servicePoints: ServicePointDef[] = [];
  speedCameras: SpeedCameraDef[] = [];
  traffic: TrafficCar[] = [];
  cones: ConeProp[] = [];
  private oceanTex: Texture | null = null;
  private foamTex: Texture | null = null;
  private zoneDiscs = new Map<string, Mesh>();
  private zoneMatActive!: StandardMaterial;
  private zoneMatInactive!: StandardMaterial;
  private beacons = new Map<string, TransformNode>();
  private beaconArrows = new Map<string, any>();
  /** Meshes spawned from real binary .glb assets via AssetManager (exposed for ShadowCasterManager & QA). */
  glbPropMeshes: Mesh[] = [];
  time = 0;

  constructor(scene: Scene, havokEnabled: boolean) {
    this.scene = scene;
    this.havokEnabled = havokEnabled;
    this.buildRoadData();
    this.buildGroundAndOcean();
    this.buildRoadMesh();
    this.buildDepots();
    this.buildTempleAndGasStation();
    this.buildTowns();
    this.buildRiceAndHills();
    this.buildTreesAndRocks();
    this.buildSigns();
    this.buildKmPostsAndWarnings();
    this.buildSpeedCameras();
    this.buildTrafficAndCones();
    this.buildGuardrailsPolesBridgeStore();
    buildSceneryDetail(this);
    this.optimizeStaticMeshes();
  }

  private buildRoadData() {
    const pts = CONTROL_POINTS.map(([x, z]) => new Vector3(x, 0, z));
    const spline = Curve3.CreateCatmullRomSpline(pts, 720, true);
    const raw = spline.getPoints();
    // CreateCatmullRomSpline returns nbPoints * segments points; downsample to ~720 evenly spaced samples
    const stride = Math.max(1, Math.floor(raw.length / 720));
    this.samples = raw.filter((_, i) => i % stride === 0).slice(0, 720);
    if (this.samples.length < 720) this.samples = raw.filter((_, i) => i % stride === 0);
    const n = this.samples.length;
    this.tangents = [];
    this.cumulative = [0];
    for (let i = 0; i < n; i++) {
      const prev = this.samples[(i - 1 + n) % n];
      const next = this.samples[(i + 1) % n];
      const t = next.subtract(prev); t.y = 0; t.normalize();
      this.tangents.push(t);
      if (i > 0) this.cumulative.push(this.cumulative[i - 1] + this.samples[i].subtract(this.samples[i - 1]).length());
    }
    this.totalLength = this.cumulative[n - 1] + this.samples[0].subtract(this.samples[n - 1]).length();
  }

  wrapIdx(i: number): number { const n = this.samples.length; return ((i % n) + n) % n; }

  /** Driver's LEFT perpendicular in Babylon LH (on this CW loop = OUTSIDE / ocean side along 台11線). */
  perpAt(i: number): Vector3 {
    const l = worldLeftFromYaw(this.yawAt(i));
    return new Vector3(l.x, 0, l.z);
  }
  /** Driver's RIGHT perpendicular in Babylon LH (on this CW loop = INLAND / mountain side along 台11線). */
  rightAt(i: number): Vector3 {
    const r = worldRightFromYaw(this.yawAt(i));
    return new Vector3(r.x, 0, r.z);
  }
  yawAt(i: number): number {
    const t = this.tangents[this.wrapIdx(i)];
    return Math.atan2(t.x, t.z);
  }
  sampleAtFloat(f: number): { pos: Vector3; tangent: Vector3; perp: Vector3; yaw: number } {
    const n = this.samples.length;
    const wrapped = ((f % n) + n) % n;
    const i0 = Math.floor(wrapped); const i1 = (i0 + 1) % n; const frac = wrapped - i0;
    const pos = Vector3.Lerp(this.samples[i0], this.samples[i1], frac);
    const tangent = Vector3.Lerp(this.tangents[i0], this.tangents[i1], frac); tangent.y = 0; tangent.normalize();
    const perp = new Vector3(-tangent.z, 0, tangent.x).normalize();
    return { pos, tangent, perp, yaw: Math.atan2(tangent.x, tangent.z) };
  }
  nearestIndex(x: number, z: number, hint?: number): { index: number; dist: number; lateral: number } {
    const n = this.samples.length;
    let best = hint ?? 0; let bestD = Infinity;
    const search = (i: number) => {
      const s = this.samples[i];
      const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
      if (d < bestD) { bestD = d; best = i; }
    };
    if (hint !== undefined) {
      for (let k = -80; k <= 80; k++) search(this.wrapIdx(hint + k));
      if (Math.sqrt(bestD) > 70) { bestD = Infinity; for (let i = 0; i < n; i += 2) search(i); }
    } else { for (let i = 0; i < n; i++) search(i); }
    const s = this.samples[best]; const perp = this.perpAt(best);
    const lateral = (x - s.x) * perp.x + (z - s.z) * perp.z;
    return { index: best, dist: Math.sqrt(bestD), lateral };
  }
  private cumAt(i: number): number { const ii = this.wrapIdx(i); return ii === 0 ? 0 : this.cumulative[ii]; }
  arcDistance(a: number, b: number): number {
    let d = Math.abs(this.cumAt(b) - this.cumAt(a));
    return Math.min(d, this.totalLength - d);
  }
  forwardDistance(a: number, b: number): number {
    let d = this.cumAt(b) - this.cumAt(a);
    if (d < 0) d += this.totalLength;
    return d;
  }

  private buildRoadMesh() {
    const scene = this.scene; const n = this.samples.length;
    // gravel shoulder ribbon under the asphalt (readable beach/shoulder/grass zoning)
    {
      const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
      const half = this.roadHalfWidth + 3.4;
      for (let i = 0; i <= n; i++) {
        const idx = i % n; const p = this.samples[idx]; const perp = this.perpAt(idx);
        const cum = i === n ? this.totalLength : this.cumulative[idx];
        const l = p.add(perp.multiplyByFloats(-half, 0, -half));
        const r = p.add(perp.multiplyByFloats(half, 0, half));
        positions.push(l.x, 0.07, l.z, r.x, 0.07, r.z);
        normals.push(0, 1, 0, 0, 1, 0);
        uvs.push(0, cum / 8, 1, cum / 8);
        if (i < n) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; indices.push(a, c, b, b, c, d); }
      }
      const shoulder = new Mesh("roadShoulder", scene);
      const vd = new VertexData();
      vd.positions = positions; vd.normals = normals; vd.uvs = uvs; vd.indices = indices;
      vd.applyToMesh(shoulder);
      shoulder.material = gravelMaterial(scene);
      shoulder.receiveShadows = true;
      shoulder.isPickable = false;
    }
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let i = 0; i <= n; i++) {
      const idx = i % n; const p = this.samples[idx]; const perp = this.perpAt(idx);
      const cum = i === n ? this.totalLength : this.cumulative[idx];
      const l = p.add(perp.multiplyByFloats(-this.roadHalfWidth, 0, -this.roadHalfWidth));
      const r = p.add(perp.multiplyByFloats(this.roadHalfWidth, 0, this.roadHalfWidth));
      positions.push(l.x, 0.12, l.z, r.x, 0.12, r.z);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(0, cum / 14, 1, cum / 14);
      if (i < n) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; indices.push(a, c, b, b, c, d); }
    }
    const mesh = new Mesh("road", scene);
    const vd = new VertexData();
    vd.positions = positions; vd.normals = normals; vd.uvs = uvs; vd.indices = indices;
    vd.applyToMesh(mesh);
    mesh.material = asphaltMaterial(scene);
    mesh.receiveShadows = true;
    mesh.name = "roadMesh";
  }

  private buildGroundAndOcean() {
    const scene = this.scene;
    const ground = MeshBuilder.CreateGround("ground", { width: 1200, height: 950 }, scene);
    ground.position.set(-60, 0, 0);
    ground.material = grassMaterial(scene);
    ground.receiveShadows = true;
    if (this.havokEnabled) {
      try {
        const agg = new PhysicsAggregate(ground, PhysicsShapeType.BOX, { mass: 0, friction: 0.9 }, scene);
        agg.body.setMotionType(PhysicsMotionType.STATIC);
      } catch (e) { console.warn("[TTS] ground physics body failed", e); }
    }
    const oceanMat = oceanMaterial(scene);
    this.oceanTex = (((oceanMat as any).diffuseTexture ?? (oceanMat as any).albedoTexture) as Texture) ?? null;
    // Sea surface sits 8 mm above the beach so the waterline is a clean
    // intersection at x ~= 264.5, not a 14 cm cliff of sand/water.
    const ocean = MeshBuilder.CreateGround("ocean", { width: 602, height: 1200 }, scene);
    ocean.position.set(565, 0.168, 0); ocean.material = oceanMat;
    const sand = MeshBuilder.CreateBox("shore", { width: 18, height: 0.18, depth: 800 }, scene);
    sand.position.set(256, 0.07, 0); sand.material = sandMaterial(scene); sand.receiveShadows = true;
    // Wet-sand band: alpha gradient over the last 8 m of beach, dark and
    // specular at the wash, transparent towards the dry sand.
    const wet = MeshBuilder.CreatePlane("shoreWet", { width: 9.0, height: 800 }, scene);
    wet.rotation.x = Math.PI / 2;
    wet.position.set(260.5, 0.166, 0);
    wet.material = wetSandMaterial(scene, "shoreWet");
    wet.isPickable = false;
    // Alpha-blended foam ribbons sharing ONE single foam material & merged into one mesh
    const foamMat = foamMaterial(scene, "shoreFoam");
    foamMat.alpha = 0.44;
    this.foamTex = foamMat.diffuseTexture as Texture;
    const foamParts: Mesh[] = [];
    for (const [fx, fw, y] of [[263.6, 2.0, 0.176], [265.7, 1.4, 0.174], [264.0, 0.35, 0.178]] as [number, number, number][]) {
      const foam = MeshBuilder.CreatePlane("shoreFoam", { width: fw, height: 800 }, scene);
      foam.rotation.x = Math.PI / 2;
      foam.position.set(fx, y, 0);
      foam.material = foamMat;
      foamParts.push(foam);
    }
    const mergedFoam = Mesh.MergeMeshes(foamParts, true, true);
    if (mergedFoam) {
      mergedFoam.name = "shoreFoam";
      mergedFoam.material = foamMat;
      mergedFoam.isPickable = false;
      mergedFoam.receiveShadows = false;
    }
    // concrete seawall segments along the coast (gaps at the depot frontages),
    // merged into a single mesh
    {
      const seawallMat = concreteMaterial(scene, "seawall");
      const depotZs = [0.26, 0.52, 0.78].map((f) => this.samples[Math.floor(f * this.samples.length)].z);
      const segs: Mesh[] = [];
      for (let z = -340; z <= 340; z += 20) {
        if (depotZs.some((dz) => Math.abs(dz - z) < 46)) continue;
        const seg = MeshBuilder.CreateBox("seawallSeg", { width: 1.4, height: 1.15, depth: 19 }, scene);
        seg.material = seawallMat;
        seg.position.set(246.5, 0.55, z);
        segs.push(seg);
      }
      if (segs.length > 1) {
        const merged = Mesh.MergeMeshes(segs, true, true);
        if (merged) { merged.name = "seawall"; merged.material = seawallMat; merged.receiveShadows = true; }
      }
    }
  }

  private addDynamicProp(mesh: any, shape: PhysicsShapeType, mass: number) {
    if (!this.havokEnabled) return null;
    try {
      const agg = new PhysicsAggregate(mesh, shape, { mass, friction: 0.7 }, scene0(this.scene));
      agg.body.setMotionType(PhysicsMotionType.DYNAMIC);
      return agg.body;
    } catch (e) { return null; }
  }

  private buildDepots() {
    const scene = this.scene;
    const defs = [
      { id: "hualien", zh: "花蓮", en: "Hualien", frac: 0.0 },
      { id: "fengbin", zh: "豐濱", en: "Fengbin", frac: 0.26 },
      { id: "chenggong", zh: "成功", en: "Chenggong", frac: 0.52 },
      { id: "taitung", zh: "臺東", en: "Taitung", frac: 0.78 },
    ];
    const concreteMat = concreteMaterial(scene, "depotConcrete", "#a3a39b");
    const wallMats = [
      buildingMaterial(scene, "depotWallA", "#b8b0a0", 2, 6),
      buildingMaterial(scene, "depotWallB", "#a8b4b8", 2, 6),
      buildingMaterial(scene, "depotWallC", "#c0b498", 2, 6),
      buildingMaterial(scene, "depotWallD", "#b0a8b0", 2, 6),
    ];
    const roofMat = corrugatedMaterial(scene, "depotRoof", "#74503e");
    const doorMats = defs.map((d) => rollerDoorMaterial(scene, "rollerDoor_" + d.id));
    const trimMat = solidMaterial(scene, "depotTrimMat", "#3c4147");
    const officeGlassMat = solidMaterial(scene, "officeGlassMat", "#24384a");
    officeGlassMat.specularColor = new Color3(0.5, 0.6, 0.7);
    const crateMat = solidMaterial(scene, "crateMat", "#a87c4f");
    const barrelMat = solidMaterial(scene, "barrelMat", "#2e6da4");

    for (let di = 0; di < defs.length; di++) {
      const def = defs[di];
      const idx = Math.floor(def.frac * this.samples.length) % this.samples.length;
      const roadPoint = this.samples[idx].clone();
      const tangent = this.tangents[idx].clone();
      const perp = this.perpAt(idx);
      const outward = perp.multiplyByFloats(-1, 0, -1).normalize();
      const yaw = Math.atan2(tangent.x, tangent.z);
      const zoneCenter = roadPoint.add(outward.multiplyByFloats(15, 0, 15)); zoneCenter.y = 0;
      this.depots.push({ id: def.id, nameZh: def.zh, nameEn: def.en, sampleIndex: idx, roadPoint, tangent, outward: outward.clone(), zoneCenter, yaw });

      const root = new TransformNode("depot_" + def.id, scene);
      root.position.copyFrom(roadPoint); root.rotation.y = yaw;

      // Concrete depot apron cleanly abutting the road edge (road spans local x = -7..+7 at y = 0.12;
      // apron spans x = +7.15..+33.15 so there is ZERO coplanar overlap / z-fighting with the asphalt).
      const pad = MeshBuilder.CreateBox("pad", { width: 26, height: 0.14, depth: 48 }, scene);
      pad.material = concreteMat; pad.receiveShadows = true; pad.position.set(20.15, 0.05, 0); pad.parent = root;

      const wh = MeshBuilder.CreateBox("warehouse", { width: 13, height: 8, depth: 22 }, scene);
      wh.material = wallMats[di % wallMats.length]; wh.position.set(31, 4, 0); wh.parent = root; wh.receiveShadows = true;
      const roof = MeshBuilder.CreateBox("whroof", { width: 14.5, height: 0.7, depth: 23.5 }, scene);
      roof.material = roofMat; roof.position.set(31, 8.35, 0); roof.parent = root;
      const door = MeshBuilder.CreateBox("door", { width: 0.3, height: 5.5, depth: 9 }, scene);
      door.material = doorMats[di]; door.position.set(24.4, 2.8, 0); door.parent = root;
      // parapet lip, corner columns, office window strip beside the roller door, drainpipe
      for (const [pw, pd, px, pz] of [[14.6, 0.35, 31, -11.6], [14.6, 0.35, 31, 11.6], [0.35, 23.6, 24, 0], [0.35, 23.6, 38, 0]] as [number, number, number, number][]) {
        const par = MeshBuilder.CreateBox("whParapet", { width: pw, height: 0.55, depth: pd }, scene);
        par.material = trimMat; par.position.set(px, 8.85, pz); par.parent = root;
      }
      for (const cz of [-10.8, 10.8]) {
        const col = MeshBuilder.CreateBox("whColumn", { width: 0.5, height: 8, depth: 0.5 }, scene);
        col.material = trimMat; col.position.set(24.6, 4, cz); col.parent = root;
      }
      for (let wi = 0; wi < 3; wi++) {
        const winF = MeshBuilder.CreateBox("officeWinFrame", { width: 0.18, height: 1.5, depth: 2.2 }, scene);
        winF.material = trimMat; winF.position.set(24.45, 6.4, -7.5 + wi * 2.8); winF.parent = root;
        const winG = MeshBuilder.CreateBox("officeWinGlass", { width: 0.12, height: 1.3, depth: 1.9 }, scene);
        winG.material = officeGlassMat; winG.position.set(24.4, 6.4, -7.5 + wi * 2.8); winG.parent = root;
      }
      const gutter = MeshBuilder.CreateCylinder("whGutter", { diameter: 0.16, height: 22, tessellation: 8 }, scene);
      gutter.material = trimMat; gutter.rotation.x = Math.PI / 2; gutter.position.set(24.3, 8.15, 0); gutter.parent = root;
      const downpipe = MeshBuilder.CreateCylinder("whDownpipe", { diameter: 0.14, height: 8, tessellation: 8 }, scene);
      downpipe.material = trimMat; downpipe.position.set(24.3, 4, -10.9); downpipe.parent = root;
      // rooftop vent stack
      const vent = MeshBuilder.CreateCylinder("whVent", { diameter: 0.7, height: 1.6, tessellation: 10 }, scene);
      vent.material = trimMat; vent.position.set(31, 9.3, -6); vent.parent = root;
      const sign = MeshBuilder.CreatePlane("depotSign", { width: 11, height: 3.4 }, scene);
      SignAtlas.forScene(scene).applyHighwaySign(sign, [`${def.zh}貨運站`], def.en.toUpperCase());
      sign.position.set(24.25, 6.6, 0); sign.rotation.y = Math.PI / 2; sign.parent = root;

      const rotQ = Quaternion.RotationAxis(new Vector3(0, 1, 0), yaw);
      const toWorld = (ox: number, oz: number) => roadPoint.clone().addInPlace(new Vector3(ox, 0, oz).applyRotationQuaternion(rotQ));

      const crateOffsets: [number, number, number][] = [[20, -14, 0], [21.4, -12.4, 0], [20.2, -12.5, 1.15], [19, 14, 0], [20.5, 15.6, 0], [24.5, -16, 0]];
      for (const [ox, oz, oy] of crateOffsets) {
        const crate = MeshBuilder.CreateBox("crate", { width: 1.15, height: 1.15, depth: 1.15 }, scene);
        crate.material = crateMat;
        const wp = toWorld(ox, oz); wp.y = 0.12 + 0.58 + oy;
        crate.position.copyFrom(wp); crate.rotation.y = yaw + ox * 0.01;
        if (oy === 0) this.colliders.push({ x: wp.x, z: wp.z, r: 1.0, label: "crates" });
      }
      for (const [ox, oz] of [[22, 10], [23.2, 11.6], [21, 18]] as [number, number][]) {
        const barrel = MeshBuilder.CreateCylinder("barrel", { diameter: 0.85, height: 1.35, tessellation: 12 }, scene);
        barrel.material = barrelMat;
        const wp = toWorld(ox, oz); wp.y = 0.8;
        barrel.position.copyFrom(wp);
        this.colliders.push({ x: wp.x, z: wp.z, r: 0.8, label: "barrels" });
      }

      // weighbridge (地磅) cleanly inside the depot apron (local x = 9.0..13.2, completely off the -7..+7 highway!)
      const wb = MeshBuilder.CreateBox("weighbridge", { width: 4.2, height: 0.14, depth: 14 }, scene);
      wb.material = solidMaterial(scene, "weighMat", "#474c52");
      wb.position.set(11.1, 0.16, 0); wb.parent = root; wb.receiveShadows = true;
      for (const ez of [-7.1, 7.1]) {
        const edge = MeshBuilder.CreateBox("weighEdge", { width: 4.3, height: 0.16, depth: 0.35 }, scene);
        edge.material = solidMaterial(scene, "weighEdgeMat", "#d9a400", { emissive: "#5c4300" });
        edge.position.set(11.1, 0.17, ez); edge.parent = root;
      }
      // pallet stacks with cardboard boxes (neatly placed on the opposite bay side, clear of the GLB container stack)
      const palletMat = solidMaterial(scene, "palletMat", "#9a7a52");
      const cardMat = solidMaterial(scene, "cardboardMat", "#b89a6e");
      for (const [px, pz] of [[21.5, -10.5], [23.8, -11.2], [22, 19.5]] as [number, number][]) {
        const wp0 = toWorld(px, pz);
        const pal = MeshBuilder.CreateBox("pallet", { width: 1.8, height: 0.16, depth: 1.8 }, scene);
        pal.material = palletMat; pal.position.set(wp0.x, 0.2, wp0.z); pal.rotation.y = yaw;
        for (let si = 0; si < 3; si++) { // deck boards on top of the pallet
          const board = MeshBuilder.CreateBox("palletBoard", { width: 1.8, height: 0.05, depth: 0.34 }, scene);
          board.material = palletMat;
          const bp2 = toWorld(px, pz - 0.6 + si * 0.6);
          board.position.set(bp2.x, 0.3, bp2.z); board.rotation.y = yaw;
        }
        for (let bi = 0; bi < 3; bi++) {
          const bx = MeshBuilder.CreateBox("palletBox", { width: 1.5, height: 0.85, depth: 1.5 }, scene);
          bx.material = cardMat;
          const bp = toWorld(px + (bi % 2) * 0.08 - 0.04, pz + (bi === 2 ? 0.06 : -0.04));
          bx.position.set(bp.x, 0.72 + bi * 0.87, bp.z); bx.rotation.y = yaw + bi * 0.09;
        }
        this.colliders.push({ x: wp0.x, z: wp0.z, r: 1.7, label: "pallets" });
      }
      // Container yard collider footprint (populated by real GLB taiwan-freight-container.glb via loadGlbProps!)
      const contC = toWorld(25.4, -19.5);
      this.colliders.push({ x: contC.x, z: contC.z, r: 6.5, label: "containers" });
      // forklift at the two fishing-harbour depots
      if (di === 0 || di === 2) {
        const flRoot = new TransformNode("forklift_" + def.id, scene);
        const fp = toWorld(24, 13.5);
        flRoot.position.set(fp.x, 0.12, fp.z); flRoot.rotation.y = yaw + 0.8;
        const flMat = solidMaterial(scene, "forkliftMat", "#d9a400");
        const flDark = solidMaterial(scene, "forkliftDark", "#2b2e33");
        const flBody = MeshBuilder.CreateBox("forkBody", { width: 1.1, height: 0.85, depth: 2.3 }, scene);
        flBody.material = flMat; flBody.position.y = 0.65; flBody.parent = flRoot;
        for (const sx of [-0.48, 0.48]) {
          const mast = MeshBuilder.CreateBox("forkMast", { width: 0.14, height: 2.6, depth: 0.14 }, scene);
          mast.material = flDark; mast.position.set(sx, 1.5, 1.25); mast.parent = flRoot;
          const post = MeshBuilder.CreateBox("forkGuardPost", { width: 0.1, height: 1.5, depth: 0.1 }, scene);
          post.material = flDark; post.position.set(sx, 1.8, -0.7); post.parent = flRoot;
          const fork = MeshBuilder.CreateBox("forkTine", { width: 0.14, height: 0.06, depth: 1.1 }, scene);
          fork.material = flDark; fork.position.set(sx, 0.12, 1.75); fork.parent = flRoot;
        }
        const guardTop = MeshBuilder.CreateBox("forkGuardTop", { width: 1.15, height: 0.1, depth: 1.4 }, scene);
        guardTop.material = flDark; guardTop.position.set(0, 2.55, -0.35); guardTop.parent = flRoot;
        // mast crossbar, seat, steering column/wheel, counterweight, exhaust
        const mastBar = MeshBuilder.CreateBox("forkMastBar", { width: 1.1, height: 0.16, depth: 0.12 }, scene);
        mastBar.material = flDark; mastBar.position.set(0, 2.7, 1.25); mastBar.parent = flRoot;
        const seat = MeshBuilder.CreateBox("forkSeat", { width: 0.55, height: 0.14, depth: 0.5 }, scene);
        seat.material = flDark; seat.position.set(0, 1.15, -0.45); seat.parent = flRoot;
        const seatBack = MeshBuilder.CreateBox("forkSeatBack", { width: 0.55, height: 0.6, depth: 0.13 }, scene);
        seatBack.material = flDark; seatBack.position.set(0, 1.5, -0.68); seatBack.rotation.x = 0.18; seatBack.parent = flRoot;
        const steerCol = MeshBuilder.CreateCylinder("forkSteerCol", { diameter: 0.08, height: 0.6, tessellation: 8 }, scene);
        steerCol.material = flDark; steerCol.rotation.x = 0.5; steerCol.position.set(0, 1.35, 0.35); steerCol.parent = flRoot;
        const steerWheel = MeshBuilder.CreateTorus("forkSteerWheel", { diameter: 0.42, thickness: 0.06, tessellation: 12 }, scene);
        steerWheel.material = flDark; steerWheel.rotation.x = Math.PI / 2 - 0.5; steerWheel.position.set(0, 1.55, 0.3); steerWheel.parent = flRoot;
        const counter = MeshBuilder.CreateBox("forkCounterweight", { width: 1.05, height: 0.8, depth: 0.55 }, scene);
        counter.material = flMat; counter.position.set(0, 0.7, -1.25); counter.parent = flRoot;
        const forkExhaust = MeshBuilder.CreateCylinder("forkExhaust", { diameter: 0.11, height: 0.9, tessellation: 8 }, scene);
        forkExhaust.material = flDark; forkExhaust.position.set(0.42, 1.35, -0.9); forkExhaust.parent = flRoot;
        for (const sx of [-0.48, 0.48]) {
          const guardSide = MeshBuilder.CreateBox("forkGuardSide", { width: 0.09, height: 0.09, depth: 1.4 }, scene);
          guardSide.material = flDark; guardSide.position.set(sx, 1.85, -0.7); guardSide.parent = flRoot;
        }
        for (const [wx, wz] of [[-0.55, 0.75], [0.55, 0.75], [-0.55, -0.85], [0.55, -0.85]] as [number, number][]) {
          const wheel = MeshBuilder.CreateCylinder("forkWheel", { diameter: 0.55, height: 0.28, tessellation: 10 }, scene);
          wheel.material = flDark; wheel.rotation.z = Math.PI / 2; wheel.position.set(wx, 0.28, wz); wheel.parent = flRoot;
        }
        this.colliders.push({ x: fp.x, z: fp.z, r: 2.0, label: "forklift" });
      }

      // --- harbour dressing: stacked fish crates at Hualien quay ---
      // (Working fishing piers + moored boats sit in the Pacific Ocean along the east coast via scenery.ts)
      if (di === 0) {
        const buoyMat2 = solidMaterial(scene, "buoyMatHualien", "#e8641e", { emissive: "#4d1c00" });
        for (let bi = 0; bi < 4; bi++) {
          const bp3 = toWorld(24, 21 + bi * 1.2);
          const buoy = MeshBuilder.CreateSphere("quayBuoy", { diameter: 0.9, segments: 10 }, scene);
          buoy.material = buoyMat2; buoy.position.set(bp3.x, 0.55, bp3.z);
        }
      }

      if (!this.zoneMatActive) {
        this.zoneMatActive = new StandardMaterial("zoneMatActive", scene);
        this.zoneMatActive.diffuseColor = new Color3(0.08, 0.42, 0.16);
        this.zoneMatActive.emissiveColor = new Color3(0.06, 0.5, 0.16);
        this.zoneMatActive.alpha = 0.65;
        this.zoneMatActive.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
        this.zoneMatInactive = new StandardMaterial("zoneMatInactive", scene);
        this.zoneMatInactive.diffuseColor = new Color3(0.08, 0.36, 0.15);
        this.zoneMatInactive.emissiveColor = new Color3(0.02, 0.16, 0.04);
        this.zoneMatInactive.alpha = 0.35;
        this.zoneMatInactive.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
      }
      // --- Phase-1 service point (fuel/repair/rest): a marked pad offset
      // 18 m along the depot tangent from the job-zone centre, so its
      // centre is outside the 12.5 m loading zone (no interact clash).
      const svcCenter = zoneCenter.clone().addInPlace(tangent.multiplyByFloats(18, 0, 18)); svcCenter.y = 0;
      this.servicePoints.push({ id: "svc-" + def.id, labelZh: def.zh, kind: "depot", depotId: def.id, x: svcCenter.x, z: svcCenter.z, radiusM: 8, yaw });
      const svcDiscMat = MaterialRegistry.forScene(scene).getOrCreate("svcZoneMat_shared", () => {
        const m = new StandardMaterial("svcZoneMat", scene);
        m.diffuseColor = new Color3(0.05, 0.35, 0.5);
        m.emissiveColor = new Color3(0.01, 0.08, 0.12);
        m.alpha = 0.45; m.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
        return m;
      });
      const svcDisc = MeshBuilder.CreateCylinder("serviceZone_" + def.id, { diameter: 16, height: 0.1, tessellation: 24 }, scene);
      svcDisc.material = svcDiscMat; svcDisc.position.set(15, 0.19, 18); svcDisc.parent = root; svcDisc.receiveShadows = true;
      const pumpMatS = solidMaterial(scene, "svcPumpMat_" + def.id, "#c0392b");
      const svcPump = MeshBuilder.CreateBox("svcPump", { width: 1.1, height: 1.7, depth: 0.8 }, scene);
      svcPump.material = pumpMatS; svcPump.position.set(21.5, 0.95, 18); svcPump.parent = root; svcPump.receiveShadows = true;
      const svcSign = MeshBuilder.CreatePlane("svcSign", { width: 8.5, height: 2.4 }, scene);
      SignAtlas.forScene(scene).applyHighwaySign(svcSign, ["加油・維修・休息"], "FUEL · REPAIR · REST");
      svcSign.position.set(22.2, 3.4, 18); svcSign.rotation.y = Math.PI / 2; svcSign.parent = root;
      for (const sx of [15.8, 18.2]) { // slim sign posts for the service sign
        const postS = MeshBuilder.CreateCylinder("svcSignPost", { diameter: 0.16, height: 3.4, tessellation: 8 }, scene);
        postS.material = trimMat; postS.position.set(22.3, 1.7, 18 + (sx - 17)); postS.parent = root;
      }
      const svcPumpWorld = toWorld(21.5, 18);
      this.colliders.push({ x: svcPumpWorld.x, z: svcPumpWorld.z, r: 1.1, label: "service pump" });

      const disc = MeshBuilder.CreateCylinder("zone_" + def.id, { diameter: 23, height: 0.1, tessellation: 28 }, scene);
      disc.material = this.zoneMatInactive; disc.position.set(zoneCenter.x, 0.2, zoneCenter.z); disc.receiveShadows = true;
      this.zoneDiscs.set(def.id, disc);

      // (previously a solid white/green disc under the zone: read as a
      // helipad. The tinted zone disc on the concrete pad is enough.)

      const beaconMat = MaterialRegistry.forScene(scene).getOrCreate("beaconMat_shared", () => {
        const m = new StandardMaterial("beaconMat", scene);
        m.diffuseColor = new Color3(0.25, 1, 0.45);
        m.emissiveColor = new Color3(0.2, 0.9, 0.35);
        m.alpha = 0.13; m.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
        m.disableLighting = true;
        return m;
      });
      const beacon = new TransformNode("beacon_" + def.id, scene);
      beacon.position.set(zoneCenter.x, 0, zoneCenter.z);
      const pillar = MeshBuilder.CreateCylinder("beaconPillar", { diameter: 2.4, height: 70, tessellation: 14 }, scene);
      pillar.material = beaconMat; pillar.position.y = 35; pillar.parent = beacon; pillar.isPickable = false;
      const arrow = MeshBuilder.CreateCylinder("beaconArrow", { diameterTop: 0, diameterBottom: 3.6, height: 4.2, tessellation: 4 }, scene);
      arrow.material = beaconMat; arrow.position.y = 13; arrow.rotation.y = Math.PI / 4; arrow.parent = beacon;
      this.beacons.set(def.id, beacon); this.beaconArrows.set(def.id, arrow);

      const whWorld = toWorld(31, 0);
      this.colliders.push({ x: whWorld.x, z: whWorld.z, r: 11.5, label: def.zh + " warehouse" });
    }
  }

  setActiveDepot(id: string | null) {
    for (const [did, disc] of this.zoneDiscs) {
      const active = did === id;
      disc.material = active ? this.zoneMatActive : this.zoneMatInactive;
      const b = this.beacons.get(did); if (b) b.setEnabled(active);
    }
  }

  private isInDepotApproach(x: number, z: number, radius: number): boolean {
    const distToSeg = (px: number, pz: number, ax: number, az: number, bx: number, bz: number): number => {
      const vx = bx - ax, vz = bz - az;
      const len2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / len2));
      return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
    };
    for (const d of this.depots) {
      if (Math.hypot(x - d.zoneCenter.x, z - d.zoneCenter.z) < 30 + radius) return true;
      const sIn = this.sampleAtFloat(d.sampleIndex - 42);
      const inX = sIn.pos.x - sIn.perp.x * 3.6, inZ = sIn.pos.z - sIn.perp.z * 3.6;
      if (distToSeg(x, z, inX, inZ, d.zoneCenter.x, d.zoneCenter.z) < radius + 8.5) return true;
      const sOut = this.sampleAtFloat(d.sampleIndex + 26);
      const outX = sOut.pos.x - sOut.perp.x * 3.6, outZ = sOut.pos.z - sOut.perp.z * 3.6;
      if (distToSeg(x, z, d.zoneCenter.x, d.zoneCenter.z, outX, outZ) < radius + 8.5) return true;
    }
    for (const sp of this.servicePoints) {
      if (Math.hypot(x - sp.x, z - sp.z) < 22 + radius) return true;
    }
    for (const c of this.colliders) {
      if (c.label === "temple" && Math.hypot(x - c.x, z - c.z) < c.r + radius + 6) return true;
    }
    return false;
  }

  private buildTowns() {
    const scene = this.scene; const rnd = mulberry32(12345);
    const buildingMats = [
      buildingMaterial(scene, "bldA", "#cfc4b0", 5, 4),
      buildingMaterial(scene, "bldB", "#b9c4c9", 4, 5),
      buildingMaterial(scene, "bldC", "#c9b8a8", 6, 4),
      buildingMaterial(scene, "bldD", "#aebfae", 3, 5),
      buildingMaterial(scene, "bldE", "#d3c9b8", 7, 3),
    ];
    const roofMats = [solidMaterial(scene, "rfA", "#7a4a38"), solidMaterial(scene, "rfB", "#5d6a72"), solidMaterial(scene, "rfC", "#8c5a3c")];
    const shopTexts: [string, string][] = [["麵店", "#b03a2e"], ["書店", "#2e5a88"], ["雜貨", "#b07a2e"], ["藥局", "#2e7a4a"], ["茶行", "#6b4a8c"], ["五金", "#3a6b7a"]];
    const clusters = [
      { frac: 0.02, count: 9 }, { frac: 0.14, count: 5 }, { frac: 0.27, count: 8 }, { frac: 0.4, count: 5 },
      { frac: 0.53, count: 9 }, { frac: 0.66, count: 5 }, { frac: 0.79, count: 9 }, { frac: 0.91, count: 5 },
    ];
    let shopIdx = 0;
    for (const cl of clusters) {
      const baseIdx = Math.floor(cl.frac * this.samples.length);
      for (let i = 0; i < cl.count; i++) {
        const idx = this.wrapIdx(baseIdx + Math.floor((rnd() - 0.5) * 100));
        const s = this.sampleAtFloat(idx);
        const side = rnd() < 0.62 ? -1 : 1; // bias inland (-perp = mountain side along 台11線)
        const wdt = 8 + rnd() * 10, dep = 8 + rnd() * 10, hgt = 6 + rnd() * 16;
        const bRadius = Math.max(wdt, dep) * 0.62;
        const minClear = this.roadHalfWidth + bRadius + 4.5;
        const distOut = Math.max(13 + rnd() * 15, minClear);
        const along = (rnd() - 0.5) * 30;
        const pos = s.pos.clone()
          .addInPlace(s.perp.multiplyByFloats(side * distOut, 0, side * distOut))
          .addInPlace(s.tangent.multiplyByFloats(along, 0, along));
        if (pos.x > 226) continue;
        // Verify full building footprint + collider radius stays completely off the highway curve
        if (this.nearestIndex(pos.x, pos.z).dist < this.roadHalfWidth + bRadius + 3.5) continue;
        // keep clear of depot zones, pads, service points, and 85m driveway entry/exit corridors
        if (this.isInDepotApproach(pos.x, pos.z, bRadius)) continue;
        const b = MeshBuilder.CreateBox("townBld", { width: wdt, height: hgt, depth: dep }, scene);
        b.material = buildingMats[Math.floor(rnd() * buildingMats.length)];
        b.position.set(pos.x, hgt / 2, pos.z);
        b.rotation.y = s.yaw + (rnd() - 0.5) * 0.5;
        b.receiveShadows = true;
        const roof = MeshBuilder.CreateBox("townRoof", { width: wdt + 1.2, height: 0.6, depth: dep + 1.2 }, scene);
        roof.material = roofMats[Math.floor(rnd() * roofMats.length)];
        roof.position.set(pos.x, hgt + 0.3, pos.z); roof.rotation.y = b.rotation.y;
        this.colliders.push({ x: pos.x, z: pos.z, r: Math.max(wdt, dep) * 0.62, label: "building" });
        // rooftop water tank on some buildings, AC unit on a wall on others
        if (i % 4 === 0) {
          const tankM = MeshBuilder.CreateCylinder("roofTank", { diameter: 1.8, height: 1.8, tessellation: 10 }, scene);
          tankM.material = solidMaterial(scene, "roofTankMat" + pos.x.toFixed(0), "#8f979e");
          tankM.position.set(pos.x + wdt * 0.18, hgt + 1.4, pos.z - dep * 0.15); tankM.rotation.y = b.rotation.y;
        }
        if (i % 2 === 1) {
          const ac = MeshBuilder.CreateBox("wallAC", { width: 1.1, height: 0.8, depth: 0.5 }, scene);
          ac.material = solidMaterial(scene, "acMat" + pos.z.toFixed(0), "#c9cdc9");
          const toRoad2 = s.pos.subtract(pos); toRoad2.y = 0; toRoad2.normalize();
          const off2 = Math.max(wdt, dep) / 2 + 0.3;
          ac.position.set(pos.x + toRoad2.x * off2, hgt * 0.72, pos.z + toRoad2.z * off2);
          ac.rotation.y = Math.atan2(toRoad2.x, toRoad2.z);
        }
        if (i % 3 === 0) {
          const [txt, bg] = shopTexts[shopIdx % shopTexts.length]; shopIdx++;
          // Sign sits above the shop awning, never across it. Its height is
          // capped so a low 6 m building still has a clean storefront band.
          const signH = Math.min(2.2, Math.max(1.5, hgt * 0.26));
          // Mount on the actual flat facade (snapped to its local axis) and
          // keep the board inside the face width. v5 used the diagonal
          // building-to-road vector, which put the board across the corner
          // where the side wall clipped it.
          // Use the same nearest-road face as the facade-window pass in
          // scenery.ts. The building placement sample can be displaced along
          // the road (the "along" jitter), and on a curve its axis choice can
          // differ from the nearest sample to the finished building, which
          // put the v6 sign around the corner from its windows.
          const roadNear = this.nearestIndex(pos.x, pos.z);
          const roadS = this.sampleAtFloat(roadNear.index);
          const toRoad = roadS.pos.subtract(pos); toRoad.y = 0; toRoad.normalize();
          // The building is yaw-rotated, so use its LOCAL axes exactly like
          // the facade recess pass (scenery.ts). Snapping the sign to world
          // X/Z put it around the corner from the windows.
          const brot = b.rotation.y;
          const bax = new Vector3(Math.cos(brot), 0, -Math.sin(brot));
          const baz = new Vector3(Math.sin(brot), 0, Math.cos(brot));
          const faceIsX = Math.abs(toRoad.dot(bax)) >= Math.abs(toRoad.dot(baz));
          const faceSign = (faceIsX ? toRoad.dot(bax) : toRoad.dot(baz)) >= 0 ? 1 : -1;
          const normal = (faceIsX ? bax : baz).scale(faceSign);
          const halfFace = faceIsX ? wdt / 2 : dep / 2;
          const faceWidth = faceIsX ? dep : wdt;
          const signW = Math.min(signH * 2.6, Math.max(2.2, faceWidth * 0.72));
          const signY = Math.min(hgt - signH / 2 - 0.9, 4.8);
          const off = halfFace + 0.35;
          const sm = MeshBuilder.CreatePlane("shopSign", { width: signW, height: signH }, scene);
          SignAtlas.forScene(scene).applyShopSign(sm, txt, bg);
          sm.metadata = { text: txt, bg, shopIdx };
          sm.position.set(pos.x + normal.x * off, signY, pos.z + normal.z * off);
          sm.rotation.y = Math.atan2(-normal.x, -normal.z);
          // light galvanized steel backing panel so signs never show pitch-black backsides
          const backing = MeshBuilder.CreateBox("shopSignBack", { width: signW + 0.16, height: signH + 0.16, depth: 0.10 }, scene);
          backing.material = solidMaterial(scene, "signBackMetalMat", "#9ea6ad");
          backing.position.set(pos.x + normal.x * (off - 0.07), signY, pos.z + normal.z * (off - 0.07));
          backing.rotation.y = Math.atan2(-normal.x, -normal.z);
        }
      }
    }
  }

  private buildTempleAndGasStation() {
    const scene = this.scene;
    // --- Temple near Fengbin, inland (driver's right = -perp) facing toward the road (+perp) ---
    {
      const idx = this.wrapIdx(Math.floor(0.30 * this.samples.length));
      const s = this.sampleAtFloat(idx);
      const pos = s.pos.clone().addInPlace(s.perp.multiplyByFloats(-34, 0, -34));
      const root = new TransformNode("temple", scene);
      root.position.copyFrom(pos); root.rotation.y = s.yaw - Math.PI / 2;
      const red = solidMaterial(scene, "templeRed", "#a83226");
      const gold = solidMaterial(scene, "templeGold", "#c99a2e", { emissive: "#5c3d08" });
      const roofMat2 = solidMaterial(scene, "templeRoof", "#3d5a4a");
      const base = MeshBuilder.CreateBox("templeBase", { width: 16, height: 1, depth: 13 }, scene);
      base.material = solidMaterial(scene, "templeBaseMat", "#b8a888"); base.position.y = 0.5; base.parent = root; base.receiveShadows = true;
      const hall = MeshBuilder.CreateBox("templeHall", { width: 12, height: 5.5, depth: 9 }, scene);
      hall.material = red; hall.position.y = 3.75; hall.parent = root; hall.receiveShadows = true;
      const roof1 = MeshBuilder.CreateCylinder("templeRoof1", { diameterTop: 2, diameterBottom: 17, height: 3.4, tessellation: 4 }, scene);
      roof1.material = roofMat2; roof1.position.y = 8.2; roof1.rotation.y = Math.PI / 4; roof1.scaling.z = 0.72; roof1.parent = root;
      const roof2 = MeshBuilder.CreateCylinder("templeRoof2", { diameterTop: 0.4, diameterBottom: 8, height: 2.4, tessellation: 4 }, scene);
      roof2.material = gold; roof2.position.y = 10.6; roof2.rotation.y = Math.PI / 4; roof2.scaling.z = 0.72; roof2.parent = root;
      for (const px of [-5, -2.5, 2.5, 5]) {
        const pillar = MeshBuilder.CreateCylinder("templePillar", { diameter: 0.7, height: 5, tessellation: 10 }, scene);
        pillar.material = red; pillar.position.set(px, 3.4, 5.2); pillar.parent = root;
      }
      const lintel = MeshBuilder.CreateBox("templeLintel", { width: 13, height: 1.1, depth: 0.7 }, scene);
      lintel.material = gold; lintel.position.set(0, 6, 5.2); lintel.parent = root;
      const tsign = MeshBuilder.CreatePlane("templeSign", { width: 7, height: 1.8 }, scene);
      SignAtlas.forScene(scene).applyShopSign(tsign, "媽祖廟", "#a83226");
      // face toward the road: local +Z after yaw+PI points back roughly toward road
      tsign.position.set(0, 6, 5.65); tsign.rotation.y = Math.PI; tsign.parent = root;
      // upturned eave corners, ridge ornaments, doors/lattice, steps, stone lanterns, incense burner
      const stoneMat = solidMaterial(scene, "templeStoneMat", "#9a958a");
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const eave = MeshBuilder.CreateBox("templeEaveTip", { width: 1.6, height: 0.22, depth: 1.6 }, scene);
        eave.material = gold; eave.position.set(sx * 7.4, 6.85, sz * 4.75); eave.rotation.set(sz * 0.35, 0, -sx * 0.35); eave.parent = root;
      }
      for (const sx of [-1, 1]) {
        const orb = MeshBuilder.CreateSphere("templeRidgeOrb", { diameter: 1.1, segments: 8 }, scene);
        orb.material = gold; orb.position.set(sx * 1.2, 11.9, 0); orb.parent = root;
      }
      for (let si = 0; si < 2; si++) {
        const stepT = MeshBuilder.CreateBox("templeStep", { width: 10 - si * 1.4, height: 0.35, depth: 1.1 }, scene);
        stepT.material = stoneMat; stepT.position.set(0, 0.18 + si * 0.33, 6.6 - si * 0.9); stepT.parent = root;
      }
      for (const dx of [-1.8, 1.8]) {
        const doorT = MeshBuilder.CreateBox("templeDoor", { width: 2.6, height: 4.2, depth: 0.24 }, scene);
        doorT.material = solidMaterial(scene, "templeDoorMat" + dx, "#3d2c1c");
        doorT.position.set(dx, 2.9, 4.62); doorT.parent = root;
      }
      for (const sx of [-1, 1]) {
        const lat = MeshBuilder.CreateBox("templeLattice", { width: 0.18, height: 2.6, depth: 2.4 }, scene);
        lat.material = gold; lat.position.set(sx * 6.1, 3.6, 0.8); lat.parent = root;
        const sl = MeshBuilder.CreateCylinder("stoneLanternPost", { diameter: 0.35, height: 1.6, tessellation: 8 }, scene);
        sl.material = stoneMat; sl.position.set(sx * 4.6, 0.8, 7.6); sl.parent = root;
        const slBox = MeshBuilder.CreateBox("stoneLanternBox", { width: 0.8, height: 0.7, depth: 0.8 }, scene);
        slBox.material = stoneMat; slBox.position.set(sx * 4.6, 1.95, 7.6); slBox.parent = root;
        const slTop = MeshBuilder.CreateCylinder("stoneLanternTop", { diameterTop: 0.15, diameterBottom: 1.15, height: 0.55, tessellation: 6 }, scene);
        slTop.material = stoneMat; slTop.position.set(sx * 4.6, 2.55, 7.6); slTop.parent = root;
      }
      // paired stone guardian lions flanking the steps
      for (const sx of [-1, 1]) {
        const lion = MeshBuilder.CreateBox("templeLionBody", { width: 0.75, height: 0.9, depth: 1.15 }, scene);
        lion.material = stoneMat; lion.position.set(sx * 3.25, 0.45, 7.15); lion.rotation.y = sx * 0.12; lion.parent = root;
        const head = MeshBuilder.CreateSphere("templeLionHead", { diameter: 0.72, segments: 8 }, scene);
        head.material = stoneMat; head.position.set(sx * 3.25, 1.12, 6.9); head.scaling.set(1, 0.92, 0.9); head.parent = root;
        const mane = MeshBuilder.CreateSphere("templeLionMane", { diameter: 0.9, segments: 7 }, scene);
        mane.material = stoneMat; mane.position.set(sx * 3.25, 1.08, 6.78); mane.scaling.set(1, 0.8, 0.55); mane.parent = root;
        for (const lx of [-0.22, 0.22]) {
          const leg = MeshBuilder.CreateBox("templeLionLeg", { width: 0.17, height: 0.42, depth: 0.2 }, scene);
          leg.material = stoneMat; leg.position.set(sx * 3.25 + lx, 0.21, 7.58); leg.parent = root;
        }
        const plinth = MeshBuilder.CreateBox("templeLionPlinth", { width: 0.95, height: 0.28, depth: 1.3 }, scene);
        plinth.material = stoneMat; plinth.position.set(sx * 3.25, 0.14, 7.15); plinth.parent = root;
      }
      const burner = MeshBuilder.CreateCylinder("incenseBurner", { diameter: 1.5, height: 1.1, tessellation: 10 }, scene);
      burner.material = solidMaterial(scene, "burnerMat", "#5c4a34"); burner.position.set(0, 1.05, 7.4); burner.parent = root;
      for (let ii = -1; ii <= 1; ii++) {
        const stick = MeshBuilder.CreateCylinder("incenseStick", { diameter: 0.05, height: 1.1, tessellation: 5 }, scene);
        stick.material = red; stick.position.set(ii * 0.3, 2.0, 7.4); stick.rotation.z = ii * 0.16; stick.parent = root;
      }
      // lanterns
      const lanternMat = solidMaterial(scene, "lanternMat", "#d23c22", { emissive: "#7a1a08" });
      for (const px of [-6.4, 6.4]) {
        const lan = MeshBuilder.CreateSphere("lantern", { diameter: 1.1, segments: 10 }, scene);
        lan.material = lanternMat; lan.position.set(px, 4.6, 5.2); lan.scaling.y = 0.8; lan.parent = root;
      }
      this.colliders.push({ x: pos.x, z: pos.z, r: 10, label: "temple" });
    }
    // --- Gas / fuel stop near Chenggong, outside ---
    {
      const idx = this.wrapIdx(Math.floor(0.58 * this.samples.length));
      const s = this.sampleAtFloat(idx);
      const outward = s.perp.multiplyByFloats(-1, 0, -1);
      const pos = s.pos.clone().addInPlace(outward.multiplyByFloats(17, 0, 17));
      const root = new TransformNode("gasStation", scene);
      root.position.copyFrom(pos); root.rotation.y = s.yaw;
      const canopyMat = solidMaterial(scene, "canopyMat", "#c8c8c2");
      const canopy = MeshBuilder.CreateBox("canopy", { width: 15, height: 0.7, depth: 11 }, scene);
      canopy.material = canopyMat; canopy.position.y = 5.4; canopy.parent = root;
      const stripe = MeshBuilder.CreateBox("canopyStripe", { width: 15.2, height: 0.9, depth: 11.2 }, scene);
      stripe.material = solidMaterial(scene, "canopyStripeMat", "#c0392b"); stripe.position.y = 4.9; stripe.parent = root;
      const postMat = solidMaterial(scene, "postMat", "#7a7f84");
      for (const [px, pz] of [[-6, -4], [6, -4], [-6, 4], [6, 4]] as [number, number][]) {
        const post = MeshBuilder.CreateBox("gasPost", { width: 0.5, height: 5, depth: 0.5 }, scene);
        post.material = postMat; post.position.set(px, 2.5, pz); post.parent = root;
        const wp = pos.clone().addInPlace(new Vector3(px, 0, pz).applyRotationQuaternion(Quaternion.RotationAxis(new Vector3(0, 1, 0), s.yaw)));
        this.colliders.push({ x: wp.x, z: wp.z, r: 0.7, label: "fuel pump post" });
      }
      const pumpMat = solidMaterial(scene, "pumpMat", "#c0392b");
      for (const px of [-2.5, 2.5]) {
        const pump = MeshBuilder.CreateBox("pump", { width: 1, height: 1.6, depth: 0.7 }, scene);
        pump.material = pumpMat; pump.position.set(px, 0.8, 0); pump.parent = root;
      }
      const gsign = MeshBuilder.CreatePlane("gasSign", { width: 9, height: 2.6 }, scene);
      SignAtlas.forScene(scene).applyHighwaySign(gsign, ["加油站"], "FUEL");
      gsign.position.set(0, 6.4, 0); gsign.parent = root;
      // Phase-1 roadside fuel point (the existing fictional station pad)
      this.servicePoints.push({ id: "fuel-roadside", labelZh: "加油站", kind: "fuel", x: pos.x, z: pos.z, radiusM: 9, yaw: s.yaw });
      const fuelDiscMat = MaterialRegistry.forScene(scene).getOrCreate("svcZoneMat_shared", () => {
        const m = new StandardMaterial("svcZoneMat", scene);
        m.diffuseColor = new Color3(0.05, 0.35, 0.5);
        m.emissiveColor = new Color3(0.01, 0.08, 0.12);
        m.alpha = 0.45; m.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
        return m;
      });
      const fuelDisc = MeshBuilder.CreateCylinder("fuelZone", { diameter: 18, height: 0.08, tessellation: 24 }, scene);
      fuelDisc.material = fuelDiscMat; fuelDisc.position.set(0, 0.16, 0); fuelDisc.parent = root; fuelDisc.receiveShadows = true;
      // pad
      const pad = MeshBuilder.CreateBox("gasPad", { width: 20, height: 0.14, depth: 15 }, scene);
      pad.material = solidMaterial(scene, "gasPadMat", "#9a9a94"); pad.position.y = 0.06; pad.parent = root; pad.receiveShadows = true;
    }
  }

  private buildRiceAndHills() {
    const scene = this.scene; const rnd = mulberry32(777);
    const riceMats = [
      paddyMaterial(scene, "riceA", "#9fbf7a"),
    ];
    // paddies inside the loop (keep well away from the road ring)
    const spots: [number, number, number, number][] = [
      [-90, -120, 70, 44], [40, -90, 60, 40], [-30, 30, 80, 50], [80, 90, 56, 38],
      [-110, 70, 64, 42], [10, -160, 70, 36], [-140, -30, 52, 60], [120, -40, 48, 52],
      [-60, 140, 66, 36], [90, 150, 50, 34],
    ];
    for (let i = 0; i < spots.length; i++) {
      const [x, z, w, d] = spots[i];
      const field = MeshBuilder.CreateBox("riceField", { width: w, height: 0.10, depth: d }, scene);
      field.material = riceMats[i % riceMats.length];
      field.position.set(x, 0.05, z); field.rotation.y = (rnd() - 0.5) * 0.6;
      field.receiveShadows = true;
      // low earth bund around the paddy so it is a field, not a floating slab
      const bundMat = solidMaterial(scene, "paddyBund", "#6e5a3d");
      for (const [bx, bz, bw, bd] of [[0, d / 2, w + 0.8, 0.5], [0, -d / 2, w + 0.8, 0.5], [w / 2, 0, 0.5, d], [-w / 2, 0, 0.5, d]] as [number, number, number, number][]) {
        const bund = MeshBuilder.CreateBox("riceBund", { width: bw, height: 0.22, depth: bd }, scene);
        bund.material = bundMat;
        bund.position.set(x + bx, 0.11, z + bz);
        bund.rotation.y = field.rotation.y;
        bund.receiveShadows = true;
      }
      // water strips
      const water = solidMaterial(scene, "riceWater" + i, "#7fb2b8", { alpha: 0.55 });
      for (let k = -1; k <= 1; k++) {
        const strip = MeshBuilder.CreateBox("riceStrip", { width: w * 0.94, height: 0.06, depth: 2.2 }, scene);
        strip.material = water; strip.position.set(x, 0.115, z + k * d * 0.26); strip.rotation.y = field.rotation.y;
      }
    }
    // No paddies on the seaward beach: v5's four riceCoast boxes sat on the
    // sand between road and surf and read as neon-green floating planes.
    // mountains west / north-west: noise-displaced domes with strata rock texture
    // (instead of v1's flat green cones), some with a secondary shoulder peak
    const rockMat = rockMaterial(scene, "mountainRock");
    const displacedHill = (name: string, x: number, z: number, r: number, h: number, seed: number) => {
      const hill = MeshBuilder.CreateSphere(name, { diameter: r * 2, segments: 18 }, scene);
      const pos = hill.getVerticesData(VertexBuffer.PositionKind);
      const idxArr = hill.getIndices();
      if (pos) {
        for (let vi = 0; vi < pos.length; vi += 3) {
          const px = pos[vi], py = pos[vi + 1], pz = pos[vi + 2];
          const nn = 1
            + 0.15 * Math.sin(px * 0.045 + seed) * Math.cos(pz * 0.05 - seed)
            + 0.09 * Math.sin(py * 0.07 + px * 0.03 + seed * 2)
            + 0.05 * Math.cos(pz * 0.11 - px * 0.04);
          pos[vi] = px * nn; pos[vi + 2] = pz * nn;
          pos[vi + 1] = py * (1 + (nn - 1) * 0.55);
        }
        hill.setVerticesData(VertexBuffer.PositionKind, pos);
        if (idxArr) {
          const normals = new Array<number>(pos.length).fill(0);
          VertexData.ComputeNormals(pos, idxArr, normals);
          hill.setVerticesData(VertexBuffer.NormalKind, normals);
        }
      }
      hill.material = rockMat;
      hill.position.set(x, 0, z);
      hill.scaling.y = h / r;
      hill.rotation.y = seed;
      hill.receiveShadows = true;
      return hill;
    };
    const hills: [number, number, number, number][] = [
      [-380, -220, 150, 95], [-430, -40, 180, 120], [-400, 160, 160, 105], [-330, 320, 140, 80],
      [-180, -420, 170, 90], [40, -440, 190, 85], [-460, -330, 140, 130], [-300, -340, 120, 70],
    ];
    hills.forEach(([x, z, r, h], hi) => {
      displacedHill("mountain" + hi, x, z, r, h, hi * 1.37 + 0.5);
      if (hi % 2 === 0) displacedHill("mountainShoulder" + hi, x + r * 0.55, z + r * 0.3, r * 0.55, h * 0.55, hi * 2.1 + 2);
    });
    // smaller ridges at the north (+Z) / south (-Z) ends + rocky headlands in the Pacific (+X)
    displacedHill("ridgeNorth", 190, 360, 90, 45, 7.7);
    displacedHill("ridgeSouth", -60, -380, 110, 55, 9.1);
    displacedHill("headlandN", 288, 330, 42, 22, 3.3);
    displacedHill("headlandS", 292, -335, 48, 18, 5.9);
  }

  private buildTreesAndRocks() {
    const scene = this.scene; const rnd = mulberry32(4242);
    // Static vegetation/rocks merged into a handful of meshes (v1 used ~340
    // individual instanced meshes). Per-tree variation is baked into the
    // merged geometry before merging.
    const trunkMat = solidMaterial(scene, "trunkMat", "#6b4a2f");
    const leafMatA = solidMaterial(scene, "leafMatA", "#2f6128");
    const leafMatB = solidMaterial(scene, "leafMatB", "#3d6d2f");
    const palmMat = solidMaterial(scene, "palmMat", "#4c8a3a");
    const bushMat = solidMaterial(scene, "bushMat", "#2a5023");
    // Merged per 160 m spatial cell, NOT into one map-wide mesh: a single
    // merged canopy mesh spanning the whole island is never frustum-culled,
    // so SwiftShader vertex-processes every tree every frame (measured:
    // hiding the 6 vegetation meshes doubled FPS 5 -> 10).
    const mergedInto = (list: Mesh[], name: string, mat: any) => {
      const cells = new Map<string, Mesh[]>();
      for (const m of list) {
        const key = `${Math.floor(m.position.x / 280)}_${Math.floor(m.position.z / 280)}`;
        const arr = cells.get(key) ?? [];
        arr.push(m); cells.set(key, arr);
      }
      for (const [key, arr] of cells) {
        if (arr.length < 2) continue;
        const merged = Mesh.MergeMeshes(arr, true, true);
        if (merged) {
          merged.name = `${name}_${key}`;
          merged.material = mat;
          merged.receiveShadows = true;
        }
      }
    };

    const positions: { x: number; z: number; s: number; palm: boolean }[] = [];
    let guard = 0;
    while (positions.length < 175 && guard++ < 5000) {
      const x = -420 + rnd() * 660; const z = -380 + rnd() * 760;
      if (x > 248) continue;
      let ok = true;
      for (let i = 0; i < this.samples.length; i += 6) {
        const s = this.samples[i]; const dx = s.x - x, dz = s.z - z;
        if (dx * dx + dz * dz < 13 * 13) { ok = false; break; }
      }
      if (!ok) continue;
      for (const d of this.depots) { const dx = d.zoneCenter.x - x, dz = d.zoneCenter.z - z; if (dx * dx + dz * dz < 22 * 22) { ok = false; break; } }
      if (!ok) continue;
      positions.push({ x, z, s: 0.8 + rnd() * 0.95, palm: x > 150 && rnd() < 0.5 });
    }

    const trunkList: Mesh[] = [], canopyA: Mesh[] = [], canopyB: Mesh[] = [], frondList: Mesh[] = [];
    positions.forEach((p, i) => {
      const palmScale = p.palm ? 1.6 : 1;
      const trunk = MeshBuilder.CreateCylinder("trunk", { diameterTop: 0.3, diameterBottom: 0.52, height: 2.7, tessellation: 6 }, scene);
      trunk.material = trunkMat;
      trunk.position.set(p.x, 1.35 * p.s * palmScale, p.z);
      trunk.scaling.set(p.s, p.s * palmScale, p.s);
      trunk.rotation.set((rnd() - 0.5) * 0.07, rnd() * 3, (rnd() - 0.5) * (p.palm ? 0.16 : 0.07));
      trunkList.push(trunk);
      const topY = 2.7 * p.s * palmScale;
      if (p.palm) {
        // drooping fronds: six elongated blades radiating from the crown
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + i * 0.7;
          const frond = MeshBuilder.CreateBox("palmFrond", { width: 0.34 * p.s, height: 0.07, depth: 2.9 * p.s }, scene);
          frond.material = palmMat;
          frond.position.set(p.x + Math.sin(a) * 1.25 * p.s, topY + 0.15 * p.s, p.z + Math.cos(a) * 1.25 * p.s);
          frond.rotation.set(0.55, a, 0);
          frondList.push(frond);
        }
        const spear = MeshBuilder.CreateCylinder("palmSpear", { diameterTop: 0.05, diameterBottom: 0.4, height: 1.1 * p.s, tessellation: 6 }, scene);
        spear.material = palmMat;
        spear.position.set(p.x, topY + 0.4 * p.s, p.z);
        frondList.push(spear);
      } else {
        // multi-part canopy: three offset blobs per tree, varied per instance
        const list = i % 2 ? canopyA : canopyB;
        const blobs: [number, number, number, number][] = [
          [0, 0, 0, 3.4], [1.45, 0.65, 0.4, 2.2], [-1.35, 0.45, -0.55, 2.05], [0.3, -0.75, 1.2, 1.8],
        ];
        for (const [ox, oy, oz, od] of blobs) {
          const blob = MeshBuilder.CreateSphere("canopyBlob", { diameter: od, segments: 9 }, scene);
          blob.material = i % 2 ? leafMatA : leafMatB;
          blob.position.set(
            p.x + ox * p.s,
            (3.8 + (i % 3) * 0.45 + oy) * p.s,
            p.z + oz * p.s,
          );
          blob.scaling.set(p.s * (0.9 + rnd() * 0.34), p.s * 0.66, p.s * (0.9 + rnd() * 0.34));
          blob.rotation.y = i * 1.7 + rnd() * 2;
          list.push(blob);
        }
      }
    });
    mergedInto(trunkList, "treeTrunks", trunkMat);
    mergedInto(canopyA, "treeCanopiesA", leafMatA);
    mergedInto(canopyB, "treeCanopiesB", leafMatB);
    mergedInto(frondList, "palmFronds", palmMat);

    // bushes hugging the roadside (multi-blob, merged)
    const bushList: Mesh[] = [];
    let bushGuard = 0;
    while (bushList.length < 190 && bushGuard++ < 900) {
      const idx = Math.floor(rnd() * this.samples.length);
      const s = this.sampleAtFloat(idx);
      const side = rnd() < 0.5 ? -1 : 1;
      const dist = 10.5 + rnd() * 17;
      const bx = s.pos.x + s.perp.x * side * dist + (rnd() - 0.5) * 8;
      const bz = s.pos.z + s.perp.z * side * dist + (rnd() - 0.5) * 8;
      if (bx > 250) continue;
      let nearDepot = false;
      for (const d of this.depots) { const dx = d.zoneCenter.x - bx, dz = d.zoneCenter.z - bz; if (dx * dx + dz * dz < 24 * 24) { nearDepot = true; break; } }
      if (nearDepot) continue;
      const bs = 0.6 + rnd() * 0.9;
      for (const [ox, oz, od] of [[0, 0, 1.9], [0.8, 0.3, 1.25]] as [number, number, number][]) {
        const bush = MeshBuilder.CreateSphere("roadsideBush", { diameter: od, segments: 8 }, scene);
        bush.material = bushMat;
        bush.position.set(bx + ox * bs, 0.65 * bs, bz + oz * bs);
        bush.scaling.set(bs, bs * 0.62, bs);
        bush.rotation.y = rnd() * 3;
        bushList.push(bush);
      }
    }
    mergedInto(bushList, "roadsideBushes", bushMat);

    // weathered rocks: displaced low-poly spheres, coastal + foothills (merged)
    const rockMat = rockMaterial(scene, "coastRock");
    const rockList: Mesh[] = [];
    const displace = (mesh: Mesh, seed: number) => {
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
      const idxArr = mesh.getIndices();
      if (!pos) return;
      for (let vi = 0; vi < pos.length; vi += 3) {
        const px = pos[vi], py = pos[vi + 1], pz = pos[vi + 2];
        const nn = 1 + 0.22 * Math.sin(px * 3.1 + seed) * Math.cos(pz * 2.7 - seed) + 0.12 * Math.sin(py * 4.3 + px * 2.0);
        pos[vi] *= nn; pos[vi + 1] *= 1 + (nn - 1) * 0.6; pos[vi + 2] *= nn;
      }
      mesh.setVerticesData(VertexBuffer.PositionKind, pos);
      if (idxArr) {
        const normals = new Array<number>(pos.length).fill(0);
        VertexData.ComputeNormals(pos, idxArr, normals);
        mesh.setVerticesData(VertexBuffer.NormalKind, normals);
      }
    };
    for (let i = 0; i < 54; i++) {
      const coastal = i < 34;
      const rock = MeshBuilder.CreateSphere("shoreRock", { diameter: 2, segments: 8 }, scene);
      rock.material = rockMat;
      const rs = coastal ? 0.7 + rnd() * 1.9 : 1 + rnd() * 2.6;
      let rx = coastal ? 248 + rnd() * 11 : -420 + rnd() * 380;
      let rz = coastal ? -350 + rnd() * 700 : -380 + rnd() * 760;
      if (!coastal) {
        // keep inland rocks off the road corridor and out of the depots
        for (let i2 = 0; i2 < this.samples.length; i2 += 4) {
          const smp = this.samples[i2]; const dx = smp.x - rx, dz = smp.z - rz;
          if (dx * dx + dz * dz < 16 * 16) { rx -= 40; break; }
        }
        for (const d of this.depots) { const dx = d.zoneCenter.x - rx, dz = d.zoneCenter.z - rz; if (dx * dx + dz * dz < 28 * 28) { rx -= 45; } }
      }
      rock.position.set(rx, rs * 0.18, rz);
      rock.scaling.set(rs * (0.8 + rnd() * 0.5), rs * (0.55 + rnd() * 0.4), rs * (0.8 + rnd() * 0.5));
      rock.rotation.set(rnd() * 0.6, rnd() * 3, rnd() * 0.6);
      displace(rock, i * 1.7 + 1);
      rockList.push(rock);
    }
    mergedInto(rockList, "rocks", rockMat);

    // concrete tetrapods on the shore near Chenggong and two other coves (merged; shares depotConcrete material)
    const tetraMat = concreteMaterial(scene, "depotConcrete", "#a3a39b");
    const tetraList: Mesh[] = [];
    const chenggongSample = this.samples[Math.floor(0.52 * this.samples.length)];
    const clusterCenters: [number, number][] = [
      [257, chenggongSample.z - 30], [259, chenggongSample.z + 34],
      [256, -190], [258, 150], [257, -320],
    ];
    for (const [tcx, tcz] of clusterCenters) {
      for (let ti = 0; ti < 6; ti++) {
        const cxp = tcx + (rnd() - 0.5) * 9, czp = tcz + (rnd() - 0.5) * 12;
        const arms: [number, number, number, number][] = [
          [0.62, 0, 0.62, 0], [-0.62, 2.1, 0.62, 0.8], [0.62, 4.2, -0.62, 1.6], [-0.62, 1.05, -0.62, 2.4],
        ];
        for (const [rx, ry, rz, off] of arms) {
          const arm = MeshBuilder.CreateCylinder("tetrapodArm", { diameter: 0.55, height: 2.7, tessellation: 7 }, scene);
          arm.material = tetraMat;
          arm.position.set(cxp + Math.sin(off) * 0.5, 0.75, czp + Math.cos(off) * 0.5);
          arm.rotation.set(rx, ry, rz);
          tetraList.push(arm);
        }
      }
    }
    mergedInto(tetraList, "tetrapods", tetraMat);
  }


  private buildSigns() {
    const scene = this.scene;
    // town direction signs along the road (facing oncoming traffic travelling +index)
    const signDefs: { frac: number; lines: string[]; sub: string }[] = [
      { frac: 0.08, lines: ["鹽寮 10K"], sub: "台11線 · YANLIAO" },
      { frac: 0.17, lines: ["磯崎 37K"], sub: "台11線 · JIQI" },
      { frac: 0.22, lines: ["豐濱 50K"], sub: "台11線 · FENGBIN" },
      { frac: 0.33, lines: ["石梯 63K"], sub: "台11線 · SHITI" },
      { frac: 0.40, lines: ["長濱 86K"], sub: "台11線 · CHANGBIN" },
      { frac: 0.44, lines: ["三仙台 110K"], sub: "台11線 · SANXIANGTAI" },
      { frac: 0.56, lines: ["成功 121K"], sub: "台11線 · CHENGGONG" },
      { frac: 0.63, lines: ["東河 131K"], sub: "台11線 · DONGHE" },
      { frac: 0.70, lines: ["都蘭 145K"], sub: "台11線 · DULAN" },
      { frac: 0.75, lines: ["富岡 158K"], sub: "台11線 · FUGANG" },
      { frac: 0.90, lines: ["臺東 160K"], sub: "台11線 · TAITUNG" },
      { frac: 0.96, lines: ["花蓮 177K"], sub: "台9線 · HUALIEN" },
    ];
    const postMat = solidMaterial(scene, "signPostMat", "#8c949c");
    const signBackMat = solidMaterial(scene, "signBackMetalMat", "#a8b0b6");
    for (let i = 0; i < signDefs.length; i++) {
      const def = signDefs[i];
      const idx = this.wrapIdx(Math.floor(def.frac * this.samples.length));
      const s = this.sampleAtFloat(idx);
      const outward = s.perp.multiplyByFloats(-1, 0, -1);
      const pos = s.pos.clone().addInPlace(outward.multiplyByFloats(10.5, 0, 10.5));
      const root = new TransformNode("roadSign" + i, scene);
      root.position.copyFrom(pos); root.rotation.y = s.yaw;
      for (const px of [-2.4, 2.4]) {
        const post = MeshBuilder.CreateCylinder("signPost", { diameter: 0.22, height: 4.6, tessellation: 8 }, scene);
        post.material = postMat; post.position.set(px, 2.3, 0); post.parent = root;
      }
      const board = MeshBuilder.CreatePlane("signBoard", { width: 7.2, height: 3 }, scene);
      SignAtlas.forScene(scene).applyHighwaySign(board, def.lines, def.sub);
      // Babylon plane front faces local -Z; with no extra rotation front = -tangent (toward approaching drivers)
      board.rotation.y = 0;
      board.position.set(0, 4.4, -0.16); board.parent = root;
      const back = MeshBuilder.CreateBox("signBack", { width: 7.3, height: 3.1, depth: 0.12 }, scene);
      back.material = signBackMat; back.position.set(0, 4.4, -0.05); back.parent = root;
    }
    // start area welcome sign + galvanized metal backing
    const s0 = this.sampleAtFloat(30);
    const outward0 = s0.perp.multiplyByFloats(-1, 0, -1);
    const pos0 = s0.pos.clone().addInPlace(outward0.multiplyByFloats(11, 0, 11));
    const board = MeshBuilder.CreatePlane("welcomeSign", { width: 10, height: 4 }, scene);
    SignAtlas.forScene(scene).applyHighwaySign(board, ["東部海岸公路"], "EAST COAST HIGHWAY");
    board.position.set(pos0.x, 4.6, pos0.z);
    board.rotation.y = s0.yaw;
    const welcomeBack = MeshBuilder.CreateBox("welcomeSignBack", { width: 10.1, height: 4.1, depth: 0.12 }, scene);
    welcomeBack.material = signBackMat;
    welcomeBack.position.set(pos0.x + s0.tangent.x * 0.1, 4.6, pos0.z + s0.tangent.z * 0.1);
    welcomeBack.rotation.y = s0.yaw;
  }

  private buildGuardrailsPolesBridgeStore() {
    const scene = this.scene;
    // ---- W-beam guardrail ribbon along the ocean-side shoulder (+perp = driver's LEFT heading south on 台11) ----
    {
      const startI = Math.floor(0.03 * this.samples.length);
      const endI = Math.floor(0.42 * this.samples.length);
      const railMat = solidMaterial(scene, "guardrailMat", "#a7b0b6", {
        backFaceCulling: false, specular: [0.6, 0.65, 0.7],
      });
      const positions: number[] = [], normals: number[] = [], indices: number[] = [];
      for (let i = startI; i < endI; i++) {
        const s0 = this.sampleAtFloat(i), s1 = this.sampleAtFloat(i + 1);
        const o0 = s0.perp;
        const o1 = s1.perp;
        const x0 = s0.pos.x + o0.x * 8.4, z0 = s0.pos.z + o0.z * 8.4;
        const x1 = s1.pos.x + o1.x * 8.4, z1 = s1.pos.z + o1.z * 8.4;
        const base = positions.length / 3;
        positions.push(x0, 0.5, z0, x0, 0.98, z0, x1, 0.5, z1, x1, 0.98, z1);
        normals.push(-o0.x, 0, -o0.z, -o0.x, 0, -o0.z, -o1.x, 0, -o1.z, -o1.x, 0, -o1.z);
        indices.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
      }
      const rail = new Mesh("guardrail", scene);
      const vd = new VertexData();
      vd.positions = positions; vd.normals = normals; vd.indices = indices;
      vd.applyToMesh(rail);
      rail.material = railMat;
      const postMat = solidMaterial(scene, "guardPostMat", "#7f878f");
      const guardPosts: Mesh[] = [];
      for (let i = startI; i <= endI; i += 2) {
        const smp = this.sampleAtFloat(i);
        const out = smp.perp;
        const post = MeshBuilder.CreateBox("guardPost", { width: 0.16, height: 0.95, depth: 0.16 }, scene);
        post.material = postMat;
        post.position.set(smp.pos.x + out.x * 8.55, 0.48, smp.pos.z + out.z * 8.55);
        post.rotation.y = smp.yaw;
        guardPosts.push(post);
        const spacer = MeshBuilder.CreateBox("guardSpacer", { width: 0.12, height: 0.14, depth: 0.22 }, scene);
        spacer.material = postMat;
        spacer.position.set(smp.pos.x + out.x * 8.45, 0.72, smp.pos.z + out.z * 8.45);
        spacer.rotation.y = smp.yaw;
        guardPosts.push(spacer);
      }
      if (guardPosts.length > 1) {
        const mergedPosts = Mesh.MergeMeshes(guardPosts, true, true);
        if (mergedPosts) { mergedPosts.name = "guardrailPosts"; mergedPosts.material = postMat; mergedPosts.receiveShadows = true; }
      }
    }
    // ---- utility poles along the mountain/inland side (-perp, driver's RIGHT along 台11),
    // ---- merged, with sagging overhead wires between consecutive poles ----
    {
      const poleMat = solidMaterial(scene, "poleMat", "#6b543c");
      const armMat = solidMaterial(scene, "poleArmMat", "#574434");
      const poleList: Mesh[] = [], armList: Mesh[] = [];
      const wireTops: { a: Vector3; b: Vector3; c: Vector3 }[] = [];
      for (let i = 12; i < this.samples.length; i += 36) {
        const smp = this.sampleAtFloat(i);
        const pos = smp.pos.clone().addInPlace(smp.perp.multiplyByFloats(-11.5, 0, -11.5));
        let nearDepot = false;
        for (const d of this.depots) { const dx = d.zoneCenter.x - pos.x, dz = d.zoneCenter.z - pos.z; if (dx * dx + dz * dz < 26 * 26) { nearDepot = true; break; } }
        if (nearDepot) continue;
        const pole = MeshBuilder.CreateCylinder("utilityPole", { diameter: 0.32, height: 9.5, tessellation: 7 }, scene);
        pole.material = poleMat; pole.position.set(pos.x, 4.75, pos.z); pole.rotation.y = smp.yaw;
        poleList.push(pole);
        const arm = MeshBuilder.CreateBox("poleArm", { width: 2.6, height: 0.16, depth: 0.16 }, scene);
        arm.material = armMat; arm.position.set(pos.x, 8.7, pos.z); arm.rotation.y = smp.yaw;
        armList.push(arm);
        const arm2 = MeshBuilder.CreateBox("poleArm2", { width: 2.0, height: 0.14, depth: 0.14 }, scene);
        arm2.material = armMat; arm2.position.set(pos.x, 7.9, pos.z); arm2.rotation.y = smp.yaw;
        armList.push(arm2);
        // crossarm end points (arm runs along local X after yaw rotation)
        const armDir = new Vector3(Math.cos(smp.yaw), 0, -Math.sin(smp.yaw));
        const topA = pos.clone().addInPlace(armDir.multiplyByFloats(1.15, 0, 1.15)); topA.y = 8.86;
        const topB = pos.clone(); topB.y = 8.04;
        const topC = pos.clone().addInPlace(new Vector3(armDir.x * -1.15, 0, armDir.z * -1.15)); topC.y = 8.86;
        wireTops.push({ a: topA, b: topB, c: topC });
      }
      const mergedPoles = Mesh.MergeMeshes(poleList, true, true);
      if (mergedPoles) { mergedPoles.name = "utilityPoles"; mergedPoles.material = poleMat; mergedPoles.receiveShadows = true; }
      const mergedArms = Mesh.MergeMeshes(armList, true, true);
      if (mergedArms) { mergedArms.name = "utilityPoleArms"; mergedArms.material = armMat; mergedArms.receiveShadows = true; }
      // overhead wires with catenary sag between neighbouring poles
      const wireLines: Vector3[][] = [];
      for (let w = 0; w + 1 < wireTops.length; w++) {
        const p0 = wireTops[w], p1 = wireTops[w + 1];
        if (Vector3.Distance(p0.b, p1.b) > 110) continue; // gap at a skipped depot pole
        for (const key of ["a", "b", "c"] as const) {
          const line: Vector3[] = [];
          for (let k = 0; k <= 6; k++) {
            const t = k / 6;
            const pt = Vector3.Lerp(p0[key], p1[key], t);
            pt.y -= Math.sin(t * Math.PI) * (key === "b" ? 0.9 : 1.25);
            line.push(pt);
          }
          wireLines.push(line);
        }
      }
      if (wireLines.length > 0) {
        const wires = MeshBuilder.CreateLineSystem("powerWires", { lines: wireLines }, scene);
        wires.color = new Color3(0.07, 0.07, 0.08);
        wires.alpha = 0.9;
        wires.isPickable = false;
      }
    }
    // ---- streetlights along both shoulders (merged poles/arms/heads) ----
    {
      const lampPoleMat = solidMaterial(scene, "streetlightMat", "#5d646b");
      const lampHeadMat = solidMaterial(scene, "streetlightHeadMat", "#d8cdb0", { emissive: "#6b5a26" });
      const lampPoles: Mesh[] = [], lampArms: Mesh[] = [], lampHeads: Mesh[] = [];
      let lampSide = 1;
      for (let i = 20; i < this.samples.length; i += 58) {
        lampSide = -lampSide;
        const smp = this.sampleAtFloat(i);
        const pos = smp.pos.clone().addInPlace(smp.perp.multiplyByFloats(lampSide * 8.6, 0, lampSide * 8.6));
        let nearDepot = false;
        for (const d of this.depots) { const dx = d.zoneCenter.x - pos.x, dz = d.zoneCenter.z - pos.z; if (dx * dx + dz * dz < 22 * 22) { nearDepot = true; break; } }
        if (nearDepot) continue;
        const poleL = MeshBuilder.CreateCylinder("streetlightPole", { diameter: 0.18, height: 7.2, tessellation: 7 }, scene);
        poleL.material = lampPoleMat; poleL.position.set(pos.x, 3.6, pos.z);
        lampPoles.push(poleL);
        const towardRoad = smp.perp.multiplyByFloats(-lampSide, 0, -lampSide);
        const armEnd = pos.clone().addInPlace(towardRoad.multiplyByFloats(2.6, 0, 2.6));
        const armL = MeshBuilder.CreateBox("streetlightArm", { width: 0.1, height: 0.1, depth: 2.7 }, scene);
        armL.material = lampPoleMat;
        armL.position.set((pos.x + armEnd.x) / 2, 7.1, (pos.z + armEnd.z) / 2);
        armL.rotation.y = Math.atan2(armEnd.x - pos.x, armEnd.z - pos.z);
        lampArms.push(armL);
        const headL = MeshBuilder.CreateBox("streetlightHead", { width: 0.42, height: 0.14, depth: 0.95 }, scene);
        headL.material = lampHeadMat;
        headL.position.set(armEnd.x, 7.0, armEnd.z);
        headL.rotation.y = armL.rotation.y;
        lampHeads.push(headL);
      }
      const mp = Mesh.MergeMeshes(lampPoles, true, true);
      if (mp) { mp.name = "streetlightPoles"; mp.material = lampPoleMat; mp.receiveShadows = true; }
      const ma = Mesh.MergeMeshes(lampArms, true, true);
      if (ma) { ma.name = "streetlightArms"; ma.material = lampPoleMat; ma.receiveShadows = true; }
      const mh = Mesh.MergeMeshes(lampHeads, true, true);
      if (mh) { mh.name = "streetlightHeads"; mh.material = lampHeadMat; }
    }
    // ---- 三仙台 eight-arch bridge landmark spanning EAST (+perp) gracefully offshore over the Pacific ----
    {
      const idx = this.wrapIdx(Math.floor(0.185 * this.samples.length));
      const smp = this.sampleAtFloat(idx);
      const seaDir = smp.perp.clone(); // +perp points East into the Pacific Ocean
      const center = smp.pos.clone().addInPlace(seaDir.multiplyByFloats(96, 0, 96));
      const yaw = Math.atan2(seaDir.x, seaDir.z);
      const root = new TransformNode("sanxiantaiBridge", scene);
      root.position.set(center.x, 0, center.z); root.rotation.y = yaw;
      const deckMat = solidMaterial(scene, "bridgeDeckMat", "#c9c9c2");
      const pierMat = solidMaterial(scene, "bridgePierMat", "#9a958c");
      const deck = MeshBuilder.CreateBox("bridgeDeck", { width: 7, height: 1.1, depth: 98 }, scene);
      deck.material = deckMat; deck.position.y = 7.2; deck.parent = root;
      for (const sx of [-3.3, 3.3]) {
        const par = MeshBuilder.CreateBox("bridgeParapet", { width: 0.45, height: 1.1, depth: 98 }, scene);
        par.material = pierMat; par.position.set(sx, 8.3, 0); par.parent = root;
      }
      const pierZs = [-36, -18, 0, 18, 36];
      for (const pz of pierZs) {
        const pier = MeshBuilder.CreateBox("bridgePier", { width: 5.5, height: 7.5, depth: 2.4 }, scene);
        pier.material = pierMat; pier.position.set(0, 3.4, pz); pier.parent = root;
      }
      // arches between piers (segmented semicircles)
      const archMat = solidMaterial(scene, "bridgeArchMat", "#b0aa9e");
      for (let b = 0; b < pierZs.length - 1; b++) {
        const zc = (pierZs[b] + pierZs[b + 1]) / 2;
        for (let k = 0; k <= 6; k++) {
          const ang = (Math.PI * k) / 6;
          const seg = MeshBuilder.CreateBox("bridgeArchSeg", { width: 6.2, height: 0.9, depth: 3.4 }, scene);
          seg.material = archMat;
          seg.position.set(0, 0.8 + Math.sin(ang) * 5.6, zc + Math.cos(ang) * 8.6);
          seg.rotation.x = ang - Math.PI / 2;
          seg.parent = root;
        }
      }
      const rotQ = Quaternion.RotationAxis(new Vector3(0, 1, 0), yaw);
      for (const pz of pierZs) {
        const wp = center.clone().addInPlace(new Vector3(0, 0, pz).applyRotationQuaternion(rotQ));
        this.colliders.push({ x: wp.x, z: wp.z, r: 4.5, label: "bridge pier" });
      }
      // offshore islet at the far end
      const islet = MeshBuilder.CreateCylinder("sanxiantaiIslet", { diameterTop: 3, diameterBottom: 13, height: 7, tessellation: 8 }, scene);
      islet.material = solidMaterial(scene, "isletMat", "#7d8a72");
      const isletWp = center.clone().addInPlace(new Vector3(0, 0, 60).applyRotationQuaternion(rotQ));
      islet.position.set(isletWp.x, 2.2, isletWp.z);
    }
    // ---- convenience store near Hualien (inland side = -perp, facing toward the road) ----
    {
      const idx = this.wrapIdx(Math.floor(0.045 * this.samples.length));
      const smp = this.sampleAtFloat(idx);
      const pos = smp.pos.clone().addInPlace(smp.perp.multiplyByFloats(-26, 0, -26));
      const root = new TransformNode("convenienceStore", scene);
      root.position.copyFrom(pos); root.rotation.y = smp.yaw - Math.PI / 2;
      const wall = MeshBuilder.CreateBox("storeWall", { width: 13, height: 5, depth: 9 }, scene);
      wall.material = solidMaterial(scene, "storeWallMat", "#e5e1d6"); wall.position.y = 2.5; wall.parent = root; wall.receiveShadows = true;
      const glass = MeshBuilder.CreateBox("storeGlass", { width: 11, height: 2.6, depth: 0.2 }, scene);
      glass.material = solidMaterial(scene, "storeGlassMat", "#22303c"); glass.position.set(0, 1.7, 4.6); glass.parent = root;
      const stripe = MeshBuilder.CreateBox("storeStripe", { width: 13.2, height: 0.8, depth: 9.2 }, scene);
      stripe.material = solidMaterial(scene, "storeStripeMat", "#1d8a4a"); stripe.position.y = 4.6; stripe.parent = root;
      const stripe2 = MeshBuilder.CreateBox("storeStripe2", { width: 13.2, height: 0.35, depth: 9.2 }, scene);
      stripe2.material = solidMaterial(scene, "storeStripe2Mat", "#e8641e"); stripe2.position.y = 3.95; stripe2.parent = root;
      const sign = MeshBuilder.CreatePlane("storeSign", { width: 8, height: 1.8 }, scene);
      SignAtlas.forScene(scene).applyShopSign(sign, "便利商店", "#1d8a4a");
      sign.position.set(0, 4.0, 4.75); sign.rotation.y = Math.PI; sign.parent = root;
      this.colliders.push({ x: pos.x, z: pos.z, r: 7.5, label: "convenience store" });
      const scooterSpots = [new Vector3(5.5, 0, 6.5), new Vector3(7.2, 0, 6.2)];
      scooterSpots.forEach((local, i) => {
        const sc = this.makeScooter("scooterStore" + i, i === 0 ? "#c0392b" : "#2e6da4");
        const wp = pos.clone().addInPlace(local.applyRotationQuaternion(Quaternion.RotationAxis(new Vector3(0, 1, 0), smp.yaw - Math.PI / 2)));
        sc.position.copyFrom(wp); sc.rotation.y = smp.yaw + 0.4 + i * 0.5;
        this.colliders.push({ x: wp.x, z: wp.z, r: 1.1, label: "scooter" });
      });
    }
  }

  makeScooter(name: string, color: string): TransformNode {
    const scene = this.scene;
    const root = new TransformNode(name, scene);
    const bodyMat = solidMaterial(scene, name + "Mat", color);
    const darkMat = solidMaterial(scene, name + "Dark", "#232528");
    const shield = MeshBuilder.CreateBox(name + "Shield", { width: 0.55, height: 1.0, depth: 0.16 }, scene);
    shield.material = bodyMat; shield.position.set(0, 0.85, 0.55); shield.rotation.x = -0.28; shield.parent = root;
    const floor = MeshBuilder.CreateBox(name + "Floor", { width: 0.5, height: 0.18, depth: 1.0 }, scene);
    floor.material = bodyMat; floor.position.set(0, 0.42, 0.05); floor.parent = root;
    const seat = MeshBuilder.CreateBox(name + "Seat", { width: 0.48, height: 0.2, depth: 0.75 }, scene);
    seat.material = darkMat; seat.position.set(0, 0.88, -0.42); seat.parent = root;
    const rearBody = MeshBuilder.CreateBox(name + "Rear", { width: 0.55, height: 0.55, depth: 0.8 }, scene);
    rearBody.material = bodyMat; rearBody.position.set(0, 0.62, -0.45); rearBody.parent = root;
    const bar = MeshBuilder.CreateCylinder(name + "Bar", { diameter: 0.07, height: 0.62, tessellation: 6 }, scene);
    bar.material = darkMat; bar.rotation.z = Math.PI / 2; bar.position.set(0, 1.32, 0.48); bar.parent = root;
    const mirrorMat = darkMat;
    for (const sx of [-1, 1]) {
      const mir = MeshBuilder.CreateBox(name + "Mirror", { width: 0.22, height: 0.14, depth: 0.05 }, scene);
      mir.material = mirrorMat; mir.position.set(sx * 0.36, 1.48, 0.46); mir.parent = root;
    }
    for (const wz of [0.62, -0.62]) {
      const wheel = MeshBuilder.CreateCylinder(name + "Wheel", { diameter: 0.56, height: 0.16, tessellation: 10 }, scene);
      wheel.material = darkMat; wheel.rotation.z = Math.PI / 2; wheel.position.set(0, 0.28, wz); wheel.parent = root;
    }
    return root;
  }

  private buildKmPostsAndWarnings() {
    const scene = this.scene;
    const postWhite = solidMaterial(scene, "kmPostMat", "#e8e6df");
    const kmDefs: [number, number][] = [[0.05, 8], [0.15, 34], [0.25, 52], [0.35, 72], [0.45, 98], [0.55, 124], [0.65, 142], [0.75, 156]];
    kmDefs.forEach(([frac, km], i) => {
      const idx = this.wrapIdx(Math.floor(frac * this.samples.length));
      const smp = this.sampleAtFloat(idx);
      const outward = smp.perp.multiplyByFloats(-1, 0, -1);
      const pos = smp.pos.clone().addInPlace(outward.multiplyByFloats(9.6, 0, 9.6));
      const post = MeshBuilder.CreateBox("kmPost", { width: 0.55, height: 1.25, depth: 0.35 }, scene);
      post.material = postWhite; post.position.set(pos.x, 0.62, pos.z); post.rotation.y = smp.yaw;
      const face = MeshBuilder.CreatePlane("kmFace", { width: 0.52, height: 0.42 }, scene);
      SignAtlas.forScene(scene).applyShopSign(face, `台11 ${km}K`, "#20242a");
      face.position.set(pos.x - smp.tangent.x * 0.22, 0.98, pos.z - smp.tangent.z * 0.22);
      face.rotation.y = smp.yaw;
    });
    const warnings: { frac: number; text: string; side: number }[] = [
      { frac: 0.19, text: "落石注意", side: -1 },
      { frac: 0.36, text: "測速照相", side: -1 },
      { frac: 0.48, text: "彎路注意", side: -1 },
      { frac: 0.68, text: "落石注意", side: -1 },
    ];
    const poleMat = solidMaterial(scene, "warnPostMat", "#8c949c");
    const signBackMat = solidMaterial(scene, "signBackMetalMat", "#a8b0b6");
    warnings.forEach((w, i) => {
      const idx = this.wrapIdx(Math.floor(w.frac * this.samples.length));
      const smp = this.sampleAtFloat(idx);
      const pos = smp.pos.clone().addInPlace(smp.perp.multiplyByFloats(w.side * 10.2, 0, w.side * 10.2));
      for (const off of [-1.1, 1.1]) {
        const post = MeshBuilder.CreateCylinder("warnPost", { diameter: 0.16, height: 3.4, tessellation: 8 }, scene);
        post.material = poleMat;
        post.position.set(pos.x + smp.perp.x * off, 1.7, pos.z + smp.perp.z * off);
      }
      const board = MeshBuilder.CreatePlane("warnBoard", { width: 3.8, height: 1.7 }, scene);
      SignAtlas.forScene(scene).applyShopSign(board, w.text, "#e3a008", "#17130a");
      void i;
      board.position.set(pos.x, 3.6, pos.z);
      board.rotation.y = smp.yaw;
      const back = MeshBuilder.CreateBox("warnBack", { width: 3.85, height: 1.75, depth: 0.08 }, scene);
      back.material = signBackMat; back.position.set(pos.x + smp.tangent.x * 0.08, 3.6, pos.z + smp.tangent.z * 0.08); back.rotation.y = smp.yaw;
    });
  }

  /** Phase-1 signed speed-camera zones: town/depot approaches 40 km/h
   *  (24 samples before each depot with a tighter 26 m radius — close
   *  enough that a truck slowing for the depot is already near the
   *  limit when entering the zone, while a truck cruising through town
   *  at >50 km/h is inside long enough to be ticketed)
   *  and open-highway 80 km/h cameras (45 m radius).
   *  Detection centre is the road centre point; visuals sit roadside. */
  private buildSpeedCameras() {
    const scene = this.scene;
    const poleMat = solidMaterial(scene, "speedCamPoleMat", "#8c949c");
    const signBackMat = solidMaterial(scene, "signBackMetalMat", "#a8b0b6");
    const camBoxMat = solidMaterial(scene, "speedCamBoxMat", "#2b2f34");
    const defs: { id: string; labelZh: string; sampleIndex: number; limitKmh: number; radiusM: number }[] = [];
    for (const d of this.depots) {
      defs.push({ id: "town-" + d.id, labelZh: d.nameZh + "市區", sampleIndex: this.wrapIdx(d.sampleIndex - 24), limitKmh: 40, radiusM: 26 });
    }
    [0.10, 0.36, 0.62, 0.88].forEach((frac, i) => {
      defs.push({ id: "hwy-" + i, labelZh: "開放路段", sampleIndex: this.wrapIdx(Math.floor(frac * this.samples.length)), limitKmh: 80, radiusM: 45 });
    });
    defs.forEach((def, ci) => {
      const smp = this.sampleAtFloat(def.sampleIndex);
      const centre = smp.pos.clone();
      this.speedCameras.push({ id: def.id, labelZh: def.labelZh, x: centre.x, z: centre.z, limitKmh: def.limitKmh, radiusM: def.radiusM, sampleIndex: def.sampleIndex });
      // Place speed camera & warning signs on outer shoulder (+perp * 10.4) so they never obstruct depot driveway approaches on -perp
      const sidePos = centre.clone().addInPlace(smp.perp.multiplyByFloats(10.4, 0, 10.4));
      // camera pole + housing aimed back at the road
      const pole = MeshBuilder.CreateCylinder("speedCamPole_" + def.id, { diameter: 0.22, height: 5.4, tessellation: 8 }, scene);
      pole.material = poleMat; pole.position.set(sidePos.x, 2.7, sidePos.z);
      const housing = MeshBuilder.CreateBox("speedCamBox_" + def.id, { width: 0.55, height: 0.4, depth: 1.1 }, scene);
      housing.material = camBoxMat;
      housing.position.set(sidePos.x - smp.perp.x * 0.5, 5.25, sidePos.z - smp.perp.z * 0.5);
      housing.rotation.y = Math.atan2(-smp.perp.x, -smp.perp.z);
      this.colliders.push({ x: sidePos.x, z: sidePos.z, r: 0.55, label: "speed camera pole" });
      // 測速照相 warning board (faces oncoming +index traffic, like other signs)
      for (const off of [-1.4, 1.4]) {
        const post = MeshBuilder.CreateCylinder("speedSignPost_" + def.id, { diameter: 0.15, height: 4.4, tessellation: 8 }, scene);
        post.material = poleMat;
        post.position.set(sidePos.x + smp.perp.x * off, 2.2, sidePos.z + smp.perp.z * off);
      }
      const board = MeshBuilder.CreatePlane("speedWarnBoard_" + def.id, { width: 4.0, height: 1.8 }, scene);
      SignAtlas.forScene(scene).applyShopSign(board, "測速照相", "#e3a008", "#17130a");
      board.position.set(sidePos.x, 3.9, sidePos.z); board.rotation.y = smp.yaw;
      const back = MeshBuilder.CreateBox("speedWarnBack_" + def.id, { width: 4.1, height: 1.9, depth: 0.08 }, scene);
      back.material = signBackMat;
      back.position.set(sidePos.x + smp.tangent.x * 0.08, 3.9, sidePos.z + smp.tangent.z * 0.08); back.rotation.y = smp.yaw;
      // limit board just ahead of the warning board
      const limPos = sidePos.clone().addInPlace(smp.tangent.multiplyByFloats(3.2, 0, 3.2));
      const limBoard = MeshBuilder.CreatePlane("speedLimitBoard_" + def.id, { width: 3.2, height: 1.6 }, scene);
      SignAtlas.forScene(scene).applyHighwaySign(limBoard, [`速限 ${def.limitKmh}`], "SPEED LIMIT");
      void ci;
      limBoard.position.set(limPos.x, 2.9, limPos.z); limBoard.rotation.y = smp.yaw;
      const limBack = MeshBuilder.CreateBox("speedLimitBack_" + def.id, { width: 3.3, height: 1.7, depth: 0.08 }, scene);
      limBack.material = signBackMat;
      limBack.position.set(limPos.x + smp.tangent.x * 0.08, 2.9, limPos.z + smp.tangent.z * 0.08); limBack.rotation.y = smp.yaw;
      for (const off of [-1.1, 1.1]) {
        const post = MeshBuilder.CreateCylinder("speedLimitPost_" + def.id, { diameter: 0.14, height: 3.2, tessellation: 8 }, scene);
        post.material = poleMat;
        post.position.set(limPos.x + smp.perp.x * off, 1.6, limPos.z + smp.perp.z * off);
      }
    });
  }

  makeCarMesh(name: string, color: string, small = false): TransformNode {
    const scene = this.scene;
    const root = new TransformNode(name, scene);
    const wdt = small ? 1.8 : 2.0, len = small ? 4.2 : 4.8, hgt = small ? 1.15 : 1.35;
    const bodyMat = solidMaterial(scene, name + "Mat", color);
    const body = MeshBuilder.CreateBox(name + "Body", { width: wdt, height: hgt * 0.55, depth: len }, scene);
    body.material = bodyMat; body.position.y = 0.35 + hgt * 0.28; body.parent = root; body.receiveShadows = true;
    const cabin = MeshBuilder.CreateBox(name + "Cabin", { width: wdt * 0.86, height: hgt * 0.5, depth: len * 0.48 }, scene);
    cabin.material = solidMaterial(scene, name + "Glass", "#22303c");
    cabin.position.set(0, 0.35 + hgt * 0.55 + hgt * 0.25, -len * 0.04); cabin.parent = root;
    const wheelMat = solidMaterial(scene, name + "Wheel", "#1c1c1e");
    const hubCapMat = solidMaterial(scene, name + "Hub", "#aeb6bc");
    for (const [wx, wz] of [[-wdt / 2, len * 0.32], [wdt / 2, len * 0.32], [-wdt / 2, -len * 0.32], [wdt / 2, -len * 0.32]] as [number, number][]) {
      const wheel = MeshBuilder.CreateCylinder(name + "WheelM", { diameter: 0.62, height: 0.3, tessellation: 10 }, scene);
      wheel.material = wheelMat; wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.31, wz); wheel.parent = root;
      const hubc = MeshBuilder.CreateCylinder(name + "HubM", { diameter: 0.3, height: 0.34, tessellation: 10 }, scene);
      hubc.material = hubCapMat; hubc.rotation.z = Math.PI / 2;
      hubc.position.set(wx, 0.31, wz); hubc.parent = root;
    }
    // bumpers, roof panel over the glass cabin, mirrors, tail lights
    const trimCarMat = solidMaterial(scene, name + "Trim", "#26292d");
    for (const bz of [len / 2 + 0.06, -len / 2 - 0.06]) {
      const bumpCar = MeshBuilder.CreateBox(name + "Bumper", { width: wdt + 0.08, height: 0.32, depth: 0.22 }, scene);
      bumpCar.material = trimCarMat; bumpCar.position.set(0, 0.48 * hgt, bz); bumpCar.parent = root;
    }
    const roofPanel = MeshBuilder.CreateBox(name + "Roof", { width: wdt * 0.84, height: 0.1, depth: len * 0.44 }, scene);
    roofPanel.material = bodyMat;
    roofPanel.position.set(0, 0.35 + hgt * 0.55 + hgt * 0.5 + 0.04, -len * 0.04); roofPanel.parent = root;
    for (const sx of [-1, 1]) {
      const mirCar = MeshBuilder.CreateBox(name + "Mirror", { width: 0.09, height: 0.22, depth: 0.16 }, scene);
      mirCar.material = trimCarMat; mirCar.position.set(sx * (wdt / 2 + 0.1), hgt * 1.02, len * 0.18); mirCar.parent = root;
    }
    const tailCarMat = solidMaterial(scene, name + "Tail", "#c0392b", { emissive: "#5c0d06" });
    for (const lx of [-wdt * 0.3, wdt * 0.3]) {
      const tl = MeshBuilder.CreateBox(name + "TailLight", { width: 0.34, height: 0.16, depth: 0.08 }, scene);
      tl.material = tailCarMat; tl.position.set(lx, 0.72 * hgt, -len / 2 - 0.16); tl.parent = root;
    }
    const lightMat = solidMaterial(scene, name + "Light", "#ffe9a8", { emissive: "#8a7420" });
    for (const lx of [-wdt * 0.3, wdt * 0.3]) {
      const hl = MeshBuilder.CreateBox(name + "Headlight", { width: 0.34, height: 0.18, depth: 0.08 }, scene);
      hl.material = lightMat; hl.position.set(lx, 0.75 * hgt, len / 2 + 0.02); hl.parent = root;
    }
    mergeNodeChildrenByMaterial(root, name, { bakeSolidVertexColors: true });
    return root;
  }

  // Simplified category-correct COE trucks for traffic (medium rigid box,
  // cement mixer, dump): recognizable silhouettes/proportions, low detail.
  makeTruckMesh(name: string, kind: "box" | "mixer" | "dump", color: string): TransformNode {
    const scene = this.scene;
    const root = new TransformNode(name, scene);
    const len = kind === "mixer" ? 8.6 : kind === "box" ? 8.2 : 7.8;
    const cabMat = solidMaterial(scene, name + "CabMat", color);
    const darkT = solidMaterial(scene, name + "Dark", "#26292d");
    const glassT = solidMaterial(scene, name + "Glass", "#2b3d4e");
    const steelT = solidMaterial(scene, name + "Steel", "#8b9297");
    const TB2 = (nm: string, w: number, h: number, dep: number, mat: any, x: number, y: number, z: number, rx = 0) => {
      const m = MeshBuilder.CreateBox(nm, { width: w, height: h, depth: dep }, scene);
      m.material = mat; m.position.set(x, y, z); if (rx) m.rotation.x = rx; m.parent = root; m.receiveShadows = true;
      return m;
    };
    // COE cab at the front (+Z): flat face, big windshield, bumper, mirrors
    TB2(name + "Cab", 2.4, 1.95, 1.7, cabMat, 0, 1.85, len / 2 - 1.05);
    TB2(name + "WindshieldSurround", 2.26, 1.06, 0.07, darkT, 0, 2.25, len / 2 - 0.19);
    TB2(name + "Windshield", 2.15, 0.95, 0.09, glassT, 0, 2.25, len / 2 - 0.17);
    TB2(name + "GrilleBand", 1.3, 0.52, 0.08, darkT, 0, 1.42, len / 2 - 0.17);
    for (let gi = 0; gi < 3; gi++) TB2(name + "GrilleSlat", 1.16, 0.07, 0.04, steelT, 0, 1.28 + gi * 0.15, len / 2 - 0.13);
    const lampT = solidMaterial(scene, name + "LampMat", "#fff3cf", { emissive: "#a8873a" });
    const drlT = solidMaterial(scene, name + "DrlMat", "#f4f8ff", { emissive: "#b9cfe8" });
    const indT = solidMaterial(scene, name + "IndMat", "#e08a1e", { emissive: "#6b3a04" });
    for (const sx of [-0.92, 0.92]) {
      TB2(name + "HeadlightHousing", 0.54, 0.42, 0.09, darkT, sx, 1.45, len / 2 - 0.17);
      TB2(name + "HeadlightLens", 0.44, 0.2, 0.05, lampT, sx, 1.42, len / 2 - 0.12);
      TB2(name + "DrlStrip", 0.46, 0.07, 0.04, drlT, sx, 1.62, len / 2 - 0.12);
      TB2(name + "Indicator", 0.46, 0.09, 0.04, indT, sx, 1.27, len / 2 - 0.12);
    }
    TB2(name + "Bumper", 2.42, 0.4, 0.24, steelT, 0, 0.82, len / 2 - 0.12);
    for (const sx of [-1, 1]) {
      TB2(name + "SideGlass", 0.07, 0.85, 1.1, glassT, sx * 1.21, 2.25, len / 2 - 1.1);
      TB2(name + "MirrorArm", 0.34, 0.06, 0.06, darkT, sx * 1.32, 2.62, len / 2 - 0.4);
      TB2(name + "Mirror", 0.12, 0.52, 0.34, darkT, sx * 1.46, 2.32, len / 2 - 0.4);
      TB2(name + "MirrorWide", 0.12, 0.24, 0.32, darkT, sx * 1.46, 1.95, len / 2 - 0.4);
      TB2(name + "Step", 0.42, 0.1, 0.8, steelT, sx * 1.28, 0.95, len / 2 - 1.1);
    }
    TB2(name + "Frame", 2.0, 0.45, len - 1.6, darkT, 0, 0.95, -0.55);
    if (kind === "box") {
      TB2(name + "CargoBox", 2.45, 2.35, len - 2.2, solidMaterial(scene, name + "BoxMat", "#e6e2d6"), 0, 2.35, -len / 2 + (len - 2.2) / 2 + 0.35);
    } else if (kind === "dump") {
      const bedMat = solidMaterial(scene, name + "BedMat", "#5d646b");
      const bedLen = len - 2.4;
      TB2(name + "BedFloor", 2.4, 0.18, bedLen, bedMat, 0, 1.35, -len / 2 + bedLen / 2 + 0.3);
      for (const sx of [-1, 1]) TB2(name + "BedSide", 0.1, 1.15, bedLen, bedMat, sx * 1.18, 2.0, -len / 2 + bedLen / 2 + 0.3);
      TB2(name + "BedFront", 2.4, 1.15, 0.1, bedMat, 0, 2.0, -len / 2 + bedLen + 0.3);
      TB2(name + "BedTail", 2.4, 1.15, 0.1, bedMat, 0, 2.0, -len / 2 + 0.3);
    } else {
      // mixer drum: tilted cylinder + end cones on a subframe
      const drumMat = solidMaterial(scene, name + "DrumMat", "#cfd4d6");
      const drum = MeshBuilder.CreateCylinder(name + "Drum", { diameter: 1.95, height: 3.4, tessellation: 14 }, scene);
      drum.material = drumMat; drum.rotation.x = Math.PI / 2 + 0.16;
      drum.position.set(0, 2.45, -1.2); drum.parent = root; drum.receiveShadows = true;
      const coneF = MeshBuilder.CreateCylinder(name + "DrumFront", { diameterTop: 0.55, diameterBottom: 1.9, height: 1.1, tessellation: 14 }, scene);
      coneF.material = drumMat; coneF.rotation.x = Math.PI / 2 + 0.16;
      coneF.position.set(0, 2.72, 0.85); coneF.parent = root;
      const coneR = MeshBuilder.CreateCylinder(name + "DrumRear", { diameterTop: 1.9, diameterBottom: 0.7, height: 1.0, tessellation: 14 }, scene);
      coneR.material = steelT; coneR.rotation.x = Math.PI / 2 + 0.16;
      coneR.position.set(0, 2.18, -3.25); coneR.parent = root;
      const drumBand = MeshBuilder.CreateTorus(name + "DrumBand", { diameter: 1.98, thickness: 0.14, tessellation: 18 }, scene);
      drumBand.material = solidMaterial(scene, name + "StripeMat", "#c96a2a");
      drumBand.rotation.x = Math.PI / 2 + 0.16;
      drumBand.position.set(0, 2.45, -1.2); drumBand.parent = root;
    }
    const wheelMatT = solidMaterial(scene, name + "Wheel", "#1c1c1e");
    const hubMatT = solidMaterial(scene, name + "Hub", "#939aa0");
    const capMatT = solidMaterial(scene, name + "HubCap", "#6d747a");
    for (const [wx, wz] of [[-1.06, len / 2 - 1.35], [1.06, len / 2 - 1.35], [-1.06, -len / 2 + 1.7], [1.06, -len / 2 + 1.7], [-1.06, -len / 2 + 2.85], [1.06, -len / 2 + 2.85]] as [number, number][]) {
      const wheel = MeshBuilder.CreateCylinder(name + "WheelM", { diameter: 1.02, height: 0.33, tessellation: 14 }, scene);
      wheel.material = wheelMatT; wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.51, wz); wheel.parent = root;
      const rimc = MeshBuilder.CreateCylinder(name + "RimM", { diameter: 0.54, height: 0.3, tessellation: 14 }, scene);
      rimc.material = hubMatT; rimc.rotation.z = Math.PI / 2;
      rimc.position.set(wx, 0.51, wz); rimc.parent = root;
      const hubc = MeshBuilder.CreateCylinder(name + "HubM", { diameter: 0.2, height: 0.38, tessellation: 10 }, scene);
      hubc.material = capMatT; hubc.rotation.z = Math.PI / 2;
      hubc.position.set(wx, 0.51, wz); hubc.parent = root;
    }
    mergeNodeChildrenByMaterial(root, name, { bakeSolidVertexColors: true });
    return root;
  }

  private buildTrafficAndCones() {
    const scene = this.scene;
    const carDefs: { frac: number; cruise: number; color: string; small?: boolean; kind?: "box" | "mixer" | "dump" }[] = [
      { frac: 0.12, cruise: 13, color: "#b03a2e" },
      { frac: 0.35, cruise: 10, color: "#e6e2d6", kind: "box" },
      { frac: 0.58, cruise: 14, color: "#d9d4c5" },
      { frac: 0.83, cruise: 10, color: "#c96a2a", kind: "dump" },
      { frac: 0.66, cruise: 9, color: "#d8d3c8", kind: "mixer" },
    ];
    for (let i = 0; i < carDefs.length; i++) {
      const d = carDefs[i];
      const node = d.kind ? this.makeTruckMesh("trafficTruck" + i, d.kind, d.color) : this.makeCarMesh("trafficCar" + i, d.color, d.small);
      const idxFloat = d.frac * this.samples.length;
      const s = this.sampleAtFloat(idxFloat);
      this.traffic.push({
        node, indexFloat: idxFloat, speed: d.cruise, cruise: d.cruise,
        lane: 3.6, // +perp (inside lane) — opposite the recommended player lane
        pos: s.pos.clone(), yaw: s.yaw, len: d.kind === "mixer" ? 8.6 : d.kind === "box" ? 8.2 : d.kind === "dump" ? 7.8 : d.small ? 4.2 : 4.8,
      });
    }
    // parked cars near depots
    for (const dep of this.depots) {
      const car = this.makeCarMesh("parked_" + dep.id, "#8c8f94", true);
      const rotQ = Quaternion.RotationAxis(new Vector3(0, 1, 0), dep.yaw);
      const wp = dep.roadPoint.clone().addInPlace(new Vector3(21, 0, 17).applyRotationQuaternion(rotQ));
      car.position.copyFrom(wp); car.rotation.y = dep.yaw + 0.2;
      this.colliders.push({ x: wp.x, z: wp.z, r: 2.4, label: "parked car" });
    }
    // cone work zone narrowing the inside lane around frac 0.40
    const coneMat = solidMaterial(scene, "coneMat", "#e8641e", { emissive: "#4d1c00" });
    const whiteMat = solidMaterial(scene, "coneWhiteMat", "#f0f0ea");
    const baseIdx = Math.floor(0.40 * this.samples.length);
    for (let i = 0; i < 9; i++) {
      const idx = this.wrapIdx(baseIdx + i * 7);
      const s = this.sampleAtFloat(idx);
      const laneOff = 5.6 - i * 0.55; // taper across the inside lane
      const pos = s.pos.clone().addInPlace(s.perp.multiplyByFloats(laneOff, 0, laneOff));
      const root = new TransformNode("cone" + i, scene);
      root.position.set(pos.x, 0.12, pos.z); root.rotation.y = s.yaw;
      const cone = MeshBuilder.CreateCylinder("coneBody", { diameterTop: 0.08, diameterBottom: 0.62, height: 1.05, tessellation: 10 }, scene);
      cone.material = coneMat; cone.position.y = 0.55; cone.parent = root; cone.receiveShadows = true;
      const band = MeshBuilder.CreateCylinder("coneBand", { diameterTop: 0.34, diameterBottom: 0.46, height: 0.28, tessellation: 10 }, scene);
      band.material = whiteMat; band.position.y = 0.55; band.parent = root;
      const sqBase = MeshBuilder.CreateBox("coneBase", { width: 0.72, height: 0.08, depth: 0.72 }, scene);
      sqBase.material = coneMat; sqBase.position.y = 0.04; sqBase.parent = root;
      let body: any = null;
      if (this.havokEnabled) {
        // dynamic cone body on the cone mesh itself (falls over when knocked)
        try {
          const agg = new PhysicsAggregate(cone, PhysicsShapeType.BOX, { mass: 0.6, friction: 0.8 }, scene);
          agg.body.setMotionType(PhysicsMotionType.DYNAMIC);
          body = agg.body;
        } catch (e) { body = null; }
      }
      this.cones.push({ node: root, x: pos.x, z: pos.z, knocked: false, fallDir: 0, fallAmt: 0, yaw: s.yaw });
      void body; void sqBase;
    }
  }

  knockCone(cone: ConeProp, fromX: number, fromZ: number) {
    if (cone.knocked) return;
    cone.knocked = true;
    cone.fallDir = Math.atan2(cone.x - fromX, cone.z - fromZ);
    if (this.havokEnabled) {
      // impulse the cone mesh body away from the truck
      const coneMesh: any = cone.node.getChildMeshes(false)[0];
      try {
        const body = coneMesh?.physicsBody;
        if (body) {
          body.applyImpulse(new Vector3((cone.x - fromX) * 2.2, 2.2, (cone.z - fromZ) * 2.2), new Vector3(cone.x, 0.6, cone.z));
        }
      } catch (e) { /* fallback animation below still runs via fallAmt */ }
    }
  }

  update(dt: number, truckPos: Vector3, truckSpeed: number, truckYaw: number) {
    this.time += dt;
    // beacon arrows bob + spin
    for (const [, arrow] of this.beaconArrows) {
      arrow.position.y = 13 + Math.sin(this.time * 2.2) * 1.1;
      arrow.rotation.y += dt * 1.2;
    }
    // traffic follows the road in the +index direction, inside lane
    const n = this.samples.length;
    for (const car of this.traffic) {
      // slow/stop if the truck is just ahead in the same corridor
      let desired = car.cruise;
      const dx = truckPos.x - car.pos.x, dz = truckPos.z - car.pos.z;
      const distTruck = Math.hypot(dx, dz);
      if (distTruck < 16) {
        const aheadDot = Math.sin(car.yaw) * dx + Math.cos(car.yaw) * dz;
        if (aheadDot > 0) desired = Math.min(desired, Math.max(0, truckSpeed) * 0.9);
        if (distTruck < 7 && aheadDot > -2) desired = 0;
      }
      car.speed += (desired - car.speed) * Math.min(1, dt * 1.6);
      car.indexFloat = (car.indexFloat + (car.speed * dt * n) / this.totalLength + n) % n;
      const s = this.sampleAtFloat(car.indexFloat);
      car.pos = s.pos.clone().addInPlace(s.perp.multiplyByFloats(car.lane, 0, car.lane));
      car.yaw = s.yaw;
      car.node.position.set(car.pos.x, 0.12, car.pos.z);
      car.node.rotation.y = car.yaw;
      void truckYaw;
    }
    // slow ocean drift so the water does not look frozen
    if (this.oceanTex) {
      this.oceanTex.uOffset = (this.time * 0.006) % 1;
      this.oceanTex.vOffset = (this.time * 0.0035) % 1;
    }
    if (this.foamTex) {
      this.foamTex.uOffset = (this.time * 0.012) % 1;
      this.foamTex.vOffset = (this.time * 0.006) % 1;
    }
    // knocked cones fall over (visual fallback; Havok may also move the cone mesh)
    for (const cone of this.cones) {
      if (cone.knocked && cone.fallAmt < 1) {
        cone.fallAmt = Math.min(1, cone.fallAmt + dt * 4);
        cone.node.rotation.x = -cone.fallAmt * 1.35 * Math.cos(cone.fallDir - cone.yaw);
        cone.node.rotation.z = cone.fallAmt * 1.35 * Math.sin(cone.fallDir - cone.yaw);
        cone.node.position.y = 0.12 - cone.fallAmt * 0.35;
      }
    }
  }

  /** Ground elevation query (flat road plane in Phase 0; replaced by heightmap in Phase 1). */
  getGroundHeight(_x: number, _z: number): number {
    return 0.12;
  }

  /**
   * Load and thin-instance the Phase-0 binary glTF 2.0 (.glb) proof-of-life assets
   * into the live scene (depot freight containers + coastal 台11線 kilometre monuments).
   */
  async loadGlbProps(assetManager: AssetManager): Promise<Mesh[]> {
    const spawned: Mesh[] = [];

    // 1. 20-ft corrugated Taiwanese freight containers stacked neatly in every depot yard
    //    (replacing old procedural boxes — clearly visible in depot & cab-front shots!)
    const containerTransforms: SpawnGlbTransform[] = [];
    for (const d of this.depots) {
      const rotQ = Quaternion.RotationAxis(new Vector3(0, 1, 0), d.yaw);
      const localToWorld = (lx: number, lz: number) =>
        d.roadPoint.clone().addInPlace(new Vector3(lx, 0, lz).applyRotationQuaternion(rotQ));

      const pA = localToWorld(23.5, -18.5);
      containerTransforms.push({ x: pA.x, y: 0.12, z: pA.z, ry: d.yaw + Math.PI / 2 });
      const pB = localToWorld(26.4, -18.5);
      containerTransforms.push({ x: pB.x, y: 0.12, z: pB.z, ry: d.yaw + Math.PI / 2 });
      // Stacked second-tier container on the outer pad
      containerTransforms.push({ x: pB.x, y: 2.71, z: pB.z, ry: d.yaw + Math.PI / 2 + 0.02 });
    }
    // One stacked coastal harbour staging container on the inland overlook along 台11線
    {
      const s = this.sampleAtFloat(Math.floor(0.148 * this.samples.length));
      const p = s.pos.clone().addInPlace(s.perp.multiplyByFloats(-15.5, 0, -15.5));
      containerTransforms.push({ x: p.x, y: 0.12, z: p.z, ry: s.yaw + Math.PI / 2 });
      this.colliders.push({ x: p.x, z: p.z, r: 2.6, label: "coastal freight container" });
    }

    const containerAsset = await assetManager.loadGlb("models/taiwan-freight-container.glb");
    const containerRes = assetManager.spawnGlbInstances(containerAsset, containerTransforms, {
      namePrefix: "glbFreightContainer",
      mode: "thin",
      receiveShadows: true,
      freezeWorldMatrix: true,
    });
    spawned.push(...containerRes.meshes);

    // 2. Beveled 台11線 kilometre marker monuments along the coastal highway & loop shoulders
    const kmTransforms: SpawnGlbTransform[] = [];
    const fracs = [0.07, 0.115, 0.145, 0.165, 0.185, 0.215, 0.295, 0.37, 0.46, 0.56, 0.67, 0.76, 0.88];
    for (const frac of fracs) {
      const s = this.sampleAtFloat(Math.floor(frac * this.samples.length));
      // Place on the ocean-side shoulder (+perp) along 台11線 where clearly visible beside the guardrail
      const sideOff = frac >= 0.06 && frac <= 0.30 ? 9.2 : -9.4;
      const p = s.pos.clone().addInPlace(s.perp.multiplyByFloats(sideOff, 0, sideOff));
      kmTransforms.push({ x: p.x, y: 0.08, z: p.z, ry: s.yaw });
    }

    const kmAsset = await assetManager.loadGlb("models/taiwan-kilometre-post.glb");
    const kmRes = assetManager.spawnGlbInstances(kmAsset, kmTransforms, {
      namePrefix: "glbKilometrePost",
      mode: "thin",
      receiveShadows: true,
      freezeWorldMatrix: true,
    });
    spawned.push(...kmRes.meshes);

    this.glbPropMeshes.push(...spawned);
    return spawned;
  }

  /**
   * Merge static world meshes into 160 m spatial cells grouped by material, and
   * freeze world matrices on all static meshes to eliminate redundant per-frame
   * matrix updates and collapse draw calls well below 300 on Medium & High.
   */
  private optimizeStaticMeshes() {
    const dynamicRoots = new Set<TransformNode>([
      ...this.traffic.map((t) => t.node),
      ...this.cones.map((c) => c.node),
      ...Array.from(this.beacons.values()),
    ]);
    const isUnderDynamic = (m: AbstractMesh): boolean => {
      let cur = m.parent;
      while (cur) {
        if (dynamicRoots.has(cur as TransformNode)) return true;
        cur = cur.parent;
      }
      return false;
    };
    // Keep only dynamic/special/metadata meshes unmerged; allow buildings, depot props,
    // signs, sign backs, posts, kiosks, boats, and parked cars to merge cleanly per 260 m cell!
    const keepSeparateRe =
      /^(ground|roadMesh|roadShoulder|ocean|shore|zone_|serviceZone_|fuelZone|beacon|skyDome|sunDisc|powerWires|cone|traffic|guardrail|utilityPoles|utilityPoleArms|streetlight|seawall|treeTrunks|treeCanopies|palmFronds|roadsideBushes|rocks|tetrapods|mountain|ridge|headland)/i;

    optimizeStaticWorldMeshes(this.scene, {
      cellSize: 260,
      excludeMesh: (m) =>
        isUnderDynamic(m) ||
        Boolean(m.metadata?.text) ||
        keepSeparateRe.test(m.name),
      bakeAlso: (m) =>
        !isUnderDynamic(m) &&
        /^(treeTrunks|treeCanopies|palmFronds|roadsideBushes|utilityPoles|utilityPoleArms|streetlight|guardrail|species.*Trunk|delineator|reflectorStud|quayBuoy)/i.test(m.name),
      skipFreeze: (m) =>
        isUnderDynamic(m) ||
        /^(skyDome|sunDisc|beacon|cone|traffic)/i.test(m.name),
    });
  }

  /** Eligible structural static world meshes for distance-culled CSM shadow casting. */
  getStaticShadowCandidates(): AbstractMesh[] {
    const out: AbstractMesh[] = [];
    const skipRe =
      /^(ground|roadMesh|roadShoulder|ocean|shore|zone_|serviceZone_|fuelZone|beacon|skyDome|sunDisc|powerWires|traffic|cone|tractor|trailer|truck|wheel|cab|steering|dash|seat|reflectorStud|grassTuft|delineator)/i;
    for (const m of this.scene.meshes) {
      if (m.isDisposed() || !m.isVisible || !m.isEnabled()) continue;
      if (skipRe.test(m.name)) continue;
      out.push(m);
    }
    for (const gm of this.glbPropMeshes) {
      if (!out.includes(gm)) out.push(gm);
    }
    return out;
  }
}

function scene0(s: Scene): Scene { return s; }
