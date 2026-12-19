/**
 * Phase 14 WP14.3: 7-day company HQ revenue / fuel / net trend series & SVG.
 * Uses real persisted daily ledger history where available and reconstructs
 * missing days deterministically from the current profile's fleet dispatch.
 */

import { simulateFleetDayLedger } from "./fleet";
import type { Phase6ProfileData } from "../profile";

export interface FleetDayHistoryPoint {
  dayIndex: number;
  grossNT: number;
  fuelNT: number;
  wageNT: number;
  maintNT: number;
  netNT: number;
}

export interface FleetTrendDay {
  readonly dayIndex: number;
  readonly label: string;
  readonly grossNT: number;
  readonly fuelNT: number;
  readonly wageNT: number;
  readonly maintNT: number;
  readonly netNT: number;
  readonly source: "history" | "ledger" | "empty";
}

export const FLEET_TREND_DAYS = 7;

/** Append/update the settled day's ledger point in phase6.fleetHistory (max 30 days). */
export function recordFleetHistoryDay(
  phase6: Pick<Phase6ProfileData, "fleetHistory"> & { fleetHistory?: FleetDayHistoryPoint[] },
  ledger: {
    dayIndex: number;
    totals: { grossIncomeNT: number; fuelCostNT: number; driverWageNT: number; maintenanceNT: number; netProfitNT: number };
  },
): FleetDayHistoryPoint[] {
  if (!Array.isArray(phase6.fleetHistory)) phase6.fleetHistory = [];
  const point: FleetDayHistoryPoint = {
    dayIndex: Math.max(0, Math.floor(ledger?.dayIndex ?? 0)),
    grossNT: Math.round(ledger?.totals?.grossIncomeNT ?? 0),
    fuelNT: Math.round(ledger?.totals?.fuelCostNT ?? 0),
    wageNT: Math.round(ledger?.totals?.driverWageNT ?? 0),
    maintNT: Math.round(ledger?.totals?.maintenanceNT ?? 0),
    netNT: Math.round(ledger?.totals?.netProfitNT ?? 0),
  };
  phase6.fleetHistory = phase6.fleetHistory.filter((h) => h.dayIndex !== point.dayIndex);
  phase6.fleetHistory.push(point);
  phase6.fleetHistory.sort((a, b) => a.dayIndex - b.dayIndex);
  if (phase6.fleetHistory.length > 30) {
    phase6.fleetHistory = phase6.fleetHistory.slice(-30);
  }
  return phase6.fleetHistory;
}

/**
 * Build the 7-day trend ending at `endDay` (inclusive). Prefers real persisted
 * settled ledger history; missing days are derived from deterministic fleet
 * simulation so old saves and fresh profiles still render a live chart.
 */
export function getFleetTrend7Days(
  phase6: Pick<Phase6ProfileData, "ownedGarages" | "garageSlots" | "trucksOwned" | "hiredDrivers"> &
    Partial<Pick<Phase6ProfileData, "fleetHistory" | "fleetLedgerDay">>,
  endDay: number = phase6.fleetLedgerDay ?? 0,
): FleetTrendDay[] {
  const currentDay = Math.max(0, Math.floor(Number.isFinite(endDay) ? endDay : 0));
  const history = new Map<number, FleetDayHistoryPoint>();
  if (Array.isArray(phase6.fleetHistory)) {
    for (const h of phase6.fleetHistory) {
      if (h && Number.isFinite(h.dayIndex)) history.set(Math.floor(h.dayIndex), h);
    }
  }
  const out: FleetTrendDay[] = [];
  for (let offset = FLEET_TREND_DAYS - 1; offset >= 0; offset--) {
    const dayIndex = currentDay - offset;
    if (dayIndex < 0) {
      out.push({
        dayIndex,
        label: "—",
        grossNT: 0, fuelNT: 0, wageNT: 0, maintNT: 0, netNT: 0,
        source: "empty",
      });
      continue;
    }
    const h = history.get(dayIndex);
    if (h) {
      const grossNT = Math.max(0, Math.round(h.grossNT ?? 0));
      const fuelNT = Math.max(0, Math.round(h.fuelNT ?? 0));
      const wageNT = Math.max(0, Math.round(h.wageNT ?? 0));
      const maintNT = Math.max(0, Math.round(h.maintNT ?? 0));
      const netNT = Math.round(h.netNT ?? (grossNT - fuelNT - wageNT - maintNT));
      out.push({ dayIndex, label: `D${dayIndex + 1}`, grossNT, fuelNT, wageNT, maintNT, netNT, source: "history" });
      continue;
    }
    const ledger = simulateFleetDayLedger(phase6 as Pick<Phase6ProfileData, "ownedGarages" | "garageSlots" | "trucksOwned" | "hiredDrivers">, dayIndex);
    out.push({
      dayIndex,
      label: `D${dayIndex + 1}`,
      grossNT: ledger.totals.grossIncomeNT,
      fuelNT: ledger.totals.fuelCostNT,
      wageNT: ledger.totals.driverWageNT,
      maintNT: ledger.totals.maintenanceNT,
      netNT: ledger.totals.netProfitNT,
      source: "ledger",
    });
  }
  return out;
}

const compactNT = (v: number): string => {
  const n = Math.abs(v);
  if (n >= 1_000_000) return `${v < 0 ? "-" : ""}${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${v < 0 ? "-" : ""}${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${v < 0 ? "-" : ""}${(n / 1000).toFixed(1)}k`;
  return String(Math.round(v));
};

