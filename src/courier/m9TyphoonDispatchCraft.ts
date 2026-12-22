/**
 * M9.1 Typhoon Dispatch 3D World Craft (`src/courier/m9TyphoonDispatchCraft.ts`).
 *
 * Strictly zero overhead on M1–M8 harnesses (hard-culled when `!typhoonActive`):
 *  - Reuses existing `m6_signAtlasMat` (Tiles 18–23 in `M6_SIGN_ATLAS_HEIGHT = 2048`, +0 mats!),
 *    `sharedTrimMat` (`compactVan_trimMat`), `m_sharedVertexColorPropMat`, and `worldSolidVertexMat`.
 *  - Lazily allocates **AT MOST 1** shared unlit alpha weather sheet material (`m9_typhoonWeatherSheetMat`)
 *    for slant heavy rain curtains & coastal wave-overtopping spray sheets (M9 peak `<= 72m`, strictly `<= 75m`).
 *  - **0 new dynamic lights**, **0 shadow casters** — pulsing amber warning beacons animate purely
 *    via per-instance scale/emissive color buffer / visibility!
 *  - **<= +12 ThinInstanced draws** when staged, hard-culled inside `玉長隧道` bore or `> 320 m`.
 */

import {
  Color3,
  DynamicTexture,
  Engine,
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
import { M9_SIGN_UV } from "./m6WorldCraft.ts";
import {
  bakeVertexColor,
  getSharedVertexColorPropMat,
  getWorldSolidVertexMat,
} from "../engine/meshOptimizer";
import type { AlternatingSignalPhase } from "./m9/corridorClosureGraph.ts";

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
  mesh.hasVertexAlpha = false;
  return mesh;
}

function mergeSafely(parts: Mesh[], name: string): Mesh {
  const valid = parts.filter((p) => p.getTotalVertices() > 0);
  const m = Mesh.MergeMeshes(valid, true, true, undefined, false, false);
  if (!m) throw new Error(`m9TyphoonDispatchCraft: failed to merge ${name}`);
  m.name = name;
  m.receiveShadows = false;
  m.isPickable = false;
  return m;
}

function applyUvRect(
  mesh: Mesh,
  u0: number,
  u1: number,
  vBot: number,
  vTop: number,
  frontOnlyZ = true,
): Mesh {
  const uvs = mesh.getVerticesData("uv");
  const norm = mesh.getVerticesData("normal");
  if (!uvs) return mesh;
  const out = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) {
    const vi = i / 2;
    const isFront = !frontOnlyZ || (norm && Math.abs(norm[vi * 3 + 2]!) > 0.7);
    if (isFront) {
      out[i] = u0 + uvs[i]! * (u1 - u0);
      out[i + 1] = vBot + uvs[i + 1]! * (vTop - vBot);
    } else {
      out[i] = u0 + 0.01;
      out[i + 1] = vBot + 0.01;
    }
  }
  mesh.setVerticesData("uv", out);
  return mesh;
}

export interface M9SiteAnchor {
  readonly node: TransformNode;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

interface WindSockRig {
  readonly node: TransformNode;
  readonly sockPivot: TransformNode;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly baseYaw: number;
  readonly label: string;
}

export class M9TyphoonDispatchCraft {
  readonly scene: Scene;
  readonly root: TransformNode;
  private readonly sharedTrimMat: StandardMaterial;
  private readonly getSignAtlasMat: () => StandardMaterial;

  private weatherSheetTex: DynamicTexture | null = null;
  private weatherSheetMat: StandardMaterial | null = null;

  private rockfallAnchor: M9SiteAnchor | null = null;
  private singleLaneAnchor: M9SiteAnchor | null = null;
  private singleLaneSigRed: Mesh | null = null;
  private singleLaneSigGreen: Mesh | null = null;
  private singleLaneSigAmber: Mesh | null = null;
  private waveSprayAnchor: M9SiteAnchor | null = null;
  private yuliShelterAnchor: M9SiteAnchor | null = null;
  private harborEvacAnchor: M9SiteAnchor | null = null;
  private readonly windSocks: WindSockRig[] = [];

  private beaconMeshes: Mesh[] = [];
  private stormRainCurtain: Mesh | null = null;
  private pulsePhase = 0;
  private sprayScroll = 0;
  private forceVisible = false;
  private activeSingleLanePhase: AlternatingSignalPhase = "forward_green";
  private weatherSheetCount = 0;

  constructor(
    scene: Scene,
    sharedTrimMat: StandardMaterial,
    getSignAtlasMat: () => StandardMaterial,
  ) {
    this.scene = scene;
    this.sharedTrimMat = sharedTrimMat;
    this.getSignAtlasMat = getSignAtlasMat;
    this.root = new TransformNode("m9_typhoonDispatchRoot", scene);
  }

  /** Lazily allocate the SINGLE shared unlit alpha weather sheet material (`m9_typhoonWeatherSheetMat`, max +1 mat). */
  ensureWeatherSheetMat(): StandardMaterial {
    if (this.weatherSheetMat) return this.weatherSheetMat;
    const tex = new DynamicTexture(
      "m9_typhoonWeatherSheetTex",
      { width: 256, height: 256 },
      this.scene,
      false,
    );
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 256, 256);

