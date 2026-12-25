import {
  Scene, MeshBuilder, StandardMaterial, PBRMaterial, DynamicTexture, Color3, Texture,
  RawCubeTexture, Constants, Mesh, Vector3, VertexData,
} from "@babylonjs/core";
import { IS_AA_MODE } from "./quality";
import { buildM13ProceduralCoastalSkyDome } from "./rendering/m13AaRuntime";

/**
 * Default East Taiwan morning coastal sun (~10:15 AM, ~36 deg elevation over ESE Pacific).
 * High enough that truck, trailer, bridge arch, building, and tree shadows land squarely
 * across highway asphalt, bridge decks, and depot aprons rather than stretching off-screen!
 */
export const SUN_POS = new Vector3(0.72, 0.59, -0.365).normalize();
/** Direction the sun light travels (from sun toward world). */
export const SUN_TRAVEL = SUN_POS.scale(-1);

const TAU = Math.PI * 2;

function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return ((s >>> 0) / 4294967296);
  };
}

function hash2(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmWrapX(u: number, v: number, freqX: number, freqY: number): number {
  // Seam-free periodic value noise along X (azimuthal wrap) via sin/cos embedding
  const ang = u * TAU;
  const px = Math.cos(ang) * freqX * 0.42;
  const py = Math.sin(ang) * freqX * 0.42;
  const pz = v * freqY;
  const n1 = vnoise(px + pz * 0.35 + 11.3, py - pz * 0.65 + 4.7);
  const n2 = vnoise(px * 2.1 - pz * 0.72 + 23.1, py * 2.1 + pz * 1.15 - 8.4);
  const n3 = vnoise(px * 4.3 + pz * 1.6 - 5.2, py * 4.3 - pz * 2.2 + 19.8);
  const n4 = vnoise(px * 8.5 - pz * 3.1 + 3.1, py * 8.5 + pz * 3.8 - 14.2);
  return n1 * 0.50 + n2 * 0.27 + n3 * 0.15 + n4 * 0.08;
}

export interface AtmosphereKeyframeDef {
  readonly hour: number;
  readonly name: "Dawn" | "Noon" | "Golden Hour" | "Dusk" | "Night";
  readonly horizon: readonly [number, number, number];
  readonly fog: readonly [number, number, number];
  readonly skyTint: readonly [number, number, number];
  readonly dayFactor: number;
  readonly twilight: number;
}

/** 5 named atmosphere LUT keyframes (plus midnight/dawn holds) cycled across 24 h. */
export const ATMOSPHERE_KEYFRAMES: readonly AtmosphereKeyframeDef[] = Object.freeze([
  { hour: 0.0, name: "Night", horizon: [0.055, 0.085, 0.145], fog: [0.05, 0.075, 0.13], skyTint: [0.008, 0.017, 0.044], dayFactor: 0.0, twilight: 0.0 },
  { hour: 4.7, name: "Night", horizon: [0.055, 0.085, 0.145], fog: [0.05, 0.075, 0.13], skyTint: [0.008, 0.017, 0.044], dayFactor: 0.0, twilight: 0.0 },
  { hour: 6.0, name: "Dawn", horizon: [0.80, 0.64, 0.55], fog: [0.76, 0.63, 0.56], skyTint: [0.80, 0.64, 0.58], dayFactor: 0.36, twilight: 0.88 },
  { hour: 8.4, name: "Noon", horizon: [0.70, 0.80, 0.88], fog: [0.69, 0.79, 0.87], skyTint: [0.97, 0.98, 1.0], dayFactor: 0.94, twilight: 0.02 },
  { hour: 12.5, name: "Noon", horizon: [0.71, 0.81, 0.88], fog: [0.69, 0.79, 0.87], skyTint: [1.0, 1.0, 1.0], dayFactor: 1.0, twilight: 0.0 },
  { hour: 15.4, name: "Golden Hour", horizon: [0.88, 0.74, 0.54], fog: [0.84, 0.71, 0.54], skyTint: [1.0, 0.86, 0.66], dayFactor: 0.78, twilight: 0.42 },
  { hour: 16.9, name: "Golden Hour", horizon: [0.93, 0.62, 0.38], fog: [0.87, 0.60, 0.42], skyTint: [1.0, 0.62, 0.36], dayFactor: 0.48, twilight: 0.86 },
  { hour: 18.4, name: "Dusk", horizon: [0.72, 0.44, 0.38], fog: [0.60, 0.41, 0.39], skyTint: [0.52, 0.36, 0.42], dayFactor: 0.16, twilight: 0.72 },
  { hour: 19.8, name: "Night", horizon: [0.10, 0.13, 0.20], fog: [0.08, 0.11, 0.18], skyTint: [0.025, 0.035, 0.075], dayFactor: 0.02, twilight: 0.12 },
  { hour: 21.5, name: "Night", horizon: [0.055, 0.085, 0.145], fog: [0.05, 0.075, 0.13], skyTint: [0.008, 0.017, 0.044], dayFactor: 0.0, twilight: 0.0 },
  { hour: 24.0, name: "Night", horizon: [0.055, 0.085, 0.145], fog: [0.05, 0.075, 0.13], skyTint: [0.008, 0.017, 0.044], dayFactor: 0.0, twilight: 0.0 },
]);

/** Named atmosphere phase for HUD clock / QA ("Dawn" | "Noon" | "Golden Hour" | "Dusk" | "Night"). */
export function atmospherePhaseName(hours: number): "Dawn" | "Noon" | "Golden Hour" | "Dusk" | "Night" {
  const h = ((hours % 24) + 24) % 24;
  if (h >= 4.7 && h < 7.6) return "Dawn";
  if (h >= 7.6 && h < 15.1) return "Noon";
  if (h >= 15.1 && h < 17.7) return "Golden Hour";
  if (h >= 17.7 && h < 19.8) return "Dusk";
  return "Night";
}

function sampleAtmosphereKeyframes(h: number): { horizon: Color3; fog: Color3; skyTint: Color3; dayFactor: number; twilight: number } {
  const keys = ATMOSPHERE_KEYFRAMES;
  let a = keys[0], b = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (h >= keys[i].hour && h <= keys[i + 1].hour) { a = keys[i]; b = keys[i + 1]; break; }
  }
  const span = b.hour - a.hour;
  const raw = span > 0 ? (h - a.hour) / span : 0;
  const t = raw * raw * (3 - 2 * raw);
  const col = (pa: readonly [number, number, number], pb: readonly [number, number, number]) =>
    new Color3(pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t);
  return {
    horizon: col(a.horizon, b.horizon),
    fog: col(a.fog, b.fog),
    skyTint: col(a.skyTint, b.skyTint),
    dayFactor: a.dayFactor + (b.dayFactor - a.dayFactor) * t,
    twilight: a.twilight + (b.twilight - a.twilight) * t,
  };
}

