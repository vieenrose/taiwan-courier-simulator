import {
  DynamicTexture, Scene, Texture, StandardMaterial, PBRMaterial, Color3,
} from "@babylonjs/core";

/**
 * Procedural canvas texture sets (v2 graphics pass).
 * Albedo + bump (+ roughness for PBR surfaces), seeded so screenshots are
 * reproducible. Synthesized Carbon/Gemini assets arriving under
 * public/textures/generated/ are integrated opportunistically via
 * attachGenerated(): a fetch probe (content-type must be an image, so the
 * Vite SPA fallback HTML is rejected) swaps the procedural map only when a
 * real image is present — the game never blocks on those assets.
 */

function rng(seed: number) {
  let s = seed | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return ((s >>> 0) / 4294967296);
  };
}

function canvasTexture(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  draw(ctx, w, h);
  tex.update();
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

function noiseBump(scene: Scene, name: string, seed: number, base = 128, amp = 70, blotch = 2600, size = 512) {
  const r = rng(seed);
  return canvasTexture(scene, name, size, size, (ctx, w, h) => {
    ctx.fillStyle = `rgb(${base},${base},${base})`;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < blotch; i++) {
      const g = Math.max(0, Math.min(255, base + (r() - 0.5) * 2 * amp));
      ctx.fillStyle = `rgba(${g | 0},${g | 0},${g | 0},0.4)`;
      const s = 1.5 + r() * 4;
      ctx.fillRect(r() * w, r() * h, s, s);
    }
  });
}

function roughTex(scene: Scene, name: string, seed: number, base = 205, amp = 60) {
  const r = rng(seed);
  return canvasTexture(scene, name, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = `rgb(${base},${base},${base})`;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1600; i++) {
      const g = Math.max(0, Math.min(255, base + (r() - 0.5) * 2 * amp));
      ctx.fillStyle = `rgba(${g | 0},${g | 0},${g | 0},0.5)`;
      ctx.fillRect(r() * w, r() * h, 3 + r() * 10, 3 + r() * 10);
    }
  });
}

/**
 * If a synthesized image exists under textures/generated/<base>.{jpg,png,webp}
 * it is applied (as albedo or bump, per `mode`); otherwise the procedural
 * texture already assigned stays. Never throws, never blocks.
 */
export function attachGenerated(
  scene: Scene,
  bases: string[],
  mode: "albedo" | "bump",
  apply: (tex: Texture) => void,
  configure?: (tex: Texture) => void,
) {
  void (async () => {
    for (const base of bases) {
      for (const ext of ["jpg", "png", "webp"]) {
        const url = `textures/generated/${base}.${ext}`;
        try {
          const res = await fetch(url, { method: "GET" });
          const ct = res.headers.get("content-type") ?? "";
          if (!res.ok || !ct.startsWith("image/")) continue;
          const tex = new Texture(url, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
          tex.name = `gen_${base}_${mode}`;
          tex.wrapU = Texture.WRAP_ADDRESSMODE;
          tex.wrapV = Texture.WRAP_ADDRESSMODE;
          configure?.(tex);
          apply(tex);
          console.log(`[TTS] generated texture integrated: ${url} as ${mode}`);
          return;
        } catch { /* keep probing / procedural fallback */ }
      }
    }
  })();
}

// PBR is kept only for small-area metal surfaces (containers, roller
// doors, roofs). Large-area ground/road/rock/concrete use StandardMaterial
// with the same albedo+bump sets: measured on headless SwiftShader, the
// PBR shader on those full-screen surfaces cut lowfx FPS from ~24 to ~5
// with no visible gain at this game's stylisation level.
function pbr(scene: Scene, name: string): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.metallic = 0;
  mat.roughness = 0.92;
  return mat;
}

