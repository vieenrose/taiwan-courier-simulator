/**
 * Phase 10: Wet-road & wet-depot concrete PBR response registry.
 *
 * Tracks shared PBR asphalt + concrete materials so a single call updates
 * roughness, clearcoat sheen and environment reflection as weather wetness
 * rises (rain) and gradually dries after the rain stops.
 *
 * Wet targets stay below 0.25 roughness for both asphalt and depot concrete.
 */

import type { PBRMaterial, Scene } from "@babylonjs/core";

export interface WetSurfaceProfile {
  readonly name: string;
  readonly dryRoughness: number;
  readonly wetRoughness: number;
  readonly dryEnv: number;
  readonly wetEnv: number;
  readonly clearcoatIntensity: number;
  readonly dryClearcoatRoughness: number;
  readonly wetClearcoatRoughness: number;
}

const WET_MATERIALS = new WeakMap<Scene, { mat: PBRMaterial; profile: WetSurfaceProfile }[]>();

export function registerWetSurface(scene: Scene, mat: PBRMaterial, profile: WetSurfaceProfile): void {
  let list = WET_MATERIALS.get(scene);
  if (!list) {
    list = [];
    WET_MATERIALS.set(scene, list);
  }
  if (list.some((e) => e.mat === mat)) return;
  list.push({ mat, profile });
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
  const list = WET_MATERIALS.get(scene);
  if (!list) return;
  const w = Math.max(0, Math.min(1, Number.isFinite(wetness) ? wetness : 0));
  for (const { mat, profile } of list) {
    if (!mat) continue;
    mat.roughness = profile.dryRoughness + (profile.wetRoughness - profile.dryRoughness) * w;
    mat.environmentIntensity = profile.dryEnv + (profile.wetEnv - profile.dryEnv) * w;
    const cc = mat.clearCoat;
    if (cc) {
      cc.isEnabled = w > 0.04;
      cc.intensity = w * profile.clearcoatIntensity;
      cc.roughness = profile.dryClearcoatRoughness + (profile.wetClearcoatRoughness - profile.dryClearcoatRoughness) * w;
    }
  }
}

export const WET_PROFILES = Object.freeze({
  asphalt: Object.freeze({
    name: "asphalt",
    dryRoughness: 0.84,
    wetRoughness: 0.16,
    dryEnv: 0.56,
    wetEnv: 1.48,
    clearcoatIntensity: 0.88,
    dryClearcoatRoughness: 0.08,
    wetClearcoatRoughness: 0.04,
  }),
  depotConcrete: Object.freeze({
    name: "depotConcrete",
    dryRoughness: 0.90,
    wetRoughness: 0.16,
    dryEnv: 0.45,
    wetEnv: 1.42,
    clearcoatIntensity: 0.86,
    dryClearcoatRoughness: 0.12,
    wetClearcoatRoughness: 0.055,
  }),
});
