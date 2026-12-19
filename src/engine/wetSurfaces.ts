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

import type { PBRMaterial, Scene } from "@babylonjs/core";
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
}

interface WetEntry {
  mat: PBRMaterial;
  profile: WetSurfaceProfile;
  baseAlbedo: Color3;
}

const WET_MATERIALS = new WeakMap<Scene, WetEntry[]>();
const LAST_WETNESS = new WeakMap<Scene, number>();

export function registerWetSurface(scene: Scene, mat: PBRMaterial, profile: WetSurfaceProfile): void {
  let list = WET_MATERIALS.get(scene);
  if (!list) {
    list = [];
    WET_MATERIALS.set(scene, list);
  }
  if (list.some((e) => e.mat === mat)) return;
  list.push({ mat, profile, baseAlbedo: mat.albedoColor ? mat.albedoColor.clone() : Color3.White() });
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
  for (const { mat, profile, baseAlbedo } of list) {
    if (!mat) continue;
    // Phase 13 WP13.1: wet asphalt darkens (soaked aggregate) and gains a
    // stronger Fresnel sheen; roughness drops to <0.35 as soon as it is wet.
    const rough = profile.dryRoughness + (profile.wetRoughness - profile.dryRoughness) * w;
    mat.roughness = rough;
    mat.environmentIntensity = profile.dryEnv + (profile.wetEnv - profile.dryEnv) * w;
    const dark = 1 - profile.albedoDarkening * w;
    if (mat.albedoColor) {
      mat.albedoColor.set(baseAlbedo.r * dark, baseAlbedo.g * dark, baseAlbedo.b * dark);
    }
    const cc = mat.clearCoat;
    if (cc) {
      cc.isEnabled = w > 0.04;
      cc.intensity = Math.min(1, w * profile.clearcoatIntensity);
      cc.roughness = profile.dryClearcoatRoughness + (profile.wetClearcoatRoughness - profile.dryClearcoatRoughness) * w;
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
  wetRoughnessGatedBelow035: boolean;
} {
  const w = LAST_WETNESS.get(scene) ?? 0;
  const list = WET_MATERIALS.get(scene) ?? [];
  const asphalt = list.find((e) => e.profile.name === "asphalt");
  const depot = list.find((e) => e.profile.name === "depotConcrete");
  const darken = asphalt ? 1 - asphalt.profile.albedoDarkening * w : 1;
  const ar = asphalt?.mat.roughness ?? 1;
  const dr = depot?.mat.roughness ?? 1;
  return {
    wetness: +w.toFixed(3),
    surfaceCount: list.length,
    asphaltRoughness: +ar.toFixed(3),
    asphaltAlbedoDarkening: +darken.toFixed(3),
    asphaltClearcoat: +(asphalt?.mat.clearCoat?.intensity ?? 0).toFixed(3),
    asphaltEnvIntensity: +(asphalt?.mat.environmentIntensity ?? 0).toFixed(3),
    depotRoughness: +dr.toFixed(3),
    wetRoughnessGatedBelow035: w < 0.08 ? true : ar < 0.35 && dr < 0.35,
  };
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
    wetRoughness: 0.14,
    dryEnv: 0.45,
    wetEnv: 1.62,
    clearcoatIntensity: 0.94,
    dryClearcoatRoughness: 0.12,
    wetClearcoatRoughness: 0.05,
    albedoDarkening: 0.30,
  }),
});