export interface SkyAtmosphereState {
  sunDirToSky: Vector3;
  sunTravel: Vector3;
  sunElevationDeg: number;
  dayFactor: number;       // 0 at deep night, 1 at full daytime
  twilightFactor: number;  // peaks near dawn/dusk
  /** Phase 10: coastal/rift-valley mist factor [0..1] blended into fog & horizon. */
  mistFactor: number;
  horizonColor: Color3;
  fogColor: Color3;
  skyTint: Color3;
}

/**
 * Compute continuous 24h East Taiwan solar arc and humid coastal atmospheric colors.
 * `hours` in [0, 24):
 *  - 06:00 sunrise over the Pacific (+X East)
 *  - 10:15 default crisp coastal daylight (~36 deg elevation)
 *  - 12:30 midday high sun (~66 deg elevation)
 *  - 18:15 golden sunset behind Central Mountain Range (-X West)
 *  - 21:00..04:30 moonlit starry Pacific night
 */
export function computeSkyAtmosphere(hours: number, rainIntensity = 0, mistFactor = 0): SkyAtmosphereState {
  const h = ((hours % 24) + 24) % 24;
  const rain = Math.max(0, Math.min(1, rainIntensity));
  const mist = Math.max(0, Math.min(1, Number.isFinite(mistFactor) ? mistFactor : 0));

  // Solar hour angle: 0 at 06:00 (East horizon), PI/2 at 12:00 (Zenith-South), PI at 18:00 (West horizon)
  const dayPhase = ((h - 6.0) / 12.0) * Math.PI;
  const sinElev = Math.sin(dayPhase);
  const cosAz = Math.cos(dayPhase);

  // Tilt East Taiwan subtropical solar arc slightly southward (-Z) so midday sits at ~64 deg
  const sunX = cosAz * 0.92;
  const sunY = sinElev * 0.88;
  const sunZ = -0.34 - Math.max(0, sinElev) * 0.12;
  const rawSunToSky = new Vector3(sunX, sunY, sunZ).normalize();
  const sunElevationDeg = (Math.asin(Math.max(-1, Math.min(1, rawSunToSky.y))) * 180) / Math.PI;

  // Phase 7: 5-keyframe atmosphere LUT (Dawn / Noon / Golden Hour / Dusk / Night)
  // cyclically interpolated across the compressed dynamic 24h clock.
  const kf = sampleAtmosphereKeyframes(h);
  let dayFactor = kf.dayFactor;
  let twilightFactor = kf.twilight * (1 - rain * 0.72);
  // Keep solar elevation continuity (sun disc / moon arc still driven by exact solar formula)
  dayFactor = Math.max(dayFactor, Math.max(0, Math.min(1, (sunElevationDeg + 2) / 16)) * 0.42) * (1 - rain * 0.16);

  // Keep directional shadow caster above a safe minimum angle when lighting sun/moon
  const activeToSky = rawSunToSky.y > 0.10
    ? rawSunToSky.clone()
    : new Vector3(-rawSunToSky.x * 0.7, Math.max(0.32, Math.abs(rawSunToSky.y) + 0.25), -rawSunToSky.z * 0.7).normalize();

  const horizonColor = kf.horizon.clone();
  const rainHorizon = new Color3(0.46, 0.52, 0.57);
  Color3.LerpToRef(horizonColor, rainHorizon, rain * (0.28 + 0.56 * dayFactor), horizonColor);

  // Fog samples the lower humid coastal horizon directly for seamless aerial perspective
  const fogColor = kf.fog.clone();
  Color3.LerpToRef(fogColor, rainHorizon, rain * (0.25 + 0.5 * dayFactor), fogColor);
  if (dayFactor > 0.2) {
    fogColor.r = fogColor.r * 0.96;
    fogColor.g = fogColor.g * 0.99;
    fogColor.b = Math.min(1, fogColor.b * 1.02);
  }

  const skyTint = kf.skyTint.clone();
  const rainTint = new Color3(0.26, 0.30, 0.34);
  Color3.LerpToRef(skyTint, rainTint, rain * (0.45 + 0.45 * dayFactor), skyTint);

  // Phase 10: East Taiwan coastal sea-mist / Rift Valley mountain mist layer.
  // Mist pulls horizon, fog and sky toward a cool humid silver-blue veil while
  // retaining night darkness (never glowing white at midnight).
  if (mist > 0.001) {
    const dayLum = Math.max(0.07, dayFactor);
    const mistHorizon = new Color3(0.64 * dayLum, 0.71 * dayLum, 0.78 * dayLum);
    const mistFog = new Color3(0.60 * dayLum, 0.68 * dayLum, 0.75 * dayLum);
    const mistTint = new Color3(0.52 * dayLum, 0.58 * dayLum, 0.64 * dayLum);
    Color3.LerpToRef(horizonColor, mistHorizon, mist * 0.58, horizonColor);
    Color3.LerpToRef(fogColor, mistFog, mist * 0.66, fogColor);
    Color3.LerpToRef(skyTint, mistTint, mist * 0.50, skyTint);
    dayFactor = dayFactor * (1 - mist * 0.10);
    twilightFactor *= 1 - mist * 0.55;
  }

  return {
    sunDirToSky: rawSunToSky,
    sunTravel: activeToSky.scale(-1).normalize(),
    sunElevationDeg,
    dayFactor,
    twilightFactor,
    mistFactor: mist,
    horizonColor,
    fogColor,
    skyTint,
  };
}

