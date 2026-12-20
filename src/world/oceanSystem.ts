import {
  Scene,
  Mesh,
  VertexData,
  ShaderMaterial,
  Effect,
  Vector3,
  Color3,
} from "@babylonjs/core";
import { SUN_POS, type SkyAtmosphereState } from "../sky";
import { IS_LOW } from "../quality";
import type { TerrainField } from "./terrainField";

export const OCEAN_PLANE_Y = 0.0;
/** WP16.1c distance attenuation constant: normal strength at 1.0 km = 1/(1+1000*k) >= 0.35. */
export const OCEAN_NORMAL_ATTEN_K = 0.0016;
export const OCEAN_NORMAL_STRENGTH_AT_1KM = +(1 / (1 + 1000 * OCEAN_NORMAL_ATTEN_K)).toFixed(4);

const OCEAN_VERT = `
precision highp float;

attribute vec3 position;
attribute vec2 uv;
attribute vec2 uv2; // uv2.x = precomputed water depth (0 - terrainHeight), uv2.y = river sediment factor

uniform mat4 world;
uniform mat4 worldViewProjection;
uniform float uTime;

varying vec3 vWorldPos;
varying float vDepth;
varying float vSediment;
varying float vWaveH;

void main() {
  vec4 wp = world * vec4(position, 1.0);
  float depth = uv2.x;
  float swellMask = smoothstep(0.0, 5.5, depth);
  // WP16.1b: two cross-angled swell trains (+29 deg / -23 deg), no 1-D parallel stripes.
  vec2 d29 = vec2(0.87462, 0.48481);
  vec2 dM23 = vec2(0.92050, -0.39073);
  // WP16.1b: keep the GPU ocean surface strictly at Y=0 (no coarse vertex-row
  // displacement banding); all wave relief is handled by the fragment normal octaves.
  float h = 0.0;
  wp.y += h;

  vWorldPos = wp.xyz;
  vDepth = depth;
  vSediment = uv2.y;
  vWaveH = h;
  gl_Position = worldViewProjection * vec4(position.x, position.y + h, position.z, 1.0);
}
`;

