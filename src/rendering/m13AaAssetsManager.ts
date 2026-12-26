// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU
// M13.3 AA (2A) Runtime Asset Manager (`src/rendering/m13AaAssetsManager.ts`)
// Mounts:
//   1. Hero 1P Cab (`public/assets/m13/m13_hero_cab_1p.glb`) wired to `cabInteriorDynamics.ts`
//   2. Hero Fleet (`m13_fleet_{t0,t1,t2a,t2b}*.glb`) with distance-based LOD0/LOD1/LOD2 + 3-cascade CSM
//   3. Taiwanese Streetscape Kit (`m13_tw_streetkit_*.glb`) driven by `streetscapeScatterPlanner.ts`
//      using `Mesh.thinInstanceSetBuffer`, merged 3-conductor catenary power wire ribbons,
//      `M13FoliageWindPlugin` on `COLOR_0` wind weights, and PG-05 >= 0.45m clearance pruning.

import {
  AbstractMesh,
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { GlbAssetLibrary, type GlbInstanceHandle } from "../assets/glbAssetLibrary";
import {
  HEAVY_COE_RIG_COUNT,
  HERO_CAB_CONTRACT,
  HERO_CAB_REQUIRED_PIVOTS,
  HERO_FLEET_CATALOG,
  TAIPOWER_CATENARY_SPEC,
  TW_STREETSCAPE_CATALOG,
  type HeroCabPivotName,
  type HeroFleetTierId,
  type StreetscapeArchetypeId,
} from "../courier/m13/m13AssetContracts";
import {
  computeScatterSummary,
  planTaiwaneseStreetscapeScatter,
  type CatenaryWireSpanDescriptor,
  type CorridorCenterlineSample,
  type StreetscapeScatterConfig,
  type StreetscapeScatterPlan,
  type StreetscapeScatterSummary,
} from "../courier/m13/streetscapeScatterPlanner";
import { enableReceiveShadowsV2, registerShadowCasterV2 } from "./pbrLightingV2";
import { attachM13FoliageWindToMaterial, boostAaEmissivesForBloom } from "./m13AaRuntime";

if (HEAVY_COE_RIG_COUNT !== 0) {
  throw new Error("M13AaAssetsManager requires HEAVY_COE_RIG_COUNT === 0");
}

interface FleetLodBinding {
  readonly tier: HeroFleetTierId;
  readonly handle: GlbInstanceHandle;
  readonly lod0: TransformNode | null;
  readonly lod1: TransformNode | null;
  readonly lod2: TransformNode | null;
  activeLod: 0 | 1 | 2;
}

export interface StreetscapeCorridorMountResult {
  readonly name: string;
  readonly root: TransformNode;
  readonly plan: StreetscapeScatterPlan;
  readonly summary: StreetscapeScatterSummary;
  readonly catenaryMesh: Mesh | null;
  readonly thinMeshCount: number;
  dispose(): void;
}

export class M13AaAssetsManager {
  readonly scene: Scene;
  readonly glb: GlbAssetLibrary;
  readonly pending = new Set<string>();
  readonly failed = new Map<string, string>();

  private heroCabHandle: GlbInstanceHandle | null = null;
  private heroCabPivots = new Map<HeroCabPivotName, TransformNode>();
  private fleetBindings = new Map<HeroFleetTierId, FleetLodBinding>();
  private streetscapeMounts = new Map<string, StreetscapeCorridorMountResult>();
  private lodObserverAttached = false;
  private catenaryMat: StandardMaterial | null = null;

  private static readonly byScene = new WeakMap<Scene, M13AaAssetsManager>();

  static forScene(scene: Scene): M13AaAssetsManager {
    let m = M13AaAssetsManager.byScene.get(scene);
    if (!m) {
      m = new M13AaAssetsManager(scene);
      M13AaAssetsManager.byScene.set(scene, m);
    }
    return m;
  }

  private constructor(scene: Scene) {
    this.scene = scene;
    this.glb = GlbAssetLibrary.forScene(scene);
  }

  private findChildNodeBySuffix(root: TransformNode, exactName: string): TransformNode | null {
    const allNodes = [
      ...root.getChildTransformNodes(false),
      ...root.getChildMeshes(false),
    ];
    for (const n of allNodes) {
      if (n.name === exactName || n.name.endsWith(`_${exactName}`) || n.name.endsWith(`.${exactName}`)) {
        return n;
      }
    }
    return null;
  }

  private tuneEmbeddedPbrMaterials(meshes: readonly AbstractMesh[], envIntensity = 1.12): void {
    for (const m of meshes) {
      m.hasVertexAlpha = false;
      const mat = m.material;
      if (mat instanceof PBRMaterial) {
        mat.environmentIntensity = envIntensity;
        if (mat.name === "mat_fleet_window_glass") {
          // P0-A.2: High-specularity tinted Fresnel automotive glass (IOR 1.52, roughness 0.06) over 3P interior shell!
          mat.roughness = 0.06;
          mat.metallic = 0.14;
          mat.alpha = 0.72;
          mat.environmentIntensity = 1.58;
          mat.clearCoat.isEnabled = true;
          mat.clearCoat.intensity = 1.0;
          mat.clearCoat.roughness = 0.04;
          mat.clearCoat.indexOfRefraction = 1.52;
          mat.backFaceCulling = false;
        } else if (mat.name === "mat_fleet_headlamp_lens") {
          // F4: Crystal-clear glossy polycarbonate headlamp cover lens over warm parabolic reflectors!
          mat.roughness = 0.04;
          mat.metallic = 0.08;
          mat.alpha = 0.24;
          mat.environmentIntensity = 1.65;
          mat.clearCoat.isEnabled = true;
          mat.clearCoat.intensity = 1.0;
          mat.clearCoat.roughness = 0.03;
          mat.clearCoat.indexOfRefraction = 1.52;
          mat.disableDepthWrite = true;
        } else if (mat.name === "mat_tw_foliage_wind") {
          mat.backFaceCulling = false;
          mat.twoSidedLighting = true;
          attachM13FoliageWindToMaterial(this.scene, mat, { windScale: 1.0, useVertexColorWind: true });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 1. Hero 1P Cab (`m13_hero_cab_1p.glb`)
  // -------------------------------------------------------------------------
  async mountHeroCab1P(
    cab1pRoot: TransformNode,
    legacyMeshesToHide: readonly (Mesh | TransformNode | null)[],
    onPivotsBound?: (pivots: ReadonlyMap<HeroCabPivotName, TransformNode>) => void,
  ): Promise<GlbInstanceHandle | null> {
    if (this.heroCabHandle) {
      onPivotsBound?.(this.heroCabPivots);
      return this.heroCabHandle;
    }
    const key = "m13_hero_cab_1p";
    if (this.pending.has(key)) return null;
    this.pending.add(key);
    try {
      const h = await this.glb.instantiate(`assets/m13/${HERO_CAB_CONTRACT.glbFilename}`, {
        namePrefix: key,
        parent: cab1pRoot,
        castShadows: false,
        receiveShadows: true,
        environmentIntensity: 1.08,
      });
      this.pending.delete(key);
      this.heroCabHandle = h;
      this.tuneEmbeddedPbrMaterials(h.meshes, 1.08);
      for (const lm of legacyMeshesToHide) {
        if (lm && !lm.isDisposed()) lm.setEnabled(false);
      }
      this.heroCabPivots.clear();
      for (const piv of HERO_CAB_REQUIRED_PIVOTS) {
        const found = this.findChildNodeBySuffix(h.root, piv);
        if (found) this.heroCabPivots.set(piv, found);
      }
      onPivotsBound?.(this.heroCabPivots);
      return h;
    } catch (err) {
      this.pending.delete(key);
      this.failed.set(key, String(err));
      console.warn("[M13.3] Failed to mount Hero 1P Cab GLB:", err);
      return null;
    }
  }

  getHeroCabPivot(name: HeroCabPivotName): TransformNode | null {
    return this.heroCabPivots.get(name) ?? null;
  }

  /**
   * M15.2: Instantiate a raw M13 GLB container for thin-instanced Living-World traffic templates
   * (`scooter_125cc`, `sedan`, `t1_flatbed`, `t2a_drybox`, `t2b_reefer`) without duplicating hero fleet mounts.
   */
  async instantiateM15TrafficContainer(
    relativePath: string,
    namePrefix: string,
  ): Promise<{ rootNodes: TransformNode[]; dispose: () => void } | null> {
    try {
      const container = await this.glb.loadContainer(relativePath);
      const instantiated = container.instantiateModelsToScene((n) => `${namePrefix}_${n}`, false);
      const rootNodes = instantiated.rootNodes.filter((n): n is TransformNode => n instanceof TransformNode);
      return { rootNodes, dispose: () => instantiated.dispose() };
    } catch (err) {
      console.warn(`[M15.2] Failed to instantiate M13 traffic template ${relativePath}:`, err);
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // 2. Hero Fleet (`m13_fleet_{t0,t1,t2a,t2b}*.glb`) with LOD0/LOD1/LOD2
  // -------------------------------------------------------------------------
  private ensureLodObserver(): void {
    if (this.lodObserverAttached) return;
    this.lodObserverAttached = true;
    this.scene.onBeforeRenderObservable.add(() => {
      const cam = this.scene.activeCamera;
      if (!cam) return;
      const camPos = cam.globalPosition;
      for (const b of this.fleetBindings.values()) {
        if (!b.handle.root.isEnabled(true)) continue;
        const pos = b.handle.root.getAbsolutePosition();
        const dist = Vector3.Distance(camPos, pos);
        const wantLod: 0 | 1 | 2 = dist < 34 ? 0 : dist < 85 ? 1 : 2;
        if (wantLod !== b.activeLod) {
          b.activeLod = wantLod;
          b.lod0?.setEnabled(wantLod === 0);
          b.lod1?.setEnabled(wantLod === 1);
          b.lod2?.setEnabled(wantLod === 2);
        }
      }
    });
  }

  async mountHeroFleetAa(targets: {
    scooterRoot?: TransformNode | null;
    vanRoot?: TransformNode | null;
    box2ARoot?: TransformNode | null;
    reefer2BRoot?: TransformNode | null;
    syncVisibility?: () => void;
  }): Promise<void> {
    const entries: readonly { tier: HeroFleetTierId; parent?: TransformNode | null; keepRe: RegExp }[] = [
      { tier: "T0", parent: targets.scooterRoot, keepRe: /parcel|contact/i },
      { tier: "T1", parent: targets.vanRoot, keepRe: /contact/i },
      { tier: "T2A", parent: targets.box2ARoot, keepRe: /contact/i },
      { tier: "T2B", parent: targets.reefer2BRoot, keepRe: /contact/i },
    ];

    const hideLegacy = (root: TransformNode, keepRe: RegExp) => {
      for (const m of root.getChildMeshes(false)) {
        if (m.name.startsWith("m13_fleet_") || m.name.startsWith("contactShadow_")) continue;
        if (keepRe.test(m.name)) continue;
        m.setEnabled(false);
        m.isVisible = false;
      }
    };

    const jobs: Promise<unknown>[] = [];
    for (const e of entries) {
      if (!e.parent) continue;
      if (this.fleetBindings.has(e.tier)) {
        hideLegacy(e.parent, e.keepRe);
        continue;
      }
      const spec = HERO_FLEET_CATALOG[e.tier];
      const key = spec.assetId;
      if (this.pending.has(key)) continue;
      this.pending.add(key);
      jobs.push(
        this.glb
          .instantiate(`assets/m13/${spec.glbFilename}`, {
            namePrefix: key,
            parent: e.parent,
            position: [0, 0.085, 0],
            castShadows: false, // register LOD0 casters explicitly below
            receiveShadows: true,
            environmentIntensity: 1.15,
          })
          .then((h) => {
            this.pending.delete(key);
            this.tuneEmbeddedPbrMaterials(h.meshes, 1.15);
            const lod0 = this.findChildNodeBySuffix(h.root, "LOD0");
            const lod1 = this.findChildNodeBySuffix(h.root, "LOD1");
            const lod2 = this.findChildNodeBySuffix(h.root, "LOD2");
            lod0?.setEnabled(true);
            lod1?.setEnabled(false);
            lod2?.setEnabled(false);
            // Register LOD0 solid body meshes for crisp 3-cascade 2048px PCF CSM shadows
            const casters = (lod0 ? lod0.getChildMeshes(false) : h.meshes).filter(
              (m) => !/lights_glass|lights_emissive|window_glass/i.test(m.material?.name ?? ""),
            );
            registerShadowCasterV2(this.scene, casters);
            enableReceiveShadowsV2(h.meshes);
            this.fleetBindings.set(e.tier, {
              tier: e.tier,
              handle: h,
              lod0,
              lod1,
              lod2,
              activeLod: 0,
            });
            hideLegacy(e.parent!, e.keepRe);
            targets.syncVisibility?.();
          })
          .catch((err) => {
            this.pending.delete(key);
            this.failed.set(key, String(err));
            console.warn(`[M13.3] Failed to mount Hero Fleet ${e.tier}:`, err);
          }),
      );
    }

    this.ensureLodObserver();
    await Promise.all(jobs);
    boostAaEmissivesForBloom(this.scene);
    targets.syncVisibility?.();
  }

  // -------------------------------------------------------------------------
  // 3. Taiwanese Streetscape Kit (`m13_tw_streetkit_*.glb` + `streetscapeScatterPlanner.ts`)
  // -------------------------------------------------------------------------
  private buildMergedCatenaryMesh(
    name: string,
    spans: readonly CatenaryWireSpanDescriptor[],
    parent: TransformNode,
  ): Mesh | null {
    if (spans.length === 0) return null;
    if (!this.catenaryMat) {
      const m = new StandardMaterial("m13_taipower_catenary_wire", this.scene);
      m.diffuseColor = new Color3(0.08, 0.09, 0.11);
      m.specularColor = new Color3(0.12, 0.12, 0.14);
      m.backFaceCulling = false;
      this.catenaryMat = m;
    }

    const ribbons: Mesh[] = [];
    const latOffsets = TAIPOWER_CATENARY_SPEC.lateralCrossarmOffsetsM;
    const steps = 10;

    for (let si = 0; si < spans.length; si++) {
      const sp = spans[si]!;
      const dx = sp.anchorB[0] - sp.anchorA[0];
      const dz = sp.anchorB[2] - sp.anchorA[2];
      const lenXZ = Math.max(0.01, Math.hypot(dx, dz));
      // Perpendicular horizontal vector for 3-conductor crossarm spacing
      const rx = dz / lenXZ;
      const rz = -dx / lenXZ;

      for (let ci = 0; ci < latOffsets.length; ci++) {
        const lat = latOffsets[ci]!;
        const pathA: Vector3[] = [];
        const pathB: Vector3[] = [];
        const halfThick = 0.022;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const omt = 1 - t;
          // Parabolic catenary sag: y = lerp(yA, yB, t) - 4*t*(1-t)*sag
          const px = sp.anchorA[0] + dx * t + rx * lat;
          const pz = sp.anchorA[2] + dz * t + rz * lat;
          const py = sp.anchorA[1] * omt + sp.anchorB[1] * t - 4 * t * omt * sp.sagMeters;
          pathA.push(new Vector3(px, py - halfThick, pz));
          pathB.push(new Vector3(px, py + halfThick, pz));
        }
        const rib = MeshBuilder.CreateRibbon(
          `${name}_wire_${si}_${ci}`,
          { pathArray: [pathA, pathB], sideOrientation: Mesh.DOUBLESIDE },
          this.scene,
        );
        ribbons.push(rib);
      }
    }

    if (ribbons.length === 0) return null;
    const merged = Mesh.MergeMeshes(ribbons, true, true, undefined, false, false);
    if (!merged) return null;
    merged.name = `${name}_catenaryWires`;
    merged.material = this.catenaryMat;
    merged.parent = parent;
    merged.isPickable = false;
    return merged;
  }

  async mountStreetscapeCorridor(
    corridorName: string,
    centerline: readonly CorridorCenterlineSample[],
    config: StreetscapeScatterConfig,
    opts?: {
      readonly parent?: TransformNode;
      readonly castShadows?: boolean;
      readonly allowSideSign?: -1 | 1;
      readonly groundY?: (x: number, z: number, fallbackY: number, archetypeId: StreetscapeArchetypeId) => number;
      readonly extraPlacements?: readonly {
        readonly archetypeId: StreetscapeArchetypeId;
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly yawRad: number;
        readonly scale?: number;
      }[];
    },
  ): Promise<StreetscapeCorridorMountResult> {
    const existing = this.streetscapeMounts.get(corridorName);
    if (existing) {
      existing.root.setEnabled(true);
      return existing;
    }

    const rawPlan = planTaiwaneseStreetscapeScatter(centerline, config);
    // Optional side filter (e.g., coastal viaduct inland side or Beat 4 harbor quay right-only side)
    let plan = rawPlan;
    if (opts?.allowSideSign !== undefined) {
      const keepSide = opts.allowSideSign;
      const filteredKept = rawPlan.keptCandidates.filter(
        (c) => !c.isObstacle || c.sideSign === undefined || c.sideSign === 0 || c.sideSign === keepSide,
      );
      const filteredSpans = rawPlan.catenarySpans.filter((sp) => sp.sideSign === keepSide);
      const buckets = new Map<StreetscapeArchetypeId, typeof filteredKept>();
      for (const c of filteredKept) {
        const list = buckets.get(c.archetypeId) ?? [];
        list.push(c);
        buckets.set(c.archetypeId, list);
      }
      const filteredBuffers: Partial<Record<StreetscapeArchetypeId, { readonly archetypeId: StreetscapeArchetypeId; readonly instanceCount: number; readonly matrixBuffer: Float32Array }>> = {};
      buckets.forEach((items, aid) => {
        const mb = new Float32Array(items.length * 16);
        items.forEach((it, idx) => {
          const cy = Math.cos(it.yawRad), sy = Math.sin(it.yawRad);
          const o = idx * 16;
          mb[o + 0] = cy * it.scaleX; mb[o + 2] = -sy * it.scaleX;
          mb[o + 5] = it.scaleY;
          mb[o + 8] = sy * it.scaleZ; mb[o + 10] = cy * it.scaleZ;
          mb[o + 12] = it.x; mb[o + 13] = it.y; mb[o + 14] = it.z; mb[o + 15] = 1;
        });
        filteredBuffers[aid] = { archetypeId: aid, instanceCount: items.length, matrixBuffer: mb };
      });
      plan = {
        ...rawPlan,
        keptCandidates: filteredKept,
        catenarySpans: filteredSpans,
        buffers: filteredBuffers,
      };
    }
    const summary = computeScatterSummary(plan);

    const root = new TransformNode(`m13_streetscape_${corridorName}`, this.scene);
    if (opts?.parent) root.parent = opts.parent;
    root.computeWorldMatrix(true);

    // Group needed archetypes by their source GLB file
    const byFile = new Map<string, StreetscapeArchetypeId[]>();
    const activeIds = new Set<StreetscapeArchetypeId>(
      Object.keys(plan.buffers) as StreetscapeArchetypeId[],
    );
    for (const ex of opts?.extraPlacements ?? []) activeIds.add(ex.archetypeId);

    for (const aid of activeIds) {
      const spec = TW_STREETSCAPE_CATALOG[aid];
      if (!spec) continue;
      const list = byFile.get(spec.glbFilename) ?? [];
      list.push(aid);
      byFile.set(spec.glbFilename, list);
    }

    const disposableInsts: { dispose: () => void }[] = [];
    let thinMeshCount = 0;

    for (const [glbFile, archIds] of byFile.entries()) {
      const key = `streetkit_${corridorName}_${glbFile}`;
      this.pending.add(key);
      try {
        const container = await this.glb.loadContainer(`assets/m13/${glbFile}`);
        this.pending.delete(key);
        const instantiated = container.instantiateModelsToScene(
          (n) => `${corridorName}_${n}`,
          false,
        );
        disposableInsts.push(instantiated);
        for (const rNode of instantiated.rootNodes) {
          rNode.parent = root;
          rNode.computeWorldMatrix(true);
        }

        // Disable all nodes initially; enable ONLY archetypes that have thin instances!
        const allNodes = instantiated.rootNodes.flatMap((r) => [
          r,
          ...(r instanceof TransformNode ? r.getChildTransformNodes(false) : []),
          ...(r instanceof TransformNode ? r.getChildMeshes(false) : []),
        ]);
        for (const n of allNodes) {
          if (n instanceof AbstractMesh && n.getTotalVertices() > 0) {
            n.setEnabled(false);
          }
        }

        const rootInv = root.getWorldMatrix().clone().invert();

        for (const aid of archIds) {
          const spec = TW_STREETSCAPE_CATALOG[aid];
          const bufObj = plan.buffers[aid];
          const extras = (opts?.extraPlacements ?? []).filter((e) => e.archetypeId === aid);
          const totalCount = (bufObj?.instanceCount ?? 0) + extras.length;
          if (totalCount === 0) continue;

          // Build combined column-major world-relative matrix buffer
          const combined = new Float32Array(totalCount * 16);
          if (bufObj) {
            combined.set(bufObj.matrixBuffer, 0);
            if (opts?.groundY) {
              for (let i = 0; i < bufObj.instanceCount; i++) {
                const o = i * 16;
                combined[o + 13] = opts.groundY(combined[o + 12]!, combined[o + 14]!, combined[o + 13]!, aid);
              }
            }
          }
          let cursor = bufObj?.instanceCount ?? 0;
          for (const ex of extras) {
            const sc = ex.scale ?? 1.0;
            const cy = Math.cos(ex.yawRad);
            const sy = Math.sin(ex.yawRad);
            const gy = opts?.groundY ? opts.groundY(ex.x, ex.z, ex.y, aid) : ex.y;
            const o = cursor * 16;
            combined[o + 0] = cy * sc;
            combined[o + 1] = 0;
            combined[o + 2] = -sy * sc;
            combined[o + 3] = 0;
            combined[o + 4] = 0;
            combined[o + 5] = sc;
            combined[o + 6] = 0;
            combined[o + 7] = 0;
            combined[o + 8] = sy * sc;
            combined[o + 9] = 0;
            combined[o + 10] = cy * sc;
            combined[o + 11] = 0;
            combined[o + 12] = ex.x;
            combined[o + 13] = gy;
            combined[o + 14] = ex.z;
            combined[o + 15] = 1;
            cursor++;
          }

          // Find matching archetype mesh subtree inside instantiated container
          const targetNode = allNodes.find(
            (n) => n.name === `${corridorName}_${spec.meshNodeName}` || n.name.endsWith(`_${spec.meshNodeName}`),
          );
          if (!targetNode) continue;

          const subMeshes: Mesh[] = [];
          if (targetNode instanceof Mesh && targetNode.getTotalVertices() > 0) {
            subMeshes.push(targetNode);
          }
          for (const cm of targetNode.getChildMeshes(false)) {
            if (cm instanceof Mesh && cm.getTotalVertices() > 0) subMeshes.push(cm);
          }

          const P_mat = new Matrix();
          // M13.4/M13.5: Diversify parked 125cc scooters across 4 commuter paint buckets AND
          // diversify 騎樓 shophouse facades across 4 authentic Taiwanese finishes (抿石子, 2-tone tile, concrete, warm brick)!
          // IMPORTANT: Never call makeGeometryUnique() on glTF meshes (shared bufferView byteOffset causes DataView RangeError!).
          // Cloning `m.clone()` BEFORE `thinInstanceSetBuffer()` creates independent Mesh instances with separate
          // `_thinInstanceDataStorage` while cleanly sharing the exact same GPU Geometry (zero crash + zero extra VRAM!).
          const isScooter = aid === "parked_scooter_125cc";
          const isQilouBay = aid === "qilou_arcade_bay_3d";
          const scooterPalette: readonly Color3[] = [
            Color3.FromHexString("#343A42"), // charcoal metallic
            Color3.FromHexString("#DFE4E8"), // pearl white
            Color3.FromHexString("#842430"), // burgundy red
            Color3.FromHexString("#223C5C"), // commuter navy
          ];
          const qilouPalette: readonly Color3[] = [
            Color3.FromHexString("#9EAAB8"), // 抿石子 washed-pebble cool slate grey
            Color3.FromHexString("#EFE2C8"), // 2-tone warm ivory ceramic tile
            Color3.FromHexString("#B8C6B8"), // weathered coastal sage-concrete plaster
            Color3.FromHexString("#D49678"), // warm Taiwanese terracotta / brick
          ];
          const rotJitter = new Matrix();
          const jitteredMats = new Float32Array(totalCount * 16);
          for (let i = 0; i < totalCount; i++) {
            Matrix.FromArrayToRef(combined, i * 16, P_mat);
            if (isScooter) {
              const h = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
              const frac = h - Math.floor(h);
              const yawJ = (frac - 0.5) * 0.42; // ±12°
              Matrix.RotationYToRef(yawJ, rotJitter);
              const tx = P_mat.m[12]!, ty = P_mat.m[13]!, tz = P_mat.m[14]!;
              P_mat.setTranslationFromFloats(0, 0, 0);
              rotJitter.multiplyToRef(P_mat, P_mat);
              P_mat.setTranslationFromFloats(tx, ty, tz);
            }
            P_mat.copyToArray(jitteredMats, i * 16);
          }

          for (const m of subMeshes) {
            m.setEnabled(true);
            m.computeWorldMatrix(true);
            const L = m.getWorldMatrix().multiply(rootInv);
            const Linv = L.clone().invert();
            const isScooterBody = isScooter && /mat_tw_scooter_body/i.test(m.material?.name ?? "");
            const isQilouTile = isQilouBay && /mat_tw_qilou_tile/i.test(m.material?.name ?? "");
            const activePalette = isScooterBody ? scooterPalette : isQilouTile ? qilouPalette : null;

            if (activePalette && totalCount > 1 && m.material instanceof PBRMaterial) {
              // M13.5b: Hardware GPU per-instance `color` buffer directly on single mesh `m` (ZERO mesh cloning,
              // 100% guaranteed all instances render with zero missing bucket-0 bays, and -6 draws!).
              // Isolate material clone + strip static COLOR_0 so Babylon 7's vertexColorMixing never sees
              // (VERTEXCOLOR && INSTANCESCOLOR && !INSTANCES) on shared glTF materials.
              const instMat = m.material.clone(`${corridorName}_${spec.id}_${m.name}_instColMat`);
              if (instMat) {
                m.material = instMat;
              }
              const thinBuf = new Float32Array(totalCount * 16);
              const colBuf = new Float32Array(totalCount * 4);
              const nPal = activePalette.length;
              for (let i = 0; i < totalCount; i++) {
                Matrix.FromArrayToRef(jitteredMats, i * 16, P_mat);
                L.multiply(P_mat).multiply(Linv).copyToArray(thinBuf, i * 16);
                const c = activePalette[i % nPal]!;
                colBuf[i * 4 + 0] = c.r;
                colBuf[i * 4 + 1] = c.g;
                colBuf[i * 4 + 2] = c.b;
                colBuf[i * 4 + 3] = 1.0;
              }
              m.removeVerticesData("color");
              m.thinInstanceSetBuffer("matrix", thinBuf, 16, true);
              m.thinInstanceSetBuffer("color", colBuf, 4, true);
              m.thinInstanceRefreshBoundingInfo(true);
              m.alwaysSelectAsActiveMesh = true;
              m.isPickable = false;
              m.checkCollisions = false;
              this.tuneEmbeddedPbrMaterials([m], 1.08);
              if (!spec.isGroundDecal && opts?.castShadows !== false) {
                registerShadowCasterV2(this.scene, m);
              }
              enableReceiveShadowsV2(m);
              thinMeshCount++;
              continue;
            }

            const thinBuf = new Float32Array(totalCount * 16);
            for (let i = 0; i < totalCount; i++) {
              Matrix.FromArrayToRef(jitteredMats, i * 16, P_mat);
              L.multiply(P_mat).multiply(Linv).copyToArray(thinBuf, i * 16);
            }
            m.thinInstanceSetBuffer("matrix", thinBuf, 16, true);
            m.thinInstanceRefreshBoundingInfo(true);
            m.alwaysSelectAsActiveMesh = true;
            m.isPickable = false;
            m.checkCollisions = false;
            this.tuneEmbeddedPbrMaterials([m], 1.08);
            if (!spec.isGroundDecal && opts?.castShadows !== false) {
              registerShadowCasterV2(this.scene, m);
            }
            enableReceiveShadowsV2(m);
            thinMeshCount++;
          }
        }
      } catch (err) {
        this.pending.delete(key);
        this.failed.set(key, String(err));
        console.warn(`[M13.3] Streetscape mount failed (${glbFile}):`, err);
      }
    }

    // Also link consecutive extra Taipower poles with sagging 3-conductor catenary power lines
    const extraPoles = (opts?.extraPlacements ?? []).filter((e) => e.archetypeId === "taipower_pole_transformer");
    const extraSpans: CatenaryWireSpanDescriptor[] = [];
    for (let i = 0; i + 1 < extraPoles.length; i++) {
      const a = extraPoles[i]!;
      const b = extraPoles[i + 1]!;
      const ay = (opts?.groundY ? opts.groundY(a.x, a.z, a.y, "taipower_pole_transformer") : a.y) + TAIPOWER_CATENARY_SPEC.crossarmAttachHeightM;
      const by = (opts?.groundY ? opts.groundY(b.x, b.z, b.y, "taipower_pole_transformer") : b.y) + TAIPOWER_CATENARY_SPEC.crossarmAttachHeightM;
      const spanLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (spanLen >= 8 && spanLen <= 65) {
        const sagMeters = Math.max(0.45, Math.min(1.4, spanLen * 0.024));
        extraSpans.push({
          spanIndex: plan.catenarySpans.length + extraSpans.length,
          sideSign: opts?.allowSideSign ?? -1,
          poleIndexA: i,
          poleIndexB: i + 1,
          anchorA: [a.x, ay, a.z],
          anchorB: [b.x, by, b.z],
          midControlPoint: [0.5 * (a.x + b.x), 0.5 * (ay + by) - sagMeters, 0.5 * (a.z + b.z)],
          spanLengthM: spanLen,
          sagMeters,
          conductorCount: TAIPOWER_CATENARY_SPEC.lateralCrossarmOffsetsM.length,
        });
      }
    }
    const allSpans = [...plan.catenarySpans, ...extraSpans];
    const catenaryMesh = this.buildMergedCatenaryMesh(corridorName, allSpans, root);
    boostAaEmissivesForBloom(this.scene);

    const mountRes: StreetscapeCorridorMountResult = {
      name: corridorName,
      root,
      plan,
      summary,
      catenaryMesh,
      thinMeshCount,
      dispose: () => {
        catenaryMesh?.dispose(false, false);
        for (const d of disposableInsts) d.dispose();
        root.dispose(false, false);
        this.streetscapeMounts.delete(corridorName);
      },
    };
    this.streetscapeMounts.set(corridorName, mountRes);
    return mountRes;
  }

  // -------------------------------------------------------------------------
  // 4. P0-C.2 — Multi-Species East-Taiwan Coastal Foliage ThinInstance Scatter
  //    (coastal banyan, screwpine/shrub cluster, coastal palm from m13_tw_streetkit_foliage.glb)
  // -------------------------------------------------------------------------
  async mountCoastalFoliageClusters(
    clusterName: string,
    placementsByNode: Readonly<
      Partial<
        Record<
          "sm_foliage_coastal_banyan" | "sm_foliage_screwpine_shrub" | "sm_foliage_coastal_palm" | "sm_foliage_silvergrass_clump",
          readonly { readonly x: number; readonly y: number; readonly z: number; readonly yawRad: number; readonly scale?: number }[]
        >
      >
    >,
    opts?: { readonly parent?: TransformNode; readonly castShadows?: boolean },
  ): Promise<TransformNode | null> {
    const existing = this.scene.getTransformNodeByName(`m13_foliage_${clusterName}`);
    if (existing) {
      existing.setEnabled(true);
      return existing;
    }
    const key = `foliage_cluster_${clusterName}`;
    this.pending.add(key);
    try {
      const container = await this.glb.loadContainer("assets/m13/m13_tw_streetkit_foliage.glb");
      this.pending.delete(key);
      const root = new TransformNode(`m13_foliage_${clusterName}`, this.scene);
      if (opts?.parent) root.parent = opts.parent;
      root.computeWorldMatrix(true);
      const instantiated = container.instantiateModelsToScene((n) => `${clusterName}_${n}`, false);
      for (const rn of instantiated.rootNodes) {
        rn.parent = root;
        rn.computeWorldMatrix(true);
      }
      const allNodes = instantiated.rootNodes.flatMap((r) => [
        r,
        ...(r instanceof TransformNode ? r.getChildTransformNodes(false) : []),
        ...(r instanceof TransformNode ? r.getChildMeshes(false) : []),
      ]);
      for (const n of allNodes) {
        if (n instanceof AbstractMesh && n.getTotalVertices() > 0) n.setEnabled(false);
      }
      const rootInv = root.getWorldMatrix().clone().invert();
      const P_mat = new Matrix();

      for (const [nodeName, list] of Object.entries(placementsByNode)) {
        if (!list || list.length === 0) continue;
        const targetNode = allNodes.find((n) => n.name === `${clusterName}_${nodeName}` || n.name.endsWith(`_${nodeName}`));
        if (!targetNode) continue;
        const subMeshes: Mesh[] = [];
        if (targetNode instanceof Mesh && targetNode.getTotalVertices() > 0) subMeshes.push(targetNode);
        for (const cm of targetNode.getChildMeshes(false)) {
          if (cm instanceof Mesh && cm.getTotalVertices() > 0) subMeshes.push(cm);
        }
        for (const m of subMeshes) {
          m.setEnabled(true);
          m.computeWorldMatrix(true);
          const L = m.getWorldMatrix().multiply(rootInv);
          const Linv = L.clone().invert();
          const thinBuf = new Float32Array(list.length * 16);
          for (let i = 0; i < list.length; i++) {
            const it = list[i]!;
            const sc = it.scale ?? 1.0;
            const cy = Math.cos(it.yawRad), sy = Math.sin(it.yawRad);
            Matrix.FromArrayToRef(
              [cy * sc, 0, -sy * sc, 0, 0, sc, 0, 0, sy * sc, 0, cy * sc, 0, it.x, it.y, it.z, 1],
              0,
              P_mat,
            );
            L.multiply(P_mat).multiply(Linv).copyToArray(thinBuf, i * 16);
          }
          m.thinInstanceSetBuffer("matrix", thinBuf, 16, true);
          m.thinInstanceRefreshBoundingInfo(false);
          m.isPickable = false;
          m.checkCollisions = false;
          this.tuneEmbeddedPbrMaterials([m], 1.06);
          if (opts?.castShadows !== false) registerShadowCasterV2(this.scene, m);
          enableReceiveShadowsV2(m);
        }
      }
      return root;
    } catch (err) {
      this.pending.delete(key);
      this.failed.set(key, String(err));
      console.warn(`[M13.5] Coastal foliage cluster mount failed (${clusterName}):`, err);
      return null;
    }
  }

  async waitAll(timeoutMs = 25000): Promise<{ pending: string[]; failed: string[] }> {
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs && this.pending.size > 0) {
      await new Promise((r) => setTimeout(r, 60));
    }
    return {
      pending: [...this.pending],
      failed: [...this.failed.keys()],
    };
  }

  getAudit() {
    const fleet: Record<string, { loaded: boolean; activeLod: number; vertexCount: number }> = {};
    for (const [tier, b] of this.fleetBindings.entries()) {
      fleet[tier] = {
        loaded: true,
        activeLod: b.activeLod,
        vertexCount: b.handle.vertexCount,
      };
    }
    const streetscapes: Record<string, StreetscapeScatterSummary & { thinMeshCount: number }> = {};
    for (const [k, s] of this.streetscapeMounts.entries()) {
      streetscapes[k] = {
        ...s.summary,
        thinMeshCount: s.thinMeshCount,
      };
    }
    return {
      heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
      heroCabLoaded: Boolean(this.heroCabHandle),
      heroCabMatchedPivots: [...this.heroCabPivots.keys()],
      heroCabMissingPivots: HERO_CAB_REQUIRED_PIVOTS.filter((p) => !this.heroCabPivots.has(p)),
      heroFleet: fleet,
      streetscapes,
      pending: [...this.pending],
      failed: Object.fromEntries(this.failed.entries()),
    };
  }
}
