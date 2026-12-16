/**
 * Phase-4 Freight Market & Quick Jobs Board Modal (`J` key).
 *
 * Displays >= 12 selectable East Taiwan contracts spanning all 8 depots & 4 GLB trailers,
 * with live Mode / Origin / Trailer filters, Pay / Pay-per-km / Distance / Mass sorting,
 * modifier badges, and instant contract acceptance.
 */

import { MODIFIER_LABELS } from "../career/economy";
import {
  DEFAULT_MARKET_FILTER,
  filterAndSortContracts,
  type FreightContract,
  type FreightMarketFilter,
  type MarketDepotLike,
} from "../career/freightMarket";
import { TRAILER_VARIANT_SPECS, type TrailerVariant } from "../truck/trailerVariants";

export interface FreightMarketCallbacks {
  onAcceptContract(contractId: string): void;
  onRefreshMarket(): void;
  onClose(): void;
}

export const FREIGHT_MARKET_CSS = `
#freightMarketModal{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(5,12,20,.72);backdrop-filter:blur(7px);pointer-events:auto;z-index:26}
#fmCard{width:min(960px,95vw);max-height:88vh;display:flex;flex-direction:column;background:rgba(10,19,28,.96);border:1px solid rgba(110,190,230,.36);border-radius:14px;padding:14px 16px;color:#edf5fb;box-shadow:0 20px 56px rgba(0,0,0,.62)}
#fmHeader{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}
#fmHeader h2{margin:0;font-size:17px;letter-spacing:.3px;display:flex;align-items:center;gap:8px}
.fmCountPill{font-size:11px;font-weight:700;padding:2px 8px;border-radius:99px;background:rgba(58,158,118,.24);border:1px solid rgba(100,224,162,.45);color:#9bf2c6}
#fmFilters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;padding:8px 10px;background:rgba(255,255,255,.04);border-radius:9px;border:1px solid rgba(255,255,255,.09)}
.fmModeTabs{display:flex;gap:4px}
.fmTabBtn{padding:5px 10px;border-radius:6px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#cde0ee;font-size:12px;font-weight:700;cursor:pointer}
.fmTabBtn.active{background:#1b7d53;border-color:#5ee09e;color:#fff}
#fmFilters select{padding:5px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.22);background:#122230;color:#fff;font-size:12px}
#fmTableWrap{overflow-y:auto;flex:1;border:1px solid rgba(255,255,255,.09);border-radius:9px;background:rgba(6,13,20,.68)}
#fmTable{width:100%;border-collapse:collapse;font-size:12.5px}
#fmTable thead th{position:sticky;top:0;background:#112332;color:#9fc9e2;font-size:11px;font-weight:700;text-align:left;padding:8px 9px;border-bottom:1px solid rgba(255,255,255,.12);letter-spacing:.4px}
#fmTable tbody tr{border-bottom:1px solid rgba(255,255,255,.06);transition:background .12s}
#fmTable tbody tr:hover{background:rgba(82,174,230,.10)}
#fmTable tbody tr.activeContract{background:rgba(46,196,120,.14)}
#fmTable td{padding:7px 9px;vertical-align:middle}
.fmCargoZh{font-weight:800;font-size:13px;color:#fff}
.fmCargoEn{font-size:10.5px;opacity:.7;margin-top:1px}
.fmModeChip{display:inline-block;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:800;margin-right:4px}
.fmModeChip.freight{background:rgba(235,176,42,.22);border:1px solid rgba(242,196,75,.55);color:#ffe082}
.fmModeChip.quick{background:rgba(66,162,235,.22);border:1px solid rgba(102,192,255,.5);color:#9ee0ff}
.fmModChip{display:inline-block;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:700;margin:2px 3px 0 0;color:#fff}
.fmTrailerChip{display:inline-block;padding:2px 6px;border-radius:5px;font-size:10.5px;font-weight:700;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.16);color:#d8ecf8}
.fmPayCell{font-weight:800;color:#9bf2c0;font-variant-numeric:tabular-nums;white-space:nowrap}
.fmXpSub{font-size:10.5px;color:#ffd978;font-weight:700}
.fmAcceptBtn{padding:5px 11px;border-radius:6px;border:0;background:linear-gradient(180deg,#28a96c,#18794b);color:#fff;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap}
.fmAcceptBtn:hover{filter:brightness(1.1)}
#fmFooter{display:flex;justify-content:space-between;align-items:center;margin-top:8px;font-size:11.5px;color:#b8d4e6}
`;

export class FreightMarketModal {
  readonly root: HTMLDivElement;
  filter: FreightMarketFilter = { ...DEFAULT_MARKET_FILTER };
  open = false;

