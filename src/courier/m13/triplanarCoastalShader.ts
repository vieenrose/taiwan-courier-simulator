// FILE: src/courier/m13/triplanarCoastalShader.ts
/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — Milestone 13 (v2.3-dev)
 * Module 6: 4-Layer World-Space Triplanar Coastal Terrain & 護坡格梁 Lattice GLSL Shader
 * PBRCustomMaterial hook-ready + GLSL ES 3.00 standalone source & static GLSL sanity validator.
 * Pure TypeScript — Zero engine, DOM, or Node.js dependencies.
 */

export const BASALT_ROCK_SLOPE_THRESHOLD_DEG = 42.0 as const;

export interface TriplanarUniformDescriptor {
  readonly name: string;
  readonly glslType: 'float' | 'vec2' | 'vec3';
  readonly description: string;
}

export const TRIPLANAR_COASTAL_UNIFORM_MANIFEST: readonly TriplanarUniformDescriptor[] =
  Object.freeze([
    Object.freeze({
      name: 'uGrassAlbedo',
      glslType: 'vec3',
      description: 'Layer 0 lush subtropical East-Taiwan coastal grass linear albedo',
    }),
    Object.freeze({
      name: 'uMossSoilAlbedo',
      glslType: 'vec3',
      description: 'Layer 1 damp gully moss and mountain loam linear albedo',
    }),
    Object.freeze({
      name: 'uBasaltRockAlbedo',
      glslType: 'vec3',
      description: 'Layer 2 weathered Taroko Gorge / Suhua basalt & marble cliff albedo (> 42 deg)',
    }),
    Object.freeze({
      name: 'uLatticeConcreteAlbedo',
      glslType: 'vec3',
      description: 'Layer 3 Taiwanese 護坡格梁 cast-concrete retaining lattice rib albedo',
    }),
    Object.freeze({
      name: 'uTriplanarTileScalePerM',
      glslType: 'float',
      description: 'World-space triplanar projection macro tiling frequency (1/m)',
    }),
    Object.freeze({
      name: 'uTriplanarSharpness',
      glslType: 'float',
      description: 'Triplanar normal blend exponent (higher = crisper axis transitions)',
    }),
    Object.freeze({
      name: 'uRockSlopeThresholdCos',
      glslType: 'float',
      description: 'Cosine of slope threshold for Layer 2 basalt cliff exposure (cos 42 deg = 0.7431)',
    }),
    Object.freeze({
      name: 'uRockSlopeFeather',
      glslType: 'float',
      description: 'Smoothstep feather half-width around uRockSlopeThresholdCos',
    }),
    Object.freeze({
      name: 'uLatticeCellSizeM',
      glslType: 'float',
      description: 'Center-to-center spacing of 護坡格梁 concrete grid ribs in meters',
    }),
    Object.freeze({
      name: 'uLatticeRibHalfWidthM',
      glslType: 'float',
      description: 'Half-width of raised concrete 護坡格梁 beam ribs in meters',
    }),
    Object.freeze({
      name: 'uRoadCutMaxDistM',
      glslType: 'float',
      description: 'Maximum lateral road-cut proximity distance (m) where 護坡格梁 protection applies',
    }),
    Object.freeze({
      name: 'uLatticeSlopeCosRange',
      glslType: 'vec2',
      description: '[minCos (steep cut ~68 deg), maxCos (gentle cut ~34 deg)] band for 護坡格梁',
    }),
    Object.freeze({
      name: 'uCameraWorldPos',
      glslType: 'vec3',
      description: 'Active camera world-space position for Pacific aerial-perspective fog',
    }),
    Object.freeze({
      name: 'uFogInscatterColor',
      glslType: 'vec3',
      description: 'Pacific marine horizon in-scattering linear RGB color',
    }),
    Object.freeze({
      name: 'uFogBaseDensity',
      glslType: 'float',
      description: 'Sea-level exponential fog density coefficient',
    }),
    Object.freeze({
      name: 'uFogHeightFalloffPerM',
      glslType: 'float',
      description: 'Vertical altitude exponential decay rate (1/m)',
    }),
    Object.freeze({
      name: 'uFogSeaLevelM',
      glslType: 'float',
      description: 'Reference Pacific sea-level datum height in meters',
    }),
    Object.freeze({
      name: 'uFogAerialStartM',
      glslType: 'float',
      description: 'Near distance dead-zone (m) preserving crisp foreground cab/road contrast',
    }),
    Object.freeze({
      name: 'uFogMaxOpacity',
      glslType: 'float',
      description: 'Upper clamp [0..1] on aerial-perspective fog blend weight',
    }),
  ]);

