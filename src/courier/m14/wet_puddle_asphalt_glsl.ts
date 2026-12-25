// FILE: src/courier/m14/wet_puddle_asphalt_glsl.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 14 (v2.4-dev)
 * Module 3: Pure GLSL ES 3.00 MaterialPluginBase Wet-Puddle Asphalt Code-Injection Blocks
 * (`CUSTOM_FRAGMENT_UPDATE_ALBEDO`, `CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS`, `CUSTOM_FRAGMENT_BUMP`)
 * + CPU Uniform Calculator (`computeWetSurfaceUniforms`) & CPU Reference Evaluator.
 *
 * Physics & Optics:
 *  - World-space dual-octave Perlin + cellular Worley F1 puddle basins
 *  - Weighted by transverse road crown (`camberMask`: crown drains fast, curb gutter pools deep)
 *  - Porous asphalt wet darkening (`albedo *= mix(1.0, 0.42, wetness)`)
 *  - Standing-water roughness collapse (`-> 0.035`, `F0 -> 0.02` dielectric water reflectance)
 *  - Expanding concentric raindrop ripple normal perturbation driven by `uRainIntensity`
 * Pure TypeScript — Zero engine, DOM, WebAudio, or Node.js dependencies.
 */

export const POROUS_WET_DARKENING_FLOOR = 0.42 as const;
export const STANDING_WATER_MIN_ROUGHNESS = 0.035 as const;
export const WATER_DIELECTRIC_F0 = 0.02 as const;
export const DRY_ASPHALT_DIELECTRIC_F0 = 0.04 as const;

export interface WetPuddleUniformDescriptor {
  readonly name: string;
  readonly glslType: 'float' | 'vec2' | 'vec3';
  readonly description: string;
}

export const WET_PUDDLE_UNIFORM_MANIFEST: readonly WetPuddleUniformDescriptor[] = Object.freeze([
  Object.freeze({ name: 'uWetnessLevel', glslType: 'float', description: 'Surface wetness [0=dry..1=saturated storm]' }),
  Object.freeze({ name: 'uRainIntensity', glslType: 'float', description: 'Active rainfall intensity [0..1] driving concentric ripples' }),
  Object.freeze({ name: 'uTimeSec', glslType: 'float', description: 'Simulation clock (s) for expanding ripple phase' }),
  Object.freeze({ name: 'uRoadHalfWidthM', glslType: 'float', description: 'Half-width of crowned roadway from centerline to curb (m)' }),
  Object.freeze({ name: 'uRoadCenterXZ', glslType: 'vec2', description: 'Reference roadway centerline point in world XZ (m)' }),
  Object.freeze({ name: 'uRoadTangentXZ', glslType: 'vec2', description: 'Unit roadway forward tangent in world XZ' }),
  Object.freeze({ name: 'uPuddleScalePerM', glslType: 'float', description: 'World-space spatial frequency for Perlin/Worley basins (1/m)' }),
  Object.freeze({ name: 'uCrownDrainageExp', glslType: 'float', description: 'Transverse parabolic crown drainage exponent' }),
  Object.freeze({ name: 'uPorousDarkenFloor', glslType: 'float', description: 'Wet porous asphalt albedo multiplier floor (0.42)' }),
  Object.freeze({ name: 'uStandingRoughness', glslType: 'float', description: 'Collapsed standing-water mirror roughness (0.035)' }),
  Object.freeze({ name: 'uWaterF0', glslType: 'float', description: 'Standing-water normal-incidence Fresnel reflectance F0 (0.02)' }),
  Object.freeze({ name: 'uRippleNormalStrength', glslType: 'float', description: 'Peak raindrop concentric ripple normal tilt' }),
  Object.freeze({ name: 'uPuddleSkyReflectRgb', glslType: 'vec3', description: 'Ambient sky/neon tint reflected in standing puddles' }),
]);

export interface WetSurfaceUniformInput {
  readonly wetness01: number;
  readonly rainIntensity01: number;
  readonly timeSec: number;
  readonly roadHalfWidthM?: number;
  readonly roadCenterXZ?: readonly [number, number];
  readonly roadTangentXZ?: readonly [number, number];
  readonly puddleScalePerM?: number;
  readonly crownDrainageExp?: number;
  readonly puddleSkyReflectRgb?: readonly [number, number, number];
}