/**
 * Pure inline SVG generator for the HQ 7-day revenue/fuel/net trend chart.
 * Exposes `data-trend-day`, `data-gross`, `data-fuel`, `data-net` attributes
 * for browser verification.
 */
export function renderFleetTrendSvg(days: readonly FleetTrendDay[]): string {
  const W = 660, H = 164;
  const padL = 58, padR = 16, padT = 22, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  // Keep gross and fuel on a shared positive scale; net may dip below zero.
  let maxPos = 1000;
  let minNeg = 0;
  for (const d of days) {
    maxPos = Math.max(maxPos, d.grossNT, d.fuelNT, d.netNT);
    minNeg = Math.min(minNeg, d.netNT);
  }
  const span = maxPos - minNeg || 1;
  const yOf = (v: number) => padT + ((maxPos - v) / span) * plotH;
  const zeroY = yOf(0);
  const n = Math.max(1, days.length);
  const slotW = plotW / n;
  const barW = Math.min(20, slotW * 0.24);

  const lines: string[] = [];
  for (let i = 0; i <= 4; i++) {
    const val = minNeg + ((maxPos - minNeg) * (4 - i)) / 4;
    const y = yOf(val);
    lines.push(`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(140,185,215,.13)" stroke-width="1"/>`);
    lines.push(`<text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="#86a9c0" font-family="system-ui,sans-serif">${compactNT(val)}</text>`);
  }

  const bars: string[] = [];
  const netPts: { x: number; y: number; day: FleetTrendDay }[] = [];
  days.forEach((d, i) => {
    const cx = padL + slotW * (i + 0.5);
    const grossH = Math.max(0, zeroY - yOf(d.grossNT));
    const fuelH = Math.max(0, zeroY - yOf(d.fuelNT));
    const gx = cx - barW - 1;
    const fx = cx + 1;
    bars.push(`<rect class="hqTrendBarGross" data-trend-day="${d.dayIndex}" data-gross="${d.grossNT}" data-fuel="${d.fuelNT}" data-net="${d.netNT}" x="${gx.toFixed(1)}" y="${yOf(d.grossNT).toFixed(1)}" width="${barW.toFixed(1)}" height="${grossH.toFixed(1)}" rx="1.6" fill="#e7b843"/>`);
    bars.push(`<rect class="hqTrendBarFuel" x="${fx.toFixed(1)}" y="${yOf(d.fuelNT).toFixed(1)}" width="${barW.toFixed(1)}" height="${fuelH.toFixed(1)}" rx="1.6" fill="#4d9cc9"/>`);
    // Net zero baseline reference tick per day
    bars.push(`<line x1="${(cx - slotW * 0.32).toFixed(1)}" y1="${zeroY.toFixed(1)}" x2="${(cx + slotW * 0.32).toFixed(1)}" y2="${zeroY.toFixed(1)}" stroke="rgba(255,255,255,.18)" stroke-width="1"/>`);
    bars.push(`<text x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="9" fill="#a8c6da" font-family="system-ui,sans-serif">${d.dayIndex >= 0 ? d.label : "—"}</text>`);
    netPts.push({ x: cx, y: yOf(d.netNT), day: d });
  });

  const polyline = netPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const netDots = netPts.map((p) =>
    `<circle class="hqTrendNetDot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.1" fill="${p.day.netNT >= 0 ? "#69e2a4" : "#ff9a8c"}" stroke="#06202a" stroke-width="1.2"><title>${p.day.label} 淨利 NT$ ${p.day.netNT.toLocaleString()}</title></circle>`,
  ).join("");
  const allZero = days.every((d) => d.grossNT === 0 && d.fuelNT === 0 && d.netNT === 0);
  const emptyNote = allZero
    ? `<text x="${padL + plotW / 2}" y="${padT + plotH / 2 - 4}" text-anchor="middle" font-size="11" fill="#8fb5cc" font-family="system-ui,sans-serif">尚未聘任司機出勤 — 聘用司機後將顯示 7 日車隊營收／油料／淨利</text>`
    : "";

  return `<svg id="hqTrendSvg" class="hqTrendSvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="7-day fleet revenue fuel net trend" data-trend-days="${days.length}" data-trend-history="${days.filter((d) => d.source === "history").length}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${W}" height="${H}" rx="10" fill="#07151f"/>
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="rgba(10,32,45,.45)" stroke="rgba(120,175,210,.16)" stroke-width="1"/>
    ${lines.join("")}
    <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="rgba(230,242,250,.45)" stroke-width="1.1"/>
    ${bars.join("")}
    <polyline points="${polyline}" fill="none" stroke="#69e2a4" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${netDots}
    ${emptyNote}
    <g font-size="8.5" font-family="system-ui,sans-serif">
      <rect x="${padL + 6}" y="6" width="9" height="9" rx="2" fill="#e7b843"/><text x="${padL + 19}" y="14" fill="#cfe2f0">貨運收入 GROSS</text>
      <rect x="${padL + 112}" y="6" width="9" height="9" rx="2" fill="#4d9cc9"/><text x="${padL + 125}" y="14" fill="#cfe2f0">油料 FUEL</text>
      <line x1="${padL + 192}" y1="10.5" x2="${padL + 208}" y2="10.5" stroke="#69e2a4" stroke-width="2.2"/><circle cx="${padL + 200}" cy="10.5" r="2.6" fill="#69e2a4"/><text x="${padL + 213}" y="14" fill="#cfe2f0">淨利 NET</text>
    </g>
  </svg>`;
}