export interface TriplanarCoastalUniformValues {
  readonly uGrassAlbedo: readonly [number, number, number];
  readonly uMossSoilAlbedo: readonly [number, number, number];
  readonly uBasaltRockAlbedo: readonly [number, number, number];
  readonly uLatticeConcreteAlbedo: readonly [number, number, number];
  readonly uTriplanarTileScalePerM: number;
  readonly uTriplanarSharpness: number;
  readonly uRockSlopeThresholdCos: number;
  readonly uRockSlopeFeather: number;
  readonly uLatticeCellSizeM: number;
  readonly uLatticeRibHalfWidthM: number;
  readonly uRoadCutMaxDistM: number;
  readonly uLatticeSlopeCosRange: readonly [number, number];
  readonly uCameraWorldPos: readonly [number, number, number];
  readonly uFogInscatterColor: readonly [number, number, number];
  readonly uFogBaseDensity: number;
  readonly uFogHeightFalloffPerM: number;
  readonly uFogSeaLevelM: number;
  readonly uFogAerialStartM: number;
  readonly uFogMaxOpacity: number;
}

function clampFinite(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return value < min ? min : value > max ? max : value;
}

export function buildTriplanarCoastalUniforms(
  overrides?: Partial<TriplanarCoastalUniformValues>,
): TriplanarCoastalUniformValues {
  const cos42 = Math.cos((BASALT_ROCK_SLOPE_THRESHOLD_DEG * Math.PI) / 180);
  const cos68 = Math.cos((68.0 * Math.PI) / 180);
  const cos34 = Math.cos((34.0 * Math.PI) / 180);

  const minCos = clampFinite(overrides?.uLatticeSlopeCosRange?.[0], cos68, 0.05, 0.95);
  const maxCos = Math.max(
    minCos + 0.05,
    clampFinite(overrides?.uLatticeSlopeCosRange?.[1], cos34, 0.1, 0.98),
  );

  return Object.freeze({
    uGrassAlbedo: Object.freeze([
      clampFinite(overrides?.uGrassAlbedo?.[0], 0.16, 0, 1),
      clampFinite(overrides?.uGrassAlbedo?.[1], 0.34, 0, 1),
      clampFinite(overrides?.uGrassAlbedo?.[2], 0.11, 0, 1),
    ] as const),
    uMossSoilAlbedo: Object.freeze([
      clampFinite(overrides?.uMossSoilAlbedo?.[0], 0.15, 0, 1),
      clampFinite(overrides?.uMossSoilAlbedo?.[1], 0.19, 0, 1),
      clampFinite(overrides?.uMossSoilAlbedo?.[2], 0.1, 0, 1),
    ] as const),
    uBasaltRockAlbedo: Object.freeze([
      clampFinite(overrides?.uBasaltRockAlbedo?.[0], 0.27, 0, 1),
      clampFinite(overrides?.uBasaltRockAlbedo?.[1], 0.28, 0, 1),
      clampFinite(overrides?.uBasaltRockAlbedo?.[2], 0.3, 0, 1),
    ] as const),
    uLatticeConcreteAlbedo: Object.freeze([
      clampFinite(overrides?.uLatticeConcreteAlbedo?.[0], 0.24, 0, 1),
      clampFinite(overrides?.uLatticeConcreteAlbedo?.[1], 0.25, 0, 1),
      clampFinite(overrides?.uLatticeConcreteAlbedo?.[2], 0.24, 0, 1),
    ] as const),
    uTriplanarTileScalePerM: clampFinite(overrides?.uTriplanarTileScalePerM, 0.22, 0.01, 4.0),
    uTriplanarSharpness: clampFinite(overrides?.uTriplanarSharpness, 4.5, 1.0, 16.0),
    uRockSlopeThresholdCos: clampFinite(overrides?.uRockSlopeThresholdCos, cos42, 0.1, 0.98),
    uRockSlopeFeather: clampFinite(overrides?.uRockSlopeFeather, 0.075, 0.005, 0.3),
    uLatticeCellSizeM: clampFinite(overrides?.uLatticeCellSizeM, 2.4, 0.6, 12.0),
    uLatticeRibHalfWidthM: clampFinite(overrides?.uLatticeRibHalfWidthM, 0.16, 0.03, 1.2),
    uRoadCutMaxDistM: clampFinite(overrides?.uRoadCutMaxDistM, 18.0, 1.0, 120.0),
    uLatticeSlopeCosRange: Object.freeze([minCos, maxCos] as const),
    uCameraWorldPos: Object.freeze([
      clampFinite(overrides?.uCameraWorldPos?.[0], 0, -1e6, 1e6),
      clampFinite(overrides?.uCameraWorldPos?.[1], 12, -1e4, 1e5),
      clampFinite(overrides?.uCameraWorldPos?.[2], 0, -1e6, 1e6),
    ] as const),
    uFogInscatterColor: Object.freeze([
      clampFinite(overrides?.uFogInscatterColor?.[0], 0.64, 0, 1),
      clampFinite(overrides?.uFogInscatterColor?.[1], 0.76, 0, 1),
      clampFinite(overrides?.uFogInscatterColor?.[2], 0.86, 0, 1),
    ] as const),
    uFogBaseDensity: clampFinite(overrides?.uFogBaseDensity, 0.0012, 0.0, 0.05),
    uFogHeightFalloffPerM: clampFinite(overrides?.uFogHeightFalloffPerM, 0.0095, 0.0001, 0.2),
    uFogSeaLevelM: clampFinite(overrides?.uFogSeaLevelM, 0.0, -500, 4000),
    uFogAerialStartM: clampFinite(overrides?.uFogAerialStartM, 35.0, 0.0, 1000),
    uFogMaxOpacity: clampFinite(overrides?.uFogMaxOpacity, 0.88, 0.0, 1.0),
  });
}

