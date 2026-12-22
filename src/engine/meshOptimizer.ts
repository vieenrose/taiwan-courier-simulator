import {
  Scene, Mesh, TransformNode, VertexBuffer, StandardMaterial, Color3, Material, MultiMaterial,
} from "@babylonjs/core";
import { MaterialRegistry } from "./materialRegistry";

export function getWorldSolidVertexMat(scene: Scene, doubleSided: boolean): StandardMaterial {
  const key = doubleSided ? "worldSolidVertexMat_ds" : "worldSolidVertexMat";
  return MaterialRegistry.forScene(scene).getOrCreate(key, () => {
    const m = new StandardMaterial(key, scene);
    m.diffuseColor = Color3.White();
    m.specularColor = new Color3(0.14, 0.14, 0.14);
    m.emissiveColor = new Color3(0.025, 0.025, 0.025);
    m.backFaceCulling = !doubleSided;
    return m;
  });
}

function getWorldEmissiveVertexMat(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("worldEmissiveVertexMat", () => {
    const m = new StandardMaterial("worldEmissiveVertexMat", scene);
    m.diffuseColor = Color3.White();
    m.emissiveColor = new Color3(0.12, 0.12, 0.12);
    m.specularColor = new Color3(0.1, 0.1, 0.1);
    return m;
  });
}

export function getSharedVertexColorPropMat(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("m_sharedVertexColorPropMat", () => {
    const m = new StandardMaterial("m_sharedVertexColorPropMat", scene);
    m.diffuseColor = Color3.White();
    m.emissiveColor = Color3.White();
    m.specularColor = Color3.Black();
    m.disableLighting = true;
    m.backFaceCulling = true;
    m.freeze();
    return m;
  });
}

export function bakeVertexColor(mesh: Mesh, color: Color3): void {
  const vCount = mesh.getTotalVertices();
  if (vCount <= 0) return;
  const colors = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    colors[i * 4] = color.r;
    colors[i * 4 + 1] = color.g;
    colors[i * 4 + 2] = color.b;
    colors[i * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false, 4);
  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
}

export function bakeHexToVertex(
  mesh: Mesh,
  hex: string,
  scene: Scene,
  emissive = false,
): void {
  const vCount = mesh.getTotalVertices();
  if (vCount <= 0) return;
  bakeVertexColor(mesh, Color3.FromHexString(hex));
  mesh.material = emissive ? getWorldEmissiveVertexMat(scene) : getWorldSolidVertexMat(scene, false);
}

/**
 * If a mesh uses an immutable, non-textured opaque StandardMaterial, bake its exact
 * diffuseColor into VertexBuffer.ColorKind and reassign it to ONE shared vertex-colored
 * material. Collapses ~90 solid materials into 1-2 materials and lets heterogeneous
 * static props merge into a single draw call per spatial cell with zero colour loss!
 */
export function bakeSolidColorToVertex(
  mesh: Mesh,
  scene: Scene,
  skipMaterials?: Set<Material>,
): boolean {
  const mat = mesh.material;
  if (!(mat instanceof StandardMaterial)) return false;
  if (skipMaterials?.has(mat)) return false;
  if (
    mat.diffuseTexture ||
    mat.bumpTexture ||
    mat.opacityTexture ||
    mat.emissiveTexture ||
    mat.specularTexture ||
    mat.reflectionTexture ||
    mat.disableLighting ||
    mat.alpha < 0.99
  ) {
    return false;
  }
  const vCount = mesh.getTotalVertices();
  if (vCount <= 0) return false;
  // Already has custom vertex colours on a shared vertex material
  if (mesh.isVerticesDataPresent(VertexBuffer.ColorKind) && mat.name.startsWith("worldSolidVertexMat")) {
    return true;
  }

  const c = mat.diffuseColor;
  const e = mat.emissiveColor;
  const eSum = e.r + e.g + e.b;
  const isBrightEmissive = eSum > 0.35;
  const r = Math.min(1, c.r + (isBrightEmissive ? e.r * 0.45 : e.r * 0.25));
  const g = Math.min(1, c.g + (isBrightEmissive ? e.g * 0.45 : e.g * 0.25));
  const b = Math.min(1, c.b + (isBrightEmissive ? e.b * 0.45 : e.b * 0.25));

  const colors = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    colors[i * 4] = r;
    colors[i * 4 + 1] = g;
    colors[i * 4 + 2] = b;
    colors[i * 4 + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false, 4);
  mesh.useVertexColors = true;
  mesh.material = isBrightEmissive
    ? getWorldEmissiveVertexMat(scene)
    : getWorldSolidVertexMat(scene, !mat.backFaceCulling);
  return true;
}

/**
 * Normalize optional vertex channels (UV / Color) across a group and merge into one draw call.
 */
