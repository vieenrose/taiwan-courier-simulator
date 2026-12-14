import {
  Scene, MeshBuilder, Mesh, Color3, VertexBuffer, TransformNode, Vector3,
  Matrix, Quaternion, StandardMaterial, Material, VertexData,
} from "@babylonjs/core";
import type { World } from "./world";
import { USE_DENSE_SCENERY } from "./quality";
import {
  grassTuftMaterial, rockMaterial, solidMaterial, metalMaterial, shopSignMaterial,
  concreteMaterial, windowGlassMaterial,
} from "./textures";

/**
 * v5 scenery density pass. Everything here is Medium/High only (Low keeps the
 * old lowfx scene and its performance). Repeated vegetation, grass and small
 * roadside furniture use thin instances (1-3 draw calls per species); facade
 * detailing and harbour props are merged per material so the added density
 * does not explode the draw-call count.
 */
export function buildSceneryDetail(world: World) {
  if (!USE_DENSE_SCENERY) return;
  const scene = world.scene;
  const rnd = mulberry32(88051);
  const n = world.samples.length;

  // ---------------------------------------------------------------- helpers
  const paint = (mesh: Mesh, hex: string) => {
    const count = mesh.getTotalVertices();
    const c = Color3.FromHexString(hex);
    const data = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      data[i * 4] = c.r; data[i * 4 + 1] = c.g; data[i * 4 + 2] = c.b; data[i * 4 + 3] = 1;
    }
    mesh.setVerticesData(VertexBuffer.ColorKind, data, false, 4);
    return mesh;
  };
  const merge = (parts: Mesh[], name: string, mat: Material): Mesh | null => {
    if (!parts.length) return null;
    const m = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    if (!m) return null;
    m.name = name;
    m.material = mat;
    m.receiveShadows = true;
    m.isPickable = false;
    return m;
  };
  const thin = (base: Mesh, matrices: Matrix[], name: string) => {
    if (!matrices.length) { base.dispose(); return null; }
    const data = new Float32Array(matrices.length * 16);
    matrices.forEach((m, i) => m.copyToArray(data, i * 16));
    base.thinInstanceSetBuffer("matrix", data, 16, true);
    base.thinInstanceRefreshBoundingInfo(false);
    base.name = name;
    base.isPickable = false;
    base.receiveShadows = true;
    base.alwaysSelectAsActiveMesh = false;
    return base;
  };
  const mat4 = (x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number) =>
    Matrix.Compose(new Vector3(sx, sy, sz), Quaternion.RotationAxis(Vector3.Up(), ry), new Vector3(x, y, z));

  const forestMat = new StandardMaterial("forestVertexMat", scene);
  forestMat.diffuseColor = Color3.White();
  forestMat.specularColor = new Color3(0.03, 0.04, 0.03);
  forestMat.emissiveColor = new Color3(0.035, 0.045, 0.025);

  // ---------------------------------------------------- vegetation species
  // Broadleaf: tapered trunk + three offset canopy blobs.
  const makeBroadleaf = () => {
    const parts: Mesh[] = [];
    const trunk = MeshBuilder.CreateCylinder("blTrunk", { diameterTop: 0.26, diameterBottom: 0.5, height: 3.4, tessellation: 7 }, scene);
    paint(trunk, "#6a4a30"); parts.push(trunk);
    const blobs: [number, number, number, number, string][] = [
      [0, 3.9, 0, 3.5, "#3f7a32"], [1.35, 4.5, 0.3, 2.4, "#4d8a3b"],
      [-1.25, 4.3, -0.4, 2.2, "#588f45"], [0.25, 4.9, 1.05, 1.9, "#457a35"],
    ];
    for (const [x, y, z, d, col] of blobs) {
      const b = MeshBuilder.CreateSphere("blBlob", { diameter: d, segments: 8 }, scene);
      b.position.set(x, y, z); b.scaling.y = 0.72; paint(b, col); parts.push(b);
    }
    return merge(parts, "speciesBroadleaf", forestMat);
  };
  // Rain-tree / acacia: tall bare trunk, wide flat crown.
  const makeAcacia = () => {
    const parts: Mesh[] = [];
    const trunk = MeshBuilder.CreateCylinder("acTrunk", { diameterTop: 0.24, diameterBottom: 0.55, height: 5.2, tessellation: 7 }, scene);
    trunk.position.y = 2.6; paint(trunk, "#6d5138"); parts.push(trunk);
    for (const [x, y, z, d, col] of [
      [0, 5.4, 0, 4.8, "#4f8038"], [1.8, 5.2, 0.4, 3.4, "#5a8c3e"], [-1.7, 5.5, -0.3, 3.2, "#467430"],
      [0.5, 5.1, 1.7, 2.8, "#578a3b"],
    ] as [number, number, number, number, string][]) {
      const b = MeshBuilder.CreateSphere("acBlob", { diameter: d, segments: 8 }, scene);
      b.position.set(x, y, z); b.scaling.y = 0.34; paint(b, col); parts.push(b);
    }
    return merge(parts, "speciesAcacia", forestMat);
  };
  // Betel palm: slender ringed trunk + seven drooping fronds.
  const makePalm = () => {
    const parts: Mesh[] = [];
    const trunk = MeshBuilder.CreateCylinder("pmTrunk", { diameterTop: 0.2, diameterBottom: 0.38, height: 6.4, tessellation: 7 }, scene);
    trunk.position.y = 3.2; paint(trunk, "#7a6448"); parts.push(trunk);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const f = MeshBuilder.CreateBox("pmFrond", { width: 0.3, height: 0.07, depth: 2.9 }, scene);
      f.position.set(Math.sin(a) * 1.15, 6.5 + (k % 2) * 0.18, Math.cos(a) * 1.15);
      f.rotation.set(0.62, a, 0);
      paint(f, k % 2 ? "#4c8a3a" : "#3f7a32"); parts.push(f);
    }
    const spear = MeshBuilder.CreateCylinder("pmSpear", { diameterTop: 0.04, diameterBottom: 0.36, height: 1.1, tessellation: 6 }, scene);
    spear.position.y = 6.9; paint(spear, "#5a9440"); parts.push(spear);
    return merge(parts, "speciesPalm", forestMat);
  };
  const broadleaf = makeBroadleaf();
  const acacia = makeAcacia();
  const palm = makePalm();

  const mBroad: Matrix[] = [], mAcacia: Matrix[] = [], mPalm: Matrix[] = [];
  const used: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number) => {
    for (const u of used) {
      const dx = u.x - x, dz = u.z - z;
      if (dx * dx + dz * dz < (u.r + 2.2) * (u.r + 2.2)) return false;
    }
    return true;
  };
  const nearRoad = (x: number, z: number, min: number) => {
    for (let i = 0; i < n; i += 3) {
      const s = world.samples[i]; const dx = s.x - x, dz = s.z - z;
      if (dx * dx + dz * dz < min * min) return true;
    }
    return false;
  };
  const nearDepot = (x: number, z: number, min: number) => {
    for (const d of world.depots) {
      const dx = d.zoneCenter.x - x, dz = d.zoneCenter.z - z;
      if (dx * dx + dz * dz < min * min) return true;
    }
    return false;
  };
  // dense roadside / foothill vegetation
  let attempts = 0;
  while (mBroad.length + mAcacia.length + mPalm.length < 360 && attempts++ < 12000) {
    // 70% near the corridor, 30% in the foothills
    let x: number, z: number;
    if (rnd() < 0.7) {
      const idx = Math.floor(rnd() * n);
      const s = world.sampleAtFloat(idx);
      const side = rnd() < 0.55 ? 1 : -1;
      const dist = 12 + rnd() * 46;
      x = s.pos.x + s.perp.x * side * dist + (rnd() - 0.5) * 24;
      z = s.pos.z + s.perp.z * side * dist + (rnd() - 0.5) * 24;
    } else {
      x = -420 + rnd() * 640; z = -380 + rnd() * 760;
    }
    if (x > 243 || x < -470) continue;
    if (nearRoad(x, z, 13.5) || nearDepot(x, z, 23)) continue;
    if (!free(x, z)) continue;
    const s = 0.7 + rnd() * 0.65;
    const rot = rnd() * Math.PI * 2;
    const nearCoast = x > 170;
    if (nearCoast && rnd() < 0.55) {
      mPalm.push(mat4(x, 0, z, rot, s * (0.9 + rnd() * 0.3), s, s * (0.9 + rnd() * 0.3)));
      used.push({ x, z, r: 1.4 * s });
    } else if (rnd() < 0.45) {
      mAcacia.push(mat4(x, 0, z, rot, s * (1.0 + rnd() * 0.4), s, s));
      used.push({ x, z, r: 2.0 * s });
    } else {
      mBroad.push(mat4(x, 0, z, rot, s, s * (0.85 + rnd() * 0.5), s));
      used.push({ x, z, r: 1.7 * s });
    }
  }
  const bl = broadleaf ? thin(broadleaf, mBroad, "denseBroadleaf") : null; if (bl) bl.receiveShadows = false;
  const ac = acacia ? thin(acacia, mAcacia, "denseAcacia") : null; if (ac) ac.receiveShadows = false;
  const pm = palm ? thin(palm, mPalm, "densePalms") : null; if (pm) pm.receiveShadows = false;

  // ------------------------------------------------------ grass / weeds
  const tuftGeo = () => {
    const parts: Mesh[] = [];
    for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
      const p = MeshBuilder.CreatePlane("tuftPlane", { width: 1.0, height: 0.32 }, scene);
      p.position.y = 0.16; p.rotation.y = a;
      parts.push(p);
    }
    const m = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    return m;
  };
  const mTuft: Matrix[] = [], mTuftDry: Matrix[] = [];
  attempts = 0;
  while (mTuft.length + mTuftDry.length < 3200 && attempts++ < 30000) {
    const idx = Math.floor(rnd() * n);
    const s = world.sampleAtFloat(idx);
    const side = rnd() < 0.5 ? -1 : 1;
    const dist = 7.4 + rnd() * 8.5;
    const x = s.pos.x + s.perp.x * side * dist + (rnd() - 0.5) * 3;
    const z = s.pos.z + s.perp.z * side * dist + (rnd() - 0.5) * 3;
    if (x > 242) continue;
    if (nearDepot(x, z, 17)) continue;
    const sc = 0.6 + rnd() * 0.6;
    const m = mat4(x, 0.02, z, rnd() * Math.PI * 2, sc, sc, sc);
    if (rnd() < 0.22) mTuftDry.push(m); else mTuft.push(m);
  }
  const tuft = tuftGeo();
  if (tuft) {
    const g = thin(tuft, mTuft, "grassTufts");
    if (g) { g.material = grassTuftMaterial(scene, false); g.receiveShadows = false; }
  }
  const tuftDryGeo = tuftGeo();
  if (tuftDryGeo) {
    const g = thin(tuftDryGeo, mTuftDry, "weedTufts");
    if (g) { g.material = grassTuftMaterial(scene, true); g.receiveShadows = false; }
  }

  // ---------------------------------------------------- coastal boulders
  const boulderBase = MeshBuilder.CreateSphere("boulderBase", { diameter: 2, segments: 9 }, scene);
  {
    const pos = boulderBase.getVerticesData(VertexBuffer.PositionKind);
    const idxArr = boulderBase.getIndices();
    if (pos) {
      for (let vi = 0; vi < pos.length; vi += 3) {
        const px = pos[vi], py = pos[vi + 1], pz = pos[vi + 2];
        const nn = 1 + 0.23 * Math.sin(px * 3.3 + 1.2) * Math.cos(pz * 2.9 - 0.7) + 0.11 * Math.sin(py * 4.1 + px * 2.3);
        pos[vi] *= nn; pos[vi + 1] *= 1 + (nn - 1) * 0.55; pos[vi + 2] *= nn;
      }
      boulderBase.setVerticesData(VertexBuffer.PositionKind, pos);
      if (idxArr) {
        const normals: number[] = [];
        VertexData.ComputeNormals(pos, idxArr, normals);
        boulderBase.setVerticesData(VertexBuffer.NormalKind, normals);
      }
    }
  }
  const rockBase = boulderBase;
  const mRock: Matrix[] = [];
  for (let i = 0; i < 170; i++) {
    const coastal = i < 115;
    const x = coastal ? 244 + rnd() * 24 : -380 + rnd() * 600;
    const z = coastal ? -350 + rnd() * 700 : -360 + rnd() * 720;
    if (!coastal && (nearRoad(x, z, 13) || nearDepot(x, z, 24))) continue;
    const s = coastal ? 0.65 + rnd() * 2.4 : 0.9 + rnd() * 2.8;
    mRock.push(mat4(x, s * 0.15, z, rnd() * Math.PI * 2, s * (0.8 + rnd() * 0.5), s * (0.5 + rnd() * 0.4), s * (0.8 + rnd() * 0.5)));
  }
  const rockMat = rockMaterial(scene, "boulderRock");
  thin(rockBase, mRock, "coastalBoulders");
  rockBase.material = rockMat;

  // ---------------------------------------------- delineators + studs
  // white roadside delineator posts (ocean side), red reflector head
  const delPost = MeshBuilder.CreateBox("delineatorPost", { width: 0.12, height: 1.0, depth: 0.12 }, scene);
  paint(delPost, "#e8e4d8");
  delPost.position.y = 0.5;
  const delRefl = MeshBuilder.CreateBox("delineatorReflector", { width: 0.14, height: 0.13, depth: 0.03 }, scene);
  paint(delRefl, "#c0392b");
  delRefl.position.set(0, 0.86, -0.08);
  const delParts = Mesh.MergeMeshes([delPost, delRefl], true, true, undefined, false, false);
  if (delParts) { delParts.material = forestMat; delParts.useVertexColors = true; }
  const mDel: Matrix[] = [];
  for (let i = 6; i < n; i += 13) {
    const s = world.sampleAtFloat(i);
    const x = s.pos.x - s.perp.x * 7.6, z = s.pos.z - s.perp.z * 7.6;
    if (x > 244) continue;
    mDel.push(mat4(x, 0.06, z, s.yaw, 1, 1, 1));
  }
  if (delParts) thin(delParts, mDel, "delineatorPosts");

  // reflector studs along both lane edges + centre line
  const stud = MeshBuilder.CreateBox("reflectorStud", { width: 0.12, height: 0.025, depth: 0.07 }, scene);
  stud.material = solidMaterial(scene, "reflectorStudMat", "#f2c14a", { emissive: "#8a6410" });
  const mStud: Matrix[] = [];
  for (let i = 0; i < n; i += 5) {
    const s = world.sampleAtFloat(i);
    for (const off of [-3.55, 3.55]) {
      mStud.push(mat4(s.pos.x + s.perp.x * off, 0.14, s.pos.z + s.perp.z * off, s.yaw, 1, 1, 1));
    }
  }
  thin(stud, mStud, "reflectorStuds");

  // -------------------------------------------------- bus shelters x2
  const shelterStruct: Mesh[] = [], shelterGlass: Mesh[] = [], shelterRoof: Mesh[] = [];
  const shelterSpots = [0.325, 0.605];
  for (let si = 0; si < shelterSpots.length; si++) {
    const idx = Math.floor(shelterSpots[si] * n);
    const s = world.sampleAtFloat(idx);
    const side = 1;
    const cx = s.pos.x + s.perp.x * side * 11.5;
    const cz = s.pos.z + s.perp.z * side * 11.5;
    const yaw = s.yaw;
    const root = new TransformNode("busShelter" + si, scene);
    root.position.set(cx, 0, cz); root.rotation.y = yaw;
    // two posts at the back, roof slab, back + side glass, bench
    for (const px of [-1.9, 1.9]) {
      const post = MeshBuilder.CreateBox("shelterPost", { width: 0.13, height: 2.5, depth: 0.13 }, scene);
      post.position.set(px, 1.25, 0.8); post.parent = root; shelterStruct.push(post);
      const leg = MeshBuilder.CreateBox("shelterLeg", { width: 0.11, height: 2.5, depth: 0.11 }, scene);
      leg.position.set(px, 1.25, -0.75); leg.parent = root; shelterStruct.push(leg);
    }
    const roof = MeshBuilder.CreateBox("shelterRoof", { width: 4.4, height: 0.12, depth: 2.2 }, scene);
    roof.position.set(0, 2.55, 0); roof.parent = root; shelterRoof.push(roof);
    const backGlass = MeshBuilder.CreateBox("shelterBackGlass", { width: 4.1, height: 1.9, depth: 0.05 }, scene);
    backGlass.position.set(0, 1.35, 0.82); backGlass.parent = root; shelterGlass.push(backGlass);
    for (const px of [-2.05, 2.05]) {
      const sideGlass = MeshBuilder.CreateBox("shelterSideGlass", { width: 0.05, height: 1.9, depth: 1.6 }, scene);
      sideGlass.position.set(px, 1.35, 0); sideGlass.parent = root; shelterGlass.push(sideGlass);
    }
    const bench = MeshBuilder.CreateBox("shelterBench", { width: 3.2, height: 0.1, depth: 0.42 }, scene);
    bench.position.set(0, 0.55, 0.55); bench.parent = root; shelterStruct.push(bench);
    const benchBack = MeshBuilder.CreateBox("shelterBenchBack", { width: 3.2, height: 0.5, depth: 0.08 }, scene);
    benchBack.position.set(0, 0.85, 0.76); benchBack.parent = root; shelterStruct.push(benchBack);
    const board = MeshBuilder.CreatePlane("shelterSign", { width: 1.5, height: 0.55 }, scene);
    board.material = shopSignMaterial(scene, "shelterSignMat" + si, "公車站", "#2e5a88");
    board.position.set(0, 2.2, -1.02); board.rotation.y = Math.PI; board.parent = root;
    // bin beside the shelter
    const bin = MeshBuilder.CreateCylinder("roadBin", { diameter: 0.5, height: 0.85, tessellation: 10 }, scene);
    bin.position.set(2.6, 0.44, -0.4); bin.parent = root; shelterStruct.push(bin);
    const binLid = MeshBuilder.CreateCylinder("roadBinLid", { diameter: 0.55, height: 0.08, tessellation: 10 }, scene);
    binLid.position.set(2.6, 0.9, -0.4); binLid.parent = root; shelterStruct.push(binLid);
  }
  const shStruct = merge(shelterStruct, "busShelterStructure", solidMaterial(scene, "shelterSteel", "#5d646b"));
  const shGlass = merge(shelterGlass, "busShelterGlass", solidMaterial(scene, "shelterGlass", "#2b3d4e"));
  const shRoof = merge(shelterRoof, "busShelterRoof", metalMaterial(scene, "shelterRoofMat", "#b9beb8", { metallic: 0.65, roughness: 0.4 }));
  void shStruct; void shGlass; void shRoof;

  // ---------------------------------------------- betel-nut stand + vending
  {
    const idx = Math.floor(0.215 * n);
    const s = world.sampleAtFloat(idx);
    const cx = s.pos.x + s.perp.x * 12.5;
    const cz = s.pos.z + s.perp.z * 12.5;
    const root = new TransformNode("betelStand", scene);
    root.position.set(cx, 0, cz); root.rotation.y = s.yaw + 0.2;
    const parts: Mesh[] = [];
    const body = MeshBuilder.CreateBox("betelBody", { width: 3.0, height: 2.45, depth: 2.0 }, scene);
    body.position.y = 1.25; body.parent = root; parts.push(body);
    const roof = MeshBuilder.CreateBox("betelRoof", { width: 3.5, height: 0.14, depth: 2.5 }, scene);
    roof.position.y = 2.6; roof.parent = root; parts.push(roof);
    const counter = MeshBuilder.CreateBox("betelCounter", { width: 3.2, height: 0.12, depth: 0.5 }, scene);
    counter.position.set(0, 1.1, -1.05); counter.parent = root; parts.push(counter);
    const sign = MeshBuilder.CreatePlane("betelSign", { width: 2.6, height: 0.8 }, scene);
    sign.material = shopSignMaterial(scene, "betelSignMat", "檳榔", "#d81b60", "#ffffff");
    sign.position.set(0, 2.15, -1.03); sign.rotation.y = Math.PI; sign.parent = root;
    // warm interior glow plane
    const glow = MeshBuilder.CreatePlane("betelGlow", { width: 1.7, height: 1.0 }, scene);
    glow.material = solidMaterial(scene, "betelGlowMat", "#ffd98a", { emissive: "#a87820" });
    glow.position.set(0, 1.6, -1.04); glow.rotation.y = Math.PI; glow.parent = root;
    const m = merge(parts, "betelStandBody", solidMaterial(scene, "betelWall", "#c9d2c4"));
    void m;
    world.colliders.push({ x: cx, z: cz, r: 2.2, label: "betel stand" });
  }
  // vending machines by the Hualien convenience store
  {
    const idx = Math.floor(0.045 * n);
    const s = world.sampleAtFloat(idx);
    const base = new Vector3(s.pos.x + s.perp.x * 26, 0, s.pos.z + s.perp.z * 26);
    for (let vi = 0; vi < 2; vi++) {
      const root = new TransformNode("vending" + vi, scene);
      root.position.set(base.x + vi * 1.1, 0, base.z);
      root.rotation.y = s.yaw + Math.PI;
      const box = MeshBuilder.CreateBox("vendBox", { width: 0.95, height: 1.85, depth: 0.75 }, scene);
      box.position.y = 0.95; box.parent = root;
      box.material = solidMaterial(scene, "vendMat" + vi, vi ? "#c0392b" : "#2e6da4");
      const face = MeshBuilder.CreatePlane("vendFace", { width: 0.8, height: 1.1 }, scene);
      face.material = solidMaterial(scene, "vendFaceMat" + vi, "#ffe9b0", { emissive: "#b89030" });
      face.position.set(0, 1.15, -0.38); face.rotation.y = Math.PI; face.parent = root;
    }
  }

  // ------------------------------------------- building facade detailing
  const facadeGlass: Mesh[] = [], facadeFrame: Mesh[] = [], facadeAwn: Mesh[] = [], facadeTank: Mesh[] = [];
  const awnMats: Record<string, Material> = {
    "#b03a2e": solidMaterial(scene, "awnRed", "#b03a2e"),
    "#2e5a88": solidMaterial(scene, "awnBlue", "#2e5a88"),
    "#2e7a4a": solidMaterial(scene, "awnGreen", "#2e7a4a"),
    "#b07a2e": solidMaterial(scene, "awnOchre", "#b07a2e"),
    "#6b4a8c": solidMaterial(scene, "awnPurple", "#6b4a8c"),
  };
  const awnKeys = Object.keys(awnMats);
  const frameMat = solidMaterial(scene, "facadeFrameMat", "#d8d4c8");
  const glassMat = windowGlassMaterial(scene, "facadeGlassMat");
  const tankMat = solidMaterial(scene, "facadeTankMat", "#9aa1a7");
  const buildings = scene.meshes.filter((m) => m.name === "townBld" && m.isVisible);
  for (const b of buildings) {
    const bi = b.getBoundingInfo().boundingBox;
    const ex = bi.extendSize;
    const h = ex.y * 2, w = ex.x * 2, d = ex.z * 2;
    const rot = b.rotation.y;
    // pick the facade side that faces the nearest road sample
    const near = world.nearestIndex(b.position.x, b.position.z);
    const s = world.sampleAtFloat(near.index);
    let toRoad = new Vector3(s.pos.x - b.position.x, 0, s.pos.z - b.position.z).normalize();
    // local axes after yaw
    const ax = new Vector3(Math.cos(rot), 0, -Math.sin(rot));
    const az = new Vector3(Math.sin(rot), 0, Math.cos(rot));
    const useX = Math.abs(toRoad.dot(ax)) >= Math.abs(toRoad.dot(az));
    const sign = (useX ? toRoad.dot(ax) : toRoad.dot(az)) >= 0 ? 1 : -1;
    const normal = (useX ? ax : az).scale(sign);
    const along = useX ? az : ax;
    const halfDepth = useX ? w / 2 : d / 2;
    const facadeWidth = useX ? d : w;
    const faceCenter = b.position.add(normal.scale(halfDepth + 0.03));
    const floors = Math.max(1, Math.min(4, Math.floor(h / 2.9)));
    const colsN = Math.max(2, Math.min(3, Math.floor(facadeWidth / 3.0)));
    const slot = facadeWidth / colsN;
    for (let f = 0; f < floors; f++) {
      const wy = 1.55 + f * 2.65;
      if (wy + 0.8 > h) break;
      for (let c = 0; c < colsN; c++) {
        const off = -facadeWidth / 2 + slot * (c + 0.5);
        const cx = faceCenter.add(along.scale(off));
        const yaw = Math.atan2(normal.x, normal.z);
        // recessed dark glass, set 7 cm behind the wall plane
        const glass = MeshBuilder.CreateBox("facadeWindow", { width: 1.45, height: 1.15, depth: 0.08 }, scene);
        glass.position.set(cx.x - normal.x * 0.07, wy, cx.z - normal.z * 0.07);
        glass.rotation.y = yaw; facadeGlass.push(glass);
        // reveal frame: 4 thin strips standing proud of the wall
        const fw = 1.65, fh = 1.35;
        for (const [ox, oy, ww, hh] of [[0, fh / 2, fw, 0.09], [0, -fh / 2, fw, 0.09], [-fw / 2, 0, 0.09, fh], [fw / 2, 0, 0.09, fh]] as [number, number, number, number][]) {
          const fr = MeshBuilder.CreateBox("facadeFrame", { width: ww, height: hh, depth: 0.07 }, scene);
          fr.position.set(cx.x + along.x * ox - normal.x * 0.02, wy + oy, cx.z + along.z * ox - normal.z * 0.02);
          fr.rotation.y = yaw; facadeFrame.push(fr);
        }
        // AC box under every third window
        if ((f + c) % 3 === 0) {
          const ac = MeshBuilder.CreateBox("facadeAC", { width: 0.85, height: 0.5, depth: 0.42 }, scene);
          ac.position.set(cx.x - normal.x * 0.24 + along.x * 0.1, wy - 0.9, cx.z - normal.z * 0.24 + along.z * 0.1);
          ac.rotation.y = yaw; facadeFrame.push(ac);
        }
      }
    }
    // ground-floor awning + a tank on the roof every other building
    {
      const awn = MeshBuilder.CreateBox("facadeAwning", { width: Math.min(facadeWidth * 0.8, 7), height: 0.12, depth: 1.25 }, scene);
      const ay = 2.6;
      awn.position.set(faceCenter.x + normal.x * 0.65, ay, faceCenter.z + normal.z * 0.65);
      awn.rotation.y = Math.atan2(normal.x, normal.z);
      facadeAwn.push(awn);
      const awnKey = awnKeys[Math.floor(rnd() * awnKeys.length)];
      awn.material = awnMats[awnKey]; // material assigned after merge below
      (awn as any).__awnKey = awnKey;
      if (rnd() < 0.55) {
        const tank = MeshBuilder.CreateCylinder("facadeTank", { diameter: 1.7, height: 1.7, tessellation: 10 }, scene);
        tank.position.set(b.position.x + (rnd() - 0.5) * w * 0.4, h + 1.1, b.position.z + (rnd() - 0.5) * d * 0.4);
        facadeTank.push(tank);
        for (const [tx, tz] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]] as [number, number][]) {
          const leg = MeshBuilder.CreateBox("facadeTankLeg", { width: 0.08, height: 0.7, depth: 0.08 }, scene);
          leg.position.set(tank.position.x + tx, h + 0.35, tank.position.z + tz);
          facadeFrame.push(leg);
        }
      }
    }
  }
  // awnings: group by colour so each colour is one merged draw call
  const awnGroups = new Map<string, Mesh[]>();
  for (const awn of facadeAwn) {
    const key = (awn as any).__awnKey as string;
    const arr = awnGroups.get(key) ?? [];
    arr.push(awn); awnGroups.set(key, arr);
  }
  for (const [key, arr] of awnGroups) merge(arr, "facadeAwnings" + key.slice(1), awnMats[key]);
  const fg = merge(facadeGlass, "facadeWindows", glassMat); void fg;
  const ff = merge(facadeFrame, "facadeFrames", frameMat); void ff;
  merge(facadeTank, "facadeWaterTanks", tankMat);

  // ------------------------------------------------------- harbour props
  const addHarbour = (cx: number, cz: number, yaw: number, seed: number, withBoats: boolean) => {
    const r = mulberry32(seed);
    const root = new TransformNode("harbourProps" + seed, scene);
    root.position.set(cx, 0, cz); root.rotation.y = yaw;
    const crates: Mesh[] = [], ropes: Mesh[] = [], boatParts: Mesh[] = [];
    // quay slab
    const quay = MeshBuilder.CreateBox("quaySlab", { width: 26, height: 0.4, depth: 20 }, scene);
    quay.material = concreteMaterial(scene, "quayConcrete" + seed, "#9a9a92");
    quay.position.set(0, 0.15, 0); quay.parent = root; quay.receiveShadows = true;
    // fish crate stacks
    for (let i = 0; i < 16; i++) {
      const c = MeshBuilder.CreateBox("harbourCrate", { width: 1.1, height: 0.5, depth: 1.45 }, scene);
      c.position.set(-9 + r() * 8, 0.6 + (i % 3) * 0.5, -6 + r() * 9);
      c.rotation.y = r() * 0.5;
      crates.push(c);
    }
    // drying nets: dark translucent planes on frames
    for (let i = 0; i < 3; i++) {
      const net = MeshBuilder.CreateBox("harbourNet", { width: 5.5, height: 1.5, depth: 0.06 }, scene);
      net.position.set(1 + i * 6, 1.35, -8);
      net.rotation.y = 0.15 + i * 0.1;
      const netMat = solidMaterial(scene, "harbourNetMat" + seed + i, "#3d5a48", { alpha: 0.55 });
      net.material = netMat;
      ropes.push(net);
      for (const nx of [-2.6, 2.6]) {
        const post = MeshBuilder.CreateCylinder("harbourNetPost", { diameter: 0.1, height: 2.4, tessellation: 7 }, scene);
        post.position.set(1 + i * 6 + nx, 1.2, -8);
        ropes.push(post);
      }
    }
    // buoys + tyres
    for (let i = 0; i < 8; i++) {
      const b = MeshBuilder.CreateSphere("harbourBuoy", { diameter: 0.75, segments: 9 }, scene);
      b.position.set(-11 + i * 2.4, 0.55, 8.5 + (i % 2) * 0.8);
      b.scaling.y = 0.85;
      b.material = solidMaterial(scene, "harbourBuoyMat" + seed + i, i % 2 ? "#e8641e" : "#e8e2d2");
    }
    // simple moored boats
    if (withBoats) {
      for (let bi = 0; bi < 2; bi++) {
        const bx = -8 + bi * 9, bz = 17 + bi * 3;
        const hull = MeshBuilder.CreateBox("harbourBoatHull", { width: 2.8, height: 1.2, depth: 8.2 }, scene);
        hull.position.set(bx, 0.35, bz); boatParts.push(hull);
        const bow = MeshBuilder.CreateBox("harbourBoatBow", { width: 2.0, height: 1.1, depth: 2.0 }, scene);
        bow.rotation.y = Math.PI / 4; bow.position.set(bx, 0.35, bz + 4.7); boatParts.push(bow);
        const cabin = MeshBuilder.CreateBox("harbourBoatCabin", { width: 2.1, height: 1.6, depth: 2.6 }, scene);
        cabin.position.set(bx, 1.65, bz + 1.4); boatParts.push(cabin);
        const mast = MeshBuilder.CreateCylinder("harbourBoatMast", { diameter: 0.12, height: 5.2, tessellation: 7 }, scene);
        mast.position.set(bx, 3.6, bz + 2.6); boatParts.push(mast);
      }
    }
    const crateMerged = merge(crates, "harbourCrates" + seed, solidMaterial(scene, "harbourCrateMat" + seed, "#d9d4c5"));
    const ropeMerged = merge(ropes.filter((m) => !m.material), "harbourNetFrames" + seed, metalMaterial(scene, "harbourFrameMat" + seed, "#7a8288", { roughness: 0.5 }));
    const boatMerged = merge(boatParts, "harbourBoats" + seed, solidMaterial(scene, "harbourBoatMat" + seed, "#e8e6de"));
    void crateMerged; void ropeMerged; void boatMerged;
    world.colliders.push({ x: cx, z: cz, r: 12, label: "harbour quay" });
  };
  {
    const chenggong = world.depots.find((d) => d.id === "chenggong");
    if (chenggong) {
      const out = chenggong.outward;
      addHarbour(chenggong.roadPoint.x + out.x * 38, chenggong.roadPoint.z + out.z * 38, chenggong.yaw, 5501, true);
    }
    // Fugang fishing-port cluster at the 0.75 mark (road sign names it)
    const s = world.sampleAtFloat(Math.floor(0.75 * n));
    const out = s.perp.multiplyByFloats(-1, 0, -1);
    addHarbour(s.pos.x + out.x * 34, s.pos.z + out.z * 34, s.yaw, 5502, true);
  }

  // ------------------------------------------------------- temple detail
  {
    const temple = scene.getTransformNodeByName("temple");
    if (temple) {
      const gold = solidMaterial(scene, "templeGoldDetail", "#c99a2e", { emissive: "#5c3d08" });
      const stone = solidMaterial(scene, "templeStoneDetail", "#9a958a");
      const red = solidMaterial(scene, "templeRedDetail", "#a83226");
      const goldParts: Mesh[] = [], stoneParts: Mesh[] = [], redParts: Mesh[] = [];
      // ridge beam between the two gold orbs
      const ridge = MeshBuilder.CreateBox("templeRidge", { width: 6.5, height: 0.3, depth: 0.4 }, scene);
      ridge.position.set(0, 11.75, 0); ridge.parent = temple; goldParts.push(ridge);
      // stone lions flanking the steps
      for (const sx of [-1, 1]) {
        const base = MeshBuilder.CreateBox("lionBase", { width: 0.9, height: 0.6, depth: 0.9 }, scene);
        base.position.set(sx * 5.4, 0.95, 7.3); base.parent = temple; stoneParts.push(base);
        const body = MeshBuilder.CreateBox("lionBody", { width: 0.62, height: 0.65, depth: 1.0 }, scene);
        body.position.set(sx * 5.4, 1.55, 7.35); body.parent = temple; stoneParts.push(body);
        const head = MeshBuilder.CreateSphere("lionHead", { diameter: 0.55, segments: 8 }, scene);
        head.position.set(sx * 5.4, 2.0, 7.0); head.parent = temple; stoneParts.push(head);
      }
      // offering table + fruit
      const table = MeshBuilder.CreateBox("offeringTable", { width: 2.2, height: 0.75, depth: 0.9 }, scene);
      table.position.set(0, 1.0, 8.4); table.parent = temple; redParts.push(table);
      for (let fi = 0; fi < 3; fi++) {
        const fruit = MeshBuilder.CreateSphere("offeringFruit", { diameter: 0.28, segments: 8 }, scene);
        fruit.position.set(-0.55 + fi * 0.55, 1.5, 8.35); fruit.parent = temple;
        fruit.material = solidMaterial(scene, "fruitMat" + fi, fi === 1 ? "#e8c23a" : "#c0392b");
      }
      // hanging lantern row under the eaves
      for (let li = 0; li < 6; li++) {
        const lan = MeshBuilder.CreateSphere("templeLantern", { diameter: 0.55, segments: 8 }, scene);
        lan.position.set(-5.5 + li * 2.2, 6.6, 4.95); lan.scaling.y = 0.78; lan.parent = temple;
        lan.material = solidMaterial(scene, "templeLanternMat", "#d23c22", { emissive: "#7a1a08" });
      }
      // banner poles with red flags
      for (const sx of [-1, 1]) {
        const pole = MeshBuilder.CreateCylinder("bannerPole", { diameter: 0.12, height: 5.2, tessellation: 7 }, scene);
        pole.position.set(sx * 8.2, 2.6, 7.9); pole.parent = temple; stoneParts.push(pole);
        const flag = MeshBuilder.CreatePlane("bannerFlag", { width: 0.75, height: 2.0 }, scene);
        flag.position.set(sx * 8.2, 4.1, 7.88); flag.rotation.y = Math.PI; flag.parent = temple;
        flag.material = solidMaterial(scene, "bannerFlagMat" + sx, "#c0392b", { emissive: "#4d0d06" });
      }
      merge(goldParts, "templeGoldDetailMerged", gold);
      merge(stoneParts, "templeStoneDetailMerged", stone);
      merge(redParts, "templeRedDetailMerged", red);
    }
  }

  // ------------------------------------------------- extra roadside kiosks
  // (small produce stalls under ready-made parasols along the straight)
  {
    const spots = [0.145, 0.43, 0.71, 0.89];
    for (let i = 0; i < spots.length; i++) {
      const s = world.sampleAtFloat(Math.floor(spots[i] * n));
      const side = 1;
      const cx = s.pos.x + s.perp.x * 10.8;
      const cz = s.pos.z + s.perp.z * 10.8;
      const root = new TransformNode("roadStall" + i, scene);
      root.position.set(cx, 0, cz); root.rotation.y = s.yaw + 0.15;
      const table = MeshBuilder.CreateBox("stallTable", { width: 1.7, height: 0.72, depth: 0.7 }, scene);
      table.position.y = 0.4; table.parent = root;
      table.material = solidMaterial(scene, "stallTableMat" + i, "#9a7a52");
      const umbrella = MeshBuilder.CreateCylinder("stallUmbrella", { diameterTop: 0.1, diameterBottom: 2.6, height: 0.5, tessellation: 8 }, scene);
      umbrella.position.y = 2.2; umbrella.parent = root;
      umbrella.material = solidMaterial(scene, "stallUmbrellaMat" + i, i % 2 ? "#2e6da4" : "#c0392b");
      const pole = MeshBuilder.CreateCylinder("stallPole", { diameter: 0.07, height: 2.3, tessellation: 7 }, scene);
      pole.position.y = 1.15; pole.parent = root;
      pole.material = solidMaterial(scene, "stallPoleMat" + i, "#6a7076");
    }
  }
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