export function asphaltMaterial(scene: Scene): StandardMaterial {
  const r = rng(7101);
  const albedo = canvasTexture(scene, "asphalt", 512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#34383c";
    ctx.fillRect(0, 0, w, h);
    // large tonal patches / repairs
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.10)" : "rgba(255,255,255,0.05)";
      ctx.fillRect(r() * w, r() * h, 40 + r() * 130, 26 + r() * 90);
    }
    // aggregate speckle
    for (let i = 0; i < 9000; i++) {
      const g = 44 + Math.floor(r() * 52);
      ctx.fillStyle = `rgb(${g},${g + 3},${g + 6})`;
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
    // wheel polishing tracks (darker twin bands under the markings)
    ctx.fillStyle = "rgba(0,0,0,0.13)";
    ctx.fillRect(w * 0.16, 0, w * 0.15, h);
    ctx.fillRect(w * 0.69, 0, w * 0.15, h);
    // hairline cracks
    ctx.strokeStyle = "rgba(12,12,14,0.55)";
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      let x = r() * w, y = r() * h;
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 70; y += r() * 42; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // solid edge lines (solid white), worn
    ctx.fillStyle = "#e6e4da";
    ctx.fillRect(10, 0, 9, h);
    ctx.fillRect(w - 19, 0, 9, h);
    ctx.fillStyle = "rgba(52,56,60,0.35)";
    for (let i = 0; i < 260; i++) ctx.fillRect(r() < 0.5 ? 10 + r() * 9 : w - 19 + r() * 9, r() * h, 3, 4);
    // centre dashed line: ~1.7 m dash per 512px tile (tiles are 14 m in V)
    ctx.fillStyle = "#eec33e";
    ctx.fillRect(w / 2 - 5, 20, 10, 62);
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE;
  albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  const bump = noiseBump(scene, "asphaltBump", 7102, 128, 60, 5200);
  bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
  const rough = roughTex(scene, "asphaltRough", 7103, 208, 46);
  rough.wrapU = Texture.WRAP_ADDRESSMODE; rough.wrapV = Texture.WRAP_ADDRESSMODE;
  const mat = new StandardMaterial("asphaltMat", scene);
  mat.diffuseTexture = albedo;
  mat.specularColor = new Color3(0.08, 0.08, 0.08);
  mat.bumpTexture = bump;
  mat.backFaceCulling = false;
  // A delivered seamless asphalt is used as extra grain bump so the painted
  // markings (part of the road UV layout) are never lost.
  attachGenerated(scene, ["asphalt-seamless", "asphalt", "seamless-asphalt"], "bump", (tex) => {
    mat.bumpTexture = tex;
    // 3.5 m tiles so the source's rectangular repair patches stay sub-metre
    // detail instead of recognisable repeating landmarks along the road.
    tex.uScale = 4; tex.vScale = 4;
  });
  return mat;
}