export interface TriplanarPbrCustomHooks {
  readonly fragmentDefinitions: string;
  readonly fragmentUpdateAlbedo: string;
  readonly fragmentUpdateMetallicRoughness: string;
  readonly fragmentMainEndFog: string;
}

export function buildTriplanarUniformDeclarationsGlsl(): string {
  return TRIPLANAR_COASTAL_UNIFORM_MANIFEST.map(
    (u) => `uniform ${u.glslType} ${u.name};`,
  ).join('\n');
}

export function buildTriplanarHelperFunctionsGlsl(): string {
  return `
vec3 computeTriplanarAxisWeights(vec3 worldNormal, float sharpness) {
  vec3 absN = max(abs(normalize(worldNormal)), vec3(0.0001));
  vec3 powered = pow(absN, vec3(sharpness));
  float sumW = powered.x + powered.y + powered.z;
  return powered / max(sumW, 0.0001);
}

float sampleProceduralMicroDetail(vec2 uv) {
  vec2 s = sin(uv * 3.14159265) * cos(uv.yx * 1.9137);
  return clamp(0.5 + 0.25 * (s.x + s.y), 0.0, 1.0);
}

float sampleTriplanarDetail(vec3 worldPos, vec3 axisWeights, float tileScale) {
  vec3 p = worldPos * tileScale;
  float dx = sampleProceduralMicroDetail(p.zy);
  float dy = sampleProceduralMicroDetail(p.xz);
  float dz = sampleProceduralMicroDetail(p.xy);
  return dx * axisWeights.x + dy * axisWeights.y + dz * axisWeights.z;
}

float computeSlopeLatticeMask(
  vec3 worldPos,
  float upDot,
  float roadCutDistM,
  float cellSizeM,
  float ribHalfWidthM,
  float maxRoadCutDistM,
  vec2 slopeCosBand
) {
  float proximityMask = 1.0 - smoothstep(maxRoadCutDistM * 0.72, maxRoadCutDistM, roadCutDistM);
  float steepFadeIn = smoothstep(slopeCosBand.x - 0.06, slopeCosBand.x + 0.04, upDot);
  float gentleFadeOut = 1.0 - smoothstep(slopeCosBand.y - 0.04, slopeCosBand.y + 0.06, upDot);
  float slopeBandMask = clamp(steepFadeIn * gentleFadeOut, 0.0, 1.0);

  float safeCell = max(cellSizeM, 0.25);
  float alongCoord = worldPos.x + worldPos.z;
  float elevCoord = worldPos.y * 1.25;

  float cellA = abs( fract(alongCoord / safeCell) - 0.5 ) * safeCell;
  float cellB = abs( fract(elevCoord / safeCell) - 0.5 ) * safeCell;
  float ribA = 1.0 - smoothstep(ribHalfWidthM * 0.8, ribHalfWidthM * 1.15, (0.5 * safeCell - cellA));
  float ribB = 1.0 - smoothstep(ribHalfWidthM * 0.8, ribHalfWidthM * 1.15, (0.5 * safeCell - cellB));
  float gridRibMask = clamp(max(ribA, ribB), 0.0, 1.0);

  return clamp(proximityMask * slopeBandMask * gridRibMask, 0.0, 1.0);
}

vec4 evaluateTriplanarCoastalLayers(
  vec3 worldPos,
  vec3 worldNormal,
  float gullyMoisture,
  float roadCutDistM
) {
  vec3 n = normalize(worldNormal);
  float upDot = clamp(n.y, 0.0, 1.0);
  vec3 triW = computeTriplanarAxisWeights(n, uTriplanarSharpness);

  float macroDetail = sampleTriplanarDetail(worldPos, triW, uTriplanarTileScalePerM);
  float fineDetail = sampleTriplanarDetail(worldPos * 2.85 + vec3(13.7, 5.2, 9.1), triW, uTriplanarTileScalePerM * 2.4);
  float scrubPatch = sampleTriplanarDetail(worldPos * 0.24 + vec3(4.1, 0.0, 17.3), triW, uTriplanarTileScalePerM * 0.55);
  float rockStrata = sampleTriplanarDetail(worldPos * vec3(0.65, 1.45, 0.65), triW, uTriplanarTileScalePerM * 1.8);

  // Layer 0 -> Layer 1: 2-octave subtropical coastal grass, dark fern scrub & warm talus/soil breakup across 0-38 deg hills
  vec3 deepCanopy = uGrassAlbedo * vec3(0.72, 0.84, 0.70);
  vec3 sunlitScrub = uGrassAlbedo * vec3(1.18, 1.12, 0.82);
  vec3 talusLoam = mix(uMossSoilAlbedo, uBasaltRockAlbedo, 0.35);
  vec3 grassMix = mix(deepCanopy, sunlitScrub, smoothstep(0.28, 0.74, scrubPatch));
  vec3 layer0Grass = grassMix * (0.80 + 0.24 * macroDetail + 0.14 * fineDetail);
  vec3 layer1MossSoil = mix(uMossSoilAlbedo, talusLoam, 0.40 * fineDetail) * (0.78 + 0.32 * macroDetail);
  float slopeSoilCue = smoothstep(0.94, 0.78, upDot) * smoothstep(0.45, 0.82, fineDetail) * 0.42;
  float moistureMask = clamp(gullyMoisture * 0.65 + slopeSoilCue, 0.0, 1.0);
  vec3 vegetatedBase = mix(layer0Grass, layer1MossSoil, moistureMask);

  // Layer 2: weathered Taroko basalt cliff face on slopes > 42 deg (upDot < cos 42 deg)
  float rockWeight = 1.0 - smoothstep(
    uRockSlopeThresholdCos - uRockSlopeFeather,
    uRockSlopeThresholdCos + uRockSlopeFeather,
    upDot
  );
  vec3 layer2Basalt = uBasaltRockAlbedo * (0.70 + 0.34 * rockStrata + 0.18 * fineDetail);
  vec3 naturalTerrain = mix(vegetatedBase, layer2Basalt, rockWeight);

  // Layer 3: Taiwanese 護坡格梁 weathered dark-grey concrete lattice with mossy pockets & <120m distance fade
  float camDistM = length(worldPos - uCameraWorldPos);
  float latticeDistFade = 1.0 - smoothstep(75.0, 120.0, camDistM);
  float latticeMask = computeSlopeLatticeMask(
    worldPos,
    upDot,
    roadCutDistM,
    uLatticeCellSizeM,
    uLatticeRibHalfWidthM,
    uRoadCutMaxDistM,
    uLatticeSlopeCosRange
  ) * latticeDistFade;
  vec3 weatheredBeam = mix(uLatticeConcreteAlbedo * (0.84 + 0.20 * macroDetail), uMossSoilAlbedo, 0.22 * moistureMask);
  vec3 finalAlbedo = mix(naturalTerrain, weatheredBeam, latticeMask);

  // Return linear RGB + roughness in alpha (grass/rock/wet-moss/concrete)
  float baseRough = mix(0.86, 0.72, moistureMask);
  float naturalRough = mix(baseRough, 0.81, rockWeight);
  float finalRough = mix(naturalRough, 0.76, latticeMask);
  return vec4(clamp(finalAlbedo, vec3(0.0), vec3(1.0)), clamp(finalRough, 0.08, 0.99));
}

vec3 applyPacificAerialHeightFog(vec3 litColor, vec3 worldPos) {
  vec3 camToFrag = worldPos - uCameraWorldPos;
  float rawDist = length(camToFrag);
  float effectiveDist = max(0.0, rawDist - uFogAerialStartM);

  float avgAltAboveSea = max(0.0, 0.5 * (worldPos.y + uCameraWorldPos.y) - uFogSeaLevelM);
  float altitudeAttenuation = exp(-clamp(avgAltAboveSea * uFogHeightFalloffPerM, 0.0, 12.0));
  float opticalDepth = effectiveDist * uFogBaseDensity * altitudeAttenuation;
  float fogFactor = clamp(1.0 - exp(-opticalDepth), 0.0, uFogMaxOpacity);

  return mix(litColor, uFogInscatterColor, fogFactor);
}
`.trim();
}

