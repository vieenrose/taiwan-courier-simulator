/**
 * Phase-4 ETS2 3-Tier Delivery Parking Choice Overlay (`[1] / [2] / [3]`)
 * & Live Geometric Reverse-Bay Docking Alignment Mini-Meter.
 */

import type { DockingTier } from "../career/economy";
import type { DockingEvaluation } from "../career/dockingController";

export interface DockingModalCallbacks {
  onChooseTier(tier: DockingTier): void;
  onDismiss(): void;
}

export const DOCKING_MODAL_CSS = `
#dockChoiceModal{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(5,12,20,.68);backdrop-filter:blur(6px);pointer-events:auto;z-index:25}
#dcCard{width:min(580px,92vw);background:rgba(10,19,28,.96);border:1px solid rgba(114,204,240,.42);border-radius:14px;padding:18px 20px;color:#edf5fb;box-shadow:0 20px 56px rgba(0,0,0,.62)}
#dcCard h2{margin:0 0 4px;font-size:18px;color:#fff}
#dcSub{font-size:12.5px;color:#b2d2e6;margin-bottom:13px}
.dcOpt{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;text-align:left;padding:12px 14px;margin-bottom:9px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#fff;cursor:pointer;transition:border-color .15s,background .15s}
.dcOpt:hover{background:rgba(66,184,126,.16);border-color:#68e5a6}
.dcOpt.skilled{border-color:rgba(245,196,68,.55);background:rgba(245,196,68,.09)}
.dcOpt.skilled:hover{background:rgba(46,204,124,.22);border-color:#5ef0a0}
.dcKey{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:7px;background:rgba(255,255,255,.14);font-weight:900;font-size:14px;margin-right:10px;flex-shrink:0}
.dcReward{font-size:12px;font-weight:800;color:#9df2c2;white-space:nowrap;text-align:right}
.dcReward small{display:block;font-size:10.5px;color:#ffd978}
#dockHudMeter{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);display:none;min-width:340px;max-width:460px;background:rgba(9,17,25,.90);border:1px solid rgba(120,204,242,.38);border-radius:12px;padding:10px 14px;color:#eef6fb;box-shadow:0 10px 30px rgba(0,0,0,.5);backdrop-filter:blur(6px);pointer-events:none;z-index:18;text-align:center}
#dockHudMeter.ready{border-color:#34f088;box-shadow:0 0 24px rgba(42,235,122,.35)}
#dockHudTitle{font-size:12px;font-weight:800;letter-spacing:.4px;color:#ffd874}
#dockHudGuide{font-size:13.5px;font-weight:800;margin:4px 0 6px}
#dockHudMetrics{display:flex;justify-content:center;gap:14px;font-size:11.5px;font-variant-numeric:tabular-nums;color:#cde4f2}
#dockHudMetrics b.ok{color:#5ef2a0}
#dockHudMetrics b.warn{color:#ffbd44}
#dockHudHints{font-size:10.5px;opacity:.75;margin-top:5px}
`;

export class DockingModal {
  readonly choiceRoot: HTMLDivElement;
  readonly meterRoot: HTMLDivElement;
  choiceOpen = false;

  private readonly subEl: HTMLElement;
  private readonly skilledBonusEl: HTMLElement;
  private readonly meterTitleEl: HTMLElement;
  private readonly meterGuideEl: HTMLElement;
  private readonly meterMetricsEl: HTMLElement;
  private callbacks: DockingModalCallbacks | null = null;

