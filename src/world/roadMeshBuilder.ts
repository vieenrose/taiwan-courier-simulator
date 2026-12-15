import {
  Scene,
  Mesh,
  MeshBuilder,
  VertexData,
  StandardMaterial,
  PBRMaterial,
  DynamicTexture,
  Texture,
  Color3,
  Vector3,
  Matrix,
} from "@babylonjs/core";
import { IS_LOW, USE_PBR } from "../quality";
import { MaterialRegistry } from "../engine/materialRegistry";
import { SignAtlas } from "../engine/signAtlas";
import { resolveAssetUrl } from "../engine/assetManager";
import { worldRightFromYaw } from "../engine/coords";
import type { RoadEdge, RoadNode, RoadSample, RoadGraph } from "./roadGraph";
import type { EastTaiwanMapData } from "./eastTaiwanMap";
import type { TerrainField } from "./terrainField";

export type AsphaltVariant = "dashed" | "doubleYellow" | "town" | "plain";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shared weathered grey-charcoal Taiwan asphalt materials (4 variants, cached in MaterialRegistry).
 * Uses lifted mid-grey weathered aggregate (#4c5258) so ACES Filmic never crushes road surfaces black.
 */
export function getRoadAsphaltMaterial(
  scene: Scene,
  variant: AsphaltVariant,
): StandardMaterial | PBRMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate(`roadAsphalt:${variant}:${USE_PBR ? "pbr" : "std"}`, () => {
    const W = 512;
    const H = 512;
    const tex = new DynamicTexture(`roadAsphaltTex_${variant}`, { width: W, height: H }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const r = mulberry32(variant === "dashed" ? 101 : variant === "doubleYellow" ? 202 : variant === "town" ? 303 : 404);

    // Sun-faded subtropical Taiwanese highway asphalt base
    ctx.fillStyle = "#565c63";
    ctx.fillRect(0, 0, W, H);

    // Fine mineral aggregate speckle
    for (let i = 0; i < 6500; i++) {
      const x = r() * W;
      const y = r() * H;
      const v = 72 + Math.floor(r() * 44);
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Subtle wheel-track wear bands in both lanes (not on plain junction aprons)
    if (variant !== "plain") {
      for (const laneU of [0.27, 0.73]) {
        const cx = laneU * W;
        const g = ctx.createLinearGradient(cx - 56, 0, cx + 56, 0);
        g.addColorStop(0, "rgba(42,46,52,0)");
        g.addColorStop(0.32, "rgba(38,42,48,0.22)");
        g.addColorStop(0.5, "rgba(68,72,78,0.08)");
        g.addColorStop(0.68, "rgba(38,42,48,0.22)");
        g.addColorStop(1, "rgba(42,46,52,0)");
        ctx.fillStyle = g;
        ctx.fillRect(cx - 56, 0, 112, H);
      }

      // Crisp Taiwan white edge lines (left & right outer edges)
      ctx.fillStyle = "rgba(236, 240, 244, 0.92)";
      ctx.fillRect(W * 0.045, 0, 8, H);
      ctx.fillRect(W * 0.955 - 8, 0, 8, H);

      if (variant === "town") {
        // 機慢車道 (Taiwan slow/scooter lane) inner white edge stripes
        ctx.fillStyle = "rgba(232, 236, 240, 0.86)";
        ctx.fillRect(W * 0.175, 0, 6, H);
        ctx.fillRect(W * 0.825 - 6, 0, 6, H);
      }

      if (variant === "dashed") {
        // Yellow dashed passing centerline
        ctx.fillStyle = "#ebc142";
        const seg = H / 2;
        for (let y = 0; y < H; y += seg) {
          ctx.fillRect(W * 0.5 - 4, y + 36, 8, seg - 88);
        }
      } else if (variant === "doubleYellow" || variant === "town") {
        // Taiwan double solid yellow no-passing centerline (passes, bridges, tunnels, towns)
        ctx.fillStyle = "#ecc03a";
        ctx.fillRect(W * 0.5 - 10, 0, 6, H);
        ctx.fillRect(W * 0.5 + 4, 0, 6, H);
      }
    } else {
      // Subtle patched tarmac sheen on plain junction/driveway asphalt
      for (let i = 0; i < 16; i++) {
        ctx.fillStyle = r() > 0.5 ? "rgba(74,80,86,0.18)" : "rgba(96,102,108,0.14)";
        ctx.fillRect(r() * W, r() * H, 40 + r() * 90, 40 + r() * 90);
      }
    }

    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = IS_LOW ? 2 : 8;
    tex.update();

    if (USE_PBR) {
      const m = new PBRMaterial(`roadAsphaltPbr_${variant}`, scene);
      m.albedoTexture = tex;
      m.albedoColor = Color3.White();
      m.metallic = 0.0;
      m.roughness = 0.84;
      m.environmentIntensity = 0.58;
      return m;
    }

    const m = new StandardMaterial(`roadAsphaltStd_${variant}`, scene);
    m.diffuseTexture = tex;
    m.diffuseColor = Color3.White();
    m.specularColor = new Color3(0.08, 0.08, 0.09);
    m.emissiveColor = new Color3(0.04, 0.042, 0.045);
    return m;
  });
}

export function getShoulderMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("roadShoulderGravelMat", () => {
    const m = new StandardMaterial("roadShoulderGravelMat", scene);
    const t = new Texture(resolveAssetUrl("textures/generated/gravel-dirt.jpg"), scene, false, true);
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.uScale = 1.5;
    t.vScale = 4;
    t.anisotropicFilteringLevel = IS_LOW ? 2 : 4;
    m.diffuseTexture = t;
    m.diffuseColor = new Color3(0.76, 0.75, 0.70);
    m.specularColor = new Color3(0.05, 0.05, 0.05);
    return m;
  });
}

export function getGuardrailMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getSolid("guardrailSteel", "#b4bcc3", {
    specular: [0.35, 0.37, 0.40],
  });
}

export function getBridgeConcreteMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("bridgeConcreteMat", () => {
    const m = new StandardMaterial("bridgeConcreteMat", scene);
    const t = new Texture(resolveAssetUrl("textures/generated/concrete-seawall-seamless.jpg"), scene, false, true);
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.uScale = 2;
    t.vScale = 2;
    m.diffuseTexture = t;
    m.diffuseColor = new Color3(0.86, 0.87, 0.84);
    m.emissiveColor = new Color3(0.08, 0.085, 0.085); // keeps shaded west-facing tunnel portals crisp & legible
    m.specularColor = new Color3(0.08, 0.08, 0.08);
    return m;
  });
}

