/**
 * Reproducible glTF 2.0 binary (.glb) asset generator for Phase-0 proof-of-life props.
 *
 * Produces spec-compliant glTF 2.0 binary .glb files with:
 *   - Beveled / corrugated 3D geometry (non-degenerate outward-facing CCW triangles)
 *   - Unit-length vertex normals and planar UVs (TEXCOORD_0)
 *   - Multi-primitive metallic-roughness PBR materials
 *
 * Outputs:
 *   - public/models/taiwan-freight-container.glb  (20-ft ISO freight container for depot yards)
 *   - public/models/taiwan-kilometre-post.glb     (Beveled 台11線 highway kilometre post)
 *
 * Usage: node scripts/generate-p0-glb.mjs
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = resolve(ROOT, "public/models");
mkdirSync(OUT_DIR, { recursive: true });

class PrimBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.indices = [];
  }

  /** Add a quad (a,b,c,d) wound counter-clockwise as viewed from outside (matching outward normal). */
  addQuad(a, b, c, d, uvScale = 1) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    const uLen = Math.hypot(ux, uy, uz) * uvScale;
    const vLen = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) * uvScale;

    const base = this.positions.length / 3;
    const pts = [a, b, c, d];
    const uv = [[0, 0], [uLen, 0], [uLen, vLen], [0, vLen]];
    for (let i = 0; i < 4; i++) {
      this.positions.push(pts[i][0], pts[i][1], pts[i][2]);
      this.normals.push(nx, ny, nz);
      this.uvs.push(uv[i][0], uv[i][1]);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Add a standard axis-aligned box centered at (cx, cy, cz) with size (w, h, d). */
  addBox(cx, cy, cz, w, h, d, uvScale = 0.5) {
    const hx = w / 2, hy = h / 2, hz = d / 2;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    // +Z front
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], uvScale);
    // -Z back
    this.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], uvScale);
    // +X right
    this.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], uvScale);
    // -X left
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], uvScale);
    // +Y top
    this.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], uvScale);
    // -Y bottom
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], uvScale);
  }

  /**
   * Add a beveled/chamfered vertical prism (octagonal chamfered rectangle cross-section)
   * with optional top taper — gives clean specular edge highlights instead of razor boxes.
   */
  addBeveledPrism(cx, y0, y1, cz, w0, d0, w1, d1, bevel) {
    const ring = (y, w, d, b) => {
      const hx = w / 2, hz = d / 2;
      const bb = Math.min(b, hx * 0.45, hz * 0.45);
      // 8 vertices ordered CCW when viewed from +Y (glTF RH: +X right, +Z towards viewer)
      return [
        [cx - hx + bb, y, cz + hz],
        [cx + hx - bb, y, cz + hz],
        [cx + hx, y, cz + hz - bb],
        [cx + hx, y, cz - hz + bb],
        [cx + hx - bb, y, cz - hz],
        [cx - hx + bb, y, cz - hz],
        [cx - hx, y, cz - hz + bb],
        [cx - hx, y, cz + hz - bb],
      ];
    };
    const bot = ring(y0, w0, d0, bevel);
    const top = ring(y1, w1, d1, bevel);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      this.addQuad(bot[i], bot[j], top[j], top[i], 1.0);
    }
    // Top cap fan (CCW from +Y)
    this.addQuad(top[0], top[1], top[2], top[7], 1.0);
    this.addQuad(top[7], top[2], top[3], top[6], 1.0);
    this.addQuad(top[6], top[3], top[4], top[5], 1.0);
    // Bottom cap fan (CW from +Y = outward -Y)
    this.addQuad(bot[0], bot[7], bot[2], bot[1], 1.0);
    this.addQuad(bot[7], bot[6], bot[3], bot[2], 1.0);
    this.addQuad(bot[6], bot[5], bot[4], bot[3], 1.0);
  }
}

