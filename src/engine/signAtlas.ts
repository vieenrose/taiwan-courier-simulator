import {
  Scene, DynamicTexture, StandardMaterial, Color3, Mesh, VertexBuffer,
} from "@babylonjs/core";
import { IS_AA_MODE } from "../quality";

const ATLAS_BY_SCENE = new WeakMap<Scene, SignAtlas>();

/**
 * Single-texture UV Sign Atlas packing all highway signs, depot headers,
 * shop signs, warning boards, speed limits, and km markers into ONE
 * 2048x1024 DynamicTexture + ONE shared StandardMaterial.
 *
 * Collapses ~42 separate sign materials & textures into 1 material and
 * enables merging static signs per spatial chunk!
 */
export class SignAtlas {
  readonly material: StandardMaterial;
  readonly texture: DynamicTexture;
  private nightGlow01 = 0;
  private readonly cols = 8;
  private readonly rows = 16;
  private readonly texW = IS_AA_MODE ? 1024 : 2048;
  private readonly texH = IS_AA_MODE ? 1024 : 2048;
  private readonly cellW = IS_AA_MODE ? 128 : 256;
  private readonly cellH = IS_AA_MODE ? 64 : 128;
  private readonly drawScale = IS_AA_MODE ? 0.5 : 1.0;
  private readonly slots = new Map<string, number>();
  private nextSlot = 0;
  private dirty = false;

  constructor(scene: Scene) {
    this.texture = new DynamicTexture("signAtlasTex", { width: this.texW, height: this.texH }, scene, true);
    this.texture.anisotropicFilteringLevel = 8;
    const ctx = this.texture.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = "#042e17";
    ctx.fillRect(0, 0, this.texW, this.texH);
    this.dirty = true;
    scene.onBeforeRenderObservable.add(() => {
      if (this.dirty) {
        this.dirty = false;
        this.texture.update();
      }
    });

    const mat = new StandardMaterial("signAtlasMat", scene);
    mat.diffuseTexture = this.texture;
    mat.emissiveTexture = this.texture;
    mat.emissiveColor = new Color3(0.16, 0.16, 0.16);
    mat.specularColor = new Color3(0.04, 0.04, 0.04);
    // Single-sided front face: galvanized metal backing plate shows cleanly from behind
    mat.backFaceCulling = true;
    this.material = mat;
  }

  static forScene(scene: Scene): SignAtlas {
    let atlas = ATLAS_BY_SCENE.get(scene);
    if (!atlas) {
      atlas = new SignAtlas(scene);
      ATLAS_BY_SCENE.set(scene, atlas);
    }
    return atlas;
  }