export function getBridgeArchRedMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getSolid("dongheBridgeRedArch", "#b83227", {
    specular: [0.25, 0.14, 0.14],
  });
}

export function getTunnelVaultMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("tunnelVaultMat", () => {
    const m = new StandardMaterial("tunnelVaultMat", scene);
    m.diffuseColor = Color3.FromHexString("#bfc4c6");
    m.emissiveColor = new Color3(0.14, 0.14, 0.13); // legible tunnel ceiling bounce
    m.specularColor = new Color3(0.08, 0.08, 0.08);
    m.backFaceCulling = false;
    return m;
  });
}

export function getTunnelDadoMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("tunnelDadoMat", () => {
    const m = new StandardMaterial("tunnelDadoMat", scene);
    m.diffuseColor = Color3.FromHexString("#70777d");
    m.emissiveColor = new Color3(0.07, 0.075, 0.08);
    m.specularColor = new Color3(0.12, 0.12, 0.12);
    m.backFaceCulling = false;
    return m;
  });
}

export function getTunnelLightMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getSolid("tunnelCeilingLight", "#fff5d8", {
    emissive: "#ffe49e",
    specular: [0, 0, 0],
  });
}

export function getRoadMarkingWhiteMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getSolid("roadMarkingWhite", "#ebeff2", {
    emissive: "#1a1c1e",
    specular: [0.05, 0.05, 0.05],
  });
}

export function getRoadMarkingYellowMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getSolid("roadMarkingYellow", "#e8be3c", {
    emissive: "#241d06",
    specular: [0.05, 0.05, 0.05],
  });
}

/** Determine asphalt marking variant for an edge. */
export function asphaltVariantForEdge(edge: RoadEdge): AsphaltVariant {
  if (edge.style === "town") return "town";
  if (edge.doubleYellow || edge.style === "mountain_pass" || edge.style === "bridge" || edge.style === "tunnel") {
    return "doubleYellow";
  }
  return "dashed";
}

/** Check whether a guardrail should be gapped at `(edge, s, sideSign)` for depots/fuel/junctions. */
export function isGuardrailGapped(
  map: EastTaiwanMapData,
  edge: RoadEdge,
  s: number,
  sideSign: 1 | -1,
): boolean {
  if (s < edge.trimStart + 18 || s > edge.length - edge.trimEnd - 18) return true;
  for (const d of map.depots) {
    if (d.edgeId === edge.id && d.sideSign === sideSign && Math.abs(s - d.edgeS) < 42) {
      return true;
    }
  }
  for (const fs of map.fuelStations) {
    if (fs.edgeId === edge.id && fs.sideSign === sideSign && Math.abs(s - fs.edgeS) < 28) {
      return true;
    }
  }
  return false;
}

/**
 * Extrude a continuous 3D road asphalt ribbon + shoulders + optional W-beam guardrails
 * for a contiguous slice `[sStart, sEnd]` of `edge`.
 */
