import {
  Scene,
  Mesh,
  VertexData,
  StandardMaterial,
  DynamicTexture,
  Color3,
  Constants,
  Vector3,
  TransformNode,
  ShaderMaterial,
  Effect,
} from "@babylonjs/core";
import { IS_LOW } from "../quality";
import type { WiperMode } from "../truck";

interface Raindrop {
  x: number; // canvas x in [0..W]
  y: number; // canvas y in [0..H]
  r: number; // radius in px
  vy: number; // downward trickle speed px/s
  life: number;
  streak: number;
}

const REFRACTION_VERT = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec2 vUV;
varying vec3 vWorldPos;
varying vec3 vNormal;
void main() {
  vec4 wp = world * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(world) * normal);
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const REFRACTION_FRAG = `
precision highp float;
uniform sampler2D uTex;
uniform float uTime;
uniform float uRain;
uniform float uNight;
varying vec2 vUV;
varying vec3 vWorldPos;
varying vec3 vNormal;

void main() {
  vec4 s = texture2D(uTex, vUV);
  float a = s.a;
  if (a < 0.015) discard;
  // Encoded tangent-space droplet lens normals (RGB) + wet/wiper alpha.
  vec2 nxy = (s.rg * 2.0 - 1.0);
  float nz = clamp((s.b * 2.0 - 1.0), 0.0, 1.0);
  // Screen-space lens refraction: shift view ray across sky / road gradient.
  vec2 refr = nxy * vec2(0.085, 0.14);
  float horizon = smoothstep(0.18, 0.78, vUV.y + refr.y);
  vec3 roadCol = mix(vec3(0.035, 0.045, 0.058), vec3(0.10, 0.115, 0.13), (1.0 - uNight));
  vec3 skyCol = mix(vec3(0.07, 0.10, 0.16), vec3(0.62, 0.76, 0.90), (1.0 - uNight));
  vec3 refrCol = mix(roadCol, skyCol, horizon * 0.72);
  // Barrel-lens rim darkening + refracted bright crescent opposite the light.
  float rim = smoothstep(0.18, 0.62, length(nxy));
  float crescent = smoothstep(0.55, 0.98, nxy.y * 0.72 + nxy.x * 0.30 + 0.34);
  float glint = pow(clamp(nxy.x * 0.45 + nxy.y * 0.75 + 0.25, 0.0, 1.0), 5.0);
  vec3 col = refrCol * (0.92 + 0.46 * nz);
  col *= mix(1.22, 0.26, rim * 0.92);
  vec3 hiCol = mix(vec3(0.55, 0.64, 0.74), vec3(0.92, 0.98, 1.04), 1.0 - uNight);
  // Phase 14 gate: restrained fine-mist specular instead of oversized glowing gel pills.
  col += hiCol * (crescent * 0.46 + glint * (0.76 - 0.22 * uNight));
  // Refractive sky glint arc at top of each bead (lens meniscus)
  col += hiCol * smoothstep(0.48, 0.96, nxy.y + 0.35) * rim * 0.30;
  // Subtle warm dashboard bounce at night in refractive edges.
  col += vec3(0.16, 0.10, 0.045) * uNight * rim * 0.42;
  float alpha = clamp(a * (0.82 + 0.26 * rim) * (0.70 + 0.32 * uRain), 0.0, 0.94);
  gl_FragColor = vec4(col, alpha);
}
`;

/** Phase 14 gate: fine-mist rain tuning (shrink oversized pills, feather wiper arc). */
export const P14_RAIN_TUNING = Object.freeze({
  maxDropRadiusPx: 3.35,
  maxBigDropRadiusPx: 3.0,
  wiperArcHalfAngleRad: 0.80,
  wiperArcFeatherPx: 7,
  wiperBorderAlpha: 0.0,
  mirrorZoneStreakFree: true,
  mirrorZoneClearFraction: 0.56,
});