export function grassMaterial(scene: Scene): StandardMaterial {
  const r = rng(4201);
  const albedo = canvasTexture(scene, "grass", 512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#587f38";
    ctx.fillRect(0, 0, w, h);
    // readable zone variation: broad grass patches, dry patches, bare dirt
    for (let i = 0; i < 70; i++) {
      const shades = ["#4d7432", "#648c40", "#6fa044", "#7d9b4e", "#93a05c"];
      ctx.fillStyle = shades[Math.floor(r() * shades.length)];
      ctx.globalAlpha = 0.35 + r() * 0.4;
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 16 + r() * 60, 10 + r() * 38, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 12; i++) { // dirt patches
      ctx.fillStyle = "rgba(133,104,68,0.5)";
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 8 + r() * 22, 6 + r() * 14, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 9000; i++) { // blade speckle
      const shades = ["#4d7432", "#5f8c3e", "#466b2d", "#6b9a48", "#86ad58"];
      ctx.fillStyle = shades[Math.floor(r() * shades.length)];
      ctx.fillRect(r() * w, r() * h, 2, 4);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE;
  albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 26; albedo.vScale = 26;
  const bump = noiseBump(scene, "grassBump", 4202, 126, 52, 4200);
  bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
  bump.uScale = 26; bump.vScale = 26;
  const mat = new StandardMaterial("grassMat", scene);
  mat.diffuseTexture = albedo;
  mat.bumpTexture = bump;
  mat.specularColor = new Color3(0.03, 0.03, 0.03);
  attachGenerated(scene, ["terrain", "grass", "coastal-terrain"], "albedo", (tex) => {
    tex.uScale = 26; tex.vScale = 26;
    mat.diffuseTexture = tex;
  });
  return mat;
}

export function sandMaterial(scene: Scene): StandardMaterial {
  const r = rng(5301);
  const albedo = canvasTexture(scene, "sand", 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#b79f72";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4200; i++) {
      const shades = ["#a88d5f", "#cbb083", "#b09468", "#d6bd8f"];
      ctx.fillStyle = shades[Math.floor(r() * shades.length)];
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
    for (let i = 0; i < 40; i++) { // shell / pebble flecks
      ctx.fillStyle = "rgba(120,105,80,0.6)";
      ctx.fillRect(r() * w, r() * h, 3, 2);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 18; albedo.vScale = 40;
  const mat = new StandardMaterial("sandMat", scene);
  mat.diffuseTexture = albedo;
  mat.specularColor = new Color3(0.04, 0.04, 0.04);
  mat.bumpTexture = noiseBump(scene, "sandBump", 5302, 128, 34, 3000);
  (mat.bumpTexture as Texture).wrapU = Texture.WRAP_ADDRESSMODE;
  (mat.bumpTexture as Texture).wrapV = Texture.WRAP_ADDRESSMODE;
  (mat.bumpTexture as Texture).uScale = 18; (mat.bumpTexture as Texture).vScale = 40;
  return mat;
}

export function concreteMaterial(scene: Scene, name: string, base = "#9a9a94"): StandardMaterial {
  const r = rng(6101 + name.length * 131);
  const albedo = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      ctx.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.035)" : "rgba(255,255,255,0.03)";
      ctx.fillRect(r() * w, r() * h, 3, 3);
    }
    for (let i = 0; i < 16; i++) { // weather streaks
      ctx.fillStyle = "rgba(70,72,66,0.13)";
      const x = r() * w;
      ctx.fillRect(x, r() * h * 0.4, 3 + r() * 8, 60 + r() * 220);
    }
    // formwork panel seams + tie holes
    ctx.strokeStyle = "rgba(40,40,38,0.4)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
    ctx.fillStyle = "rgba(40,40,38,0.45)";
    for (const [x, y] of [[w * 0.25, h * 0.25], [w * 0.75, h * 0.25], [w * 0.25, h * 0.75], [w * 0.75, h * 0.75]]) {
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 3; albedo.vScale = 3;
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = albedo;
  mat.specularColor = new Color3(0.05, 0.05, 0.05);
  const bump = noiseBump(scene, name + "Bump", 6102 + name.length, 128, 16, 2600);
  bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
  bump.uScale = 3; bump.vScale = 3;
  mat.bumpTexture = bump;
  // The delivered seawall photo only replaces the seawall itself; depot
  // concrete and tetrapods keep the procedural formwork texture.
  if (name === "seawall") {
    attachGenerated(scene, ["concrete-seawall-seamless", "concrete-seawall", "concrete", "seawall"], "albedo", (tex) => {
      mat.diffuseTexture = tex;
      tex.uScale = 3; tex.vScale = 1;
    });
  }
  return mat;
}

export function rockMaterial(scene: Scene, name = "rock"): StandardMaterial {
  const r = rng(8101);
  const albedo = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#7d7a72";
    ctx.fillRect(0, 0, w, h);
    // sedimentary strata bands
    for (let y = 0; y < h; y += 18 + r() * 30) {
      ctx.fillStyle = `rgba(${100 + r() * 40 | 0},${96 + r() * 34 | 0},${84 + r() * 26 | 0},0.2)`;
      ctx.fillRect(0, y, w, 10 + r() * 20);
    }
    for (let i = 0; i < 170; i++) { // fractured facets
      const g = 92 + r() * 80;
      ctx.fillStyle = `rgba(${g | 0},${g * 0.97 | 0},${g * 0.88 | 0},0.16)`;
      const x = r() * w, y = r() * h, s = 8 + r() * 36;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + s, y + s * 0.3); ctx.lineTo(x + s * 0.4, y + s * 0.8); ctx.closePath();
      ctx.fill();
    }
    for (let i = 0; i < 2600; i++) {
      const g = 84 + r() * 90;
      ctx.fillStyle = `rgb(${g | 0},${g * 0.96 | 0},${g * 0.86 | 0})`;
      ctx.fillRect(r() * w, r() * h, 3, 3);
    }
    // moss/vegetation in crevices (heavy: Taiwan mountains read green-grey
    // at distance, not bare grey rock)
    for (let i = 0; i < 110; i++) {
      ctx.fillStyle = `rgba(${58 + r() * 30 | 0},${92 + r() * 34 | 0},${44 + r() * 20 | 0},${0.3 + r() * 0.3})`;
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 12 + r() * 44, 7 + r() * 24, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 6; albedo.vScale = 4;
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = albedo;
  mat.specularColor = new Color3(0.04, 0.04, 0.04);
  const bump = noiseBump(scene, name + "Bump", 8102, 128, 70, 3600);
  bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
  bump.uScale = 6; bump.vScale = 4;
  mat.bumpTexture = bump;
  return mat;
}

export function corrugatedMaterial(scene: Scene, name: string, base: string, mark?: string): PBRMaterial {
  const r = rng(9101 + name.length * 77);
  const albedo = canvasTexture(scene, name, 512, 256, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    // vertical corrugation shading (period 32 px)
    for (let x = 0; x < w; x += 32) {
      const grad = ctx.createLinearGradient(x, 0, x + 32, 0);
      grad.addColorStop(0, "rgba(0,0,0,0.34)");
      grad.addColorStop(0.35, "rgba(255,255,255,0.16)");
      grad.addColorStop(0.65, "rgba(255,255,255,0.02)");
      grad.addColorStop(1, "rgba(0,0,0,0.30)");
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, 32, h);
    }
    for (let i = 0; i < 1300; i++) {
      ctx.fillStyle = r() < 0.6 ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.07)";
      ctx.fillRect(r() * w, r() * h, 3, 3);
    }
    for (let i = 0; i < 14; i++) { // rust weeps
      ctx.fillStyle = "rgba(120,64,32,0.20)";
      ctx.fillRect(r() * w, r() * h * 0.5, 2 + r() * 4, 30 + r() * 90);
    }
    if (mark) {
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.font = "bold 34px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(mark, w / 2, h * 0.46);
      ctx.font = "bold 19px sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillText("RONGLIAN FREIGHT · ISO 668", w / 2, h * 0.58);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  const bump = canvasTexture(scene, name + "Bump", 512, 256, (ctx, w, h) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      const grad = ctx.createLinearGradient(x, 0, x + 32, 0);
      grad.addColorStop(0, "#4a4a4a"); grad.addColorStop(0.4, "#b8b8b8"); grad.addColorStop(1, "#555555");
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, 32, h);
    }
  });
  bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
  const mat = pbr(scene, name + "Mat");
  mat.albedoTexture = albedo;
  mat.bumpTexture = bump;
  mat.metallic = 0.35;
  mat.roughness = 0.62;
  // Delivered corrugated-container photo (edge-cropped, POT) tinted per
  // depot colour; roofs and other corrugated uses keep the procedural set.
  if (name.startsWith("container")) {
    const tint = ({ "#a84a32": "rust", "#2e6da4": "blue", "#3a7a4a": "green", "#b07a2e": "ochre" } as Record<string, string>)[base] ?? "corrugated";
    attachGenerated(scene, [`container-${tint}`, "container-corrugated", "container", "corrugated-container"], "albedo", (tex) => {
      mat.albedoTexture = tex;
    });
  }
  return mat;
}

