/**
 * Taiwan B2C Courier Milestone 1 Diegetic HUD Overlay:
 * - Multi-stop GPS route manifest (7 stops: 花蓮營業所 → 光復 → 玉里)
 * - Live `CurbParkingJudge` alert bar (`黃線臨停剩餘 MM:SS`, `請開啟雙黃燈`, `紅線違停警告`)
 * - Contextual `[E]` / `[F]` interactable prompt card
 * - Corner `PDAHud` (0.3 s barcode laser scan ring, dry-zone photo proof,
 *   COD quick-change waist-pouch `NT$500/100/50/10`, `雙黃燈` toggle, cargo doors/trolley)
 * - Readable Shift Settlement Sheet (`班次結算單`)
 */

import type { CurbParkingHudAlert } from "./curbParkingJudge.ts";
import type { ResolvedInteractionPrompt } from "./onFootStateMachine.ts";
import type {
  CodWaistPouchState,
  DeliveryStop,
  ShiftSettlementSummary,
  TwDenomination,
} from "./parcelSystem.ts";

export interface CourierHudSnapshot {
  readonly activeStopIndex: number;
  readonly completedStopIds: readonly string[];
  readonly stops: readonly DeliveryStop[];
  readonly parkingAlerts: readonly CurbParkingHudAlert[];
  readonly hazardFlashersOn: boolean;
  readonly phase: "in_cab" | "exiting_cab" | "on_foot" | "entering_cab";
  readonly staminaPct: number;
  readonly carryLabelZh: string;
  readonly pdaVisible: boolean;
  readonly pdaRaised: boolean;
  readonly pdaScanProgress01: number;
  readonly pdaStatusZh: string;
  readonly codVisible: boolean;
  readonly codDueNtd: number;
  readonly codPouch: CodWaistPouchState;
  readonly photoProofVerified: boolean;
  readonly primaryPromptE: ResolvedInteractionPrompt | null;
  readonly cabPromptF: ResolvedInteractionPrompt | null;
  readonly vanDoorsOpen: {
    readonly right: number;
    readonly left: number;
    readonly rear: number;
  };
  readonly coldBoxTempC: number;
  readonly trolleyDeployed: boolean;
  readonly brandLabelZh: string;
  readonly gearLabel: string;
  readonly settlement: ShiftSettlementSummary | null;
  readonly activeDepotIdsCount: number;
}

export interface CourierHudCallbacks {
  readonly onToggleHazard: () => void;
  readonly onToggleDoor: (door: "curbside_right_sliding" | "street_left_sliding" | "rear_tailgate") => void;
  readonly onToggleTrolley: () => void;
  readonly onTogglePda: () => void;
  readonly onScanPda: () => void;
  readonly onCodGiveChange: (denom: TwDenomination) => void;
  readonly onCloseSettlement: () => void;
  readonly onSelectStop: (idx: number) => void;
}

export class CourierHud {
  private readonly root: HTMLDivElement;
  private readonly manifestEl: HTMLDivElement;
  private readonly parkingBannerEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly pdaEl: HTMLDivElement;
  private readonly settlementEl: HTMLDivElement;
  private readonly callbacks: CourierHudCallbacks;
  private visible = true;
  private lastSettlementShown = false;