/** Pack an array of `{ builder, materialIndex }` primitives + glTF materials into a valid GLB Buffer. */
function buildGlb(name, materials, primEntries) {
  const bufferChunks = [];
  const bufferViews = [];
  const accessors = [];
  const primitives = [];
  let byteOffset = 0;

  const pushView = (typedArray, target) => {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (raw.length % 4)) % 4;
    const padded = pad ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw;
    const viewIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: raw.length,
      ...(target ? { target } : {}),
    });
    bufferChunks.push(padded);
    byteOffset += padded.length;
    return viewIndex;
  };

  for (const { builder, materialIndex } of primEntries) {
    const pos = new Float32Array(builder.positions);
    const nrm = new Float32Array(builder.normals);
    const uv = new Float32Array(builder.uvs);
    const idx = new Uint16Array(builder.indices);

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (pos[i + k] < min[k]) min[k] = pos[i + k];
        if (pos[i + k] > max[k]) max[k] = pos[i + k];
      }
    }

    const posView = pushView(pos, 34962); // ARRAY_BUFFER
    const nrmView = pushView(nrm, 34962);
    const uvView = pushView(uv, 34962);
    const idxView = pushView(idx, 34963); // ELEMENT_ARRAY_BUFFER

    const posAcc = accessors.length;
    accessors.push({ bufferView: posView, componentType: 5126, count: pos.length / 3, type: "VEC3", min, max });
    const nrmAcc = accessors.length;
    accessors.push({ bufferView: nrmView, componentType: 5126, count: nrm.length / 3, type: "VEC3" });
    const uvAcc = accessors.length;
    accessors.push({ bufferView: uvView, componentType: 5126, count: uv.length / 2, type: "VEC2" });
    const idxAcc = accessors.length;
    accessors.push({ bufferView: idxView, componentType: 5123, count: idx.length, type: "SCALAR" });

    primitives.push({
      attributes: { POSITION: posAcc, NORMAL: nrmAcc, TEXCOORD_0: uvAcc },
      indices: idxAcc,
      material: materialIndex,
    });
  }

  const binBuffer = Buffer.concat(bufferChunks);
  const gltf = {
    asset: { version: "2.0", generator: "taiwan-truck-simulator-p0-glb-builder" },
    scene: 0,
    scenes: [{ name: `${name}_scene`, nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [{ name: `${name}_mesh`, primitives }],
    materials,
    buffers: [{ byteLength: binBuffer.length }],
    bufferViews,
    accessors,
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), "utf8");
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const binPad = (4 - (binBuffer.length % 4)) % 4;
  const binFinal = binPad ? Buffer.concat([binBuffer, Buffer.alloc(binPad, 0x00)]) : binBuffer;

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binFinal.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);          // version 2
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // "JSON"

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binFinal.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // "BIN\0"

  return Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binFinal]);
}

// ---------------------------------------------------------------------------
// Asset 1: 20-ft Corrugated Taiwan Coastal Freight Container
// Dimensions: 2.44 m wide (X) x 2.59 m tall (Y, base at y=0) x 6.06 m long (Z)
// ---------------------------------------------------------------------------
function generateFreightContainer() {
  const hull = new PrimBuilder();
  const steel = new PrimBuilder();
  const hardware = new PrimBuilder();
  const accent = new PrimBuilder();

  // Main beveled container body core
  hull.addBeveledPrism(0, 0.14, 2.48, 0, 2.34, 5.94, 2.34, 5.94, 0.04);

  // Corrugated steel side ribs along both sides (14 ribs per side)
  for (let i = 0; i < 14; i++) {
    const z = -2.55 + i * (5.10 / 13);
    hull.addBox(-1.19, 1.31, z, 0.08, 2.16, 0.16, 1);
    hull.addBox(1.19, 1.31, z, 0.08, 2.16, 0.16, 1);
  }
  // Corrugated roof ribs (10 ribs across top)
  for (let i = 0; i < 10; i++) {
    const z = -2.45 + i * (4.90 / 9);
    hull.addBox(0, 2.53, z, 2.18, 0.08, 0.22, 1);
  }
  // Front wall ribs (4 ribs)
  for (let i = 0; i < 4; i++) {
    const x = -0.78 + i * 0.52;
    hull.addBox(x, 1.31, -2.99, 0.18, 2.14, 0.07, 1);
  }

  // Heavy structural frame rails & ISO corner posts + corner castings
  for (const sx of [-1.14, 1.14]) {
    steel.addBox(sx, 0.08, 0, 0.16, 0.16, 6.06, 1); // bottom side rails
    steel.addBox(sx, 2.51, 0, 0.16, 0.16, 6.06, 1); // top side rails
    for (const sz of [-2.95, 2.95]) {
      steel.addBox(sx, 1.295, sz, 0.18, 2.59, 0.18, 1); // corner posts
      // ISO corner twist-lock castings (protruding dark steel blocks)
      steel.addBox(sx * 1.01, 0.09, sz * 1.005, 0.22, 0.18, 0.22, 1);
      steel.addBox(sx * 1.01, 2.50, sz * 1.005, 0.22, 0.18, 0.22, 1);
    }
  }
  // End cross headers & bottom forklift pockets
  for (const sz of [-2.95, 2.95]) {
    steel.addBox(0, 0.08, sz, 2.44, 0.16, 0.16, 1);
    steel.addBox(0, 2.51, sz, 2.44, 0.16, 0.16, 1);
  }
  for (const pz of [-0.95, 0.95]) {
    steel.addBox(0, 0.09, pz, 2.46, 0.12, 0.36, 1);
  }

  // Rear double doors (+Z face): vertical galvanized locking bars & handles
  for (const lx of [-0.62, -0.24, 0.24, 0.62]) {
    hardware.addBox(lx, 1.30, 3.03, 0.045, 2.26, 0.045, 1);
    hardware.addBox(lx, 0.92, 3.06, 0.18, 0.05, 0.04, 1); // cam handle
    hardware.addBox(lx, 2.34, 3.03, 0.08, 0.10, 0.06, 1); // top cam keeper
    hardware.addBox(lx, 0.24, 3.03, 0.08, 0.10, 0.06, 1); // bottom cam keeper
  }

  // White/cream Taiwan fleet stripe band along both sides
  accent.addBox(-1.235, 1.56, 0, 0.015, 0.34, 5.20, 1);
  accent.addBox(1.235, 1.56, 0, 0.015, 0.34, 5.20, 1);

  const materials = [
    {
      name: "ContainerTealPaint",
      pbrMetallicRoughness: {
        baseColorFactor: [0.06, 0.36, 0.28, 1.0], // classic Taiwan Evergreen-inspired jade-teal
        metallicFactor: 0.22,
        roughnessFactor: 0.48,
      },
    },
    {
      name: "ContainerSteelFrame",
      pbrMetallicRoughness: {
        baseColorFactor: [0.16, 0.19, 0.21, 1.0],
        metallicFactor: 0.65,
        roughnessFactor: 0.44,
      },
    },
    {
      name: "ContainerGalvanizedHardware",
      pbrMetallicRoughness: {
        baseColorFactor: [0.76, 0.79, 0.81, 1.0],
        metallicFactor: 0.82,
        roughnessFactor: 0.30,
      },
    },
    {
      name: "ContainerStripeAccent",
      pbrMetallicRoughness: {
        baseColorFactor: [0.92, 0.91, 0.86, 1.0],
        metallicFactor: 0.05,
        roughnessFactor: 0.42,
      },
    },
  ];

  const glb = buildGlb("TaiwanFreightContainer", materials, [
    { builder: hull, materialIndex: 0 },
    { builder: steel, materialIndex: 1 },
    { builder: hardware, materialIndex: 2 },
    { builder: accent, materialIndex: 3 },
  ]);
  const outPath = resolve(OUT_DIR, "taiwan-freight-container.glb");
  writeFileSync(outPath, glb);
  console.log(`Generated ${outPath} (${glb.length} bytes)`);
}

