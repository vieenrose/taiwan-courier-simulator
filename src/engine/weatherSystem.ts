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
  private readonly wsMat: StandardMaterial;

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

    // 2) Curved Windshield Droplet & Wiper-Arc Overlay Mesh (mounted inside coe-tractor curved panoramic windshield!)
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
          uv.push(u, v);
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

      const wsTex = new DynamicTexture("windshieldRainTex", { width: this.W, height: this.H }, scene, true);
      wsTex.hasAlpha = true;
      const wsCtx = wsTex.getContext() as CanvasRenderingContext2D;
      wsCtx.clearRect(0, 0, this.W, this.H);
      wsTex.update();

      const wsMat = new StandardMaterial("windshieldRainMat", scene);
      wsMat.diffuseTexture = wsTex;
      wsMat.emissiveTexture = wsTex;
      wsMat.opacityTexture = wsTex;
      wsMat.useAlphaFromDiffuseTexture = true;
      wsMat.diffuseColor = new Color3(0, 0, 0);
      wsMat.emissiveColor = new Color3(0.92, 0.96, 1.0);
      wsMat.specularColor = new Color3(0, 0, 0);
      wsMat.disableLighting = true;
      wsMat.backFaceCulling = false;
      wsMat.disableDepthWrite = true;
      wsMat.alpha = 0.96;

      wsMesh.material = wsMat;
      wsMesh.parent = cabGroup;
      wsMesh.isPickable = false;
      wsMesh.receiveShadows = false;
      wsMesh.setEnabled(false);

      this.windshieldMesh = wsMesh;
      this.wsTex = wsTex;
      this.wsCtx = wsCtx;
      this.wsMat = wsMat;
    }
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
        r: big ? (2.6 + this.rand() * 2.2) : (1.1 + this.rand() * 1.7),
        vy: big ? (28 + this.rand() * 52) : (6 + this.rand() * 18),
        life: 0.6 + this.rand() * 4.5,
        streak: big ? (18 + this.rand() * 46) : (2 + this.rand() * 10),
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
    const halfAngle = 0.66;
    const rMax = 492;
    for (const px of pivots) {
      const dx = x - px;
      const dy = y - (H + 34);
      const dist = Math.hypot(dx, dy);
      if (dist < 26 || dist > rMax) continue;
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
      return;
    }

    // 1) Update 3D Falling Rain Curtain around camera (hidden inside tunnel!)
    const showCurtain = !inTunnel;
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
          r: big ? (2.5 + this.rand() * 2.1) : (1.1 + this.rand() * 1.6),
          vy: big ? (26 + this.rand() * 50) : (6 + this.rand() * 18),
          life: 2.5 + this.rand() * 5.0,
          streak: big ? (16 + this.rand() * 42) : (2 + this.rand() * 9),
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
    ctx.clearRect(0, 0, W, H);

    // Subtle wet condensation film on un-wiped upper corners of glass
    const mist = ctx.createLinearGradient(0, 0, 0, H);
    mist.addColorStop(0, `rgba(170, 192, 210, ${0.15 * this.rainIntensity})`);
    mist.addColorStop(1, `rgba(155, 178, 198, ${0.06 * this.rainIntensity})`);
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, W, H);

    // Phase 10: carve crystal-clear swept wiper fan arcs (3 articulated wiper arms) with
    // strong contrast against the un-wiped wet glass corners.
    const wipersOn = wiperMode !== "off";
    const pivots = [242, 512, 782];
    const fanHalfAngle = 0.66;
    const fanRMax = 492;
    if (wipersOn) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      for (const px of pivots) {
        const py = H + 34;
        const aStart = -Math.PI / 2 - fanHalfAngle;
        const aEnd = -Math.PI / 2 + fanHalfAngle;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.arc(px, py, fanRMax, aStart, aEnd, false);
        ctx.closePath();
        ctx.fillStyle = "rgba(0,0,0,0.94)";
        ctx.fill();
      }
      ctx.restore();

      // Delicate beaded water ridge along outer arc radius of each swept fan
      ctx.strokeStyle = `rgba(222, 236, 248, ${0.34 * this.rainIntensity})`;
      ctx.lineWidth = 2.6;
      for (const px of pivots) {
        const py = H + 34;
        ctx.beginPath();
        ctx.arc(px, py, fanRMax, -Math.PI / 2 - fanHalfAngle + 0.02, -Math.PI / 2 + fanHalfAngle - 0.02, false);
        ctx.stroke();
      }
      // Subtle swept water streak right behind moving blades
      ctx.strokeStyle = `rgba(232, 244, 255, ${0.30 * this.rainIntensity})`;
      ctx.lineWidth = 3.0;
      for (const [px, ang] of [[242, curL], [512, (curL + curR) * 0.5], [782, curR]] as const) {
        const py = H + 34;
        const a = -Math.PI / 2 + (ang - 1.0) * 0.55 + (px === 782 ? 0.18 : px === 242 ? -0.18 : 0);
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(a) * 42, py + Math.sin(a) * 42);
        ctx.lineTo(px + Math.cos(a) * fanRMax, py + Math.sin(a) * fanRMax);
        ctx.stroke();
      }
    }

    // Paint fine realistic refracting raindrops & thin vertical gravity rivulets.
    // When wipers are active, beads inside the already-wiped fan arcs are reduced to a
    // faint damp film so the contrast between wiped glass and wet corners is unmistakable.
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (wipersOn && this.inWipedScreenFan(d.x, d.y)) {
        this.droppedInsideWipedArcSkipped++;
        if (i % 3 === 0) {
          ctx.fillStyle = "rgba(190, 214, 232, 0.10)";
          ctx.beginPath();
          ctx.ellipse(d.x, d.y, d.r * 0.55, d.r * 0.7, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }
      if (d.streak > 6) {
        const tg = ctx.createLinearGradient(d.x, d.y - d.streak, d.x, d.y);
        tg.addColorStop(0, "rgba(195,216,232,0)");
        tg.addColorStop(1, "rgba(210,230,246,0.36)");
        ctx.strokeStyle = tg;
        ctx.lineWidth = Math.max(0.9, d.r * 0.38);
        ctx.beginPath();
        ctx.moveTo(d.x, d.y - d.streak);
        ctx.lineTo(d.x, d.y);
        ctx.stroke();
      }
      // Crisp lower dark refraction meniscus
      ctx.fillStyle = "rgba(22, 34, 46, 0.44)";
      ctx.beginPath();
      ctx.ellipse(d.x, d.y + 0.7, d.r * 1.02, d.r * 1.32, 0, 0, Math.PI * 2);
      ctx.fill();
      // Subtle translucent water lens
      ctx.fillStyle = "rgba(188, 212, 232, 0.38)";
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.r * 0.94, d.r * 1.22, 0, 0, Math.PI * 2);
      ctx.fill();
      // Tiny sky glint at upper edge of bead
      ctx.fillStyle = "rgba(246, 252, 255, 0.85)";
      ctx.beginPath();
      ctx.arc(d.x - d.r * 0.28, d.y - d.r * 0.38, Math.max(0.7, d.r * 0.28), 0, Math.PI * 2);
      ctx.fill();
    }

    this.wsTex.update();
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
    };
  }
}
