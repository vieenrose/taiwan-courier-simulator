// FILE: src/courier/m14/sky_atmosphere_glsl.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 14 (v2.4-dev)
 * Module 2: Pure GLSL ES 3.00 24h Procedural Sky Dome Builders + Typed M14SkyUniformPacket
 * Rayleigh/Mie Phase Scattering, Chappuis-Band Ozone Purple Dusk, Pacific Horizon Marine Mist,
 * Procedural Moon Disc + Phase Terminator Mask, and Starfield Shimmer Gated Below -4 deg.
 * Pure TypeScript — Zero engine, DOM, WebAudio, or Node.js dependencies.
 */

import {
  solveSolarLunarEphemeris,
  type SolarLunarEphemerisState,
  type Vec3Readonly,
} from './tod_solar_ephemeris.js';

export interface M14SkyUniformDescriptor {
  readonly name: string;
  readonly glslType: 'float' | 'vec3';
  readonly description: string;
}

export const M14_SKY_UNIFORM_MANIFEST: readonly M14SkyUniformDescriptor[] = Object.freeze([
  Object.freeze({ name: 'uSunDir', glslType: 'vec3', description: 'Unit world vector toward sun (+X Pacific East)' }),
  Object.freeze({ name: 'uMoonDir', glslType: 'vec3', description: 'Unit world vector toward moon' }),
  Object.freeze({ name: 'uZenithRayleighRgb', glslType: 'vec3', description: '24h Rayleigh + Chappuis zenith linear RGB' }),
  Object.freeze({ name: 'uHorizonScatterRgb', glslType: 'vec3', description: 'Humid coastal horizon linear RGB' }),
  Object.freeze({ name: 'uMarineMistRgb', glslType: 'vec3', description: 'Pacific-East low marine mist band linear RGB' }),
  Object.freeze({ name: 'uDayFactor', glslType: 'float', description: 'Normalized daylight factor [0..1]' }),
  Object.freeze({ name: 'uRayleighScale', glslType: 'float', description: 'Optical Rayleigh scattering density scale' }),
  Object.freeze({ name: 'uMieTurbidity', glslType: 'float', description: 'Marine aerosol Mie turbidity [1.8..8.5]' }),
  Object.freeze({ name: 'uMieAnisotropyG', glslType: 'float', description: 'Henyey-Greenstein forward asymmetry g' }),
  Object.freeze({ name: 'uChappuisOzone', glslType: 'float', description: 'Chappuis-band ozone purple-dusk absorption [0..1]' }),
  Object.freeze({ name: 'uPacificDawnGlow', glslType: 'float', description: '05:35-06:15 Pacific-East golden-pink sunrise glow [0..1]' }),
  Object.freeze({ name: 'uMarineMistDensity', glslType: 'float', description: 'Pacific horizon marine mist opacity [0..1]' }),
  Object.freeze({ name: 'uRainOvercast', glslType: 'float', description: 'Overcast storm cloud cover [0..1]' }),
  Object.freeze({ name: 'uMoonPhase01', glslType: 'float', description: 'Lunar illumination phase [0=new..1=full]' }),
  Object.freeze({ name: 'uMoonVisibility', glslType: 'float', description: 'Lunar disc atmospheric visibility [0..1]' }),
  Object.freeze({ name: 'uStarVisibility', glslType: 'float', description: 'Starfield shimmer gate (strictly 0 above -4 deg solar el)' }),
  Object.freeze({ name: 'uTimeSec', glslType: 'float', description: 'Elapsed simulation time (s) for cloud drift & star shimmer' }),
]);

