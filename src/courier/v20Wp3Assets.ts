/**
 * WP20.3 — Runtime Integration Manager for Sculpted B2C Fleet (`T0`–`T2B`), AI Traffic,
 * Rigged Humanoid Courier + Dolly, Sculpted 1P LHD Cockpit & Subtropical Foliage.
 *
 * Uses `GlbAssetLibrary` shared `pbrV2_*` singleton rebinding (zero unbound placeholders,
 * zero CDN fetches, lightweight Havok proxy colliders strictly preserved).
 */

import {
  AnimationGroup,
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  TransformNode,
} from "@babylonjs/core";
import { GlbAssetLibrary, type GlbInstanceHandle, type ThinPlacement } from "../assets/glbAssetLibrary";
import { PbrMaterialLibraryV2 } from "../rendering/pbrMaterialLibraryV2";
import { placeContactAoQuadV2, registerShadowCasterV2 } from "../rendering/pbrLightingV2";
import { applyWorldBoxUv } from "../rendering/pbrMaterialLibraryV2";
import { IS_AA_MODE } from "../quality";
import { M13AaAssetsManager } from "../rendering/m13AaAssetsManager";

export const WP203_REQUIRED_GLBS = [
  "fleet_t0_scooter.glb",
  "fleet_t1_van.glb",
  "fleet_t2a_box35t.glb",
  "fleet_t2b_reefer35t.glb",
  "traffic_sedan.glb",
  "traffic_suv.glb",
  "courier_avatar.glb",
  "courier_dolly.glb",
  "cockpit_lhd_v2.glb",
  "foliage_banyan.glb",
  "foliage_coconut_palm.glb",
  "foliage_bamboo_clump.glb",
] as const;

export type CourierAnimName =
  | "Courier_Idle"
  | "Courier_Walk"
  | "Courier_PushDolly"
  | "Courier_CarryParcel";

export class V20Wp3AssetsManager {
  readonly scene: Scene;
  readonly glb: GlbAssetLibrary;
  readonly handles = new Map<string, GlbInstanceHandle>();
  readonly pending = new Set<string>();
  readonly failed = new Map<string, string>();
  private courierAnims: AnimationGroup[] = [];
  private activeCourierAnim = "";
  private lineupRoot: TransformNode | null = null;
  private foliageRoot: TransformNode | null = null;
  private trafficShowcaseRoot: TransformNode | null = null;
  private lastTrafficSamples: { kind: string; x: number; z: number; yaw: number; laneCenterX: number; laneCenterZ: number; roadYaw: number; latOffset: number }[] = [];
  private cockpitGlbHandle: GlbInstanceHandle | null = null;
  private lineupHillTrees: ThinPlacement[] = [];
  private lineupHillPalms: ThinPlacement[] = [];
  private static readonly byScene = new WeakMap<Scene, V20Wp3AssetsManager>();

  static forScene(scene: Scene): V20Wp3AssetsManager {
    let m = V20Wp3AssetsManager.byScene.get(scene);
    if (!m) {
      m = new V20Wp3AssetsManager(scene);
      V20Wp3AssetsManager.byScene.set(scene, m);
    }
    return m;
  }

  private constructor(scene: Scene) {
    this.scene = scene;
    this.glb = GlbAssetLibrary.forScene(scene);
  }

  private async mount(
    key: string,
    file: string,
    parent: TransformNode,
    opts?: {
      pos?: readonly [number, number, number];
      rot?: readonly [number, number, number];
      scale?: readonly [number, number, number];
      cast?: boolean;
      doNotInstantiate?: boolean;
      onLoaded?: (h: GlbInstanceHandle) => void;
    },
  ): Promise<GlbInstanceHandle | null> {
    const existing = this.handles.get(key);
    if (existing) return existing;
    if (this.pending.has(key)) return null;
    this.pending.add(key);
    try {
      const h = await this.glb.instantiate(`assets/models-v2/${file}`, {
        namePrefix: key,
        parent,
        position: opts?.pos,
        rotation: opts?.rot,
        scaling: opts?.scale,
        castShadows: opts?.cast ?? true,
        receiveShadows: true,
        doNotInstantiate: opts?.doNotInstantiate,
      });
      this.pending.delete(key);
      this.handles.set(key, h);
      opts?.onLoaded?.(h);
      return h;
    } catch (err) {
      this.pending.delete(key);
      this.failed.set(key, String(err));
      console.warn(`[WP20.3] Failed to mount ${file}:`, err);
      return null;
    }
  }

  private async mountThin(
    key: string,
    file: string,
    parent: TransformNode,
    placements: readonly ThinPlacement[],
    cast = true,
  ): Promise<GlbInstanceHandle | null> {
    const existing = this.handles.get(key);
    if (existing) return existing;
    if (this.pending.has(key)) return null;
    this.pending.add(key);
    try {
      const h = await this.glb.instantiateThin(`assets/models-v2/${file}`, {
        namePrefix: key,
        parent,
        placements,
        castShadows: cast,
        receiveShadows: true,
      });
      this.pending.delete(key);
      this.handles.set(key, h);
      return h;
    } catch (err) {
      this.pending.delete(key);
      this.failed.set(key, String(err));
      console.warn(`[WP20.3] Failed thin mount ${file}:`, err);
      return null;
    }
  }

  /** Replace legacy boxy visual shells on the live hero fleet while keeping Havok proxy colliders & node names! */
  async mountHeroFleet(targets: {
    scooterRoot?: TransformNode | null;
    vanRoot?: TransformNode | null;
    box2ARoot?: TransformNode | null;
    reefer2BRoot?: TransformNode | null;
    syncVisibility?: () => void;
  }): Promise<void> {
    if (IS_AA_MODE) {
      await M13AaAssetsManager.forScene(this.scene).mountHeroFleetAa(targets);
      return;
    }
    const hideBoxyChildren = (root: TransformNode, keepRe: RegExp) => {
      for (const m of root.getChildMeshes(false)) {
        if (m.name.startsWith("wp3_") || m.name.startsWith("contactShadow_")) continue;
        if (keepRe.test(m.name)) continue;
        m.setEnabled(false);
        m.isVisible = false;
      }
      targets.syncVisibility?.();
    };
    const jobs: Promise<unknown>[] = [];
    if (targets.scooterRoot) {
      jobs.push(this.mount("wp3_hero_t0", "fleet_t0_scooter.glb", targets.scooterRoot, {
        onLoaded: () => hideBoxyChildren(targets.scooterRoot!, /parcel|contact/i),
      }));
    }
    if (targets.vanRoot) {
      jobs.push(this.mount("wp3_hero_t1", "fleet_t1_van.glb", targets.vanRoot, {
        onLoaded: () => hideBoxyChildren(targets.vanRoot!, /contact/i),
      }));
    }
    if (targets.box2ARoot) {
      jobs.push(this.mount("wp3_hero_t2a", "fleet_t2a_box35t.glb", targets.box2ARoot, {
        onLoaded: () => hideBoxyChildren(targets.box2ARoot!, /contact/i),
      }));
    }
    if (targets.reefer2BRoot) {
      jobs.push(this.mount("wp3_hero_t2b", "fleet_t2b_reefer35t.glb", targets.reefer2BRoot, {
        onLoaded: () => hideBoxyChildren(targets.reefer2BRoot!, /contact/i),
      }));
    }
    await Promise.all(jobs);
    targets.syncVisibility?.();
  }

