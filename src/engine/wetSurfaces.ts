/**
 * Phase 10/13: Wet-road & wet-depot concrete PBR response registry.
 *
 * Tracks shared PBR asphalt + concrete materials so a single call updates
 * roughness, albedo darkening, clearcoat sheen and environment reflection as
 * weather wetness rises (rain) and gradually dries after the rain stops.
 *
 * Phase 13 WP13.1: wet targets stay well below 0.35 roughness, with a dark
 * soaked-asphalt albedo shift and strong grazing Fresnel sheen rather than a
 * matte dry-looking surface.
 */

import type { PBRMaterial, StandardMaterial, Scene } from "@babylonjs/core";
import { Color3 } from "@babylonjs/core";

export interface WetSurfaceProfile {
  readonly name: string;
  readonly dryRoughness: number;
  readonly wetRoughness: number;
  readonly dryEnv: number;
  readonly wetEnv: number;
  readonly clearcoatIntensity: number;
  readonly dryClearcoatRoughness: number;
  readonly wetClearcoatRoughness: number;
  /** Phase 13: albedo luminance darkening at full wetness (soaked asphalt). */
  readonly albedoDarkening: number;
  /** Phase 14: StandardMaterial wet specular boost + glossy highlight power. */
  readonly standardSpecBoost?: number;
  readonly standardWetSpecPower?: number;
}

type WetMaterial = PBRMaterial | StandardMaterial;

interface WetEntry {
  mat: WetMaterial;
  profile: WetSurfaceProfile;
  baseAlbedo: Color3;
  baseSpecular?: Color3;
  baseSpecularPower?: number;
  isPbr: boolean;
}

const WET_MATERIALS = new WeakMap<Scene, WetEntry[]>();
const LAST_WETNESS = new WeakMap<Scene, number>();

export function registerWetSurface(scene: Scene, mat: WetMaterial, profile: WetSurfaceProfile): void {
  let list = WET_MATERIALS.get(scene);
  if (!list) {
    list = [];
    WET_MATERIALS.set(scene, list);
  }
  if (list.some((e) => e.mat === mat)) return;
  const isPbr = mat instanceof Object && "clearCoat" in (mat as object) && "albedoColor" in (mat as object);
  if (isPbr) {
    const pbr = mat as PBRMaterial;
    list.push({
      mat,
      profile,
      baseAlbedo: pbr.albedoColor ? pbr.albedoColor.clone() : Color3.White(),
      isPbr: true,
    });
  } else {
    const std = mat as StandardMaterial;
    list.push({
      mat,
      profile,
      baseAlbedo: std.diffuseColor ? std.diffuseColor.clone() : Color3.White(),
      baseSpecular: std.specularColor ? std.specularColor.clone() : new Color3(0.08, 0.08, 0.08),
      baseSpecularPower: typeof std.specularPower === "number" ? std.specularPower : 32,
      isPbr: false,
    });
  }
}

export function getWetSurfaceCount(scene: Scene): number {
  return WET_MATERIALS.get(scene)?.length ?? 0;
}

/**
 * Apply wetness 0..1 to every registered PBR road/concrete material.
 * Post-rain drying is handled upstream by `stepSurfaceWetness`, so this
 * function is purely a deterministic material update.
 */