export interface WetSurfaceUniformPacket {
  readonly uWetnessLevel: number;
  readonly uRainIntensity: number;
  readonly uTimeSec: number;
  readonly uRoadHalfWidthM: number;
  readonly uRoadCenterXZ: readonly [number, number];
  readonly uRoadTangentXZ: readonly [number, number];
  readonly uPuddleScalePerM: number;
  readonly uCrownDrainageExp: number;
  readonly uPorousDarkenFloor: number;
  readonly uStandingRoughness: number;
  readonly uWaterF0: number;
  readonly uRippleNormalStrength: number;
  readonly uPuddleSkyReflectRgb: readonly [number, number, number];
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function computeWetSurfaceUniforms(input: WetSurfaceUniformInput): WetSurfaceUniformPacket {
  const wetness = clamp(input.wetness01, 0, 1);
  const rain = clamp(input.rainIntensity01, 0, 1);
  const timeSec = Number.isFinite(input.timeSec) ? input.timeSec : 0;
  const roadHalfWidthM = clamp(input.roadHalfWidthM ?? 4.6, 1.5, 24.0);
  const cx = Number.isFinite(input.roadCenterXZ?.[0]) ? (input.roadCenterXZ![0]) : 0;
  const cz = Number.isFinite(input.roadCenterXZ?.[1]) ? (input.roadCenterXZ![1]) : 0;
  const txRaw = Number.isFinite(input.roadTangentXZ?.[0]) ? input.roadTangentXZ![0] : 0;
  const tzRaw = Number.isFinite(input.roadTangentXZ?.[1]) ? input.roadTangentXZ![1] : 1;
  const tLen = Math.hypot(txRaw, tzRaw) || 1;
  const puddleScalePerM = clamp(input.puddleScalePerM ?? 0.24, 0.04, 2.0);
  const crownDrainageExp = clamp(input.crownDrainageExp ?? 1.85, 0.6, 4.0);

  const rippleStrength = Number((rain * (0.16 + 0.22 * wetness)).toFixed(5));
  const skyR = clamp(input.puddleSkyReflectRgb?.[0] ?? 0.34, 0, 2.5);
  const skyG = clamp(input.puddleSkyReflectRgb?.[1] ?? 0.42, 0, 2.5);
  const skyB = clamp(input.puddleSkyReflectRgb?.[2] ?? 0.54, 0, 2.5);

  return Object.freeze({
    uWetnessLevel: Number(wetness.toFixed(5)),
    uRainIntensity: Number(rain.toFixed(5)),
    uTimeSec: Number(timeSec.toFixed(4)),
    uRoadHalfWidthM: Number(roadHalfWidthM.toFixed(4)),
    uRoadCenterXZ: Object.freeze([Number(cx.toFixed(3)), Number(cz.toFixed(3))] as const),
    uRoadTangentXZ: Object.freeze([
      Number((txRaw / tLen).toFixed(5)),
      Number((tzRaw / tLen).toFixed(5)),
    ] as const),
    uPuddleScalePerM: Number(puddleScalePerM.toFixed(4)),
    uCrownDrainageExp: Number(crownDrainageExp.toFixed(4)),
    uPorousDarkenFloor: POROUS_WET_DARKENING_FLOOR,
    uStandingRoughness: STANDING_WATER_MIN_ROUGHNESS,
    uWaterF0: WATER_DIELECTRIC_F0,
    uRippleNormalStrength: rippleStrength,
    uPuddleSkyReflectRgb: Object.freeze([
      Number(skyR.toFixed(4)),
      Number(skyG.toFixed(4)),
      Number(skyB.toFixed(4)),
    ] as const),
  });
}

// ---------------------------------------------------------------------------
// Deterministic CPU Reference Evaluator (mirrors GLSL Perlin + Worley + Crown)
// ---------------------------------------------------------------------------
function fract(x: number): number {
  return x - Math.floor(x);
}

function hash22(ix: number, iy: number): readonly [number, number] {
  const h1 = fract(Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123);
  const h2 = fract(Math.sin(ix * 269.5 + iy * 183.3) * 43758.5453123);
  return [h1, h2];
}

function perlinGrad2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const gDot = (gx: number, gy: number, dx: number, dy: number): number => {
    const [h1, h2] = hash22(gx, gy);
    const ang = h1 * 6.2831853 + h2 * 0.5;
    return Math.cos(ang) * dx + Math.sin(ang) * dy;
  };

