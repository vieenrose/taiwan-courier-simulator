/**
 * Phase-4/7 ETS2 Freight Market & Quick Jobs Board Modal (`J` key).
 *
 * Phase 7 upgrades:
 *  - Uncapped ETS2 multiplicative payouts + deadhead distance (`距目前位置 X km`)
 *  - All intermediate stops shown clearly as wrapped chips (never clipped)
 *  - Inline 2D <svg> topological route preview: truck pin, dashed deadhead line,
 *    numbered leg pins & legal corridor crossings
 *  - 4 locked high-level aspiration jobs pinned at the bottom with explicit
 *    unlock requirement badges (greyed-out disabled buttons)
 *  - Dark styled scrollbars (no white OS scrollbars)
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

export interface FreightMarketPlayerContext {
  truckX: number;
  truckZ: number;
  deadheadKmByFrom: Record<string, number>;
  depotPositions?: Record<string, { x: number; z: number; nameEn?: string }>;
}

export const FREIGHT_MARKET_CSS = `
#freightMarketModal{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(5,12,20,.72);backdrop-filter:blur(7px);pointer-events:auto;z-index:26}
#fmCard{width:min(1180px,96vw);max-height:90vh;display:flex;flex-direction:column;background:rgba(10,19,28,.97);border:1px solid rgba(110,190,230,.36);border-radius:14px;padding:14px 16px;color:#edf5fb;box-shadow:0 20px 56px rgba(0,0,0,.62);overflow:hidden}
#fmHeader{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;flex:0 0 auto}
#fmHeader h2{margin:0;font-size:17px;letter-spacing:.3px;display:flex;align-items:center;gap:8px}
.fmCountPill{font-size:11px;font-weight:700;padding:2px 8px;border-radius:99px;background:rgba(58,158,118,.24);border:1px solid rgba(100,224,162,.45);color:#9bf2c6}
#fmFilters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;padding:8px 10px;background:rgba(255,255,255,.04);border-radius:9px;border:1px solid rgba(255,255,255,.09);flex:0 0 auto}
.fmModeTabs{display:flex;gap:4px}
.fmTabBtn{padding:5px 10px;border-radius:6px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#cde0ee;font-size:12px;font-weight:700;cursor:pointer}
.fmTabBtn.active{background:#1b7d53;border-color:#5ee09e;color:#fff}
#fmFilters select{padding:5px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.22);background:#122230;color:#fff;font-size:12px}
#fmBodyGrid{display:grid;grid-template-columns:minmax(0,1fr) 292px;gap:10px;flex:1 1 auto;min-height:0}
#fmTableWrap{overflow-y:auto;overflow-x:hidden;border:1px solid rgba(255,255,255,.09);border-radius:9px;background:rgba(6,13,20,.68);min-height:0;scrollbar-color:#3d6a86 #0c1620;scrollbar-width:thin}
#fmTableWrap::-webkit-scrollbar{width:9px;height:9px}
#fmTableWrap::-webkit-scrollbar-track{background:#0c1620;border-radius:6px}
#fmTableWrap::-webkit-scrollbar-thumb{background:#3d6a86;border-radius:6px;border:2px solid #0c1620}
#fmTable{width:100%;border-collapse:separate;border-spacing:0;font-size:12.5px}
#fmTable thead th{position:sticky;top:0;z-index:2;background:#112332;color:#9fc9e2;font-size:11px;font-weight:700;text-align:left;padding:8px 9px;border-bottom:1px solid rgba(255,255,255,.12);letter-spacing:.4px}
#fmTable tbody tr{border-bottom:1px solid rgba(255,255,255,.06);transition:background .12s;cursor:pointer}
#fmTable tbody tr:hover{background:rgba(82,174,230,.10)}
#fmTable tbody tr.activeContract{background:rgba(46,196,120,.14)}
#fmTable tbody tr.fmSelected{background:rgba(82,174,230,.16);box-shadow:inset 3px 0 0 #5cb8ff}
#fmTable tbody tr.fmTeaserRow{cursor:default;background:rgba(255,255,255,.025);opacity:.78}
#fmTable tbody tr.fmTeaserRow:hover{background:rgba(255,255,255,.045)}
#fmTable tbody tr.fmTeaserRow td{padding-top:9px;padding-bottom:9px}
#fmTable tbody tr:last-child td{padding-bottom:14px}
#fmTable tbody tr.fmBottomSpacer td{height:118px;padding:0;border:0;pointer-events:none}
#fmTable td{padding:8px 9px;vertical-align:top}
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
.fmAcceptBtn.locked{background:#37424c;color:#9fb2c0;border:1px solid rgba(255,255,255,.14);cursor:not-allowed;filter:none}
.fmUnlockBadge{display:inline-block;margin-top:4px;padding:2px 6px;border-radius:5px;background:rgba(224,90,74,.2);border:1px solid rgba(255,132,112,.55);color:#ffc9bd;font-size:10px;font-weight:800;white-space:nowrap}
.fmTeaserTag{display:inline-block;padding:1px 6px;border-radius:4px;background:rgba(156,111,228,.25);border:1px solid rgba(186,150,255,.55);color:#e4d4ff;font-size:10px;font-weight:800;margin-right:4px}
.fmStops{display:flex;flex-wrap:wrap;align-items:center;gap:3px 4px;margin-top:4px;font-size:10.5px;line-height:1.45}
.fmStopChip{display:inline-flex;align-items:center;gap:3px;padding:1px 5px;border-radius:5px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:#d9ecf8;white-space:nowrap}
.fmStopChip b{color:#ffd978;font-variant-numeric:tabular-nums}
.fmStopArrow{opacity:.55;font-weight:800}
.fmDeadhead{margin-top:3px;font-size:10.5px;font-weight:700;color:#8fd6f2;white-space:nowrap}
.fmDeadhead.zero{color:#7fe0a8}
.fmRouteCol{font-weight:800;color:#eef6fc}
#fmPreviewPanel{border:1px solid rgba(255,255,255,.11);border-radius:9px;background:rgba(6,13,20,.72);padding:8px 9px;display:flex;flex-direction:column;gap:6px;min-height:0;overflow-y:auto;scrollbar-color:#3d6a86 #0c1620;scrollbar-width:thin}
#fmPreviewPanel::-webkit-scrollbar{width:8px}
#fmPreviewPanel::-webkit-scrollbar-track{background:#0c1620}
#fmPreviewPanel::-webkit-scrollbar-thumb{background:#3d6a86;border-radius:5px}
#fmPreviewTitle{font-size:12px;font-weight:800;color:#ffd978;line-height:1.35}
#fmPreviewMeta{font-size:10.5px;color:#b8d4e6;line-height:1.45}
#fmRouteSvg{width:100%;height:auto;display:block;border-radius:7px;border:1px solid rgba(255,255,255,.1);background:#08161f}
.fmPreviewLegend{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:10px;color:#a9c9dc}
.fmPreviewLegend i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:3px;vertical-align:middle}
#fmFooter{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px;font-size:11.5px;color:#b8d4e6;flex:0 0 auto;flex-wrap:wrap}
@media (max-width:900px){#fmBodyGrid{grid-template-columns:1fr}#fmPreviewPanel{max-height:210px}}
`;

interface DepotPos { x: number; z: number; nameEn?: string }

const FALLBACK_DEPOT_POS: Record<string, DepotPos> = {
  hualien: { x: 1020, z: 4220, nameEn: "Hualien Port" },
  fengbin: { x: 1260, z: 1650, nameEn: "Fengbin" },
  chenggong: { x: 1410, z: -2060, nameEn: "Chenggong Harbour" },
  taitung: { x: 960, z: -4180, nameEn: "Fugang / Taitung" },
  fenglin: { x: -1980, z: 2920, nameEn: "Fenglin" },
  guangfu: { x: -2020, z: 1580, nameEn: "Guangfu" },
  yuli: { x: -2060, z: -1020, nameEn: "Yuli" },
  chishang: { x: -1920, z: -2520, nameEn: "Chishang" },
};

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
  private readonly previewTitleEl: HTMLElement;
  private readonly previewMetaEl: HTMLElement;
  private readonly previewSvgEl: HTMLElement;
  private contracts: FreightContract[] = [];
  private activeContractId = "";
  private selectedContractId = "";
  private callbacks: FreightMarketCallbacks | null = null;
  private depotPositions: Record<string, DepotPos> = { ...FALLBACK_DEPOT_POS };
  private ctx: FreightMarketPlayerContext = {
    truckX: 1020, truckZ: 4220, deadheadKmByFrom: {}, depotPositions: FALLBACK_DEPOT_POS,
  };
  private teaserUnlockHint = "";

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
        <div id="fmBodyGrid">
          <div id="fmTableWrap">
            <table id="fmTable">
              <thead>
                <tr>
                  <th>模式 / 貨物 CARGO</th>
                  <th>路線與停靠 ROUTE · STOPS</th>
                  <th>距離 KM</th>
                  <th>拖車 / 載重</th>
                  <th>估計酬勞 &amp; XP</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody id="fmTbody"></tbody>
            </table>
          </div>
          <aside id="fmPreviewPanel">
            <div id="fmPreviewTitle">🗺 路線預覽 ROUTE PREVIEW</div>
            <div id="fmPreviewSvg"></div>
            <div id="fmPreviewMeta">點選任一合約即可檢視停靠站、空車里程與編號路線圖。</div>
            <div class="fmPreviewLegend">
              <span><i style="background:#ff5b4a"></i>目前卡車 Truck</span>
              <span><i style="background:#5cb8ff"></i>空車 Deadhead</span>
              <span><i style="background:#f6c445"></i>停靠站 Leg</span>
              <span><i style="background:#7ef5b5"></i>終點 Destination</span>
            </div>
          </aside>
        </div>
        <div id="fmFooter">
          <span>💡 <b>貨運市場</b>使用自家改裝拖頭，拖車停於出發站裝貨格（需倒車按 <b>T</b> 實體連結）· <b>快速任務</b>雇主供車且報銷油修費 · 所有停靠站依 台9線 / 台11線 單調順向排程</span>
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
    this.previewTitleEl = el.querySelector("#fmPreviewTitle") as HTMLElement;
    this.previewMetaEl = el.querySelector("#fmPreviewMeta") as HTMLElement;
    this.previewSvgEl = el.querySelector("#fmPreviewSvg") as HTMLElement;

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
      const target = ev.target as HTMLElement;
      const btn = target.closest(".fmAcceptBtn") as HTMLButtonElement | null;
      if (btn?.dataset.id && !btn.disabled) {
        this.callbacks?.onAcceptContract(btn.dataset.id);
        return;
      }
      if (btn?.disabled) {
        this.teaserUnlockHint = btn.dataset.unlock ?? "";
        return;
      }
      const row = target.closest("tr[data-contract-id]") as HTMLTableRowElement | null;
      if (row?.dataset.contractId) {
        this.selectedContractId = row.dataset.contractId;
        this.markSelectedRow();
        this.renderPreview();
      }
    });
    this.tbody.addEventListener("mouseover", (ev) => {
      const row = (ev.target as HTMLElement).closest("tr[data-contract-id]") as HTMLTableRowElement | null;
      if (row?.dataset.contractId) {
        this.selectedContractId = row.dataset.contractId;
        this.markSelectedRow();
        this.renderPreview();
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
    if (open) {
      if (!this.selectedContractId) this.selectedContractId = this.activeContractId;
      this.renderRows();
    }
  }

  driverLevel = 99;

  /** Phase-7: player truck position, per-origin deadhead distances & depot map positions. */
  setPlayerContext(ctx: Partial<FreightMarketPlayerContext>): void {
    this.ctx = { ...this.ctx, ...ctx };
    this.depotPositions = { ...FALLBACK_DEPOT_POS, ...(ctx.depotPositions ?? this.ctx.depotPositions ?? {}) };
    if (this.open) {
      this.renderRows();
    }
  }

  setContracts(contracts: readonly FreightContract[], activeContractId: string, driverLevel = 99, ctx?: Partial<FreightMarketPlayerContext>): void {
    this.driverLevel = driverLevel;
    this.contracts = [...contracts];
    this.activeContractId = activeContractId;
    if (ctx) this.setPlayerContext(ctx);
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

  private deadheadKmFor(c: FreightContract): number {
    const v = this.ctx.deadheadKmByFrom?.[c.fromId];
    if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, v);
    return 0;
  }

  private markSelectedRow(): void {
    const rows = this.tbody.querySelectorAll("tr[data-contract-id]");
    rows.forEach((r) => {
      (r as HTMLElement).classList.toggle("fmSelected", (r as HTMLElement).dataset.contractId === this.selectedContractId);
    });
  }

  private renderRows(): void {
    const all = filterAndSortContracts(this.contracts, this.filter);
    const teasers = this.contracts.filter((c) => c.lockedTeaser || c.unlockBadge);
    const rows = all.filter((c) => !(c.lockedTeaser || c.unlockBadge));
    this.countEl.textContent = `${rows.length} / ${this.contracts.length - teasers.length} 筆合約 · 🔒 ${teasers.length} 高階鎖定`;
    if (rows.length === 0 && teasers.length === 0) {
      this.tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;opacity:.7">目前篩選條件無符合貨運合約 — 請調整篩選或點擊刷新市場</td></tr>`;
      return;
    }
    if (!this.selectedContractId || !all.some((c) => c.id === this.selectedContractId)) {
      this.selectedContractId = this.activeContractId && all.some((c) => c.id === this.activeContractId)
        ? this.activeContractId
        : (rows[0]?.id ?? "");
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
      const dh = this.deadheadKmFor(c);
      const dhHtml = `<div class="fmDeadhead ${dh < 0.05 ? "zero" : ""}">📍 距目前位置 ${dh.toFixed(1)} km${dh < 0.05 ? "（已在出發站）" : ""}</div>`;

      // Stops row: origin -> every intermediate stop -> final destination, as wrapped chips
      const stopNames: { name: string; kind: "origin" | "mid" | "dest" }[] = [];
      if (c.legs && c.legs.length >= 2) {
        stopNames.push({ name: c.legs[0].fromZh, kind: "origin" });
        for (let i = 0; i < c.legs.length - 1; i++) {
          stopNames.push({ name: c.legs[i].toZh, kind: "mid" });
        }
        stopNames.push({ name: c.legs[c.legs.length - 1].toZh, kind: "dest" });
      } else {
        stopNames.push({ name: c.fromZh, kind: "origin" });
        stopNames.push({ name: c.toZh, kind: "dest" });
      }
      const stopsHtml = `<div class="fmStops" title="${stopNames.map((s) => s.name).join(" → ")}">` +
        stopNames.map((st, si) => {
          const label = si === 0 ? "起點" : si === stopNames.length - 1 ? "終點" : `第${si}停`;
          const chipCls = st.kind === "mid" ? "fmStopChip" : "fmStopChip";
          const arrow = si > 0 ? `<span class="fmStopArrow">→</span>` : "";
          return `${arrow}<span class="${chipCls}"><b>${label}</b> ${st.name}</span>`;
        }).join("") +
        (c.legs && c.legs.length >= 2 ? `<span class="fmModeChip quick" style="margin-left:2px">${c.legs.length} 段</span>` : "") +
        `</div>`;
      const deadlineLine = c.deadlineSec
        ? `<div style="font-size:11px;margin-top:2px">${c.express ? "⚡ 特急限時" : "⏱ 時限"} ${Math.floor(c.deadlineSec / 60)}:${String(c.deadlineSec % 60).padStart(2, "0")}</div>`
        : "";
      html.push(`
        <tr class="${isAct ? "activeContract" : ""} ${c.id === this.selectedContractId ? "fmSelected" : ""}" data-contract-id="${c.id}" style="${locked ? "opacity:.62" : ""}">
          <td>
            <div class="fmCargoZh">${modeChip}${c.cargoZh}</div>
            <div class="fmCargoEn">${c.cargoEn}</div>
            ${modsHtml ? `<div>${modsHtml}</div>` : ""}
            ${stopsHtml}${deadlineLine}
          </td>
          <td>
            <div class="fmRouteCol">${c.fromZh} → ${c.toZh}</div>
            ${dhHtml}
          </td>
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

    // Phase-7 locked higher-level teaser rows pinned at the bottom (no data-contract-id
    // so board count/filter selectors keep counting real selectable contracts).
    for (const c of teasers) {
      const tv = TRAILER_VARIANT_SPECS[c.trailer];
      const unlocked = (c.requiredLevel ?? 1) <= this.driverLevel;
      const modsHtml = c.modifiers
        .map((m) => {
          const info = MODIFIER_LABELS[m];
          return `<span class="fmModChip" style="background:${info.color}">${info.zh} ${info.en}</span>`;
        })
        .join("");
      html.push(`
        <tr class="fmTeaserRow" data-teaser-id="${c.id}">
          <td>
            <div class="fmCargoZh"><span class="fmTeaserTag">${c.teaserTagZh ?? "高階專案"}</span>${c.cargoZh}</div>
            <div class="fmCargoEn">${c.cargoEn}</div>
            <div>${modsHtml}</div>
          </td>
          <td><div class="fmRouteCol">${c.fromZh} → ${c.toZh}</div>
            <div class="fmDeadhead">🔒 高階專案合約 · ${c.legs ? `${c.legs.length} 段` : "高報酬長途"}</div>
          </td>
          <td style="font-variant-numeric:tabular-nums">${c.distanceKmShown.toFixed(1)} km</td>
          <td><span class="fmTrailerChip">${tv.labelZh}</span><div style="font-size:11px;opacity:.82;margin-top:2px">⚖ ${c.cargoMassTonnes} t</div></td>
          <td><div class="fmPayCell" style="opacity:.9">NT$ ${c.estimatedPayNT.toLocaleString()}</div>
            <div class="fmXpSub">+${c.baseXp} XP</div></td>
          <td>
            <button class="fmAcceptBtn locked" type="button" disabled data-unlock="${c.unlockBadge ?? `需 Lv.${c.requiredLevel}`}">🔒 尚未解鎖</button>
            <div class="fmUnlockBadge">${unlocked ? "已達等級 · 重新刷新解鎖" : (c.unlockBadge ?? `需 Lv.${c.requiredLevel}`)}</div>
          </td>
        </tr>
      `);
    }
    html.push(`<tr class="fmBottomSpacer"><td colspan="6"></td></tr>`);
    this.tbody.innerHTML = html.join("");
    this.renderPreview();
  }

  private renderPreview(): void {
    const c = this.contracts.find((x) => x.id === this.selectedContractId)
      ?? this.contracts.find((x) => x.id === this.activeContractId)
      ?? this.contracts.find((x) => !(x.lockedTeaser || x.unlockBadge));
    if (!c) {
      this.previewSvgEl.innerHTML = `<svg id="fmRouteSvg" viewBox="0 0 280 210" role="img" aria-label="Route preview"><rect width="280" height="210" fill="#08161f"/></svg>`;
      return;
    }
    const isTeaser = !!(c.lockedTeaser || c.unlockBadge);
    this.previewTitleEl.textContent = `${isTeaser ? "🔒" : "🗺"} ${c.cargoZh} · ${c.fromZh} → ${c.toZh}`;

    const positions = this.depotPositions;
    const allPts = Object.values(positions);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of allPts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    if (!Number.isFinite(minX)) { minX = -2200; maxX = 1600; minZ = -4400; maxZ = 4400; }
    minX -= 360; maxX += 360; minZ -= 360; maxZ += 360;
    const W = 280, H = 210, pad = 18;
    // Temporary local map: world X -> screen X (valley on left, coast on right), Z North(+)->top
    const mapX = (wx: number) => pad + ((wx - minX) / (maxX - minX)) * (W - pad * 2);
    const mapY = (wz: number) => pad + ((maxZ - wz) / (maxZ - minZ)) * (H - pad * 2);

    const svg: string[] = [];
    svg.push(`<svg id="fmRouteSvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Route preview">`);
    svg.push(`<defs><pattern id="fmGrid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="rgba(120,180,210,0.09)" stroke-width="1"/></pattern></defs>`);
    svg.push(`<rect width="${W}" height="${H}" fill="#08161f"/><rect width="${W}" height="${H}" fill="url(#fmGrid)"/>`);
    // Ocean wedge on the right (east)
    const oceanX = mapX(maxX - 480);
    svg.push(`<path d="M ${oceanX} 0 L ${W} 0 L ${W} ${H} L ${oceanX + 8} ${H} Z" fill="rgba(20,88,132,0.32)"/>`);
    svg.push(`<text x="${W - 8}" y="${H - 8}" text-anchor="end" font-size="7.5" fill="rgba(140,205,240,0.55)" font-family="system-ui,sans-serif">PACIFIC · 太平洋</text>`);
    svg.push(`<text x="${W * 0.42}" y="${H * 0.5}" text-anchor="middle" font-size="7" fill="rgba(160,205,175,0.35)" font-family="system-ui,sans-serif" transform="rotate(-70 ${W * 0.42} ${H * 0.5})">海岸山脈</text>`);

    // Corridor spine lines (topological East/West)
    const eastOrder = ["hualien", "fengbin", "chenggong", "taitung"];
    const westOrder = ["fenglin", "guangfu", "yuli", "chishang"];
    const drawSpine = (order: string[], color: string) => {
      const pts = order.map((id) => positions[id]).filter(Boolean) as DepotPos[];
      if (pts.length < 2) return;
      svg.push(`<polyline fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" opacity="0.58" points="${pts.map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.z).toFixed(1)}`).join(" ")}"/>`);
    };
    drawSpine(eastOrder, "#7ce0ff");
    drawSpine(westOrder, "#8ef2ac");
    // Legal Coastal Range crossings (dashed)
    const drawCross = (a: string, b: string) => {
      const pa = positions[a], pb = positions[b];
      if (!pa || !pb) return;
      svg.push(`<line x1="${mapX(pa.x).toFixed(1)}" y1="${mapY(pa.z).toFixed(1)}" x2="${mapX(pb.x).toFixed(1)}" y2="${mapY(pb.z).toFixed(1)}" stroke="rgba(245,196,93,0.38)" stroke-width="1.3" stroke-dasharray="3 3"/>`);
    };
    drawCross("guangfu", "fengbin");
    drawCross("yuli", "chenggong");

    // All depot nodes
    for (const [id, p] of Object.entries(positions)) {
      const px = mapX(p.x), py = mapY(p.z);
      svg.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.6" fill="#cfe5f2" opacity="0.65"/>`);
      if (id === c.fromId || id === c.toId) {
        const rightSide = px > W - 68;
        const lx = rightSide ? px - 5 : px + 5;
        const ly = Math.max(12, Math.min(H - 16, py - 4));
        svg.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${rightSide ? "end" : "start"}" font-size="7" fill="#e9f5fc" font-family="system-ui,sans-serif">${id === c.fromId ? c.fromZh : c.toZh}</text>`);
      }
    }

    // Route stops = origin + intermediate + destination
    const stops: { id: string; zh: string; label: string }[] = [];
    if (c.legs && c.legs.length >= 2) {
      stops.push({ id: c.legs[0].fromId, zh: c.fromZh, label: "起" });
      c.legs.forEach((l, i) => {
        stops.push({
          id: l.toId,
          zh: l.toZh,
          label: String(i + 1),
        });
      });
    } else {
      stops.push({ id: c.fromId, zh: c.fromZh, label: "起" });
      stops.push({ id: c.toId, zh: c.toZh, label: "1" });
    }
    const stopPts = stops
      .map((s) => ({ ...s, p: positions[s.id] }))
      .filter((s) => !!s.p) as { id: string; zh: string; label: string; p: DepotPos }[];

    // Deadhead dashed line from current truck pin to origin depot
    const originPos = stopPts[0]?.p;
    if (originPos) {
      const tx = mapX(this.ctx.truckX), ty = mapY(this.ctx.truckZ);
      const ox = mapX(originPos.x), oy = mapY(originPos.z);
      svg.push(`<line x1="${tx.toFixed(1)}" y1="${ty.toFixed(1)}" x2="${ox.toFixed(1)}" y2="${oy.toFixed(1)}" stroke="#5cb8ff" stroke-width="1.8" stroke-dasharray="5 4" opacity="0.95"/>`);
      // Truck pin (red triangle with white stroke)
      svg.push(`<g transform="translate(${tx.toFixed(1)},${ty.toFixed(1)})"><circle r="6.2" fill="rgba(255,91,74,0.22)"/><path d="M0,-5 L4.4,4 L0,2 L-4.4,4 Z" fill="#ff5b4a" stroke="#fff" stroke-width="1"/></g>`);
      const truckRight = tx > W - 60;
      svg.push(`<text x="${(truckRight ? tx - 8 : tx + 7).toFixed(1)}" y="${Math.max(12, Math.min(H - 14, ty + 8)).toFixed(1)}" text-anchor="${truckRight ? "end" : "start"}" font-size="6.8" fill="#ffd3cc" font-family="system-ui,sans-serif">目前位置</text>`);
    }

    // Route polyline connecting stops
    if (stopPts.length >= 2) {
      svg.push(`<polyline fill="none" stroke="#f6c445" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${stopPts.map((s) => `${mapX(s.p.x).toFixed(1)},${mapY(s.p.z).toFixed(1)}`).join(" ")}"/>`);
    }
    // Numbered leg pins (destination pins numbered 1..n; origin has a small 起 badge)
    stopPts.forEach((s, idx) => {
      const px = mapX(s.p.x), py = mapY(s.p.z);
      const isDest = idx === stopPts.length - 1;
      const fill = isDest ? "#26d77a" : idx === 0 ? "#cfe5f2" : "#f6c445";
      const textFill = idx === 0 ? "#0a1720" : "#08161f";
      svg.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${idx === 0 ? 7 : 8}" fill="${fill}" stroke="#0a1720" stroke-width="1.4"/>`);
      svg.push(`<text x="${px.toFixed(1)}" y="${(py + 2.8).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="800" fill="${textFill}" font-family="system-ui,sans-serif">${s.label}</text>`);
      if (idx > 0) {
        const rightSide = px > W - 82;
        const lx = rightSide ? px - 10 : px + 10;
        const ly = Math.max(14, Math.min(H - 16, py + (rightSide ? -6 : 10)));
        svg.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${rightSide ? "end" : "start"}" font-size="7" fill="#fff2c8" font-family="system-ui,sans-serif">第${idx}段 ${s.zh}</text>`);
      }
    });
    if (isTeaser) {
      svg.push(`<rect x="8" y="8" width="96" height="18" rx="4" fill="rgba(20,10,30,0.82)" stroke="rgba(186,150,255,0.6)"/>`);
      svg.push(`<text x="56" y="20" text-anchor="middle" font-size="8" fill="#e4d4ff" font-family="system-ui,sans-serif">🔒 ${c.unlockBadge ?? "高階鎖定"}</text>`);
    }
    svg.push(`</svg>`);
    this.previewSvgEl.innerHTML = svg.join("");

    const dh = this.deadheadKmFor(c);
    const tv = TRAILER_VARIANT_SPECS[c.trailer];
    const stopsLine = stops.length > 2
      ? `停靠 ${stops.length} 站：${stops.map((s, i) => `${i === 0 ? "起點" : i === stops.length - 1 ? "終點" : `第${i}停`} ${s.zh}`).join(" → ")}`
      : `${c.fromZh} → ${c.toZh}`;
    this.previewMetaEl.innerHTML =
      `<div><b>${stopsLine}</b></div>` +
      `<div>空車里程 Deadhead：<b style="color:#8fd6f2">距目前位置 ${dh.toFixed(1)} km</b></div>` +
      `<div>總里程 ${c.distanceKmShown.toFixed(1)} km · ${tv.labelZh} · ⚖ ${c.cargoMassTonnes} t</div>` +
      `<div>預估酬勞 <b style="color:#9bf2c0;font-variant-numeric:tabular-nums">NT$ ${c.estimatedPayNT.toLocaleString()}</b> · NT$ ${c.payPerKmNT}/km</div>` +
      (isTeaser ? `<div style="color:#ffc9bd">🔒 ${c.unlockBadge ?? `需 Lv.${c.requiredLevel}`}（目前 Lv.${this.driverLevel}）</div>` : "");
  }
}
