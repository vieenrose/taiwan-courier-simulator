import {
  Scene, Mesh, TransformNode, VertexBuffer, Matrix,
} from "@babylonjs/core";

function hasSameVertexLayout(a: Mesh, b: Mesh): boolean {
  const aCol = a.isVerticesDataPresent(VertexBuffer.ColorKind);
  const bCol = b.isVerticesDataPresent(VertexBuffer.ColorKind);
  const aUv = a.isVerticesDataPresent(VertexBuffer.UVKind);
  const bUv = b.isVerticesDataPresent(VertexBuffer.UVKind);
  return aCol === bCol && aUv === bUv;
}

/**
 * Normalize a group of meshes so Babylon's Mesh.MergeMeshes never drops geometry
 * due to missing normals or UV channels, then merge into a single draw call.
 */
function safeMergeGroup(meshes: Mesh[], name: string, receiveShadows: boolean): Mesh | null {
  if (meshes.length === 0) return null;
  if (meshes.length === 1) return meshes[0];

  const mat = meshes[0].material;
  const anyColor = meshes.some((m) => m.isVerticesDataPresent(VertexBuffer.ColorKind));
  const anyUv = meshes.some((m) => m.isVerticesDataPresent(VertexBuffer.UVKind));

  // Ensure every mesh in the group has matching optional attributes (UV / Color)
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
 * Preserves the parent's local coordinate frame so animated parent nodes
 * (cabGroup visibility, bodyRollNode tilt, trailerRoot articulation, moving AI vehicles)
 * keep working identically while dropping draw calls by ~8-10x.
 */
export function mergeNodeChildrenByMaterial(
  parent: TransformNode,
  prefix: string,
  opts: { exclude?: Set<Mesh>; excludePattern?: RegExp } = {},
): Mesh[] {
  // Temporarily detach parent transform while baking child local transforms into vertices
  // so merged geometry sits cleanly in `parent`'s local space.
  const savedPos = parent.position.clone();
  const savedRot = parent.rotation.clone();
  const savedQuat = parent.rotationQuaternion ? parent.rotationQuaternion.clone() : null;
  const savedScale = parent.scaling.clone();
  const savedParent = parent.parent;
  const savedEnabled = parent.isEnabled();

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

  // Group by material uniqueId + alpha/visibility compatibility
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
    // Check compatibility and bake child transforms relative to parent (which is at identity)
    const compatible: Mesh[] = [list[0]];
    for (let i = 1; i < list.length; i++) {
      if (hasSameVertexLayout(list[0], list[i])) compatible.push(list[i]);
    }
    if (compatible.length < 2) {
      created.push(...list);
      continue;
    }
    for (const m of compatible) {
      m.computeWorldMatrix(true);
      m.parent = null;
    }
    const merged = safeMergeGroup(compatible, `${prefix}_m${gi++}`, true);
    if (merged) {
      merged.parent = parent;
      created.push(merged);
    }
  }

  // Restore parent transform & hierarchy
  parent.parent = savedParent;
  parent.position.copyFrom(savedPos);
  if (savedQuat) {
    parent.rotationQuaternion = savedQuat;
  } else {
    parent.rotation.copyFrom(savedRot);
  }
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
}

/**
 * Partition static world meshes into `cellSize` m XZ spatial chunks and merge
 * same-material meshes inside each chunk, then call `freezeWorldMatrix()` on
 * all static world meshes.
 *
 * Keeps spatial frustum culling AND distance-culled shadow casting super fast
 * while collapsing hundreds of individual depot/town/sign/landmark primitives
 * into a small set of clean draw calls.
 */
export function optimizeStaticWorldMeshes(
  scene: Scene,
  opts: {
    cellSize?: number;
    excludeMesh: (m: Mesh) => boolean;
    skipFreeze?: (m: Mesh) => boolean;
  },
): StaticWorldOptimizeResult {
  const cellSize = opts.cellSize ?? 160;
  const beforeMeshes = scene.meshes.length;

  // Snapshot current meshes before mutating scene.meshes via MergeMeshes
  const candidates = scene.meshes.slice();
  const buckets = new Map<string, Mesh[]>();

  for (const raw of candidates) {
    if (!(raw instanceof Mesh)) continue;
    if (raw.isDisposed() || raw.isAnInstance) continue;
    if (raw.getTotalVertices() === 0 || !raw.material) continue;
    if ((raw as unknown as { thinInstanceCount?: number }).thinInstanceCount) continue;
    if (!raw.isVisible || !raw.isEnabled()) continue;
    if (opts.excludeMesh(raw)) continue;

    raw.computeWorldMatrix(true);
    const center = raw.getBoundingInfo().boundingBox.centerWorld;
    const cx = Math.floor(center.x / cellSize);
    const cz = Math.floor(center.z / cellSize);
    const mat = raw.material;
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
    // Detach each mesh from its parent TransformNode while preserving its exact world matrix
    for (const m of list) {
      m.computeWorldMatrix(true);
      const wm = m.getWorldMatrix().clone();
      m.parent = null;
      const scale = m.scaling.clone();
      const pos = m.position.clone();
      const rotQ = m.rotationQuaternion ? m.rotationQuaternion.clone() : null;
      void scale; void pos; void rotQ;
      // Bake world matrix directly into vertices so rotation/scale/parenting never drifts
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

  // Freeze world matrices on all remaining static world meshes
  let frozenCount = 0;
  for (const raw of scene.meshes) {
    if (!(raw instanceof Mesh)) continue;
    if (raw.isDisposed() || raw.isWorldMatrixFrozen) continue;
    if (opts.skipFreeze?.(raw)) continue;
    raw.computeWorldMatrix(true);
    // Avoid freezing meshes with negative scale unless already baked
    const det = raw.getWorldMatrix().determinant();
    if (Math.abs(det) > 1e-6) {
      raw.freezeWorldMatrix();
      frozenCount++;
    }
  }

  void Matrix;
  return {
    beforeMeshes,
    afterMeshes: scene.meshes.length,
    mergedGroups,
    frozenCount,
  };
}