// ---------------------------------------------------------------------------
// Asset 2: Beveled 台11線 Coastal Highway Kilometre Monument Post
// Dimensions: 0.82 m wide (X) x 1.72 m tall (Y, base at y=0) x 0.46 m deep (Z)
// ---------------------------------------------------------------------------
function generateKilometrePost() {
  const concrete = new PrimBuilder();
  const body = new PrimBuilder();
  const shield = new PrimBuilder();
  const reflector = new PrimBuilder();

  // Chamfered concrete plinth base
  concrete.addBeveledPrism(0, 0.0, 0.26, 0, 0.84, 0.48, 0.74, 0.40, 0.07);
  // Main beveled ceramic-white post shaft tapering subtly to the crown
  body.addBeveledPrism(0, 0.26, 1.54, 0, 0.62, 0.30, 0.56, 0.26, 0.06);
  // Chamfered capstone
  concrete.addBeveledPrism(0, 1.54, 1.72, 0, 0.64, 0.32, 0.48, 0.22, 0.07);

  // Provincial Highway blue route shield plates on both faces (front & back)
  shield.addBeveledPrism(0, 0.94, 1.38, 0.155, 0.44, 0.05, 0.42, 0.05, 0.015);
  shield.addBeveledPrism(0, 0.94, 1.38, -0.155, 0.44, 0.05, 0.42, 0.05, 0.015);

  // High-vis amber/red roadside safety reflector collar around mid-shaft
  reflector.addBeveledPrism(0, 0.56, 0.72, 0, 0.64, 0.32, 0.63, 0.31, 0.06);

  const materials = [
    {
      name: "KmPostConcrete",
      pbrMetallicRoughness: {
        baseColorFactor: [0.58, 0.58, 0.55, 1.0],
        metallicFactor: 0.02,
        roughnessFactor: 0.86,
      },
    },
    {
      name: "KmPostWhiteEnamel",
      pbrMetallicRoughness: {
        baseColorFactor: [0.91, 0.90, 0.87, 1.0],
        metallicFactor: 0.06,
        roughnessFactor: 0.38,
      },
    },
    {
      name: "KmPostHighwayBlueShield",
      pbrMetallicRoughness: {
        baseColorFactor: [0.05, 0.32, 0.62, 1.0], // Taiwan Provincial Highway blue
        metallicFactor: 0.15,
        roughnessFactor: 0.32,
      },
    },
    {
      name: "KmPostSafetyReflector",
      pbrMetallicRoughness: {
        baseColorFactor: [0.92, 0.42, 0.08, 1.0],
        metallicFactor: 0.1,
        roughnessFactor: 0.22,
      },
      emissiveFactor: [0.22, 0.09, 0.01],
    },
  ];

  const glb = buildGlb("TaiwanKilometrePost", materials, [
    { builder: concrete, materialIndex: 0 },
    { builder: body, materialIndex: 1 },
    { builder: shield, materialIndex: 2 },
    { builder: reflector, materialIndex: 3 },
  ]);
  const outPath = resolve(OUT_DIR, "taiwan-kilometre-post.glb");
  writeFileSync(outPath, glb);
  console.log(`Generated ${outPath} (${glb.length} bytes)`);
}

generateFreightContainer();
generateKilometrePost();
