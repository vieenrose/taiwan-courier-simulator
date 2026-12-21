/**
 * Temporary `馬太鞍溪橋` Flood-Barrier & Road-Closure Signage Prop (M2.2).
 *
 * Strictly lives in the scene prop layer — ZERO edits to any WP16.1–16.2 DTM or road-prism file!
 * Reuses `sharedCurbMat` / `trimMat` / 1 compact signage DynamicTexture so material cost stays minimal.
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
} from "@babylonjs/core";

export interface MataanBarrierProp {
  readonly root: TransformNode;
  readonly setVisible: (visible: boolean) => void;
  readonly placeAt: (x: number, y: number, z: number, yawRad: number) => void;
  readonly dispose: () => void;
}

function paintVtx(mesh: Mesh, hex: string): Mesh {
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

export function buildMataanBarrierProp(
  scene: Scene,
  sharedTrimMat: StandardMaterial,
): MataanBarrierProp {
  const root = new TransformNode("mataanWashoutBarrierRoot", scene);
  root.setEnabled(false);

  const parts: Mesh[] = [];
  // 5 alternating orange/white Jersey flood barriers spanning both lanes
  for (let i = -2; i <= 2; i++) {
    const seg = paintVtx(
      MeshBuilder.CreateBox(`mb_bar_${i}`, { width: 1.85, height: 0.92, depth: 0.56 }, scene),
      i % 2 === 0 ? "#EA580C" : "#F8FAFC",
    );
    seg.position.set(i * 1.98, 0.46, 0);
    parts.push(seg);

    // Reflective amber top stripe
    const strip = paintVtx(
      MeshBuilder.CreateBox(`mb_str_${i}`, { width: 1.72, height: 0.14, depth: 0.60 }, scene),
      "#FACC15",
    );
    strip.position.set(i * 1.98, 0.78, 0);
    parts.push(strip);
  }

  // Twin steel sign posts & flashing beacon domes
  for (const sx of [-2.4, 2.4] as const) {
    const post = paintVtx(
      MeshBuilder.CreateCylinder(`mb_post_${sx}`, { diameter: 0.12, height: 2.9, tessellation: 8 }, scene),
      "#475569",
    );
    post.position.set(sx, 1.45, -0.35);
    parts.push(post);

    const beacon = paintVtx(
      MeshBuilder.CreateSphere(`mb_beacon_${sx}`, { diameter: 0.28, segments: 8 }, scene),
      "#F59E0B",
    );
    beacon.position.set(sx, 3.0, -0.35);
    parts.push(beacon);
  }

  const barrierMesh = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (barrierMesh) {
    barrierMesh.name = "mataanBarrierBody";
    barrierMesh.material = sharedTrimMat;
    barrierMesh.parent = root;
    barrierMesh.receiveShadows = true;
  }

  // Crisp ZH-TW road-closure & 193縣道 detour signboard
  const signTex = new DynamicTexture("mataanSignTex", { width: 1024, height: 384 }, scene, false);
  const ctx = signTex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#DC2626";
  ctx.fillRect(0, 0, 1024, 384);
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 16;
  ctx.strokeRect(18, 18, 988, 348);
  ctx.fillStyle = "#FEF08A";
  ctx.font = "bold 74px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("⚠ 前方馬太鞍溪橋封閉", 512, 138);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 52px sans-serif";
  ctx.fillText("請改道 193縣道 / 光豐方向", 512, 232);
  ctx.font = "bold 36px monospace";
  ctx.fillText("SLA EMERGENCY GRACE  +07:00", 512, 308);
  signTex.update(false);

  const signMat = new StandardMaterial("mataanSignMat", scene);
  signMat.diffuseTexture = signTex;
  signMat.emissiveTexture = signTex;
  signMat.emissiveColor = new Color3(0.95, 0.95, 0.95);
  signMat.specularColor = new Color3(0, 0, 0);
  signMat.disableLighting = true;
  signMat.backFaceCulling = false;

  const signBoard = MeshBuilder.CreateBox("mataanDetourSignBoard", { width: 5.4, height: 2.02, depth: 0.12 }, scene);
  signBoard.position.set(0, 2.35, -0.35);
  // Flip UV upright cleanly for DynamicTexture
  const uvs = signBoard.getVerticesData("uv");
  const norm = signBoard.getVerticesData("normal");
  if (uvs && norm) {
    const out = new Float32Array(uvs.length);
    for (let i = 0; i < uvs.length / 2; i++) {
      const nz = norm[i * 3 + 2]!;
      out[i * 2] = nz < -0.5 ? uvs[i * 2]! : 1 - uvs[i * 2]!;
      out[i * 2 + 1] = 1 - uvs[i * 2 + 1]!;
    }
    signBoard.setVerticesData("uv", out);
  }
  signBoard.material = signMat;
  signBoard.parent = root;

  return {
    root,
    setVisible(v: boolean) {
      root.setEnabled(v);
    },
    placeAt(x: number, y: number, z: number, yawRad: number) {
      root.position.set(x, y, z);
      root.rotation.y = yawRad;
    },
    dispose() {
      root.dispose(false, true);
      signTex.dispose();
      signMat.dispose();
    },
  };
}