  const n00 = gDot(ix, iy, fx, fy);
  const n10 = gDot(ix + 1, iy, fx - 1, fy);
  const n01 = gDot(ix, iy + 1, fx, fy - 1);
  const n11 = gDot(ix + 1, iy + 1, fx - 1, fy - 1);
  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return clamp(0.5 + 0.72 * (nx0 + (nx1 - nx0) * uy), 0, 1);
}

function worleyBasin2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  let minDistSq = 8.0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const [ox, oy] = hash22(ix + i, iy + j);
      const dx = i + 0.15 + 0.70 * ox - fx;
      const dy = j + 0.15 + 0.70 * oy - fy;
      const d2 = dx * dx + dy * dy;
      if (d2 < minDistSq) minDistSq = d2;
    }
  }
  const f1 = Math.sqrt(minDistSq);
  // Inverted Worley F1: cell interiors form broad shallow depression basins
  return clamp(1.0 - f1 * 0.92, 0, 1);
}

export interface WetPuddleCpuSample {
  readonly transverseNorm01: number;
  readonly camberMask: number;
  readonly curbGutterBoost: number;
  readonly basinDepth01: number;
  readonly porousWetness01: number;
  readonly standingWater01: number;
  readonly albedoOut: readonly [number, number, number];
  readonly roughnessOut: number;
  readonly dielectricF0Out: number;
  readonly normalWorldOut: readonly [number, number, number];
}

export function evaluateWetPuddlePointCpu(params: {
  readonly worldPos: readonly [number, number, number];
  readonly baseAlbedo: readonly [number, number, number];
  readonly baseRoughness: number;
  readonly uniforms: WetSurfaceUniformPacket;
}): WetPuddleCpuSample {
  const u = params.uniforms;
  const wx = params.worldPos[0];
  const wz = params.worldPos[2];

  // Transverse lateral offset from crowned road centerline toward red/yellow/white curb gutter
  const relX = wx - u.uRoadCenterXZ[0];
  const relZ = wz - u.uRoadCenterXZ[1];
  const rightX = u.uRoadTangentXZ[1];
  const rightZ = -u.uRoadTangentXZ[0];
  const lateralDistM = Math.abs(relX * rightX + relZ * rightZ);
  const transverseNorm01 = clamp(lateralDistM / Math.max(0.5, u.uRoadHalfWidthM), 0, 1);

  // Parabolic road crown (camberMask): 0.08 at elevated crown centerline -> 1.0 along curb gutter!
  const camberMask = clamp(0.08 + 0.92 * Math.pow(transverseNorm01, u.uCrownDrainageExp), 0, 1);
  const curbGutterBoost = smoothstep(0.68, 0.98, transverseNorm01) * 0.42;

  const px = wx * u.uPuddleScalePerM;
  const pz = wz * u.uPuddleScalePerM;
  const perlinDual = 0.62 * perlinGrad2(px, pz) + 0.38 * perlinGrad2(px * 2.15 + 7.3, pz * 2.15 - 4.1);
  const worley = worleyBasin2(px * 0.85 + 2.1, pz * 0.85 + 5.4);
  const microNoise = 0.55 * perlinDual + 0.45 * worley;

  const basinDepth01 = clamp(microNoise * (0.35 + 0.65 * camberMask) + curbGutterBoost, 0, 1);
  const porousWetness01 = clamp(u.uWetnessLevel * (0.62 + 0.55 * camberMask), 0, 1);
  const puddleThreshold = 1.02 - u.uWetnessLevel * 0.74;
  const standingWater01 =
    u.uWetnessLevel <= 0.01
      ? 0
      : clamp(smoothstep(puddleThreshold - 0.14, puddleThreshold + 0.14, basinDepth01) * camberMask, 0, 1);

  // Porous asphalt wet darkening: albedo *= mix(1.0, 0.42, porousWetness)
  const darkenFactor = 1.0 + (u.uPorousDarkenFloor - 1.0) * porousWetness01;
  // Subtle standing-water film extinction
  const filmFactor = 1.0 - 0.12 * standingWater01;
  const scale = darkenFactor * filmFactor;
  const albedoOut: readonly [number, number, number] = Object.freeze([
    clamp(params.baseAlbedo[0] * scale, 0, 1),
    clamp(params.baseAlbedo[1] * scale, 0, 1),
    clamp(params.baseAlbedo[2] * scale, 0, 1),
  ]);

  const baseRough = clamp(params.baseRoughness, 0.05, 1.0);
  const dampRough = baseRough + (0.32 - baseRough) * porousWetness01 * 0.72;
  const roughnessOut = clamp(
    dampRough + (u.uStandingRoughness - dampRough) * standingWater01,
    u.uStandingRoughness,
    1.0,
  );
  const dielectricF0Out =
    DRY_ASPHALT_DIELECTRIC_F0 + (u.uWaterF0 - DRY_ASPHALT_DIELECTRIC_F0) * standingWater01;

  // Concentric raindrop ripple normal perturbation inside standing puddles
  let nx = 0;
  let nz = 0;
  if (standingWater01 > 0.05 && u.uRippleNormalStrength > 1e-4) {
    const rx = wx * 2.6;
    const rz = wz * 2.6;
    const cellX = Math.floor(rx);
    const cellZ = Math.floor(rz);
    const [ox, oy] = hash22(cellX, cellZ);
    const dx = rx - cellX - (0.2 + 0.6 * ox);
    const dz = rz - cellZ - (0.2 + 0.6 * oy);
    const r = Math.hypot(dx, dz);
    const phase = fract(u.uTimeSec * 1.45 + ox * 3.7 + oy * 1.9);
    const ringRadius = phase * 0.55;
    const env = (1.0 - phase) * Math.exp(-Math.abs(r - ringRadius) * 18.0);
    const wave = Math.sin((r - ringRadius) * 52.0) * env * u.uRippleNormalStrength * standingWater01;
    const invR = r > 1e-4 ? 1 / r : 0;
    nx = dx * invR * wave;
    nz = dz * invR * wave;
  }
  const nLen = Math.hypot(nx, 1.0, nz) || 1;
  const normalWorldOut: readonly [number, number, number] = Object.freeze([
    nx / nLen,
    1.0 / nLen,
    nz / nLen,
  ]);

  return Object.freeze({
    transverseNorm01,
    camberMask,
    curbGutterBoost,
    basinDepth01,
    porousWetness01,
    standingWater01,
    albedoOut,
    roughnessOut,
    dielectricF0Out,
    normalWorldOut,
  });
}