  constructor(callbacks: CourierHudCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement("div");
    this.root.id = "courierHudRoot";
    this.root.style.cssText =
      "position:fixed;inset:0;pointer-events:none;z-index:42;font-family:'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif;color:#f5f7fa;";

    // 1. Top-left Multi-Stop GPS Route Manifest
    this.manifestEl = document.createElement("div");
    this.manifestEl.id = "courierManifest";
    this.manifestEl.style.cssText =
      "position:fixed;top:14px;left:14px;width:276px;max-height:360px;overflow:hidden;" +
      "background:rgba(16,24,28,0.86);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.16);" +
      "border-radius:10px;padding:10px 12px;pointer-events:auto;box-shadow:0 8px 24px rgba(0,0,0,0.35);font-size:12px;";
    this.root.appendChild(this.manifestEl);

    // 2. Top-Center Curb Parking Alert Banner
    this.parkingBannerEl = document.createElement("div");
    this.parkingBannerEl.id = "courierParkingBanner";
    this.parkingBannerEl.style.cssText =
      "position:fixed;top:14px;left:50%;transform:translateX(-50%);display:none;" +
      "padding:8px 18px;border-radius:999px;font-weight:700;font-size:14px;letter-spacing:0.3px;" +
      "box-shadow:0 6px 20px rgba(0,0,0,0.45);border:2px solid rgba(255,255,255,0.35);white-space:nowrap;";
    this.root.appendChild(this.parkingBannerEl);

    // 3. Lower-Center Contextual [E] / [F] Prompt
    this.promptEl = document.createElement("div");
    this.promptEl.id = "courierInteractPrompt";
    this.promptEl.style.cssText =
      "position:fixed;bottom:84px;left:50%;transform:translateX(-50%);display:none;" +
      "padding:7px 14px;border-radius:8px;background:rgba(15,22,26,0.90);border:1px solid rgba(244,196,48,0.75);" +
      "font-size:13px;font-weight:600;color:#ffe69b;white-space:nowrap;box-shadow:0 4px 16px rgba(0,0,0,0.45);";
    this.root.appendChild(this.promptEl);

    // 4. Bottom-Left Diegetic Corner PDA + COD Pouch + Van Quick Strip
    this.pdaEl = document.createElement("div");
    this.pdaEl.id = "courierPdaHud";
    this.pdaEl.style.cssText =
      "position:fixed;bottom:14px;left:14px;width:276px;pointer-events:auto;" +
      "background:rgba(18,26,31,0.92);backdrop-filter:blur(8px);border:2px solid rgba(31,110,88,0.85);" +
      "border-radius:12px;padding:10px 12px;box-shadow:0 10px 28px rgba(0,0,0,0.48);font-size:12px;";
    this.root.appendChild(this.pdaEl);

    // 5. Center Shift Settlement Sheet (班次結算單)
    this.settlementEl = document.createElement("div");
    this.settlementEl.id = "courierSettlementSheet";
    this.settlementEl.style.cssText =
      "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:430px;display:none;pointer-events:auto;" +
      "background:rgba(250,247,240,0.97);color:#1f2a2e;border:3px solid #1F6E58;border-radius:14px;" +
      "padding:18px 20px;box-shadow:0 20px 60px rgba(0,0,0,0.55);font-size:13px;z-index:60;";
    this.root.appendChild(this.settlementEl);

    document.body.appendChild(this.root);
    this.bindButtonDelegation();
  }

  private bindButtonDelegation(): void {
    this.root.addEventListener("click", (ev) => {
      const target = ev.target as HTMLElement | null;
      const btn = target?.closest("[data-chud-act]") as HTMLElement | null;
      if (!btn) return;
      ev.stopPropagation();
      const act = btn.dataset.chudAct;
      if (act === "hazard") this.callbacks.onToggleHazard();
      else if (act === "doorR") this.callbacks.onToggleDoor("curbside_right_sliding");
      else if (act === "doorL") this.callbacks.onToggleDoor("street_left_sliding");
      else if (act === "doorRear") this.callbacks.onToggleDoor("rear_tailgate");
      else if (act === "trolley") this.callbacks.onToggleTrolley();
      else if (act === "pda") this.callbacks.onTogglePda();
      else if (act === "scan") this.callbacks.onScanPda();
      else if (act === "closeSettle") this.callbacks.onCloseSettlement();
      else if (act === "stop") {
        const idx = Number(btn.dataset.stopIdx ?? 0);
        this.callbacks.onSelectStop(idx);
      } else if (act === "cod") {
        const d = Number(btn.dataset.denom ?? 100) as TwDenomination;
        this.callbacks.onCodGiveChange(d);
      }
    });
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.style.display = v ? "" : "none";
  }