  private readonly tbody: HTMLTableSectionElement;
  private readonly countEl: HTMLElement;
  private readonly originSel: HTMLSelectElement;
  private readonly trailerSel: HTMLSelectElement;
  private readonly sortSel: HTMLSelectElement;
  private readonly modeBtns: NodeListOf<HTMLButtonElement>;
  private contracts: FreightContract[] = [];
  private activeContractId = "";
  private callbacks: FreightMarketCallbacks | null = null;

  constructor(parent: HTMLElement, depots: readonly MarketDepotLike[]) {
    const el = document.createElement("div");
    el.id = "freightMarketModal";
    const originOpts = depots.map((d) => `<option value="${d.id}">${d.nameZh} (${d.nameEn})</option>`).join("");
    el.innerHTML = `
      <div id="fmCard">
        <div id="fmHeader">
          <h2>📋 花東貨運市場與快速任務 FREIGHT MARKET <span class="fmCountPill" id="fmCountPill">16 筆合約</span></h2>
          <div style="display:flex;gap:6px;align-items:center">
            <button class="setBtn" id="fmRefreshBtn" type="button">🔄 刷新市場 Refresh</button>
            <button class="setBtn" id="fmCloseBtn" type="button">✕ 關閉 (J / Esc)</button>
          </div>
        </div>
        <div id="fmFilters">
          <div class="fmModeTabs">
            <button class="fmTabBtn active" data-mode="all" type="button">全部 All</button>
            <button class="fmTabBtn" data-mode="freight" type="button">🚛 貨運市場 Freight (1.15×)</button>
            <button class="fmTabBtn" data-mode="quick" type="button">⚡ 快速任務 Quick (0.85×)</button>
          </div>
          <select id="fmOriginSel" aria-label="Origin Depot">
            <option value="all">📍 全部出發站 All Depots</option>
            ${originOpts}
          </select>
          <select id="fmTrailerSel" aria-label="Trailer Variant">
            <option value="all">🚛 全部拖車 All Trailers</option>
            <option value="reefer">❄ 冷凍廂式 Reefer</option>
            <option value="container">📦 40呎貨櫃 Container</option>
            <option value="flatbed">🪵 平板重載 Flatbed</option>
            <option value="tipper">🪨 砂石傾卸 Tipper</option>
          </select>
          <select id="fmSortSel" aria-label="Sort By">
            <option value="pay">💰 依總酬勞 Pay (NT$)</option>
            <option value="payPerKm">📈 依單價 Pay/km</option>
            <option value="distance">🛣 依距離 Distance</option>
            <option value="mass">⚖ 依載重 Mass (t)</option>
          </select>
        </div>
        <div id="fmTableWrap">
          <table id="fmTable">
            <thead>
              <tr>
                <th>模式 / 貨物 CARGO</th>
                <th>路線 ROUTE</th>
                <th>距離 KM</th>
                <th>拖車 / 載重</th>
                <th>估計酬勞 &amp; XP</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody id="fmTbody"></tbody>
          </table>
        </div>
        <div id="fmFooter">
          <span>💡 <b>貨運市場</b>使用自家改裝拖頭，拖車停於出發站裝貨格（需倒車按 <b>T</b> 實體連結）· <b>快速任務</b>雇主供車且報銷油修費</span>
          <span>按 J / Esc 關閉</span>
        </div>
      </div>
    `;
    parent.appendChild(el);
    this.root = el;
    this.tbody = el.querySelector("#fmTbody") as HTMLTableSectionElement;
    this.countEl = el.querySelector("#fmCountPill") as HTMLElement;
    this.originSel = el.querySelector("#fmOriginSel") as HTMLSelectElement;
    this.trailerSel = el.querySelector("#fmTrailerSel") as HTMLSelectElement;
    this.sortSel = el.querySelector("#fmSortSel") as HTMLSelectElement;
    this.modeBtns = el.querySelectorAll(".fmTabBtn");

    this.modeBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        this.filter.mode = (btn.dataset.mode as FreightMarketFilter["mode"]) ?? "all";
        this.syncFilterControls();
        this.renderRows();
      });
    });
    this.originSel.addEventListener("change", () => {
      this.filter.originId = this.originSel.value;
      this.renderRows();
    });
    this.trailerSel.addEventListener("change", () => {
      this.filter.trailer = this.trailerSel.value as "all" | TrailerVariant;
      this.renderRows();
    });
    this.sortSel.addEventListener("change", () => {
      this.filter.sortBy = this.sortSel.value as FreightMarketFilter["sortBy"];
      this.renderRows();
    });
    (el.querySelector("#fmRefreshBtn") as HTMLButtonElement).addEventListener("click", () => {
      this.callbacks?.onRefreshMarket();
    });
    (el.querySelector("#fmCloseBtn") as HTMLButtonElement).addEventListener("click", () => {
      this.callbacks?.onClose();
    });
    this.tbody.addEventListener("click", (ev) => {
      const btn = (ev.target as HTMLElement).closest(".fmAcceptBtn") as HTMLButtonElement | null;
      if (btn?.dataset.id) {
        this.callbacks?.onAcceptContract(btn.dataset.id);
      }
    });
  }

  setCallbacks(cb: FreightMarketCallbacks): void {
    this.callbacks = cb;
  }

  setOpen(open: boolean, filterPatch?: Partial<FreightMarketFilter>): void {
    this.open = open;
    if (filterPatch) {
      this.filter = { ...this.filter, ...filterPatch };
      this.syncFilterControls();
    }
    this.root.style.display = open ? "flex" : "none";
    if (open) this.renderRows();
  }

  driverLevel = 99;

  setContracts(contracts: readonly FreightContract[], activeContractId: string, driverLevel = 99): void {
    this.driverLevel = driverLevel;
    this.contracts = [...contracts];
    this.activeContractId = activeContractId;
    if (this.open) this.renderRows();
  }

  private syncFilterControls(): void {
    this.modeBtns.forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === this.filter.mode);
    });
    this.originSel.value = this.filter.originId;
    this.trailerSel.value = this.filter.trailer;
    this.sortSel.value = this.filter.sortBy;
  }

  private renderRows(): void {
    const rows = filterAndSortContracts(this.contracts, this.filter);
    this.countEl.textContent = `${rows.length} / ${this.contracts.length} 筆合約`;
    if (rows.length === 0) {
      this.tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;opacity:.7">目前篩選條件無符合貨運合約 — 請調整篩選或點擊刷新市場</td></tr>`;
      return;
    }

    const html: string[] = [];
    for (const c of rows) {
      const tv = TRAILER_VARIANT_SPECS[c.trailer];
      const modeChip = c.mode === "freight"
        ? `<span class="fmModeChip freight">貨運市場</span>`
        : `<span class="fmModeChip quick">快速任務</span>`;
      const modsHtml = c.modifiers
        .map((m) => {
          const info = MODIFIER_LABELS[m];
          return `<span class="fmModChip" style="background:${info.color}">${info.zh} ${info.en}</span>`;
        })
        .join("");
      const isAct = c.id === this.activeContractId;
      const locked = (c.requiredLevel ?? 1) > this.driverLevel;
      const legsLine = c.legs && c.legs.length >= 2
        ? `<div style="font-size:11px;margin-top:2px">🧭 多段 ${c.legs.length} 段：${[c.fromZh, ...c.legs.map((l) => l.toZh)].join(" → ")}</div>`
        : "";
      const deadlineLine = c.deadlineSec
        ? `<div style="font-size:11px;margin-top:2px">${c.express ? "⚡ 特急限時" : "⏱ 時限"} ${Math.floor(c.deadlineSec / 60)}:${String(c.deadlineSec % 60).padStart(2, "0")}</div>`
        : "";
      html.push(`
        <tr class="${isAct ? "activeContract" : ""}" data-contract-id="${c.id}" style="${locked ? "opacity:.62" : ""}">
          <td>
            <div class="fmCargoZh">${modeChip}${c.cargoZh}</div>
            <div class="fmCargoEn">${c.cargoEn}</div>
            ${modsHtml ? `<div>${modsHtml}</div>` : ""}
            ${legsLine}${deadlineLine}
          </td>
          <td><b>${c.fromZh}</b> → <b>${c.toZh}</b></td>
          <td style="font-variant-numeric:tabular-nums">${c.distanceKmShown.toFixed(1)} km</td>
          <td>
            <span class="fmTrailerChip">${tv.labelZh}</span>
            <div style="font-size:11px;opacity:.82;margin-top:2px">⚖ ${c.cargoMassTonnes} t</div>
          </td>
          <td>
            <div class="fmPayCell">NT$ ${c.estimatedPayNT.toLocaleString()}</div>
            <div class="fmXpSub">NT$ ${c.payPerKmNT}/km · +${c.baseXp} XP</div>
          </td>
          <td>
            ${locked
              ? `<button class="fmAcceptBtn" type="button" disabled title="需要等級 ${c.requiredLevel}">🔒 需 Lv.${c.requiredLevel}</button>`
              : `<button class="fmAcceptBtn" type="button" data-id="${c.id}">承接任務 Accept</button>`}
          </td>
        </tr>
      `);
    }
    this.tbody.innerHTML = html.join("");
  }
}