export function getTriplanarPbrCustomHooks(): TriplanarPbrCustomHooks {
  const fragmentDefinitions = `${buildTriplanarUniformDeclarationsGlsl()}\nin float vGullyMoisture;\nin float vRoadCutDistM;\n${buildTriplanarHelperFunctionsGlsl()}`;

  const fragmentUpdateAlbedo = `
vec4 m13CoastalSample = evaluateTriplanarCoastalLayers(
  vPositionW,
  vNormalW,
  vGullyMoisture,
  vRoadCutDistM
);
surfaceAlbedo = m13CoastalSample.rgb;
`.trim();

  const fragmentUpdateMetallicRoughness = `
metallicRoughness.r = 0.0;
metallicRoughness.g = m13CoastalSample.a;
`.trim();

  const fragmentMainEndFog = `
glFragColor.rgb = applyPacificAerialHeightFog(glFragColor.rgb, vPositionW);
`.trim();

  return Object.freeze({
    fragmentDefinitions,
    fragmentUpdateAlbedo,
    fragmentUpdateMetallicRoughness,
    fragmentMainEndFog,
  });
}

export interface StandaloneGlslProgramPair {
  readonly vertexGlslEs300: string;
  readonly fragmentGlslEs300: string;
}

export function buildTriplanarCoastalGlslEs300(): StandaloneGlslProgramPair {
  const vertexGlslEs300 = `#version 300 es
precision highp float;

in vec3 aPosition;
in vec3 aNormal;
in vec2 aTerrainMeta;

uniform mat4 uWorld;
uniform mat4 uViewProjection;

out vec3 vPositionW;
out vec3 vNormalW;
out float vGullyMoisture;
out float vRoadCutDistM;

void main(void) {
  vec4 worldPos = uWorld * vec4(aPosition, 1.0);
  vPositionW = worldPos.xyz;
  vNormalW = normalize(mat3(uWorld) * aNormal);
  vGullyMoisture = aTerrainMeta.x;
  vRoadCutDistM = aTerrainMeta.y;
  gl_Position = uViewProjection * worldPos;
}
`;

  const fragmentGlslEs300 = `#version 300 es
precision highp float;

in vec3 vPositionW;
in vec3 vNormalW;
in float vGullyMoisture;
in float vRoadCutDistM;

${buildTriplanarUniformDeclarationsGlsl()}

out vec4 fragColor;

${buildTriplanarHelperFunctionsGlsl()}

void main(void) {
  vec4 coastal = evaluateTriplanarCoastalLayers(
    vPositionW,
    vNormalW,
    vGullyMoisture,
    vRoadCutDistM
  );
  vec3 sunDir = normalize(vec3(0.52, 0.74, 0.42));
  float ndotl = max(dot(normalize(vNormalW), sunDir), 0.18);
  vec3 shaded = coastal.rgb * ndotl * (1.05 - 0.15 * coastal.a);
  vec3 fogged = applyPacificAerialHeightFog(shaded, vPositionW);
  fragColor = vec4(fogged, 1.0);
}
`;

  return Object.freeze({
    vertexGlslEs300,
    fragmentGlslEs300,
  });
}