export function setSurfaceWetness(scene: Scene, wetness: number): void {
  const w = Math.max(0, Math.min(1, Number.isFinite(wetness) ? wetness : 0));
  LAST_WETNESS.set(scene, w);
  const list = WET_MATERIALS.get(scene);
  if (!list) return;
  for (const entry of list) {
    const { mat, profile, baseAlbedo } = entry;
    if (!mat) continue;
    const dark = 1 - profile.albedoDarkening * w;
    if (entry.isPbr) {
      const pbr = mat as PBRMaterial;
      // Phase 13/14: wet asphalt & concrete darken (soaked aggregate) and gain a
      // stronger Fresnel sheen; roughness drops below 0.35 as soon as it is wet.
      const rough = profile.dryRoughness + (profile.wetRoughness - profile.dryRoughness) * w;
      pbr.roughness = rough;
      pbr.environmentIntensity = profile.dryEnv + (profile.wetEnv - profile.dryEnv) * w;
      if (pbr.albedoColor) {
        pbr.albedoColor.set(baseAlbedo.r * dark, baseAlbedo.g * dark, baseAlbedo.b * dark);
      }
      const cc = pbr.clearCoat;
      if (cc) {
        cc.isEnabled = w > 0.04;
        cc.intensity = Math.min(1, w * profile.clearcoatIntensity);
        cc.roughness = profile.dryClearcoatRoughness + (profile.wetClearcoatRoughness - profile.dryClearcoatRoughness) * w;
      }
    } else {
      // Phase 14: concrete aprons/plinth, curbs & gravel shoulders are StandardMaterials.
      // Drive the same soaked darkening + glossy specular response from the shared wetness uniform.
      const std = mat as StandardMaterial;
      std.diffuseColor.set(baseAlbedo.r * dark, baseAlbedo.g * dark, baseAlbedo.b * dark);
      if (entry.baseSpecular) {
        const boost = 1 + (profile.standardSpecBoost ?? 1.8) * w;
        std.specularColor.set(
          Math.min(1, entry.baseSpecular.r * boost + 0.06 * w),
          Math.min(1, entry.baseSpecular.g * boost + 0.07 * w),
          Math.min(1, entry.baseSpecular.b * boost + 0.08 * w),
        );
      }
      const wetPow = profile.standardWetSpecPower ?? 96;
      const basePow = entry.baseSpecularPower ?? 32;
      std.specularPower = basePow + (wetPow - basePow) * w;
    }
  }
}

/** Phase 13 WP13.1 verification telemetry: live roughness/albedo/sheen response. */
export function getWetSurfaceTelemetry(scene: Scene): {
  wetness: number;
  surfaceCount: number;
  asphaltRoughness: number;
  asphaltAlbedoDarkening: number;
  asphaltClearcoat: number;
  asphaltEnvIntensity: number;
  depotRoughness: number;
  apronRoughness: number;
  apronAlbedoDarkening: number;
  apronClearcoat: number;
  concreteStandardDarkening: number;
  shoulderStandardDarkening: number;
  shoulderSpecularBoost: number;
  wetRoughnessGatedBelow035: boolean;
} {
  const w = LAST_WETNESS.get(scene) ?? 0;
  const list = WET_MATERIALS.get(scene) ?? [];
  const asphalt = list.find((e) => e.profile.name === "asphalt");
  const depot = list.find((e) => e.profile.name === "depotConcrete");
  const concreteStd = list.find((e) => e.profile.name === "weatheredConcrete");
  const shoulder = list.find((e) => e.profile.name === "shoulderGravel");
  const darken = asphalt ? 1 - asphalt.profile.albedoDarkening * w : 1;
  const apronDarken = depot ? 1 - depot.profile.albedoDarkening * w : 1;
  const ar = asphalt && asphalt.isPbr ? Number((asphalt.mat as PBRMaterial).roughness ?? 1) : 1;
  const dr = depot && depot.isPbr ? Number((depot.mat as PBRMaterial).roughness ?? 1) : 1;
  const apronRough = dr;
  const concreteBase = concreteStd ? (concreteStd.baseAlbedo.r + concreteStd.baseAlbedo.g + concreteStd.baseAlbedo.b) / 3 : 1;
  const concreteNow = concreteStd && !concreteStd.isPbr ? ((concreteStd.mat as StandardMaterial).diffuseColor.r + (concreteStd.mat as StandardMaterial).diffuseColor.g + (concreteStd.mat as StandardMaterial).diffuseColor.b) / 3 : 1;
  const shoulderBase = shoulder ? (shoulder.baseAlbedo.r + shoulder.baseAlbedo.g + shoulder.baseAlbedo.b) / 3 : 1;
  const shoulderNow = shoulder && !shoulder.isPbr ? ((shoulder.mat as StandardMaterial).diffuseColor.r + (shoulder.mat as StandardMaterial).diffuseColor.g + (shoulder.mat as StandardMaterial).diffuseColor.b) / 3 : 1;
  const shoulderSpecBase = shoulder?.baseSpecular ? (shoulder.baseSpecular.r + shoulder.baseSpecular.g + shoulder.baseSpecular.b) / 3 : 0.04;
  const shoulderSpecNow = shoulder && !shoulder.isPbr ? ((shoulder.mat as StandardMaterial).specularColor.r + (shoulder.mat as StandardMaterial).specularColor.g + (shoulder.mat as StandardMaterial).specularColor.b) / 3 : shoulderSpecBase;
  return {
    wetness: +w.toFixed(3),
    surfaceCount: list.length,
    asphaltRoughness: +ar.toFixed(3),
    asphaltAlbedoDarkening: +darken.toFixed(3),
    asphaltClearcoat: +(asphalt && asphalt.isPbr ? ((asphalt.mat as PBRMaterial).clearCoat?.intensity ?? 0) : 0).toFixed(3),
    asphaltEnvIntensity: +(asphalt && asphalt.isPbr ? ((asphalt.mat as PBRMaterial).environmentIntensity ?? 0) : 0).toFixed(3),
    depotRoughness: +dr.toFixed(3),
    apronRoughness: +apronRough.toFixed(3),
    apronAlbedoDarkening: +apronDarken.toFixed(3),
    apronClearcoat: +(depot && depot.isPbr ? ((depot.mat as PBRMaterial).clearCoat?.intensity ?? 0) : 0).toFixed(3),
    concreteStandardDarkening: concreteBase > 0 ? +(concreteNow / concreteBase).toFixed(3) : 1,
    shoulderStandardDarkening: shoulderBase > 0 ? +(shoulderNow / shoulderBase).toFixed(3) : 1,
    shoulderSpecularBoost: shoulderSpecBase > 0 ? +(shoulderSpecNow / shoulderSpecBase).toFixed(3) : 1,
    wetRoughnessGatedBelow035: w < 0.08 ? true : ar < 0.35 && dr < 0.35,
  };
}

