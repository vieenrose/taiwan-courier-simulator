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
#routeAdvisor{position:fixed;right:14px;bottom:14px;width:274px;background:rgba(10,18,26,.86);border:1px solid rgba(118,196,238,.28);border-radius:12px;color:#edf5fb;box-shadow:0 10px 28px rgba(0,0,0,.46);backdrop-filter:blur(7px);pointer-events:auto;z-index:16;overflow:hidden;transition:width .15s}
#routeAdvisor.mode-compact{width:258px}
#routeAdvisor.mode-minimal{width:auto;min-width:210px}
#raTopBar{display:flex;align-items:center;justify-content:space-between;gap:4px;padding:6px 8px;background:rgba(255,255,255,.05);border-bottom:1px solid rgba(255,255,255,.09)}
#raTabs{display:flex;gap:3px}
.raTab{padding:3px 8px;border-radius:5px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#b7d4e6;font-size:11px;font-weight:700;cursor:pointer}
.raTab.active{background:#1b7a52;border-color:#5fe09f;color:#fff}
#raTopRight{display:flex;align-items:center;gap:5px;font-size:11px}
#raMoneyWrap{font-weight:800;color:#9df2c0;font-variant-numeric:tabular-nums}
#raModeBtn{padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#cfe5f5;font-size:10px;font-weight:700;cursor:pointer}
#raBody{padding:8px 9px}
#routeAdvisor.mode-minimal #raBody{display:none}
#routeAdvisor.mode-compact .raHideCompact{display:none !important}
.raPane{display:none}
.raPane.active{display:block}
#raCompactStrip{display:none;font-size:11.5px;line-height:1.45;color:#dbeaf5}
#routeAdvisor.mode-compact #raCompactStrip{display:block}
#raMinimalBar{display:none;padding:5px 10px;font-size:11.5px;color:#dcecf7;gap:10px;align-items:center;justify-content:space-between}
#routeAdvisor.mode-minimal #raMinimalBar{display:flex}
#routeAdvisor.mode-minimal #raTopBar{display:none}
#raGpsHeader{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;font-size:11px}
#raSpeedLimit{display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:24px;border-radius:50%;border:2.5px solid #e03a32;background:#f8fafc;color:#111;font-weight:900;font-size:11px;padding:0 2px;flex-shrink:0}
#raEtaRow{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#cde4f2;margin-top:5px;font-variant-numeric:tabular-nums}
#raExploreTag{font-size:10.5px;font-weight:700;color:#ffd874}
#raJobMeta{font-size:11.5px;line-height:1.5;color:#dcebf6}
#raUrgentRow{display:none;margin-top:5px;padding:4px 7px;border-radius:6px;background:rgba(220,56,42,.22);border:1px solid rgba(255,112,96,.5);color:#ffd2cc;font-weight:800;font-size:11.5px;font-variant-numeric:tabular-nums}
#raTruckGrid{display:grid;grid-template-columns:1fr 1fr;gap:5px 8px;font-size:11.5px}
.raStatBox{padding:5px 7px;border-radius:6px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08)}
.raStatLbl{font-size:10px;opacity:.7;display:block}
.raStatVal{font-weight:800;font-size:12px;color:#fff;font-variant-numeric:tabular-nums}
#raShortcuts{display:flex;justify-content:space-between;align-items:center;gap:4px;padding:5px 8px;background:rgba(0,0,0,.28);border-top:1px solid rgba(255,255,255,.08);font-size:10px;color:#a8c8dc}
.raQuickBtn{border:0;background:transparent;color:#cbe5f6;font-size:10px;font-weight:700;cursor:pointer;padding:2px 4px;border-radius:4px}
.raQuickBtn:hover{background:rgba(255,255,255,.12);color:#fff}
`;