export function rollerDoorMaterial(scene: Scene, name = "rollerDoor"): PBRMaterial {
  const r = rng(10101);
  const albedo = canvasTexture(scene, name, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#4c5257";
    ctx.fillRect(0, 0, w, h);
    const slat = 32;
    for (let y = 0; y < h; y += slat) {
      const grad = ctx.createLinearGradient(0, y, 0, y + slat);
      grad.addColorStop(0, "rgba(0,0,0,0.45)");
      grad.addColorStop(0.3, "rgba(255,255,255,0.20)");
      grad.addColorStop(0.8, "rgba(255,255,255,0.04)");
      grad.addColorStop(1, "rgba(0,0,0,0.4)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, w, slat);
    }
    // centre seam + lock bar + handle
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(w / 2 - 1, 0, 2, h);
    ctx.fillStyle = "rgba(20,22,24,0.85)";
    ctx.fillRect(w * 0.3, h * 0.8, w * 0.4, 7);
    ctx.fillStyle = "#c8b060";
    ctx.fillRect(w / 2 - 7, h * 0.78, 14, 10);
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.10)" : "rgba(255,255,255,0.06)";
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
  });
  const bump = canvasTexture(scene, name + "Bump", 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#7a7a7a";
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) {
      const grad = ctx.createLinearGradient(0, y, 0, y + 32);
      grad.addColorStop(0, "#3d3d3d"); grad.addColorStop(0.35, "#c2c2c2"); grad.addColorStop(1, "#4a4a4a");
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, w, 32);
    }
  });
  const mat = pbr(scene, name + "Mat");
  mat.albedoTexture = albedo;
  mat.bumpTexture = bump;
  mat.metallic = 0.45;
  mat.roughness = 0.55;
  attachGenerated(scene, ["warehouse-roller-door", "roller-door", "warehouse-door"], "albedo", (tex) => {
    mat.albedoTexture = tex;
  });
  return mat;
}