export interface M14SkyUniformPacket {
  readonly uSunDir: Vec3Readonly;
  readonly uMoonDir: Vec3Readonly;
  readonly uZenithRayleighRgb: Vec3Readonly;
  readonly uHorizonScatterRgb: Vec3Readonly;
  readonly uMarineMistRgb: Vec3Readonly;
  readonly uDayFactor: number;
  readonly uRayleighScale: number;
  readonly uMieTurbidity: number;
  readonly uMieAnisotropyG: number;
  readonly uChappuisOzone: number;
  readonly uPacificDawnGlow: number;
  readonly uMarineMistDensity: number;
  readonly uRainOvercast: number;
  readonly uMoonPhase01: number;
  readonly uMoonVisibility: number;
  readonly uStarVisibility: number;
  readonly uTimeSec: number;
  /** Zero-texture procedural dome VRAM footprint in megabytes (strictly 0 MB). */
  readonly textureVramMb: 0;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

function lerp3(a: Vec3Readonly, b: Vec3Readonly, t: number): Vec3Readonly {
  const u = clamp(t, 0, 1);
  return Object.freeze([
    Number((a[0] + (b[0] - a[0]) * u).toFixed(5)),
    Number((a[1] + (b[1] - a[1]) * u).toFixed(5)),
    Number((a[2] + (b[2] - a[2]) * u).toFixed(5)),
  ] as const);
}

export function buildM14SkyUniformPacket(params: {
  readonly ephemeris?: SolarLunarEphemerisState;
  readonly timeOfDayHours?: number;
  readonly rainIntensity?: number;
  readonly marineMist01?: number;
  readonly timeSec?: number;
}): M14SkyUniformPacket {
  const rain = clamp(params.rainIntensity ?? 0, 0, 1);
  const mist = clamp(params.marineMist01 ?? 0.24, 0, 1);
  const timeSec = Number.isFinite(params.timeSec) ? (params.timeSec as number) : 0;
  const eph =
    params.ephemeris ??
    solveSolarLunarEphemeris({
      timeOfDayHours: params.timeOfDayHours ?? 12.25,
      rainIntensity: rain,
      marineMist01: mist,
    });

  const noonHorizon: Vec3Readonly = [0.64, 0.79, 0.90];
  const dawnHorizon: Vec3Readonly = [0.98, 0.63, 0.50];
  const goldenHorizon: Vec3Readonly = [0.96, 0.58, 0.34];
  const purpleDuskHorizon: Vec3Readonly = [0.66, 0.30, 0.52];
  const nightHorizon: Vec3Readonly = [0.035, 0.058, 0.110];

  const lowWestGolden =
    eph.normalizedHours >= 15.0 && eph.normalizedHours < 18.05
      ? clamp(1.0 - (eph.solarElevationDeg - 4.0) / 24.0, 0, 1) * eph.dayFactor01
      : 0.0;

  let horiz = lerp3(nightHorizon, noonHorizon, eph.dayFactor01);
  horiz = lerp3(horiz, dawnHorizon, eph.pacificSunriseGlow01 * 0.85);
  horiz = lerp3(horiz, goldenHorizon, lowWestGolden * 0.78);
  horiz = lerp3(horiz, purpleDuskHorizon, eph.purpleDuskIntensity01 * 0.90);
  horiz = lerp3(horiz, [0.42, 0.48, 0.55], rain * (0.25 + 0.52 * eph.dayFactor01));

  const dayMist: Vec3Readonly = [0.74, 0.84, 0.91];
  const dawnMist: Vec3Readonly = [0.96, 0.74, 0.66];
  const duskMist: Vec3Readonly = [0.48, 0.30, 0.48];
  const nightMist: Vec3Readonly = [0.045, 0.070, 0.125];
  let mistCol = lerp3(nightMist, dayMist, eph.dayFactor01);
  mistCol = lerp3(mistCol, dawnMist, eph.pacificSunriseGlow01 * 0.75);
  mistCol = lerp3(mistCol, duskMist, eph.purpleDuskIntensity01 * 0.75);

  const uMoonVisibility = Number(
    clamp(
      (1.0 - eph.dayFactor01 * 0.92) *
        clamp((eph.lunarElevationDeg + 4.0) / 10.0, 0, 1) *
        (1.0 - rain * 0.88),
      0,
      1,
    ).toFixed(5),
  );

  // Strict requirement: starfield shimmer gated strictly below solar elevation -4 deg
  const uStarVisibility = eph.solarElevationDeg >= -4.0 ? 0.0 : eph.starfieldGate01;

  return Object.freeze({
    uSunDir: eph.sunDirWorld,
    uMoonDir: eph.moonDirWorld,
    uZenithRayleighRgb: eph.rayleighZenithRgb,
    uHorizonScatterRgb: horiz,
    uMarineMistRgb: mistCol,
    uDayFactor: eph.dayFactor01,
    uRayleighScale: eph.rayleighBetaScale,
    uMieTurbidity: eph.mieTurbidity,
    uMieAnisotropyG: eph.mieAnisotropyG,
    uChappuisOzone: eph.chappuisOzoneWeight,
    uPacificDawnGlow: eph.pacificSunriseGlow01,
    uMarineMistDensity: Number(clamp(0.22 + mist * 0.58 + rain * 0.16, 0, 0.96).toFixed(5)),
    uRainOvercast: Number(rain.toFixed(5)),
    uMoonPhase01: eph.lunarPhase01,
    uMoonVisibility,
    uStarVisibility,
    uTimeSec: Number(timeSec.toFixed(4)),
    textureVramMb: 0,
  });
}

export function buildM14SkyUniformDeclarationsGlsl(): string {
  return M14_SKY_UNIFORM_MANIFEST.map((u) => `uniform ${u.glslType} ${u.name};`).join('\n');
}

/**
 * Shared pure-math sky evaluation body compatible with both standalone GLSL ES 3.00
 * and Babylon.js 7 `ShaderMaterial` fragment shaders.
 */
export function buildM14SkyCoreFunctionsGlsl(): string {
  return `
float m14SkyHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float m14SkyHash31(vec3 p) {
  p = fract(p * vec3(103.1, 113.69, 137.87));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

float m14SkyVNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = m14SkyHash21(i);
  float b = m14SkyHash21(i + vec2(1.0, 0.0));
  float c = m14SkyHash21(i + vec2(0.0, 1.0));
  float d = m14SkyHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float m14SkyFbm(vec2 p) {
  float acc = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    acc += amp * m14SkyVNoise(p);
    p = rot * p * 2.03 + vec2(5.7, 3.3);
    amp *= 0.48;
  }
  return acc;
}

float m14RayleighPhase(float cosTheta) {
  return 0.0596831 * (1.0 + cosTheta * cosTheta);
}

float m14HenyeyGreensteinMiePhase(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(0.001, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 - g2) / (12.5663706 * denom * sqrt(denom));
}

vec3 evaluateM14ProceduralSkyColor(vec3 rawViewDir) {
  vec3 d = normalize(rawViewDir);
  vec3 s = normalize(uSunDir);
  vec3 mDir = normalize(uMoonDir);
  float elev = max(d.y, 0.0);
  float cosSun = dot(d, s);
  float sunPosDot = max(cosSun, 0.0);

  // 1. 24h Rayleigh zenith-to-horizon scattering + Chappuis-band ozone purple/magenta absorption (550-620nm)
  float opticalDepth = 1.0 / (elev + 0.14);
  float rayleighGrad = smoothstep(0.0, 0.78, elev);
  vec3 baseSky = mix(uHorizonScatterRgb, uZenithRayleighRgb * uRayleighScale, rayleighGrad);
  float rPhase = m14RayleighPhase(cosSun);
  baseSky *= (0.86 + 1.85 * rPhase);

  // Chappuis ozone band selectively absorbs green-yellow zenith wavelengths during twilight
  vec3 chappuisAbsorb = exp(-uChappuisOzone * opticalDepth * vec3(0.10, 0.48, 0.08));
  vec3 magentaVioletLift = vec3(0.42, 0.13, 0.48) * uChappuisOzone * smoothstep(0.02, 0.55, elev);
  baseSky = baseSky * mix(vec3(1.0), chappuisAbsorb, 0.65) + magentaVioletLift * 0.52;

  // 2. Pacific-East (+X) sunrise golden-pink azimuth belt & Henyey-Greenstein Mie forward aureole
  float eastHorizonAlign = max(d.x, 0.0) * exp(-elev * 5.4);
  vec3 pacificPinkGold = mix(vec3(1.00, 0.54, 0.46), vec3(1.00, 0.80, 0.52), sunPosDot);
  baseSky = mix(baseSky, pacificPinkGold, clamp(uPacificDawnGlow * (0.42 * eastHorizonAlign + 0.48 * pow(sunPosDot, 3.0) * exp(-elev * 4.5)), 0.0, 0.82));

  float miePhase = m14HenyeyGreensteinMiePhase(cosSun, clamp(uMieAnisotropyG, 0.55, 0.92));
  float mieStrength = clamp(miePhase * (0.14 * uMieTurbidity), 0.0, 2.2) * (1.0 - uRainOvercast * 0.85);
  float sunDiscCore = smoothstep(0.9988, 0.9997, cosSun) * 1.45 * smoothstep(-0.03, 0.04, s.y) * (1.0 - uRainOvercast * 0.92);
  vec3 solarTint = mix(vec3(1.0, 0.96, 0.88), vec3(1.0, 0.62, 0.40), clamp(1.0 - s.y * 1.8, 0.0, 1.0));
  solarTint = mix(solarTint, vec3(0.98, 0.52, 0.62), uChappuisOzone * 0.45);
  baseSky += solarTint * (mieStrength + sunDiscCore);

  // 3. Procedural Starfield Shimmer (strictly gated below -4 deg via uStarVisibility)
  if (uStarVisibility > 0.001 && d.y > 0.01) {
    vec3 starCell = floor(d * 190.0);
    float starSeed = m14SkyHash31(starCell);
    if (starSeed > 0.983) {
      vec3 cellCenter = normalize(starCell + vec3(0.5));
      float angDist = length(d - cellCenter) * 190.0;
      float starCore = smoothstep(0.42, 0.05, angDist);
      float twinkle = 0.72 + 0.28 * sin(uTimeSec * (2.2 + 3.5 * fract(starSeed * 37.0)) + starSeed * 62.8);
      vec3 starTint = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.92, 0.80), fract(starSeed * 91.7));
      float horizonFade = smoothstep(0.02, 0.22, elev);
      baseSky += starTint * starCore * twinkle * horizonFade * uStarVisibility * 1.15;
    }
  }

  // 4. Procedural Moon Disc + Lunar Phase Terminator Mask
  if (uMoonVisibility > 0.005 && d.y > -0.02) {
    float moonCos = dot(d, mDir);
    float moonHalo = pow(max(moonCos, 0.0), 42.0) * 0.16;
    float moonDisc = smoothstep(0.99915, 0.99945, moonCos);
    vec3 upRef = abs(mDir.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 moonRight = normalize(cross(upRef, mDir));
    float localX = dot(d - mDir * moonCos, moonRight) / 0.032;
    float terminator = -cos(clamp(uMoonPhase01, 0.0, 1.0) * 3.14159265);
    float phaseLit = smoothstep(terminator - 0.18, terminator + 0.18, localX);
    float maria = 0.84 + 0.16 * m14SkyVNoise(d.xz * 85.0);
    vec3 moonRgb = vec3(0.84, 0.90, 1.00) * maria;
    baseSky += moonRgb * (moonHalo + moonDisc * (0.10 + 0.90 * phaseLit) * 1.15) * uMoonVisibility;
  }

  // 5. Subtropical Cumulus / Storm Cloud Deck & Pacific Horizon Marine Mist Band
  if (d.y > -0.02) {
    float projY = max(d.y, 0.045) + 0.11;
    vec2 cloudUv = d.xz / projY + vec2(uTimeSec * 0.0025, -uTimeSec * 0.0014);
    float cMacro = m14SkyFbm(cloudUv * 0.80 + vec2(1.4, -2.1));
    float cSunOff = m14SkyFbm((cloudUv + s.xz * 0.06) * 0.80 + vec2(1.4, -2.1));
    float cFine = m14SkyFbm(cloudUv * 2.2 + vec2(-3.1, 4.8));
    float cThreshLo = 0.47 - uRainOvercast * 0.22;
    float cThreshHi = 0.77 - uRainOvercast * 0.16;
    float cloudMask = smoothstep(cThreshLo, cThreshHi, cMacro * 0.74 + cFine * 0.26);
    float cloudBand = smoothstep(0.012, 0.13, elev) * (1.0 - smoothstep(0.62, 0.96, elev));
    float finalCloudMask = cloudMask * cloudBand * mix(0.78, 0.96, uRainOvercast);

    float litTop = clamp(0.50 + (cMacro - cSunOff) * 3.2 + sunPosDot * 0.34 + elev * 0.22, 0.0, 1.0);
    vec3 dayCloudShadow = mix(vec3(0.45, 0.55, 0.68), vec3(0.22, 0.26, 0.33), uRainOvercast);
    vec3 dayCloudLit = mix(vec3(0.98, 0.98, 0.96), vec3(0.52, 0.57, 0.64), uRainOvercast);
    dayCloudLit = mix(dayCloudLit, vec3(1.00, 0.74, 0.54), max(uPacificDawnGlow, uChappuisOzone) * 0.68);
    dayCloudShadow = mix(dayCloudShadow, vec3(0.32, 0.20, 0.40), uChappuisOzone * 0.65);

    vec3 nightCloud = mix(vec3(0.045, 0.065, 0.105), vec3(0.085, 0.115, 0.175), litTop * (0.35 + 0.65 * uMoonVisibility));
    vec3 cloudRgb = mix(nightCloud, mix(dayCloudShadow, dayCloudLit, litTop), clamp(uDayFactor + max(uPacificDawnGlow, uChappuisOzone) * 0.65, 0.0, 1.0));
    baseSky = mix(baseSky, cloudRgb, finalCloudMask);

    // Pacific-East marine mist band hugging the ocean horizon
    float eastBias = 0.65 + 0.35 * max(d.x, 0.0);
    float mistFactor = exp(-elev * 12.5) * uMarineMistDensity * eastBias;
    baseSky = mix(baseSky, uMarineMistRgb, clamp(mistFactor, 0.0, 0.86));
  } else {
    vec3 seaBounce = mix(vec3(0.02, 0.04, 0.08), vec3(0.14, 0.28, 0.38), uDayFactor);
    baseSky = mix(baseSky, seaBounce, smoothstep(0.0, -0.20, d.y));
  }

  return max(baseSky, vec3(0.0));
}
`.trim();
}

export interface M14StandaloneGlslPair {
  readonly vertexGlslEs300: string;
  readonly fragmentGlslEs300: string;
}

/** Build standalone GLSL ES 3.00 (`#version 300 es`) sky dome shader pair. */
export function buildM14SkyAtmosphereGlslEs300(): M14StandaloneGlslPair {
  const vertexGlslEs300 = `#version 300 es
precision highp float;

in vec3 position;
uniform mat4 worldViewProjection;
out vec3 vSkyViewDir;

void main(void) {
  vSkyViewDir = normalize(position);
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

  const fragmentGlslEs300 = `#version 300 es
precision highp float;

in vec3 vSkyViewDir;
${buildM14SkyUniformDeclarationsGlsl()}
out vec4 fragColor;

${buildM14SkyCoreFunctionsGlsl()}

void main(void) {
  vec3 skyLinear = evaluateM14ProceduralSkyColor(vSkyViewDir);
  fragColor = vec4(skyLinear, 1.0);
}
`;

  return Object.freeze({
    vertexGlslEs300,
    fragmentGlslEs300,
  });
}

/**
 * Build Babylon.js 7 `Effect.ShadersStore`-ready vertex & fragment sources
 * (Babylon auto-injects `#version 300 es` on WebGL2 contexts when omitted).
 */
export function buildM14BabylonSkyShaderStorePair(): {
  readonly vertexSource: string;
  readonly fragmentSource: string;
  readonly uniformNames: readonly string[];
} {
  const vertexSource = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vSkyViewDir;
void main(void) {
  vSkyViewDir = normalize(position);
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`.trim();

  const fragmentSource = `
precision highp float;
varying vec3 vSkyViewDir;
${buildM14SkyUniformDeclarationsGlsl()}
${buildM14SkyCoreFunctionsGlsl()}
void main(void) {
  gl_FragColor = vec4(evaluateM14ProceduralSkyColor(vSkyViewDir), 1.0);
}
`.trim();

  return Object.freeze({
    vertexSource,
    fragmentSource,
    uniformNames: Object.freeze([
      'worldViewProjection',
      ...M14_SKY_UNIFORM_MANIFEST.map((u) => u.name),
    ]),
  });
}