function safeMergeGroup(meshes: Mesh[], name: string, receiveShadows: boolean): Mesh | null {
  if (meshes.length === 0) return null;
  if (meshes.length === 1) return meshes[0];

  const mat = meshes[0].material;
  const anyColor = meshes.some((m) => m.isVerticesDataPresent(VertexBuffer.ColorKind));
  const anyUv = meshes.some((m) => m.isVerticesDataPresent(VertexBuffer.UVKind));

  for (const m of meshes) {
    const vCount = m.getTotalVertices();
    if (vCount <= 0) continue;
    if (anyUv && !m.isVerticesDataPresent(VertexBuffer.UVKind)) {
      m.setVerticesData(VertexBuffer.UVKind, new Float32Array(vCount * 2));
    }
    if (anyColor && !m.isVerticesDataPresent(VertexBuffer.ColorKind)) {
      const col = new Float32Array(vCount * 4);
      col.fill(1);
      m.setVerticesData(VertexBuffer.ColorKind, col, false, 4);
    }
  }

  const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
  if (!merged) return null;
  merged.name = name;
  merged.material = mat;
  merged.receiveShadows = receiveShadows;
  merged.isPickable = false;
  if (anyColor) merged.useVertexColors = true;
  return merged;
}

/**
 * Merge static direct-child meshes of a TransformNode by shared material.
 * When `bakeSolidVertexColors` is true, non-textured opaque StandardMaterials are
 * vertex-colour baked first so a 30-part AI truck or cab interior collapses into 1-3 draws!
 */
export function mergeNodeChildrenByMaterial(
  parent: TransformNode,
  prefix: string,
  opts: {
    exclude?: Set<Mesh>;
    excludePattern?: RegExp;
    bakeSolidVertexColors?: boolean;
    skipBakeMaterials?: Set<Material>;
  } = {},
): Mesh[] {
  const scene = parent.getScene();
  const savedPos = parent.position.clone();
  const savedRot = parent.rotation.clone();
  const savedQuat = parent.rotationQuaternion ? parent.rotationQuaternion.clone() : null;
  const savedScale = parent.scaling.clone();
  const savedParent = parent.parent;
  const savedEnabled = parent.isEnabled(false);

  parent.parent = null;
  parent.position.set(0, 0, 0);
  parent.rotationQuaternion = null;
  parent.rotation.set(0, 0, 0);
  parent.scaling.set(1, 1, 1);
  parent.setEnabled(true);
  parent.computeWorldMatrix(true);

  const directMeshes = parent.getChildren(
    (node): node is Mesh =>
      node instanceof Mesh &&
      node.getTotalVertices() > 0 &&
      !node.isAnInstance &&
      !(node as unknown as { thinInstanceCount?: number }).thinInstanceCount &&
      node.material !== null &&
      !(opts.exclude?.has(node)) &&
      !(opts.excludePattern && opts.excludePattern.test(node.name)),
    true,
  );

  if (opts.bakeSolidVertexColors) {
    for (const m of directMeshes) {
      if (m.isVisible && m.isEnabled()) {
        bakeSolidColorToVertex(m, scene, opts.skipBakeMaterials);
      }
    }
  }

  const groups = new Map<string, Mesh[]>();
  for (const m of directMeshes) {
    if (!m.isVisible || !m.isEnabled()) continue;
    const mat = m.material!;
    const key = `${mat.uniqueId}|c:${m.isVerticesDataPresent(VertexBuffer.ColorKind) ? 1 : 0}`;
    const arr = groups.get(key) ?? [];
    arr.push(m);
    groups.set(key, arr);
  }

  const created: Mesh[] = [];
  let gi = 0;
  for (const [, list] of groups) {
    if (list.length < 2) {
      if (list.length === 1) created.push(list[0]);
      continue;
    }
    for (const m of list) {
      m.computeWorldMatrix(true);
      m.parent = null;
    }
    const merged = safeMergeGroup(list, `${prefix}_m${gi++}`, true);
    if (merged) {
      merged.parent = parent;
      created.push(merged);
    }
  }

  parent.parent = savedParent;
  parent.position.copyFrom(savedPos);
  if (savedQuat) parent.rotationQuaternion = savedQuat;
  else parent.rotation.copyFrom(savedRot);
  parent.scaling.copyFrom(savedScale);
  parent.setEnabled(savedEnabled);
  parent.computeWorldMatrix(true);

  return created;
}

export interface StaticWorldOptimizeResult {
  beforeMeshes: number;
  afterMeshes: number;
  mergedGroups: number;
  frozenCount: number;
  prunedMaterials: number;
}

/**
 * Partition static world meshes into `cellSize` m XZ spatial chunks, vertex-color bake
 * solid opaque StandardMaterials into one shared vertex material, merge by (cell, material),
 * freeze static world matrices, and prune orphaned materials.
 */
