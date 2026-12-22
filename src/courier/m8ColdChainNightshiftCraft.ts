/**
 * M8.1 Zero-Material Nocturnal Cold-Chain 3D World Craft:
 *  - **`成功漁港` dusk auction apron:** ThinInstanced insulated fish totes, warm sodium glow apron quad,
 *    upright `成功漁港晚市拍賣場` banner & `生鮮冷凍專區` placard.
 *  - **`花蓮東大門夜市` perimeter cold-drop bay:** warm lantern clusters (ThinInstanced),
 *    perimeter bollards (ThinInstanced), warm emissive apron quad, upright `東大門夜市冷鏈卸貨區` banner.
 *  - **T2B rear/side translucent PVC strip-curtain slats + live dual-zone LED rear-box temp decal.**
 *  - **`東油加油站` night canopy + shore-power pre-cool bay glow.**
 *
 * Strictly **+0 new materials**, **0 new dynamic lights**, ThinInstanced <= +16 draws,
 * culled at **260 m**, and hard-disabled whenever inside the `玉長` 1P tunnel bore!
 */

import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import type { World } from "../world";
import { M8_SIGN_UV } from "./m6WorldCraft.ts";
import { bakeVertexColor, getSharedVertexColorPropMat, getWorldSolidVertexMat } from "../engine/meshOptimizer";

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
  const valid = parts.filter((p) => p.getTotalVertices() > 0);
  const m = Mesh.MergeMeshes(valid, true, true, undefined, false, false);
  if (!m) throw new Error(`m8ColdChainNightshiftCraft: failed to merge ${name}`);
  m.name = name;
  m.receiveShadows = true;
  m.isPickable = false;
  return m;
}

function applyUvRect(
  mesh: Mesh,
  u0: number,
  u1: number,
  vBot: number,
  vTop: number,
  width: number,
  height: number,
  frontOnlyZ = true,
): Mesh {
  const pos = mesh.getVerticesData("position");
  const uvs = mesh.getVerticesData("uv");
  const norm = mesh.getVerticesData("normal");
  if (!pos || !uvs) return mesh;
  const out = new Float32Array(uvs.length);
  const hw = Math.max(0.001, width * 0.5);
  const hh = Math.max(0.001, height * 0.5);
  for (let i = 0; i < uvs.length; i += 2) {
    const vi = i / 2;
    const nz = norm ? norm[vi * 3 + 2]! : 0;
    const isFront = !frontOnlyZ || Math.abs(nz) > 0.7;
    if (isFront) {
      const px = pos[vi * 3]!;
      const py = pos[vi * 3 + 1]!;
      const vn = Math.max(0, Math.min(1, (py + hh) / (hh * 2)));
      const unRaw = Math.max(0, Math.min(1, (px + hw) / (hw * 2)));
      const un = nz > 0 ? 1 - unRaw : unRaw;
      out[i] = u0 + un * (u1 - u0);
      out[i + 1] = vBot + vn * (vTop - vBot);
    } else {
      out[i] = u0 + 0.01;
      out[i + 1] = vBot + 0.01;
    }
  }
  mesh.setVerticesData("uv", out);
  return mesh;
}

