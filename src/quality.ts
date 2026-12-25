// Graphics quality preset (v5). Resolved ONCE at module load from, in
// priority order: ?quality=low|medium|high, the legacy ?lowfx=0|1 URL
// switch, the persisted profile setting, then Medium as the default.
//
// Low is exactly the old `?lowfx=1` path: no shadow map, no post pipeline,
// no PBR materials, no environment reflections, no SSAO and a 2.2x
// hardware scaling level. The headless verification suite boots with
// `?lowfx=1` so it keeps exercising that path.
import type { AaRenderPresetId } from "./courier/m13/aaRenderPipelineConfig";

export type Quality = "low" | "medium" | "high";

function resolveAaMode(): { enabled: boolean; presetId: AaRenderPresetId } {
  let params: URLSearchParams | null = null;
  try { params = new URLSearchParams(location.search); } catch { /* non-browser */ }
  const aaParam = params?.get("aa");
  const qp = params?.get("quality");
  const presetParam = params?.get("aaPreset");
  const enabled =
    aaParam === "1" ||
    aaParam === "true" ||
    qp === "aa" ||
    presetParam === "desktop_aa_1440p" ||
    presetParam === "handheld_low_1080p" ||
    presetParam === "headless_angle_ci";
  let presetId: AaRenderPresetId = "desktop_aa_1440p";
  if (
    presetParam === "desktop_aa_1440p" ||
    presetParam === "handheld_low_1080p" ||
    presetParam === "headless_angle_ci"
  ) {
    presetId = presetParam;
  } else if (qp === "low") {
    presetId = "handheld_low_1080p";
  }
  return { enabled, presetId };
}

const AA_RESOLVED = resolveAaMode();
/** M13.2: Opt-in AA (2A) Babylon.js 7 rendering stack (`?aa=1` or `?quality=aa`). */
export const IS_AA_MODE: boolean = AA_RESOLVED.enabled;
export const AA_PRESET_ID: AaRenderPresetId = AA_RESOLVED.presetId;

function resolveQuality(): Quality {
  let params: URLSearchParams | null = null;
  try { params = new URLSearchParams(location.search); } catch { /* non-browser */ }
  const qp = params?.get("quality");
  if (qp === "low" || qp === "medium" || qp === "high") return qp;
  if (IS_AA_MODE) return "high";
  const lowfxParam = params?.get("lowfx");
  if (lowfxParam !== null) return lowfxParam === "1" ? "low" : "high";
  try {
    const raw = localStorage.getItem("tts-profile-v3") ?? localStorage.getItem("tts-profile-v2") ?? localStorage.getItem("tts-profile-v1");
    if (raw) {
      const parsed = JSON.parse(raw);
      const q = parsed?.settings?.quality;
      if (q === "low" || q === "medium" || q === "high") return q;
      // migration from the Phase-0 lowfx boolean
      if (parsed?.settings?.lowfx === true) return "low";
    }
  } catch { /* default below */ }
  return "medium";
}

export const QUALITY: Quality = resolveQuality();
export const IS_LOW = QUALITY === "low";
export const IS_MEDIUM = QUALITY === "medium";
export const IS_HIGH = QUALITY === "high";

/** PBR materials for the major surfaces (off on Low). */
export const USE_PBR = !IS_LOW;
/** Directional shadow map (off on Low). */
export const USE_SHADOWS = !IS_LOW;
export const SHADOW_MAP_SIZE = IS_HIGH ? 4096 : 2048;
/** SSAO2 is the most expensive effect; High only. */
export const USE_SSAO = IS_HIGH;
/** Procedural cube environment for glass/chrome/paint/water reflections. */
export const USE_ENV = !IS_LOW;
/** Low keeps the old lowfx render scale. */
export const HARDWARE_SCALING = IS_LOW ? 2.2 : 1;
/** Extra scenery density (vegetation, furniture, harbour props). */
export const USE_DENSE_SCENERY = !IS_LOW;
/** PBR-only detail decals (cab shut lines / grime, facade recesses). */
export const USE_SURFACE_DETAIL = !IS_LOW;

export function qualityLabel(q: Quality): string {
  return q === "low" ? "Low" : q === "medium" ? "Medium" : "High";
}