// ---------------------------------------------------------------------------
// GLSL ES 3.00 Builders & Babylon MaterialPluginBase Code-Injection Blocks
// ---------------------------------------------------------------------------
export function buildWetPuddleUniformDeclarationsGlsl(): string {
  return WET_PUDDLE_UNIFORM_MANIFEST.map((u) => `uniform ${u.glslType} ${u.name};`).join('\n');
}

export function buildWetPuddleHelperFunctionsGlsl(): string {
  return `
vec2 m14WetHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float m14PerlinGrad2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 h00 = m14WetHash22(i);
  vec2 h10 = m14WetHash22(i + vec2(1.0, 0.0));
  vec2 h01 = m14WetHash22(i + vec2(0.0, 1.0));
  vec2 h11 = m14WetHash22(i + vec2(1.0, 1.0));
  float a00 = h00.x * 6.2831853 + h00.y * 0.5;
  float a10 = h10.x * 6.2831853 + h10.y * 0.5;
  float a01 = h01.x * 6.2831853 + h01.y * 0.5;
  float a11 = h11.x * 6.2831853 + h11.y * 0.5;
  float n00 = dot(vec2(cos(a00), sin(a00)), f);
  float n10 = dot(vec2(cos(a10), sin(a10)), f - vec2(1.0, 0.0));
  float n01 = dot(vec2(cos(a01), sin(a01)), f - vec2(0.0, 1.0));
  float n11 = dot(vec2(cos(a11), sin(a11)), f - vec2(1.0, 1.0));
  return clamp(0.5 + 0.72 * mix(mix(n00, n10, u.x), mix(n01, n11, u.x), u.y), 0.0, 1.0);
}

float m14WorleyBasin2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float minD2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 nb = vec2(float(x), float(y));
      vec2 o = m14WetHash22(i + nb);
      vec2 diff = nb + vec2(0.15) + 0.70 * o - f;
      minD2 = min(minD2, dot(diff, diff));
    }
  }
  return clamp(1.0 - sqrt(minD2) * 0.92, 0.0, 1.0);
}

// Returns vec4(porousWetness01, standingWater01, collapsedRoughness, waterF0)
vec4 evaluateM14WetPuddleState(vec3 worldPos, float baseRoughness) {
  vec2 relXZ = worldPos.xz - uRoadCenterXZ;
  vec2 rightXZ = vec2(uRoadTangentXZ.y, -uRoadTangentXZ.x);
  float lateralM = abs(dot(relXZ, rightXZ));
  float transverse01 = clamp(lateralM / max(0.5, uRoadHalfWidthM), 0.0, 1.0);

  float camberMask = clamp(0.08 + 0.92 * pow(transverse01, uCrownDrainageExp), 0.0, 1.0);
  float curbBoost = smoothstep(0.68, 0.98, transverse01) * 0.42;

  vec2 p = worldPos.xz * uPuddleScalePerM;
  float perlinDual = 0.62 * m14PerlinGrad2(p) + 0.38 * m14PerlinGrad2(p * 2.15 + vec2(7.3, -4.1));
  float worley = m14WorleyBasin2(p * 0.85 + vec2(2.1, 5.4));
  float basin = clamp((0.55 * perlinDual + 0.45 * worley) * (0.35 + 0.65 * camberMask) + curbBoost, 0.0, 1.0);

  float porousWet = clamp(uWetnessLevel * (0.62 + 0.55 * camberMask), 0.0, 1.0);
  float thresh = 1.02 - uWetnessLevel * 0.74;
  float standing = step(0.01, uWetnessLevel) * clamp(smoothstep(thresh - 0.14, thresh + 0.14, basin) * camberMask, 0.0, 1.0);

  float dampRough = mix(baseRoughness, 0.32, porousWet * 0.72);
  float finalRough = clamp(mix(dampRough, uStandingRoughness, standing), uStandingRoughness, 1.0);
  float finalF0 = mix(0.04, uWaterF0, standing);
  return vec4(porousWet, standing, finalRough, finalF0);
}

vec3 computeM14RaindropRippleNormal(vec3 worldPos, vec3 baseNormalW, float standingWater01) {
  if (standingWater01 <= 0.04) {
    return normalize(baseNormalW);
  }
  vec3 flatUp = normalize(mix(baseNormalW, vec3(0.0, 1.0, 0.0), standingWater01 * 0.92));
  if (uRippleNormalStrength <= 0.0001 || uRainIntensity <= 0.001) {
    return flatUp;
  }
  vec2 accTilt = vec2(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 2.6 : 3.9;
    vec2 rp = worldPos.xz * scale + vec2(float(layer) * 11.7, float(layer) * 5.3);
    vec2 cell = floor(rp);
    vec2 h = m14WetHash22(cell);
    vec2 d = rp - cell - (vec2(0.2) + 0.6 * h);
    float r = length(d);
    float phase = fract(uTimeSec * (1.35 + 0.30 * float(layer)) + h.x * 3.7 + h.y * 1.9);
    float ringR = phase * 0.55;
    float env = (1.0 - phase) * exp(-abs(r - ringR) * 18.0);
    float wave = sin((r - ringR) * 52.0) * env * uRippleNormalStrength * uRainIntensity * standingWater01;
    accTilt += (r > 0.0001 ? (d / r) : vec2(0.0)) * wave;
  }
  return normalize(vec3(flatUp.x + accTilt.x, flatUp.y, flatUp.z + accTilt.y));
}
`.trim();
}