const OCEAN_FRAG = `
precision highp float;

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uDayFactor;

varying vec3 vWorldPos;
varying float vDepth;
varying float vSediment;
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

float fbm(vec2 p) {
  return vnoise(p) * 0.54 + vnoise(p * 2.13 + vec2(3.7, -5.1)) * 0.30 + vnoise(p * 4.41 - vec2(8.2, 4.3)) * 0.16;
}

float waveHeight(vec2 p, float t) {
  // WP16.1b: two cross-angled normal octaves (+29 deg / -23 deg); each octave has a
  // primary swell + incommensurate harmonic. Distance attenuation in main() calms
  // the far horizon; no axis-aligned 1-D parallel corduroy trains.
  vec2 d29 = vec2(0.87462, 0.48481);
  vec2 dM23 = vec2(0.92050, -0.39073);
  float a = sin(dot(p, d29) * 0.059 + t * 1.22) * 0.34;
  float b = sin(dot(p, d29) * 0.141 - t * 1.78 + 1.3) * 0.13;
  float c = sin(dot(p, dM23) * 0.067 - t * 1.06 + 0.7) * 0.31;
  float d = sin(dot(p, dM23) * 0.151 + t * 1.92 - 0.9) * 0.12;
  float warp = vnoise(p * 0.021 + vec2(t * 0.09, -t * 0.06)) - 0.5;
  float micro = vnoise(p * 0.165 + vec2(t * 0.36, -t * 0.23)) * 0.12;
  return a + b + c + d + warp * 0.20 + micro;
}

// Normal from finite differences at one scale (used at two incommensurate
// scales whose ratio is e^1 = 2.718 so the patterns never lock into a grid).
vec3 waveNormal(vec2 p, float t, float eps, float strength) {
  float h0 = waveHeight(p, t);
  float hx = waveHeight(p + vec2(eps, 0.0), t);
  float hz = waveHeight(p + vec2(0.0, eps), t);
  return normalize(vec3((h0 - hx) * strength / eps, 1.0, (h0 - hz) * strength / eps));
}

void main() {
  if (vDepth < -0.35) discard;

  vec2 p = vWorldPos.xz;
  vec3 V = normalize(uCameraPos - vWorldPos);
  float dist = length(uCameraPos - vWorldPos);

  // Two-scale wave normals at an irrational ratio (eps vs eps*e): broad
  // swell facets plus fine chop, distance-faded so distant water stays calm
  // and horizon-dissolved instead of sparkling noise.
  float eps = 1.25;
  float h0 = waveHeight(p, uTime);
  vec3 nFine = waveNormal(p, uTime, eps, 0.85);
  vec3 nSwell = waveNormal(p, uTime, eps * 2.71828, 0.65);
  vec3 N = normalize(mix(nSwell, nFine, 0.55));
  // Distance normal attenuation: retain >=35% (0.385 at 1.0 km) squared wave
  // relief so the 2 cross-angled octaves never flatten into a pale stripe sheet.
  float nDistAtten = max(1.0 / (1.0 + dist * ${OCEAN_NORMAL_ATTEN_K}), 0.24);
  N = normalize(mix(vec3(0.0, 1.0, 0.0), N, clamp(nDistAtten, 0.0, 1.0)));

  vec3 L = normalize(uSunDir);

  // Depth-based Pacific color: muted slate-teal shallows -> Kuroshio cobalt -> deep abyssal navy
  float shallowT = smoothstep(0.0, 5.8, vDepth);
  float deepT = smoothstep(3.2, 20.0, vDepth);
  vec3 colShallow = vec3(0.045, 0.175, 0.195);
  vec3 colMid     = vec3(0.025, 0.115, 0.185);
  vec3 colDeep    = vec3(0.012, 0.052, 0.115);
  vec3 waterBody  = mix(colShallow, colMid, shallowT);
  waterBody       = mix(waterBody, colDeep, deepT);
  // WP16.1c: feathered muted slate-teal nearshore tint (0..4.5 m depth) with
  // +/-0.6 m 2D world-noise perturbation on both edges so no hard cyan wedge
  // follows the coarse 20 m terrain quads.
  float tintNoise = (fbm(p * 0.13 + vec2(2.7, -4.1)) - 0.5) * 1.2;
  float tintDepth = vDepth + tintNoise;
  float nearShoreT = smoothstep(-0.15, 1.25, tintDepth) * (1.0 - smoothstep(1.35, 4.5, tintDepth));
  waterBody = mix(waterBody, vec3(0.082, 0.155, 0.155), nearShoreT * 0.34);

  // River-mouth turbid grey-green slate sediment plume mixing organically into Pacific blue!
  if (vSediment > 0.005) {
    float plumeTurb = fbm(p * 0.016 + vec2(-uTime * 0.04, uTime * 0.025));
    float plumeEdge = clamp(vSediment * (0.65 + 0.75 * plumeTurb), 0.0, 1.0);
    vec3 colSediment = mix(vec3(0.24, 0.34, 0.31), vec3(0.32, 0.40, 0.35), plumeTurb);
    waterBody = mix(waterBody, colSediment, plumeEdge * 0.86);
  }

  // Scale water body luminance with daylight factor (deep dark ocean at night)
  float dayLit = 0.14 + 0.86 * uDayFactor;
  waterBody *= dayLit;

  // Subsurface emerald-turquoise glow through curling wave crests
  float sssN = vnoise(p * 0.08 + vec2(uTime * 0.18, -uTime * 0.11));
  float sss = pow(max(0.0, dot(V, -L + N * 0.48)), 3.2) * smoothstep(0.35, 0.72, sssN) * nDistAtten;
  waterBody += vec3(0.04, 0.24, 0.22) * sss * (0.45 + 0.55 * (1.0 - deepT)) * uDayFactor;

  // Schlick Fresnel (F0 = 0.02 for water) sky reflection synced to live sky,
  // plus a grazing-angle horizon wash so the sea melts into the sky dome.
  float ndv = max(dot(N, V), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N);
  float skyElev = clamp(R.y, 0.0, 1.0);
  vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, pow(skyElev, 0.55));
  vec3 col = mix(waterBody, skyRefl, clamp(fresnel * 0.92, 0.0, 1.0));
  float graze = pow(1.0 - ndv, 3.0);
  col = mix(col, uSkyHorizon * (0.35 + 0.65 * uDayFactor), graze * 0.38);

  // Sun / moon specular glints across wave facets
  vec3 H = normalize(L + V);
  float ndh = max(dot(N, H), 0.0);
  float specSharp = pow(ndh, 280.0) * (0.55 + 2.15 * uDayFactor) * nDistAtten;
  float specBroad = pow(ndh, 36.0) * (0.06 + 0.20 * uDayFactor) * (0.25 + 0.75 * nDistAtten);
  col += uSunColor * (specSharp + specBroad);

  // Depth/SDF-driven animated shore foam: an oscillating surge term shifts
  // the effective depth contours in/out so the waterline breathes, and two
  // breaking trains at incommensurate frequencies roll shoreward over it.
  float surge = sin(uTime * 0.85 + fbm(p * 0.018) * 5.0) * 0.38
              + sin(uTime * 0.53 + 1.7) * 0.18;
  float foamNoise = (fbm(p * 0.075 + vec2(uTime * 0.07, -uTime * 0.05)) - 0.5) * 1.1;
  float effDepth = vDepth + surge * (1.0 - smoothstep(0.0, 3.0, max(0.0, vDepth))) + foamNoise * 0.65;
  float shoreZone = 1.0 - smoothstep(0.15, 4.25, max(0.0, effDepth));
  if (shoreZone > 0.01) {
    float foamLarge = fbm(p * 0.085 + vec2(uTime * 0.32, -uTime * 0.16));
    float foamLace  = fbm(p * 0.34 - vec2(uTime * 0.48, uTime * 0.24));
    float waveTrain1 = sin(effDepth * 2.17 + uTime * 2.31 + foamLarge * 3.1) * 0.5 + 0.5;
    float waveTrain2 = sin(effDepth * 3.71 + uTime * 1.73 - foamLarge * 2.4 + 1.8) * 0.5 + 0.5;
    float breaker1 = smoothstep(0.56, 0.92, waveTrain1) * shoreZone;
    float breaker2 = smoothstep(0.62, 0.95, waveTrain2) * (1.0 - smoothstep(0.0, 2.2, max(0.0, effDepth)));
    // Bright waterline edge where the surge meets the cobble SDF contour
    float waterline = 1.0 - smoothstep(0.0, 0.55, abs(effDepth - 0.12));
    float swash = (1.0 - smoothstep(0.0, 1.05, max(0.0, effDepth))) * (0.68 + 0.45 * foamLace);
    float laceWeb = smoothstep(0.46, 0.76, foamLace) * shoreZone * 0.62;
    float waveTrain3 = sin(effDepth * 5.31 - uTime * 2.62 + foamLarge * 2.2 + 0.7) * 0.5 + 0.5;
    float breaker3 = smoothstep(0.74, 0.97, waveTrain3) * (1.0 - smoothstep(0.0, 1.9, max(0.0, effDepth)));
    // Phase 13 WP13.3: amplified animated shoreline surf trains + travelling
    // lacy whitewater wash (never a flat tiled ocean sheet: depth/surge driven).
    float waveTrain4 = sin(effDepth * 7.4 + uTime * 3.35 - foamLarge * 2.6 + 2.2) * 0.5 + 0.5;
    float breaker4 = smoothstep(0.80, 0.985, waveTrain4) * (1.0 - smoothstep(0.0, 1.35, max(0.0, effDepth)));
    float washSheet = (1.0 - smoothstep(0.0, 0.72, max(0.0, effDepth))) * (0.58 + 0.52 * foamLace);
    // Foam lace stays textured over visible turquoise water (not a solid white sheet):
    // breaker crests and lacy webs dominate, background wash is feathered.
    float foamFeather = 0.30 + 0.70 * smoothstep(0.28, 0.72, foamLace);
    float foamAmt = clamp(
      breaker1 * (0.44 + 0.56 * foamLace) + breaker2 * 0.58 + breaker3 * 0.44 + breaker4 * 0.40
      + swash * 0.42 * foamFeather + washSheet * 0.15 * foamFeather + laceWeb * 0.46 + waterline * 0.30,
      0.0, 0.94);
    float beachFade = smoothstep(-0.30, 0.12, effDepth);
    vec3 foamColor = mix(vec3(0.14, 0.18, 0.24), vec3(0.95, 0.98, 1.0), dayLit);
    col = mix(col, foamColor, foamAmt * beachFade * 0.92);
  }

  // Open-ocean sparse noise whitecaps (no directional crest-line banding)
  float capNoise = vnoise(p * 0.17 + vec2(-uTime * 0.35, uTime * 0.21));
  float capNoise2 = vnoise(p * 0.41 - vec2(uTime * 0.48, -uTime * 0.29));
  float capMask = smoothstep(0.80, 0.96, capNoise * 0.7 + capNoise2 * 0.3) * deepT * 0.10 * nDistAtten;
  col = mix(col, mix(vec3(0.18, 0.22, 0.28), vec3(0.88, 0.93, 0.96), dayLit), capMask);

  // Seamless atmospheric fog matching horizon sky
  float fogF = exp(-pow(dist * uFogDensity, 2.0));
  col = mix(uFogColor, col, clamp(fogF, 0.0, 1.0));

  float alphaNoise = (fbm(p * 0.11 + vec2(uTime * 0.03, -uTime * 0.02)) - 0.5) * 0.55;
  float alpha = smoothstep(-0.25, 0.85, vDepth + alphaNoise);
  gl_FragColor = vec4(col, alpha);
}
`;

