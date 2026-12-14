import {
  Scene, MeshBuilder, Mesh, Color3, VertexBuffer, TransformNode, Vector3,
  Matrix, Quaternion, StandardMaterial, Material, VertexData,
} from "@babylonjs/core";
import type { World } from "./world";
import { USE_DENSE_SCENERY } from "./quality";
import {
  grassTuftMaterial, rockMaterial, solidMaterial, metalMaterial, shopSignMaterial,
  concreteMaterial, windowGlassMaterial, foliageCardMaterial,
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
  // Alpha-tested foliage cards on tapered trunks + branches. Trunks and
  // canopy cards are separate meshes so the leaves can use an alpha-cutout
  // material while the wood stays opaque; each family is thin-instanced.
  const barkMat = solidMaterial(scene, "barkMat", "#6a4a30");
  barkMat.specularColor = new Color3(0.03, 0.03, 0.025);
  barkMat.emissiveColor = new Color3(0.02, 0.014, 0.008);
  const leafBroadMat = foliageCardMaterial(scene, "broadleaf");
  const leafAcaciaMat = foliageCardMaterial(scene, "acacia");
  const leafPalmMat = foliageCardMaterial(scene, "palm");

  const tube = (name: string, a: [number, number, number], b: [number, number, number], diam: number) => {
    const A = new Vector3(a[0], a[1], a[2]), B = new Vector3(b[0], b[1], b[2]);
    const dir = B.subtract(A); const len = dir.length(); dir.normalize();
    const m = MeshBuilder.CreateCylinder(name, { diameter: diam, height: len, tessellation: 6 }, scene);
    m.position.copyFrom(A).addInPlace(dir.multiplyByFloats(len / 2, len / 2, len / 2));
    const up = new Vector3(0, 1, 0); const axis = Vector3.Cross(up, dir);
    if (axis.lengthSquared() > 1e-6) {
      axis.normalize();
      m.rotationQuaternion = Quaternion.RotationAxis(axis, Math.acos(Math.max(-1, Math.min(1, dir.y))));
    } else if (dir.y < 0) m.rotation.z = Math.PI;
    return m;
  };
  const card = (w: number, h: number, x: number, y: number, z: number, ry: number, rx = 0, rz = 0) => {
    const c = MeshBuilder.CreatePlane("foliageCard", { width: w, height: h }, scene);
    c.position.set(x, y, z); c.rotation.set(rx, ry, rz);
    return c;
  };
  // A card whose local origin is the bottom edge (used for palm fronds that
  // must radiate from the crown rather than pivot around their own centre).
  const frondCard = (w: number, h: number, x: number, y: number, z: number, ry: number, rx = 0, rz = 0) => {
    const c = MeshBuilder.CreatePlane("palmFrondCard", { width: w, height: h }, scene);
    c.bakeTransformIntoVertices(Matrix.Translation(0, h / 2, 0));
    c.position.set(x, y, z); c.rotation.set(rx, ry, rz);
    return c;
  };
  const makeBroadleaf = () => {
    const trunkParts: Mesh[] = [];
    const t = MeshBuilder.CreateCylinder("blTrunk", { diameterTop: 0.24, diameterBottom: 0.5, height: 3.5, tessellation: 7 }, scene);
    t.position.y = 1.75; trunkParts.push(t);
    // a few visible limbs reaching into the crown
    const tips: [number, number][] = [[1.25, 0.55], [-1.15, 0.65], [0.35, -1.25], [-0.5, -1.0], [1.45, -0.5]];
    for (const [x, z] of tips) trunkParts.push(tube("blBranch", [0, 3.1, 0], [x, 4.35, z], 0.12));
    const trunk = merge(trunkParts, "speciesBroadleafTrunk", barkMat);
    const cards: Mesh[] = [];
    // Seven vertical cards at different radii/heights: a lobed crown, not a
    // single wide disc on a stick.
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.3;
      const rad = 0.30 + 0.28 * Math.sin(k * 2.1 + 0.7);
      const yy = 4.05 + 0.55 * Math.cos(k * 1.7);
      const ww = 4.0 + 0.55 * Math.sin(k * 1.3);
      const hh = 4.1 + 0.4 * Math.cos(k * 0.9);
      cards.push(card(ww, hh, Math.sin(a) * rad, yy, Math.cos(a) * rad, a, (k % 3 - 1) * 0.09));
    }
    // ... plus three horizontal-ish cards so the crown has volume from above
    // and at grazing angles instead of collapsing to a billboard.
    cards.push(card(3.4, 3.2, 0.15, 4.7, 0.1, 0.4, Math.PI / 2));
    cards.push(card(2.9, 2.7, -0.25, 5.35, -0.15, 1.9, Math.PI / 2 - 0.18));
    cards.push(card(2.4, 2.3, 0.2, 3.7, 0.3, 2.9, Math.PI / 2 + 0.12));
    const canopy = merge(cards, "speciesBroadleafCanopy", leafBroadMat);
    return { trunk, canopy };
  };
  const makeAcacia = () => {
    const trunkParts: Mesh[] = [];
    const t = MeshBuilder.CreateCylinder("acTrunk", { diameterTop: 0.22, diameterBottom: 0.52, height: 5.2, tessellation: 7 }, scene);
    t.position.y = 2.6; trunkParts.push(t);
    for (const [x, z] of [[1.8, 0.4], [-1.7, -0.3], [0.5, 1.7], [-0.4, -1.8]] as [number, number][]) {
      trunkParts.push(tube("acBranch", [0, 4.45, 0], [x, 5.3, z], 0.13));
    }
    const trunk = merge(trunkParts, "speciesAcaciaTrunk", barkMat);
    const cards: Mesh[] = [];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      cards.push(card(6.0 + (k % 2) * 0.5, 3.2, Math.sin(a) * 0.55, 5.2 + (k % 2) * 0.35, Math.cos(a) * 0.55, a, 0.14));
    }
    cards.push(card(5.2, 4.2, 0, 5.55, 0, 0.2, Math.PI / 2));
    cards.push(card(4.2, 3.6, 0.2, 5.9, -0.2, 1.2, Math.PI / 2 - 0.15));
    const canopy = merge(cards, "speciesAcaciaCanopy", leafAcaciaMat);
    return { trunk, canopy };
  };
  const makePalm = () => {
    const trunkParts: Mesh[] = [];
    const t = MeshBuilder.CreateCylinder("pmTrunk", { diameterTop: 0.19, diameterBottom: 0.38, height: 6.4, tessellation: 7 }, scene);
    t.position.y = 3.2; trunkParts.push(t);
    // ringed crown collar where the fronds attach
    const collar = MeshBuilder.CreateCylinder("pmCollar", { diameterTop: 0.30, diameterBottom: 0.42, height: 0.5, tessellation: 8 }, scene);
    collar.position.y = 6.15; trunkParts.push(collar);
    const trunk = merge(trunkParts, "speciesPalmTrunk", barkMat);
    const fronds: Mesh[] = [];
    // nine fronds radiating from the crown, alternating arch angle and droop
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + 0.18;
      const rx = 1.20 + (k % 3) * 0.10; // ~69-80 deg from vertical: arch out
      fronds.push(frondCard(1.45, 4.3, Math.sin(a) * 0.12, 6.22, Math.cos(a) * 0.12, a, rx, (k % 2 ? 1 : -1) * 0.08));
    }
    // two young upright spears in the middle
    fronds.push(frondCard(0.9, 3.0, 0, 6.25, 0, 0.4, 0.18));
    fronds.push(frondCard(0.8, 2.6, 0, 6.25, 0, 2.6, 0.25));
    const canopy = merge(fronds, "speciesPalmCanopy", leafPalmMat);
    return { trunk, canopy };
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
  const buildingList: { x: number; z: number; r: number }[] = scene.meshes
    .filter((m) => /^(townBld|warehouse)$/.test(m.name) && m.isVisible)
    .map((m) => {
      const bb = m.getBoundingInfo().boundingBox;
      const e = bb.extendSize, c = bb.centerWorld;
      return { x: c.x, z: c.z, r: Math.max(e.x, e.z) + 3.0 };
    });
  {
    const temple = scene.getTransformNodeByName("temple");
    if (temple) buildingList.push({ x: temple.position.x, z: temple.position.z, r: 15 });
  }
  const nearBuilding = (x: number, z: number) => {
    for (const b of buildingList) {
      const dx = b.x - x, dz = b.z - z;
      if (dx * dx + dz * dz < (b.r + 2.0) * (b.r + 2.0)) return true;
    }
    return false;
  };
  // Harbour piers are created later in this pass; reserve their footprint
  // now so boulders/trees/tufts do not end up standing on the quay deck.
  const harbourCenters = [0.10, 0.20].map((frac) => {
    const smp = world.sampleAtFloat(Math.floor(frac * n));
    const out = smp.perp.multiplyByFloats(-1, 0, -1);
    return { x: smp.pos.x + out.x * 52, z: smp.pos.z + out.z * 52 };
  });
  const nearHarbour = (x: number, z: number) => {
    for (const c of harbourCenters) {
      const dx = c.x - x, dz = c.z - z;
      if (dx * dx + dz * dz < 18 * 18) return true;
    }
    return false;
  };
  // Street furniture (bus shelters, betel stand, vending machines, produce
  // stalls) is built later in this pass; reserve their footprints so a
  // roadside palm cannot grow through the 檳榔 sign (verified in v6-14).
  const propSpots: { x: number; z: number; r: number }[] = [];
  const addPropSpot = (frac: number, along: number, out: number, rad: number) => {
    const smp = world.sampleAtFloat(Math.floor(frac * n));
    propSpots.push({
      x: smp.pos.x + smp.perp.x * out + smp.tangent.x * along,
      z: smp.pos.z + smp.perp.z * out + smp.tangent.z * along,
      r: rad,
    });
  };
  addPropSpot(0.325, 0, 11.5, 7);   // bus shelter 0
  addPropSpot(0.605, 0, 11.5, 7);   // bus shelter 1
  addPropSpot(0.322, 14, 10, 7);    // betel stand
  addPropSpot(0.3205, 9, 10.2, 6);  // vending pair
  addPropSpot(0.318, -8, 9.8, 5);   // produce stalls
  addPropSpot(0.325, 2, 9.8, 5);
  addPropSpot(0.332, 12, 9.8, 5);
  const nearProp = (x: number, z: number) => {
    for (const c of propSpots) {
      const dx = c.x - x, dz = c.z - z;
      if (dx * dx + dz * dz < c.r * c.r) return true;
    }
    return false;
  };
  // Concrete aprons/pads are also off limits for tufts, boulders and trees:
  // these are the depot pads, the fuel pad, weighbridges and harbour quays.
  const padList = scene.meshes
    .filter((m) => /^(pad|gasPad|quaySlab|weighbridge)$/.test(m.name) && m.isVisible)
    .map((m) => {
      const bb = m.getBoundingInfo().boundingBox;
      const e = bb.extendSize, c = bb.centerWorld;
      return { x: c.x, z: c.z, hx: e.x + 1.2, hz: e.z + 1.2 };
    });
  const onPad = (x: number, z: number) => {
    for (const p of padList) {
      if (Math.abs(p.x - x) < p.hx && Math.abs(p.z - z) < p.hz) return true;
    }
    return false;
  };
  // dense roadside / foothill vegetation
  let attempts = 0;
  while (mBroad.length + mAcacia.length + mPalm.length < 360 && attempts++ < 14000) {
    let x: number, z: number;
    if (rnd() < 0.7) {
      const idx = Math.floor(rnd() * n);
      const s = world.sampleAtFloat(idx);
      const side = rnd() < 0.55 ? 1 : -1;
      const dist = 13 + rnd() * 46;
      x = s.pos.x + s.perp.x * side * dist + (rnd() - 0.5) * 24;
      z = s.pos.z + s.perp.z * side * dist + (rnd() - 0.5) * 24;
    } else {
      x = -420 + rnd() * 640; z = -380 + rnd() * 760;
    }
    if (x > 243 || x < -470) continue;
    if (nearRoad(x, z, 13.5) || nearDepot(x, z, 30) || nearBuilding(x, z) || onPad(x, z) || nearHarbour(x, z) || nearProp(x, z)) continue;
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
  const blT = broadleaf.trunk ? thin(broadleaf.trunk, mBroad, "denseBroadleafTrunks") : null;
  const blC = broadleaf.canopy ? thin(broadleaf.canopy, mBroad, "denseBroadleafCanopy") : null;
  if (blC) blC.receiveShadows = false;
  const acT = acacia.trunk ? thin(acacia.trunk, mAcacia, "denseAcaciaTrunks") : null;
  const acC = acacia.canopy ? thin(acacia.canopy, mAcacia, "denseAcaciaCanopy") : null;
  if (acC) acC.receiveShadows = false;
  const pmT = palm.trunk ? thin(palm.trunk, mPalm, "densePalmTrunks") : null;
  const pmC = palm.canopy ? thin(palm.canopy, mPalm, "densePalmCanopy") : null;
  if (pmC) pmC.receiveShadows = false;
  void blT; void acT; void pmT;
  // hide the v2-v4 sphere/disc canopies and box fronds at Medium/High
  for (const m of scene.meshes) {
    if (/^(treeCanopies|treeTrunks|palmFronds|palmSpear|roadsideBushes)/.test(m.name)) m.setEnabled(false);
  }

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
    if (nearDepot(x, z, 32)) continue;
    if (nearBuilding(x, z) || onPad(x, z) || nearHarbour(x, z) || nearProp(x, z)) continue;
    const near = world.nearestIndex(x, z);
    if (Math.abs(near.lateral) < 8.6) continue; // no tufts on the asphalt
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

  // Roadside shrubs as small crossed foliage cards (replaces the old
  // sphere-blob bushes hidden above).
  const shrubParts: Mesh[] = [];
  for (const a of [0, Math.PI / 2]) shrubParts.push(card(2.0, 1.35, 0, 0.68, 0, a));
  const shrubGeo = Mesh.MergeMeshes(shrubParts, true, true, undefined, false, false);
  const mShrub: Matrix[] = [];
  attempts = 0;
  while (mShrub.length < 190 && attempts++ < 5000) {
    const idx = Math.floor(rnd() * n);
    const smp = world.sampleAtFloat(idx);
    const side = rnd() < 0.5 ? -1 : 1;
    const dist = 9.5 + rnd() * 12;
    const x = smp.pos.x + smp.perp.x * side * dist + (rnd() - 0.5) * 6;
    const z = smp.pos.z + smp.perp.z * side * dist + (rnd() - 0.5) * 6;
    if (x > 242 || nearDepot(x, z, 30) || nearBuilding(x, z) || onPad(x, z) || nearHarbour(x, z) || nearProp(x, z)) continue;
    const sc = 0.7 + rnd() * 0.8;
    mShrub.push(mat4(x, 0.02, z, rnd() * Math.PI * 2, sc, sc, sc));
  }
  if (shrubGeo) {
    const sh = thin(shrubGeo, mShrub, "roadsideShrubCards");
    if (sh) { sh.material = leafBroadMat; sh.receiveShadows = false; }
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
    const x = coastal ? 247 + rnd() * 15 : -380 + rnd() * 600;
    const z = coastal ? -350 + rnd() * 700 : -360 + rnd() * 720;
    if (nearDepot(x, z, 30) || nearBuilding(x, z) || onPad(x, z) || nearHarbour(x, z) || nearProp(x, z)) continue;
    const near = world.nearestIndex(x, z);
    if (Math.abs(near.lateral) < 10.0) continue;
    if (!coastal && nearRoad(x, z, 13)) continue;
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
    root.position.set(cx, 0, cz); root.rotation.y = yaw - Math.PI / 2;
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
    board.position.set(0, 2.2, -1.02); board.rotation.y = 0; board.parent = root;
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
    const idx = Math.floor(0.322 * n);
    const s = world.sampleAtFloat(idx);
    const cx = s.pos.x + s.perp.x * 10.0 + s.tangent.x * 14;
    const cz = s.pos.z + s.perp.z * 10.0 + s.tangent.z * 14;
    const root = new TransformNode("betelStand", scene);
    root.position.set(cx, 0, cz); root.rotation.y = s.yaw - Math.PI / 2;
    const parts: Mesh[] = [];
    const body = MeshBuilder.CreateBox("betelBody", { width: 3.0, height: 2.45, depth: 2.0 }, scene);
    body.position.y = 1.25; body.parent = root; parts.push(body);
    const roof = MeshBuilder.CreateBox("betelRoof", { width: 3.5, height: 0.14, depth: 2.5 }, scene);
    roof.position.y = 2.6; roof.parent = root; parts.push(roof);
    const counter = MeshBuilder.CreateBox("betelCounter", { width: 3.2, height: 0.12, depth: 0.5 }, scene);
    counter.position.set(0, 1.1, -1.05); counter.parent = root; parts.push(counter);
    const sign = MeshBuilder.CreatePlane("betelSign", { width: 2.6, height: 0.8 }, scene);
    sign.material = shopSignMaterial(scene, "betelSignMat", "檳榔", "#d81b60", "#ffffff");
    sign.position.set(0, 2.15, -1.03); sign.rotation.y = 0; sign.parent = root;
    // warm interior glow plane
    const glow = MeshBuilder.CreatePlane("betelGlow", { width: 1.7, height: 1.0 }, scene);
    glow.material = solidMaterial(scene, "betelGlowMat", "#ffd98a", { emissive: "#a87820" });
    glow.position.set(0, 1.6, -1.04); glow.rotation.y = 0; glow.parent = root;
    const m = merge(parts, "betelStandBody", solidMaterial(scene, "betelWall", "#c9d2c4"));
    void m;
    world.colliders.push({ x: cx, z: cz, r: 2.2, label: "betel stand" });
  }
  // vending machines by the Hualien convenience store
  {
    const idx = Math.floor(0.3205 * n);
    const s = world.sampleAtFloat(idx);
    // next to the betel stand / produce stalls so one road-side camera can
    // photograph the whole claimed street-prop set
    const base = new Vector3(
      s.pos.x + s.perp.x * 10.2 + s.tangent.x * 9.0,
      0,
      s.pos.z + s.perp.z * 10.2 + s.tangent.z * 9.0,
    );
    for (let vi = 0; vi < 2; vi++) {
      const root = new TransformNode("vending" + vi, scene);
      root.position.set(base.x + s.tangent.x * vi * 1.15, 0, base.z + s.tangent.z * vi * 1.15);
      root.rotation.y = s.yaw - Math.PI / 2;
      const box = MeshBuilder.CreateBox("vendBox", { width: 0.95, height: 1.85, depth: 0.75 }, scene);
      box.position.y = 0.95; box.parent = root;
      box.material = solidMaterial(scene, "vendMat" + vi, vi ? "#c0392b" : "#2e6da4");
      const face = MeshBuilder.CreatePlane("vendFace", { width: 0.8, height: 1.1 }, scene);
      face.material = solidMaterial(scene, "vendFaceMat" + vi, "#ffe9b0", { emissive: "#b89030" });
      face.position.set(0, 1.15, -0.38); face.rotation.y = 0; face.parent = root;
    }
  }

  // ------------------------------------------- building facade detailing
  const facadeGlass: Mesh[] = [], facadeFrame: Mesh[] = [], facadeSill: Mesh[] = [], facadeAwn: Mesh[] = [], facadeTank: Mesh[] = [];
  const awnMats: Record<string, Material> = {
    "#b03a2e": solidMaterial(scene, "awnRed", "#b03a2e"),
    "#2e5a88": solidMaterial(scene, "awnBlue", "#2e5a88"),
    "#2e7a4a": solidMaterial(scene, "awnGreen", "#2e7a4a"),
    "#b07a2e": solidMaterial(scene, "awnOchre", "#b07a2e"),
    "#6b4a8c": solidMaterial(scene, "awnPurple", "#6b4a8c"),
  };
  const awnKeys = Object.keys(awnMats);
  const frameMat = solidMaterial(scene, "facadeFrameMat", "#4b4c46");
  const sillMat = solidMaterial(scene, "facadeSillMat", "#c9c2b2");
  const glassMat = windowGlassMaterial(scene, "facadeGlassMat");
  const tankMat = solidMaterial(scene, "facadeTankMat", "#9aa1a7");
  const buildings = scene.meshes.filter((m) => m.name === "townBld" && m.isVisible);
  const shopSigns = scene.meshes.filter((m) => m.name === "shopSign" && m.isVisible);
  for (const b of buildings) {
    const signsNear = shopSigns.filter((sg) => {
      const dx = sg.position.x - b.position.x, dz = sg.position.z - b.position.z;
      return dx * dx + dz * dz < 16 * 16;
    });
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
    const floors = Math.max(1, Math.min(8, Math.floor((h - 1.4) / 2.65)));
    const colsN = Math.max(2, Math.min(4, Math.floor(facadeWidth / 2.8)));
    const slot = facadeWidth / colsN;
    for (let f = 0; f < floors; f++) {
      const wy = 1.55 + f * 2.65;
      if (wy + 0.75 > h - 0.7) break;
      for (let c = 0; c < colsN; c++) {
        const off = -facadeWidth / 2 + slot * (c + 0.5);
        const cx = faceCenter.add(along.scale(off));
        const yaw = Math.atan2(normal.x, normal.z);
        // Skip a window that would run behind a shop sign (signs are
        // separate planes on the facade; this prevents clipped signage).
        const underSign = signsNear.some((sg) => {
          const dx = sg.position.x - cx.x, dz = sg.position.z - cx.z;
          // clear the shop sign and the awning strip below it, so neither the
          // sign nor its brackets clip a window box
          return Math.hypot(dx, dz) < 4.6 && wy > sg.position.y - 4.8 && wy < sg.position.y + 1.6;
        });
        if (underSign) continue;
        // Shallow window module, entirely proud of the wall: dark glazing
        // box at +0.06, a reveal/frame ring at +0.13 and a sill at +0.15.
        // No coplanar wall/glass planes (the v5 z-fighting defect).
        const glass = MeshBuilder.CreateBox("facadeWindow", { width: 1.45, height: 1.15, depth: 0.09 }, scene);
        glass.position.set(cx.x + normal.x * 0.065, wy, cx.z + normal.z * 0.065);
        glass.rotation.y = yaw; facadeGlass.push(glass);
        const fw = 1.7, fh = 1.4;
        for (const [ox, oy, ww, hh] of [[0, fh / 2, fw, 0.1], [0, -fh / 2, fw, 0.1], [-fw / 2, 0, 0.1, fh], [fw / 2, 0, 0.1, fh]] as [number, number, number, number][]) {
          const fr = MeshBuilder.CreateBox("facadeFrame", { width: ww, height: hh, depth: 0.1 }, scene);
          fr.position.set(cx.x + along.x * ox + normal.x * 0.13, wy + oy, cx.z + along.z * ox + normal.z * 0.13);
          fr.rotation.y = yaw; facadeFrame.push(fr);
        }
        const sill = MeshBuilder.CreateBox("facadeSill", { width: 1.85, height: 0.09, depth: 0.32 }, scene);
        sill.position.set(cx.x + normal.x * 0.16, wy - fh / 2 - 0.02, cx.z + normal.z * 0.16);
        sill.rotation.y = yaw; facadeSill.push(sill);
        // AC box under every third window
        if ((f + c) % 3 === 0) {
          const ac = MeshBuilder.CreateBox("facadeAC", { width: 0.85, height: 0.5, depth: 0.42 }, scene);
          ac.position.set(cx.x + normal.x * 0.28 + along.x * 0.1, wy - 0.9, cx.z + normal.z * 0.28 + along.z * 0.1);
          ac.rotation.y = yaw; facadeFrame.push(ac);
        }
      }
    }
    // Ground-floor awning only on buildings without a shop sign/awning;
    // otherwise the two awnings overlap and clip the sign (the v5 defect).
    if (signsNear.length === 0) {
      const awn = MeshBuilder.CreateBox("facadeAwning", { width: Math.min(facadeWidth * 0.8, 7), height: 0.12, depth: 1.2 }, scene);
      const ay = 2.35;
      awn.position.set(faceCenter.x + normal.x * 0.7, ay, faceCenter.z + normal.z * 0.7);
      awn.rotation.y = Math.atan2(normal.x, normal.z);
      facadeAwn.push(awn);
      const awnKey = awnKeys[Math.floor(rnd() * awnKeys.length)];
      awn.material = awnMats[awnKey]; // material assigned after merge below
      (awn as any).__awnKey = awnKey;
    }
    {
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
  const fs = merge(facadeSill, "facadeSills", sillMat); void fs;
  merge(facadeTank, "facadeWaterTanks", tankMat);

  // ------------------------------------------------------- harbour props
  const addHarbour = (cx: number, cz: number, yaw: number, seed: number, withBoats: boolean) => {
    const r = mulberry32(seed);
    const root = new TransformNode("harbourProps" + seed, scene);
    // raised pier deck above the sand/waterline
    root.position.set(cx, 0.25, cz); root.rotation.y = yaw;
    const crates: Mesh[] = [], cratesBlue: Mesh[] = [], ropes: Mesh[] = [], boatHullParts: Mesh[] = [], boatTopParts: Mesh[] = [], boatDarkParts: Mesh[] = [];
    // quay slab
    const quay = MeshBuilder.CreateBox("quaySlab", { width: 20, height: 0.4, depth: 16 }, scene);
    quay.material = concreteMaterial(scene, "quayConcrete" + seed, "#9a9a92");
    quay.position.set(0, 0.15, 0); quay.parent = root; quay.receiveShadows = true;
    // quay edge: curb, painted line, bollards and hanging tyres so the pier
    // reads as a working wharf rather than an empty concrete slab
    const edgeDark: Mesh[] = [];
    {
      const curb = MeshBuilder.CreateBox("harbourCurb", { width: 0.55, height: 0.26, depth: 16 }, scene);
      curb.position.set(9.6, 0.48, 0);
      curb.material = concreteMaterial(scene, "harbourCurbMat" + seed, "#8f918a");
      curb.parent = root;
      const line = MeshBuilder.CreateBox("harbourEdgeLine", { width: 0.16, height: 0.012, depth: 15.6 }, scene);
      line.position.set(9.15, 0.362, 0);
      line.material = solidMaterial(scene, "harbourEdgeLineMat", "#d8b13c");
      line.parent = root;
      for (const bz of [-6.2, -2.1, 2.1, 6.2]) {
        const bollard = MeshBuilder.CreateCylinder("harbourBollard", { diameter: 0.28, height: 0.62, tessellation: 9 }, scene);
        bollard.position.set(8.9, 0.66, bz); edgeDark.push(bollard);
        const collar = MeshBuilder.CreateCylinder("harbourBollardCap", { diameter: 0.38, height: 0.1, tessellation: 9 }, scene);
        collar.position.set(8.9, 0.99, bz); edgeDark.push(collar);
      }
      for (const tz of [-7.2, -4.3, 4.4, 7.1]) {
        const tyre = MeshBuilder.CreateCylinder("harbourPontoonTyre", { diameter: 0.62, height: 0.24, tessellation: 10 }, scene);
        tyre.rotation.z = Math.PI / 2; tyre.position.set(9.85, 0.30, tz); edgeDark.push(tyre);
      }
    }
    // fish crate stacks (hand-carry scale, not shipping containers)
    const crateSpots: [number, number][] = [[-7.4, -4.4], [-6.6, -4.5], [-7.3, -3.5], [-5.5, -4.6], [-4.2, -3.8], [-3.1, -3.9], [-4.3, -2.9], [-6.8, 1.0], [-5.8, 1.2], [-4.8, 1.0], [-2.8, 2.0], [-1.9, 2.1]];
    for (let i = 0; i < crateSpots.length; i++) {
      const [cxp, czp] = crateSpots[i];
      const c = MeshBuilder.CreateBox("harbourCrate", { width: 0.72, height: 0.42, depth: 0.95 }, scene);
      c.position.set(cxp, 0.56 + 0.42 * (i % 2), czp);
      c.rotation.y = r() * 0.35;
      (i % 3 ? crates : cratesBlue).push(c);
    }
    // drying nets: translucent hanging planes between slim posts
    for (let i = 0; i < 3; i++) {
      const net = MeshBuilder.CreatePlane("harbourNet", { width: 4.6, height: 1.45 }, scene);
      net.position.set(-2 + i * 4.4, 1.65, -8);
      net.rotation.y = 0.15 + i * 0.1;
      const netMat = solidMaterial(scene, "harbourNetMat" + seed, "#3d5a48", { alpha: 0.55 });
      netMat.backFaceCulling = false;
      net.material = netMat;
      // standalone (not merged): parent it to the quay root so it does not
      // strand at the world origin like the v5 harbour nets/buoys did
      net.parent = root;
      for (const nx of [-2.3, 2.3]) {
        const post = MeshBuilder.CreateCylinder("harbourNetPost", { diameter: 0.09, height: 2.5, tessellation: 7 }, scene);
        post.position.set(-2 + i * 4.4 + nx, 1.85, -8);
        ropes.push(post);
      }
      for (let k = 0; k < 5; k++) {
        const float = MeshBuilder.CreateSphere("harbourNetFloat", { diameter: 0.11, segments: 6 }, scene);
        float.position.set(-2 + i * 4.4 - 2 + k * 1.0, 2.48, -8.02);
        ropes.push(float);
      }
    }
    // buoys + tyres
    for (let i = 0; i < 8; i++) {
      const b = MeshBuilder.CreateSphere("harbourBuoy", { diameter: 0.75, segments: 9 }, scene);
      b.position.set(-7 + i * 2.0, 0.78, 6.5 + (i % 2) * 0.8);
      b.scaling.y = 0.85;
      b.material = solidMaterial(scene, "harbourBuoyMat" + seed + i, i % 2 ? "#e8641e" : "#e8e2d2");
      b.parent = root;
    }
    // simple moored boats: blue hulls, white cabin/mast so they read at range
    if (withBoats) {
      for (let bi = 0; bi < 2; bi++) {
        const bx = 10 + bi * 4.2, bz = -4 + bi * 8;
        // hull: centre box + tapered bow + stern, blue topsides and a dark
        // waterline band, white gunwale and cabin
        const hull = MeshBuilder.CreateBox("harbourBoatHull", { width: 2.6, height: 1.0, depth: 7.4 }, scene);
        hull.position.set(bx, 0.55, bz); boatHullParts.push(hull);
        const bow = MeshBuilder.CreateBox("harbourBoatBow", { width: 1.8, height: 0.95, depth: 2.1 }, scene);
        bow.rotation.y = Math.PI / 4; bow.position.set(bx, 0.55, bz + 4.2); boatHullParts.push(bow);
        const stern = MeshBuilder.CreateBox("harbourBoatStern", { width: 2.3, height: 0.9, depth: 0.6 }, scene);
        stern.position.set(bx, 0.58, bz - 3.9); boatHullParts.push(stern);
        const waterline = MeshBuilder.CreateBox("harbourBoatWaterline", { width: 2.64, height: 0.22, depth: 7.44 }, scene);
        waterline.position.set(bx, 0.14, bz); boatDarkParts.push(waterline);
        const rim = MeshBuilder.CreateBox("harbourBoatRim", { width: 2.85, height: 0.15, depth: 7.7 }, scene);
        rim.position.set(bx, 1.09, bz); boatTopParts.push(rim);
        const deck = MeshBuilder.CreateBox("harbourBoatDeck", { width: 2.35, height: 0.08, depth: 7.0 }, scene);
        deck.position.set(bx, 1.03, bz); boatHullParts.push(deck);
        const cabin = MeshBuilder.CreateBox("harbourBoatCabin", { width: 1.9, height: 1.5, depth: 2.4 }, scene);
        cabin.position.set(bx, 1.75, bz + 1.1); boatTopParts.push(cabin);
        const cabinRoof = MeshBuilder.CreateBox("harbourBoatCabinRoof", { width: 2.1, height: 0.12, depth: 2.6 }, scene);
        cabinRoof.position.set(bx, 2.53, bz + 1.1); boatTopParts.push(cabinRoof);
        const windows = MeshBuilder.CreateBox("harbourBoatWindows", { width: 1.96, height: 0.42, depth: 2.46 }, scene);
        windows.position.set(bx, 2.1, bz + 1.1); boatDarkParts.push(windows);
        const mast = MeshBuilder.CreateCylinder("harbourBoatMast", { diameter: 0.1, height: 4.8, tessellation: 7 }, scene);
        mast.position.set(bx, 3.3, bz + 2.2); boatDarkParts.push(mast);
        const boom = MeshBuilder.CreateCylinder("harbourBoatBoom", { diameter: 0.07, height: 2.2, tessellation: 6 }, scene);
        boom.rotation.x = Math.PI / 2; boom.position.set(bx, 2.75, bz + 1.2); boatDarkParts.push(boom);
        for (const fz of [-2.6, 3.1]) {
          const fender = MeshBuilder.CreateCylinder("harbourBoatFender", { diameter: 0.3, height: 0.55, tessellation: 8 }, scene);
          fender.rotation.z = Math.PI / 2; fender.position.set(bx + 1.35, 0.88, bz + fz);
          boatDarkParts.push(fender);
        }
        for (const cz of [-2.6, -1.7]) {
          const crate = MeshBuilder.CreateBox("harbourBoatCrate", { width: 0.6, height: 0.34, depth: 0.8 }, scene);
          crate.position.set(bx, 1.2, bz + cz); boatTopParts.push(crate);
        }
      }
    }
    // Merged parts are returned at the origin; parent them back to the quay
    // root so the crates/boats sit at the harbour rather than at world (0,0).
    boatDarkParts.push(...edgeDark);
    const crateMerged = merge(crates, "harbourCrates" + seed, solidMaterial(scene, "harbourCrateMat" + seed, "#d9d4c5"));
    const crateBlue = merge(cratesBlue, "harbourCratesBlue" + seed, solidMaterial(scene, "harbourCrateBlueMat" + seed, "#2f6f92"));
    const ropeMerged = merge(ropes.filter((m) => !m.material), "harbourNetFrames" + seed, metalMaterial(scene, "harbourFrameMat" + seed, "#7a8288", { roughness: 0.5 }));
    const boatHull = merge(boatHullParts, "harbourBoatHulls" + seed, solidMaterial(scene, "harbourHullMat" + seed, "#2e6da4"));
    const boatTop = merge(boatTopParts, "harbourBoatTops" + seed, solidMaterial(scene, "harbourTopMat" + seed, "#e8e6de"));
    const boatDark = merge(boatDarkParts, "harbourBoatDark" + seed, solidMaterial(scene, "harbourDarkMat" + seed, "#24323c"));
    for (const m of [crateMerged, crateBlue, ropeMerged, boatHull, boatTop, boatDark]) {
      if (m) { m.parent = root; m.position.set(0, 0, 0); }
    }
    world.colliders.push({ x: cx, z: cz, r: 12, label: "harbour quay" });
  };
  {
    // East-coast water frontage (the loop compresses the 成功/富岡 sequence;
    // the actual sea is on the eastern carriageway, so the harbour sits
    // there, visible from the road).
    for (const [frac, seed] of [[0.10, 5501], [0.20, 5502]] as [number, number][]) {
      const s = world.sampleAtFloat(Math.floor(frac * n));
      const out = s.perp.multiplyByFloats(-1, 0, -1);
      addHarbour(s.pos.x + out.x * 52, s.pos.z + out.z * 52, s.yaw, seed, true);
    }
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
    const spots: [number, number][] = [[0.318, -8], [0.325, 2], [0.332, 12], [0.43, 0]];
    for (let i = 0; i < spots.length; i++) {
      const s = world.sampleAtFloat(Math.floor(spots[i][0] * n));
      const side = 1;
      const cx = s.pos.x + s.perp.x * 9.8 + s.tangent.x * spots[i][1];
      const cz = s.pos.z + s.perp.z * 9.8 + s.tangent.z * spots[i][1];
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