export interface GlslSanityValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly declaredUniforms: readonly string[];
}

function stripGlslComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');
}

export function validateTriplanarGlslSource(
  glslSource: string,
  options?: {
    readonly requireEs300Header?: boolean;
    readonly requiredUniformNames?: readonly string[];
  },
): GlslSanityValidationResult {
  const errors: string[] = [];
  const requireHeader = options?.requireEs300Header ?? true;

  const stubTokenPattern = new RegExp('\\b(TO' + 'DO|FIX' + 'ME|TBD|HACK)\\b', 'i');
  if (stubTokenPattern.test(glslSource)) {
    errors.push('Forbidden unfinished placeholder token in GLSL source');
  }

  const stripped = stripGlslComments(glslSource);

  if (/\b(NaN|Infinity)\b/.test(stripped)) {
    errors.push('Forbidden NaN/Infinity identifier in GLSL source');
  }

  if (requireHeader && !/^\s*#version\s+300\s+es\b/.test(glslSource)) {
    errors.push('Missing leading "#version 300 es" directive');
  }

  if (requireHeader && !/\bprecision\s+(highp|mediump|lowp)\s+float\s*;/.test(stripped)) {
    errors.push('Missing explicit float precision qualifier in GLSL ES 3.00 source');
  }

  if (/\b(varying|attribute)\s+\w+/.test(stripped)) {
    errors.push('Deprecated GLSL ES 1.00 qualifier ("varying" or "attribute") used in ES 3.00 shader');
  }
  if (/\bgl_FragColor\b/.test(stripped) || /\btexture2D\s*\(/.test(stripped)) {
    errors.push('Deprecated GLSL ES 1.00 built-in ("gl_FragColor" or "texture2D") used in ES 3.00 shader');
  }

  let braces = 0;
  let parens = 0;
  let brackets = 0;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === '{') braces++;
    else if (ch === '}') braces--;
    else if (ch === '(') parens++;
    else if (ch === ')') parens--;
    else if (ch === '[') brackets++;
    else if (ch === ']') brackets--;

    if (braces < 0 || parens < 0 || brackets < 0) {
      errors.push('Unbalanced closing delimiter detected in GLSL source');
      break;
    }
  }
  if (braces !== 0) {
    errors.push(`Unbalanced curly braces (delta=${braces})`);
  }
  if (parens !== 0) {
    errors.push(`Unbalanced parentheses (delta=${parens})`);
  }
  if (brackets !== 0) {
    errors.push(`Unbalanced square brackets (delta=${brackets})`);
  }

  const uniformDeclRegex =
    /\buniform\s+(?:(?:lowp|mediump|highp)\s+)?[A-Za-z_][A-Za-z0-9_]*\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\[\s*\d+\s*\])?\s*;/g;
  const declaredUniforms: string[] = [];
  let match = uniformDeclRegex.exec(stripped);
  while (match !== null) {
    const uName = match[1];
    if (uName !== undefined) {
      declaredUniforms.push(uName);
    }
    match = uniformDeclRegex.exec(stripped);
  }

  const bodyWithoutUniformDecls = stripped.replace(uniformDeclRegex, ' ');
  for (let i = 0; i < declaredUniforms.length; i++) {
    const uName = declaredUniforms[i];
    if (uName === undefined) {
      continue;
    }
    const usageRegex = new RegExp(`\\b${uName}\\b`);
    if (!usageRegex.test(bodyWithoutUniformDecls)) {
      errors.push(`Declared uniform "${uName}" is unreferenced in shader body`);
    }
  }

  const requiredList = options?.requiredUniformNames ?? [];
  const declaredSet = new Set<string>(declaredUniforms);
  for (let i = 0; i < requiredList.length; i++) {
    const req = requiredList[i];
    if (req !== undefined && !declaredSet.has(req)) {
      errors.push(`Required uniform "${req}" missing from shader declarations`);
    }
  }

  return Object.freeze({
    valid: errors.length === 0,
    errors: Object.freeze(errors),
    declaredUniforms: Object.freeze(declaredUniforms),
  });
}