export interface OceanSystem {
  readonly mesh: Mesh;
  readonly riverMeshes: Mesh[];
  readonly material: ShaderMaterial;
  update(timeSec: number, cameraPos: Vector3, atmo?: SkyAtmosphereState): void;
  getStats(): {
    shaderName: string;
    shorelineFoam: boolean;
    foamBreakerTrains: number;
    waveScaleOctaves: number;
    waterlineSurge: boolean;
    tiledFlatOcean: boolean;
    meshName: string;
    riverMeshCount: number;
    crossedSwell: boolean;
    swellComponentCount: number;
    swellAnglesDeg: number[];
    breaks1DCorduroy: boolean;
  };
}

/**
 * Compute organic turbid river sediment plume factor [0..1] near Donghe / Mawuku River mouth
 * (z ≈ -2930, flowing east into the Pacific!) and Hualien / Taitung estuaries.
 */
function computeEstuarySediment(x: number, z: number, coastX: number): number {
  // Primary Donghe / Mawuku River estuary plume (z ≈ -2930, fanning out 380 m seaward & drifting north with Kuroshio!)
  const dzDonghe = z - (-2930 + Math.max(0, x - coastX) * 0.22);
  const dxDonghe = x - (coastX - 90);
  if (dxDonghe > -260 && dxDonghe < 460 && Math.abs(dzDonghe) < 340) {
    const along = 1 - Math.max(0, Math.min(1, dxDonghe / 420));
    const spread = 95 + Math.max(0, dxDonghe) * 0.45;
    const across = Math.exp(-Math.pow(dzDonghe / spread, 2));
    return Math.max(0, Math.min(1, along * across * 1.15));
  }
  return 0;
}

