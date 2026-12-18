/**
 * Phase 10: Wiper mode state machine helpers (pure, DOM-free).
 * Modes: OFF -> INT -> LOW (slow) -> HIGH (fast) -> OFF.
 * Legacy `U` key keeps the Phase-3 cycle OFF -> LOW -> HIGH -> OFF.
 */
export type WiperMode = "off" | "int" | "slow" | "fast";

export function normalizeWiperMode(mode: unknown): WiperMode {
  return mode === "int" || mode === "slow" || mode === "fast" ? mode : "off";
}

export function nextWiperModeLegacy(mode: WiperMode): WiperMode {
  return mode === "off" ? "slow" : mode === "slow" ? "fast" : "off";
}

export function nextWiperMode4(mode: WiperMode): WiperMode {
  return mode === "off" ? "int" : mode === "int" ? "slow" : mode === "slow" ? "fast" : "off";
}

export function wiperModeLabelEn(mode: WiperMode): string {
  return mode === "off" ? "OFF" : mode === "int" ? "INT" : mode === "slow" ? "LOW" : "HIGH";
}

export function wiperModeLabelZh(mode: WiperMode): string {
  return mode === "off" ? "關閉 OFF" : mode === "int" ? "間歇 INT" : mode === "slow" ? "低速 LOW" : "高速 HIGH";
}
