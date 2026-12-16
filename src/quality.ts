// Graphics quality preset (v5). Resolved ONCE at module load from, in
// priority order: ?quality=low|medium|high, the legacy ?lowfx=0|1 URL
// switch, the persisted profile setting, then Medium as the default.
//
// Low is exactly the old `?lowfx=1` path: no shadow map, no post pipeline,
// no PBR materials, no environment reflections, no SSAO and a 2.2x
// hardware scaling level. The headless verification suite boots with
// `?lowfx=1` so it keeps exercising that path.
export type Quality = "low" | "medium" | "high";

function resolveQuality(): Quality {
  let params: URLSearchParams | null = null;
  try { params = new URLSearchParams(location.search); } catch { /* non-browser */ }
  const qp = params?.get("quality");
  if (qp === "low" || qp === "medium" || qp === "high") return qp;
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