export interface SkyRig {
  readonly dome: Mesh;
  readonly sunDisc: Mesh;
  readonly moonDisc: Mesh;
  readonly starDome: Mesh;
  readonly material: PBRMaterial;
  update(hours: number, rainIntensity: number, atmo?: SkyAtmosphereState): void;
}

/**
 * Paint a 2048x1024 seamless Pacific coastal cloud skybox:
 *  - Crisp humid subtropical azure zenith -> clean misty blue-grey coastal horizon (zero muddy brown!)
 *  - Multi-layered sunlit Pacific cumulus towers with soft silver-blue undersides
 *  - Mountain-hugging low coastal stratus / ridge cloud banks
 *  - High feathery subtropical cirrus streaks
 */
function buildCloudSkyTexture(scene: Scene): DynamicTexture {
  const W = 2048;
  const H = 1024;
  const tex = new DynamicTexture("skyPacificCloudTex", { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const horizonY = H * 0.5;

  // Note on Babylon CreateSphere UV with DynamicTexture(invertY=true):
  //   canvas y = 0..H/2 -> below horizon
  //   canvas y = H/2    -> horizon (0 deg)
  //   canvas y = H      -> zenith (+90 deg)
  const belowGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  belowGrad.addColorStop(0.0, "#354b58");
  belowGrad.addColorStop(0.68, "#6e8897");
  belowGrad.addColorStop(1.0, "#b4cad8");
  ctx.fillStyle = belowGrad;
  ctx.fillRect(0, 0, W, horizonY);

  const skyGrad = ctx.createLinearGradient(0, horizonY, 0, H);
  skyGrad.addColorStop(0.00, "#b6ccd9"); // clean humid blue-grey coastal horizon
  skyGrad.addColorStop(0.06, "#9fc0d7");
  skyGrad.addColorStop(0.16, "#7aaad0");
  skyGrad.addColorStop(0.36, "#4d89be");
  skyGrad.addColorStop(0.65, "#2b67a5");
  skyGrad.addColorStop(1.00, "#194a85"); // deep subtropical Pacific zenith
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, horizonY, W, H - horizonY);

  // Pixel-accurate volumetric-feeling procedural cloud layer (cumulus banks + ridge clouds + high cirrus)
  const img = ctx.getImageData(0, horizonY, W, H - horizonY);
  const d = img.data;
  const skyH = H - horizonY;

  for (let row = 0; row < skyH; row++) {
    const v = row / (skyH - 1); // 0 = horizon, 1 = zenith
    const elevAngle = v * (Math.PI * 0.5);
    const sinE = Math.sin(elevAngle);
    const cosE = Math.cos(elevAngle);

    // Horizon aerial mist fade so clouds blend smoothly into humid Pacific distance
    const horizonMist = Math.exp(-v * 11.5);
    // Low mountain-hugging coastal ridge cloud band (elev ~ 4..18 deg)
    const ridgeBand = Math.exp(-Math.pow((v - 0.13) / 0.085, 2));
    // Mid-altitude Pacific cumulus deck (elev ~ 12..58 deg)
    const cumulusBand = Math.exp(-Math.pow((v - 0.34) / 0.22, 2));
    // High cirrus veil (elev ~ 32..82 deg)
    const cirrusBand = Math.exp(-Math.pow((v - 0.58) / 0.26, 2));

    for (let x = 0; x < W; x++) {
      const u = x / W;
      const az = u * TAU;
      const dx = Math.cos(az) * cosE;
      const dz = Math.sin(az) * cosE;
      const dy = sinE;

      // Sun lighting alignment for cloud tops & silver lining
      const sunDot = Math.max(0, dx * SUN_POS.x + dy * SUN_POS.y + dz * SUN_POS.z);

      // 1) Cumulus towers: billowy fBM with directional self-shadow offset toward the sun
      const cRaw = fbmWrapX(u, v * 1.55, 6.2, 5.2);
      const cSampleSun = fbmWrapX(u + 0.008, v * 1.55 + 0.018, 6.2, 5.2);
      const cMask = Math.max(0, Math.min(1, (cRaw - 0.485) * 4.4)) * cumulusBand;
      // Bright sunlit billow tops vs cool humid slate-blue cloud undersides
      const cShadow = Math.max(0, Math.min(1, 0.56 + (cRaw - cSampleSun) * 4.2 + (v - 0.16) * 0.65 + sunDot * 0.28));

      // 2) Low coastal & mountain ridge cloud banks (soft horizontal stratus puffs hugging East Taiwan ranges)
      const rRaw = fbmWrapX(u + 0.23, v * 2.8, 9.0, 9.5);
      const rMask = Math.max(0, Math.min(1, (rRaw - 0.45) * 3.4)) * ridgeBand * 0.72;

      // 3) High delicate subtropical cirrus streaks
      const ciRaw = fbmWrapX(u * 1.0 + 0.51, v * 4.2, 4.5, 11.0);
      const ciMask = Math.max(0, Math.min(1, (ciRaw - 0.54) * 3.8)) * cirrusBand * 0.34;

      const idx = (row * W + x) * 4;
      let r = d[idx];
      let g = d[idx + 1];
      let b = d[idx + 2];

      // Subtle atmospheric scattering halo around the sun
      const halo = Math.pow(sunDot, 10) * 26 + Math.pow(sunDot, 48) * 34;
      r = Math.min(255, r + halo * 1.05);
      g = Math.min(255, g + halo * 0.96);
      b = Math.min(255, b + halo * 0.76);

      // Composite high cirrus
      if (ciMask > 0.002) {
        const cr = 236 + sunDot * 16;
        const cg = 241 + sunDot * 12;
        const cb = 248 + sunDot * 6;
        r = r * (1 - ciMask) + cr * ciMask;
        g = g * (1 - ciMask) + cg * ciMask;
        b = b * (1 - ciMask) + cb * ciMask;
      }

      // Composite ridge clouds
      if (rMask > 0.002) {
        const rr = 204 + sunDot * 28;
        const rg = 216 + sunDot * 22;
        const rb = 228 + sunDot * 14;
        r = r * (1 - rMask) + rr * rMask;
        g = g * (1 - rMask) + rg * rMask;
        b = b * (1 - rMask) + rb * rMask;
      }

      // Composite layered Pacific cumulus
      if (cMask > 0.002) {
        const baseR = 152 + cShadow * 96 + Math.pow(sunDot, 4) * 14;
        const baseG = 166 + cShadow * 84 + Math.pow(sunDot, 4) * 10;
        const baseB = 186 + cShadow * 66 + Math.pow(sunDot, 4) * 4;
        const a = Math.min(0.95, cMask * 1.12);
        r = r * (1 - a) + Math.min(255, baseR) * a;
        g = g * (1 - a) + Math.min(255, baseG) * a;
        b = b * (1 - a) + Math.min(255, baseB) * a;
      }

      // Soft humid coastal blue-grey horizon haze blending seamlessly into scene.fogColor
      if (horizonMist > 0.003) {
        const m = horizonMist * 0.78;
        r = r * (1 - m) + 182 * m;
        g = g * (1 - m) + 206 * m;
        b = b * (1 - m) + 224 * m;
      }

      d[idx] = Math.max(0, Math.min(255, Math.round(r)));
      d[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      d[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
    }
  }
  ctx.putImageData(img, 0, horizonY);

  // Add subtle painter-soft bright cumulus crest accents (periodic in X so zero seam)
  const r = rng(55109);
  for (let i = 0; i < 42; i++) {
    const cx = r() * W;
    const cy = horizonY + skyH * (0.10 + r() * 0.38);
    const rx = 55 + r() * 140;
    const ry = 14 + r() * 34;
    const drawPuff = (px: number) => {
      const grad = ctx.createRadialGradient(px, cy + ry * 0.28, ry * 0.12, px, cy, rx);
      grad.addColorStop(0.0, "rgba(255,254,250,0.22)");
      grad.addColorStop(0.55, "rgba(232,240,248,0.10)");
      grad.addColorStop(1.0, "rgba(210,224,238,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, cy, rx, ry, 0, 0, TAU);
      ctx.fill();
    };
    drawPuff(cx);
    if (cx - rx < 0) drawPuff(cx + W);
    if (cx + rx > W) drawPuff(cx - W);
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  tex.update();
  return tex;
}

/** Build subtle upper-hemisphere starfield mesh (1 draw call, visible only at twilight/night). */
function buildStarDome(scene: Scene): { mesh: Mesh; mat: StandardMaterial } {
  const r = rng(88421);
  const count = 420;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const R = 1120;

  for (let i = 0; i < count; i++) {
    const theta = r() * TAU;
    const elev = 0.08 + Math.pow(r(), 0.7) * (Math.PI * 0.42);
    const cosE = Math.cos(elev);
    const sx = Math.cos(theta) * cosE * R;
    const sy = Math.sin(elev) * R;
    const sz = Math.sin(theta) * cosE * R;
    const szStar = 1.6 + r() * 2.4;

    // Tangent basis facing origin
    const len = Math.hypot(sx, sy, sz) || 1;
    const nx = -sx / len, ny = -sy / len, nz = -sz / len;
    const ux = -nz, uz = nx;
    const uLen = Math.hypot(ux, uz) || 1;
    const tx = (ux / uLen) * szStar, tz = (uz / uLen) * szStar;
    const bx = (-ny * uz / uLen) * szStar, by = ((nx * ux + nz * uz) / uLen) * szStar, bz = (ny * ux / uLen) * szStar;

    const br = 0.65 + r() * 0.35;
    const warm = r() > 0.7 ? 1.0 : 0.88;
    const cool = r() > 0.7 ? 0.86 : 1.0;

    const base = pos.length / 3;
    pos.push(
      sx - tx - bx, sy - by, sz - tz - bz,
      sx + tx - bx, sy - by, sz + tz - bz,
      sx + tx + bx, sy + by, sz + tz + bz,
      sx - tx + bx, sy + by, sz - tz + bz,
    );
    for (let k = 0; k < 4; k++) col.push(br * warm, br * 0.96, br * cool, 1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const mesh = new Mesh("nightStarDome", scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.colors = col;
  vd.indices = idx;
  vd.applyToMesh(mesh, false);

  const mat = new StandardMaterial("nightStarMat", scene);
  mat.emissiveColor = new Color3(1, 1, 1);
  mat.diffuseColor = new Color3(0, 0, 0);
  mat.specularColor = new Color3(0, 0, 0);
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  mat.alpha = 0;

  mesh.material = mat;
  mesh.useVertexColors = true;
  mesh.infiniteDistance = true;
  mesh.isPickable = false;
  mesh.applyFog = false;
  mesh.receiveShadows = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.setEnabled(false);
  return { mesh, mat };
}

function buildOrbBillboard(scene: Scene, name: string, size: number, innerHex: string, midHex: string, outerRgba: string): { mesh: Mesh; mat: StandardMaterial } {
  const tex = new DynamicTexture(`${name}Tex`, { width: 256, height: 256 }, scene, true);
  const c = tex.getContext() as CanvasRenderingContext2D;
  c.clearRect(0, 0, 256, 256);
  const g = c.createRadialGradient(128, 128, 3, 128, 128, 126);
  g.addColorStop(0.00, innerHex);
  g.addColorStop(0.11, midHex);
  g.addColorStop(0.26, outerRgba);
  g.addColorStop(1.00, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, 256, 256);
  tex.hasAlpha = true;
  tex.update();

  const mat = new StandardMaterial(`${name}Mat`, scene);
  mat.diffuseTexture = tex;
  mat.opacityTexture = tex;
  mat.emissiveTexture = tex;
  mat.emissiveColor = new Color3(1, 1, 1);
  mat.diffuseColor = new Color3(0, 0, 0);
  mat.specularColor = new Color3(0, 0, 0);
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  mat.alphaMode = Constants.ALPHA_ADD;

  const mesh = MeshBuilder.CreatePlane(name, { size }, scene);
  mesh.material = mat;
  mesh.infiniteDistance = true;
  mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  mesh.isPickable = false;
  mesh.applyFog = false;
  mesh.receiveShadows = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return { mesh, mat };
}

/**
 * Build the Phase-5 Pacific Cloud Sky Dome + dynamic Sun, Moon, and Night Starfield rig.
 */
function buildFastCloudSkyTexture(scene: Scene): DynamicTexture {
  const W = 1024;
  const H = 512;
  const tex = new DynamicTexture("skyPacificCloudTexFast", { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const horizonY = H * 0.5;
  const below = ctx.createLinearGradient(0, 0, 0, horizonY);
  below.addColorStop(0.0, "#4a6472");
  below.addColorStop(0.72, "#7f9baa");
  below.addColorStop(1.0, "#c2d5e1");
  ctx.fillStyle = below;
  ctx.fillRect(0, 0, W, horizonY);
  const sky = ctx.createLinearGradient(0, horizonY, 0, H);
  sky.addColorStop(0.0, "#c6d9e5");
  sky.addColorStop(0.14, "#9dc0dc");
  sky.addColorStop(0.46, "#6298c8");
  sky.addColorStop(0.78, "#316da9");
  sky.addColorStop(1.0, "#1b4f8c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, horizonY, W, H - horizonY);

  // Lightweight analytic stratus bands (no radial gradients; avoids a bright circular blob at the sphere pole).
  const band = (y: number, h: number, rgb: string, a: number) => {
    const g = ctx.createLinearGradient(0, horizonY + y, 0, horizonY + y + h);
    g.addColorStop(0.0, `rgba(${rgb},0)`);
    g.addColorStop(0.5, `rgba(${rgb},${a})`);
    g.addColorStop(1.0, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, horizonY + y, W, h);
  };
  band(6, 58, '236,244,252', 0.18);
  band(82, 76, '226,238,250', 0.13);
  band(170, 64, '214,231,247', 0.09);
  tex.update(false);
  tex.gammaSpace = true;
  return tex;
}

export function buildSkyRig(scene: Scene, opts?: { readonly fast?: boolean }): SkyRig {
  // P0-D.3 + P0-E VRAM: In AA mode, use 0 MB texture-VRAM GLSL Rayleigh/Mie coastal sky dome + sunlit cumulus
  // clouds aligned directly to the CSM sun azimuth/elevation (eliminates flat grey sky AND reclaims 2.67-10.64 MB VRAM!).
  if (IS_AA_MODE) {
    const procSky = buildM13ProceduralCoastalSkyDome(scene);
    const dummyMat = new PBRMaterial("skyPacificMat", scene);
    dummyMat.unlit = true;
    dummyMat.disableLighting = true;
    const sun = buildOrbBillboard(scene, "sunDisc", 185, "rgba(255,255,252,1)", "rgba(255,248,224,0.96)", "rgba(255,232,178,0.34)");
    sun.mesh.setEnabled(false); // Mie solar corona & crisp sun core rendered directly in GLSL sky shader!
    const moon = buildOrbBillboard(scene, "moonDisc", 92, "rgba(232,242,255,0.92)", "rgba(188,210,242,0.68)", "rgba(130,162,210,0.12)");
    moon.mesh.position.copyFrom(SUN_POS.scale(-1050));
    moon.mesh.setEnabled(false);
    const stars = buildStarDome(scene);

    const update = (hours: number, rainIntensity: number, precomputed?: SkyAtmosphereState) => {
      const atmo = precomputed ?? computeSkyAtmosphere(hours, rainIntensity);
      const rain = Math.max(0, Math.min(1, rainIntensity));
      procSky.update({
        sunDirToSky: atmo.sunDirToSky,
        dayFactor: atmo.dayFactor,
        twilightFactor: atmo.twilightFactor,
        rainIntensity: rain,
      });
      const nightVis = Math.max(0, 1 - atmo.dayFactor * 1.45) * (1 - rain * 0.82);
      moon.mesh.setEnabled(nightVis > 0.02);
      if (nightVis > 0.02) {
        const moonDir = new Vector3(-atmo.sunDirToSky.x * 0.75, Math.max(0.28, -atmo.sunDirToSky.y * 0.85 + 0.15), -atmo.sunDirToSky.z * 0.75).normalize();
        moon.mesh.position.copyFrom(moonDir.scale(1050));
        moon.mat.alpha = nightVis * 0.92;
      }
      stars.mesh.setEnabled(nightVis > 0.04);
      stars.mat.alpha = nightVis * 0.88;
    };
    update(10.25, 0);
    return { dome: procSky.mesh, sunDisc: sun.mesh, moonDisc: moon.mesh, starDome: stars.mesh, material: dummyMat, update };
  }

  const tex = opts?.fast ? buildFastCloudSkyTexture(scene) : buildCloudSkyTexture(scene);
  // Use unlit PBRMaterial so albedoColor truly MULTIPLIES albedoTexture (StandardMaterial adds emissiveColor!)
  const mat = new PBRMaterial("skyPacificMat", scene);
  mat.unlit = true;
  mat.albedoTexture = tex;
  mat.albedoColor = new Color3(1.0, 1.0, 1.0);
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  mat.disableLighting = true;

  const dome = MeshBuilder.CreateSphere("skyDome", { diameter: 2400, segments: 32 }, scene);
  dome.material = mat;
  dome.isPickable = false;
  dome.infiniteDistance = true;
  dome.alwaysSelectAsActiveMesh = true;
  dome.applyFog = false;
  dome.receiveShadows = false;
  (dome as unknown as { __skyDome: boolean }).__skyDome = true;

  const sun = buildOrbBillboard(scene, "sunDisc", 185, "rgba(255,255,252,1)", "rgba(255,248,224,0.96)", "rgba(255,232,178,0.34)");
  sun.mesh.position.copyFrom(SUN_POS.scale(1050));

  const moon = buildOrbBillboard(scene, "moonDisc", 92, "rgba(232,242,255,0.92)", "rgba(188,210,242,0.68)", "rgba(130,162,210,0.12)");
  moon.mesh.position.copyFrom(SUN_POS.scale(-1050));
  moon.mesh.setEnabled(false);

  const stars = buildStarDome(scene);

  const update = (hours: number, rainIntensity: number, precomputed?: SkyAtmosphereState) => {
    const atmo = precomputed ?? computeSkyAtmosphere(hours, rainIntensity);
    const rain = Math.max(0, Math.min(1, rainIntensity));

    mat.albedoColor.copyFrom(atmo.skyTint);

    // Sun orb visibility & warm sunset color shift
    const sunVis = Math.max(0, Math.min(1, (atmo.sunElevationDeg + 2) / 10)) * (1 - rain * 0.85);
    sun.mesh.setEnabled(sunVis > 0.01);
    if (sunVis > 0.01) {
      sun.mesh.position.copyFrom(atmo.sunDirToSky.scale(1050));
      sun.mat.alpha = sunVis;
      sun.mat.emissiveColor.set(
        1.0,
        0.95 - atmo.twilightFactor * 0.25,
        0.84 - atmo.twilightFactor * 0.44,
      );
    }

    // Moon orb + starfield at night (dimmed by overcast rain)
    const nightVis = Math.max(0, 1 - atmo.dayFactor * 1.45) * (1 - rain * 0.82);
    moon.mesh.setEnabled(nightVis > 0.02);
    if (nightVis > 0.02) {
      const moonDir = new Vector3(-atmo.sunDirToSky.x * 0.75, Math.max(0.28, -atmo.sunDirToSky.y * 0.85 + 0.15), -atmo.sunDirToSky.z * 0.75).normalize();
      moon.mesh.position.copyFrom(moonDir.scale(1050));
      moon.mat.alpha = nightVis * 0.92;
    }

    stars.mesh.setEnabled(nightVis > 0.04);
    stars.mat.alpha = nightVis * 0.88;
  };

  update(10.25, 0);

  return { dome, sunDisc: sun.mesh, moonDisc: moon.mesh, starDome: stars.mesh, material: mat, update };
}

/** Backwards-compatible helper returning the sky dome mesh. */
export function buildSky(scene: Scene): Mesh {
  return buildSkyRig(scene).dome;
}

/**
 * Small procedural cube environment fallback (64px faces) kept for compatibility.
 */
export function buildEnvironment(scene: Scene): RawCubeTexture {
  const S = 64;
  const dirFor = (face: number, u: number, v: number): [number, number, number] => {
    switch (face) {
      case 0: return [1, -v, -u];
      case 1: return [-1, -v, u];
      case 2: return [u, 1, v];
      case 3: return [u, -1, -v];
      case 4: return [u, -v, 1];
      default: return [-u, -v, -1];
    }
  };
  const faces: Uint8Array[] = [];
  for (let f = 0; f < 6; f++) {
    const buf = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = ((x + 0.5) / S) * 2 - 1;
        const v = ((y + 0.5) / S) * 2 - 1;
        let [dx, dy, dz] = dirFor(f, u, v);
        const len = Math.hypot(dx, dy, dz) || 1;
        dx /= len; dy /= len; dz /= len;
        let r: number, g: number, b: number;
        if (dy >= 0) {
          const t = Math.pow(dy, 0.65);
          r = 0.72 + (0.18 - 0.72) * t;
          g = 0.82 + (0.40 - 0.82) * t;
          b = 0.88 + (0.76 - 0.88) * t;
          const sd = Math.max(0, dx * SUN_POS.x + dy * SUN_POS.y + dz * SUN_POS.z);
          const glow = Math.pow(sd, 10) * 0.45 + Math.pow(sd, 180) * 1.9;
          r = Math.min(1, r + glow);
          g = Math.min(1, g + glow * 0.92);
          b = Math.min(1, b + glow * 0.72);
        } else {
          const t = Math.pow(-dy, 0.5);
          r = 0.40 + (0.16 - 0.40) * t;
          g = 0.44 + (0.18 - 0.44) * t;
          b = 0.42 + (0.18 - 0.42) * t;
        }
        const o = (y * S + x) * 4;
        buf[o] = Math.round(Math.max(0, Math.min(1, r)) * 255);
        buf[o + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
        buf[o + 2] = Math.round(Math.max(0, Math.min(1, b)) * 255);
        buf[o + 3] = 255;
      }
    }
    faces.push(buf);
  }
  const cube = new RawCubeTexture(
    scene, faces, S,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true, false, Texture.TRILINEAR_SAMPLINGMODE,
  );
  cube.name = "skyEnvCube";
  cube.gammaSpace = true;
  scene.environmentTexture = cube;
  scene.environmentIntensity = 0.52;
  return cube;
}
