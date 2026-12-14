import {
  Scene, MeshBuilder, StandardMaterial, DynamicTexture, Color3, Texture,
  RawCubeTexture, Constants, Mesh, Vector3,
} from "@babylonjs/core";

/** Direction the golden-hour sun light travels (matches main.ts DirectionalLight). */
export const SUN_TRAVEL = new Vector3(-0.904, -0.336, 0.267).normalize();
/** Direction from the world toward the sun (used for the sky disc + env glare). */
export const SUN_POS = SUN_TRAVEL.scale(-1);

const TAU = Math.PI * 2;

function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return ((s >>> 0) / 4294967296);
  };
}

/** Make the equirect tile wrap with no colour jump: blend the opposing
 *  edge bands so the first and last columns are identical, fading the blend
 *  out over `band` pixels. */
function blendSkySeam(ctx: CanvasRenderingContext2D, w: number, h: number, band = 96) {
  const left = ctx.getImageData(0, 0, band, h);
  const right = ctx.getImageData(w - band, 0, band, h);
  const l = left.data, r = right.data;
  for (let y = 0; y < h; y++) {
    const row = y * band * 4;
    for (let i = 0; i < band; i++) {
      const t = band > 1 ? i / (band - 1) : 1;
      const blend = 0.5 * (1 - t);
      const li = row + i * 4;
      const ri = row + (band - 1 - i) * 4;
      for (let c = 0; c < 4; c++) {
        const L = l[li + c], R = r[ri + c];
        l[li + c] = Math.round(L * (1 - blend) + R * blend);
        r[ri + c] = Math.round(R * (1 - blend) + L * blend);
      }
    }
  }
  ctx.putImageData(left, 0, 0);
  ctx.putImageData(right, w - band, 0);
}

/**
 * v5 sky: equirectangular canvas with a 5-stop gradient, a warm haze band on
 * the horizon and procedural cirrus streaks. The sun is a separate billboard
 * (see below) so the texture has no sun/glow discontinuity at the u seam.
 * Low quality keeps the previous behaviour (dome hidden, flat clearColor +
 * fog) because main.ts only calls this when the preset allows it.
 */