export function gravelMaterial(scene: Scene): StandardMaterial {
  const r = rng(11101);
  const albedo = canvasTexture(scene, "gravel", 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#8a7f6e";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      const shades = ["#7a6e5e", "#9a8d78", "#6e6355", "#a89a84", "#857664"];
      ctx.fillStyle = shades[Math.floor(r() * shades.length)];
      ctx.fillRect(r() * w, r() * h, 2 + r() * 3, 2 + r() * 3);
    }
  });
  albedo.wrapU = Texture.WRAP_ADDRESSMODE; albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.uScale = 3; albedo.vScale = 3;
  const mat = new StandardMaterial("gravelMat", scene);
  mat.diffuseTexture = albedo;
  mat.specularColor = new Color3(0.04, 0.04, 0.04);
  const bump = noiseBump(scene, "gravelBump", 11102, 128, 36, 2400, 256);
  bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
  bump.uScale = 3; bump.vScale = 3;
  mat.bumpTexture = bump;
  // Delivered coastal-terrain photo (dry scrub, pebbles, dirt) suits the
  // road shoulder ribbon; the island grassland keeps the green procedural
  // set, so the terrain albedo is not used as a grass replacement. No
  // normal/bump is derived from it (per Carbon QC seam caution).
  attachGenerated(scene, ["coastal-terrain-seamless", "coastal-terrain", "terrain"], "albedo", (tex) => {
    tex.uScale = 3; tex.vScale = 3;
    mat.diffuseTexture = tex;
  });
  return mat;
}