/**
 * Phase 14 gate: pre-compile the wet clearcoat shader variant at boot so the first
 * rainy frame does not trigger a PBR recompile hitch (which delayed wiper updates
 * in headless Phase-5 verification). Restores the current dry wetness afterwards.
 */
export async function prewarmWetSurfaceShaders(scene: Scene): Promise<void> {
  const list = WET_MATERIALS.get(scene) ?? [];
  const tasks: Promise<unknown>[] = [];
  for (const entry of list) {
    if (!entry.isPbr) continue;
    const pbr = entry.mat as PBRMaterial;
    const cc = pbr.clearCoat;
    if (!cc) continue;
    const mesh = scene.meshes.find((m) => m.material === pbr && !m.isDisposed());
    if (!mesh) continue;
    cc.isEnabled = true;
    cc.intensity = 0.01;
    const force = (pbr as unknown as { forceCompilationAsync?: (m: unknown) => Promise<unknown> }).forceCompilationAsync;
    if (typeof force === "function") {
      try { tasks.push(Promise.resolve(force.call(pbr, mesh)).catch(() => undefined)); } catch { /* ignore */ }
    }
  }
  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
  setSurfaceWetness(scene, LAST_WETNESS.get(scene) ?? 0);
}

export const WET_PROFILES = Object.freeze({
  asphalt: Object.freeze({
    name: "asphalt",
    dryRoughness: 0.84,
    wetRoughness: 0.14,
    dryEnv: 0.56,
    wetEnv: 1.72,
    clearcoatIntensity: 0.96,
    dryClearcoatRoughness: 0.08,
    wetClearcoatRoughness: 0.035,
    albedoDarkening: 0.38,
  }),
  depotConcrete: Object.freeze({
    name: "depotConcrete",
    dryRoughness: 0.90,
    wetRoughness: 0.11,
    dryEnv: 0.45,
    wetEnv: 1.78,
    clearcoatIntensity: 0.98,
    dryClearcoatRoughness: 0.12,
    wetClearcoatRoughness: 0.04,
    albedoDarkening: 0.50,
  }),
  weatheredConcrete: Object.freeze({
    name: "weatheredConcrete",
    dryRoughness: 0.90,
    wetRoughness: 0.15,
    dryEnv: 0.45,
    wetEnv: 1.62,
    clearcoatIntensity: 0.94,
    dryClearcoatRoughness: 0.12,
    wetClearcoatRoughness: 0.05,
    albedoDarkening: 0.44,
    standardSpecBoost: 2.2,
    standardWetSpecPower: 112,
  }),
  shoulderGravel: Object.freeze({
    name: "shoulderGravel",
    dryRoughness: 0.92,
    wetRoughness: 0.28,
    dryEnv: 0.35,
    wetEnv: 1.25,
    clearcoatIntensity: 0.6,
    dryClearcoatRoughness: 0.2,
    wetClearcoatRoughness: 0.08,
    albedoDarkening: 0.40,
    standardSpecBoost: 2.4,
    standardWetSpecPower: 84,
  }),
});