export function optimizeStaticWorldMeshes(
  scene: Scene,
  opts: {
    cellSize?: number;
    excludeMesh: (m: Mesh) => boolean;
    /** Optional predicate for unmerged/thin-instanced static meshes that should still vertex-bake solid StandardMaterials. */
    bakeAlso?: (m: Mesh) => boolean;
    skipFreeze?: (m: Mesh) => boolean;
    skipBakeMaterials?: Set<Material>;
  },
): StaticWorldOptimizeResult {
  const cellSize = opts.cellSize ?? 260;
  const beforeMeshes = scene.meshes.length;

  const candidates = scene.meshes.slice();
  const buckets = new Map<string, Mesh[]>();

  for (const raw of candidates) {
    if (!(raw instanceof Mesh)) continue;
    if (raw.isDisposed() || raw.isAnInstance) continue;
    if (raw.getTotalVertices() === 0 || !raw.material) continue;
    if (!raw.isVisible || !raw.isEnabled()) continue;

    if (opts.bakeAlso?.(raw)) {
      bakeSolidColorToVertex(raw, scene, opts.skipBakeMaterials);
    }

    if ((raw as unknown as { thinInstanceCount?: number }).thinInstanceCount) continue;
    if (opts.excludeMesh(raw)) continue;

    // Collapse opaque solid-colour StandardMaterials into 1 shared vertex-coloured material
    bakeSolidColorToVertex(raw, scene, opts.skipBakeMaterials);

    raw.computeWorldMatrix(true);
    const center = raw.getBoundingInfo().boundingBox.centerWorld;
    const cx = Math.floor(center.x / cellSize);
    const cz = Math.floor(center.z / cellSize);
    const mat = raw.material!;
    const hasCol = raw.isVerticesDataPresent(VertexBuffer.ColorKind) ? 1 : 0;
    const bfc = mat.backFaceCulling ? 1 : 0;
    const key = `${cx}_${cz}|mat:${mat.uniqueId}|col:${hasCol}|bfc:${bfc}`;
    const arr = buckets.get(key) ?? [];
    arr.push(raw);
    buckets.set(key, arr);
  }

  let mergedGroups = 0;
  for (const [key, list] of buckets) {
    if (list.length < 2) continue;
    for (const m of list) {
      m.computeWorldMatrix(true);
      const wm = m.getWorldMatrix().clone();
      m.parent = null;
      m.bakeTransformIntoVertices(wm);
      m.position.set(0, 0, 0);
      m.rotationQuaternion = null;
      m.rotation.set(0, 0, 0);
      m.scaling.set(1, 1, 1);
      m.computeWorldMatrix(true);
    }
    const cellTag = key.split("|")[0];
    const sampleName = list[0].name.replace(/[0-9_-]+$/, "").slice(0, 18) || "static";
    const merged = safeMergeGroup(list, `staticChunk_${cellTag}_${sampleName}_${mergedGroups}`, true);
    if (merged) {
      merged.computeWorldMatrix(true);
      merged.freezeWorldMatrix();
      mergedGroups++;
    }
  }

  let frozenCount = 0;
  for (const raw of scene.meshes) {
    if (!(raw instanceof Mesh)) continue;
    if (raw.isDisposed() || raw.isWorldMatrixFrozen) continue;
    if (opts.skipFreeze?.(raw)) continue;
    raw.computeWorldMatrix(true);
    const det = raw.getWorldMatrix().determinant();
    if (Math.abs(det) > 1e-6) {
      raw.freezeWorldMatrix();
      frozenCount++;
    }
  }

  const prunedMaterials = pruneUnusedMaterials(scene);

  return {
    beforeMeshes,
    afterMeshes: scene.meshes.length,
    mergedGroups,
    frozenCount,
    prunedMaterials,
  };
}

/** Dispose any materials in `scene.materials` that are no longer referenced by any live mesh. */
export function pruneUnusedMaterials(scene: Scene, keep?: Set<Material>): number {
  const used = new Set<Material>();
  if (keep) for (const m of keep) used.add(m);
  for (const mesh of scene.meshes) {
    if (mesh.isDisposed() || !mesh.material) continue;
    used.add(mesh.material);
    if (mesh.material instanceof MultiMaterial) {
      for (const sub of mesh.material.subMaterials) {
        if (sub) used.add(sub);
      }
    }
  }
  let pruned = 0;
  for (const mat of scene.materials.slice()) {
    if (used.has(mat)) continue;
    if (mat.name === "default material" || mat.name === "colorShader") continue;
    try {
      mat.dispose(false, false);
      pruned++;
    } catch {
      /* ignore already-disposed */
    }
  }
  return pruned;
}