interface SiteAnchor {
  readonly node: TransformNode;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export class M8ColdChainNightshiftCraft {
  readonly scene: Scene;
  readonly root: TransformNode;
  private readonly sharedTrimMat: StandardMaterial;
  private readonly sharedGlowMat: StandardMaterial;
  private readonly getSignAtlasMat: () => StandardMaterial;
  private readonly getAdditiveBeamMat: () => StandardMaterial;

  private chenggongAnchor: SiteAnchor | null = null;
  private dongdamenAnchor: SiteAnchor | null = null;
  private precoolAnchor: SiteAnchor | null = null;
  private forceVisible = false;

  private vehicleCurtainRoot: TransformNode | null = null;
  private rearPvcMesh: Mesh | null = null;
  private sidePvcMesh: Mesh | null = null;
  private rearLedDecalMesh: Mesh | null = null;

  constructor(
    scene: Scene,
    sharedTrimMat: StandardMaterial,
    sharedGlowMat: StandardMaterial,
    getSignAtlasMat: () => StandardMaterial,
    getAdditiveBeamMat: () => StandardMaterial,
  ) {
    this.scene = scene;
    this.sharedTrimMat = sharedTrimMat;
    this.sharedGlowMat = sharedGlowMat;
    this.getSignAtlasMat = getSignAtlasMat;
    this.getAdditiveBeamMat = getAdditiveBeamMat;
    this.root = new TransformNode("m8_coldChainNightshiftRoot", scene);
  }

  private buildGlowApron(name: string, w: number, d: number, parent: TransformNode): Mesh {
    const q = MeshBuilder.CreateGround(name, { width: w, height: d }, this.scene);
    q.position.set(0, 0.06, 0);
    q.material = this.getAdditiveBeamMat();
    q.isPickable = false;
    q.parent = parent;
    return q;
  }

  /** Stage `成功漁港晚市拍賣場` apron beside an East-coast edge (reuses +0 mats, 0 dynamic lights). */
  stageChenggongAuctionAt(world: World, edgeId = "e_ta11_changbin_chenggong", frac = 0.72): SiteAnchor | null {
    const edge = world.graph.getEdge(edgeId);
    if (!edge) return null;
    const smp = world.graph.sampleEdgeAtS(edge, edge.length * frac);
    const yaw = Math.atan2(smp.tx, smp.tz);
    const sx = smp.x + smp.rx * 10.6;
    const sz = smp.z + smp.rz * 10.6;
    const sy = Math.max(smp.y, world.getGroundHeight(sx, sz));
    const signMat = this.getSignAtlasMat();

    if (!this.chenggongAnchor) {
      const node = new TransformNode("m8_chenggongAuctionApron", this.scene);
      node.parent = this.root;

      const trimParts: Mesh[] = [];
      const pad = vtx(MeshBuilder.CreateBox("m8_cgPad", { width: 10.5, height: 0.35, depth: 18.0 }, this.scene), "#475569");
      pad.position.set(0, -0.1, 0);
      trimParts.push(pad);

      for (const px of [-3.8, 3.8] as const) {
        const post = vtx(MeshBuilder.CreateCylinder(`m8_cgPost_${px}`, { diameter: 0.22, height: 5.2, tessellation: 8 }, this.scene), "#334155");
        post.position.set(px, 2.6, 5.2);
        trimParts.push(post);
      }
      const beam = vtx(MeshBuilder.CreateBox("m8_cgBeam", { width: 8.2, height: 0.24, depth: 0.24 }, this.scene), "#334155");
      beam.position.set(0, 4.9, 5.2);
      trimParts.push(beam);

      const tMesh = mergeSafely(trimParts, "m8_chenggongAuctionTrim");
      tMesh.material = this.sharedTrimMat;
      tMesh.parent = node;

      // M9.0: Matte coastal hillside treeline silhouette behind the right gantry post
      // using worldSolidVertexMat (low specular, zero glossy highlights, +0 mats!) to
      // soften the harsh angular low-poly cliff edge against the dusk sky.
      const ridgeParts: Mesh[] = [];
      const ridgeSpecs: readonly [number, number, number, number, number, number, string][] = [
        [7.6, 1.5, 13.8, 7.2, 4.2, 5.8, "#25312B"],
        [11.8, 2.2, 16.4, 9.6, 5.4, 6.8, "#1F2A25"],
        [16.2, 3.0, 19.6, 11.4, 6.6, 7.8, "#1B2420"],
        [6.4, 0.9, 10.6, 4.4, 2.6, 4.2, "#2B3831"],
      ];
      ridgeSpecs.forEach(([bx, by, bz, sxB, syB, szB, hex], bi) => {
        const mound = vtx(MeshBuilder.CreateIcoSphere(`m8_cgRidgeSoft_${bi}`, { radius: 0.5, subdivisions: 3, flat: false }, this.scene), hex);
        mound.scaling.set(sxB, syB, szB);
        mound.position.set(bx, by, bz);
        ridgeParts.push(mound);
      });
      const ridgeMesh = mergeSafely(ridgeParts, "m8_chenggongCoastalSilhouette");
      ridgeMesh.material = getWorldSolidVertexMat(this.scene, false);
      ridgeMesh.hasVertexAlpha = false;
      ridgeMesh.parent = node;

      const signParts: Mesh[] = [];
      const banner = MeshBuilder.CreateBox("m8_cgBanner", { width: 7.4, height: 1.85, depth: 0.14 }, this.scene);
      banner.position.set(0, 4.55, 5.02);
      applyUvRect(banner, ...M8_SIGN_UV.chenggongAuction, 7.4, 1.85, true);
      signParts.push(banner);

      const coldZone = MeshBuilder.CreateBox("m8_cgColdSign", { width: 3.8, height: 1.15, depth: 0.10 }, this.scene);
      coldZone.position.set(4.65, 2.35, -1.2);
      coldZone.rotation.y = Math.PI * 0.5;
      applyUvRect(coldZone, ...M8_SIGN_UV.freshColdZone, 3.8, 1.15, true);
      signParts.push(coldZone);

      const sMesh = mergeSafely(signParts, "m8_chenggongAuctionSigns");
      sMesh.material = signMat;
      sMesh.parent = node;

      // ThinInstanced insulated fish totes (12 totes = 1 draw!)
      const toteProto = vtx(MeshBuilder.CreateBox("m8_auctionFishTotes", { width: 1.15, height: 0.62, depth: 0.78 }, this.scene), "#38BDF8");
      toteProto.material = this.sharedTrimMat;
      toteProto.isPickable = false;
      toteProto.parent = node;
      const toteMats: number[] = [];
      const q = new Quaternion();
      const s = new Vector3(1, 1, 1);
      const p = new Vector3();
      const m = new Matrix();
      for (let i = 0; i < 12; i++) {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const stacked = row >= 4;
        p.set(2.4 + col * 1.45, stacked ? 0.98 : 0.38, -5.2 + (row % 4) * 1.35);
        Quaternion.RotationYawPitchRollToRef((i % 3) * 0.08 - 0.08, 0, 0, q);
        Matrix.ComposeToRef(s, q, p, m);
        toteMats.push(...m.asArray());
      }
      toteProto.thinInstanceSetBuffer("matrix", new Float32Array(toteMats), 16, false);
      toteProto.thinInstanceCount = 12;

      // Warm sodium overhead luminaire bar (sharedGlowMat, 0 dynamic lights!)
      const lamp = MeshBuilder.CreateBox("m8_cgLampStrip", { width: 6.8, height: 0.16, depth: 0.28 }, this.scene);
      lamp.position.set(0, 3.68, 5.02);
      lamp.material = this.sharedGlowMat;
      lamp.isPickable = false;
      lamp.parent = node;

      this.buildGlowApron("m8_auctionGlowApron", 9.6, 14.0, node);
      const apron2 = this.buildGlowApron("m8_auctionGlowApronWarm", 6.8, 10.2, node);
      apron2.position.y = 0.08;

      this.chenggongAnchor = { node, x: sx, y: sy, z: sz, yaw };
    }
    this.chenggongAnchor = { node: this.chenggongAnchor.node, x: sx, y: sy, z: sz, yaw };
    this.chenggongAnchor.node.position.set(sx, sy, sz);
    this.chenggongAnchor.node.rotation.set(0, yaw, 0);
    this.chenggongAnchor.node.setEnabled(true);
    return this.chenggongAnchor;
  }

  /** Stage `花蓮東大門夜市` perimeter cold-drop bay (lantern clusters + bollards + glowing apron). */
  stageDongdamenColdDropAt(world: World, edgeId = "e_conn_north_hualien", frac = 0.56): SiteAnchor | null {
    const edge = world.graph.getEdge(edgeId);
    if (!edge) return null;
    const smp = world.graph.sampleEdgeAtS(edge, edge.length * frac);
    const yaw = Math.atan2(smp.tx, smp.tz);
    const sx = smp.x + smp.rx * 10.4;
    const sz = smp.z + smp.rz * 10.4;
    const sy = Math.max(smp.y, world.getGroundHeight(sx, sz));
    const signMat = this.getSignAtlasMat();

    if (!this.dongdamenAnchor) {
      const node = new TransformNode("m8_dongdamenColdDrop", this.scene);
      node.parent = this.root;

      const trimParts: Mesh[] = [];
      const pad = vtx(MeshBuilder.CreateBox("m8_ddPad", { width: 10.2, height: 0.32, depth: 19.2 }, this.scene), "#334155");
      pad.position.set(0, -0.09, 0);
      trimParts.push(pad);

      for (const px of [-4.0, 4.0] as const) {
        const post = vtx(MeshBuilder.CreateCylinder(`m8_ddPost_${px}`, { diameter: 0.22, height: 5.0, tessellation: 8 }, this.scene), "#451A03");
        post.position.set(px, 2.5, 6.2);
        trimParts.push(post);
      }
      const rail = vtx(MeshBuilder.CreateBox("m8_ddRail", { width: 8.6, height: 0.22, depth: 0.22 }, this.scene), "#7C2D12");
      rail.position.set(0, 4.8, 6.2);
      trimParts.push(rail);

      // M9.0: 3 distant peaked night-market stall tent silhouettes behind the festoon bar (+0 mats!)
      // Positioned cleanly beyond the parked van's bright headlight hotspot using matte worldSolidVertexMat
      // so the warm amber/coral tent awnings read cozy & alive against the night background.
      const stallSpecs: readonly { x: number; z: number; w: number; d: number; yaw: number; glowHex: string }[] = [
        { x: -1.8, z: 16.6, w: 5.2, d: 3.4, yaw: 0.08, glowHex: "#B45309" },
        { x: 6.8, z: 15.6, w: 5.6, d: 3.6, yaw: -0.18, glowHex: "#9A3412" },
        { x: 12.6, z: 7.4, w: 5.2, d: 3.4, yaw: Math.PI * 0.44, glowHex: "#A16207" },
      ];
      const stallBodyParts: Mesh[] = [];
      const stallGlowParts: Mesh[] = [];
      stallSpecs.forEach((st, si) => {
        const roof = vtx(MeshBuilder.CreateCylinder(`m8_ddStallRoof_${si}`, { diameterTop: 0.6, diameterBottom: 1.0, height: 1.15, tessellation: 4 }, this.scene), "#3A2216");
        roof.scaling.set(st.w * 1.18, 1.0, st.d * 1.25);
        roof.rotation.y = st.yaw + Math.PI * 0.25;
        roof.position.set(st.x, 3.35, st.z);
        stallBodyParts.push(roof);

        const body = vtx(MeshBuilder.CreateBox(`m8_ddStallBody_${si}`, { width: st.w, height: 2.55, depth: st.d * 0.85 }, this.scene), "#1C1410");
        body.rotation.y = st.yaw;
        body.position.set(st.x, 1.28, st.z);
        stallBodyParts.push(body);

        const glowPanel = MeshBuilder.CreateBox(`m8_ddStallGlow_${si}`, { width: st.w * 0.84, height: 1.18, depth: 0.14 }, this.scene);
        glowPanel.rotation.y = st.yaw;
        const gzBack = -st.d * 0.45;
        glowPanel.position.set(
          st.x + Math.sin(st.yaw) * gzBack,
          1.82,
          st.z + Math.cos(st.yaw) * gzBack,
        );
        bakeVertexColor(glowPanel, Color3.FromHexString(st.glowHex));
        stallGlowParts.push(glowPanel);
      });
      const stallBodyMesh = mergeSafely(stallBodyParts, "m8_dongdamenStallBodies");
      stallBodyMesh.material = getWorldSolidVertexMat(this.scene, false);
      stallBodyMesh.hasVertexAlpha = false;
      stallBodyMesh.parent = node;
      const stallGlowMesh = mergeSafely(stallGlowParts, "m8_dongdamenDistantStalls");
      stallGlowMesh.material = getSharedVertexColorPropMat(this.scene);
      stallGlowMesh.parent = node;

      const tMesh = mergeSafely(trimParts, "m8_dongdamenTrim");
      tMesh.material = this.sharedTrimMat;
      tMesh.parent = node;

      const signParts: Mesh[] = [];
      const banner = MeshBuilder.CreateBox("m8_ddBanner", { width: 7.4, height: 1.85, depth: 0.14 }, this.scene);
      banner.position.set(0, 4.35, 6.02);
      applyUvRect(banner, ...M8_SIGN_UV.dongdamenBanner, 7.4, 1.85, true);
      signParts.push(banner);

      const zoneSign = MeshBuilder.CreateBox("m8_ddZoneSign", { width: 3.6, height: 1.12, depth: 0.10 }, this.scene);
      zoneSign.position.set(4.5, 2.1, -1.2);
      zoneSign.rotation.y = Math.PI * 0.5;
      applyUvRect(zoneSign, ...M8_SIGN_UV.freshColdZone, 3.6, 1.12, true);
      signParts.push(zoneSign);

      const sMesh = mergeSafely(signParts, "m8_dongdamenSigns");
      sMesh.material = signMat;
      sMesh.parent = node;

      // Perimeter safety bollards (ThinInstanced = 1 draw!) — clear of road-facing wheel/door apron bay!
      const bollardProto = vtx(MeshBuilder.CreateCylinder("m8_dongdamenBollards", { diameter: 0.22, height: 0.92, tessellation: 8 }, this.scene), "#FACC15");
      bollardProto.material = this.sharedTrimMat;
      bollardProto.isPickable = false;
      bollardProto.parent = node;
      const bMats: number[] = [];
      const q = new Quaternion();
      const s = new Vector3(1, 1, 1);
      const p = new Vector3();
      const m = new Matrix();
      const bollardCoords: readonly [number, number][] = [
        [-4.95, -7.8], [-4.95, -5.2], [-4.95, 5.2], [-4.95, 7.8],
        [4.55, -7.8], [4.55, -4.4], [4.55, -0.8], [4.55, 2.8], [4.55, 6.2], [4.55, 8.2],
      ];
      for (const [side, zOff] of bollardCoords) {
        p.set(side, 0.52, zOff);
        Quaternion.RotationYawPitchRollToRef(0, 0, 0, q);
        Matrix.ComposeToRef(s, q, p, m);
        bMats.push(...m.asArray());
      }
      bollardProto.thinInstanceSetBuffer("matrix", new Float32Array(bMats), 16, false);
      bollardProto.thinInstanceCount = bollardCoords.length;

      // Warm night-market lantern string clusters mounted on dark perimeter rail (ThinInstanced = 1 draw, 0 dynamic lights!)
      const sideRail = vtx(MeshBuilder.CreateBox("m8_ddSideRail", { width: 0.12, height: 0.12, depth: 11.4 }, this.scene), "#451A03");
      sideRail.position.set(4.2, 3.42, 0.2);
      const tSide = mergeSafely([tMesh, sideRail], "m8_dongdamenTrim");
      tSide.material = this.sharedTrimMat;
      tSide.parent = node;

      const lanternProto = MeshBuilder.CreateSphere("m8_dongdamenLanterns", { diameter: 0.40, segments: 8 }, this.scene);
      lanternProto.material = this.sharedGlowMat;
      lanternProto.isPickable = false;
      lanternProto.parent = node;
      const lMats: number[] = [];
      for (let i = 0; i < 16; i++) {
        const row = i < 8 ? 0 : 1;
        const idx = i % 8;
        p.set(
          row === 0 ? -3.4 + idx * 0.97 : 4.2,
          row === 0 ? 3.30 : 3.22,
          row === 0 ? 5.9 : -5.0 + idx * 1.48,
        );
        Quaternion.RotationYawPitchRollToRef(0, 0, 0, q);
        Matrix.ComposeToRef(s, q, p, m);
        lMats.push(...m.asArray());
      }
      // M9.0: Extra distant lantern accents hanging under the 3 silhouette tents (+0 mats, +0 draws!)
      const distantLanterns: readonly [number, number, number][] = [
        [-3.3, 2.76, 14.9], [-1.8, 2.76, 14.8], [-0.3, 2.76, 14.7],
        [5.2, 2.78, 13.8], [6.8, 2.78, 13.7], [8.4, 2.78, 13.6],
        [10.9, 2.74, 5.8], [11.0, 2.74, 7.4], [11.1, 2.74, 9.0],
      ];
      for (const [lx, ly, lz] of distantLanterns) {
        p.set(lx, ly, lz);
        Quaternion.RotationYawPitchRollToRef(0, 0, 0, q);
        Matrix.ComposeToRef(s, q, p, m);
        lMats.push(...m.asArray());
      }
      lanternProto.thinInstanceSetBuffer("matrix", new Float32Array(lMats), 16, false);
      lanternProto.thinInstanceCount = 16 + distantLanterns.length;

      this.buildGlowApron("m8_dongdamenGlowApron", 8.8, 13.8, node);

      this.dongdamenAnchor = { node, x: sx, y: sy, z: sz, yaw };
    }
    this.dongdamenAnchor = { node: this.dongdamenAnchor.node, x: sx, y: sy, z: sz, yaw };
    this.dongdamenAnchor.node.position.set(sx, sy, sz);
    this.dongdamenAnchor.node.rotation.set(0, yaw, 0);
    this.dongdamenAnchor.node.setEnabled(true);
    // M8.4: Suppress any grass/scrub thin-instances poking through the Dongdamen concrete apron (+0 mats!)
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    for (const mName of ["grassTuftMaster", "roadsideScrubMaster"] as const) {
      const gm = this.scene.getMeshByName(mName) as (Mesh & { _thinInstanceDataStorage?: { matrixData?: Float32Array } }) | null;
      const buf = gm?._thinInstanceDataStorage?.matrixData;
      if (!gm || !buf || typeof gm.thinInstanceSetBuffer !== "function") continue;
      let dirty = false;
      const arr = new Float32Array(buf);
      for (let i = 0; i + 15 < arr.length; i += 16) {
        const dx = arr[i + 12]! - sx;
        const dz = arr[i + 14]! - sz;
        const lx = dx * cosY - dz * sinY;
        const lz = dx * sinY + dz * cosY;
        if (Math.abs(lx) < 6.2 && Math.abs(lz) < 10.8) {
          arr[i + 13] = sy - 8.0;
          dirty = true;
        }
      }
      if (dirty) gm.thinInstanceSetBuffer("matrix", arr, 16, false);
    }
    return this.dongdamenAnchor;
  }

  /** Stage `東油加油站` shore-power pre-cool pedestal & canopy night glow adjacent to the station anchor. */
  stageEastOilPrecoolAt(anchor: { x: number; y: number; z: number; yaw: number }): SiteAnchor {
    const signMat = this.getSignAtlasMat();
    if (!this.precoolAnchor) {
      const node = new TransformNode("m8_eastOilPrecoolBay", this.scene);
      node.parent = this.root;

      const trimParts: Mesh[] = [];
      const pedestal = vtx(MeshBuilder.CreateBox("m8_pcPedestal", { width: 0.92, height: 1.85, depth: 0.62 }, this.scene), "#1E3A8A");
      pedestal.position.set(1.2, 0.98, 2.2);
      trimParts.push(pedestal);
      const cableBox = vtx(MeshBuilder.CreateBox("m8_pcCable", { width: 0.45, height: 0.45, depth: 1.8 }, this.scene), "#38BDF8");
      cableBox.position.set(0.2, 0.35, 2.2);
      trimParts.push(cableBox);
      const tMesh = mergeSafely(trimParts, "m8_eastOilPrecoolTrim");
      tMesh.material = this.sharedTrimMat;
      tMesh.parent = node;

      const sign = MeshBuilder.CreateBox("m8_eastOilPrecoolSign", { width: 3.1, height: 1.15, depth: 0.10 }, this.scene);
      sign.position.set(1.85, 2.95, -4.6);
      applyUvRect(sign, ...M8_SIGN_UV.eastOilPrecool, 3.1, 1.15, true);
      sign.material = signMat;
      sign.isPickable = false;
      sign.parent = node;

      const canopyGlow = MeshBuilder.CreateBox("m8_eastOilNightGlowStrip", { width: 0.25, height: 0.14, depth: 15.6 }, this.scene);
      canopyGlow.position.set(-4.5, 4.84, 0);
      canopyGlow.material = this.sharedGlowMat;
      canopyGlow.isPickable = false;
      canopyGlow.parent = node;

      this.buildGlowApron("m8_eastOilPrecoolGlowApron", 6.2, 14.0, node);

      this.precoolAnchor = { node, x: anchor.x, y: anchor.y, z: anchor.z, yaw: anchor.yaw };
    }
    this.precoolAnchor = { node: this.precoolAnchor.node, x: anchor.x, y: anchor.y, z: anchor.z, yaw: anchor.yaw };
    this.precoolAnchor.node.position.set(anchor.x, anchor.y, anchor.z);
    this.precoolAnchor.node.rotation.set(0, anchor.yaw, 0);
    this.precoolAnchor.node.setEnabled(true);
    return this.precoolAnchor;
  }

  /** Attach T2B rear-box dual-zone LED temp decal & translucent PVC strip-curtain slats (+0 mats!). */
  ensureVehicleColdChainOverlays(parent: TransformNode): void {
    if (this.vehicleCurtainRoot) return;
    const signMat = this.getSignAtlasMat();
    const r = new TransformNode("m8_t2bPvcCurtainRoot", this.scene);
    r.parent = parent;

    const rearLed = MeshBuilder.CreateBox("m8_t2bRearTempDecal", { width: 1.65, height: 0.52, depth: 0.04 }, this.scene);
    rearLed.position.set(0, 2.58, -2.64);
    applyUvRect(rearLed, ...M8_SIGN_UV.reeferTempLed, 1.65, 0.52, true);
    rearLed.material = signMat;
    rearLed.isPickable = false;
    rearLed.parent = r;
    rearLed.setEnabled(false);
    this.rearLedDecalMesh = rearLed;

    const rearPvc = MeshBuilder.CreateBox("m8_t2bRearPvcCurtain", { width: 1.88, height: 1.68, depth: 0.04 }, this.scene);
    rearPvc.position.set(0, 1.56, -2.58);
    applyUvRect(rearPvc, ...M8_SIGN_UV.pvcStripCurtain, 1.88, 1.68, true);
    rearPvc.material = signMat;
    rearPvc.isPickable = false;
    rearPvc.parent = r;
    rearPvc.setEnabled(false);
    this.rearPvcMesh = rearPvc;

    const sidePvc = MeshBuilder.CreateBox("m8_t2bSidePvcCurtain", { width: 0.04, height: 1.62, depth: 1.05 }, this.scene);
    sidePvc.position.set(0.98, 1.54, -0.55);
    sidePvc.rotation.y = Math.PI * 0.5;
    applyUvRect(sidePvc, ...M8_SIGN_UV.pvcStripCurtain, 1.05, 1.62, true);
    sidePvc.material = signMat;
    sidePvc.isPickable = false;
    sidePvc.parent = r;
    sidePvc.setEnabled(false);
    this.sidePvcMesh = sidePvc;

    this.vehicleCurtainRoot = r;
  }

  syncVehicleOverlays(opts: {
    readonly isT2bReefer: boolean;
    readonly rearDoorOpen: boolean;
    readonly sideDoorOpen: boolean;
    readonly pvcCurtainFitted: boolean;
  }): void {
    if (!this.vehicleCurtainRoot) return;
    if (this.rearLedDecalMesh) this.rearLedDecalMesh.setEnabled(opts.isT2bReefer);
    if (this.rearPvcMesh) this.rearPvcMesh.setEnabled(opts.isT2bReefer && opts.rearDoorOpen && opts.pvcCurtainFitted);
    if (this.sidePvcMesh) this.sidePvcMesh.setEnabled(opts.isT2bReefer && opts.sideDoorOpen && opts.pvcCurtainFitted);
  }

  setForceVisible(v: boolean): void {
    this.forceVisible = v;
    for (const a of [this.chenggongAnchor, this.dongdamenAnchor, this.precoolAnchor]) {
      if (a) a.node.setEnabled(v);
    }
  }

  hideAll(): void {
    this.forceVisible = false;
    for (const a of [this.chenggongAnchor, this.dongdamenAnchor, this.precoolAnchor]) {
      if (a) a.node.setEnabled(false);
    }
  }

  /** Strict 260 m distance culling + hard-disable inside `玉長` 1P tunnel bore or when M8 is inactive! */
  step(playerX: number, playerZ: number, inTunnelBore: boolean, nightshiftActive = true): void {
    for (const a of [this.chenggongAnchor, this.dongdamenAnchor, this.precoolAnchor]) {
      if (!a) continue;
      if (!nightshiftActive || inTunnelBore) {
        a.node.setEnabled(false);
        continue;
      }
      if (this.forceVisible) {
        a.node.setEnabled(true);
        continue;
      }
      a.node.setEnabled(Math.hypot(playerX - a.x, playerZ - a.z) <= 260);
    }
  }

  getAnchors(): {
    readonly chenggongAuction: { x: number; y: number; z: number; yaw: number } | null;
    readonly dongdamenColdDrop: { x: number; y: number; z: number; yaw: number } | null;
    readonly eastOilPrecool: { x: number; y: number; z: number; yaw: number } | null;
  } {
    const strip = (a: SiteAnchor | null) => (a ? { x: a.x, y: a.y, z: a.z, yaw: a.yaw } : null);
    return {
      chenggongAuction: strip(this.chenggongAnchor),
      dongdamenColdDrop: strip(this.dongdamenAnchor),
      eastOilPrecool: strip(this.precoolAnchor),
    };
  }

  dispose(): void {
    this.root.dispose(false, true);
    this.vehicleCurtainRoot?.dispose(false, true);
  }
}