export function oceanMaterial(scene: Scene): StandardMaterial {
  const r = rng(12101);
  const tex = canvasTexture(scene, "ocean", 512, 512, (ctx, w, h) => {
    // Near-uniform deep teal: a per-tile vertical gradient repeats as
    // visible dark bands across the 600 m ocean plane (v2-05 defect).
    ctx.fillStyle = "#16597a";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { // soft broad tonal patches, tile-safe contrast
      ctx.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,20,35,0.05)";
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 20 + r() * 70, 8 + r() * 26, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // sun glitter flecks + wave streaks (kept subtle and isotropic)
    for (let i = 0; i < 1700; i++) {
      ctx.fillStyle = r() < 0.3 ? "rgba(190,228,245,0.32)" : "rgba(120,190,225,0.22)";
      ctx.fillRect(r() * w, r() * h, 2 + r() * 6, 1.5);
    }
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = "rgba(170,220,240,0.18)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      const x = r() * w, y = r() * h;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 22, y - 4 + r() * 8, x + 44 + r() * 40, y);
      ctx.stroke();
    }
    for (let i = 0; i < 16; i++) { // whitecaps
      ctx.fillStyle = "rgba(240,250,252,0.4)";
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 4 + r() * 8, 1.4 + r() * 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  tex.wrapU = Texture.WRAP_ADDRESSMODE; tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 12; tex.vScale = 16;
  const bump = noiseBump(scene, "oceanBump", 12102, 128, 38, 2200);
  bump.wrapU = Texture.WRAP_ADDRESSMODE; bump.wrapV = Texture.WRAP_ADDRESSMODE;
  bump.uScale = 12; bump.vScale = 16;
  const mat = new StandardMaterial("oceanMat", scene);
  mat.diffuseTexture = tex;
  mat.bumpTexture = bump;
  mat.specularColor = new Color3(0.45, 0.55, 0.6);
  mat.backFaceCulling = false;
  return mat;
}

export function buildingMaterial(scene: Scene, name: string, base: string, floors = 4, cols = 5): StandardMaterial {
  const r = rng(13101 + floors * 17 + cols * 31 + name.length * 101);
  const tex = canvasTexture(scene, name, 512, 512, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = "rgba(0,0,0,0.04)";
      ctx.fillRect(r() * w, r() * h, 4, 4);
    }
    // windows at double density so they stay small at building scale
    const mx = 26, my = 26;
    const cols2 = cols + 1, floors2 = floors + 1;
    const cw = (w - mx * 2) / cols2;
    const ch = (h - my * 2) / floors2;
    for (let f = 0; f <= floors2; f++) {
      ctx.fillStyle = "rgba(0,0,0,0.10)";
      ctx.fillRect(mx, my + f * ch - 1, w - mx * 2, 2);
    }
    for (let f = 0; f < floors2; f++) {
      for (let c = 0; c < cols2; c++) {
        const lit = r() < 0.06;
        const x = mx + c * cw + cw * 0.18, y = my + f * ch + ch * 0.16;
        const ww = cw * 0.5, hh = ch * 0.55;
        ctx.fillStyle = "rgba(60,66,70,0.30)";
        ctx.fillRect(x - 2, y - 2, ww + 4, hh + 4);
        ctx.fillStyle = lit ? "#e3c98f" : (r() < 0.5 ? "#71828e" : "#7d8f9c");
        ctx.fillRect(x, y, ww, hh);
        ctx.fillStyle = "rgba(255,255,255,0.25)";
        ctx.fillRect(x, y, ww, 2);
      }
    }
  });
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = tex;
  mat.specularColor = new Color3(0.08, 0.08, 0.08);
  return mat;
}