  constructor(parent: HTMLElement) {
    const choice = document.createElement("div");
    choice.id = "dockChoiceModal";
    choice.innerHTML = `
      <div id="dcCard">
        <h2>🏁 抵達目的地貨運站 — 選擇停靠卸貨方式</h2>
        <div id="dcSub">選擇您的 ETS2 停靠難度：倒車入庫將獲得高額經驗值與額外獎金！</div>
        <button class="dcOpt skilled" type="button" data-tier="skilled_reverse" id="dcBtnSkilled">
          <div style="display:flex;align-items:center">
            <span class="dcKey">1</span>
            <div>
              <div style="font-weight:800;font-size:14px">🔄 專業倒車入庫 Skilled Reverse Bay Docking</div>
              <div style="font-size:11.5px;opacity:.82">將 40 呎拖車精準倒車停入倉庫防撞月台（≤4° 完美入庫再 +30 XP）</div>
            </div>
          </div>
          <div class="dcReward" id="dcSkilledBonus">+90 XP<small>+25% NT$</small></div>
        </button>
        <button class="dcOpt" type="button" data-tier="easy_pull" id="dcBtnEasy">
          <div style="display:flex;align-items:center">
            <span class="dcKey">2</span>
            <div>
              <div style="font-weight:800;font-size:14px">🚚 簡易前進停靠 Safe / Easy Pull-Through</div>
              <div style="font-size:11.5px;opacity:.82">直接前進駛入廣場車格並對準停妥後按 T 脫鉤</div>
            </div>
          </div>
          <div class="dcReward">+20 XP<small>標準酬勞</small></div>
        </button>
        <button class="dcOpt" type="button" data-tier="auto_skip" id="dcBtnSkip">
          <div style="display:flex;align-items:center">
            <span class="dcKey">3</span>
            <div>
              <div style="font-weight:800;font-size:14px">⏭ 跳過自動停車 Auto-Park Skip</div>
              <div style="font-size:11.5px;opacity:.82">立即交由站內調度員停靠並直接結算貨款</div>
            </div>
          </div>
          <div class="dcReward" style="color:#c8d8e4">+0 XP<small>立即結算</small></div>
        </button>
        <div style="text-align:right;margin-top:6px"><button class="setBtn" id="dcDismissBtn" type="button">稍後再停 (Esc)</button></div>
      </div>
    `;
    parent.appendChild(choice);
    this.choiceRoot = choice;
    this.subEl = choice.querySelector("#dcSub") as HTMLElement;
    this.skilledBonusEl = choice.querySelector("#dcSkilledBonus") as HTMLElement;

    choice.querySelectorAll("button[data-tier]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tier = (btn as HTMLElement).dataset.tier as DockingTier;
        this.callbacks?.onChooseTier(tier);
      });
    });
    (choice.querySelector("#dcDismissBtn") as HTMLButtonElement).addEventListener("click", () => {
      this.callbacks?.onDismiss();
    });

    // Live floating alignment meter shown while reversing/pulling into the dock bay
    const meter = document.createElement("div");
    meter.id = "dockHudMeter";
    meter.innerHTML = `
      <div id="dockHudTitle">🔄 專業倒車入庫導引 — SKILLED REVERSE BAY</div>
      <div id="dockHudGuide">倒車對準月台亮框…</div>
      <div id="dockHudMetrics"></div>
      <div id="dockHudHints">💡 鏡頭提示：按 <b>6</b> 探頭倒車 · <b>3</b> 俯視視角 · <b>F2</b> 虛擬後視鏡 · 對準綠框後按 <b>T</b> 脫鉤交貨</div>
    `;
    parent.appendChild(meter);
    this.meterRoot = meter;
    this.meterTitleEl = meter.querySelector("#dockHudTitle") as HTMLElement;
    this.meterGuideEl = meter.querySelector("#dockHudGuide") as HTMLElement;
    this.meterMetricsEl = meter.querySelector("#dockHudMetrics") as HTMLElement;
  }

  setCallbacks(cb: DockingModalCallbacks): void {
    this.callbacks = cb;
  }

  setChoiceOpen(open: boolean, depotNameZh = "", basePayNT = 0): void {
    this.choiceOpen = open;
    this.choiceRoot.style.display = open ? "flex" : "none";
    if (open) {
      const bonusNT = Math.round((basePayNT * 0.25) / 50) * 50;
      this.subEl.textContent = `已抵達 ${depotNameZh} 貨運站 — 選擇您的卸貨停靠方式（按 1 / 2 / 3 快速選擇）：`;
      this.skilledBonusEl.innerHTML = `+90 XP<small>+NT$ ${bonusNT.toLocaleString()} (+25%)</small>`;
    }
  }

  updateAlignmentMeter(visible: boolean, tier: DockingTier | null, ev: DockingEvaluation | null): void {
    if (!visible || !ev) {
      this.meterRoot.style.display = "none";
      this.meterRoot.classList.remove("ready");
      return;
    }
    this.meterRoot.style.display = "block";
    this.meterRoot.classList.toggle("ready", ev.readyToUncouple);
    this.meterTitleEl.textContent = tier === "skilled_reverse"
      ? "🔄 專業倒車入庫導引 (+90 XP · +25% NT$)"
      : "🚚 簡易停靠車格導引 (+20 XP)";
    this.meterGuideEl.textContent = ev.guidanceZh;
    this.meterGuideEl.style.color = ev.colorHex;

    const xOk = Math.abs(ev.localX) <= 0.95;
    const zOk = Math.abs(ev.localZ) <= 1.75;
    const aOk = ev.yawDiffDeg <= 10.0;
    const sOk = ev.stopped;

    this.meterMetricsEl.innerHTML = `
      <span>左右 <b class="${xOk ? "ok" : "warn"}">${ev.localX >= 0 ? "+" : ""}${ev.localX.toFixed(2)}m</b></span>
      <span>前後 <b class="${zOk ? "ok" : "warn"}">${ev.localZ >= 0 ? "+" : ""}${ev.localZ.toFixed(2)}m</b></span>
      <span>偏角 <b class="${aOk ? "ok" : "warn"}">${ev.yawDiffDeg.toFixed(1)}°</b></span>
      <span>車速 <b class="${sOk ? "ok" : "warn"}">${ev.absSpeedKmh.toFixed(1)} km/h</b></span>
    `;
  }
}