export function buildRoadEdgeSlice(
  scene: Scene,
  map: EastTaiwanMapData,
  edge: RoadEdge,
  sStartRaw: number,
  sEndRaw: number,
  namePrefix: string,
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const sStart = Math.max(edge.trimStart, sStartRaw);
  const sEnd = Math.min(edge.length - edge.trimEnd, sEndRaw);
  if (sEnd - sStart < 1.5) return { meshes: [], shadowCasters: [] };

  const graph = map.graph;
  const stepM = edge.style === "mountain_pass" ? 5.0 : 6.0;
  const count = Math.max(2, Math.ceil((sEnd - sStart) / stepM));
  const sliceSamples: RoadSample[] = [];
  for (let i = 0; i <= count; i++) {
    const s = sStart + ((sEnd - sStart) * i) / count;
    sliceSamples.push(graph.sampleEdgeAtS(edge, s));
  }

  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const hw = edge.asphaltHalfWidth;
  const shW = edge.shoulderWidth;
  const variant = asphaltVariantForEdge(edge);

  // 1) Main Asphalt Ribbon (elevated +0.03 m above graded roadbed so terrain never clips through!)
  {
    const n = sliceSamples.length;
    const pos = new Float32Array(n * 2 * 3);
    const norm = new Float32Array(n * 2 * 3);
    const uv = new Float32Array(n * 2 * 2);
    const idx: number[] = [];

    for (let i = 0; i < n; i++) {
      const s = sliceSamples[i];
      const bankDy = Math.sin(s.bankAngle) * hw;
      // Left edge (index 2*i) and Right edge (index 2*i+1)
      const lx = s.x + s.lx * hw;
      const ly = s.y + 0.03 + bankDy;
      const lz = s.z + s.lz * hw;
      const rx = s.x + s.rx * hw;
      const ry = s.y + 0.03 - bankDy;
      const rz = s.z + s.rz * hw;

      const vL = i * 2;
      const vR = vL + 1;
      pos[vL * 3] = lx; pos[vL * 3 + 1] = ly; pos[vL * 3 + 2] = lz;
      pos[vR * 3] = rx; pos[vR * 3 + 1] = ry; pos[vR * 3 + 2] = rz;

      // Surface normal tilted gently with pitch & bank
      const nx = -s.tx * s.ty;
      const ny = Math.max(0.5, Math.sqrt(Math.max(0.01, 1 - s.ty * s.ty)));
      const nz = -s.tz * s.ty;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm[vL * 3] = nx / nl; norm[vL * 3 + 1] = ny / nl; norm[vL * 3 + 2] = nz / nl;
      norm[vR * 3] = nx / nl; norm[vR * 3 + 1] = ny / nl; norm[vR * 3 + 2] = nz / nl;

      const vCoord = s.s / 16.0;
      uv[vL * 2] = 0; uv[vL * 2 + 1] = vCoord;
      uv[vR * 2] = 1; uv[vR * 2 + 1] = vCoord;

      if (i < n - 1) {
        const aL = vL, aR = vR, bL = vL + 2, bR = vR + 2;
        // Babylon LH upward-facing CCW winding viewed from +Y: (aL, aR, bR) & (aL, bR, bL)
        idx.push(aL, aR, bR, aL, bR, bL);
      }
    }

    const roadMesh = new Mesh(`${namePrefix}_roadMesh`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.uvs = uv;
    vd.indices = idx;
    vd.applyToMesh(roadMesh, false);
    roadMesh.material = getRoadAsphaltMaterial(scene, variant);
    roadMesh.receiveShadows = true;
    roadMesh.isPickable = false;
    roadMesh.computeWorldMatrix(true);
    roadMesh.freezeWorldMatrix();
    meshes.push(roadMesh);
  }

  // 2) Paved/Gravel Road Shoulders (omitted on bridges & inside tunnels)
  if (edge.style !== "bridge" && edge.style !== "tunnel") {
    const n = sliceSamples.length;
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let vOff = 0;

    for (const side of [-1, 1] as const) {
      for (let i = 0; i < n; i++) {
        const s = sliceSamples[i];
        const nxDir = side === 1 ? s.lx : s.rx;
        const nzDir = side === 1 ? s.lz : s.rz;
        const bankDy = (side === 1 ? 1 : -1) * Math.sin(s.bankAngle) * hw;

        const ix = s.x + nxDir * (hw - 0.08);
        const iy = s.y + 0.015 + bankDy;
        const iz = s.z + nzDir * (hw - 0.08);

        const ox = s.x + nxDir * (hw + shW + 0.6);
        const oy = s.y - 0.34 + bankDy;
        const oz = s.z + nzDir * (hw + shW + 0.6);

        pos.push(ix, iy, iz, ox, oy, oz);
        norm.push(0, 1, 0, 0, 1, 0);
        const vCoord = s.s / 10;
        uv.push(0, vCoord, 1, vCoord);

        if (i < n - 1) {
          const a0 = vOff + i * 2;
          const a1 = a0 + 1;
          const b0 = a0 + 2;
          const b1 = a0 + 3;
          // Babylon LH upward-facing CCW winding
          if (side === 1) idx.push(a0, b1, a1, a0, b0, b1);
          else idx.push(a0, a1, b1, a0, b1, b0);
        }
      }
      vOff += n * 2;
    }

    const shMesh = new Mesh(`${namePrefix}_roadShoulder`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.uvs = uv;
    vd.indices = idx;
    vd.applyToMesh(shMesh, false);
    shMesh.material = getShoulderMaterial(scene);
    shMesh.receiveShadows = true;
    shMesh.isPickable = false;
    shMesh.computeWorldMatrix(true);
    shMesh.freezeWorldMatrix();
    meshes.push(shMesh);
  }

  // 3) Steel W-Beam Guardrails along coastal cliffs & mountain passes (gapped at depots & junctions!)
  const guardSides: (1 | -1)[] = [];
  if (edge.style === "coastal") {
    // Ocean side is edge LEFT (+1) since 台11線 runs North -> South
    guardSides.push(1);
  } else if (edge.style === "mountain_pass") {
    guardSides.push(1, -1);
  }

  if (guardSides.length > 0) {
    const railPos: number[] = [];
    const railNorm: number[] = [];
    const railIdx: number[] = [];
    let rv = 0;

    const addBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw: number) => {
      const m = Matrix.RotationY(yaw);
      const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
      const corners = [
        [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
        [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz],
      ];
      const base = rv;
      for (const c of corners) {
        const v = Vector3.TransformCoordinates(new Vector3(c[0], c[1], c[2]), m);
        railPos.push(cx + v.x, cy + v.y, cz + v.z);
        railNorm.push(0, 1, 0);
        rv++;
      }
      const faces = [
        [0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7],
        [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0],
      ];
      for (const f of faces) {
        railIdx.push(base + f[0], base + f[1], base + f[2], base + f[0], base + f[2], base + f[3]);
      }
    };

    for (const side of guardSides) {
      const latDist = hw + 0.65;
      let run: RoadSample[] = [];
      const flushRun = () => {
        if (run.length < 2) { run = []; return; }
        // Continuous top & bottom W-beam rail faces (double-sided ribbon with top cap)
        const base = rv;
        for (let i = 0; i < run.length; i++) {
          const s = run[i];
          const nx = side === 1 ? s.lx : s.rx;
          const nz = side === 1 ? s.lz : s.rz;
          const gx = s.x + nx * latDist;
          const gz = s.z + nz * latDist;
          const yBot = s.y + 0.42;
          const yTop = s.y + 0.78;
          // Inner face & outer face thickness 0.14 m
          railPos.push(
            gx - nx * 0.07, yBot, gz - nz * 0.07,
            gx - nx * 0.07, yTop, gz - nz * 0.07,
            gx + nx * 0.07, yTop, gz + nz * 0.07,
            gx + nx * 0.07, yBot, gz + nz * 0.07,
          );
          railNorm.push(
            -nx, 0, -nz,
            -nx, 0.5, -nz,
            nx, 0.5, nz,
            nx, 0, nz,
          );
          rv += 4;
          if (i < run.length - 1) {
            const a = base + i * 4;
            const b = a + 4;
            // Inner face, top face, outer face
            railIdx.push(a, a + 1, b + 1, a, b + 1, b);
            railIdx.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
            railIdx.push(a + 2, a + 3, b + 3, a + 2, b + 3, b + 2);
          }
          // Vertical support posts every ~10 m
          if (i % 2 === 0) {
            addBox(gx + nx * 0.08, s.y + 0.40, gz + nz * 0.08, 0.12, 0.85, 0.12, s.yaw);
          }
        }
        run = [];
      };

      for (const s of sliceSamples) {
        if (isGuardrailGapped(map, edge, s.s, side)) {
          flushRun();
        } else {
          run.push(s);
        }
      }
      flushRun();
    }

    if (railIdx.length > 0) {
      const gMesh = new Mesh(`${namePrefix}_guardrail`, scene);
      const vd = new VertexData();
      vd.positions = railPos;
      vd.normals = railNorm;
      vd.indices = railIdx;
      vd.applyToMesh(gMesh, false);
      gMesh.material = getGuardrailMaterial(scene);
      gMesh.receiveShadows = true;
      gMesh.isPickable = false;
      gMesh.computeWorldMatrix(true);
      gMesh.freezeWorldMatrix();
      meshes.push(gMesh);
    }
  }

  return { meshes, shadowCasters };
}

/**
 * Build a clean zero-z-fighting intersection apron, stop bars, gore hatch markings,
 * and Taiwan bilingual green cantilever direction signs for one junction node.
 */
export function buildJunctionBundle(
  scene: Scene,
  graph: RoadGraph,
  node: RoadNode,
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const connected = graph.getConnectedEdges(node.id);
  if (connected.length < 2) return { meshes: [], shadowCasters: [] };

  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const y = node.elevation + 0.03;

  // Collect exact boundary endpoints of all incoming trimmed road ribbons around the junction
  const ringPts: { x: number; z: number; angle: number }[] = [];
  for (const adj of connected) {
    const e = adj.edge;
    const isStart = adj.direction === 1;
    const trimS = isStart ? e.trimStart : e.length - e.trimEnd;
    const samp = graph.sampleEdgeAtS(e, trimS);
    const hw = e.asphaltHalfWidth;
    const p1x = samp.x + samp.lx * hw;
    const p1z = samp.z + samp.lz * hw;
    const p2x = samp.x + samp.rx * hw;
    const p2z = samp.z + samp.rz * hw;
    ringPts.push({ x: p1x, z: p1z, angle: Math.atan2(p1z - node.position.z, p1x - node.position.x) });
    ringPts.push({ x: p2x, z: p2z, angle: Math.atan2(p2z - node.position.z, p2x - node.position.x) });
  }

  // Sort CCW around node center and add smooth corner fillet points between wide angular gaps
  ringPts.sort((a, b) => a.angle - b.angle);
  const poly: { x: number; z: number }[] = [];
  const filletR = node.junctionRadius * 0.72;
  for (let i = 0; i < ringPts.length; i++) {
    const a = ringPts[i];
    const b = ringPts[(i + 1) % ringPts.length];
    poly.push({ x: a.x, z: a.z });
    let da = b.angle - a.angle;
    if (da < 0) da += Math.PI * 2;
    if (da > 0.72) {
      const midA = a.angle + da * 0.5;
      poly.push({
        x: node.position.x + Math.cos(midA) * filletR,
        z: node.position.z + Math.sin(midA) * filletR,
      });
    }
  }

  // Fan triangulation from junction center (exact coplanar elevation y, zero overlap with trimmed ribbons!)
  const pos: number[] = [node.position.x, y, node.position.z];
  const norm: number[] = [0, 1, 0];
  const uv: number[] = [0.5, 0.5];
  const idx: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    pos.push(p.x, y, p.z);
    norm.push(0, 1, 0);
    uv.push((p.x - node.position.x) / 14 + 0.5, (p.z - node.position.z) / 14 + 0.5);
  }
  for (let i = 0; i < poly.length; i++) {
    const a = 1 + i;
    const b = 1 + ((i + 1) % poly.length);
    // Babylon LH upward-facing CCW winding viewed from +Y: positive cross (ax*bz - az*bx > 0) -> (0, a, b)
    const ax = poly[i].x - node.position.x, az = poly[i].z - node.position.z;
    const bx = poly[(i + 1) % poly.length].x - node.position.x, bz = poly[(i + 1) % poly.length].z - node.position.z;
    if (ax * bz - az * bx > 0) idx.push(0, a, b);
    else idx.push(0, b, a);
  }

  const apron = new Mesh(`jctApron_${node.id}_roadMesh`, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = norm;
  vd.uvs = uv;
  vd.indices = idx;
  vd.applyToMesh(apron, false);
  apron.material = getRoadAsphaltMaterial(scene, "plain");
  apron.receiveShadows = true;
  apron.isPickable = false;
  apron.computeWorldMatrix(true);
  apron.freezeWorldMatrix();
  meshes.push(apron);

  // Crisp stop bars + Taiwan bilingual green cantilever direction signs on approaching branches
  const signAtlas = SignAtlas.forScene(scene);
  const metalBackMat = MaterialRegistry.forScene(scene).getSignBackMetal(USE_PBR);
  const poleMat = getGuardrailMaterial(scene);
  const whiteMarkMat = getRoadMarkingWhiteMaterial(scene);
  const yellowMarkMat = getRoadMarkingYellowMaterial(scene);

  for (let ci = 0; ci < connected.length; ci++) {
    const adj = connected[ci];
    const e = adj.edge;
    const isStart = adj.direction === 1;
    const trimS = isStart ? e.trimStart : e.length - e.trimEnd;
    const samp = graph.sampleEdgeAtS(e, trimS);
    // Approach direction pointing INTO the junction
    const inYaw = isStart ? Math.atan2(-samp.tx, -samp.tz) : samp.yaw;
    const inRight = worldRightFromYaw(inYaw);

    // Stop bar on right-hand approaching lane (raised +0.02 m cleanly above apron)
    const barW = e.laneWidth * 0.92;
    const bar = MeshBuilder.CreateBox(`jctStopBar_${node.id}_${ci}`, { width: barW, height: 0.02, depth: 0.55 }, scene);
    bar.position.set(
      samp.x + inRight.x * (e.laneWidth * 0.52),
      y + 0.018,
      samp.z + inRight.z * (e.laneWidth * 0.52),
    );
    bar.rotation.y = inYaw;
    bar.material = whiteMarkMat;
    bar.receiveShadows = true;
    bar.isPickable = false;
    bar.freezeWorldMatrix();
    meshes.push(bar);

    // Yellow gore hatch strip on mountain/connector branches
    if (e.routeCode === "台11甲" || e.routeCode === "台30線" || e.routeCode === "connector") {
      for (let g = 0; g < 3; g++) {
        const hatch = MeshBuilder.CreateBox(`jctGore_${node.id}_${ci}_${g}`, { width: 1.5, height: 0.02, depth: 0.28 }, scene);
        const shift = -2.2 - g * 1.3;
        hatch.position.set(
          samp.x + Math.sin(inYaw) * shift,
          y + 0.017,
          samp.z + Math.cos(inYaw) * shift,
        );
        hatch.rotation.y = inYaw + 0.45;
        hatch.material = yellowMarkMat;
        hatch.isPickable = false;
        hatch.freezeWorldMatrix();
        meshes.push(hatch);
      }
    }

    // Cantilever green Taiwan highway direction sign placed 26 m BEFORE the junction on driver's right!
    const signS = isStart ? Math.min(e.length - 5, trimS + 26) : Math.max(5, trimS - 26);
    const sSamp = graph.sampleEdgeAtS(e, signS);
    const sRight = worldRightFromYaw(inYaw);
    const poleX = sSamp.x + sRight.x * (e.asphaltHalfWidth + 1.8);
    const poleZ = sSamp.z + sRight.z * (e.asphaltHalfWidth + 1.8);
    const poleY = sSamp.y;

    // Determine other branch destinations for the direction sign
    const otherBranches = connected.filter((c) => c.edge.id !== e.id);
    const signLines: string[] = [];
    for (const ob of otherBranches.slice(0, 2)) {
      const destNode = graph.getNode(ob.toNode);
      const outSamp = graph.sampleEdgeAtS(
        ob.edge,
        ob.direction === 1 ? Math.min(ob.edge.length, 20) : Math.max(0, ob.edge.length - 20),
      );
      const outYaw = ob.direction === 1 ? outSamp.yaw : Math.atan2(-outSamp.tx, -outSamp.tz);
      let dYaw = outYaw - inYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const arrow = dYaw > 0.42 ? "→" : dYaw < -0.42 ? "←" : "↑";
      const routeTag = ob.edge.routeCode === "connector" ? "聯絡道" : ob.edge.routeCode;
      const destShort = (destNode?.nameZh ?? ob.edge.nameZh).replace(/路口$/, "");
      signLines.push(`${arrow} ${routeTag} ${destShort}`);
    }

    // Vertical galvanized pole + cantilever horizontal arm
    const pole = MeshBuilder.CreateCylinder(`jctPole_${node.id}_${ci}`, { diameter: 0.24, height: 6.4, tessellation: 8 }, scene);
    pole.position.set(poleX, poleY + 3.2, poleZ);
    pole.material = poleMat;
    pole.isPickable = false;
    pole.freezeWorldMatrix();
    meshes.push(pole);
    shadowCasters.push(pole);

    const arm = MeshBuilder.CreateBox(`jctArm_${node.id}_${ci}`, { width: 4.4, height: 0.2, depth: 0.2 }, scene);
    arm.position.set(poleX - sRight.x * 2.0, poleY + 6.1, poleZ - sRight.z * 2.0);
    arm.rotation.y = inYaw;
    arm.material = poleMat;
    arm.isPickable = false;
    arm.freezeWorldMatrix();
    meshes.push(arm);

    const boardX = poleX - sRight.x * 2.5;
    const boardZ = poleZ - sRight.z * 2.5;
    const boardY = poleY + 5.35;

    // Backing plate (galvanized light metal — never black!)
    const back = MeshBuilder.CreateBox(`jctSignBack_${node.id}_${ci}`, { width: 4.6, height: 1.75, depth: 0.08 }, scene);
    back.position.set(boardX, boardY, boardZ);
    back.rotation.y = inYaw;
    back.material = metalBackMat;
    back.isPickable = false;
    back.freezeWorldMatrix();
    meshes.push(back);
    shadowCasters.push(back);

    // Front sign face facing approaching drivers (-inFwd)
    const face = MeshBuilder.CreatePlane(`jctSignFace_${node.id}_${ci}`, { width: 4.5, height: 1.68 }, scene);
    face.position.set(
      boardX - Math.sin(inYaw) * 0.055,
      boardY,
      boardZ - Math.cos(inYaw) * 0.055,
    );
    face.rotation.y = inYaw;
    signAtlas.applyHighwaySign(face, signLines, `${node.nameZh} · ${node.nameEn.toUpperCase()}`);
    face.isPickable = false;
    face.freezeWorldMatrix();
    meshes.push(face);
  }

  return { meshes, shadowCasters };
}

/**
 * Build drivable bridge superstructure for `東河橋` (iconic twin red steel arches!)
 * and `秀姑巒溪橋` (concrete valley girder bridge):
 * deck slab, walkways, railings, tall piers grounded in riverbed, and abutments.
 */
export function buildBridgeBundle(
  scene: Scene,
  edge: RoadEdge,
  field: TerrainField,
  withRedArch: boolean,
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const samples = edge.samples;
  const n = samples.length;
  const deckHW = edge.asphaltHalfWidth + 1.25;
  const concMat = getBridgeConcreteMaterial(scene);
  const railMat = getGuardrailMaterial(scene);

  // 1) Extruded concrete bridge deck box-girder + raised pedestrian curbs
  {
    const pos: number[] = [];
    const norm: number[] = [];
    const idx: number[] = [];
    // Cross-section profile (localX, localY) around bridge underside & curbs (strictly below asphalt y=+0.03!)
    const prof: [number, number][] = [
      [-deckHW, 0.36],
      [-edge.asphaltHalfWidth, 0.36],
      [-edge.asphaltHalfWidth, -0.06],
      [edge.asphaltHalfWidth, -0.06],
      [edge.asphaltHalfWidth, 0.36],
      [deckHW, 0.36],
      [deckHW, -0.58],
      [deckHW - 1.1, -1.78],
      [-(deckHW - 1.1), -1.78],
      [-deckHW, -0.58],
    ];
    const P = prof.length;

    for (let i = 0; i < n; i++) {
      const s = samples[i];
      for (let p = 0; p < P; p++) {
        const [lx, ly] = prof[p];
        const wx = s.x + s.rx * lx;
        const wy = s.y + ly;
        const wz = s.z + s.rz * lx;
        pos.push(wx, wy, wz);
        norm.push(lx === 0 ? 0 : Math.sign(lx) * 0.4, ly >= 0 ? 0.9 : -0.9, 0);
      }
      if (i < n - 1) {
        const rowA = i * P;
        const rowB = (i + 1) * P;
        for (let p = 0; p < P; p++) {
          const pNext = (p + 1) % P;
          idx.push(rowA + p, rowB + p, rowB + pNext, rowA + p, rowB + pNext, rowA + pNext);
        }
      }
    }

    const deck = new Mesh(`bridgeDeck_${edge.id}`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.indices = idx;
    vd.applyToMesh(deck, false);
    deck.material = concMat;
    deck.receiveShadows = true;
    deck.isPickable = false;
    deck.freezeWorldMatrix();
    meshes.push(deck);
    shadowCasters.push(deck);
  }

  // 2) Continuous bridge steel handrails along both curbs
  {
    const railMeshes: Mesh[] = [];
    for (let i = 0; i < n - 1; i += 2) {
      const a = samples[i];
      const b = samples[Math.min(n - 1, i + 2)];
      const segLen = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const pitch = -Math.asin(Math.max(-0.99, Math.min(0.99, (b.y - a.y) / (segLen || 1))));
      const r = worldRightFromYaw(yaw);

      for (const side of [-1, 1]) {
        const lat = deckHW - 0.25;
        const rx = mx + r.x * lat * side;
        const rz = mz + r.z * lat * side;

        const topBar = MeshBuilder.CreateBox("brRail", { width: 0.14, height: 0.14, depth: segLen + 0.15 }, scene);
        topBar.position.set(rx, my + 1.18, rz);
        topBar.rotation.set(pitch, yaw, 0);
        topBar.material = railMat;
        railMeshes.push(topBar);

        const midBar = MeshBuilder.CreateBox("brMidRail", { width: 0.1, height: 0.1, depth: segLen + 0.15 }, scene);
        midBar.position.set(rx, my + 0.78, rz);
        midBar.rotation.set(pitch, yaw, 0);
        midBar.material = railMat;
        railMeshes.push(midBar);

        const post = MeshBuilder.CreateBox("brPost", { width: 0.14, height: 0.9, depth: 0.14 }, scene);
        post.position.set(a.x + a.rx * lat * side, a.y + 0.80, a.z + a.rz * lat * side);
        post.rotation.y = yaw;
        post.material = railMat;
        railMeshes.push(post);
      }
    }
    const mergedRails = Mesh.MergeMeshes(railMeshes, true, true, undefined, false, false);
    if (mergedRails) {
      mergedRails.name = `bridgeRails_${edge.id}`;
      mergedRails.material = railMat;
      mergedRails.receiveShadows = true;
      mergedRails.isPickable = false;
      mergedRails.freezeWorldMatrix();
      meshes.push(mergedRails);
    }
  }

  // 3) Reinforced concrete bridge piers & abutments grounded solidly into the river bed
  {
    const pierMeshes: Mesh[] = [];
    const numPiers = Math.max(3, Math.floor(edge.length / 46));
    for (let k = 0; k <= numPiers; k++) {
      const frac = k / numPiers;
      const s = samples[Math.min(n - 1, Math.round(frac * (n - 1)))];
      const groundY = Math.min(field.getTerrainHeight(s.x, s.z), -3);
      const topY = s.y - 1.85;
      const h = Math.max(6, topY - groundY + 4);
      const isAbutment = k === 0 || k === numPiers;

      if (isAbutment) {
        const abut = MeshBuilder.CreateBox("brAbutment", { width: deckHW * 2.35, height: h, depth: 7.5 }, scene);
        abut.position.set(s.x, topY - h * 0.5 + 1.5, s.z);
        abut.rotation.y = s.yaw;
        abut.material = concMat;
        pierMeshes.push(abut);
      } else {
        // Twin concrete pier columns + pier cap beam strictly below the concrete box-girder!
        const cap = MeshBuilder.CreateBox("brCap", { width: deckHW * 1.9, height: 1.35, depth: 2.5 }, scene);
        cap.position.set(s.x, topY - 0.55, s.z);
        cap.rotation.y = s.yaw;
        cap.material = concMat;
        pierMeshes.push(cap);

        for (const side of [-1, 1]) {
          const col = MeshBuilder.CreateCylinder("brPier", { diameter: 2.2, height: h, tessellation: 10 }, scene);
          col.position.set(
            s.x + s.rx * (deckHW * 0.52) * side,
            topY - h * 0.5,
            s.z + s.rz * (deckHW * 0.52) * side,
          );
          col.material = concMat;
          pierMeshes.push(col);
        }
      }
    }
    const mergedPiers = Mesh.MergeMeshes(pierMeshes, true, true, undefined, false, false);
    if (mergedPiers) {
      mergedPiers.name = `bridgePiers_${edge.id}`;
      mergedPiers.material = concMat;
      mergedPiers.receiveShadows = true;
      mergedPiers.isPickable = false;
      mergedPiers.freezeWorldMatrix();
      meshes.push(mergedPiers);
      shadowCasters.push(mergedPiers);
    }
  }

  // 4) Iconic 東河橋 twin red steel parabolic arch ribs + hangers + overhead struts!
  if (withRedArch) {
    const redMat = getBridgeArchRedMaterial(scene);
    const archParts: Mesh[] = [];
    const spanStart = Math.floor(n * 0.12);
    const spanEnd = Math.floor(n * 0.88);
    const spanCount = spanEnd - spanStart;
    const archRise = 17.5;

    for (let i = spanStart; i < spanEnd; i++) {
      const t0 = (i - spanStart) / spanCount;
      const t1 = (i + 1 - spanStart) / spanCount;
      const yOff0 = Math.sin(t0 * Math.PI) * archRise;
      const yOff1 = Math.sin(t1 * Math.PI) * archRise;
      const s0 = samples[i];
      const s1 = samples[i + 1];

      for (const side of [-1, 1]) {
        const lat = deckHW - 0.35;
        const p0 = new Vector3(s0.x + s0.rx * lat * side, s0.y + 0.4 + yOff0, s0.z + s0.rz * lat * side);
        const p1 = new Vector3(s1.x + s1.rx * lat * side, s1.y + 0.4 + yOff1, s1.z + s1.rz * lat * side);
        const seg = p1.subtract(p0);
        const len = seg.length();
        const mid = p0.add(p1).scale(0.5);
        const yaw = Math.atan2(seg.x, seg.z);
        const pitch = -Math.asin(Math.max(-0.99, Math.min(0.99, seg.y / (len || 1))));

        const rib = MeshBuilder.CreateBox("archRib", { width: 0.72, height: 0.92, depth: len + 0.25 }, scene);
        rib.position.copyFrom(mid);
        rib.rotation.set(pitch, yaw, 0);
        rib.material = redMat;
        archParts.push(rib);

        // Vertical hanger cables every 2 samples
        if ((i - spanStart) % 2 === 0 && yOff0 > 1.8) {
          const hanger = MeshBuilder.CreateCylinder("archHanger", { diameter: 0.14, height: yOff0, tessellation: 6 }, scene);
          hanger.position.set(p0.x, s0.y + 0.4 + yOff0 * 0.5, p0.z);
          hanger.material = redMat;
          archParts.push(hanger);
        }
      }

      // Overhead cross-bracing beams where arch clearance > 7.5 m (ample clearance for 4.6 m semi-trucks!)
      if ((i - spanStart) % 4 === 0 && yOff0 > 7.8) {
        const brace = MeshBuilder.CreateBox("archBrace", { width: (deckHW - 0.35) * 2, height: 0.55, depth: 0.55 }, scene);
        brace.position.set(s0.x, s0.y + 0.4 + yOff0, s0.z);
        brace.rotation.y = s0.yaw;
        brace.material = redMat;
        archParts.push(brace);
      }
    }

    const mergedArch = Mesh.MergeMeshes(archParts, true, true, undefined, false, false);
    if (mergedArch) {
      mergedArch.name = `dongheRedArch_${edge.id}`;
      mergedArch.material = redMat;
      mergedArch.receiveShadows = true;
      mergedArch.isPickable = false;
      mergedArch.freezeWorldMatrix();
      meshes.push(mergedArch);
      shadowCasters.push(mergedArch);
    }
  }

  return { meshes, shadowCasters };
}

/**
 * Build the complete 620 m drivable lighted mountain tunnel (`玉長隧道`):
 *  - Vaulted concrete interior tube (lower dado wall + bright arched ceiling + walkways)
 *  - Twin architectural concrete portals sealing the terrain cutout with ZERO clipping
 *  - Bilingual `玉長隧道 YUCHANG TUNNEL` & `限高 4.6m` clearance signage via `SignAtlas`
 *  - Emissive overhead ceiling lamps & wall reflector markers along the entire 620 m interior!
 */
export function buildTunnelBundle(
  scene: Scene,
  edge: RoadEdge,
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const meshes: Mesh[] = [];
  const shadowCasters: Mesh[] = [];
  const samples = edge.samples;
  const n = samples.length;
  const vaultMat = getTunnelVaultMaterial(scene);
  const dadoMat = getTunnelDadoMaterial(scene);
  const lightMat = getTunnelLightMaterial(scene);
  const concMat = getBridgeConcreteMaterial(scene);
  const yellowMat = getRoadMarkingYellowMaterial(scene);

  const innerHW = 5.4;
  const walkwayIn = edge.asphaltHalfWidth;
  const archR = innerHW;
  const springY = 2.4;

  // 1) Vaulted upper concrete ceiling shell (horseshoe arch from springY to crown 7.8 m)
  {
    const segs = 10;
    const pos: number[] = [];
    const norm: number[] = [];
    const idx: number[] = [];
    const ringPts: [number, number][] = [];
    for (let k = 0; k <= segs; k++) {
      const a = Math.PI - (k / segs) * Math.PI; // left (-innerHW) over crown to right (+innerHW)
      ringPts.push([Math.cos(a) * archR, springY + Math.sin(a) * 4.1]);
    }
    const P = ringPts.length;
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      for (let p = 0; p < P; p++) {
        const [lx, ly] = ringPts[p];
        pos.push(s.x + s.rx * lx, s.y + ly, s.z + s.rz * lx);
        // Inward-pointing normal toward tunnel center
        const nx = -lx;
        const ny = -(ly - springY);
        const nl = Math.hypot(nx, ny) || 1;
        norm.push((s.rx * nx) / nl, ny / nl, (s.rz * nx) / nl);
      }
      if (i < n - 1) {
        const a = i * P;
        const b = (i + 1) * P;
        for (let p = 0; p < P - 1; p++) {
          idx.push(a + p, a + p + 1, b + p + 1, a + p, b + p + 1, b + p);
        }
      }
    }
    const vault = new Mesh(`tunnelVault_${edge.id}`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.indices = idx;
    vd.applyToMesh(vault, false);
    vault.material = vaultMat;
    vault.receiveShadows = true;
    vault.isPickable = false;
    vault.freezeWorldMatrix();
    meshes.push(vault);
  }

  // 2) Lower tiled concrete dado walls + emergency walkways (both sides)
  {
    const pos: number[] = [];
    const norm: number[] = [];
    const idx: number[] = [];
    let vOff = 0;

    for (const side of [-1, 1] as const) {
      // Profile: road edge -> walkway curb -> inner wall bottom -> wall springline
      const prof: [number, number][] = [
        [side * walkwayIn, 0.0],
        [side * walkwayIn, 0.36],
        [side * innerHW, 0.36],
        [side * innerHW, springY + 0.05],
      ];
      const P = prof.length;
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        for (let p = 0; p < P; p++) {
          const [lx, ly] = prof[p];
          pos.push(s.x + s.rx * lx, s.y + ly, s.z + s.rz * lx);
          norm.push(-s.rx * side * 0.85, 0.45, -s.rz * side * 0.85);
        }
        if (i < n - 1) {
          const a = vOff + i * P;
          const b = vOff + (i + 1) * P;
          for (let p = 0; p < P - 1; p++) {
            if (side === 1) idx.push(a + p, b + p, b + p + 1, a + p, b + p + 1, a + p + 1);
            else idx.push(a + p, a + p + 1, b + p + 1, a + p, b + p + 1, b + p);
          }
        }
      }
      vOff += n * P;
    }

    const dado = new Mesh(`tunnelDado_${edge.id}`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.indices = idx;
    vd.applyToMesh(dado, false);
    dado.material = dadoMat;
    dado.receiveShadows = true;
    dado.isPickable = false;
    dado.freezeWorldMatrix();
    meshes.push(dado);
  }

  // 3) Emissive overhead ceiling lights (twin rows every 22 m) + yellow reflective wall markers
  {
    const lampParts: Mesh[] = [];
    const markerParts: Mesh[] = [];
    for (let s = 14; s < edge.length - 12; s += 22) {
      const idxS = Math.min(n - 1, Math.round((s / edge.length) * (n - 1)));
      const samp = samples[idxS];
      for (const side of [-1, 1]) {
        const lamp = MeshBuilder.CreateBox("tLamp", { width: 0.45, height: 0.16, depth: 3.4 }, scene);
        lamp.position.set(
          samp.x + samp.rx * 2.2 * side,
          samp.y + 5.75,
          samp.z + samp.rz * 2.2 * side,
        );
        lamp.rotation.y = samp.yaw;
        lamp.material = lightMat;
        lampParts.push(lamp);

        const marker = MeshBuilder.CreateBox("tMarker", { width: 0.12, height: 0.55, depth: 0.4 }, scene);
        marker.position.set(
          samp.x + samp.rx * (innerHW - 0.08) * side,
          samp.y + 1.15,
          samp.z + samp.rz * (innerHW - 0.08) * side,
        );
        marker.rotation.y = samp.yaw;
        marker.material = yellowMat;
        markerParts.push(marker);
      }
    }
    const mergedLamps = Mesh.MergeMeshes(lampParts, true, true, undefined, false, false);
    if (mergedLamps) {
      mergedLamps.name = `tunnelLights_${edge.id}`;
      mergedLamps.material = lightMat;
      mergedLamps.isPickable = false;
      mergedLamps.freezeWorldMatrix();
      meshes.push(mergedLamps);
    }
    const mergedMarkers = Mesh.MergeMeshes(markerParts, true, true, undefined, false, false);
    if (mergedMarkers) {
      mergedMarkers.name = `tunnelMarkers_${edge.id}`;
      mergedMarkers.material = yellowMat;
      mergedMarkers.isPickable = false;
      mergedMarkers.freezeWorldMatrix();
      meshes.push(mergedMarkers);
    }
  }

  // 4) Twin Architectural Concrete Portals (West & East) sealing terrain aperture cleanly + bilingual signage
  const signAtlas = SignAtlas.forScene(scene);
  const portalEndpoints = [
    { label: "west", samp: samples[0], outYaw: Math.atan2(-samples[0].tx, -samples[0].tz) },
    { label: "east", samp: samples[n - 1], outYaw: samples[n - 1].yaw },
  ];

  for (const ep of portalEndpoints) {
    const s = ep.samp;
    const outFwdX = Math.sin(ep.outYaw);
    const outFwdZ = Math.cos(ep.outYaw);
    const r = worldRightFromYaw(ep.outYaw);
    const portalParts: Mesh[] = [];

    // Left & right thick concrete portal piers + wing walls extending into mountain slope
    for (const side of [-1, 1]) {
      const pier = MeshBuilder.CreateBox("pPier", { width: 8.5, height: 18.0, depth: 11.0 }, scene);
      pier.position.set(
        s.x + r.x * (innerHW + 4.15) * side - outFwdX * 3.5,
        s.y + 8.0,
        s.z + r.z * (innerHW + 4.15) * side - outFwdZ * 3.5,
      );
      pier.rotation.y = ep.outYaw;
      pier.material = concMat;
      portalParts.push(pier);

      // Flared approach retaining wing wall
      const wing = MeshBuilder.CreateBox("pWing", { width: 1.8, height: 9.5, depth: 18.0 }, scene);
      wing.position.set(
        s.x + r.x * (innerHW + 3.2) * side + outFwdX * 9.5,
        s.y + 3.8,
        s.z + r.z * (innerHW + 3.2) * side + outFwdZ * 9.5,
      );
      wing.rotation.y = ep.outYaw + side * 0.24;
      wing.material = concMat;
      portalParts.push(wing);
    }

    // Heavy concrete portal lintel & tall parapet headwall sealing mountain hillside seamlessly above arch!
    const headwall = MeshBuilder.CreateBox("pHead", { width: (innerHW + 8.6) * 2, height: 12.0, depth: 14.0 }, scene);
    headwall.position.set(
      s.x - outFwdX * 4.5,
      s.y + 12.2,
      s.z - outFwdZ * 4.5,
    );
    headwall.rotation.y = ep.outYaw;
    headwall.material = concMat;
    portalParts.push(headwall);

    // Concrete collar sleeve extending 18 m INSIDE the portal so terrain cutout edges are 100% sealed!
    const collarRoof = MeshBuilder.CreateBox("pCollarRoof", { width: 22.0, height: 6.5, depth: 26.0 }, scene);
    collarRoof.position.set(s.x - outFwdX * 14.0, s.y + 9.8, s.z - outFwdZ * 14.0);
    collarRoof.rotation.y = ep.outYaw;
    collarRoof.material = concMat;
    portalParts.push(collarRoof);

    const mergedPortal = Mesh.MergeMeshes(portalParts, true, true, undefined, false, false);
    if (mergedPortal) {
      mergedPortal.name = `tunnelPortal_${ep.label}`;
      mergedPortal.material = concMat;
      mergedPortal.receiveShadows = true;
      mergedPortal.isPickable = false;
      mergedPortal.freezeWorldMatrix();
      meshes.push(mergedPortal);
      shadowCasters.push(mergedPortal);
    }

    // Bilingual Tunnel Portal Header Sign (`玉長隧道 YUCHANG TUNNEL · 620m`) mounted proudly on front of +2.5m headwall face!
    const signFace = MeshBuilder.CreatePlane(`tunnelSign_${ep.label}`, { width: 7.6, height: 1.85 }, scene);
    signFace.position.set(
      s.x + outFwdX * 2.68,
      s.y + 9.25,
      s.z + outFwdZ * 2.68,
    );
    // Plane front faces -Z in local space; rotate by ep.outYaw + PI so it faces +outFwd (approaching drivers!)
    signFace.rotation.y = ep.outYaw + Math.PI;
    signAtlas.applyHighwaySign(signFace, ["玉長隧道 620m"], "YUCHANG TUNNEL · 台30線");
    signFace.isPickable = false;
    signFace.freezeWorldMatrix();
    meshes.push(signFace);

    // Yellow-black Clearance Sign (`限高 4.6m`) centered just above the portal arch
    const clearSign = MeshBuilder.CreatePlane(`tunnelClear_${ep.label}`, { width: 3.0, height: 0.96 }, scene);
    clearSign.position.set(
      s.x + outFwdX * 2.72,
      s.y + 7.25,
      s.z + outFwdZ * 2.72,
    );
    clearSign.rotation.y = ep.outYaw + Math.PI;
    signAtlas.applyShopSign(clearSign, "限高 4.6m", "#f2c12e", "#111111");
    clearSign.isPickable = false;
    clearSign.freezeWorldMatrix();
    meshes.push(clearSign);
  }

  return { meshes, shadowCasters };
}

/**
 * Build the iconic offshore `三仙台` (Sanxiantai) 8-arch footbridge reaching from the
 * Chenggong coastal terrace across the Pacific surf to the rocky offshore islet!
 */
export function buildSanxiantaiBridge(
  scene: Scene,
  startX: number,
  z: number,
): { meshes: Mesh[]; shadowCasters: Mesh[] } {
  const concMat = getBridgeConcreteMaterial(scene);
  const parts: Mesh[] = [];
  const numArches = 8;
  const spanPerArch = 21.5;

  for (let a = 0; a < numArches; a++) {
    const x0 = startX + a * spanPerArch;
    const x1 = x0 + spanPerArch;
    const archPeak = 5.2 + (a % 2) * 1.4;

    // Pier column
    const pier = MeshBuilder.CreateBox("sxtPier", { width: 1.8, height: 10, depth: 2.4 }, scene);
    pier.position.set(x0, 1.5, z);
    pier.material = concMat;
    parts.push(pier);

    // Stepped arch deck segments
    const steps = 6;
    for (let k = 0; k < steps; k++) {
      const t0 = k / steps;
      const t1 = (k + 1) / steps;
      const px0 = x0 + t0 * spanPerArch;
      const px1 = x0 + t1 * spanPerArch;
      const py0 = 2.6 + Math.sin(t0 * Math.PI) * archPeak;
      const py1 = 2.6 + Math.sin(t1 * Math.PI) * archPeak;
      const len = Math.hypot(px1 - px0, py1 - py0);
      const tilt = Math.atan2(py1 - py0, px1 - px0);

      const seg = MeshBuilder.CreateBox("sxtArchSeg", { width: len + 0.3, height: 0.75, depth: 2.4 }, scene);
      seg.position.set((px0 + px1) * 0.5, (py0 + py1) * 0.5, z);
      seg.rotation.z = tilt;
      seg.material = concMat;
      parts.push(seg);
    }
    if (a === numArches - 1) {
      const endPier = MeshBuilder.CreateBox("sxtEndPier", { width: 1.8, height: 10, depth: 2.4 }, scene);
      endPier.position.set(x1, 1.5, z);
      endPier.material = concMat;
      parts.push(endPier);
    }
  }

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) return { meshes: [], shadowCasters: [] };
  merged.name = "landmark_sanxiantaiBridge";
  merged.material = concMat;
  merged.receiveShadows = true;
  merged.isPickable = false;
  merged.freezeWorldMatrix();
  return { meshes: [merged], shadowCasters: [merged] };
}