export interface WetPuddleMaterialPluginBlocks {
  readonly CUSTOM_FRAGMENT_DEFINITIONS: string;
  readonly CUSTOM_FRAGMENT_UPDATE_ALBEDO: string;
  readonly CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: string;
  readonly CUSTOM_FRAGMENT_BUMP: string;
  readonly CUSTOM_FRAGMENT_BEFORE_LIGHTS: string;
}

/**
 * Return Babylon.js 7 `MaterialPluginBase`-compatible code-injection blocks.
 * Note: `CUSTOM_FRAGMENT_UPDATE_ALBEDO` and `CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS`
 * execute inside separate inline functions in Babylon's `pbr.fragment`, so each block
 * calls `evaluateM14WetPuddleState(vPositionW, ...)` cleanly with zero cross-scope leaks.
 */
export function buildWetPuddleMaterialPluginBlocks(): WetPuddleMaterialPluginBlocks {
  const CUSTOM_FRAGMENT_DEFINITIONS = buildWetPuddleHelperFunctionsGlsl();

  const CUSTOM_FRAGMENT_UPDATE_ALBEDO = `
vec4 m14WetAlbedoState = evaluateM14WetPuddleState(vPositionW, 0.78);
float m14PorousDarken = mix(1.0, uPorousDarkenFloor, m14WetAlbedoState.x);
surfaceAlbedo.rgb *= m14PorousDarken * (1.0 - 0.12 * m14WetAlbedoState.y);
`.trim();

  const CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS = `
vec4 m14WetMrState = evaluateM14WetPuddleState(vPositionW, metallicRoughness.g);
metallicRoughness.r = mix(metallicRoughness.r, 0.0, m14WetMrState.y);
metallicRoughness.g = m14WetMrState.z;
`.trim();

  const CUSTOM_FRAGMENT_BUMP = `
vec4 m14WetBumpState = evaluateM14WetPuddleState(vPositionW, 0.78);
normalW = computeM14RaindropRippleNormal(vPositionW, normalW, m14WetBumpState.y);
`.trim();

  const CUSTOM_FRAGMENT_BEFORE_LIGHTS = `
vec4 m14WetLightState = evaluateM14WetPuddleState(vPositionW, 0.78);
normalW = computeM14RaindropRippleNormal(vPositionW, normalW, m14WetLightState.y);
float m14ViewCos = clamp(dot(normalW, normalize(vEyePosition.xyz - vPositionW)), 0.0, 1.0);
float m14Fresnel = m14WetLightState.w + (1.0 - m14WetLightState.w) * pow(1.0 - m14ViewCos, 5.0);
surfaceAlbedo.rgb = mix(surfaceAlbedo.rgb, uPuddleSkyReflectRgb, clamp(m14WetLightState.y * m14Fresnel * 0.85, 0.0, 0.65));
`.trim();

  return Object.freeze({
    CUSTOM_FRAGMENT_DEFINITIONS,
    CUSTOM_FRAGMENT_UPDATE_ALBEDO,
    CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS,
    CUSTOM_FRAGMENT_BUMP,
    CUSTOM_FRAGMENT_BEFORE_LIGHTS,
  });
}