  render(s: CourierHudSnapshot): void {
    if (!this.visible) return;

    // 1. Multi-stop manifest
    const stopRows = s.stops
      .map((st, idx) => {
        const done = s.completedStopIds.includes(st.stopId);
        const active = idx === s.activeStopIndex;
        const badge = done ? "✅" : active ? "📍" : "○";
        const bg = active ? "rgba(31,110,88,0.48)" : "rgba(255,255,255,0.04)";
        const border = active ? "1px solid #4ad3a4" : "1px solid transparent";
        return `<div data-chud-act="stop" data-stop-idx="${idx}" style="cursor:pointer;display:flex;align-items:center;gap:6px;padding:4px 6px;margin-top:3px;border-radius:6px;background:${bg};border:${border};opacity:${done ? "0.62" : "1"};">
          <span>${badge}</span>
          <div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            <b>${idx + 1}. ${st.townZh}</b> ${st.nameZh}
          </div>
        </div>`;
      })
      .join("");
    this.manifestEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
        <b style="color:#6fe6bc;font-size:12.5px;">晨間掃街路線 (${s.completedStopIds.length}/${s.stops.length})</b>
        <span style="background:#1F6E58;padding:1px 6px;border-radius:4px;font-size:10.5px;">${s.brandLabelZh} · ${s.gearLabel}</span>
      </div>
      <div style="font-size:10.5px;color:#b8c6cc;margin-bottom:4px;">台9線縱谷 · ${s.activeDepotIdsCount} 站點 · 冷箱 ${s.coldBoxTempC.toFixed(1)}°C</div>
      ${stopRows}
    `;

    // 2. Curb parking banner
    if (s.parkingAlerts.length > 0) {
      const top = s.parkingAlerts[0]!;
      const bg =
        top.severity === "critical"
          ? "rgba(196,42,30,0.95)"
          : top.severity === "warning"
            ? "rgba(218,140,18,0.95)"
            : "rgba(25,112,78,0.92)";
      this.parkingBannerEl.style.display = "block";
      this.parkingBannerEl.style.background = bg;
      this.parkingBannerEl.textContent = s.parkingAlerts.map((a) => a.textZh).join(" ｜ ");
    } else {
      this.parkingBannerEl.style.display = "none";
    }

    // 3. Contextual E / F prompt
    const lines: string[] = [];
    if (s.cabPromptF) lines.push(s.cabPromptF.promptZh);
    if (s.primaryPromptE) lines.push(s.primaryPromptE.promptZh);
    if (lines.length > 0) {
      this.promptEl.style.display = "block";
      this.promptEl.textContent = lines.join("   ");
    } else {
      this.promptEl.style.display = "none";
    }

    // 4. Diegetic corner PDA + Van Controls + COD quick-change pouch
    const hazBg = s.hazardFlashersOn ? "#d97706" : "#2f3d44";
    const pctScan = Math.round(s.pdaScanProgress01 * 100);
    const codHtml = s.codVisible
      ? `<div style="margin-top:6px;padding:6px;border-radius:6px;background:rgba(244,196,48,0.14);border:1px solid rgba(244,196,48,0.45);">
          <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;">
            <b style="color:#ffd86b;">COD 找零腰包</b>
            <span>應收 NT$${s.codDueNtd}</span>
          </div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            ${([500, 100, 50, 10] as const)
              .map(
                (d) =>
                  `<button data-chud-act="cod" data-denom="${d}" style="flex:1;cursor:pointer;padding:3px 2px;border:none;border-radius:4px;background:#e8a328;color:#1b2226;font-weight:700;font-size:11px;">$${d}<br><span style="font-weight:400;font-size:9px;">×${s.codPouch.bills[d] ?? 0}</span></button>`,
              )
              .join("")}
          </div>
        </div>`
      : "";

    this.pdaEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
        <b style="color:#78e8c3;">📱 宅配 PDA 終端</b>
        <span style="font-size:10.5px;color:#c9d6dc;">${s.phase === "in_cab" ? "駕駛座" : "徒步中"} · 體力 ${Math.round(s.staminaPct)}%</span>
      </div>
      <div style="font-size:11px;color:#e5ecef;margin-bottom:5px;display:flex;justify-content:space-between;">
        <span>${s.carryLabelZh}</span>
        <span style="color:${s.photoProofVerified ? "#5ce5a8" : "#ffd86b"};">${s.photoProofVerified ? "拍照✓" : s.pdaStatusZh}</span>
      </div>
      <div style="height:6px;background:rgba(255,255,255,0.12);border-radius:99px;overflow:hidden;margin-bottom:7px;">
        <div style="height:100%;width:${pctScan}%;background:#46e0a8;transition:width 0.08s linear;"></div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;">
        <button data-chud-act="hazard" style="cursor:pointer;padding:4px 2px;border:none;border-radius:5px;background:${hazBg};color:#fff;font-size:10.5px;font-weight:700;">雙黃燈</button>
        <button data-chud-act="doorR" style="cursor:pointer;padding:4px 2px;border:none;border-radius:5px;background:${s.vanDoorsOpen.right > 0.5 ? "#1f6e58" : "#2f3d44"};color:#fff;font-size:10.5px;">右滑門</button>
        <button data-chud-act="doorRear" style="cursor:pointer;padding:4px 2px;border:none;border-radius:5px;background:${s.vanDoorsOpen.rear > 0.5 ? "#1f6e58" : "#2f3d44"};color:#fff;font-size:10.5px;">後尾門</button>
        <button data-chud-act="trolley" style="cursor:pointer;padding:4px 2px;border:none;border-radius:5px;background:${s.trolleyDeployed ? "#2b6cb0" : "#2f3d44"};color:#fff;font-size:10.5px;">手推車</button>
      </div>
      <div style="display:flex;gap:4px;margin-top:4px;">
        <button data-chud-act="scan" style="flex:1;cursor:pointer;padding:4px;border:none;border-radius:5px;background:#0f766e;color:#fff;font-size:11px;font-weight:700;">掃描條碼 (0.3s)</button>
        <button data-chud-act="pda" style="cursor:pointer;padding:4px 8px;border:none;border-radius:5px;background:#334155;color:#fff;font-size:11px;">PDA</button>
      </div>
      ${codHtml}
    `;

    // 5. Shift Settlement Sheet (班次結算單)
    if (s.settlement) {
      this.settlementEl.style.display = "block";
      const st = s.settlement;
      const townEntries = Object.values(st.townReputation);
      const avgStars =
        townEntries.length > 0
          ? townEntries.reduce((sum, t) => sum + t.updatedStars, 0) / townEntries.length
          : 4.5;
      const stars = "★".repeat(Math.max(1, Math.min(5, Math.round(avgStars))));
      this.settlementEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #1F6E58;padding-bottom:8px;margin-bottom:10px;">
          <div>
            <div style="font-size:18px;font-weight:800;color:#1F6E58;">班次結算單</div>
            <div style="font-size:11px;color:#556368;">花蓮營業所 → 光復 → 玉里（晨間掃街班）</div>
          </div>
          <div style="text-align:right;font-size:18px;color:#d98b16;">${stars}<div style="font-size:11px;color:#445257;">${avgStars.toFixed(2)} / 5.0</div></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr auto;row-gap:5px;font-size:13px;margin-bottom:12px;">
          <span>件數基本報酬（${st.slaOnTimeCount}/${st.slaEligibleCount} 準時 SLA）</span><b>NT$ ${st.pieceEarningsNtd.toLocaleString()}</b>
          <span>準時 SLA 加成 (+20%)</span><b style="color:#1b7a57;">+ NT$ ${st.slaBonusNtd.toLocaleString()}</b>
          <span>路邊違停罰單扣除</span><b style="color:#b83227;">- NT$ ${st.ticketDeductionNtd.toLocaleString()}</b>
          <span>濕損／壓損／失溫理賠</span><b style="color:#b83227;">- NT$ ${(st.wetClaimDeductionNtd + st.crushClaimDeductionNtd + st.thawClaimDeductionNtd).toLocaleString()}</b>
          <span>COD 代收現金帳差</span><b style="color:${st.codMismatchDeductionNtd > 0 ? "#b83227" : "#1b7a57"};">${st.codMismatchDeductionNtd > 0 ? `- NT$ ${st.codMismatchDeductionNtd}` : "NT$ 0 ✓"}</b>
          <div style="grid-column:1 / -1;border-top:2px solid #cbd5d1;margin:4px 0;"></div>
          <span style="font-size:16px;font-weight:800;">實領淨收入</span>
          <span style="font-size:18px;font-weight:800;color:#1F6E58;">NT$ ${st.netPayoutNtd.toLocaleString()}</span>
        </div>
        <button data-chud-act="closeSettle" style="width:100%;cursor:pointer;padding:9px;border:none;border-radius:8px;background:#1F6E58;color:#fff;font-size:14px;font-weight:700;">確認簽核並返回路線</button>
      `;
      this.lastSettlementShown = true;
    } else if (this.lastSettlementShown) {
      this.settlementEl.style.display = "none";
      this.lastSettlementShown = false;
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