    // M9.4: Sleek, fine slanted driving rain streaks on transparent background (+0 mats!)
    ctx.clearRect(0, 0, 256, 256);
    const baseGrad = ctx.createLinearGradient(0, 256, 0, 0);
    baseGrad.addColorStop(0.0, "rgba(210, 228, 244, 0.06)");
    baseGrad.addColorStop(0.40, "rgba(200, 220, 238, 0.02)");
    baseGrad.addColorStop(1.0, "rgba(180, 206, 228, 0.0)");
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, 256, 256);

    ctx.lineCap = "round";
    for (let i = 0; i < 84; i++) {
      const sx = ((i * 47 + 13) % 256);
      const sy = ((i * 83 + 29) % 256);
      const len = 20 + (i % 5) * 8;
      const alpha = 0.14 + (i % 4) * 0.05;
      ctx.strokeStyle = `rgba(226, 242, 255, ${alpha.toFixed(2)})`;
      ctx.lineWidth = i % 4 === 0 ? 1.25 : 0.75;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - len * 0.30, sy + len);
      ctx.stroke();
    }

    for (let i = 0; i < 6; i++) {
      const cx = (i * 44 + 16) % 256;
      const cy = 238 + (i % 2) * 8;
      const r = 12 + (i % 3) * 5;
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
      g.addColorStop(0.0, "rgba(232, 244, 255, 0.11)");
      g.addColorStop(1.0, "rgba(220, 238, 252, 0.0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    tex.wrapU = 1;
    tex.wrapV = 1;
    tex.update(false);

    const mat = new StandardMaterial("m9_typhoonWeatherSheetMat", this.scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.diffuseColor = Color3.White();
    mat.emissiveColor = new Color3(0.76, 0.86, 0.94);
    mat.specularColor = Color3.Black();
    mat.alpha = 0.30;
    mat.alphaMode = Engine.ALPHA_COMBINE;
    mat.disableLighting = true;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;

    this.weatherSheetTex = tex;
    this.weatherSheetMat = mat;
    this.weatherSheetCount = 1;
    return mat;
  }

  private sampleRoadAnchor(world: World, edgeId: string, frac: number, latOffset = 0): {
    x: number; y: number; z: number; yaw: number; rx: number; rz: number;
  } | null {
    const edge = world.graph.getEdge(edgeId);
    if (!edge) return null;
    const s = world.graph.sampleEdgeAtS(edge, edge.length * frac);
    const x = s.x + s.rx * latOffset;
    const z = s.z + s.rz * latOffset;
    const y = Math.max(s.y, world.getGroundHeight(x, z));
    return { x, y, z, yaw: Math.atan2(s.tx, s.tz), rx: s.rx, rz: s.rz };
  }

  private addPulsingBeaconBar(
    name: string,
    positions: readonly [number, number, number][],
    parent: TransformNode,
    hex = "#F59E0B",
  ): Mesh {
    const proto = MeshBuilder.CreateBox(name, { width: 0.24, height: 0.24, depth: 0.24 }, this.scene);
    bakeVertexColor(proto, Color3.FromHexString(hex));
    proto.material = getSharedVertexColorPropMat(this.scene);
    proto.isPickable = false;
    proto.parent = parent;
    const mats: number[] = [];
    const q = new Quaternion();
    const s = new Vector3(1, 1, 1);
    const p = new Vector3();
    const m = new Matrix();
    for (const [bx, by, bz] of positions) {
      p.set(bx, by, bz);
      Quaternion.RotationYawPitchRollToRef(0, 0, 0, q);
      Matrix.ComposeToRef(s, q, p, m);
      mats.push(...m.asArray());
    }
    proto.thinInstanceSetBuffer("matrix", new Float32Array(mats), 16, false);
    proto.thinInstanceCount = positions.length;
    this.beaconMeshes.push(proto);
    return proto;
  }

  /** Build animated aviation-style red/white striped wind-sock pole (+0 mats!). */
  stagePortalWindSockAt(
    world: World,
    edgeId: string,
    frac: number,
    latOffset: number,
    label: string,
    poleHeightM = 6.4,
  ): M9SiteAnchor | null {
    const a = this.sampleRoadAnchor(world, edgeId, frac, latOffset);
    if (!a) return null;
    const existing = this.windSocks.find((w) => w.label === label);
    if (existing) {
      existing.node.position.set(a.x, a.y, a.z);
      existing.node.rotation.set(0, a.yaw, 0);
      existing.sockPivot.position.set(0, Math.max(2.2, poleHeightM - 0.15), 0);
      existing.node.setEnabled(true);
      return { node: existing.node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    }

    const node = new TransformNode(`m9_windSock_${label}`, this.scene);
    node.parent = this.root;
    const pole = vtx(MeshBuilder.CreateCylinder(`m9_wsPole_${label}`, { diameter: 0.14, height: poleHeightM, tessellation: 8 }, this.scene), "#CBD5E1");
    pole.position.set(0, poleHeightM * 0.5, 0);
    pole.material = getWorldSolidVertexMat(this.scene, false);
    pole.isPickable = false;
    pole.parent = node;

    const sockPivot = new TransformNode(`m9_wsPivot_${label}`, this.scene);
    sockPivot.position.set(0, Math.max(2.2, poleHeightM - 0.15), 0);
    sockPivot.parent = node;

    const sock = MeshBuilder.CreateCylinder(`m9_wsCone_${label}`, {
      diameterTop: 0.24,
      diameterBottom: 0.62,
      height: 2.3,
      tessellation: 10,
      cap: Mesh.NO_CAP,
      sideOrientation: Mesh.DOUBLESIDE,
    }, this.scene);
    sock.rotation.z = -Math.PI * 0.5;
    sock.position.set(1.22, 0, 0);
    applyUvRect(sock, ...M9_SIGN_UV.windSockStripe, false);
    sock.material = this.getSignAtlasMat();
    sock.isPickable = false;
    sock.parent = sockPivot;

    const rig: WindSockRig = { node, sockPivot, x: a.x, y: a.y, z: a.z, baseYaw: a.yaw, label };
    this.windSocks.push(rig);
    node.position.set(a.x, a.y, a.z);
    node.rotation.set(0, a.yaw, 0);
    return { node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
  }

  /** Stage `台11甲` rockfall talus boulders, MOTC Jersey barriers, LED detour board & pulsing beacons (+0 mats!). */
  stageTa11aRockfallGateAt(world: World, edgeId = "e_ta11a_east_descent", frac = 0.28): M9SiteAnchor | null {
    const a = this.sampleRoadAnchor(world, edgeId, frac, 0);
    if (!a) return null;
    if (!this.rockfallAnchor) {
      const node = new TransformNode("m9_ta11aRockfallGate", this.scene);
      node.parent = this.root;
      const signMat = this.getSignAtlasMat();

      // 1. ThinInstanced rockfall talus boulders spilling across the road (1 draw!)
      const boulderProto = vtx(
        MeshBuilder.CreateIcoSphere("m9_rockfallBoulders", { radius: 0.5, subdivisions: 1, flat: true }, this.scene),
        "#57534E",
      );
      boulderProto.material = getWorldSolidVertexMat(this.scene, false);
      boulderProto.isPickable = false;
      boulderProto.parent = node;
      const bSpecs: readonly [number, number, number, number, number, number][] = [
        [-2.8, 0.72, 2.2, 2.2, 1.45, 1.9],
        [-1.3, 0.92, 3.0, 2.6, 1.85, 2.2],
        [0.4, 0.58, 3.4, 1.9, 1.25, 1.7],
        [2.1, 0.85, 2.6, 2.4, 1.65, 2.0],
        [-0.5, 0.42, 1.4, 1.4, 0.95, 1.2],
        [1.5, 0.46, 1.1, 1.25, 0.88, 1.2],
        [-2.2, 0.34, 0.5, 0.95, 0.68, 0.9],
        [0.9, 0.30, 0.2, 0.85, 0.60, 0.8],
        [3.1, 1.10, 4.1, 2.8, 2.1, 2.4],
        [-3.4, 1.05, 3.8, 2.5, 1.95, 2.1],
      ];
      const bMats: number[] = [];
      const q = new Quaternion();
      const p = new Vector3();
      const sc = new Vector3();
      const m = new Matrix();
      bSpecs.forEach(([bx, by, bz, sx, sy, sz], i) => {
        p.set(bx, by, bz);
        sc.set(sx, sy, sz);
        Quaternion.RotationYawPitchRollToRef(i * 0.7, i * 0.25, i * 0.18, q);
        Matrix.ComposeToRef(sc, q, p, m);
        bMats.push(...m.asArray());
      });
      boulderProto.thinInstanceSetBuffer("matrix", new Float32Array(bMats), 16, false);
      boulderProto.thinInstanceCount = bSpecs.length;

      // 2. ThinInstanced MOTC Jersey barriers (`紐澤西護欄`) blocking the closed lane (1 draw!)
      const jProto = MeshBuilder.CreateBox("m9_rockfallJerseyBarriers", { width: 1.95, height: 0.92, depth: 0.52 }, this.scene);
      applyUvRect(jProto, ...M9_SIGN_UV.barricadeChevron, true);
      jProto.material = signMat;
      jProto.isPickable = false;
      jProto.parent = node;
      const jCoords: readonly [number, number, number][] = [
        [-2.8, 0.46, -2.8], [-0.7, 0.46, -2.8], [1.4, 0.46, -2.8], [3.4, 0.46, -2.8],
      ];
      const jMats: number[] = [];
      sc.set(1, 1, 1);
      jCoords.forEach(([jx, jy, jz]) => {
        p.set(jx, jy, jz);
        Quaternion.RotationYawPitchRollToRef(0, 0, 0, q);
        Matrix.ComposeToRef(sc, q, p, m);
        jMats.push(...m.asArray());
      });
      jProto.thinInstanceSetBuffer("matrix", new Float32Array(jMats), 16, false);
      jProto.thinInstanceCount = jCoords.length;

      // 3. Portable LED detour gantry board (`預警性封閉 · 前方落石請改道台30線`)
      const boardParts: Mesh[] = [];
      for (const px of [-3.0, 3.0] as const) {
        const post = vtx(MeshBuilder.CreateCylinder(`m9_rfPost_${px}`, { diameter: 0.16, height: 4.1, tessellation: 8 }, this.scene), "#334155");
        post.position.set(px, 2.05, -3.5);
        boardParts.push(post);
      }
      const trim = mergeSafely(boardParts, "m9_rockfallBoardTrim");
      trim.material = this.sharedTrimMat;
      trim.parent = node;

      const board = MeshBuilder.CreateBox("m9_rockfallDetourBoard", { width: 6.4, height: 2.05, depth: 0.14 }, this.scene);
      board.position.set(0, 3.45, -3.45);
      applyUvRect(board, ...M9_SIGN_UV.rockfallDetourBoard, true);
      board.material = signMat;
      board.isPickable = false;
      board.parent = node;

      // 4. Pulsing amber warning beacons mounted along barrier line (0 dynamic lights!)
      this.addPulsingBeaconBar(
        "m9_rockfallBeacons",
        [
          [-3.4, 1.08, -2.8], [-1.4, 1.08, -2.8], [0.7, 1.08, -2.8], [2.7, 1.08, -2.8],
          [-2.9, 4.62, -3.45], [2.9, 4.62, -3.45],
        ],
        node,
        "#F59E0B",
      );

      this.rockfallAnchor = { node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    }
    this.rockfallAnchor = { node: this.rockfallAnchor.node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    this.rockfallAnchor.node.position.set(a.x, a.y, a.z);
    this.rockfallAnchor.node.rotation.set(0, a.yaw, 0);
    this.rockfallAnchor.node.setEnabled(true);
    return this.rockfallAnchor;
  }

  /** Stage `台11` single-lane alternating control gate (`單線雙向管制`, 0 dynamic lights!). */
  stageTa11SingleLaneGateAt(
    world: World,
    edgeId = "e_ta11_yanliao_fengbin",
    frac = 0.42,
    phase: AlternatingSignalPhase = "forward_green",
  ): M9SiteAnchor | null {
    const a = this.sampleRoadAnchor(world, edgeId, frac, 0);
    if (!a) return null;
    if (!this.singleLaneAnchor) {
      const node = new TransformNode("m9_ta11SingleLaneGate", this.scene);
      node.parent = this.root;
      const signMat = this.getSignAtlasMat();

      const jProto = MeshBuilder.CreateBox("m9_singleLaneBarriers", { width: 1.85, height: 0.92, depth: 0.50 }, this.scene);
      applyUvRect(jProto, ...M9_SIGN_UV.barricadeChevron, true);
      jProto.material = signMat;
      jProto.isPickable = false;
      jProto.parent = node;
      const jMats: number[] = [];
      const q = new Quaternion();
      const s = new Vector3(1, 1, 1);
      const p = new Vector3();
      const m = new Matrix();
      const coords: readonly [number, number, number, number][] = [
        [-2.8, 0.46, -2.0, 0.08], [-2.5, 0.46, 0.2, 0.0], [-2.5, 0.46, 2.4, 0.0],
        [-2.5, 0.46, 4.6, 0.0], [-2.8, 0.46, 6.8, -0.08],
      ];
      for (const [bx, by, bz, ry] of coords) {
        p.set(bx, by, bz);
        Quaternion.RotationYawPitchRollToRef(ry, 0, 0, q);
        Matrix.ComposeToRef(s, q, p, m);
        jMats.push(...m.asArray());
      }
      jProto.thinInstanceSetBuffer("matrix", new Float32Array(jMats), 16, false);
      jProto.thinInstanceCount = coords.length;

      const postParts: Mesh[] = [];
      const pole = vtx(MeshBuilder.CreateCylinder("m9_slPole", { diameter: 0.16, height: 4.0, tessellation: 8 }, this.scene), "#334155");
      pole.position.set(3.2, 2.0, -1.8);
      postParts.push(pole);
      const arm = vtx(MeshBuilder.CreateBox("m9_slArm", { width: 2.2, height: 0.14, depth: 0.14 }, this.scene), "#334155");
      arm.position.set(2.2, 3.65, -1.8);
      postParts.push(arm);
      const sigBox = vtx(MeshBuilder.CreateBox("m9_slSigBox", { width: 0.56, height: 1.42, depth: 0.36 }, this.scene), "#0F172A");
      sigBox.position.set(3.2, 2.75, -1.68);
      postParts.push(sigBox);
      const trim = mergeSafely(postParts, "m9_singleLaneTrim");
      trim.material = this.sharedTrimMat;
      trim.parent = node;

      const sign = MeshBuilder.CreateBox("m9_singleLaneBoard", { width: 3.4, height: 1.24, depth: 0.10 }, this.scene);
      sign.position.set(1.5, 3.92, -1.78);
      applyUvRect(sign, ...M9_SIGN_UV.singleLaneControl, true);
      sign.material = signMat;
      sign.isPickable = false;
      sign.parent = node;

      const propMat = getSharedVertexColorPropMat(this.scene);
      const mkLamp = (name: string, y: number, hex: string) => {
        const l = MeshBuilder.CreateCylinder(name, { diameter: 0.34, height: 0.08, tessellation: 14 }, this.scene);
        l.rotation.x = Math.PI * 0.5;
        l.position.set(3.2, y, -1.48);
        bakeVertexColor(l, Color3.FromHexString(hex));
        l.material = propMat;
        l.isPickable = false;
        l.parent = node;
        return l;
      };
      this.singleLaneSigRed = mkLamp("m9_slRed", 3.16, "#FF2A22");
      this.singleLaneSigAmber = mkLamp("m9_slAmber", 2.75, "#FFAE14");
      this.singleLaneSigGreen = mkLamp("m9_slGreen", 2.34, "#1EF272");

      this.addPulsingBeaconBar(
        "m9_singleLaneBeacons",
        [[-2.8, 1.06, -2.0], [-2.5, 1.06, 2.4], [-2.8, 1.06, 6.8]],
        node,
        "#FB923C",
      );

      this.singleLaneAnchor = { node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    }
    this.singleLaneAnchor = { node: this.singleLaneAnchor.node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    this.singleLaneAnchor.node.position.set(a.x, a.y, a.z);
    this.singleLaneAnchor.node.rotation.set(0, a.yaw, 0);
    this.singleLaneAnchor.node.setEnabled(true);
    this.setSingleLaneSignalPhase(phase);
    return this.singleLaneAnchor;
  }

  setSingleLaneSignalPhase(phase: AlternatingSignalPhase): void {
    this.activeSingleLanePhase = phase;
    if (this.singleLaneSigRed) this.singleLaneSigRed.setEnabled(phase === "reverse_green" || phase === "clearance_all_red");
    if (this.singleLaneSigAmber) this.singleLaneSigAmber.setEnabled(phase === "clearance_all_red");
    if (this.singleLaneSigGreen) this.singleLaneSigGreen.setEnabled(phase === "forward_green");
  }

  /** Stage coastal wave-overtopping spray curtain & crosswind sign on `成功` coastal bridge (+1 shared weather mat max!). */
  stageCoastalWaveSprayAt(world: World, edgeId = "e_ta11_changbin_chenggong", frac = 0.62): M9SiteAnchor | null {
    const a = this.sampleRoadAnchor(world, edgeId, frac, 0);
    if (!a) return null;
    if (!this.waveSprayAnchor) {
      const node = new TransformNode("m9_coastalWaveSpraySite", this.scene);
      node.parent = this.root;
      const wMat = this.ensureWeatherSheetMat();

      // 3 layered translucent coastal wave-overtopping spray sheets sweeping across the seaward shoulder
      const sprayParts: Mesh[] = [];
      const specs: readonly [number, number, number, number, number, number][] = [
        [4.2, 2.2, -3.5, 9.5, 4.6, -0.18],
        [4.6, 2.8, 3.2, 11.2, 5.8, -0.24],
        [3.8, 1.9, 9.4, 8.8, 4.0, -0.16],
      ];
      specs.forEach(([sx, sy, sz, w, h, tilt], i) => {
        const q = MeshBuilder.CreatePlane(`m9_waveSpray_${i}`, { width: w, height: h }, this.scene);
        q.position.set(sx, sy, sz);
        q.rotation.set(0, Math.PI * 0.42, tilt);
        sprayParts.push(q);
      });
      const sprayMesh = mergeSafely(sprayParts, "m9_coastalWaveSpraySheets");
      sprayMesh.material = wMat;
      sprayMesh.parent = node;

      // Crosswind sign right at the bridge approach (pole tucked cleanly behind sign face, +0 mats!)
      const sign = MeshBuilder.CreateBox("m9_bridgeCrosswindSign", { width: 3.8, height: 1.32, depth: 0.10 }, this.scene);
      sign.position.set(-4.8, 2.55, -2.5);
      applyUvRect(sign, ...M9_SIGN_UV.strongCrosswindWarn, true);
      sign.material = this.getSignAtlasMat();
      sign.isPickable = false;
      sign.parent = node;

      const pole = vtx(MeshBuilder.CreateCylinder("m9_bcwPole", { diameter: 0.14, height: 2.55, tessellation: 8 }, this.scene), "#334155");
      pole.position.set(-4.8, 1.25, -2.36);
      pole.material = this.sharedTrimMat;
      pole.isPickable = false;
      pole.parent = node;

      this.waveSprayAnchor = { node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    }
    this.waveSprayAnchor = { node: this.waveSprayAnchor.node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    this.waveSprayAnchor.node.position.set(a.x, a.y, a.z);
    this.waveSprayAnchor.node.rotation.set(0, a.yaw, 0);
    this.waveSprayAnchor.node.setEnabled(true);
    return this.waveSprayAnchor;
  }

  /** Stage `玉里防災收容所` emergency ration drop apron (+0 mats!). */
  stageYuliShelterDropAt(world: World, edgeId = "e_ta9_ruisui_yuli", frac = 0.72): M9SiteAnchor | null {
    const a = this.sampleRoadAnchor(world, edgeId, frac, 10.2);
    if (!a) return null;
    if (!this.yuliShelterAnchor) {
      const node = new TransformNode("m9_yuliShelterDrop", this.scene);
      node.parent = this.root;
      const signMat = this.getSignAtlasMat();

      const trimParts: Mesh[] = [];
      const pad = vtx(MeshBuilder.CreateBox("m9_ysPad", { width: 10.4, height: 0.30, depth: 16.5 }, this.scene), "#334155");
      pad.position.set(0, -0.09, 0);
      trimParts.push(pad);
      for (const px of [-3.6, 3.6] as const) {
        const post = vtx(MeshBuilder.CreateCylinder(`m9_ysPost_${px}`, { diameter: 0.20, height: 4.8, tessellation: 8 }, this.scene), "#065F46");
        post.position.set(px, 2.4, 5.2);
        trimParts.push(post);
      }
      const canopy = vtx(MeshBuilder.CreateBox("m9_ysCanopy", { width: 8.2, height: 0.32, depth: 4.4 }, this.scene), "#064E3B");
      canopy.position.set(0, 4.7, 5.2);
      trimParts.push(canopy);
      const tMesh = mergeSafely(trimParts, "m9_yuliShelterTrim");
      tMesh.material = this.sharedTrimMat;
      tMesh.parent = node;

      const banner = MeshBuilder.CreateBox("m9_yuliShelterBanner", { width: 7.2, height: 1.95, depth: 0.14 }, this.scene);
      banner.position.set(0, 3.72, 4.95);
      applyUvRect(banner, ...M9_SIGN_UV.yuliShelterBanner, true);
      banner.material = signMat;
      banner.isPickable = false;
      banner.parent = node;

      // ThinInstanced stacked emergency ration crates with directional per-face cardboard shading
      // baked into vertex colors so boxes stay crisp & 3D beneath the dusk canopy (+0 mats, 0 lights!)
      const crateProto = MeshBuilder.CreateBox("m9_shelterRationCrates", { width: 1.05, height: 0.65, depth: 0.85 }, this.scene);
      {
        const nData = crateProto.getVerticesData("normal");
        const vCount = crateProto.getTotalVertices();
        const cTop = Color3.FromHexString("#E5AD5C");
        const cSide = Color3.FromHexString("#BC7E34");
        const cFront = Color3.FromHexString("#9A5E22");
        const buf = new Float32Array(vCount * 4);
        for (let vi = 0; vi < vCount; vi++) {
          const ny = nData ? nData[vi * 3 + 1]! : 0;
          const nx = nData ? nData[vi * 3]! : 0;
          const col = ny > 0.5 ? cTop : Math.abs(nx) > 0.5 ? cSide : cFront;
          buf[vi * 4 + 0] = col.r;
          buf[vi * 4 + 1] = col.g;
          buf[vi * 4 + 2] = col.b;
          buf[vi * 4 + 3] = 1;
        }
        crateProto.setVerticesData("color", buf);
        crateProto.useVertexColors = true;
        crateProto.hasVertexAlpha = false;
      }
      crateProto.material = getSharedVertexColorPropMat(this.scene);
      crateProto.isPickable = false;
      crateProto.parent = node;
      const cMats: number[] = [];
      const q = new Quaternion();
      const s = new Vector3(1, 1, 1);
      const p = new Vector3();
      const m = new Matrix();
      for (let i = 0; i < 10; i++) {
        const col = i % 2;
        const row = Math.floor(i / 2);
        p.set(2.4 + col * 1.25, row >= 3 ? 1.02 : 0.38, -2.5 + (row % 3) * 1.15);
        Quaternion.RotationYawPitchRollToRef((i % 2) * 0.08 - 0.04, 0, 0, q);
        Matrix.ComposeToRef(s, q, p, m);
        cMats.push(...m.asArray());
      }
      crateProto.thinInstanceSetBuffer("matrix", new Float32Array(cMats), 16, false);
      crateProto.thinInstanceCount = 10;

      this.addPulsingBeaconBar(
        "m9_shelterBeacons",
        [[-3.6, 5.0, 5.2], [3.6, 5.0, 5.2]],
        node,
        "#10B981",
      );

      this.yuliShelterAnchor = { node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    }
    this.yuliShelterAnchor = { node: this.yuliShelterAnchor.node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    this.yuliShelterAnchor.node.position.set(a.x, a.y, a.z);
    this.yuliShelterAnchor.node.rotation.set(0, a.yaw, 0);
    this.yuliShelterAnchor.node.setEnabled(true);
    return this.yuliShelterAnchor;
  }

  /** Stage `花蓮港` pre-landfall cold-chain vaccine evac apron (+0 mats!). */
  stageHualienHarborEvacAt(world: World, edgeId = "e_conn_north_hualien", frac = 0.56): M9SiteAnchor | null {
    const a = this.sampleRoadAnchor(world, edgeId, frac, 10.2);
    if (!a) return null;
    if (!this.harborEvacAnchor) {
      const node = new TransformNode("m9_hualienHarborEvac", this.scene);
      node.parent = this.root;
      const signMat = this.getSignAtlasMat();

      const jProto = MeshBuilder.CreateBox("m9_harborEvacBarriers", { width: 1.9, height: 0.90, depth: 0.50 }, this.scene);
      applyUvRect(jProto, ...M9_SIGN_UV.barricadeChevron, true);
      jProto.material = signMat;
      jProto.isPickable = false;
      jProto.parent = node;
      const jMats: number[] = [];
      const q = new Quaternion();
      const s = new Vector3(1, 1, 1);
      const p = new Vector3();
      const m = new Matrix();
      for (const [jx, jz] of [[4.2, -5.0], [4.2, -2.5], [4.2, 0.0], [4.2, 2.5], [4.2, 5.0]] as const) {
        p.set(jx, 0.45, jz);
        Quaternion.RotationYawPitchRollToRef(0, 0, 0, q);
        Matrix.ComposeToRef(s, q, p, m);
        jMats.push(...m.asArray());
      }
      jProto.thinInstanceSetBuffer("matrix", new Float32Array(jMats), 16, false);
      jProto.thinInstanceCount = 5;

      const board = MeshBuilder.CreateBox("m9_harborCrosswindSign", { width: 5.8, height: 1.85, depth: 0.14 }, this.scene);
      board.position.set(0, 3.85, 5.6);
      applyUvRect(board, ...M9_SIGN_UV.strongCrosswindWarn, true);
      board.material = signMat;
      board.isPickable = false;
      board.parent = node;

      const pad = vtx(MeshBuilder.CreateBox("m9_hePad", { width: 9.8, height: 0.28, depth: 15.8 }, this.scene), "#334155");
      pad.position.set(0, -0.09, 0);
      pad.material = getWorldSolidVertexMat(this.scene, false);
      pad.isPickable = false;
      pad.parent = node;

      const posts: Mesh[] = [];
      for (const px of [-2.6, 2.6] as const) {
        const po = vtx(MeshBuilder.CreateCylinder(`m9_hePost_${px}`, { diameter: 0.18, height: 3.9, tessellation: 8 }, this.scene), "#334155");
        po.position.set(px, 1.95, 5.6);
        posts.push(po);
      }
      const postMesh = mergeSafely(posts, "m9_harborEvacPosts");
      postMesh.material = this.sharedTrimMat;
      postMesh.parent = node;

      this.addPulsingBeaconBar(
        "m9_harborEvacBeacons",
        [[4.2, 1.06, -5.0], [4.2, 1.06, 0.0], [4.2, 1.06, 5.0]],
        node,
        "#F59E0B",
      );

      this.harborEvacAnchor = { node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    }
    this.harborEvacAnchor = { node: this.harborEvacAnchor.node, x: a.x, y: a.y, z: a.z, yaw: a.yaw };
    this.harborEvacAnchor.node.position.set(a.x, a.y, a.z);
    this.harborEvacAnchor.node.rotation.set(0, a.yaw, 0);
    this.harborEvacAnchor.node.setEnabled(true);
    // M9.4: Suppress grass/scrub thin-instances poking through the concrete vaccine-evac loading apron (+0 mats!)
    const cosY = Math.cos(a.yaw), sinY = Math.sin(a.yaw);
    for (const gmRaw of this.scene.meshes) {
      if (!/grassTuft|roadsideScrub/i.test(gmRaw.name)) continue;
      const gm = gmRaw as Mesh & { _thinInstanceDataStorage?: { matrixData?: Float32Array } };
      const buf = gm._thinInstanceDataStorage?.matrixData;
      if (!buf || typeof gm.thinInstanceSetBuffer !== "function") continue;
      let dirty = false;
      const arr = new Float32Array(buf);
      for (let i = 0; i + 15 < arr.length; i += 16) {
        const dx = arr[i + 12]! - a.x;
        const dz = arr[i + 14]! - a.z;
        const lx = dx * cosY - dz * sinY;
        const lz = dx * sinY + dz * cosY;
        if (Math.abs(lx) < 7.8 && Math.abs(lz) < 12.6) {
          arr[i + 13] = a.y - 12.0;
          dirty = true;
        }
      }
      if (dirty) {
        gm.thinInstanceSetBuffer("matrix", arr, 16, false);
        gm.thinInstanceBufferUpdated?.("matrix");
      }
    }
    return this.harborEvacAnchor;
  }

  /** Lazily build player-centered slant typhoon rain curtain (+0 extra mats, reuses `m9_typhoonWeatherSheetMat`). */
  ensureStormRainCurtain(): void {
    if (this.stormRainCurtain) return;
    const mat = this.ensureWeatherSheetMat();
    const cyl = MeshBuilder.CreateCylinder("m9_typhoonRainCurtain", {
      diameterTop: 32,
      diameterBottom: 36,
      height: 18,
      tessellation: 14,
      cap: Mesh.NO_CAP,
      sideOrientation: Mesh.DOUBLESIDE,
    }, this.scene);
    cyl.material = mat;
    cyl.isPickable = false;
    cyl.receiveShadows = false;
    cyl.parent = this.root;
    cyl.setEnabled(false);
    this.stormRainCurtain = cyl;
  }

  setForceVisible(v: boolean): void {
    this.forceVisible = v;
    for (const a of [this.rockfallAnchor, this.singleLaneAnchor, this.waveSprayAnchor, this.yuliShelterAnchor, this.harborEvacAnchor]) {
      if (a) a.node.setEnabled(v);
    }
    for (const w of this.windSocks) w.node.setEnabled(v);
  }

  hideAll(): void {
    this.forceVisible = false;
    for (const a of [this.rockfallAnchor, this.singleLaneAnchor, this.waveSprayAnchor, this.yuliShelterAnchor, this.harborEvacAnchor]) {
      if (a) a.node.setEnabled(false);
    }
    for (const w of this.windSocks) w.node.setEnabled(false);
    this.stormRainCurtain?.setEnabled(false);
  }

  /** Deterministic per-frame step: pulses beacons (no lights), flutters windsocks, scrolls rain/spray sheets, culls at 320m & inside bore. */
  step(
    dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    opts: {
      readonly typhoonActive: boolean;
      readonly inTunnelBore: boolean;
      readonly windSpeedMs?: number;
      readonly windDirRad?: number;
      readonly rainRateMmPerHr?: number;
    },
  ): void {
    const safeDt = Math.max(0, Math.min(0.08, dt));
    this.pulsePhase += safeDt * 4.2;
    this.sprayScroll += safeDt;

    if (!opts.typhoonActive || opts.inTunnelBore) {
      this.stormRainCurtain?.setEnabled(false);
      for (const a of [this.rockfallAnchor, this.singleLaneAnchor, this.waveSprayAnchor, this.yuliShelterAnchor, this.harborEvacAnchor]) {
        if (a) a.node.setEnabled(false);
      }
      for (const w of this.windSocks) w.node.setEnabled(false);
      return;
    }

    // Pulse amber warning beacons cleanly via uniform scale toggle (0 dynamic lights, 0 shader recompiles!)
    const beaconOn = Math.sin(this.pulsePhase) > -0.15;
    for (const bm of this.beaconMeshes) bm.setEnabled(beaconOn);

    // Animate wind-socks proportional to windSpeedMs (yaw + horizontal lift angle!)
    const ws = Math.max(2, opts.windSpeedMs ?? 22);
    const lift = Math.min(0.18, 0.72 * Math.exp(-ws / 14));
    const flutter = Math.sin(this.pulsePhase * 2.1) * Math.min(0.14, ws * 0.004);
    for (const w of this.windSocks) {
      const vis = this.forceVisible || Math.hypot(playerX - w.x, playerZ - w.z) <= 320;
      w.node.setEnabled(vis);
      if (!vis) continue;
      w.sockPivot.rotation.set(0, (opts.windDirRad ?? 0.5) - w.baseYaw + flutter, -lift);
    }

    // Scroll shared weather sheet texture UV cleanly for slant rain & coastal wave spray
    if (this.weatherSheetTex) {
      const rainNorm = Math.min(1.6, (opts.rainRateMmPerHr ?? 65) / 60);
      this.weatherSheetTex.uOffset = (this.sprayScroll * 0.42 * rainNorm) % 1;
      this.weatherSheetTex.vOffset = (this.sprayScroll * 1.15 * rainNorm) % 1;
    }

    if (this.stormRainCurtain && (opts.rainRateMmPerHr ?? 0) > 12 && !opts.inTunnelBore) {
      this.stormRainCurtain.position.set(playerX, playerY + 4.5, playerZ);
      this.stormRainCurtain.rotation.z = Math.min(0.32, ws * 0.008);
      this.stormRainCurtain.setEnabled(true);
    } else if (this.stormRainCurtain) {
      this.stormRainCurtain.setEnabled(false);
    }

    for (const a of [this.rockfallAnchor, this.singleLaneAnchor, this.waveSprayAnchor, this.yuliShelterAnchor, this.harborEvacAnchor]) {
      if (!a) continue;
      a.node.setEnabled(this.forceVisible || Math.hypot(playerX - a.x, playerZ - a.z) <= 320);
    }
  }

  getAudit(): {
    readonly weatherSheetMatCount: number;
    readonly windSockCount: number;
    readonly beaconMeshCount: number;
    readonly singleLanePhase: AlternatingSignalPhase;
    readonly hasRockfallGate: boolean;
    readonly hasWaveSpray: boolean;
    readonly hasYuliShelter: boolean;
    readonly hasHarborEvac: boolean;
  } {
    return {
      weatherSheetMatCount: this.weatherSheetCount,
      windSockCount: this.windSocks.length,
      beaconMeshCount: this.beaconMeshes.length,
      singleLanePhase: this.activeSingleLanePhase,
      hasRockfallGate: Boolean(this.rockfallAnchor),
      hasWaveSpray: Boolean(this.waveSprayAnchor),
      hasYuliShelter: Boolean(this.yuliShelterAnchor),
      hasHarborEvac: Boolean(this.harborEvacAnchor),
    };
  }

  dispose(): void {
    this.root.dispose(false, true);
    this.weatherSheetTex?.dispose();
    this.weatherSheetMat?.dispose();
  }
}