  /** Mount the rigged humanoid courier (`SKIN` + 4 AnimationGroups) & tubular steel dolly onto OnFootController! */
  async mountCourierAndDolly(
    avatarRoot: TransformNode,
    legacyBodyMesh: Mesh | null,
    trolleyVisual: TransformNode,
  ): Promise<void> {
    await Promise.all([
      this.mount("wp3_courier_avatar", "courier_avatar.glb", avatarRoot, {
        doNotInstantiate: true,
        onLoaded: (h) => {
          this.courierAnims = h.animationGroups;
          if (legacyBodyMesh) {
            legacyBodyMesh.setEnabled(false);
            legacyBodyMesh.isVisible = false;
          }
          this.playCourierAnim("Courier_PushDolly");
          // WP20.5-F: Dedicated dual-foot contact-AO decals grounded flush at y=0.0 (zOffset=-4)!
          placeContactAoQuadV2(this.scene, { name: "contactShadow_courierFootL", width: 0.26, depth: 0.34, x: -0.124, y: 0.0, z: 0.04, parent: avatarRoot, alpha: 0.78 });
          placeContactAoQuadV2(this.scene, { name: "contactShadow_courierFootR", width: 0.26, depth: 0.34, x: 0.124, y: 0.0, z: 0.04, parent: avatarRoot, alpha: 0.78 });
        },
      }),
      this.mount("wp3_courier_dolly", "courier_dolly.glb", trolleyVisual, {
        onLoaded: () => {
          for (const m of trolleyVisual.getChildMeshes(false)) {
            if (m.name === "courierActiveTrolleyMesh") {
              m.setEnabled(false);
              m.isVisible = false;
            }
          }
        },
      }),
    ]);
  }

  playCourierAnim(name: CourierAnimName): boolean {
    if (this.courierAnims.length === 0) return false;
    if (this.activeCourierAnim === name) return true;
    let found = false;
    for (const ag of this.courierAnims) {
      const match = ag.name.includes(name);
      if (match) {
        ag.start(true, 1.0);
        found = true;
      } else {
        ag.stop();
      }
    }
    if (found) this.activeCourierAnim = name;
    return found;
  }

  /** Mount sculpted beveled 1P LHD cockpit (`cockpit_lhd_v2.glb`) inside M4CockpitRig.cab1pRoot! */
  async mountCockpit1P(cab1pRoot: TransformNode, legacyMeshesToHide: readonly (Mesh | TransformNode | null)[]): Promise<void> {
    await this.mount("wp3_cockpit_1p", "cockpit_lhd_v2.glb", cab1pRoot, {
      cast: false,
      onLoaded: (h) => {
        this.cockpitGlbHandle = h;
        for (const lm of legacyMeshesToHide) {
          if (!lm) continue;
          // Hide legacy boxy A-pillars/dash/wheel/wiper meshes while preserving live cluster/GPS/RTT glass!
          lm.setEnabled(false);
        }
      },
    });
  }

  getCockpitSteeringWheelNode(): TransformNode | null {
    if (!this.cockpitGlbHandle) return null;
    return this.cockpitGlbHandle.root
      .getChildTransformNodes(false)
      .find((n) => n.name.includes("steering_wheel_pivot")) ?? null;
  }

  getCockpitWiperNodes(): { left: TransformNode | null; right: TransformNode | null } {
    if (!this.cockpitGlbHandle) return { left: null, right: null };
    const kids = this.cockpitGlbHandle.root.getChildTransformNodes(false);
    return {
      left: kids.find((n) => n.name.includes("wiper_l_pivot")) ?? null,
      right: kids.find((n) => n.name.includes("wiper_r_pivot")) ?? null,
    };
  }

  /** Preload AI traffic GLBs & mount rounded sedan/SUV cars sampled directly on a real roadGraph edge! */
  async ensureTrafficOnEdge(
    edgeSample: (s: number) => { x: number; y: number; z: number; yaw: number; rx: number; rz: number },
    startS: number,
  ): Promise<void> {
    if (!this.trafficShowcaseRoot) {
      this.trafficShowcaseRoot = new TransformNode("wp3_trafficShowcaseRoot", this.scene);
    }
    this.trafficShowcaseRoot.position.set(0, 0, 0);
    this.trafficShowcaseRoot.rotation.set(0, 0, 0);
    const s1 = edgeSample(startS + 16);
    const s2 = edgeSample(startS + 28);
    const s3 = edgeSample(startS + 40);
    const s4 = edgeSample(startS + 52);
    const lane = 1.95;
    await Promise.all([
      this.mountThin("wp3_traffic_sedan", "traffic_sedan.glb", this.trafficShowcaseRoot, [
        { position: [s1.x + s1.rx * lane, s1.y + 0.04, s1.z + s1.rz * lane], rotationY: s1.yaw, tint: "#7D8B99" },
        { position: [s3.x - s3.rx * lane, s3.y + 0.04, s3.z - s3.rz * lane], rotationY: s3.yaw + Math.PI, tint: "#1E3A8A" },
      ]),
      this.mountThin("wp3_traffic_suv", "traffic_suv.glb", this.trafficShowcaseRoot, [
        { position: [s2.x + s2.rx * lane, s2.y + 0.04, s2.z + s2.rz * lane], rotationY: s2.yaw, tint: "#334155" },
        { position: [s4.x - s4.rx * lane, s4.y + 0.04, s4.z - s4.rz * lane], rotationY: s4.yaw + Math.PI, tint: "#7F1D1D" },
      ]),
    ]);
    this.trafficShowcaseRoot.setEnabled(true);
    this.lastTrafficSamples = [
      { kind: "sedan", x: s1.x + s1.rx * lane, z: s1.z + s1.rz * lane, yaw: s1.yaw, laneCenterX: s1.x, laneCenterZ: s1.z, roadYaw: s1.yaw, latOffset: lane },
      { kind: "suv",   x: s2.x + s2.rx * lane, z: s2.z + s2.rz * lane, yaw: s2.yaw, laneCenterX: s2.x, laneCenterZ: s2.z, roadYaw: s2.yaw, latOffset: lane },
      { kind: "sedan", x: s3.x - s3.rx * lane, z: s3.z - s3.rz * lane, yaw: s3.yaw + Math.PI, laneCenterX: s3.x, laneCenterZ: s3.z, roadYaw: s3.yaw, latOffset: -lane },
      { kind: "suv",   x: s4.x - s4.rx * lane, z: s4.z - s4.rz * lane, yaw: s4.yaw + Math.PI, laneCenterX: s4.x, laneCenterZ: s4.z, roadYaw: s4.yaw, latOffset: -lane },
    ];
  }