export function buildWetPuddleStandaloneGlslEs300(): {
  readonly vertexGlslEs300: string;
  readonly fragmentGlslEs300: string;
} {
  const blocks = buildWetPuddleMaterialPluginBlocks();
  const vertexGlslEs300 = `#version 300 es
precision highp float;

in vec3 aPosition;
in vec3 aNormal;
uniform mat4 uWorld;
uniform mat4 uViewProjection;
out vec3 vPositionW;
out vec3 vNormalW;

void main(void) {
  vec4 wp = uWorld * vec4(aPosition, 1.0);
  vPositionW = wp.xyz;
  vNormalW = normalize(mat3(uWorld) * aNormal);
  gl_Position = uViewProjection * wp;
}
`;

  const fragmentGlslEs300 = `#version 300 es
precision highp float;

in vec3 vPositionW;
in vec3 vNormalW;
uniform vec4 vEyePosition;
${buildWetPuddleUniformDeclarationsGlsl()}
out vec4 fragColor;

${blocks.CUSTOM_FRAGMENT_DEFINITIONS}

void main(void) {
  vec3 surfaceAlbedo = vec3(0.32, 0.33, 0.35);
  vec2 metallicRoughness = vec2(0.0, 0.78);
  vec3 normalW = normalize(vNormalW);

  ${blocks.CUSTOM_FRAGMENT_UPDATE_ALBEDO}
  ${blocks.CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS}
  ${blocks.CUSTOM_FRAGMENT_BUMP}

  float viewCos = clamp(dot(normalW, normalize(vEyePosition.xyz - vPositionW)), 0.0, 1.0);
  vec4 st = evaluateM14WetPuddleState(vPositionW, 0.78);
  float fresnel = st.w + (1.0 - st.w) * pow(1.0 - viewCos, 5.0);
  vec3 reflected = uPuddleSkyReflectRgb * fresnel * st.y;
  vec3 finalRgb = surfaceAlbedo * (1.0 - metallicRoughness.r) * (1.0 - fresnel * st.y) + reflected;
  fragColor = vec4(clamp(finalRgb, vec3(0.0), vec3(1.0)), metallicRoughness.g);
}
`;

  return Object.freeze({
    vertexGlslEs300,
    fragmentGlslEs300,
  });
}