export function buildSky(scene: Scene): Mesh {
  const W = 2048, H = 1024;
  const tex = new DynamicTexture("skyV5", { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  // Sphere v maps 0..1 bottom-pole..top-pole, so the visible horizon is at
  // the vertical middle of the equirect canvas (y = H/2), not y = 0. The
  // lower half is warm haze below the horizon (hidden by the ground), the
  // upper half carries the sky gradient.
  const horizonY = H * 0.5;
  const ground = ctx.createLinearGradient(0, 0, 0, horizonY);
  ground.addColorStop(0, "#6f7d74");
  ground.addColorStop(0.72, "#c8c3ae");
  ground.addColorStop(1, "#f0dcb8");
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, W, horizonY);
  const g = ctx.createLinearGradient(0, horizonY, 0, H);
  g.addColorStop(0.0, "#f4d9ae");   // warm golden horizon
  g.addColorStop(0.05, "#e2d6bd");
  g.addColorStop(0.14, "#b9cfd5");
  g.addColorStop(0.34, "#7fb0cd");
  g.addColorStop(0.62, "#4a86b8");
  g.addColorStop(0.86, "#2d649d");
  g.addColorStop(1.0, "#205690");   // zenith
  ctx.fillStyle = g;
  ctx.fillRect(0, horizonY, W, H - horizonY);

  // warm sun-side haze ramp along the horizon (broad and u-uniform enough to
  // survive the seam blend)
  const haze = ctx.createLinearGradient(0, horizonY, 0, horizonY + H * 0.09);
  haze.addColorStop(0, "rgba(252,229,190,0.95)");
  haze.addColorStop(0.45, "rgba(246,224,194,0.42)");
  haze.addColorStop(1, "rgba(238,228,204,0)");
  ctx.fillStyle = haze;
  ctx.fillRect(0, horizonY, W, H * 0.09);

  // cirrus: thin, mostly horizontal wisps with soft edges (seeded, repeat-safe
  // in u because strokes near the seam are drawn twice)
  const r = rng(90210);
  const wisp = (cx: number, cy: number, len: number, thick: number, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((r() - 0.5) * 0.16);
    const lg = ctx.createLinearGradient(-len / 2, 0, len / 2, 0);
    lg.addColorStop(0, "rgba(255,255,255,0)");
    lg.addColorStop(0.25, `rgba(255,252,246,${alpha})`);
    lg.addColorStop(0.65, `rgba(255,250,242,${alpha * 0.8})`);
    lg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.ellipse(0, 0, len / 2, thick, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  };
  for (let i = 0; i < 26; i++) {
    const cx = r() * W;
    const cy = H * (0.53 + r() * 0.42);
    const len = 150 + r() * 520;
    const thick = 3 + r() * 13;
    const alpha = 0.045 + r() * 0.09;
    wisp(cx, cy, len, thick, alpha);
    if (cx - len / 2 < 0) wisp(cx + W, cy, len, thick, alpha);
    if (cx + len / 2 > W) wisp(cx - W, cy, len, thick, alpha);
  }
  // a few higher, brighter cirrus curls
  for (let i = 0; i < 8; i++) {
    wisp(r() * W, H * (0.58 + r() * 0.35), 90 + r() * 240, 2 + r() * 6, 0.05 + r() * 0.07);
  }
  // soft mottled cirrus: many broad low-alpha puffs give the sky a
  // non-flat, cloud-streaked structure (no oval cloud meshes in the scene)
  for (let i = 0; i < 90; i++) {
    const cx = r() * W;
    const cy = H * (0.54 + r() * 0.42);
    const rx = 40 + r() * 260;
    const ry = 5 + r() * 26;
    const alpha = 0.012 + r() * 0.05;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
    g.addColorStop(0, `rgba(255,252,246,${alpha})`);
    g.addColorStop(0.55, `rgba(255,250,240,${alpha * 0.6})`);
    g.addColorStop(1, "rgba(255,250,240,0)");
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(1, ry / rx); ctx.translate(-cx, -cy);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, rx, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // a few denser high wisps for depth
  for (let i = 0; i < 10; i++) {
    wisp(r() * W, H * (0.62 + r() * 0.3), 130 + r() * 300, 3 + r() * 9, 0.06 + r() * 0.08);
  }
    // low cirrus band visible just above the horizon in normal driving views
  for (let i = 0; i < 26; i++) {
    wisp(r() * W, H * (0.515 + r() * 0.1), 220 + r() * 520, 2 + r() * 8, 0.045 + r() * 0.06);
  }

  // seam is blended after all cirrus is drawn; WRAP sampling then has no
  // visible vertical line at any azimuth
  blendSkySeam(ctx, W, H, 96);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.update();
  tex.anisotropicFilteringLevel = 4;

  const mat = new StandardMaterial("skyV5Mat", scene);
  mat.diffuseTexture = tex;
  mat.emissiveTexture = tex;
  mat.emissiveColor = new Color3(0.95, 0.95, 0.95);
  mat.diffuseColor = new Color3(0, 0, 0);
  mat.specularColor = new Color3(0, 0, 0);
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  const sky = MeshBuilder.CreateSphere("skyDome", { diameter: 2400, segments: 32 }, scene);
  sky.material = mat;
  sky.isPickable = false;
  sky.infiniteDistance = true;
  sky.alwaysSelectAsActiveMesh = true;
  sky.applyFog = false;
  sky.receiveShadows = false;
  (sky as any).__skyDome = true;

  // --- sun billboard: additive glow + disc, always facing the camera ---
  const sunTex = new DynamicTexture("sunDiscTex", { width: 256, height: 256 }, scene, true);
  {
    const c = sunTex.getContext() as CanvasRenderingContext2D;
    c.clearRect(0, 0, 256, 256);
    const g = c.createRadialGradient(128, 128, 4, 128, 128, 126);
    g.addColorStop(0, "rgba(255,255,250,1)");
    g.addColorStop(0.09, "rgba(255,250,224,1)");
    g.addColorStop(0.18, "rgba(255,238,190,0.92)");
    g.addColorStop(0.42, "rgba(255,218,150,0.28)");
    g.addColorStop(1, "rgba(255,208,140,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
    sunTex.hasAlpha = true;
    sunTex.update();
  }
  const sunMat = new StandardMaterial("sunDiscMat", scene);
  sunMat.diffuseTexture = sunTex;
  sunMat.opacityTexture = sunTex;
  sunMat.emissiveTexture = sunTex;
  sunMat.emissiveColor = new Color3(1, 1, 1);
  sunMat.diffuseColor = new Color3(0, 0, 0);
  sunMat.specularColor = new Color3(0, 0, 0);
  sunMat.disableLighting = true;
  sunMat.backFaceCulling = false;
  sunMat.fogEnabled = false;
  sunMat.alphaMode = Constants.ALPHA_ADD;
  const sunDisc = MeshBuilder.CreatePlane("sunDisc", { size: 170 }, scene);
  sunDisc.material = sunMat;
  sunDisc.position.copyFrom(SUN_POS.scale(1050));
  sunDisc.infiniteDistance = true;
  sunDisc.billboardMode = Mesh.BILLBOARDMODE_ALL;
  sunDisc.isPickable = false;
  sunDisc.applyFog = false;
  sunDisc.receiveShadows = false;
  sunDisc.alwaysSelectAsActiveMesh = true;
  return sky;
}

/**
 * Small procedural cube environment (64px faces) used as scene.environmentTexture
 * so PBR glass/chrome/paint/water pick up the sky, sun and warm ground without
 * shipping an HDR. Faces are generated synchronously (no blocking download).
 */
export function buildEnvironment(scene: Scene): RawCubeTexture {
  const S = 64;
  // order: +X, -X, +Y, -Y, +Z, -Z; row 0 = top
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
          r = 0.78 + (0.24 - 0.78) * t;
          g = 0.72 + (0.43 - 0.72) * t;
          b = 0.60 + (0.72 - 0.60) * t;
          const sd = Math.max(0, dx * SUN_POS.x + dy * SUN_POS.y + dz * SUN_POS.z);
          const glow = Math.pow(sd, 9) * 0.55 + Math.pow(sd, 220) * 2.2;
          r = Math.min(1, r + glow * (1.0 - 0.15 * t));
          g = Math.min(1, g + glow * 0.88);
          b = Math.min(1, b + glow * 0.58);
        } else {
          const t = Math.pow(-dy, 0.5);
          r = 0.72 + (0.34 - 0.72) * t;
          g = 0.64 + (0.30 - 0.64) * t;
          b = 0.50 + (0.24 - 0.50) * t;
          // warm bounce near the horizon line
          const hz = Math.max(0, 1 - Math.abs(dy) * 7);
          r = Math.min(1, r + hz * 0.14);
          g = Math.min(1, g + hz * 0.11);
          b = Math.min(1, b + hz * 0.06);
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
  scene.environmentIntensity = 0.22;
  return cube;
}