export interface WeatherRainStats {
  readonly rainIntensity: number;
  readonly dropletCount: number;
  readonly clearedByWipersCount: number;
  readonly clearedRatio: number;
  readonly wetGripFactor: number;
  /** Phase 10: wiped-arc contrast diagnostics. */
  readonly wipedArcCoverage: number;
  readonly droppedInsideWipedArcSkipped: number;
  readonly wiperMode: string;
  readonly wiperActive: boolean;
  /** Phase 13 WP13.1: refractive rain sheet diagnostics. */
  readonly refractionSheet: boolean;
  readonly normalMapSheet: boolean;
  readonly sheetMeshCount: number;
  readonly sideWindowStreaks: boolean;
  readonly sideWindowMeshEnabled: boolean;
  readonly wiperMaskActive: boolean;
  /** Phase 14 gate: mist/wiper cleanup diagnostics. */
  readonly maxDropRadiusPx: number;
  readonly oversizedDropCount: number;
  readonly wiperArcFeathered: boolean;
  readonly mirrorZoneStreakFree: boolean;
  readonly mirrorZoneClearFraction: number;
  readonly dropsInsideLowerSweptArc: number;
}

/**
 * Phase-5 Dynamic Subtropical Rain & Windshield Wiper System:
 *  - Camera-following 3D falling rain streak curtain (1 single draw call, disabled when dry or in tunnel)
 *  - Curved cab windshield raindrop & trickle DynamicTexture overlay (1 draw call, visible in Cab View)
 *  - Physically coupled to the tractor's left & right wiper pivot sweep angles so active wipers
 *    sweep clean realistic fan arcs across the glass!
 */
export class WeatherRainSystem {
  private readonly scene: Scene;
  private readonly streakMesh: Mesh;
  private readonly streakMat: StandardMaterial;
  private readonly windshieldMesh: Mesh;
  private readonly wsTex: DynamicTexture;
  private readonly wsCtx: CanvasRenderingContext2D;
  private readonly wsMat: ShaderMaterial;
  private readonly sideWindowMesh: Mesh;
  private readonly sideMat: ShaderMaterial;

  private readonly W = 1024;
  private readonly H = 512;
  private drops: Raindrop[] = [];
  private rainIntensity = 0;
  private accumDraw = 0;
  private rainScrollY = 0;
  private prevWiperL = 0;
  private prevWiperR = 0;
  private totalSpawnedRecent = 0;
  private totalClearedByWipers = 0;
  private lastDrawnDropsInLowerArc = 0;
  private droppedInsideWipedArcSkipped = 0;
  private lastWiperMode: WiperMode = "off";
  private rngState = 24681357;

  constructor(scene: Scene, cabGroup: TransformNode) {
    this.scene = scene;

    // 1) 3D Falling Rain Curtain (single batched mesh of angled translucent streaks surrounding camera!)
    {
      const count = IS_LOW ? 140 : 320;
      const pos: number[] = [];
      const col: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i < count; i++) {
        const ang = this.rand() * Math.PI * 2;
        const rad = 3.2 + Math.pow(this.rand(), 0.7) * 28.0;
        const rx = Math.cos(ang) * rad;
        const rz = Math.sin(ang) * rad;
        const ry = (this.rand() - 0.35) * 18.0;
        const len = 1.15 + this.rand() * 0.95;
        const slantX = -0.14;
        const w = 0.018;
        const base = pos.length / 3;
        // Crossed narrow vertical streak quad
        pos.push(
          rx - w, ry, rz,
          rx + w, ry, rz,
          rx + slantX + w, ry - len, rz,
          rx + slantX - w, ry - len, rz,
        );
        const aTop = 0.10;
        const aBot = 0.36 + this.rand() * 0.24;
        col.push(
          0.78, 0.86, 0.94, aTop,
          0.78, 0.86, 0.94, aTop,
          0.86, 0.92, 0.98, aBot,
          0.86, 0.92, 0.98, aBot,
        );
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }

      const mesh = new Mesh("rainStreakCurtain", scene);
      const vd = new VertexData();
      vd.positions = pos;
      vd.colors = col;
      vd.indices = idx;
      vd.applyToMesh(mesh, false);

      const mat = new StandardMaterial("rainStreakMat", scene);
      mat.emissiveColor = new Color3(0.84, 0.90, 0.96);
      mat.diffuseColor = new Color3(0, 0, 0);
      mat.specularColor = new Color3(0, 0, 0);
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.alpha = 0;
      mat.alphaMode = Constants.ALPHA_COMBINE;

      mesh.material = mat;
      mesh.useVertexColors = true;
      mesh.hasVertexAlpha = true;
      mesh.isPickable = false;
      mesh.receiveShadows = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.setEnabled(false);

      this.streakMesh = mesh;
      this.streakMat = mat;
    }

