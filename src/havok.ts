import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { Scene, Vector3 } from "@babylonjs/core";
// @ts-ignore - wasm url import provided by Vite
import havokWasmUrl from "@babylonjs/havok/lib/esm/HavokPhysics.wasm?url";
import HavokPhysics from "@babylonjs/havok";

export interface HavokResult {
  enabled: boolean;
  error?: string;
}

/**
 * Loads the real Havok WASM from the @babylonjs/havok package and enables
 * Babylon Physics V2 for the scene. Used for static world bodies and for
 * dynamic props (cones, barrels, crates) that can be knocked around.
 * The truck itself uses a documented custom arcade constraint (see
 * truck.ts) — a full Havok joining/wheel vehicle with an articulated
 * trailer proved impractical to make drivable and stable in this MVP,
 * so Havok is genuinely used where it works well (props/world) and the
 * vehicle uses a bicycle-model constraint instead. If this throws, the
 * game continues without Havok (props fall back to simple animation).
 */
export async function initHavok(scene: Scene): Promise<HavokResult> {
  try {
    let hp: any;
    try {
      const res = await fetch(havokWasmUrl as unknown as string);
      if (!res.ok) throw new Error(`Havok wasm fetch failed: ${res.status}`);
      const wasmBinary = await res.arrayBuffer();
      hp = await (HavokPhysics as any)({ wasmBinary });
    } catch (e) {
      // Fall back to the loader locating the wasm itself relative to the module.
      hp = await (HavokPhysics as any)();
    }
    const plugin = new HavokPlugin(true, hp);
    const ok = scene.enablePhysics(new Vector3(0, -9.81, 0), plugin);
    if (!ok) return { enabled: false, error: "scene.enablePhysics returned false" };
    console.log("[TTS] Havok physics enabled (plugin version", plugin.getPluginVersion(), ")");
    return { enabled: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[TTS] Havok failed to initialise, falling back to custom vehicle physics only:", msg);
    return { enabled: false, error: msg };
  }
}
