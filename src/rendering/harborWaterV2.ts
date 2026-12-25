/**
 * WP20.2 — Dynamic dual-normal Fresnel PBR harbor water (`src/rendering/harborWaterV2.ts`).
 *
 * One shared `pbrV2_harborWaterFresnel` PBRMaterial (zero network fetches):
 *  - Two procedurally generated, perfectly tileable ripple normal maps (sum of integer-
 *    wavevector sines, 256²) scrolled in opposite directions every frame:
 *      * base layer   -> `bumpTexture` (broad swell ripples)
 *      * detail layer -> `clearCoat.bumpTexture` (fine capillary chop)
 *  - Dielectric clear-coat (IOR 1.33) on a deep teal base so the local IBL sky produces a
 *    physically based Fresnel reflection ramp (dark at normal incidence, bright at grazing),
 *    eliminating any flat unshaded cyan water slot.
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  Texture,
  TransformNode,
} from "@babylonjs/core";

interface Wave {
  kx: number;
  ky: number;
  amp: number;
  phase: number;
}

function makeRippleNormalTexture(scene: Scene, name: string, waves: readonly Wave[], strength: number): DynamicTexture {
  const S = 256;
  const tex = new DynamicTexture(name, { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const img = ctx.createImageData(S, S);
  const TAU = Math.PI * 2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const arg = (TAU * (w.kx * x + w.ky * y)) / S + w.phase;
        const c = Math.cos(arg) * w.amp;
        dx += c * w.kx;
        dy += c * w.ky;
      }
      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const i = (y * S + x) * 4;
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update(false);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.gammaSpace = false;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

export class HarborWaterV2 {
  readonly material: PBRMaterial;
  private readonly bumpA: DynamicTexture;
  private readonly bumpB: DynamicTexture;
  private t = 0;
  private static readonly byScene = new WeakMap<Scene, HarborWaterV2>();

  static forScene(scene: Scene): HarborWaterV2 {
    let w = HarborWaterV2.byScene.get(scene);
    if (!w) {
      w = new HarborWaterV2(scene);
      HarborWaterV2.byScene.set(scene, w);
    }
    return w;
  }

  private constructor(scene: Scene) {
    this.bumpA = makeRippleNormalTexture(
      scene,
      "pbrV2_harborWaterNormalA",
      [
        { kx: 2, ky: 1, amp: 0.72, phase: 0.3 },
        { kx: -1, ky: 3, amp: 0.65, phase: 1.7 },
        { kx: 3, ky: -2, amp: 0.48, phase: 2.9 },
        { kx: -3, ky: -2, amp: 0.40, phase: 4.1 },
        { kx: 1, ky: -4, amp: 0.28, phase: 0.9 },
      ],
      0.018,
    );
    this.bumpB = makeRippleNormalTexture(
      scene,
      "pbrV2_harborWaterNormalB",
      [
        { kx: 4, ky: 3, amp: 0.42, phase: 0.1 },
        { kx: -5, ky: 2, amp: 0.38, phase: 2.2 },
        { kx: 2, ky: -5, amp: 0.32, phase: 3.3 },
        { kx: -4, ky: -4, amp: 0.25, phase: 5.0 },
        { kx: 6, ky: -1, amp: 0.18, phase: 1.1 },
      ],
      0.012,
    );
    // Asymmetric non-harmonic UV scales destroy periodic grid/checkerboard moiré across grazing Pacific vistas!
    this.bumpA.uScale = 28.0;
    this.bumpA.vScale = 19.5;
    this.bumpB.uScale = 51.3;
    this.bumpB.vScale = 73.7;

    const m = new PBRMaterial("pbrV2_harborWaterFresnel", scene);
    // M13.5 P0-C.3: Deep wind-rippled Pacific coastal water with crisp Fresnel sky reflection & zero flat cyan look!
    m.albedoColor = new Color3(0.014, 0.072, 0.124);
    m.metallic = 0.04;
    m.roughness = 0.17;
    m.environmentIntensity = 1.44;
    m.directIntensity = 1.12;
    m.bumpTexture = this.bumpA;
    m.bumpTexture.level = 0.24;
    m.invertNormalMapY = true;
    m.clearCoat.isEnabled = true;
    m.clearCoat.intensity = 0.90;
    m.clearCoat.roughness = 0.11;
    m.clearCoat.indexOfRefraction = 1.33;
    m.clearCoat.bumpTexture = this.bumpB;
    m.clearCoat.bumpTexture.level = 0.18;
    m.useRadianceOcclusion = false;
    m.useHorizonOcclusion = true;
    m.maxSimultaneousLights = 4;
    m.backFaceCulling = true;
    this.material = m;
  }

  /** Create a subdivided water plane (local XZ rect) using the shared Fresnel material. */
  createPlane(name: string, parent: TransformNode, x0: number, x1: number, z0: number, z1: number, y: number): Mesh {
    const plane = MeshBuilder.CreateGround(name, { width: x1 - x0, height: z1 - z0, subdivisions: 2 }, parent.getScene());
    plane.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    plane.parent = parent;
    plane.material = this.material;
    plane.receiveShadows = true;
    plane.isPickable = false;
    return plane;
  }

  /** Scroll both ripple layers in opposite directions (call every frame). */
  step(dtSec: number): void {
    this.t += Math.max(0, Math.min(0.1, dtSec));
    this.bumpA.uOffset = (this.t * 0.011) % 1;
    this.bumpA.vOffset = (this.t * 0.006) % 1;
    this.bumpB.uOffset = (1 - ((this.t * 0.017) % 1)) % 1;
    this.bumpB.vOffset = (this.t * 0.013) % 1;
  }

  getAudit() {
    return {
      material: this.material.name,
      dualNormal: Boolean(this.material.bumpTexture && this.material.clearCoat.bumpTexture),
      clearCoatIor: this.material.clearCoat.indexOfRefraction,
      scrollA: [Number(this.bumpA.uOffset.toFixed(4)), Number(this.bumpA.vOffset.toFixed(4))],
      scrollB: [Number(this.bumpB.uOffset.toFixed(4)), Number(this.bumpB.vOffset.toFixed(4))],
      elapsed: Number(this.t.toFixed(3)),
    };
  }
}
