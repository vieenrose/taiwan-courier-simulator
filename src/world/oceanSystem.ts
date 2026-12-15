import {
  Scene,
  Mesh,
  VertexData,
  ShaderMaterial,
  Effect,
  Vector3,
  Color3,
} from "@babylonjs/core";
import { SUN_POS } from "../sky";
import { IS_LOW } from "../quality";
import type { TerrainField } from "./terrainField";

const OCEAN_VERT = `
precision highp float;

attribute vec3 position;
attribute vec2 uv;
attribute vec2 uv2; // uv2.x = precomputed water depth (0 - terrainHeight)

uniform mat4 world;
uniform mat4 worldViewProjection;
uniform float uTime;

varying vec3 vWorldPos;
varying float vDepth;
varying float vWaveH;

void main() {
  vec4 wp = world * vec4(position, 1.0);
  float depth = uv2.x;
  // Gentle vertical ocean swell attenuated cleanly at the shoreline
  float swellMask = smoothstep(0.0, 6.0, depth);
  float w1 = sin(wp.z * 0.032 + wp.x * 0.018 + uTime * 1.15) * 0.16;
  float w2 = cos(wp.z * 0.061 - wp.x * 0.045 - uTime * 1.62) * 0.08;
  float h = (w1 + w2) * swellMask;
  wp.y += h;

  vWorldPos = wp.xyz;
  vDepth = depth;
  vWaveH = h;
  gl_Position = worldViewProjection * vec4(position.x, position.y + h, position.z, 1.0);
}
`;

const OCEAN_FRAG = `
precision highp float;

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogDensity;

varying vec3 vWorldPos;
varying float vDepth;
varying float vWaveH;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float waveHeight(vec2 p, float t) {
  // Multi-octave dual-scrolling ocean wave spectrum (zero square tile blocks!)
  float a = sin(dot(p, vec2(0.075, 0.042)) + t * 1.35) * 0.34;
  float b = sin(dot(p, vec2(-0.058, 0.095)) - t * 1.75) * 0.24;
  float c = vnoise(p * 0.055 + vec2(t * 0.38, -t * 0.24)) * 0.42;
  float d = vnoise(p * 0.145 + vec2(-t * 0.52, t * 0.41)) * 0.22;
  float e = vnoise(p * 0.36 + vec2(t * 0.72, t * 0.58)) * 0.09;
  return a + b + c + d + e;
}

void main() {
  // Discard dry inland vertices cleanly so ocean never pokes through sand/coast
  if (vDepth < -0.35) discard;

  vec2 p = vWorldPos.xz;
  vec3 V = normalize(uCameraPos - vWorldPos);
  float dist = length(uCameraPos - vWorldPos);

  // Analytical finite-difference normal from multi-octave scrolling waves
  float eps = mix(0.65, 2.2, clamp(dist / 1600.0, 0.0, 1.0));
  float h0 = waveHeight(p, uTime);
  float hx = waveHeight(p + vec2(eps, 0.0), uTime);
  float hz = waveHeight(p + vec2(0.0, eps), uTime);
  float normalScale = mix(0.55, 0.22, clamp(dist / 2200.0, 0.0, 1.0));
  vec3 N = normalize(vec3((h0 - hx) * normalScale / eps * 3.2, 1.0, (h0 - hz) * normalScale / eps * 3.2));

  vec3 L = normalize(uSunDir);

  // Depth-based Pacific color gradient: crystal turquoise shallows -> coastal teal -> deep Kuroshio cobalt
  float shallowT = smoothstep(0.0, 5.2, vDepth);
  float deepT = smoothstep(3.5, 19.0, vDepth);
  vec3 colShallow = vec3(0.16, 0.62, 0.64);
  vec3 colMid     = vec3(0.05, 0.36, 0.50);
  vec3 colDeep    = vec3(0.028, 0.155, 0.315);
  vec3 waterBody  = mix(colShallow, colMid, shallowT);
  waterBody       = mix(waterBody, colDeep, deepT);

  // Subsurface turquoise scatter on sunlit wave crests
  float sss = pow(max(0.0, dot(V, -L + N * 0.45)), 3.0) * smoothstep(-0.2, 0.2, vWaveH + 0.15);
  waterBody += vec3(0.06, 0.24, 0.22) * sss * (0.45 + 0.55 * (1.0 - deepT));

  // Schlick Fresnel sky reflection
  float ndv = max(dot(N, V), 0.0);
  float fresnel = 0.04 + 0.88 * pow(1.0 - ndv, 4.2);
  vec3 R = reflect(-V, N);
  float skyElev = clamp(R.y, 0.0, 1.0);
  vec3 skyHorizon = vec3(0.84, 0.82, 0.74);
  vec3 skyZenith  = vec3(0.24, 0.52, 0.78);
  vec3 skyRefl    = mix(skyHorizon, skyZenith, pow(skyElev, 0.55));

  vec3 col = mix(waterBody, skyRefl, fresnel * 0.78);

  // Golden sun specular glints + broad sheen path
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float specSharp = pow(ndh, 240.0) * 2.2;
  float specBroad = pow(ndh, 32.0) * 0.22;
  col += vec3(1.0, 0.90, 0.70) * (specSharp + specBroad);

  // Animated curling shoreline surf & organic foam near vDepth in [0..3.6 m]
  float shoreZone = 1.0 - smoothstep(0.0, 3.6, max(0.0, vDepth));
  if (shoreZone > 0.01) {
    float foamNoise = vnoise(p * 0.12 + vec2(-uTime * 0.45, uTime * 0.18));
    float foamFine  = vnoise(p * 0.38 - vec2(uTime * 0.6, uTime * 0.3));
    // Rhythmic rolling surf bands breaking toward beach
    float surfPhase = vDepth * 2.35 + uTime * 1.95 + foamNoise * 2.4;
    float surfCrest = smoothstep(0.55, 0.96, sin(surfPhase) * 0.5 + 0.5);
    float edgeWash  = 1.0 - smoothstep(0.0, 0.75, max(0.0, vDepth));
    float foamAmt   = clamp((surfCrest * shoreZone * (0.45 + 0.65 * foamFine) + edgeWash * 0.92), 0.0, 1.0);
    // Feather foam smoothly to 0 right at the beach edge so no hard polygon zigzag
    float beachFade = smoothstep(-0.32, 0.15, vDepth);
    vec3 foamColor  = vec3(0.92, 0.96, 0.97);
    col = mix(col, foamColor, foamAmt * beachFade * 0.88);
  }

  // Subtle open-ocean whitecap flecks on windy crests
  float capMask = smoothstep(0.92, 1.18, h0) * deepT * 0.25;
  col = mix(col, vec3(0.86, 0.92, 0.95), capMask);

  // Match Babylon EXP2 atmospheric fog cleanly into the Pacific horizon
  float fogF = exp(-pow(dist * uFogDensity, 2.0));
  col = mix(uFogColor, col, clamp(fogF, 0.0, 1.0));

  float alpha = smoothstep(-0.30, 0.38, vDepth);
  gl_FragColor = vec4(col, alpha);
}
`;