  private getOrDrawSlot(
    key: string,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    redraw = false,
  ): number {
    const existing = this.slots.get(key);
    if (existing !== undefined && !redraw) return existing;

    const slot = existing !== undefined
      ? existing
      : (this.nextSlot < this.cols * this.rows ? this.nextSlot++ : this.cols * this.rows - 1);
    this.slots.set(key, slot);

    const col = slot % this.cols;
    const row = Math.floor(slot / this.cols);
    const ox = col * this.cellW;
    const oy = row * this.cellH;
    const ctx = this.texture.getContext() as CanvasRenderingContext2D;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, this.cellW, this.cellH);
    ctx.clip();
    ctx.translate(ox, oy);
    if (this.drawScale !== 1.0) ctx.scale(this.drawScale, this.drawScale);
    draw(ctx, 256, 128);
    ctx.restore();
    this.dirty = true;
    return slot;
  }

  /** Apply (or redraw into the SAME slot) a dynamic atlas texture block — used by cargo/company decals. */
  applyDynamicSlot(
    mesh: Mesh,
    key: string,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  ): void {
    this.applySlotInternal(mesh, key, draw, true);
  }

  /** Assign the shared atlas material to `mesh` and remap its UVs to the allocated slot. */
  applySlot(
    mesh: Mesh,
    key: string,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  ): void {
    this.applySlotInternal(mesh, key, draw, false, 0, 0, 1, 1);
  }

  /**
   * Assign the shared atlas material + a sub-region of one slot cell (ru/rv are
   * normalized 0..1 left/right, top/bottom inside the cell). Lets several meshes
   * share one atlas slot (e.g. the trailer rear fleet badge + tail/marker lamps)
   * with zero extra slots or texture uploads.
   */
  applySlotRegion(
    mesh: Mesh,
    key: string,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    ru0: number, rv0: number, ru1: number, rv1: number,
  ): void {
    this.applySlotInternal(mesh, key, draw, false, ru0, rv0, ru1, rv1);
  }

  /**
   * Redraw an existing atlas slot in-place without touching mesh UVs.
   * Safe to call repeatedly on meshes whose UVs were already mapped by applyDynamicSlot.
   */
  redrawSlot(
    key: string,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  ): boolean {
    if (!this.slots.has(key)) return false;
    this.getOrDrawSlot(key, draw, true);
    return true;
  }

  private applySlotInternal(
    mesh: Mesh,
    key: string,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    redraw: boolean,
    ru0 = 0, rv0 = 0, ru1 = 1, rv1 = 1,
  ): void {
    const slot = this.getOrDrawSlot(key, draw, redraw);
    const col = slot % this.cols;
    const row = Math.floor(slot / this.cols);
    // Inset 2 px to prevent linear/mipmap bleeding across neighbouring tiles
    const pad = 2;
    const u0 = (col * this.cellW + ru0 * this.cellW + pad) / this.texW;
    const u1 = (col * this.cellW + ru1 * this.cellW - pad) / this.texW;
    // DynamicTexture has invertY=true: canvas y=0 maps to v=1, y=texH maps to v=0
    const v1 = 1 - (row * this.cellH + rv0 * this.cellH + pad) / this.texH;
    const v0 = 1 - (row * this.cellH + rv1 * this.cellH - pad) / this.texH;

    const uv = mesh.getVerticesData(VertexBuffer.UVKind);
    if (uv) {
      const remapped = new Float32Array(uv.length);
      for (let i = 0; i < uv.length; i += 2) {
        remapped[i] = u0 + uv[i] * (u1 - u0);
        remapped[i + 1] = v0 + uv[i + 1] * (v1 - v0);
      }
      mesh.setVerticesData(VertexBuffer.UVKind, remapped);
    }
    mesh.material = this.material;
  }

  getStats(): { usedSlots: number; capacity: number; keys: string[] } {
    return {
      usedSlots: this.slots.size,
      capacity: this.cols * this.rows,
      keys: Array.from(this.slots.keys()),
    };
  }

  /** Phase 7/14: emissive night mask for every sign/decal in the atlas, clamped at dusk/night
   *  so bright lightboxes (e.g. 麵館 / 便利商店) stay crisp (~0.75-0.85 luminance) without clipping to 1.0 white. */
  setNightGlow(night01: number): void {
    const n = Math.max(0, Math.min(1, night01));
    this.nightGlow01 = n;
    const base = 0.16;
    const v = Math.min(0.64, base + 0.48 * n);
    this.material.emissiveColor.set(v, v, v);
  }

  /** Draw a green Taiwan highway/depot sign (white border + bilingual text) onto `mesh`. */
  applyHighwaySign(mesh: Mesh, lines: string[], sub?: string): void {
    const key = `hwy:${lines.join("|")}|${sub ?? ""}`;
    this.applySlot(mesh, key, (ctx, w, h) => {
      ctx.fillStyle = "#043018";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 5;
      ctx.strokeRect(5, 5, w - 10, h - 10);
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const startY = sub ? h * 0.28 : h * 0.5;
      ctx.font = `bold ${lines.length > 1 ? 23 : 32}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      lines.forEach((line, i) => ctx.fillText(line, w / 2, startY + i * 28));
      if (sub) {
        ctx.font = "bold 17px sans-serif";
        ctx.fillText(sub, w / 2, h * 0.80);
      }
    });
  }

  /** Draw a Taiwan shop / warning / km sign onto `mesh`. */
  applyShopSign(mesh: Mesh, text: string, bg: string, fg = "#ffffff"): void {
    const key = `shop:${text}|${bg.toLowerCase()}|${fg.toLowerCase()}`;
    this.applySlot(mesh, key, (ctx, w, h) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(255,255,255,0.82)";
      ctx.lineWidth = 5;
      ctx.strokeRect(5, 5, w - 10, h - 10);
      ctx.fillStyle = fg;
      let fs = 54;
      ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      while (ctx.measureText(text).width > w - 26 && fs > 18) {
        fs -= 2;
        ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, w / 2, h / 2 + 3);
    });
  }
}