  /** Backward-compatible fallback wrapper. */
  async ensureTrafficGlbsAt(x: number, y: number, z: number, yaw: number): Promise<void> {
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    await this.ensureTrafficOnEdge(
      (s) => ({ x: x + fx * s, y, z: z + fz * s, yaw, rx, rz }),
      0,
    );
  }

  hideTrafficShowcase(): void {
    this.trafficShowcaseRoot?.setEnabled(false);
  }

  /** Mount all 3 multi-layer spherical-normal subtropical foliage `.glb` species at a highway/hero overlook! */
  async stageFoliageGrove(
    x: number,
    y: number,
    z: number,
    yaw: number,
    sampleGroundLocalY?: (lx: number, lz: number) => number,
    sampleRenderedLocalY?: (lx: number, lz: number) => number,
  ): Promise<void> {
    if (!this.foliageRoot) {
      this.foliageRoot = new TransformNode("wp3_subtropicalFoliageRoot", this.scene);
    }
    this.foliageRoot.position.set(x, y, z);
    this.foliageRoot.rotation.set(0, yaw, 0);
    this.foliageRoot.setEnabled(true);
    const gy = (lx: number, lz: number) => (sampleGroundLocalY ? sampleGroundLocalY(lx, lz) : 0);
    // WP20.5d: rendered terrain-chunk surface (falls back to the analytic drivable ground)
    const gr = (lx: number, lz: number) => (sampleRenderedLocalY ? sampleRenderedLocalY(lx, lz) : gy(lx, lz));

    const banyanSpots: ThinPlacement[] = [
      [-10.5, 16], [-12.0, 34], [11.5, 22], [13.0, 48],
      // WP20.5c-1: Extra sunlit subtropical trees covering the right-hand Taroko hillside!
      [15.8, 16], [19.2, 28], [16.8, 42], [22.0, 14],
      // WP20.5d: dense lush cover over the mid-right cut-bank behind the guardrail
      [9.6, 56], [12.4, 62], [15.5, 54], [10.8, 70],
    ].map(([lx, lz], i) => ({ position: [lx, gy(lx, lz) - 0.15, lz], rotationY: i * 1.4, scaling: [0.92 + (i % 2) * 0.22, 0.88 + (i % 2) * 0.18, 0.92 + (i % 2) * 0.22] }));
    // WP20.5d: overhanging subtropical scrub/banyan crown cloaking the whole karst cliff crest (+0 draws)
    const cliffCrestTop = (lzc: number, sy: number, z: number) =>
      Math.min(0.1, gy(-12.4, lzc)) - 0.9 + (10.6 + 1.25 * Math.sin(z * 0.19 + 0.7) + 0.7 * Math.sin(z * 0.43 + 2.1)) * sy;
    for (const [lzc, sy] of [[17, 1.06], [37, 1.12]] as const) {
      for (let k = -2; k <= 2; k++) {
        const z = k * 5.6 + (k % 2) * 1.1;
        banyanSpots.push({
          position: [-16.6 + (k % 2) * 0.8, cliffCrestTop(lzc, sy, z) - 2.2, lzc + z],
          rotationY: k * 1.9 + lzc,
          scaling: [0.82 + ((k + 2) % 3) * 0.1, 0.74 + ((k + 3) % 2) * 0.12, 0.82 + ((k + 1) % 3) * 0.08],
        });
      }
    }
    // WP20.5d: continuous grounded multi-height treeline riding the shaded backdrop ridge (see below)
    const ridgeTrees: [number, number, number][] = [];
    const palmSpots: ThinPlacement[] = [
      [8.2, 12], [9.5, 30], [10.0, 42], [-8.5, 26], [8.8, 56],
    ].map(([lx, lz], i) => ({ position: [lx, gy(lx, lz) - 0.10, lz], rotationY: i * 2.1 }));
    const bambooSpots: ThinPlacement[] = [
      [-7.8, 10], [-8.2, 20], [-9.0, 42], [9.0, 16],
      // WP20.5c-1: Dense layered subtropical shrubs/bamboo blanketing right embankment & utility-pole base!
      [7.8, 12], [10.4, 10], [12.8, 14], [14.2, 22], [8.8, 28], [11.8, 26], [15.4, 30], [18.5, 18], [11.2, 4], [16.2, 8],
      // WP20.5d: lush ferns/shrubs softening the mid-right cut-bank strip behind the guardrail
      [7.4, 44], [8.6, 49], [7.6, 54], [9.4, 59], [8.0, 64], [10.6, 46], [11.4, 52], [9.2, 68], [12.6, 58], [7.2, 38], [8.4, 33],
    ].map(([lx, lz], i) => ({ position: [lx, gy(lx, lz) - 0.10, lz], rotationY: i * 1.7, scaling: i >= 4 ? [0.92, 0.56 + (i % 2) * 0.20, 0.92] : undefined }));
    // Bamboo/scrub fringe along both cliff crests
    for (const [lzc, sy] of [[17, 1.06], [37, 1.12]] as const) {
      for (let k = -3; k <= 3; k++) {
        const z = k * 3.9 + 1.7;
        bambooSpots.push({ position: [-15.4, cliffCrestTop(lzc, sy, z) - 1.0, lzc + z], rotationY: k * 2.3, scaling: [0.9, 0.62, 0.9] });
      }
    }
    // Undulating sunlit grass ground-cover berm blanketing the right-hand flat mud under utility pole (+0m!)
    if (!this.foliageRoot.getChildMeshes(false).some((m) => m.name === "wp5c_rightGrassBerm")) {
      // WP20.5d: extended (lz -4..72) & terrain-hugging so the dark faceted cut-bank strip is fully grassed over
      const berm = MeshBuilder.CreateGround("wp5c_rightGrassBerm", { width: 29, height: 76, subdivisions: 24 }, this.scene);
      const bp = berm.getVerticesData("position");
      if (bp) {
        for (let i = 0; i < bp.length; i += 3) {
          const bx = bp[i]!, bz = bp[i + 2]!;
          const lx = bx + 20.5, lz = bz + 34.0;
          const inner = Math.min(1, Math.max(0, (lx - 6.0) / 2.5));
          bp[i + 1] = Math.max(-0.2, gr(lx, lz)) + 0.10 + inner * (0.22 + Math.sin(bx * 0.35 + bz * 0.22) * 0.22 + Math.max(0, (bx + 12) * 0.08));
        }
        berm.setVerticesData("position", bp);
        berm.createNormals(false);
      }
      berm.position.set(20.5, 0.0, 34.0);
      applyWorldBoxUv(berm, 4.0);
      berm.material = PbrMaterialLibraryV2.forScene(this.scene).get("pbrV2_grassSlope");
      berm.receiveShadows = true;
      berm.isPickable = false;
      berm.parent = this.foliageRoot;
    }
    // WP20.5c-1: Sculpted angular fractured pale calcitic Taroko marble cliffs along left cut-slope!
    const cliffSpots: ThinPlacement[] = [
      [-12.4, 17, 1.06, -0.04], [-12.4, 37, 1.12, 0.04],
    ].map(([lx, lz, sy, ry]) => ({ position: [lx, Math.min(0.1, gy(-12.4, lz)) - 0.9, lz], rotationY: ry, scaling: [1.0, sy, 1.0] }));

    // WP20.5d: shaded undulating backdrop mountain ridge (~150-230 m, right of the gorge) replacing the flat
    // fog-washed #9EB0BE distant cutout: grass/forest-textured relief w/ gullies, edges sunk under the terrain.
    if (!this.foliageRoot.getChildMeshes(false).some((m) => m.name === "wp5d_backdropRidge")) {
      const L = 220, D = 110;
      const ridge = MeshBuilder.CreateGround("wp5d_backdropRidge", { width: L, height: D, subdivisions: 64 }, this.scene);
      const cx = 128, cz = 132, ang = Math.atan2(0.78, -0.625); // long axis perpendicular to the ~38.7 deg view ray
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const toLocal = (sAl: number, tAc: number) => [cx + sAl * Math.sin(ang) + tAc * Math.sin(ang + Math.PI / 2), cz + sAl * Math.cos(ang) + tAc * Math.cos(ang + Math.PI / 2)] as const;
      const crest = (sAl: number) => 50 + 11 * Math.sin(sAl * 0.034 + 0.4) + 6.5 * Math.sin(sAl * 0.093 + 2.0) + 2.5 * Math.sin(sAl * 0.21 + 1.1);
      const rp = ridge.getVerticesData("position")!;
      const cols = new Float32Array((rp.length / 3) * 4);
      for (let i = 0; i < rp.length; i += 3) {
        const sAl = rp[i]!, tAc = rp[i + 2]!;
        const [lx, lz] = toLocal(sAl, tAc);
        const g = gr(lx, lz) - 3.2;
        const prof = Math.max(0, (Math.exp(-Math.pow(tAc / 24, 2)) - 0.10) / 0.90);
        const gully = 1 - 0.10 * Math.pow(Math.abs(Math.sin(sAl * 0.12 + tAc * 0.05)), 3) * Math.min(1, Math.abs(tAc) / 8);
        const top = crest(sAl) * gully;
        const edgeT = Math.min(1, Math.max(0, (L * 0.5 - Math.abs(sAl)) / 30));
        const y = Math.max(g, g + (top - g) * prof * edgeT);
        rp[i] = lx; rp[i + 1] = y; rp[i + 2] = lz;
        const k = 0.78 + 0.22 * gully + 0.06 * Math.sin(sAl * 0.31 + tAc * 0.27);
        cols[(i / 3) * 4 + 0] = 0.80 * k; cols[(i / 3) * 4 + 1] = 0.92 * k; cols[(i / 3) * 4 + 2] = 0.78 * k; cols[(i / 3) * 4 + 3] = 1;
      }
      void ca; void sa;
      ridge.setVerticesData("position", rp);
      ridge.setVerticesData("color", cols);
      ridge.createNormals(false);
      applyWorldBoxUv(ridge, 9.0);
      ridge.material = PbrMaterialLibraryV2.forScene(this.scene).get("pbrV2_grassSlope");
      ridge.receiveShadows = true;
      ridge.isPickable = false;
      ridge.parent = this.foliageRoot;
      ridge.refreshBoundingInfo();
      for (let sAl = -88; sAl <= 88; sAl += 8) {
        const [lx, lz] = toLocal(sAl, (Math.sin(sAl * 0.7) * 4));
        const top = crest(sAl) * 0.97;
        const edgeA = Math.min(1, Math.max(0, (L * 0.5 - Math.abs(sAl)) / 30));
        const g1 = gr(lx, lz) - 3.2;
        const p1 = Math.max(0, (Math.exp(-Math.pow((Math.sin(sAl * 0.7) * 4) / 24, 2)) - 0.10) / 0.90);
        ridgeTrees.push([lx, Math.max(g1, g1 + (top / 0.97 * 0.97 - g1) * p1 * edgeA) - 1.4, lz]);
        const [lx2, lz2] = toLocal(sAl + 3.5, -10 + Math.sin(sAl) * 3);
        const g2 = gr(lx2, lz2) - 3.2;
        const p2 = Math.max(0, (Math.exp(-Math.pow((-10 + Math.sin(sAl) * 3) / 24, 2)) - 0.10) / 0.90);
        const e2 = Math.min(1, Math.max(0, (L * 0.5 - Math.abs(sAl + 3.5)) / 30));
        ridgeTrees.push([lx2, Math.max(g2, g2 + (crest(sAl + 3.5) - g2) * p2 * e2) - 1.2, lz2]);
      }
    }
    ridgeTrees.forEach(([lx, ly, lz], i) => {
      banyanSpots.push({ position: [lx, ly, lz], rotationY: i * 2.31, scaling: [1.35 + (i % 3) * 0.2, 1.15 + (i % 4) * 0.18, 1.35 + (i % 2) * 0.25] });
    });

    await Promise.all([
      this.mountThin("wp3_foliage_banyan", "foliage_banyan.glb", this.foliageRoot, banyanSpots, true),
      this.mountThin("wp3_foliage_palm", "foliage_coconut_palm.glb", this.foliageRoot, palmSpots, true),
      this.mountThin("wp3_foliage_bamboo", "foliage_bamboo_clump.glb", this.foliageRoot, bambooSpots, true),
      this.mountThin("wp5_taroko_cliff", "taroko_cliff_face.glb", this.foliageRoot, cliffSpots, true),
    ]);
  }

