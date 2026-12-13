import { DynamicTexture, Scene, Texture, StandardMaterial, Color3 } from "@babylonjs/core";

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

export function asphaltMaterial(scene: Scene): StandardMaterial {
  const tex = canvasTexture(scene, "asphalt", 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#33373b";
    ctx.fillRect(0, 0, w, h);
    // speckles
    for (let i = 0; i < 2600; i++) {
      const g = 48 + Math.floor(Math.random() * 36);
      ctx.fillStyle = `rgb(${g},${g + 3},${g + 6})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    // edge lines (solid white)
    ctx.fillStyle = "#e8e8e2";
    ctx.fillRect(7, 0, 6, h);
    ctx.fillRect(w - 13, 0, 6, h);
    // centre dashed line
    ctx.fillStyle = "#f5c542";
    ctx.fillRect(w / 2 - 4, 6, 8, 92);
  });
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  const mat = new StandardMaterial("asphaltMat", scene);
  mat.backFaceCulling = false;
  mat.diffuseTexture = tex;
  mat.specularColor = new Color3(0.05, 0.05, 0.05);
  return mat;
}

export function grassMaterial(scene: Scene): StandardMaterial {
  const tex = canvasTexture(scene, "grass", 256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#557f38";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      const shades = ["#4d7432", "#5f8c3e", "#466b2d", "#6b9a48", "#7ca356"];
      ctx.fillStyle = shades[Math.floor(Math.random() * shades.length)];
      ctx.fillRect(Math.random() * w, Math.random() * h, 3, 5);
    }
  });
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 60;
  tex.vScale = 60;
  const mat = new StandardMaterial("grassMat", scene);
  mat.diffuseTexture = tex;
  mat.specularColor = new Color3(0, 0, 0);
  return mat;
}

export function buildingMaterial(scene: Scene, name: string, base: string, floors = 4, cols = 5): StandardMaterial {
  const tex = canvasTexture(scene, name, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    // subtle grime
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = "rgba(0,0,0,0.05)";
      ctx.fillRect(Math.random() * w, Math.random() * h, 4, 4);
    }
    const mx = 18, my = 18;
    const cw = (w - mx * 2) / cols;
    const ch = (h - my * 2) / floors;
    for (let f = 0; f < floors; f++) {
      for (let c = 0; c < cols; c++) {
        const lit = Math.random() < 0.22;
        ctx.fillStyle = lit ? "#ffd98a" : "#2c3e4c";
        ctx.fillRect(mx + c * cw + 5, my + f * ch + 6, cw - 10, ch - 12);
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fillRect(mx + c * cw + 5, my + f * ch + 6, cw - 10, 3);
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
  const tex = canvasTexture(scene, "trailerSide", 1024, 256, (ctx, w, h) => {
    ctx.fillStyle = "#f2f0e8";
    ctx.fillRect(0, 0, w, h);
    // panel ribs
    ctx.fillStyle = "rgba(0,0,0,0.07)";
    for (let x = 0; x < w; x += 64) ctx.fillRect(x, 0, 3, h);
    ctx.fillStyle = "#0b6b3a";
    ctx.fillRect(0, h - 52, w, 52);
    ctx.fillRect(0, 0, w, 18);
    ctx.fillStyle = "#0b6b3a";
    ctx.font = 'bold 92px "Noto Sans TC","Microsoft JhengHei",sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("榮聯貨運", w / 2, 118);
    ctx.font = "bold 40px sans-serif";
    ctx.fillStyle = "#555555";
    ctx.fillText("RONGLIAN FREIGHT  ·  東海岸冷鏈運輸", w / 2, 175);
  });
  const mat = new StandardMaterial("trailerSideMat", scene);
  mat.diffuseTexture = tex;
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
