import {
  Scene, Vector3, MeshBuilder, StandardMaterial, Color3, VertexData, TransformNode,
  Curve3, Mesh, PhysicsAggregate, PhysicsShapeType, PhysicsMotionType, Quaternion, InstancedMesh,
} from "@babylonjs/core";
import { asphaltMaterial, grassMaterial, buildingMaterial, signMaterial, shopSignMaterial, solidMaterial } from "./textures";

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
export interface ConeProp {
  node: TransformNode; x: number; z: number; knocked: boolean;
  fallDir: number; fallAmt: number; yaw: number;
}

const CONTROL_POINTS: [number, number][] = [
  [0, -260], [120, -232], [212, -122], [232, 28], [172, 150],
  [58, 222], [-72, 232], [-182, 160], [-242, 38], [-212, -112], [-112, -212],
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
  traffic: TrafficCar[] = [];
  cones: ConeProp[] = [];
  private zoneMats = new Map<string, StandardMaterial>();
  private beacons = new Map<string, TransformNode>();
  private beaconArrows = new Map<string, any>();
  time = 0;

  constructor(scene: Scene, havokEnabled: boolean) {
    this.scene = scene;
    this.havokEnabled = havokEnabled;
    this.buildRoadData();
    this.buildGroundAndOcean();
    this.buildRoadMesh();
    this.buildDepots();
    this.buildTowns();
    this.buildTempleAndGasStation();
    this.buildRiceAndHills();
    this.buildTreesAndRocks();
    this.buildSigns();
    this.buildKmPostsAndWarnings();
    this.buildTrafficAndCones();
    this.buildClouds();
    this.buildGuardrailsPolesBridgeStore();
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

  perpAt(i: number): Vector3 {
    const t = this.tangents[this.wrapIdx(i)];
    return new Vector3(-t.z, 0, t.x).normalize();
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
    const oceanMat = solidMaterial(scene, "oceanMat", "#0e4d70");
    oceanMat.specularColor = new Color3(0.03, 0.05, 0.07);
    const ocean = MeshBuilder.CreateGround("ocean", { width: 600, height: 1200 }, scene);
    ocean.position.set(565, 0.05, 0); ocean.material = oceanMat;
    const sandMat = solidMaterial(scene, "sandMat", "#c9ae7c");
    const sand = MeshBuilder.CreateBox("shore", { width: 30, height: 0.18, depth: 800 }, scene);
    sand.position.set(262, 0.07, 0); sand.material = sandMat; sand.receiveShadows = true;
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
    const concreteMat = solidMaterial(scene, "concreteMat", "#9a9a94");
    const wallMats = [
      buildingMaterial(scene, "depotWallA", "#b8b0a0", 2, 6),
      buildingMaterial(scene, "depotWallB", "#a8b4b8", 2, 6),
      buildingMaterial(scene, "depotWallC", "#c0b498", 2, 6),
      buildingMaterial(scene, "depotWallD", "#b0a8b0", 2, 6),
    ];
    const roofMat = solidMaterial(scene, "roofMat", "#6b4a3a");
    const doorMat = solidMaterial(scene, "doorMat", "#3a3f44");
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

      const pad = MeshBuilder.CreateBox("pad", { width: 26, height: 0.14, depth: 48 }, scene);
      pad.material = concreteMat; pad.receiveShadows = true; pad.position.set(16, 0.05, 0); pad.parent = root;

      const wh = MeshBuilder.CreateBox("warehouse", { width: 13, height: 8, depth: 22 }, scene);
      wh.material = wallMats[di % wallMats.length]; wh.position.set(31, 4, 0); wh.parent = root; wh.receiveShadows = true;
      const roof = MeshBuilder.CreateBox("whroof", { width: 14.5, height: 0.7, depth: 23.5 }, scene);
      roof.material = roofMat; roof.position.set(31, 8.35, 0); roof.parent = root;
      const door = MeshBuilder.CreateBox("door", { width: 0.3, height: 5.5, depth: 9 }, scene);
      door.material = doorMat; door.position.set(24.4, 2.8, 0); door.parent = root;
      const sign = MeshBuilder.CreatePlane("depotSign", { width: 11, height: 3.4 }, scene);
      sign.material = signMaterial(scene, "depotSign_" + def.id, [`${def.zh}貨運站`], def.en.toUpperCase());
      sign.position.set(24.25, 6.6, 0); sign.rotation.y = Math.PI / 2; sign.parent = root;

      const rotQ = Quaternion.RotationAxis(new Vector3(0, 1, 0), yaw);
      const toWorld = (ox: number, oz: number) => roadPoint.clone().addInPlace(new Vector3(ox, 0, oz).applyRotationQuaternion(rotQ));

      const crateOffsets: [number, number, number][] = [[20, -14, 0], [21.4, -12.4, 0], [20.2, -12.5, 1.15], [19, 14, 0], [20.5, 15.6, 0], [24.5, -16, 0]];
      for (const [ox, oz, oy] of crateOffsets) {
        const crate = MeshBuilder.CreateBox("crate", { width: 1.15, height: 1.15, depth: 1.15 }, scene);
        crate.material = crateMat;
        const wp = toWorld(ox, oz); wp.y = 0.12 + 0.58 + oy;
        crate.position.copyFrom(wp); crate.rotation.y = yaw + ox * 0.01;
        this.addDynamicProp(crate, PhysicsShapeType.BOX, 6);
        if (oy === 0) this.colliders.push({ x: wp.x, z: wp.z, r: 1.0, label: "crates" });
      }
      for (const [ox, oz] of [[22, 10], [23.2, 11.6], [21, 18]] as [number, number][]) {
        const barrel = MeshBuilder.CreateCylinder("barrel", { diameter: 0.85, height: 1.35, tessellation: 12 }, scene);
        barrel.material = barrelMat;
        const wp = toWorld(ox, oz); wp.y = 0.8;
        barrel.position.copyFrom(wp);
        this.addDynamicProp(barrel, PhysicsShapeType.CYLINDER, 8);
        this.colliders.push({ x: wp.x, z: wp.z, r: 0.8, label: "barrels" });
      }

      // weighbridge (地磅) between road edge and the loading zone
      const wb = MeshBuilder.CreateBox("weighbridge", { width: 5, height: 0.22, depth: 14 }, scene);
      wb.material = solidMaterial(scene, "weighMat_" + def.id, "#3c4044");
      wb.position.set(7.5, 0.18, 0); wb.parent = root; wb.receiveShadows = true;
      for (const ez of [-7.1, 7.1]) {
        const edge = MeshBuilder.CreateBox("weighEdge", { width: 5.1, height: 0.24, depth: 0.35 }, scene);
        edge.material = solidMaterial(scene, "weighEdgeMat_" + def.id + ez, "#d9a400", { emissive: "#5c4300" });
        edge.position.set(7.5, 0.19, ez); edge.parent = root;
      }
      // pallet stacks with cardboard boxes
      const palletMat = solidMaterial(scene, "palletMat", "#9a7a52");
      const cardMat = solidMaterial(scene, "cardboardMat", "#b89a6e");
      for (const [px, pz] of [[22, -19], [24.2, -17.2], [22, 19.5]] as [number, number][]) {
        const wp0 = toWorld(px, pz);
        const pal = MeshBuilder.CreateBox("pallet", { width: 1.8, height: 0.16, depth: 1.8 }, scene);
        pal.material = palletMat; pal.position.set(wp0.x, 0.2, wp0.z); pal.rotation.y = yaw;
        for (let bi = 0; bi < 3; bi++) {
          const bx = MeshBuilder.CreateBox("palletBox", { width: 1.5, height: 0.85, depth: 1.5 }, scene);
          bx.material = cardMat;
          const bp = toWorld(px + (bi % 2) * 0.08 - 0.04, pz + (bi === 2 ? 0.06 : -0.04));
          bx.position.set(bp.x, 0.72 + bi * 0.87, bp.z); bx.rotation.y = yaw + bi * 0.09;
        }
        this.colliders.push({ x: wp0.x, z: wp0.z, r: 1.7, label: "pallets" });
      }
      // container yard (fictional colours, no logos)
      const contColors = ["#a84a32", "#2e6da4", "#3a7a4a", "#b07a2e"];
      const contMat = solidMaterial(scene, "containerMat_" + def.id, contColors[di % contColors.length]);
      for (const [cx, cy] of [[26.5, 1.45], [26.5, 4.15], [23.4, 1.45]] as [number, number][]) {
        const cont = MeshBuilder.CreateBox("container", { width: 2.6, height: 2.6, depth: 12 }, scene);
        cont.material = contMat;
        const cp = toWorld(cx, -19.5);
        cont.position.set(cp.x, cy, cp.z); cont.rotation.y = yaw + Math.PI / 2;
        cont.receiveShadows = true;
      }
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
        for (const [wx, wz] of [[-0.55, 0.75], [0.55, 0.75], [-0.55, -0.85], [0.55, -0.85]] as [number, number][]) {
          const wheel = MeshBuilder.CreateCylinder("forkWheel", { diameter: 0.55, height: 0.28, tessellation: 10 }, scene);
          wheel.material = flDark; wheel.rotation.z = Math.PI / 2; wheel.position.set(wx, 0.28, wz); wheel.parent = flRoot;
        }
        this.colliders.push({ x: fp.x, z: fp.z, r: 2.0, label: "forklift" });
      }

      const zoneMat = new StandardMaterial("zoneMat_" + def.id, scene);
      zoneMat.diffuseColor = new Color3(0.1, 0.55, 0.2);
      zoneMat.emissiveColor = new Color3(0.02, 0.16, 0.04);
      zoneMat.alpha = 0.4; zoneMat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
      const disc = MeshBuilder.CreateCylinder("zone_" + def.id, { diameter: 23, height: 0.1, tessellation: 28 }, scene);
      disc.material = zoneMat; disc.position.set(zoneCenter.x, 0.2, zoneCenter.z); disc.receiveShadows = true;
      this.zoneMats.set(def.id, zoneMat);

      const ringMat = solidMaterial(scene, "zoneRing_" + def.id, "#ffffff", { emissive: "#888888" });
      const ring = MeshBuilder.CreateCylinder("zoneRing", { diameter: 24.6, height: 0.06, tessellation: 28 }, scene);
      ring.material = ringMat; ring.position.set(zoneCenter.x, 0.15, zoneCenter.z);

      const beaconMat = new StandardMaterial("beaconMat_" + def.id, scene);
      beaconMat.diffuseColor = new Color3(0.25, 1, 0.45);
      beaconMat.emissiveColor = new Color3(0.2, 0.9, 0.35);
      beaconMat.alpha = 0.13; beaconMat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
      beaconMat.disableLighting = true;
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
    for (const [did, mat] of this.zoneMats) {
      const active = did === id;
      mat.emissiveColor = active ? new Color3(0.06, 0.5, 0.16) : new Color3(0.02, 0.16, 0.04);
      mat.alpha = active ? 0.65 : 0.35;
      const b = this.beacons.get(did); if (b) b.setEnabled(active);
    }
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
        const side = rnd() < 0.62 ? 1 : -1;
        const distOut = 19 + rnd() * 34;
        const along = (rnd() - 0.5) * 36;
        const pos = s.pos.clone()
          .addInPlace(s.perp.multiplyByFloats(side * distOut, 0, side * distOut))
          .addInPlace(s.tangent.multiplyByFloats(along, 0, along));
        if (pos.x > 232) continue;
        // keep clear of depot zones / pads
        let blocked = false;
        for (const d of this.depots) { const dx = pos.x - d.zoneCenter.x, dz = pos.z - d.zoneCenter.z; if (dx * dx + dz * dz < 30 * 30) { blocked = true; break; } }
        if (blocked) continue;
        const wdt = 8 + rnd() * 10, dep = 8 + rnd() * 10, hgt = 6 + rnd() * 16;
        const b = MeshBuilder.CreateBox("townBld", { width: wdt, height: hgt, depth: dep }, scene);
        b.material = buildingMats[Math.floor(rnd() * buildingMats.length)];
        b.position.set(pos.x, hgt / 2, pos.z);
        b.rotation.y = s.yaw + (rnd() - 0.5) * 0.5;
        b.receiveShadows = true;
        const roof = MeshBuilder.CreateBox("townRoof", { width: wdt + 1.2, height: 0.6, depth: dep + 1.2 }, scene);
        roof.material = roofMats[Math.floor(rnd() * roofMats.length)];
        roof.position.set(pos.x, hgt + 0.3, pos.z); roof.rotation.y = b.rotation.y;
        this.colliders.push({ x: pos.x, z: pos.z, r: Math.max(wdt, dep) * 0.62, label: "building" });
        if (i % 3 === 0) {
          const [txt, bg] = shopTexts[shopIdx % shopTexts.length]; shopIdx++;
          const sm = MeshBuilder.CreatePlane("shopSign", { width: 6, height: 2.2 }, scene);
          sm.material = shopSignMaterial(scene, "shop_" + shopIdx, txt, bg);
          const toRoad = s.pos.subtract(pos); toRoad.y = 0; toRoad.normalize();
          const off = Math.max(wdt, dep) / 2 + 0.35;
          sm.position.set(pos.x + toRoad.x * off, hgt * 0.55, pos.z + toRoad.z * off);
          sm.rotation.y = Math.atan2(-toRoad.x, -toRoad.z);
        }
      }
    }
  }

  private buildTempleAndGasStation() {
    const scene = this.scene;
    // --- Temple near Fengbin, inside the loop ---
    {
      const idx = this.wrapIdx(Math.floor(0.30 * this.samples.length));
      const s = this.sampleAtFloat(idx);
      const pos = s.pos.clone().addInPlace(s.perp.multiplyByFloats(34, 0, 34));
      const root = new TransformNode("temple", scene);
      root.position.copyFrom(pos); root.rotation.y = s.yaw + Math.PI;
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
      tsign.material = shopSignMaterial(scene, "templeSignMat", "媽祖廟", "#a83226");
      // face toward the road: local +Z after yaw+PI points back roughly toward road
      tsign.position.set(0, 6, 5.65); tsign.rotation.y = Math.PI; tsign.parent = root;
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
      gsign.material = signMaterial(scene, "gasSignMat", ["加油站"], "FUEL");
      gsign.position.set(0, 6.4, 0); gsign.parent = root;
      // pad
      const pad = MeshBuilder.CreateBox("gasPad", { width: 20, height: 0.14, depth: 15 }, scene);
      pad.material = solidMaterial(scene, "gasPadMat", "#9a9a94"); pad.position.y = 0.06; pad.parent = root; pad.receiveShadows = true;
    }
  }

  private buildRiceAndHills() {
    const scene = this.scene; const rnd = mulberry32(777);
    const riceMats = [
      solidMaterial(scene, "riceA", "#6ea344"),
      solidMaterial(scene, "riceB", "#8fbf4d"),
      solidMaterial(scene, "riceC", "#c9b95c"),
      solidMaterial(scene, "riceD", "#5d9c6e"),
    ];
    // paddies inside the loop (keep well away from the road ring)
    const spots: [number, number, number, number][] = [
      [-90, -120, 70, 44], [40, -90, 60, 40], [-30, 30, 80, 50], [80, 90, 56, 38],
      [-110, 70, 64, 42], [10, -160, 70, 36], [-140, -30, 52, 60], [120, -40, 48, 52],
      [-60, 140, 66, 36], [90, 150, 50, 34],
    ];
    for (let i = 0; i < spots.length; i++) {
      const [x, z, w, d] = spots[i];
      const field = MeshBuilder.CreateBox("riceField", { width: w, height: 0.22, depth: d }, scene);
      field.material = riceMats[i % riceMats.length];
      field.position.set(x, 0.11, z); field.rotation.y = (rnd() - 0.5) * 0.6;
      field.receiveShadows = true;
      // water strips
      const water = solidMaterial(scene, "riceWater" + i, "#7fb2b8", { alpha: 0.55 });
      for (let k = -1; k <= 1; k++) {
        const strip = MeshBuilder.CreateBox("riceStrip", { width: w * 0.94, height: 0.06, depth: 2.2 }, scene);
        strip.material = water; strip.position.set(x, 0.24, z + k * d * 0.26); strip.rotation.y = field.rotation.y;
      }
    }
    // eastern coastal paddies between road and shore
    for (let i = 0; i < 4; i++) {
      const field = MeshBuilder.CreateBox("riceCoast", { width: 20, height: 0.22, depth: 42 }, scene);
      field.material = riceMats[(i + 1) % riceMats.length];
      field.position.set(248, 0.11, -140 + i * 95);
      field.receiveShadows = true;
    }
    // mountains west / north-west
    const hillMat = solidMaterial(scene, "hillMat", "#3e6b34");
    const rockMat = solidMaterial(scene, "rockMat", "#7d7a74");
    const hills: [number, number, number, number][] = [
      [-380, -220, 150, 95], [-430, -40, 180, 120], [-400, 160, 160, 105], [-330, 320, 140, 80],
      [-180, -420, 170, 90], [40, -440, 190, 85], [-460, -330, 140, 130], [-300, -340, 120, 70],
    ];
    for (const [x, z, r, h] of hills) {
      const hill = MeshBuilder.CreateCylinder("mountain", { diameterTop: r * 0.18, diameterBottom: r * 2, height: h, tessellation: 9 }, scene);
      hill.material = rnd() < 0.3 ? rockMat : hillMat;
      hill.position.set(x, h / 2 - 2, z);
      hill.rotation.y = rnd() * Math.PI;
    }
    // smaller green hills east-north beyond road end (not in ocean)
    for (const [x, z, r, h] of [[190, -360, 90, 45], [-60, 380, 110, 55]] as [number, number, number, number][]) {
      const hill = MeshBuilder.CreateSphere("hill", { diameter: r * 2, segments: 12 }, scene);
      hill.material = hillMat; hill.position.set(x, -r * 0.35, z); hill.scaling.y = h / r;
    }
  }

  private buildTreesAndRocks() {
    const scene = this.scene; const rnd = mulberry32(4242);
    const trunkMesh = MeshBuilder.CreateCylinder("trunkProto", { diameter: 0.45, height: 2.6, tessellation: 6 }, scene);
    trunkMesh.material = solidMaterial(scene, "trunkMat", "#6b4a2f");
    trunkMesh.isVisible = false;
    const leafMesh = MeshBuilder.CreateSphere("leafProto", { diameter: 3.4, segments: 8 }, scene);
    leafMesh.material = solidMaterial(scene, "leafMat", "#3f7a30");
    leafMesh.isVisible = false;
    const palmTop = MeshBuilder.CreateCylinder("palmProto", { diameterTop: 0.4, diameterBottom: 3.6, height: 1.6, tessellation: 7 }, scene);
    palmTop.material = solidMaterial(scene, "palmMat", "#4c8a3a");
    palmTop.isVisible = false;

    const positions: { x: number; z: number; s: number; palm: boolean }[] = [];
    let guard = 0;
    while (positions.length < 170 && guard++ < 4000) {
      const x = -420 + rnd() * 650; const z = -380 + rnd() * 760;
      if (x > 250) continue;
      // far enough from road?
      let ok = true;
      for (let i = 0; i < this.samples.length; i += 6) {
        const s = this.samples[i]; const dx = s.x - x, dz = s.z - z;
        if (dx * dx + dz * dz < 13 * 13) { ok = false; break; }
      }
      if (!ok) continue;
      for (const d of this.depots) { const dx = d.zoneCenter.x - x, dz = d.zoneCenter.z - z; if (dx * dx + dz * dz < 22 * 22) { ok = false; break; } }
      if (!ok) continue;
      positions.push({ x, z, s: 0.8 + rnd() * 0.9, palm: x > 150 && rnd() < 0.5 });
    }
    const trunkInst: InstancedMesh[] = [], leafInst: InstancedMesh[] = [], palmInst: InstancedMesh[] = [];
    positions.forEach((p, i) => {
      const t = new InstancedMesh("trunk" + i, trunkMesh);
      t.position.set(p.x, 1.3 * p.s, p.z); t.scaling.setAll(p.s);
      trunkInst.push(t);
      if (p.palm) {
        const c = new InstancedMesh("palmTop" + i, palmTop);
        c.position.set(p.x, 5.4 * p.s, p.z); c.scaling.setAll(p.s); c.rotation.y = i;
        palmInst.push(c);
      } else {
        const l = new InstancedMesh("leaf" + i, leafMesh);
        l.position.set(p.x, (3.6 + (i % 3) * 0.5) * p.s, p.z); l.scaling.setAll(p.s); l.rotation.y = i * 1.7;
        leafInst.push(l);
      }
    });
    void trunkInst; void leafInst; void palmInst;
    // coastal rocks
    const rockMat = solidMaterial(scene, "coastRockMat", "#8a857c");
    for (let i = 0; i < 26; i++) {
      const r = MeshBuilder.CreateCylinder("coastRock", { diameterTop: 0.6, diameterBottom: 2 + rnd() * 3, height: 1 + rnd() * 2, tessellation: 6 }, scene);
      r.material = rockMat;
      r.position.set(252 + rnd() * 22, 0.5, -340 + rnd() * 680);
      r.rotation.y = rnd() * 3;
    }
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
    const postMat = solidMaterial(scene, "signPostMat", "#6a7076");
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
      board.material = signMaterial(scene, "roadSignMat" + i, def.lines, def.sub);
      // Babylon plane front faces local -Z; with no extra rotation front = -tangent (toward approaching drivers)
      board.rotation.y = 0;
      board.position.set(0, 4.4, -0.16); board.parent = root;
      const back = MeshBuilder.CreateBox("signBack", { width: 7.3, height: 3.1, depth: 0.12 }, scene);
      back.material = postMat; back.position.set(0, 4.4, -0.05); back.parent = root;
    }
    // start area welcome sign
    const s0 = this.sampleAtFloat(30);
    const outward0 = s0.perp.multiplyByFloats(-1, 0, -1);
    const pos0 = s0.pos.clone().addInPlace(outward0.multiplyByFloats(11, 0, 11));
    const board = MeshBuilder.CreatePlane("welcomeSign", { width: 10, height: 4 }, scene);
    board.material = signMaterial(scene, "welcomeSignMat", ["東部海岸公路"], "EAST COAST HIGHWAY");
    board.position.set(pos0.x, 4.6, pos0.z);
    board.rotation.y = s0.yaw;
  }

  private buildGuardrailsPolesBridgeStore() {
    const scene = this.scene;
    // ---- W-beam guardrail ribbon along the ocean-side shoulder of 台11 (frac .03-.55) ----
    {
      const startI = Math.floor(0.03 * this.samples.length);
      const endI = Math.floor(0.55 * this.samples.length);
      const positions: number[] = [], normals: number[] = [], indices: number[] = [];
      const railMat = solidMaterial(scene, "guardrailMat", "#a7b0b6");
      railMat.specularColor = new Color3(0.6, 0.65, 0.7);
      railMat.backFaceCulling = false;
      let v = 0;
      for (let i = startI; i <= endI; i += 2) {
        const smp = this.sampleAtFloat(i);
        const out = smp.perp.multiplyByFloats(-1, 0, -1);
        const x = smp.pos.x + out.x * 8.4, z = smp.pos.z + out.z * 8.4;
        positions.push(x, 0.5, z, x, 0.98, z);
        normals.push(out.x, 0, out.z, out.x, 0, out.z);
        if (v >= 2) { const a = v - 2; indices.push(a, v, a + 1, v, v + 1, a + 1); }
        v += 2;
      }
      const rail = new Mesh("guardrail", scene);
      const vd = new VertexData();
      vd.positions = positions; vd.normals = normals; vd.indices = indices;
      vd.applyToMesh(rail);
      rail.material = railMat;
      const postMat = solidMaterial(scene, "guardPostMat", "#6f777e");
      for (let i = startI; i <= endI; i += 15) {
        const smp = this.sampleAtFloat(i);
        const out = smp.perp.multiplyByFloats(-1, 0, -1);
        const post = MeshBuilder.CreateBox("guardPost", { width: 0.18, height: 0.95, depth: 0.18 }, scene);
        post.material = postMat;
        post.position.set(smp.pos.x + out.x * 8.55, 0.48, smp.pos.z + out.z * 8.55);
        post.rotation.y = smp.yaw;
      }
    }
    // ---- utility poles along the mountain side (+perp, inside the loop) ----
    {
      const poleMat = solidMaterial(scene, "poleMat", "#6b543c");
      const armMat = solidMaterial(scene, "poleArmMat", "#574434");
      for (let i = 12; i < this.samples.length; i += 36) {
        const smp = this.sampleAtFloat(i);
        const pos = smp.pos.clone().addInPlace(smp.perp.multiplyByFloats(11.5, 0, 11.5));
        let nearDepot = false;
        for (const d of this.depots) { const dx = d.zoneCenter.x - pos.x, dz = d.zoneCenter.z - pos.z; if (dx * dx + dz * dz < 26 * 26) { nearDepot = true; break; } }
        if (nearDepot) continue;
        const pole = MeshBuilder.CreateCylinder("utilityPole", { diameter: 0.32, height: 9.5, tessellation: 7 }, scene);
        pole.material = poleMat; pole.position.set(pos.x, 4.75, pos.z); pole.rotation.y = smp.yaw;
        const arm = MeshBuilder.CreateBox("poleArm", { width: 2.6, height: 0.16, depth: 0.16 }, scene);
        arm.material = armMat; arm.position.set(pos.x, 8.7, pos.z); arm.rotation.y = smp.yaw;
        const arm2 = MeshBuilder.CreateBox("poleArm2", { width: 2.0, height: 0.14, depth: 0.14 }, scene);
        arm2.material = armMat; arm2.position.set(pos.x, 7.9, pos.z); arm2.rotation.y = smp.yaw;
      }
    }
    // ---- 三仙台 eight-arch bridge landmark over the water (decorative, east of the road) ----
    {
      const idx = this.wrapIdx(Math.floor(0.45 * this.samples.length));
      const smp = this.sampleAtFloat(idx);
      const outward = smp.perp.multiplyByFloats(-1, 0, -1);
      const center = smp.pos.clone().addInPlace(outward.multiplyByFloats(82, 0, 82));
      const yaw = Math.atan2(outward.x, outward.z);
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
    // ---- convenience store near Hualien (generic, no brand) + parked scooters ----
    {
      const idx = this.wrapIdx(Math.floor(0.045 * this.samples.length));
      const smp = this.sampleAtFloat(idx);
      const pos = smp.pos.clone().addInPlace(smp.perp.multiplyByFloats(26, 0, 26));
      const root = new TransformNode("convenienceStore", scene);
      root.position.copyFrom(pos); root.rotation.y = smp.yaw + Math.PI;
      const wall = MeshBuilder.CreateBox("storeWall", { width: 13, height: 5, depth: 9 }, scene);
      wall.material = solidMaterial(scene, "storeWallMat", "#e5e1d6"); wall.position.y = 2.5; wall.parent = root; wall.receiveShadows = true;
      const glass = MeshBuilder.CreateBox("storeGlass", { width: 11, height: 2.6, depth: 0.2 }, scene);
      glass.material = solidMaterial(scene, "storeGlassMat", "#22303c"); glass.position.set(0, 1.7, 4.6); glass.parent = root;
      const stripe = MeshBuilder.CreateBox("storeStripe", { width: 13.2, height: 0.8, depth: 9.2 }, scene);
      stripe.material = solidMaterial(scene, "storeStripeMat", "#1d8a4a"); stripe.position.y = 4.6; stripe.parent = root;
      const stripe2 = MeshBuilder.CreateBox("storeStripe2", { width: 13.2, height: 0.35, depth: 9.2 }, scene);
      stripe2.material = solidMaterial(scene, "storeStripe2Mat", "#e8641e"); stripe2.position.y = 3.95; stripe2.parent = root;
      const sign = MeshBuilder.CreatePlane("storeSign", { width: 8, height: 1.8 }, scene);
      sign.material = shopSignMaterial(scene, "storeSignMat", "便利商店", "#1d8a4a");
      sign.position.set(0, 4.0, 4.75); sign.rotation.y = Math.PI; sign.parent = root;
      this.colliders.push({ x: pos.x, z: pos.z, r: 7.5, label: "convenience store" });
      const scooterSpots = [new Vector3(5.5, 0, 6.5), new Vector3(7.2, 0, 6.2)];
      scooterSpots.forEach((local, i) => {
        const sc = this.makeScooter("scooterStore" + i, i === 0 ? "#c0392b" : "#2e6da4");
        const wp = pos.clone().addInPlace(local.applyRotationQuaternion(Quaternion.RotationAxis(new Vector3(0, 1, 0), smp.yaw + Math.PI)));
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
      face.material = shopSignMaterial(scene, "kmFaceMat" + i, `台11 ${km}K`, "#20242a");
      face.position.set(pos.x - smp.tangent.x * 0.22, 0.98, pos.z - smp.tangent.z * 0.22);
      face.rotation.y = smp.yaw;
    });
    const warnings: { frac: number; text: string; side: number }[] = [
      { frac: 0.19, text: "落石注意", side: 1 },
      { frac: 0.36, text: "測速照相", side: 1 },
      { frac: 0.48, text: "彎路注意", side: 1 },
      { frac: 0.68, text: "落石注意", side: 1 },
    ];
    const poleMat = solidMaterial(scene, "warnPostMat", "#5d646b");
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
      board.material = shopSignMaterial(scene, "warnMat" + i, w.text, "#e3a008", "#17130a");
      board.position.set(pos.x, 3.6, pos.z);
      board.rotation.y = smp.yaw;
      const back = MeshBuilder.CreateBox("warnBack", { width: 3.85, height: 1.75, depth: 0.08 }, scene);
      back.material = poleMat; back.position.set(pos.x + smp.tangent.x * 0.08, 3.6, pos.z + smp.tangent.z * 0.08); back.rotation.y = smp.yaw;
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
    for (const [wx, wz] of [[-wdt / 2, len * 0.32], [wdt / 2, len * 0.32], [-wdt / 2, -len * 0.32], [wdt / 2, -len * 0.32]] as [number, number][]) {
      const wheel = MeshBuilder.CreateCylinder(name + "WheelM", { diameter: 0.62, height: 0.3, tessellation: 10 }, scene);
      wheel.material = wheelMat; wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.31, wz); wheel.parent = root;
    }
    const lightMat = solidMaterial(scene, name + "Light", "#ffe9a8", { emissive: "#8a7420" });
    for (const lx of [-wdt * 0.3, wdt * 0.3]) {
      const hl = MeshBuilder.CreateBox(name + "Headlight", { width: 0.34, height: 0.18, depth: 0.08 }, scene);
      hl.material = lightMat; hl.position.set(lx, 0.75 * hgt, len / 2 + 0.02); hl.parent = root;
    }
    return root;
  }

  private buildTrafficAndCones() {
    const scene = this.scene;
    const carDefs: { frac: number; cruise: number; color: string; small?: boolean }[] = [
      { frac: 0.12, cruise: 13, color: "#b03a2e" },
      { frac: 0.35, cruise: 11, color: "#2e6db0", small: true },
      { frac: 0.58, cruise: 14, color: "#d9d4c5" },
      { frac: 0.83, cruise: 12, color: "#3a7a4a", small: true },
    ];
    for (let i = 0; i < carDefs.length; i++) {
      const d = carDefs[i];
      const node = this.makeCarMesh("trafficCar" + i, d.color, d.small);
      const idxFloat = d.frac * this.samples.length;
      const s = this.sampleAtFloat(idxFloat);
      this.traffic.push({
        node, indexFloat: idxFloat, speed: d.cruise, cruise: d.cruise,
        lane: 3.6, // +perp (inside lane) — opposite the recommended player lane
        pos: s.pos.clone(), yaw: s.yaw, len: d.small ? 4.2 : 4.8,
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

  private buildClouds() {
    const scene = this.scene;
    const cloudMat = solidMaterial(scene, "cloudMat", "#ffffff", { alpha: 0.85 });
    cloudMat.disableLighting = true;
    cloudMat.emissiveColor = new Color3(0.92, 0.95, 1.0);
    const rnd = mulberry32(99);
    for (let i = 0; i < 10; i++) {
      const root = new TransformNode("cloud" + i, scene);
      root.position.set(-420 + rnd() * 900, 95 + rnd() * 40, -420 + rnd() * 840);
      for (let j = 0; j < 4; j++) {
        const puff = MeshBuilder.CreateSphere("cloudPuff", { diameter: 22 + rnd() * 20, segments: 8 }, scene);
        puff.material = cloudMat; puff.scaling.y = 0.32;
        puff.position.set((j - 1.5) * 16, (rnd() - 0.5) * 3, (rnd() - 0.5) * 10);
        puff.parent = root; puff.isPickable = false;
      }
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
}

function scene0(s: Scene): Scene { return s; }