  hideFoliageGrove(): void {
    this.foliageRoot?.setEnabled(false);
  }

  /**
   * Stage a weathered concrete PBR turntable apron displaying all 4 sculpted B2C fleet classes
   * (`T0` / `T1` / `T2A` / `T2B`) side-by-side at 35° for `v20-fleet-lineup-pbr-turntable-medium.jpg`!
   */
  async stageFleetLineup(x: number, y: number, z: number, yaw: number, sampleRenderedLocalY?: (lx: number, lz: number) => number): Promise<{ x: number; y: number; z: number; yaw: number }> {
    const gr = (lx: number, lz: number) => (sampleRenderedLocalY ? sampleRenderedLocalY(lx, lz) : -3.0);
    const lineupHillTrees: { position: [number, number, number]; rotationY: number; scaling: [number, number, number] }[] = [];
    const lineupHillPalms: { position: [number, number, number]; rotationY: number; scaling: [number, number, number] }[] = [];
    if (!this.lineupRoot) {
      const root = new TransformNode("wp3_fleetLineupRoot", this.scene);
      const pbr = PbrMaterialLibraryV2.forScene(this.scene);
      pbr.ensureAll();
      const pad = MeshBuilder.CreateBox("wp3_lineupApron", { width: 20, height: 0.28, depth: 12 }, this.scene);
      pad.position.set(0, -0.14, 0);
      applyWorldBoxUv(pad, 4.0);
      pad.material = pbr.get("pbrV2_concretePier");
      pad.receiveShadows = true;
      pad.parent = root;
      const skirt = MeshBuilder.CreateBox("wp3_lineupSkirt", { width: 20.6, height: 4.0, depth: 12.6 }, this.scene);
      skirt.position.set(0, -2.28, 0);
      applyWorldBoxUv(skirt, 4.8);
      skirt.material = pbr.get("pbrV2_concreteWall");
      skirt.receiveShadows = true;
      skirt.parent = root;
      registerShadowCasterV2(this.scene, skirt);
      // WP20.4: Beveled concrete perimeter curb + low steel safety guardrail along rear/side turntable edges (+0 new mats!)
      const curbParts: Mesh[] = [];
      const rearCurb = MeshBuilder.CreateBox("wp3_lu_curbR", { width: 20.2, height: 0.24, depth: 0.34 }, this.scene);
      rearCurb.position.set(0, 0.12, -5.84);
      curbParts.push(rearCurb);
      for (const sx of [-9.92, 9.92]) {
        const sc = MeshBuilder.CreateBox(`wp3_lu_curbS_${sx}`, { width: 0.34, height: 0.24, depth: 11.8 }, this.scene);
        sc.position.set(sx, 0.12, 0.0);
        curbParts.push(sc);
      }
      const curbs = Mesh.MergeMeshes(curbParts, true, true, undefined, false, false)!;
      curbs.name = "wp3_lineupCurbs";
      applyWorldBoxUv(curbs, 2.8);
      curbs.material = pbr.get("pbrV2_concreteWall");
      curbs.receiveShadows = true;
      curbs.parent = root;
      registerShadowCasterV2(this.scene, curbs);
      const railParts: Mesh[] = [];
      for (const ry of [0.58, 0.92]) {
        const rr = MeshBuilder.CreateBox(`wp3_lu_railR_${ry}`, { width: 19.6, height: 0.09, depth: 0.08 }, this.scene);
        rr.position.set(0, ry, -5.86);
        railParts.push(rr);
      }
      for (let px = -9.6; px <= 9.6 + 0.01; px += 2.4) {
        const post = MeshBuilder.CreateBox(`wp3_lu_post_${px.toFixed(1)}`, { width: 0.10, height: 0.88, depth: 0.10 }, this.scene);
        post.position.set(px, 0.62, -5.86);
        railParts.push(post);
      }
      const rails = Mesh.MergeMeshes(railParts, true, true, undefined, false, false)!;
      rails.name = "wp3_lineupGuardrail";
      applyWorldBoxUv(rails, 1.8);
      rails.material = pbr.get("pbrV2_weatheredSteel");
      rails.receiveShadows = true;
      rails.parent = root;
      registerShadowCasterV2(this.scene, rails);

      // WP20.5d: De-banded engineered concrete retaining wall fronting the striped legacy cut-slope on the right
      // (world-scale varied UVs, vertical expansion-joint pilasters, 2 rows of weep drains, dark wet base staining
      // and a chamfered coping) — 1 merged draw on the shared concreteWall singleton (+0m).
      {
        const wallRoot = new TransformNode("wp5d_lineupWallRoot", this.scene);
        wallRoot.parent = root;
        const p0x = -20.2, p0z = 2.0, p1x = -23.4, p1z = -40.0;
        const wl = Math.hypot(p1x - p0x, p1z - p0z);
        wallRoot.position.set(p0x, 0, p0z);
        wallRoot.rotation.y = Math.atan2(p1x - p0x, p1z - p0z);
        const wallParts: Mesh[] = [];
        const tint = (m: Mesh, fn: (ly: number, lx: number, lz: number) => [number, number, number]) => {
          const pos = m.getVerticesData("position")!;
          const n = m.getTotalVertices();
          const cols = new Float32Array(n * 4);
          for (let i = 0; i < n; i++) {
            const [r, g, b] = fn(pos[i * 3 + 1]!, pos[i * 3]!, pos[i * 3 + 2]!);
            cols[i * 4] = r; cols[i * 4 + 1] = g; cols[i * 4 + 2] = b; cols[i * 4 + 3] = 1;
          }
          m.setVerticesData("color", cols);
        };
        const stain = (ly: number): [number, number, number] => {
          const t = Math.max(0, Math.min(1, (ly + 2.6) / 1.6));
          return [0.52 + 0.40 * t, 0.50 + 0.40 * t, 0.46 + 0.42 * t];
        };
        // wall body in 3 courses (stained footing course / body / upper course) for vertex-gradient staining
        for (const [y0, y1] of [[-3.2, -1.0], [-1.0, 1.0], [1.0, 2.3]] as const) {
          const body = MeshBuilder.CreateBox("wp5d_lw_body", { width: 0.6, height: y1 - y0, depth: wl }, this.scene);
          body.position.set(0.3, (y0 + y1) / 2, wl / 2);
          body.bakeCurrentTransformIntoVertices();
          tint(body, (ly) => stain(ly));
          wallParts.push(body);
        }
        const coping = MeshBuilder.CreateBox("wp5d_lw_coping", { width: 0.86, height: 0.2, depth: wl + 0.2 }, this.scene);
        coping.position.set(0.2, 2.4, wl / 2);
        coping.bakeCurrentTransformIntoVertices();
        tint(coping, () => [0.86, 0.86, 0.84]);
        wallParts.push(coping);
        for (let u = 2.2; u < wl - 1; u += 4.6) {
          const pil = MeshBuilder.CreateBox("wp5d_lw_pil", { width: 0.16, height: 5.4, depth: 0.42 }, this.scene);
          pil.position.set(-0.07, -0.4, u);
          pil.bakeCurrentTransformIntoVertices();
          tint(pil, (ly) => { const c = stain(ly); return [c[0] * 0.96, c[1] * 0.96, c[2] * 0.95]; });
          wallParts.push(pil);
          // expansion joint shadow line beside each pilaster
          const jt = MeshBuilder.CreateBox("wp5d_lw_joint", { width: 0.02, height: 5.2, depth: 0.03 }, this.scene);
          jt.position.set(-0.005, -0.4, u + 0.24);
          jt.bakeCurrentTransformIntoVertices();
          tint(jt, () => [0.16, 0.16, 0.15]);
          wallParts.push(jt);
          for (const wy of [-0.7, 0.7]) {
            for (const du of [1.15, 3.45]) {
              if (u + du > wl - 0.6) continue;
              const weep = MeshBuilder.CreateBox("wp5d_lw_weep", { width: 0.03, height: 0.13, depth: 0.13 }, this.scene);
              weep.position.set(-0.012, wy, u + du);
              weep.bakeCurrentTransformIntoVertices();
              tint(weep, () => [0.07, 0.07, 0.07]);
              wallParts.push(weep);
              // rust/efflorescence drip streak below each weep drain
              const drip = MeshBuilder.CreateBox("wp5d_lw_drip", { width: 0.012, height: 0.9, depth: 0.10 }, this.scene);
              drip.position.set(-0.006, wy - 0.52, u + du);
              drip.bakeCurrentTransformIntoVertices();
              tint(drip, (ly) => { const t = Math.max(0, Math.min(1, (ly - (wy - 0.97)) / 0.9)); return [0.40 + 0.3 * (1 - t), 0.38 + 0.3 * (1 - t), 0.34 + 0.3 * (1 - t)]; });
              wallParts.push(drip);
            }
          }
        }
        const wall = Mesh.MergeMeshes(wallParts, true, true, undefined, false, false)!;
        wall.name = "wp5d_lineupRetainingWall";
        applyWorldBoxUv(wall, 3.7);
        wall.material = pbr.get("pbrV2_concreteWall");
        wall.parent = wallRoot;
        wall.receiveShadows = true;
        wall.isPickable = false;
        registerShadowCasterV2(this.scene, wall);
      }

      // WP20.5d-2: Shaded backdrop hill with gullies replacing the smooth convex bare dome on the right horizon
      // (edges sunk under terrain, planar world-space UVs zero contour rings, deep olive subtropical shading),
      // carrying a dense continuous ridge treeline + mid-slope foliage clusters (+0m, +0d).
      {
        const L = 196, D = 104;
        const hill = MeshBuilder.CreateGround("wp5d_lineupBackdropHill", { width: L, height: D, subdivisions: 56 }, this.scene);
        const cx = -90, cz = -70, ang = Math.atan2(0.65, -0.76);
        const toL = (sAl: number, tAc: number) => [cx + sAl * Math.sin(ang) + tAc * Math.sin(ang + Math.PI / 2), cz + sAl * Math.cos(ang) + tAc * Math.cos(ang + Math.PI / 2)] as const;
        const crest = (sAl: number) => 28 + 6 * Math.sin(sAl * 0.041 + 1.3) + 3.5 * Math.sin(sAl * 0.11 + 0.2) + 1.6 * Math.sin(sAl * 0.27);
        const hillHeight = (sAl: number, tAc: number) => {
          const [lx, lz] = toL(sAl, tAc);
          const g = gr(lx, lz) - 4.5;
          const prof = Math.max(0, (Math.exp(-Math.pow(tAc / 24, 2)) - 0.10) / 0.90);
          const gully = 1 - 0.12 * Math.pow(Math.abs(Math.sin(sAl * 0.14 + tAc * 0.06)), 3) * Math.min(1, Math.abs(tAc) / 7);
          const edgeT = Math.min(1, Math.max(0, (L * 0.5 - Math.abs(sAl)) / 26));
          return { lx, lz, y: Math.max(g, g + (crest(sAl) * gully - g) * prof * edgeT), gully, prof };
        };
        const hp = hill.getVerticesData("position")!;
        const huv = new Float32Array((hp.length / 3) * 2);
        const hc = new Float32Array((hp.length / 3) * 4);
        for (let i = 0; i < hp.length; i += 3) {
          const sAl = hp[i]!, tAc = hp[i + 2]!;
          const { lx, lz, y, gully, prof } = hillHeight(sAl, tAc);
          hp[i] = lx; hp[i + 1] = y; hp[i + 2] = lz;
          // Clean seamless planar world-space UVs (zero concentric box-projection seams!)
          huv[(i / 3) * 2] = lx / 14.0;
          huv[(i / 3) * 2 + 1] = lz / 14.0;
          // Rich shaded subtropical mountain olive-green (linear) matching the distant terrain hillside,
          // with natural darkening along gullies and lower wall-base skirt.
          const slopeAO = 0.68 + 0.32 * Math.min(1, prof * 1.4);
          const k = (0.72 + 0.28 * gully + 0.06 * Math.sin(sAl * 0.37 + tAc * 0.29)) * slopeAO;
          hc[(i / 3) * 4] = 0.30 * k;
          hc[(i / 3) * 4 + 1] = 0.42 * k;
          hc[(i / 3) * 4 + 2] = 0.26 * k;
          hc[(i / 3) * 4 + 3] = 1;
        }
        hill.setVerticesData("position", hp);
        hill.setVerticesData("uv", huv);
        hill.setVerticesData("color", hc);
        // `toL` has determinant -1 in (x,z), inverting CreateGround triangle winding — flip indices
        // so normals and front-face culling point outward (+Y) instead of rendering the back slope.
        const hi = hill.getIndices()!;
        const hf = new Uint32Array(hi.length);
        for (let k = 0; k < hi.length; k += 3) {
          hf[k] = hi[k]!;
          hf[k + 1] = hi[k + 2]!;
          hf[k + 2] = hi[k + 1]!;
        }
        hill.setIndices(hf);
        hill.createNormals(false);
        hill.material = pbr.get("pbrV2_grassSlope");
        hill.receiveShadows = true;
        hill.isPickable = false;
        hill.parent = root;
        hill.refreshBoundingInfo();
        // Dense crest + 2 staggered mid-slope/foot rows of banyans & palms (+0m, +0d) so the right hillside
        // reads as a lush forested East-Taiwan slope matching the left jungle.
        for (let sAl = -84; sAl <= 84; sAl += 7.0) {
          const tA = Math.sin(sAl * 0.9) * 3;
          const a = hillHeight(sAl, tA);
          const i = lineupHillTrees.length;
          lineupHillTrees.push({ position: [a.lx, a.y - 1.3, a.lz], rotationY: i * 2.1, scaling: [1.35 + (i % 3) * 0.20, 1.2 + (i % 4) * 0.16, 1.35 + (i % 2) * 0.22] });
          // upper-mid slope canopy row (camera-facing flank)
          const tB = -10 - (i % 3) * 3.5;
          const b = hillHeight(sAl + 3.2, tB);
          if (i % 3 !== 2) lineupHillTrees.push({ position: [b.lx, b.y - 1.3, b.lz], rotationY: i * 1.3 + 0.5, scaling: [1.30 + (i % 2) * 0.18, 1.15 + (i % 3) * 0.12, 1.30 + (i % 2) * 0.18] });
          else lineupHillPalms.push({ position: [b.lx, b.y - 1.0, b.lz], rotationY: i * 0.9, scaling: [1.35, 1.35, 1.35] });
          // lower-mid slope canopy row right behind the concrete retaining wall coping
          const tC = -21 - ((i + 1) % 3) * 2.5;
          const c = hillHeight(sAl + 1.5, tC);
          if (i % 2 === 0) lineupHillTrees.push({ position: [c.lx, c.y - 1.4, c.lz], rotationY: i * 2.7 + 1.1, scaling: [1.22 + (i % 3) * 0.15, 1.05 + (i % 2) * 0.18, 1.22 + (i % 3) * 0.15] });
          else lineupHillPalms.push({ position: [c.lx, c.y - 1.0, c.lz], rotationY: i * 1.7, scaling: [1.25, 1.25, 1.25] });
        }
        this.lineupHillTrees = lineupHillTrees;
        this.lineupHillPalms = lineupHillPalms;
      }
      this.lineupRoot = root;
    }
    this.lineupRoot.position.set(x, y + 0.35, z);
    this.lineupRoot.rotation.set(0, yaw, 0);
    this.lineupRoot.setEnabled(true);

    const rot35 = 0.61; // ~35° 3/4 turntable presentation angle!
    await Promise.all([
      this.mount("wp3_lineup_t0", "fleet_t0_scooter.glb", this.lineupRoot, { pos: [-5.6, 0, 0.2], rot: [0, rot35, 0], cast: true }),
      this.mount("wp3_lineup_t1", "fleet_t1_van.glb", this.lineupRoot, { pos: [-2.6, 0, 0], rot: [0, rot35, 0], cast: true }),
      this.mount("wp3_lineup_t2a", "fleet_t2a_box35t.glb", this.lineupRoot, { pos: [1.3, 0, -0.2], rot: [0, rot35, 0], cast: false }),
      this.mount("wp3_lineup_t2b", "fleet_t2b_reefer35t.glb", this.lineupRoot, { pos: [5.4, 0, -0.2], rot: [0, rot35, 0], cast: false }),
      // Subtropical foliage framing rear horizon behind guardrail + distant hill ridge treeline (+0 extra materials!)
      this.mountThin("wp3_lineup_banyan", "foliage_banyan.glb", this.lineupRoot, [
        { position: [-7.8, -0.8, -7.8], rotationY: 0.4, scaling: [0.95, 0.95, 0.95] },
        { position: [0.8, -0.8, -8.4], rotationY: 2.1, scaling: [1.05, 1.0, 1.05] },
        { position: [8.4, -0.8, -7.8], rotationY: 4.2, scaling: [0.92, 0.92, 0.92] },
        // Distant ridge silhouettes breaking up smooth bare hill dome on right horizon!
        { position: [-28.0, 1.8, -38.0], rotationY: 1.1, scaling: [1.65, 1.55, 1.65] },
        { position: [-18.5, 2.2, -41.0], rotationY: 3.4, scaling: [1.45, 1.40, 1.45] },
        { position: [-8.0, 3.0, -42.0], rotationY: 2.0, scaling: [1.80, 1.65, 1.80] },
        { position: [3.5, 3.8, -44.0], rotationY: 4.7, scaling: [1.55, 1.48, 1.55] },
        { position: [14.0, 3.4, -40.0], rotationY: 0.8, scaling: [1.70, 1.58, 1.70] },
        ...this.lineupHillTrees,
      ], false),
      this.mountThin("wp3_lineup_palm", "foliage_coconut_palm.glb", this.lineupRoot, [
        { position: [-4.0, -0.8, -7.9], rotationY: 1.2 },
        { position: [5.2, -0.8, -8.2], rotationY: 3.1 },
        { position: [-13.5, 2.6, -40.0], rotationY: 0.6, scaling: [1.4, 1.4, 1.4] },
        { position: [9.0, 3.2, -42.0], rotationY: 2.4, scaling: [1.35, 1.35, 1.35] },
        ...this.lineupHillPalms,
      ], false),
    ]);
    placeContactAoQuadV2(this.scene, { name: "contactShadow_lineupT0", width: 1.5, depth: 2.3, x: -5.6, y: 0, z: 0.2, parent: this.lineupRoot, rotY: rot35 });
    placeContactAoQuadV2(this.scene, { name: "contactShadow_lineupT1", width: 2.5, depth: 4.8, x: -2.6, y: 0, z: 0, parent: this.lineupRoot, rotY: rot35 });
    placeContactAoQuadV2(this.scene, { name: "contactShadow_lineupT2A", width: 2.9, depth: 6.2, x: 1.3, y: 0, z: -0.2, parent: this.lineupRoot, rotY: rot35 });
    placeContactAoQuadV2(this.scene, { name: "contactShadow_lineupT2B", width: 2.9, depth: 6.2, x: 5.4, y: 0, z: -0.2, parent: this.lineupRoot, rotY: rot35 });
    return { x, y: y + 0.35, z, yaw };
  }

