/**
 * Phase-4 Compact Collapsible ETS2 Route Advisor (`F3` mode cycle, `Tab` tab switch).
 *
 * Positioned cleanly in the bottom-right corner so top-left & top-right stay 100% clear
 * for `F2` virtual HUD mirrors!
 *
 * Modes (`F3`):
 *  - `full`:    Full tabbed advisor (`GPS` / `Job` / `Truck`) + compact minimap + telemetry
 *  - `compact`: Slim turn-guidance + distance + speed/gear/fuel bar
 *  - `minimal`: Ultra-slim single-line status ribbon
 *
 * Tabs (`Tab`):
 *  - `gps`:   Live tracking minimap (`#minimap`), next-turn arrow (`#navArrow`), corridor shield,
 *             speed limit badge, remaining km, ETA, elevation/grade %, explored-road %
 *  - `job`:   Active cargo, mode badge, mass (t), route, modifier chips, Urgent countdown, NT$ & XP
 *  - `truck`: Engine hp & gearbox spec, truck/cargo damage %, fuel L & range km, air bar, fatigue %
 */

export type RouteAdvisorMode = "full" | "compact" | "minimal";
export type RouteAdvisorTab = "gps" | "job" | "truck";

export function nextRouteAdvisorMode(cur: RouteAdvisorMode): RouteAdvisorMode {
  return cur === "full" ? "compact" : cur === "compact" ? "minimal" : "full";
}

export function nextRouteAdvisorTab(cur: RouteAdvisorTab): RouteAdvisorTab {
  return cur === "gps" ? "job" : cur === "job" ? "truck" : "gps";
}

export const ROUTE_ADVISOR_CSS = `
#routeAdvisor{position:fixed;right:12px;bottom:12px;width:244px;background:rgba(10,16,22,.82);border:1px solid rgba(118,196,238,.24);border-radius:10px;color:#edf5fb;box-shadow:0 8px 24px rgba(0,0,0,.44);backdrop-filter:blur(7px);pointer-events:auto;z-index:16;overflow:hidden;transition:width .15s,opacity .15s}
#routeAdvisor.mode-compact{width:236px}
#routeAdvisor.mode-minimal{width:auto;min-width:204px}
#tts-ui:not(.show-legacy-dash) #dash{display:none}
#tts-ui.cab-clean #routeAdvisor,#tts-ui.cab-clean #dash{display:none}
#cabHudRestoreBtn{display:none;position:fixed;right:12px;bottom:12px;padding:4px 9px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(10,16,22,.56);color:rgba(225,240,250,.78);font-size:10.5px;font-weight:700;cursor:pointer;pointer-events:auto;z-index:16;backdrop-filter:blur(4px)}
#cabHudRestoreBtn:hover{background:rgba(16,28,38,.86);color:#fff}
#tts-ui.cab-clean #cabHudRestoreBtn{display:inline-flex;align-items:center;gap:4px}
#tts-ui.photo #cabHudRestoreBtn{display:none !important}
#raMiniTelemetry{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;background:rgba(255,255,255,.06);border-bottom:1px solid rgba(255,255,255,.08);font-size:11.5px;font-variant-numeric:tabular-nums}
#raTelSpeed{font-weight:900;font-size:15px;color:#fff}
#raTelGear{font-weight:900;color:#7ef5b5;font-size:12.5px}
#raTelMeta{font-size:10.5px;color:#c2dce9;display:flex;align-items:center;gap:6px}
#raTopBar{display:flex;align-items:center;justify-content:space-between;gap:4px;padding:4px 8px;background:rgba(255,255,255,.04);border-bottom:1px solid rgba(255,255,255,.08)}
#raTabs{display:flex;gap:3px}
.raTab{padding:2px 7px;border-radius:5px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#b7d4e6;font-size:10.5px;font-weight:700;cursor:pointer}
.raTab.active{background:#1b7a52;border-color:#5fe09f;color:#fff}
#raTopRight{display:flex;align-items:center;gap:5px;font-size:10.5px}
#raMoneyWrap{font-weight:800;color:#9df2c0;font-variant-numeric:tabular-nums}
#raModeBtn{padding:2px 5px;border-radius:4px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#cfe5f5;font-size:9.5px;font-weight:700;cursor:pointer}
#raBody{padding:6px 8px}
#routeAdvisor.mode-minimal #raBody{display:none}
#routeAdvisor.mode-compact .raHideCompact{display:none !important}
.raPane{display:none}
.raPane.active{display:block}
#raCompactStrip{display:none;font-size:11px;line-height:1.4;color:#dbeaf5}
#routeAdvisor.mode-compact #raCompactStrip{display:block}
#raMinimalBar{display:none;padding:4px 9px;font-size:11px;color:#dcecf7;gap:8px;align-items:center;justify-content:space-between}
#routeAdvisor.mode-minimal #raMinimalBar{display:flex}
#routeAdvisor.mode-minimal #raTopBar,#routeAdvisor.mode-minimal #raMiniTelemetry{display:none}
#raGpsHeader{display:flex;align-items:center;justify-content:space-between;gap:5px;margin-bottom:4px;font-size:10.5px}
#raSpeedLimit{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;border-radius:50%;border:2px solid #e03a32;background:#f8fafc;color:#111;font-weight:900;font-size:10.5px;padding:0 2px;flex-shrink:0}
#raEtaRow{display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:#cde4f2;margin-top:4px;font-variant-numeric:tabular-nums}
#raExploreTag{font-size:10px;font-weight:700;color:#ffd874}
#raJobMeta{font-size:11px;line-height:1.45;color:#dcebf6}
#raUrgentRow{display:none;margin-top:4px;padding:3px 6px;border-radius:5px;background:rgba(220,56,42,.22);border:1px solid rgba(255,112,96,.5);color:#ffd2cc;font-weight:800;font-size:11px;font-variant-numeric:tabular-nums}
#raTruckGrid{display:grid;grid-template-columns:1fr 1fr;gap:4px 6px;font-size:11px}
.raStatBox{padding:4px 6px;border-radius:5px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08)}
.raStatLbl{font-size:9.5px;opacity:.7;display:block}
.raStatVal{font-weight:800;font-size:11.5px;color:#fff;font-variant-numeric:tabular-nums}
#raShortcuts{display:flex;justify-content:space-between;align-items:center;gap:3px;padding:4px 7px;background:rgba(0,0,0,.28);border-top:1px solid rgba(255,255,255,.08);font-size:9.5px;color:#a8c8dc}
.raQuickBtn{border:0;background:transparent;color:#cbe5f6;font-size:9.5px;font-weight:700;cursor:pointer;padding:2px 3px;border-radius:4px}
.raQuickBtn:hover{background:rgba(255,255,255,.12);color:#fff}
`;