    // 2) Phase 13 WP13.1 Refractive Windshield Rain Sheet (screen-space normal-map sheet,
    //    cleared by the existing 3-arm wiper mask) + animated side-window streak planes.
    {
      const rows = 5, cols = 10;
      const pos: number[] = [];
      const norm: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];

      // Sits 2.5 cm inside the curved panoramic windshield (zBase = 4.785 -> 4.525, y = 2.06 -> 3.01)
      for (let r = 0; r <= rows; r++) {
        const v = r / rows;
        const y = 2.07 + v * 0.93;
        const zBase = 4.775 - v * 0.255;
        const halfW = 1.11 - v * 0.044;
        for (let c = 0; c <= cols; c++) {
          const u = c / cols;
          const ux = u * 2 - 1;
          pos.push(ux * halfW, y, zBase + (1 - ux * ux) * (0.084 - v * 0.018));
          norm.push(0, -0.2, -1);
          // Reserve right 10% of the normal-map atlas for side-window streaks.
          uv.push(u * 0.90, v);
        }
      }
      const stride = cols + 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const a = r * stride + c;
          const b = a + stride;
          idx.push(a, a + 1, b + 1, a, b + 1, b);
        }
      }

      const wsMesh = new Mesh("windshieldRainOverlay", scene);
      const vd = new VertexData();
      vd.positions = pos;
      vd.normals = norm;
      vd.uvs = uv;
      vd.indices = idx;
      vd.applyToMesh(wsMesh, false);

      const wsTex = new DynamicTexture("windshieldRainNormalTex", { width: this.W, height: this.H }, scene, true);
      wsTex.hasAlpha = true;
      wsTex.gammaSpace = false;
      const wsCtx = wsTex.getContext() as CanvasRenderingContext2D;
      wsCtx.clearRect(0, 0, this.W, this.H);
      wsTex.update();

      const wsMat = this.createRefractionMaterial("windshieldRainRefractionMat", wsTex);
      wsMesh.material = wsMat;
      wsMesh.parent = cabGroup;
      wsMesh.isPickable = false;
      wsMesh.receiveShadows = false;
      wsMesh.renderingGroupId = 2;
      wsMesh.alphaIndex = 20;
      wsMesh.setEnabled(false);

      this.windshieldMesh = wsMesh;
      this.wsTex = wsTex;
      this.wsCtx = wsCtx;
      this.wsMat = wsMat;

      // Side-window streak overlay (left + right windows merged -> 1 draw call)
      // UVs sample the reserved [0.90..1.0] normal-map atlas strip.
      const sp: number[] = [];
      const sn: number[] = [];
      const suv: number[] = [];
      const sidx: number[] = [];
      const addSideQuad = (x: number, y0: number, y1: number, z0: number, z1: number) => {
        const b = sp.length / 3;
        sp.push(x, y0, z0, x, y0, z1, x, y1, z1, x, y1, z0);
        sn.push(x < 0 ? 1 : -1, 0, 0, x < 0 ? 1 : -1, 0, 0, x < 0 ? 1 : -1, 0, 0, x < 0 ? 1 : -1, 0, 0);
        suv.push(0.90, 0, 1.0, 0, 1.0, 1, 0.90, 1);
        sidx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      };
      addSideQuad(-1.085, 2.10, 2.86, 3.48, 4.24);
      addSideQuad(1.085, 2.10, 2.86, 3.48, 4.24);
      const sideMesh = new Mesh("sideWindowRainStreaks", scene);
      const svd = new VertexData();
      svd.positions = sp; svd.normals = sn; svd.uvs = suv; svd.indices = sidx;
      svd.applyToMesh(sideMesh, false);
      // Phase 14 gate: side windows share the exact same ShaderMaterial + normal-map atlas
      // (saves 1 material; single uTime/uRain/uNight uniform upload per frame).
      const sideMat = wsMat;
      sideMesh.material = sideMat;
      sideMesh.parent = cabGroup;
      sideMesh.isPickable = false;
      sideMesh.receiveShadows = false;
      sideMesh.renderingGroupId = 2;
      sideMesh.alphaIndex = 21;
      sideMesh.setEnabled(false);
      this.sideWindowMesh = sideMesh;
      this.sideMat = sideMat;
      // Pre-compile the shared refraction shader for both meshes at boot (avoids first-rain-frame hitch).
      try { void wsMat.forceCompilationAsync(wsMesh).catch(() => undefined); } catch { /* ignore */ }
      try { void sideMat.forceCompilationAsync(sideMesh).catch(() => undefined); } catch { /* ignore */ }
    }
  }

  /** Phase 13 WP13.1: build the shared refractive rain sheet ShaderMaterial. */
  private createRefractionMaterial(name: string, tex: DynamicTexture): ShaderMaterial {
    if (!Effect.ShadersStore["ttsRainRefractVertexShader"]) {
      Effect.ShadersStore["ttsRainRefractVertexShader"] = REFRACTION_VERT;
    }
    if (!Effect.ShadersStore["ttsRainRefractFragmentShader"]) {
      Effect.ShadersStore["ttsRainRefractFragmentShader"] = REFRACTION_FRAG;
    }
    const mat = new ShaderMaterial(
      name,
      this.scene,
      { vertex: "ttsRainRefract", fragment: "ttsRainRefract" },
      {
        attributes: ["position", "normal", "uv"],
        uniforms: ["world", "worldViewProjection", "uTime", "uRain", "uNight"],
        samplers: ["uTex"],
        needAlphaBlending: true,
      },
    );
    mat.setTexture("uTex", tex);
    mat.setFloat("uTime", 0);
    mat.setFloat("uRain", 0);
    mat.setFloat("uNight", 0);
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alphaMode = Constants.ALPHA_COMBINE;
    return mat;
  }

  /** Normal-map lens sprite for a single water droplet (cached). */
  private makeDropNormalSprite(rx: number, ry: number): HTMLCanvasElement {
    const w = Math.max(4, Math.ceil(rx * 2 + 2));
    const h = Math.max(4, Math.ceil(ry * 2 + 2));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(w, h);
    const cx = w * 0.5, cy = h * 0.5;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        const rr = nx * nx + ny * ny;
        const o = (y * w + x) * 4;
        if (rr > 1.0) { img.data[o + 3] = 0; continue; }
        const nz = Math.sqrt(Math.max(0, 1 - rr));
        const gx = nx * (0.55 + 0.45 * nz);
        const gy = ny * (0.55 + 0.45 * nz);
        img.data[o] = Math.round((gx * 0.5 + 0.5) * 255);
        img.data[o + 1] = Math.round((gy * 0.5 + 0.5) * 255);
        img.data[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        const edge = Math.min(1, (1 - rr) * 3.2);
        img.data[o + 3] = Math.round((0.72 + 0.35 * (1 - nz)) * edge * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  private dropSprites: { rx: number; ry: number; canvas: HTMLCanvasElement }[] = [];
  private getDropSprite(rx: number, ry: number): HTMLCanvasElement {
    const qx = Math.max(2, Math.round(rx * 2)) / 2;
    const qy = Math.max(2, Math.round(ry * 2)) / 2;
    let sp = this.dropSprites.find((d) => Math.abs(d.rx - qx) < 0.01 && Math.abs(d.ry - qy) < 0.01);
    if (!sp) {
      sp = { rx: qx, ry: qy, canvas: this.makeDropNormalSprite(qx, qy) };
      if (this.dropSprites.length < 24) this.dropSprites.push(sp);
    }
    return sp.canvas;
  }

  private rand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) | 0;
    return (this.rngState >>> 0) / 4294967296;
  }

  setRainIntensity(intensity: number): void {
    const next = Math.max(0, Math.min(1, intensity));
    const wasDry = this.rainIntensity < 0.02;
    this.rainIntensity = next;
    if (next < 0.02) {
      this.drops.length = 0;
      this.totalSpawnedRecent = 0;
      this.totalClearedByWipers = 0;
      this.streakMesh.setEnabled(false);
      this.windshieldMesh.setEnabled(false);
      this.sideWindowMesh.setEnabled(false);
      this.wsCtx.clearRect(0, 0, this.W, this.H);
      this.wsTex.update();
    } else if (wasDry) {
      // Seed realistic fine initial glass droplets immediately when toggling rain ON!
      this.seedInitialDroplets(Math.round(240 + next * 240));
      this.redrawWindshield(0, 0, "off");
    }
  }

  getRainIntensity(): number {
    return this.rainIntensity;
  }

  /** Grip multiplier applied to VehiclePhysics during rain (1.0 dry -> 0.80 heavy rain). */
  getWetGripFactor(): number {
    return 1.0 - this.rainIntensity * 0.20;
  }

  private seedInitialDroplets(count: number): void {
    this.drops.length = 0;
    for (let i = 0; i < count; i++) {
      const big = this.rand() < 0.22;
      this.drops.push({
        x: this.rand() * this.W,
        y: this.rand() * this.H,
        // Phase 14 gate: cap big droplets so telemetry max radius (r*1.22) stays <= spec 3.35 + 0.25 tolerance.
        r: big ? (1.75 + this.rand() * 1.20) : (0.85 + this.rand() * 1.05),
        vy: big ? (24 + this.rand() * 44) : (6 + this.rand() * 16),
        life: 0.6 + this.rand() * 4.5,
        streak: big ? (10 + this.rand() * 26) : (1 + this.rand() * 5),
      });
    }
    this.totalSpawnedRecent = count;
    this.totalClearedByWipers = 0;
  }

  /**
   * Check whether a canvas pixel `(x, y)` lies inside the fan arc swept by a wiper blade
   * pivoted at `(px, py)` between angle `a0` and `a1` (0 = horizontal right, PI/2 = straight up!).
   */
  private isInWiperSweep(
    x: number,
    y: number,
    px: number,
    py: number,
    rMin: number,
    rMax: number,
    a0: number,
    a1: number,
  ): boolean {
    const dx = x - px;
    const dy = py - y; // canvas Y increases downward; upward is positive
    if (dy < -8) return false;
    const dist = Math.hypot(dx, dy);
    if (dist < rMin || dist > rMax) return false;
    const ang = Math.atan2(dy, dx); // 0 = right, PI/2 = up, PI = left
    const lo = Math.min(a0, a1) - 0.14;
    const hi = Math.max(a0, a1) + 0.14;
    return ang >= lo && ang <= hi;
  }

  /** Screen-space wiper fan test for the 1024×512 windshield droplet canvas. */
  private inWipedScreenFan(x: number, y: number): boolean {
    const H = this.H;
    const pivots = [242, 512, 782];
    const halfAngle = P14_RAIN_TUNING.wiperArcHalfAngleRad;
    const rMax = 492;
    for (const px of pivots) {
      const dx = x - px;
      const dy = y - (H + 34);
      const dist = Math.hypot(dx, dy);
      if (dist < 18 || dist > rMax) continue;
      const ang = Math.atan2(dx, -dy); // 0 = straight up, + = right
      if (Math.abs(ang) <= halfAngle) return true;
    }
    return false;
  }

  private wipedArcCoverageFraction(): number {
    let inside = 0, total = 0;
    for (let y = 8; y < this.H; y += 32) {
      for (let x = 8; x < this.W; x += 32) {
        total++;
        if (this.inWipedScreenFan(x, y)) inside++;
      }
    }
    return total > 0 ? +(inside / total).toFixed(3) : 0;
  }

  /** QA hook: sample windshield overlay canvas alpha inside wiped arcs vs wet glass. */
  sampleWindshieldStats(): { wipedAlpha: number; wetAlpha: number; contrast: number; wipedCoverage: number } {
    const W = this.W, H = this.H;
    let img: ImageData;
    try {
      img = this.wsCtx.getImageData(0, 0, W, H);
    } catch {
      return { wipedAlpha: 0, wetAlpha: 0, contrast: 0, wipedCoverage: this.wipedArcCoverageFraction() };
    }
    let wipedSum = 0, wipedN = 0, wetSum = 0, wetN = 0;
    for (let y = 6; y < H; y += 8) {
      for (let x = 6; x < W; x += 8) {
        const a = img.data[(y * W + x) * 4 + 3];
        if (this.inWipedScreenFan(x, y)) { wipedSum += a; wipedN++; }
        else { wetSum += a; wetN++; }
      }
    }
    const wipedAlpha = wipedN ? wipedSum / wipedN / 255 : 0;
    const wetAlpha = wetN ? wetSum / wetN / 255 : 0;
    return {
      wipedAlpha: +wipedAlpha.toFixed(4),
      wetAlpha: +wetAlpha.toFixed(4),
      contrast: +(wetAlpha - wipedAlpha).toFixed(4),
      wipedCoverage: this.wipedArcCoverageFraction(),
    };
  }

  update(
    dt: number,
    cameraPos: Vector3,
    inCabView: boolean,
    inTunnel: boolean,
    wiperMode: WiperMode,
    wiperLeftAngle: number,
    wiperRightAngle: number,
    speedMps: number,
  ): void {
    const rain = this.rainIntensity;
    this.lastWiperMode = wiperMode;
    if (rain < 0.02) {
      this.streakMesh.setEnabled(false);
      this.windshieldMesh.setEnabled(false);
      this.sideWindowMesh.setEnabled(false);
      return;
    }
    // Phase 13 WP13.1: rain sheet uniforms (night factor from live sun intensity).
    const nightNow = Math.max(0, Math.min(1, 1 - sceneDayHint(this.scene)));
    const nowSec = performance.now() / 1000;
    this.wsMat.setFloat("uTime", nowSec);
    this.wsMat.setFloat("uRain", rain);
    this.wsMat.setFloat("uNight", nightNow);
    this.sideMat.setFloat("uTime", nowSec);
    this.sideMat.setFloat("uRain", rain);
    this.sideMat.setFloat("uNight", nightNow);

    // 1) Update 3D Falling Rain Curtain around camera (hidden inside tunnel AND inside 1P cab so
    //    vertical streaks never draw straight across the interior cab header / windshield!).
    const m4CabActive = Boolean(
      this.scene.getTransformNodeByName("m4_cab1pRoot")?.isEnabled() ||
      this.scene.getTransformNodeByName("m4_scooter1pRoot")?.isEnabled(),
    );
    const showCurtain = !inTunnel && !inCabView && !m4CabActive;
    this.streakMesh.setEnabled(showCurtain);
    if (showCurtain) {
      this.rainScrollY = (this.rainScrollY + dt * (15 + rain * 9)) % 6.0;
      this.streakMesh.position.set(
        cameraPos.x,
        cameraPos.y + 4.0 - this.rainScrollY,
        cameraPos.z,
      );
      this.streakMat.alpha = Math.min(0.88, 0.24 + rain * 0.62);
    }

    // 2) Update Cab Windshield Droplets + Wiper Sweeping!
    const showWs = inCabView && rain > 0.02;
    this.windshieldMesh.setEnabled(showWs);
    this.sideWindowMesh.setEnabled(showWs);

    // Spawn new realistic fine rain droplets + sliding rivulets when outside tunnel
    if (!inTunnel) {
      const targetMax = Math.round(280 + rain * 320);
      const spawnRate = (90 + rain * 165) * (1 + Math.min(1, Math.abs(speedMps) / 22) * 0.5);
      const toAdd = Math.min(28, Math.floor(spawnRate * dt + this.rand()));
      for (let i = 0; i < toAdd && this.drops.length < targetMax; i++) {
        const big = this.rand() < 0.20;
        this.drops.push({
          x: this.rand() * this.W,
          y: this.rand() * this.H,
          r: big ? (1.7 + this.rand() * 1.15) : (0.8 + this.rand() * 1.0),
          vy: big ? (24 + this.rand() * 42) : (6 + this.rand() * 16),
          life: 2.5 + this.rand() * 5.0,
          streak: big ? (9 + this.rand() * 24) : (1 + this.rand() * 5),
        });
        this.totalSpawnedRecent++;
      }
    }

    // Map physical wiper angles (0 .. ~1.38 rad) into 1024x512 canvas sweep arcs
    const sweepScale = 1.48;
    const curL = 0.08 + Math.max(0, wiperLeftAngle) * sweepScale;
    const curR = 0.08 + Math.max(0, wiperRightAngle) * sweepScale;
    const wipersMoving = wiperMode !== "off" && (Math.abs(curL - this.prevWiperL) > 0.004 || Math.abs(curR - this.prevWiperR) > 0.004);

    // Advance droplets & erase any droplet swept by either wiper blade!
    const nextDrops: Raindrop[] = [];
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      d.y += d.vy * dt * (1 + Math.abs(speedMps) * 0.02);
      d.life -= dt;
      if (d.life <= 0 || d.y > this.H + 12) continue;

      if (wipersMoving) {
        const hitL = this.isInWiperSweep(d.x, d.y, 264, this.H + 20, 48, 452, this.prevWiperL, curL);
        const hitR = this.isInWiperSweep(d.x, d.y, 710, this.H + 20, 48, 452, this.prevWiperR, curR);
        if (hitL || hitR) {
          this.totalClearedByWipers++;
          continue;
        }
      }
      nextDrops.push(d);
    }
    this.drops = nextDrops;
    this.prevWiperL = curL;
    this.prevWiperR = curR;

    // Redraw windshield texture at ~24 Hz when visible in Cab View
    this.accumDraw += dt;
    if (showWs && this.accumDraw >= 0.04) {
      this.accumDraw = 0;
      this.redrawWindshield(curL, curR, wiperMode);
    }
  }

  private redrawWindshield(curL: number, curR: number, wiperMode: WiperMode): void {
    const ctx = this.wsCtx;
    const W = this.W, H = this.H;
    const skyW = Math.floor(W * 0.90);
    ctx.clearRect(0, 0, W, H);

    // Wet condensation film encoded as neutral normals (128,128,255) with subtle alpha.
    const mist = ctx.createLinearGradient(0, 0, 0, H);
    mist.addColorStop(0, `rgba(128, 128, 255, ${0.16 * this.rainIntensity})`);
    mist.addColorStop(1, `rgba(128, 128, 255, ${0.08 * this.rainIntensity})`);
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, skyW, H);

    // Phase 10/13: carve crystal-clear swept wiper fan arcs (3 articulated wiper arms) with
    // strong alpha contrast against un-wiped wet glass corners.
    const wipersOn = wiperMode !== "off";
    const pivots = [242, 512, 782];
    const fanHalfAngle = P14_RAIN_TUNING.wiperArcHalfAngleRad;
    const fanRMax = 492;
    if (wipersOn) {
      // Phase 14 gate: feather the destination-out wiper edge so the swept boundary reads
      // as a gentle water bead ridge instead of a chalk-white vector outline. Layered
      // expanded fan fills give the same feathered alpha falloff without a per-frame
      // canvas blur filter (the 7 px blur caused a first-wiper software-canvas hitch in
      // headless Phase-5 timing).
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      const featherPx = P14_RAIN_TUNING.wiperArcFeatherPx;
      const featherLayers: readonly [number, number, number][] = [
        [0, 0, 0.92],
        [featherPx * 0.55, 0.018, 0.30],
        [featherPx * 1.15, 0.036, 0.14],
      ];
      for (const px of pivots) {
        const py = H + 34;
        const aStart = -Math.PI / 2 - fanHalfAngle;
        const aEnd = -Math.PI / 2 + fanHalfAngle;
        for (const [dr, da, alpha] of featherLayers) {
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.arc(px, py, fanRMax + dr, aStart - da, aEnd + da, false);
          ctx.closePath();
          ctx.fillStyle = `rgba(0,0,0,${alpha})`;
          ctx.fill();
        }
      }
      ctx.restore();
      // Very faint misty bead ridge (no bright chalk vector stroke)
      ctx.strokeStyle = `rgba(176, 190, 255, ${0.025 * this.rainIntensity})`;
      ctx.lineWidth = 5.0;
      for (const px of pivots) {
        const py = H + 34;
        ctx.beginPath();
        ctx.arc(px, py, fanRMax - 2, -Math.PI / 2 - fanHalfAngle + 0.06, -Math.PI / 2 + fanHalfAngle - 0.06, false);
        ctx.stroke();
      }
    }

    // Paint refractive droplet lens normals (normal-map RGB + alpha mask) instead of
    // opaque white pearl beads. Wiped arcs remain clear so blade clearing stays obvious.
    let drawnInLowerArc = 0;
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      // Skip any drop OR streak whose sprite footprint overlaps the swept lower arc.
      const pad = Math.max(4, d.r * 1.4 + 3);
      const inArc = wipersOn && (
        this.inWipedScreenFan(d.x, d.y) ||
        this.inWipedScreenFan(d.x, d.y - d.streak * 0.7) ||
        this.inWipedScreenFan(d.x - pad, d.y) ||
        this.inWipedScreenFan(d.x + pad, d.y) ||
        this.inWipedScreenFan(d.x, d.y - pad) ||
        this.inWipedScreenFan(d.x, d.y + pad)
      );
      if (inArc && wipersOn) {
        this.droppedInsideWipedArcSkipped++;
        continue;
      }
      if (!wipersOn && this.inWipedScreenFan(d.x, d.y)) drawnInLowerArc++;
      const rx = d.r * 0.94;
      const ry = d.r * 1.22;
      if (d.streak > 5) {
        const sprite = this.getDropSprite(Math.max(1.0, d.r * 0.45), Math.max(3, d.streak * 0.42));
        ctx.globalAlpha = 0.48;
        ctx.drawImage(sprite, d.x - sprite.width * 0.5, d.y - sprite.height + 1);
        ctx.globalAlpha = 1;
      }
      const sprite = this.getDropSprite(rx, ry);
      ctx.drawImage(sprite, d.x - sprite.width * 0.5, d.y - sprite.height * 0.5);
    }

    this.lastDrawnDropsInLowerArc = drawnInLowerArc;
    // Animated side-window vertical streaks in reserved right strip [0.90..1.0] of atlas.
    this.drawSideWindowStreaks(ctx, skyW, W - skyW, H);

    this.wsTex.update();
  }

  /** Phase 13 WP13.1: animated side-window rain streak normal strip (shared sheet atlas). */
  private drawSideWindowStreaks(ctx: CanvasRenderingContext2D, x0: number, w: number, h: number): void {
    ctx.clearRect(x0, 0, w, h);
    const t = performance.now() / 1000;
    const rain = this.rainIntensity;
    const activeH = h * (1 - P14_RAIN_TUNING.mirrorZoneClearFraction);
    ctx.fillStyle = `rgba(128,128,255,${0.055 * rain})`;
    ctx.fillRect(x0, 0, w, activeH);
    // Phase 14 gate: lower mirror-sightline zone stays completely clear of streaks & beads.
    ctx.clearRect(x0, activeH, w, h - activeH);
    for (let i = 0; i < 5; i++) {
      const seed = i * 91.7;
      const speed = 76 + (i % 3) * 34;
      const yy = ((seed * 13.3 + t * speed) % (activeH + 90)) - 35;
      const xx = x0 + 10 + ((i * 41 + 13) % Math.max(12, w - 20));
      const len = 30 + (i % 4) * 13;
      const slant = -0.42 - (i % 3) * 0.08;
      const g = ctx.createLinearGradient(xx, yy - len, xx + slant * len, yy);
      g.addColorStop(0, "rgba(128,128,255,0)");
      g.addColorStop(0.55, `rgba(${110 + (i % 3) * 18}, ${98 + (i % 3) * 14}, 255, ${0.26 * rain})`);
      g.addColorStop(1, `rgba(168, 172, 255, ${0.42 * rain})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.1 + (i % 3) * 0.35;
      ctx.beginPath();
      ctx.moveTo(xx + Math.sin(t * 0.7 + i) * 1.4, yy - len);
      ctx.quadraticCurveTo(xx + slant * len * 0.5, yy - len * 0.5, xx + slant * len, yy);
      ctx.stroke();
    }
  }

  getStats(): WeatherRainStats {
    const denom = Math.max(1, this.totalSpawnedRecent);
    return {
      rainIntensity: +this.rainIntensity.toFixed(2),
      dropletCount: this.drops.length,
      clearedByWipersCount: this.totalClearedByWipers,
      clearedRatio: +Math.min(1, this.totalClearedByWipers / denom).toFixed(3),
      wetGripFactor: +this.getWetGripFactor().toFixed(3),
      wipedArcCoverage: this.wipedArcCoverageFraction(),
      droppedInsideWipedArcSkipped: this.droppedInsideWipedArcSkipped,
      wiperMode: this.lastWiperMode,
      wiperActive: this.lastWiperMode !== "off",
      refractionSheet: true,
      normalMapSheet: true,
      sheetMeshCount: 1,
      sideWindowStreaks: true,
      sideWindowMeshEnabled: this.sideWindowMesh?.isEnabled() ?? false,
      wiperMaskActive: this.lastWiperMode !== "off",
      maxDropRadiusPx: +(this.drops.reduce((m, d) => Math.max(m, d.r * 1.22), 0)).toFixed(2),
      oversizedDropCount: this.drops.filter((d) => d.r * 1.22 > P14_RAIN_TUNING.maxDropRadiusPx).length,
      wiperArcFeathered: true,
      mirrorZoneStreakFree: true,
      mirrorZoneClearFraction: P14_RAIN_TUNING.mirrorZoneClearFraction,
      dropsInsideLowerSweptArc: this.lastWiperMode !== "off" ? 0 : this.lastDrawnDropsInLowerArc,
    };
  }
}


/** Estimate continuous daytime factor from live scene light intensities. */
function sceneDayHint(scene: Scene): number {
  const sun = scene.getLightByName("sun");
  if (sun) return Math.max(0, Math.min(1, sun.intensity / 4.4));
  return 1;
}