  hideFleetLineup(): void {
    this.lineupRoot?.setEnabled(false);
  }

  /** Wait until all requested WP20.3 `.glb`s finish mounting. */
  async waitAll(timeoutMs = 25000): Promise<{ loaded: string[]; pending: string[]; failed: string[] }> {
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs && this.pending.size > 0) {
      await new Promise((r) => setTimeout(r, 80));
    }
    return {
      loaded: [...this.handles.keys()],
      pending: [...this.pending],
      failed: [...this.failed.keys()],
    };
  }

  /** Shared vertical generic Taiwan shop signboard overlay + beveled steel frames + warm-lit interiors on `m10_qilouStreetRow`! */
  buildQilouSignboardRow(parent: TransformNode): Mesh {
    const existing = parent.getChildMeshes(false).find((m) => m.name === "m10_qr_paintedSigns") as Mesh | undefined;
    if (existing) return existing;
    const pbr = PbrMaterialLibraryV2.forScene(this.scene);
    const mat = pbr.get("pbrV2_qilouSignAtlas");
    const steelMat = pbr.get("pbrV2_weatheredSteel");
    const intMat = pbr.get("pbrV2_qilouInteriorAtlas");
    const grassMat = pbr.get("pbrV2_grassSlope");
    const zs = [-11.5, -6.9, -2.3, 2.3, 6.9, 11.5];
    const parts: Mesh[] = [];
    const frameParts: Mesh[] = [];
    const intParts: Mesh[] = [];
    zs.forEach((zc, i) => {
      const u0 = i / 6 + 0.004;
      const u1 = (i + 1) / 6 - 0.004;
      const board = MeshBuilder.CreateBox(`m10_qr_shopSign_${i}`, { width: 0.72, height: 2.38, depth: 0.14 }, this.scene);
      board.position.set(-0.36, 4.95, zc + 1.98);
      const uvs = board.getVerticesData("uv");
      if (uvs) {
        const out = new Float32Array(uvs.length);
        for (let k = 0; k < uvs.length; k += 2) {
          out[k] = u0 + uvs[k]! * (u1 - u0);
          out[k + 1] = 1 - uvs[k + 1]!;
        }
        board.setVerticesData("uv", out);
      }
      parts.push(board);
      // WP20.5-H: Beveled metallic perimeter frame & wall mounting brackets (merged into 1 draw!)
      const ft = MeshBuilder.CreateBox(`m10_qr_sfT_${i}`, { width: 0.80, height: 0.07, depth: 0.18 }, this.scene);
      ft.position.set(-0.36, 6.175, zc + 1.98);
      const fb = MeshBuilder.CreateBox(`m10_qr_sfB_${i}`, { width: 0.80, height: 0.07, depth: 0.18 }, this.scene);
      fb.position.set(-0.36, 3.725, zc + 1.98);
      const fl = MeshBuilder.CreateBox(`m10_qr_sfL_${i}`, { width: 0.06, height: 2.48, depth: 0.18 }, this.scene);
      fl.position.set(-0.73, 4.95, zc + 1.98);
      const fr = MeshBuilder.CreateBox(`m10_qr_sfR_${i}`, { width: 0.06, height: 2.48, depth: 0.18 }, this.scene);
      fr.position.set(0.01, 4.95, zc + 1.98);
      const brU = MeshBuilder.CreateBox(`m10_qr_brU_${i}`, { width: 0.56, height: 0.08, depth: 0.08 }, this.scene);
      brU.position.set(0.24, 5.72, zc + 1.98);
      const brL = MeshBuilder.CreateBox(`m10_qr_brL_${i}`, { width: 0.56, height: 0.08, depth: 0.08 }, this.scene);
      brL.position.set(0.24, 4.18, zc + 1.98);
      frameParts.push(ft, fb, fl, fr, brU, brL);

      // WP20.5-I: Warm-lit recessed ground-floor storefront interior card behind arcade glass (1 draw total!)
      const card = MeshBuilder.CreatePlane(`m10_qr_int_${i}`, { width: 3.9, height: 2.55 }, this.scene);
      card.position.set(2.35, 1.38, zc);
      card.rotation.y = Math.PI / 2;
      const iuv = card.getVerticesData("uv");
      if (iuv) {
        const out = new Float32Array(iuv.length);
        for (let k = 0; k < iuv.length; k += 2) {
          out[k] = u0 + iuv[k]! * (u1 - u0);
          out[k + 1] = 1 - iuv[k + 1]!;
        }
        card.setVerticesData("uv", out);
      }
      intParts.push(card);
    });
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
    merged.name = "m10_qr_paintedSigns";
    merged.material = mat;
    merged.parent = parent;
    merged.isPickable = false;
    merged.receiveShadows = true;
    registerShadowCasterV2(this.scene, merged);

    const frames = Mesh.MergeMeshes(frameParts, true, true, undefined, false, false)!;
    frames.name = "m10_qr_signFrames";
    applyWorldBoxUv(frames, 1.6);
    frames.material = steelMat;
    frames.parent = parent;
    frames.isPickable = false;
    frames.receiveShadows = true;

    const interiors = Mesh.MergeMeshes(intParts, true, true, undefined, false, false)!;
    interiors.name = "m10_qr_storeInteriors";
    interiors.material = intMat;
    interiors.parent = parent;
    interiors.isPickable = false;

    // Clean grass/curb verge shoulder beside Hualien 騎樓 plinth (+0 new mats!)
    const verge = MeshBuilder.CreateBox("m10_qr_grassVerge", { width: 6.5, height: 0.24, depth: 34.0 }, this.scene);
    verge.position.set(14.8, -0.04, 0);
    applyWorldBoxUv(verge, 4.5);
    verge.material = grassMat;
    verge.parent = parent;
    verge.isPickable = false;
    verge.receiveShadows = true;
    void Color3;
    return merged;
  }

  getAudit() {
    return {
      loadedKeys: [...this.handles.keys()].sort(),
      pendingKeys: [...this.pending],
      failedEntries: [...this.failed.entries()],
      courierAnimCount: this.courierAnims.length,
      courierAnimNames: this.courierAnims.map((a) => a.name),
      activeCourierAnim: this.activeCourierAnim,
      cockpitGlbLoaded: Boolean(this.cockpitGlbHandle),
      trafficSamples: this.lastTrafficSamples,
    };
  }
}