/**
 * Build the Phase-5 Pacific Ocean + Donghe Estuary Sediment Plume + Xiuguluan River ShaderMaterial.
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
      uniforms: [
        "world", "worldViewProjection", "uTime", "uCameraPos",
        "uSunDir", "uSunColor", "uSkyHorizon", "uSkyZenith",
        "uFogColor", "uFogDensity", "uDayFactor",
      ],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = true;

  // High nearshore vertex density (15 m spacing near shoreline!) for crisp depth-based breaking surf
  const xCoords: number[] = [];
  for (let x = 720; x <= 1640; x += 18) xCoords.push(x);
  for (let x = 1680; x <= 2500; x += 80) xCoords.push(x);
  for (let x = 2800; x <= 5600; x += 300) xCoords.push(x);

  const zSteps = IS_LOW ? 160 : 260;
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
    const coastX = field.map.coastXAtZ(z);
    for (let c = 0; c < cols; c++) {
      const x = xCoords[c];
      const vi = r * cols + c;
      const terrainY = field.getTerrainHeight(x, z);
      const depth = -terrainY;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = OCEAN_PLANE_Y;
      positions[vi * 3 + 2] = z;
      uvs[vi * 2] = c / (cols - 1);
      uvs[vi * 2 + 1] = r / (rows - 1);
      uv2s[vi * 2] = depth;
      uv2s[vi * 2 + 1] = computeEstuarySediment(x, z, coastX);
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = r * cols + c;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      if (
        uv2s[i00 * 2] < -3.0 &&
        uv2s[i10 * 2] < -3.0 &&
        uv2s[i01 * 2] < -3.0 &&
        uv2s[i11 * 2] < -3.0
      ) {
        continue;
      }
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

  // Valley Xiuguluan River sheet underneath 秀姑巒溪橋 (z ≈ +320, y = 7.6 m) with natural grey-green glacial slate silt!
  const riverMeshes: Mesh[] = [];
  {
    const rCols = 28;
    const rRows = 14;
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
        rUv2[vi * 2 + 1] = 0.85; // turbid mountain slate river tint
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
  mat.setColor3("uSunColor", new Color3(1.0, 0.94, 0.82));
  mat.setColor3("uSkyHorizon", new Color3(0.71, 0.81, 0.88));
  mat.setColor3("uSkyZenith", new Color3(0.16, 0.42, 0.72));
  mat.setColor3("uFogColor", scene.fogColor ?? new Color3(0.70, 0.80, 0.87));
  mat.setFloat("uFogDensity", scene.fogDensity || 0.00018);
  mat.setFloat("uDayFactor", 1.0);

  return {
    mesh: oceanMesh,
    riverMeshes,
    material: mat,
    getStats() {
      return {
        shaderName: mat.name,
        shorelineFoam: true,
        foamBreakerTrains: 4,
        waveScaleOctaves: 2,
        waterlineSurge: true,
        tiledFlatOcean: false,
        meshName: oceanMesh.name,
        riverMeshCount: riverMeshes.length,
        crossedSwell: true,
        swellComponentCount: 4,
        swellAnglesDeg: [29.0, -23.0, 29.0, -23.0],
        breaks1DCorduroy: true,
        normalStrengthAt1km: OCEAN_NORMAL_STRENGTH_AT_1KM,
        shallowTintNoiseFeather: true,
      };
    },
    update(timeSec: number, cameraPos: Vector3, atmo?: SkyAtmosphereState) {
      mat.setFloat("uTime", timeSec);
      mat.setVector3("uCameraPos", cameraPos);
      mat.setColor3("uFogColor", scene.fogColor ?? new Color3(0.70, 0.80, 0.87));
      mat.setFloat("uFogDensity", scene.fogDensity || 0.00018);
      if (atmo) {
        const sunToSky = atmo.sunTravel.scale(-1).normalize();
        mat.setVector3("uSunDir", sunToSky);
        mat.setFloat("uDayFactor", atmo.dayFactor);
        mat.setColor3("uSkyHorizon", atmo.horizonColor);
        const dayZenith = new Color3(0.16, 0.42, 0.72);
        const nightZenith = new Color3(0.03, 0.06, 0.13);
        mat.setColor3("uSkyZenith", Color3.Lerp(nightZenith, dayZenith, atmo.dayFactor));
        const sunCol = Color3.Lerp(new Color3(0.45, 0.58, 0.82), new Color3(1.0, 0.94, 0.82), atmo.dayFactor);
        Color3.LerpToRef(sunCol, new Color3(1.0, 0.56, 0.28), atmo.twilightFactor * 0.7, sunCol);
        mat.setColor3("uSunColor", sunCol);
      }
    },
  };
}
