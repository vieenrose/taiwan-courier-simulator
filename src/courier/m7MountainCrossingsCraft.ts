/**
 * M7.1 East-Taiwan Mountain Crossings 3D World Craft (`台30線 玉長公路` + `台11甲 光豐公路`).
 *
 * Strictly **+0 new materials** across all of M7:
 *  - Reuses `sharedTrimMat` (vertex-colored concrete, steel, guardrails, SOS alcoves, stripes)
 *  - Reuses `sharedGlowMat` (warm sodium-amber tunnel luminaires, hazard beacons)
 *  - Reuses `M6WorldCraftSystem.getSignAtlasMat()` (single shared `1024×1024` MOTC sign atlas!)
 *  - Reuses `getAdditiveBeamMat()` lazily for subtle mountain mist ribbons on `台11甲` only
 *
 * Strict 420 m distance culling per corridor structure so M1–M6 scenes incur 0 extra draws.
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
import { M6_SIGN_ATLAS_HEIGHT } from "./m6WorldCraft.ts";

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
  if (!m) throw new Error(`m7MountainCrossingsCraft: failed to merge ${name}`);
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
      // LH upright left-to-right on BOTH -Z and +Z faces (prevents upside-down Babylon CreateBox +Z winding!)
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

// Shared `1024×1536` MOTC atlas coordinates (painted in `m6WorldCraft.ts`, +0 mats!)
const M7_UV = {
  yuchangPortal: [0.002, 0.998, 1 - 670 / M6_SIGN_ATLAS_HEIGHT, 1 - 514 / M6_SIGN_ATLAS_HEIGHT] as const,
  steepGrade9Pct: [0.002, 0.498, 1 - 830 / M6_SIGN_ATLAS_HEIGHT, 1 - 674 / M6_SIGN_ATLAS_HEIGHT] as const,
  curveSlow35: [0.502, 0.998, 1 - 830 / M6_SIGN_ATLAS_HEIGHT, 1 - 674 / M6_SIGN_ATLAS_HEIGHT] as const,
  fengbinGantry: [0.002, 0.498, 1 - 1022 / M6_SIGN_ATLAS_HEIGHT, 1 - 834 / M6_SIGN_ATLAS_HEIGHT] as const,
  chevronRedWhite: [0.502, 0.748, 1 - 1022 / M6_SIGN_ATLAS_HEIGHT, 1 - 834 / M6_SIGN_ATLAS_HEIGHT] as const,
  ta11aMilestone10k: [0.752, 0.998, 1 - 926 / M6_SIGN_ATLAS_HEIGHT, 1 - 834 / M6_SIGN_ATLAS_HEIGHT] as const,
  yuchangBore1200m: [0.752, 0.998, 1 - 1022 / M6_SIGN_ATLAS_HEIGHT, 1 - 930 / M6_SIGN_ATLAS_HEIGHT] as const,
};

interface CulledAnchor {
  readonly node: TransformNode;
  readonly x: number;
  readonly z: number;
}

export class M7MountainCrossingsCraft {
  readonly scene: Scene;
  readonly root: TransformNode;
  private readonly sharedTrimMat: StandardMaterial;
  private readonly sharedGlowMat: StandardMaterial;
  private readonly getSignAtlasMat: () => StandardMaterial;

  private built = false;
  private anchors: CulledAnchor[] = [];
  private westPortalRoot: TransformNode | null = null;
  private eastPortalRoot: TransformNode | null = null;
  private boreInteriorRoot: TransformNode | null = null;
  private ta11aHairpinRoot: TransformNode | null = null;
  private fengbinJunctionRoot: TransformNode | null = null;
  private forceVisible = false;

  constructor(
    scene: Scene,
    sharedTrimMat: StandardMaterial,
    sharedGlowMat: StandardMaterial,
    getSignAtlasMat: () => StandardMaterial,
  ) {
    this.scene = scene;
    this.sharedTrimMat = sharedTrimMat;
    this.sharedGlowMat = sharedGlowMat;
    this.getSignAtlasMat = getSignAtlasMat;
    this.root = new TransformNode("m7_mountainCrossingsRoot", scene);
  }

  ensureBuilt(world: World): void {
    if (this.built) return;
    this.built = true;
    const signMat = this.getSignAtlasMat();

    this.buildYuchangTunnelCraft(world, signMat);
    this.buildTa11aGuangfengCraft(world, signMat);
    this.buildFengbinJunctionGantry(world, signMat);
  }

  private buildYuchangTunnelCraft(world: World, signMat: StandardMaterial): void {
    const tunnelEdge = world.graph.getEdge("e_ta30_yuchang_tunnel");
    if (!tunnelEdge) return;

    const westSmp = world.graph.sampleEdgeAtS(tunnelEdge, 4);
    const eastSmp = world.graph.sampleEdgeAtS(tunnelEdge, Math.max(8, tunnelEdge.length - 4));
    const westYaw = Math.atan2(westSmp.tx, westSmp.tz);
    const eastYaw = Math.atan2(-eastSmp.tx, -eastSmp.tz);

    // 1. West Portal Gantry (`安通/玉里 台9`, ~215 m canonical) + 150 m pre-portal `請開頭燈` sign
    const wNode = this.createPortalNode("m7_yuchangWestPortal", westSmp.x, westSmp.y, westSmp.z, westYaw, signMat, true);
    wNode.parent = this.root;
    this.westPortalRoot = wNode;
    this.anchors.push({ node: wNode, x: westSmp.x, z: westSmp.z });

    // 2. East Portal Gantry (`寧浦/長濱 台11`, ~180 m canonical) + `險降坡 9% · 請用低速檔` sign
    const eNode = this.createPortalNode("m7_yuchangEastPortal", eastSmp.x, eastSmp.y, eastSmp.z, eastYaw, signMat, false);
    eNode.parent = this.root;
    this.eastPortalRoot = eNode;
    this.anchors.push({ node: eNode, x: eastSmp.x, z: eastSmp.z });

    // 3. Arched Bore Interior Lining Ribs, Warm Sodium-Amber Luminaires, SOS Alcoves & `1200m` Bore Markers
    const bNode = new TransformNode("m7_yuchangBoreInterior", this.scene);
    bNode.parent = this.root;
    const midSmp = world.graph.sampleEdgeAtS(tunnelEdge, tunnelEdge.length * 0.5);
    const trimParts: Mesh[] = [];
    const signParts: Mesh[] = [];
    const lampMatrices: number[] = [];
    const q = new Quaternion();
    const s = new Vector3(1, 1, 1);
    const p = new Vector3();
    const m = new Matrix();

    const stepM = 36;
    for (let dist = 16; dist <= tunnelEdge.length - 16; dist += stepM) {
      const smp = world.graph.sampleEdgeAtS(tunnelEdge, dist);
      const yaw = Math.atan2(smp.tx, smp.tz);
      // Warm sodium-amber overhead luminaire matrix (single thin-instanced draw!)
      p.set(smp.x, smp.y + 5.72, smp.z);
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, q);
      Matrix.ComposeToRef(s, q, p, m);
      lampMatrices.push(...m.asArray());

      // Concrete arched lining ribs flanking road cleanly outside truck clearance (x = ±5.35 m)
      for (const side of [-1, 1] as const) {
        const rib = vtx(
          MeshBuilder.CreateBox(`m7_bRib_${dist}_${side}`, { width: 0.42, height: 5.5, depth: 0.55 }, this.scene),
          "#94A3B8",
        );
        rib.position.set(smp.x + smp.rx * side * 5.35, smp.y + 2.75, smp.z + smp.rz * side * 5.35);
        rib.rotation.y = yaw;
        trimParts.push(rib);
      }

      // Double-solid-yellow centerline segment (no lane change enforcement visual!)
      for (const off of [-0.14, 0.14] as const) {
        const line = vtx(
          MeshBuilder.CreateBox(`m7_bYl_${dist}_${off}`, { width: 0.12, height: 0.03, depth: 22.0 }, this.scene),
          "#FACC15",
        );
        line.position.set(smp.x + smp.rx * off, smp.y + 0.03, smp.z + smp.rz * off);
        line.rotation.y = yaw;
        trimParts.push(line);
      }

      // SOS Emergency Alcoves + `1200m` bore marker plaques every ~140 m
      if (Math.round(dist) % 144 === 16 || Math.abs(dist - tunnelEdge.length * 0.5) < 20) {
        const alcove = vtx(
          MeshBuilder.CreateBox(`m7_sos_${dist}`, { width: 0.55, height: 2.3, depth: 3.4 }, this.scene),
          "#F97316",
        );
        alcove.position.set(smp.x + smp.rx * 5.05, smp.y + 1.15, smp.z + smp.rz * 5.05);
        alcove.rotation.y = yaw;
        trimParts.push(alcove);

        const plaque = MeshBuilder.CreateBox(`m7_bPlq_${dist}`, { width: 1.9, height: 0.72, depth: 0.08 }, this.scene);
        plaque.position.set(smp.x - smp.rx * 4.55 + smp.tx * 5.5, smp.y + 3.05, smp.z - smp.rz * 4.55 + smp.tz * 5.5);
        plaque.rotation.y = yaw + Math.PI * 0.5;
        applyUvRect(plaque, ...M7_UV.yuchangBore1200m, 1.9, 0.72, true);
        signParts.push(plaque);
      }
    }

    if (trimParts.length > 0) {
      const boreTrim = mergeSafely(trimParts, "m7_yuchangBoreTrim");
      boreTrim.material = this.sharedTrimMat;
      boreTrim.parent = bNode;
    }
    if (signParts.length > 0) {
      const boreSigns = mergeSafely(signParts, "m7_yuchangBoreSigns");
      boreSigns.material = signMat;
      boreSigns.parent = bNode;
    }
    if (lampMatrices.length > 0) {
      const lamp = MeshBuilder.CreateBox("m7_yuchangLuminaires", { width: 1.45, height: 0.14, depth: 0.42 }, this.scene);
      lamp.material = this.sharedGlowMat;
      lamp.isPickable = false;
      lamp.parent = bNode;
      lamp.thinInstanceSetBuffer("matrix", new Float32Array(lampMatrices), 16, false);
      lamp.thinInstanceCount = lampMatrices.length / 16;
    }

    bNode.setEnabled(false);
    this.boreInteriorRoot = bNode;
    this.anchors.push({ node: bNode, x: midSmp.x, z: midSmp.z });
  }

  private createPortalNode(
    name: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    signMat: StandardMaterial,
    isWest: boolean,
  ): TransformNode {
    const node = new TransformNode(name, this.scene);
    node.position.set(x, y, z);
    node.rotation.y = yaw;

    const trimParts: Mesh[] = [];
    const signParts: Mesh[] = [];

    // Tall steel portal gantry frame cleanly AHEAD of WP16 arch (`z = -16.5`, truss at y = 7.45 m!)
    for (const sx of [-6.8, 6.8] as const) {
      const leg = vtx(
        MeshBuilder.CreateBox(`${name}_leg_${sx}`, { width: 0.48, height: 7.9, depth: 0.48 }, this.scene),
        "#475569",
      );
      leg.position.set(sx, 3.95, -16.5);
      trimParts.push(leg);
    }
    const truss = vtx(
      MeshBuilder.CreateBox(`${name}_truss`, { width: 14.2, height: 0.44, depth: 0.44 }, this.scene),
      "#475569",
    );
    truss.position.set(0, 7.45, -16.5);
    trimParts.push(truss);

    // Overhead MOTC Tunnel Name / Rules Gantry Fascia (facing approaching drivers at -Z!)
    const fascia = MeshBuilder.CreateBox(`${name}_fascia`, { width: 10.8, height: 1.88, depth: 0.16 }, this.scene);
    fascia.position.set(0, 7.15, -16.78);
    applyUvRect(fascia, ...M7_UV.yuchangPortal, 10.8, 1.88, true);
    signParts.push(fascia);

    if (!isWest) {
      // Shoulder wing curbs & steep-grade sign on East exit (avoid duplicating portal fascia on West approach!)
      for (const sx of [-5.8, 5.8] as const) {
        const wing = vtx(
          MeshBuilder.CreateBox(`${name}_wing_${sx}`, { width: 0.65, height: 1.4, depth: 12.0 }, this.scene),
          "#CBD5E1",
        );
        wing.position.set(sx, 0.7, -9.5);
        trimParts.push(wing);
      }
      const sidePost = vtx(
        MeshBuilder.CreateCylinder(`${name}_wPost`, { diameter: 0.14, height: 3.1, tessellation: 8 }, this.scene),
        "#475569",
      );
      sidePost.position.set(5.65, 1.55, -20.5);
      trimParts.push(sidePost);

      const warnPlaque = MeshBuilder.CreateBox(`${name}_warn`, { width: 2.8, height: 0.92, depth: 0.08 }, this.scene);
      warnPlaque.position.set(5.65, 2.75, -20.6);
      applyUvRect(warnPlaque, ...M7_UV.steepGrade9Pct, 2.8, 0.92, true);
      signParts.push(warnPlaque);
    }

    // M8.0: Recess SOS emergency cabinet +13 m back into the portal wing-wall niche/cheek
    // (never protruding on the open left approach shoulder ahead of the gantry leg!).
    const sosBox = vtx(
      MeshBuilder.CreateBox(`${name}_sos`, { width: 0.52, height: 1.9, depth: 0.44 }, this.scene),
      "#F97316",
    );
    sosBox.position.set(-6.18, 0.95, -3.5);
    trimParts.push(sosBox);

    if (isWest) {
      // M8.0: Subtle concrete curb/apron shoulder cheek blending the right embankment seam into the west portal base
      const cheekR = vtx(
        MeshBuilder.CreateBox(`${name}_cheekR`, { width: 1.15, height: 0.95, depth: 18.0 }, this.scene),
        "#8A94A0",
      );
      cheekR.position.set(5.95, 0.12, -9.0);
      cheekR.rotation.z = -0.18;
      trimParts.push(cheekR);
    }

    // Warm sodium-amber overhead portal beacon strip (shares `sharedGlowMat`, +0 mats!)
    const beacon = MeshBuilder.CreateBox(`${name}_glow`, { width: 7.4, height: 0.18, depth: 0.22 }, this.scene);
    beacon.position.set(0, 6.02, -16.5);
    beacon.material = this.sharedGlowMat;
    beacon.isPickable = false;
    beacon.parent = node;

    const gTrim = mergeSafely(trimParts, `${name}_trim`);
    gTrim.material = this.sharedTrimMat;
    gTrim.parent = node;

    const gSign = mergeSafely(signParts, `${name}_signs`);
    gSign.material = signMat;
    gSign.parent = node;

    node.setEnabled(false);
    return node;
  }

  private buildTa11aGuangfengCraft(world: World, signMat: StandardMaterial): void {
    const edge = world.graph.getEdge("e_ta11a_east_descent");
    if (!edge) return;

    const hNode = new TransformNode("m7_ta11aHairpinPass", this.scene);
    hNode.parent = this.root;
    const focusSmp = world.graph.sampleEdgeAtS(edge, edge.length * 0.42);
    const trimParts: Mesh[] = [];
    const signParts: Mesh[] = [];
    const chevMatrices: number[] = [];
    const q = new Quaternion();
    const s = new Vector3(1, 1, 1);
    const p = new Vector3();
    const m = new Matrix();

    // Place crisp upright red/white MOTC curve chevrons along the descent hairpins (single thin-instanced draw!)
    for (let frac = 0.12; frac <= 0.88; frac += 0.008) {
      const smp = world.graph.sampleEdgeAtS(edge, edge.length * frac);
      const yaw = Math.atan2(smp.tx, smp.tz);
      p.set(smp.x - smp.rx * 4.75, smp.y + 1.25, smp.z - smp.rz * 4.75);
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, q);
      Matrix.ComposeToRef(s, q, p, m);
      chevMatrices.push(...m.asArray());
    }

    // Hero signage cluster cleanly visible in mid-foreground around `frac = 0.376..0.386`
    // M8.0: Place yellow `險降坡 9%` sign on the clear RIGHT shoulder (`+8.65 m` along `+rx`, slightly closer
    // ahead before the left curve tangent pulls it behind the roof) clear of the T2A white cargo box!
    const signsToPlace: readonly [number, number, readonly [number, number, number, number], number, number][] = [
      [0.374, 8.65, M7_UV.steepGrade9Pct, 2.8, 0.98],
      [0.382, -4.75, M7_UV.curveSlow35, 2.7, 0.94],
      [0.386, 5.20, M7_UV.ta11aMilestone10k, 1.55, 0.64],
      [0.54, 5.45, M7_UV.steepGrade9Pct, 2.8, 0.98],
      [0.548, -4.75, M7_UV.curveSlow35, 2.7, 0.94],
      [0.554, 5.20, M7_UV.ta11aMilestone10k, 1.55, 0.64],
    ];
    for (const [frac, lat, uv, w, h] of signsToPlace) {
      const smp = world.graph.sampleEdgeAtS(edge, edge.length * frac);
      const yaw = Math.atan2(smp.tx, smp.tz);
      const sx = smp.x + smp.rx * lat;
      const sz = smp.z + smp.rz * lat;
      const post = vtx(
        MeshBuilder.CreateCylinder(`m7_t11aPost_${frac}`, { diameter: 0.14, height: 3.4, tessellation: 8 }, this.scene),
        "#475569",
      );
      post.position.set(sx, smp.y + 1.7, sz);
      trimParts.push(post);

      const board = MeshBuilder.CreateBox(`m7_t11aSign_${frac}`, { width: w, height: h, depth: 0.08 }, this.scene);
      board.position.set(sx - smp.tx * 0.08, smp.y + 3.05, sz - smp.tz * 0.08);
      board.rotation.y = yaw;
      applyUvRect(board, ...uv, w, h, true);
      signParts.push(board);
    }

    // Steel hairpin turnout guardrail bay on the outer coastal overlook
    for (let i = -3; i <= 3; i++) {
      const smp = world.graph.sampleEdgeAtS(edge, edge.length * 0.42 + i * 5.0);
      const yaw = Math.atan2(smp.tx, smp.tz);
      const rail = vtx(
        MeshBuilder.CreateBox(`m7_gr_${i}`, { width: 0.24, height: 0.72, depth: 4.8 }, this.scene),
        "#CBD5E1",
      );
      rail.position.set(smp.x + smp.rx * 4.55, smp.y + 0.56, smp.z + smp.rz * 4.55);
      rail.rotation.y = yaw;
      trimParts.push(rail);
    }

    if (trimParts.length > 0) {
      const tMesh = mergeSafely(trimParts, "m7_ta11aHairpinTrim");
      tMesh.material = this.sharedTrimMat;
      tMesh.parent = hNode;
    }
    if (signParts.length > 0) {
      const sMesh = mergeSafely(signParts, "m7_ta11aHairpinSigns");
      sMesh.material = signMat;
      sMesh.parent = hNode;
    }
    if (chevMatrices.length > 0) {
      const chev = MeshBuilder.CreateBox("m7_ta11aChevrons", { width: 0.92, height: 0.68, depth: 0.08 }, this.scene);
      applyUvRect(chev, ...M7_UV.chevronRedWhite, 0.92, 0.68, true);
      chev.material = signMat;
      chev.isPickable = false;
      chev.parent = hNode;
      chev.thinInstanceSetBuffer("matrix", new Float32Array(chevMatrices), 16, false);
      chev.thinInstanceCount = chevMatrices.length / 16;
    }

    hNode.setEnabled(false);
    this.ta11aHairpinRoot = hNode;
    this.anchors.push({ node: hNode, x: focusSmp.x, z: focusSmp.z });
  }

  private buildFengbinJunctionGantry(world: World, signMat: StandardMaterial): void {
    // Stage on straight open coastal approach leaving 豐濱 (`e_ta11_fengbin_shitiping`) clear of hairpin cliff cuts!
    const edge =
      world.graph.getEdge("e_ta11_fengbin_shitiping") ??
      world.graph.getEdge("e_ta11a_east_descent");
    if (!edge) return;
    const isCoastal = edge.id === "e_ta11_fengbin_shitiping";
    const endSmp = world.graph.sampleEdgeAtS(edge, isCoastal ? Math.min(82, edge.length * 0.25) : Math.max(8, edge.length - 18));
    const yaw = Math.atan2(endSmp.tx, endSmp.tz);

    const fNode = new TransformNode("m7_fengbinLoopClosureGantry", this.scene);
    fNode.parent = this.root;
    fNode.position.set(endSmp.x, endSmp.y, endSmp.z);
    fNode.rotation.y = yaw;

    const trimParts: Mesh[] = [];
    for (const sx of [-5.8, 5.8] as const) {
      const leg = vtx(
        MeshBuilder.CreateCylinder(`m7_fbLeg_${sx}`, { diameter: 0.34, height: 6.9, tessellation: 8 }, this.scene),
        "#64748B",
      );
      leg.position.set(sx, 3.45, 0);
      trimParts.push(leg);
    }
    const truss = vtx(
      MeshBuilder.CreateBox("m7_fbTruss", { width: 12.0, height: 0.38, depth: 0.38 }, this.scene),
      "#64748B",
    );
    truss.position.set(0, 6.45, 0);
    trimParts.push(truss);
    const fTrim = mergeSafely(trimParts, "m7_fengbinGantryTrim");
    fTrim.material = this.sharedTrimMat;
    fTrim.parent = fNode;

    // Green MOTC directional board: `← 光復 台11甲 | ↑ 花蓮 台11 | ↓ 成功 台11`
    const board = MeshBuilder.CreateBox("m7_fengbinBoard", { width: 7.4, height: 2.35, depth: 0.14 }, this.scene);
    board.position.set(0, 6.25, -0.26);
    applyUvRect(board, ...M7_UV.fengbinGantry, 7.4, 2.35, true);
    board.material = signMat;
    board.isPickable = false;
    board.parent = fNode;

    fNode.setEnabled(false);
    this.fengbinJunctionRoot = fNode;
    this.anchors.push({ node: fNode, x: endSmp.x, z: endSmp.z });
  }

  setForceVisible(visible: boolean): void {
    this.forceVisible = visible;
    for (const a of this.anchors) {
      a.node.setEnabled(visible);
    }
  }

  hideAll(): void {
    this.forceVisible = false;
    for (const a of this.anchors) {
      a.node.setEnabled(false);
    }
  }

  step(playerX: number, playerZ: number): void {
    if (!this.built) return;
    for (const a of this.anchors) {
      if (this.forceVisible) {
        a.node.setEnabled(true);
        continue;
      }
      const dist = Math.hypot(playerX - a.x, playerZ - a.z);
      // Interior bore stays visible longer (within 1,600 m of midpoint), portals & pass cull at 420 m
      const cullM = a.node === this.boreInteriorRoot ? 1100 : 420;
      a.node.setEnabled(dist <= cullM);
    }
  }

  getAnchorPositions(): {
    readonly westPortal: { x: number; y: number; z: number } | null;
    readonly eastPortal: { x: number; y: number; z: number } | null;
    readonly ta11aHairpin: { x: number; y: number; z: number } | null;
    readonly fengbinJunction: { x: number; y: number; z: number } | null;
  } {
    const posOf = (n: TransformNode | null) =>
      n ? { x: n.position.x, y: n.position.y, z: n.position.z } : null;
    const hAnchor = this.anchors.find((a) => a.node === this.ta11aHairpinRoot);
    return {
      westPortal: posOf(this.westPortalRoot),
      eastPortal: posOf(this.eastPortalRoot),
      ta11aHairpin: hAnchor ? { x: hAnchor.x, y: 0, z: hAnchor.z } : null,
      fengbinJunction: posOf(this.fengbinJunctionRoot),
    };
  }

  dispose(): void {
    this.root.dispose(false, true);
  }
}