export function signMaterial(scene: Scene, name: string, lines: string[], sub?: string): StandardMaterial {
  const tex = canvasTexture(scene, name, 512, 256, (ctx, w, h) => {
    ctx.fillStyle = "#0b6b3a";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const startY = sub ? h * 0.34 : h * 0.5;
    ctx.font = `bold ${lines.length > 1 ? 58 : 74}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
    lines.forEach((line, i) => {
      ctx.fillText(line, w / 2, startY + i * 68);
    });
    if (sub) {
      ctx.font = "bold 44px sans-serif";
      ctx.fillText(sub, w / 2, h * 0.74);
    }
  });
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = tex;
  mat.emissiveColor = new Color3(0.38, 0.38, 0.38);
  mat.specularColor = new Color3(0, 0, 0);
  return mat;
}

export function shopSignMaterial(scene: Scene, name: string, text: string, bg: string, fg = "#ffffff"): StandardMaterial {
  const tex = canvasTexture(scene, name, 256, 128, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = fg;
    ctx.font = 'bold 56px "Noto Sans TC","Microsoft JhengHei",sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2, h / 2 + 4);
  });
  const mat = new StandardMaterial(name + "Mat", scene);
  mat.diffuseTexture = tex;
  mat.emissiveColor = new Color3(0.35, 0.35, 0.35);
  return mat;
}

export function trailerSideMaterial(scene: Scene): StandardMaterial {
  const r = rng(14101);
  const tex = canvasTexture(scene, "trailerSide", 1024, 256, (ctx, w, h) => {
    ctx.fillStyle = "#f6f6f2";
    ctx.fillRect(0, 0, w, h);
    // vertical panel seams: subtle (strong rib shading read as curtains)
    for (let x = 0; x < w; x += 128) {
      const grad = ctx.createLinearGradient(x, 0, x + 128, 0);
      grad.addColorStop(0, "rgba(0,0,0,0.02)");
      grad.addColorStop(0.3, "rgba(255,255,255,0.015)");
      grad.addColorStop(1, "rgba(0,0,0,0.018)");
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, 128, h);
    }
    // horizontal rubbing rails
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(0, 58, w, 5);
    ctx.fillRect(0, h - 66, w, 5);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fillRect(0, 63, w, 2);
    ctx.fillRect(0, h - 61, w, 2);
    // thin green stripe low + hairline top edge (v4: green stays minor)
    ctx.fillStyle = "#0b6b3a";
    ctx.fillRect(0, h - 30, w, 30);
    ctx.fillRect(0, 0, w, 10);
    // reflective conspicuity tape segments along the bottom edge
    for (let x = 8; x < w; x += 72) {
      ctx.fillStyle = (x / 72) % 2 < 1 ? "#e8e8e2" : "#c0392b";
      ctx.fillRect(x, h - 22, 34, 6);
    }
    for (let i = 0; i < 700; i++) { // road grime low down
      ctx.fillStyle = "rgba(90,80,60,0.08)";
      ctx.fillRect(r() * w, h - 60 + r() * 55, 3, 3);
    }
    ctx.fillStyle = "#0b6b3a";
    ctx.font = 'bold 62px "Noto Sans TC","Microsoft JhengHei",sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("榮聯貨運", w / 2, 112);
    ctx.font = "bold 29px sans-serif";
    ctx.fillStyle = "#555555";
    ctx.fillText("RONGLIAN FREIGHT  ·  東海岸冷鏈運輸", w / 2, 158);
  });
  const bump = canvasTexture(scene, "trailerSideBump", 1024, 256, (ctx, w, h) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, w, h);
    // (bump panels removed: even mild rib gradients banded into curtains
    // under the golden-hour sun; rubbing rails above carry the relief)
    ctx.fillStyle = "#a8a8a8";
    ctx.fillRect(0, 58, w, 5);
    ctx.fillRect(0, h - 66, w, 5);
  });
  const mat = new StandardMaterial("trailerSideMat", scene);
  mat.diffuseTexture = tex;
  mat.bumpTexture = bump;
  mat.specularColor = new Color3(0.15, 0.15, 0.15);
  return mat;
}

export function solidMaterial(scene: Scene, name: string, color: string, opts?: { emissive?: string; alpha?: number }): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  const c = Color3.FromHexString(color);
  mat.diffuseColor = c;
  if (opts?.emissive) mat.emissiveColor = Color3.FromHexString(opts.emissive);
  if (opts?.alpha !== undefined) {
    mat.alpha = opts.alpha;
    mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
  }
  mat.specularColor = new Color3(0.1, 0.1, 0.1);
  return mat;
}