export interface OceanSystem {
  readonly mesh: Mesh;
  readonly riverMeshes: Mesh[];
  readonly material: ShaderMaterial;
  update(timeSec: number, cameraPos: Vector3): void;
}

/**
 * Build the custom GLSL ShaderMaterial Pacific Ocean (+ Donghe Estuary & Xiuguluan River).
 *
 * Completely eliminates the v6 512px repeating square water tiles:
 *  - 1 single ShaderMaterial & 1 Pacific mesh draw call
 *  - Dual scrolling multi-octave procedural waves + Fresnel sky reflection + sun sparkle
 *  - True depth-based cobalt -> turquoise gradient & animated shoreline surf foam!
 */
export function buildOceanSystem(scene: Scene, field: TerrainField): OceanSystem {
  if (!Effect.ShadersStore["taiwanOceanVertexShader"]) {
    Effect.ShadersStore["taiwanOceanVertexShader"] = OCEAN_VERT;
  }
  if (!Effect.ShadersStore["taiwanOceanFragmentShader"]) {
    Effect.ShadersStore["taiwanOceanFragmentShader"] = OCEAN_FRAG;
  }

  const mat = new ShaderMaterial(
    "taiwanPacificOceanShader",
    scene,
    { vertex: "taiwanOcean", fragment: "taiwanOcean" },
    {
      attributes: ["position", "uv", "uv2"],
      uniforms: ["world", "worldViewProjection", "uTime", "uCameraPos", "uSunDir", "uFogColor", "uFogDensity"],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = true;

  // Build Pacific ocean mesh covering East coast + Donghe river-mouth inlet (X in [720..5600], Z in [-5800..+5800])
  // Higher vertex density near the coastline for crisp shoreline depth & foam interpolation!
  const xCoords: number[] = [];
  for (let x = 720; x <= 1720; x += 25) xCoords.push(x);
  for (let x = 1800; x <= 2600; x += 100) xCoords.push(x);
  for (let x = 2900; x <= 5600; x += 300) xCoords.push(x);

  const zSteps = IS_LOW ? 140 : 210;
  const minZ = -5800;
  const maxZ = 5800;
  const cols = xCoords.length;
  const rows = zSteps + 1;

  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const uv2s = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    const z = minZ + (r / zSteps) * (maxZ - minZ);
    for (let c = 0; c < cols; c++) {
      const x = xCoords[c];
      const vi = r * cols + c;
      const terrainY = field.getTerrainHeight(x, z);
      const depth = -terrainY; // >0 in water, <0 on land
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = 0.0;
      positions[vi * 3 + 2] = z;
      uvs[vi * 2] = c / (cols - 1);
      uvs[vi * 2 + 1] = r / (rows - 1);
      uv2s[vi * 2] = depth;
      uv2s[vi * 2 + 1] = 0;
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = r * cols + c;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      // Omit triangles that are completely deep inland (all 4 corners dry > 3 m above sea)
      if (
        uv2s[i00 * 2] < -3.0 &&
        uv2s[i10 * 2] < -3.0 &&
        uv2s[i01 * 2] < -3.0 &&
        uv2s[i11 * 2] < -3.0
      ) {
        continue;
      }
      // LH upward-facing winding
      indices.push(i00, i10, i11, i00, i11, i01);
    }
  }

  const oceanMesh = new Mesh("pacificOceanMesh", scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.uvs2 = uv2s;
  vd.indices = indices;
  vd.applyToMesh(oceanMesh, false);
  oceanMesh.material = mat;
  oceanMesh.isPickable = false;
  oceanMesh.receiveShadows = false;
  oceanMesh.alwaysSelectAsActiveMesh = true;
  oceanMesh.computeWorldMatrix(true);
  oceanMesh.freezeWorldMatrix();

  // Also add shallow valley river water sheet underneath 秀姑巒溪橋 (z ≈ +320, y = 7.4 m)
  const riverMeshes: Mesh[] = [];
  {
    const rCols = 26;
    const rRows = 12;
    const rPos = new Float32Array(rCols * rRows * 3);
    const rUv = new Float32Array(rCols * rRows * 2);
    const rUv2 = new Float32Array(rCols * rRows * 2);
    const rIdx: number[] = [];
    const rMinX = -2580, rMaxX = -1480;
    const rMinZ = 225, rMaxZ = 415;
    const waterY = 7.6;

    for (let r = 0; r < rRows; r++) {
      const z = rMinZ + (r / (rRows - 1)) * (rMaxZ - rMinZ);
      for (let c = 0; c < rCols; c++) {
        const x = rMinX + (c / (rCols - 1)) * (rMaxX - rMinX);
        const vi = r * rCols + c;
        const ty = field.getTerrainHeight(x, z);
        rPos[vi * 3] = x;
        rPos[vi * 3 + 1] = waterY;
        rPos[vi * 3 + 2] = z;
        rUv[vi * 2] = c / (rCols - 1);
        rUv[vi * 2 + 1] = r / (rRows - 1);
        rUv2[vi * 2] = waterY - ty;
        rUv2[vi * 2 + 1] = 0;
      }
    }
    for (let r = 0; r < rRows - 1; r++) {
      for (let c = 0; c < rCols - 1; c++) {
        const i00 = r * rCols + c;
        rIdx.push(i00, i00 + 1, i00 + rCols + 1, i00, i00 + rCols + 1, i00 + rCols);
      }
    }
    const rMesh = new Mesh("xiuguluanRiverMesh", scene);
    const rvd = new VertexData();
    rvd.positions = rPos;
    rvd.uvs = rUv;
    rvd.uvs2 = rUv2;
    rvd.indices = rIdx;
    rvd.applyToMesh(rMesh, false);
    rMesh.material = mat;
    rMesh.isPickable = false;
    rMesh.receiveShadows = false;
    rMesh.computeWorldMatrix(true);
    rMesh.freezeWorldMatrix();
    riverMeshes.push(rMesh);
  }

  // Initial uniforms
  mat.setFloat("uTime", 0);
  mat.setVector3("uCameraPos", new Vector3(1050, 20, 4000));
  mat.setVector3("uSunDir", SUN_POS.clone().normalize());
  mat.setColor3("uFogColor", scene.fogColor ?? new Color3(0.84, 0.82, 0.72));
  mat.setFloat("uFogDensity", scene.fogDensity || 0.00038);

  return {
    mesh: oceanMesh,
    riverMeshes,
    material: mat,
    update(timeSec: number, cameraPos: Vector3) {
      mat.setFloat("uTime", timeSec);
      mat.setVector3("uCameraPos", cameraPos);
      mat.setColor3("uFogColor", scene.fogColor ?? new Color3(0.84, 0.82, 0.72));
      mat.setFloat("uFogDensity", scene.fogDensity || 0.00038);
    },
  };
}
