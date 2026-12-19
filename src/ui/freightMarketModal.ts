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
import { cargoThumbInlineSvg, getCargoThumbCacheStats, warmCargoThumbnails } from "./cargoThumbnails";
import { installScrollClipGuard, type ScrollClipGuard } from "./scrollViewport";

export interface FreightMarketCallbacks {
  onAcceptContract(contractId: string): void;
  onRefreshMarket(): void;
  onClose(): void;
}

export interface JobBoardCorridorPolyline {
  routeCode: string;
  points: { x: number; z: number; y: number }[];
}

export interface JobBoardTerrainGrid {
  minX: number; maxX: number; minZ: number; maxZ: number;
  cols: number; rows: number;
  heights: number[];
}

export interface FreightMarketPlayerContext {
  truckX: number;
  truckZ: number;
  deadheadKmByFrom: Record<string, number>;
  depotPositions?: Record<string, { x: number; z: number; nameEn?: string }>;
  /** Phase 11: real RoadGraph corridor splines for Job Board preview map. */
  corridorPolylines?: JobBoardCorridorPolyline[];
  coastline?: { x: number; z: number }[];
  terrainGrid?: JobBoardTerrainGrid;
  /** Phase 11: exact A* road route polyline between two depots. */
  routePolylineFor?: (fromId: string, toId: string) => { x: number; z: number }[];
  /** Phase 14 WP14.3: player-owned trailers unlocking Cargo Market contracts. */
  ownedTrailerIds?: readonly string[];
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
#fmTable tbody tr.fmTeaserRow{cursor:pointer;background:rgba(255,255,255,.025);opacity:.82}
#fmTable tbody tr.fmTeaserRow:hover{background:rgba(255,255,255,.055)}
#fmTable tbody tr.fmTeaserRow.fmSelected{background:rgba(156,111,228,.16);box-shadow:inset 3px 0 0 #c79bff;opacity:1}
.fmCargoHead{display:flex;align-items:flex-start;gap:7px}
.fmTrailerIcon{flex:0 0 62px;width:62px;height:37px;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;background:rgba(8,20,30,.72);border:1px solid rgba(132,196,228,.28);overflow:hidden}
.fmTrailerIcon svg{width:60px;height:34px;display:block;border-radius:4px}
.fmThumbSvg{width:100%;height:100%;display:block}
.fmThumbSvgLarge{width:126px;height:71px;display:block;border-radius:6px}
#fmPreviewCargo{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:7px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.09);font-size:10.5px;color:#cfe4f2}
#fmPreviewCargo .fmPreviewIcon{flex:0 0 132px;width:132px;height:76px;display:inline-flex;align-items:center;justify-content:center;border-radius:7px;background:rgba(8,20,30,.78);border:1px solid rgba(120,190,230,.32);overflow:hidden}
#fmPreviewCargo .fmPreviewIcon svg{width:128px;height:72px;display:block;border-radius:6px}
#fmPreviewCargo b{color:#ffe29a;font-size:11.5px;display:block;margin-bottom:1px}
#fmTable tbody tr.fmTeaserRow td{padding-top:9px;padding-bottom:9px}
#fmTable tbody tr:last-child td{padding-bottom:14px}
#fmTable tbody tr.fmBottomSpacer td{height:118px;padding:0;border:0;pointer-events:none}
#fmTable td{padding:8px 9px;vertical-align:top}
.fmCargoZh{font-weight:800;font-size:13px;color:#fff}
.fmCargoEn{font-size:10.5px;opacity:.7;margin-top:1px}
.fmModeChip{display:inline-block;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:800;margin-right:4px}
.fmModeChip.freight{background:rgba(235,176,42,.22);border:1px solid rgba(242,196,75,.55);color:#ffe082}
.fmModeChip.quick{background:rgba(66,162,235,.22);border:1px solid rgba(102,192,255,.5);color:#9ee0ff}
.fmModeChip.cargo{background:rgba(88,201,138,.20);border:1px solid rgba(108,228,164,.55);color:#a3f5c8}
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
/* Phase 11: clean bottom scroll padding + subtle fade mask so rows/cards never slice in half */
#fmTableWrap{scroll-padding-bottom:36px;-webkit-mask-image:linear-gradient(to bottom,#000 0%,#000 calc(100% - 5px),rgba(0,0,0,0) 100%);mask-image:linear-gradient(to bottom,#000 0%,#000 calc(100% - 5px),rgba(0,0,0,0) 100%)}
#fmTable tbody tr.fmBottomSpacer td{height:152px}
#fmPreviewPanel{padding-bottom:20px;scroll-padding-bottom:36px;-webkit-mask-image:linear-gradient(to bottom,#000 0%,#000 calc(100% - 14px),rgba(0,0,0,0) 100%);mask-image:linear-gradient(to bottom,#000 0%,#000 calc(100% - 14px),rgba(0,0,0,0) 100%)}
[data-clip-hidden="1"]{visibility:hidden!important}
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

/** Compact 2D vector trailer/cargo silhouette per contract trailer type (row + inspector). */
export function cargoTrailerIconSvg(trailer: TrailerVariant, large = false): string {
  const vb = large ? "0 0 58 38" : "0 0 30 20";
  const cabCol = "#4d9ee0";
  const wheel = "#0f1720";
  const wheelRim = "#9fb6c6";
  const wheels = (xs: number[], y: number, r: number) => xs.map((x) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${wheel}" stroke="${wheelRim}" stroke-width="${large ? 1.3 : 0.9}"/>`).join("");
  let body = "";
  if (trailer === "reefer") {
    body = `
      <rect x="3" y="8" width="21" height="12" rx="2" fill="#dcecf5" stroke="#7fc7ea" stroke-width="1"/>
      <path d="M5 11.5h17M5 15h17" stroke="#8fb3c6" stroke-width="0.9" opacity="0.7"/>
      <path d="M15 10v8M12 12l6 4M18 12l-6 4" stroke="#2f95d0" stroke-width="1.1" opacity="0.85"/>
      <rect x="24" y="10" width="4.5" height="10" rx="1.2" fill="${cabCol}"/>
      ${wheels([8, 18, 26], 20.4, 1.8)}`;
  } else if (trailer === "container") {
    body = `
      <rect x="3" y="6.5" width="22" height="13" rx="1.2" fill="#4c84a8" stroke="#9dd7f4" stroke-width="1"/>
      <path d="M6 7v12M9.5 7v12M13 7v12M16.5 7v12M20 7v12M23 7v12" stroke="#234b66" stroke-width="0.9" opacity="0.75"/>
      <rect x="25.5" y="10.5" width="3.2" height="9" rx="1" fill="${cabCol}"/>
      ${wheels([8, 18, 26.5], 20.4, 1.8)}`;
  } else if (trailer === "flatbed") {
    body = `
      <rect x="2.5" y="14.5" width="25" height="3.2" rx="0.8" fill="#b8904c" stroke="#f0cb7a" stroke-width="0.9"/>
      <path d="M5 14.5L8 8.5h10l3 6" fill="#7c9c5c" stroke="#c8e3a5" stroke-width="0.9"/>
      <path d="M9 8.5v-2M15 8.5v-2" stroke="#d8b06a" stroke-width="1.2"/>
      <rect x="27.5" y="10.5" width="2.4" height="9" rx="1" fill="${cabCol}"/>
      ${wheels([8, 18, 27], 20.4, 1.8)}`;
  } else if (trailer === "tipper") {
    body = `
      <path d="M3.5 9h19l2 8.5h-23z" fill="#b9852f" stroke="#f1c86a" stroke-width="1"/>
      <path d="M6 11h14M7 14h13" stroke="#6e4c17" stroke-width="0.9" opacity="0.7"/>
      <rect x="25.5" y="10" width="3.4" height="9.5" rx="1.1" fill="${cabCol}"/>
      ${wheels([8, 18, 26.5], 20.4, 1.8)}`;
  } else {
    body = `
      <rect x="3" y="9" width="21" height="10" rx="5" fill="#cfdde6" stroke="#9ec2d8" stroke-width="1"/>
      <path d="M8.5 9v10M18.5 9v10" stroke="#7e9aab" stroke-width="1"/>
      <path d="M11 12.5h6" stroke="#5a8299" stroke-width="0.9"/>
      <rect x="25.5" y="10.5" width="3.3" height="9" rx="1.1" fill="${cabCol}"/>
      ${wheels([8, 18, 26.5], 20.4, 1.8)}`;
  }
  return `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${trailer} trailer icon">${body}</svg>`;
}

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
  private readonly previewCargoIconEl: HTMLElement;
  private readonly previewCargoTextEl: HTMLElement;
  private contracts: FreightContract[] = [];
  private activeContractId = "";
  private selectedContractId = "";
  private callbacks: FreightMarketCallbacks | null = null;
  private depotPositions: Record<string, DepotPos> = { ...FALLBACK_DEPOT_POS };
  private ctx: FreightMarketPlayerContext = {
    truckX: 1020, truckZ: 4220, deadheadKmByFrom: {}, depotPositions: FALLBACK_DEPOT_POS,
  };
  private teaserUnlockHint = "";
  private clipGuard: ScrollClipGuard | null = null;

  constructor(parent: HTMLElement, depots: readonly MarketDepotLike[]) {
    // Phase 12 WP12.4: render all 128x72 cargo/trailer thumbnails once at boot & cache.
    warmCargoThumbnails();
    if (typeof window !== "undefined") {
      window.addEventListener("resize", () => { if (this.open) this.fitTableWrapHeight(); });
    }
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
            <button class="fmTabBtn" data-mode="cargo" type="button">🧰 自有拖車 Cargo Market</button>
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
            <option value="iso_tank">🧪 ISO 槽車 Tank</option>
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
            <div id="fmPreviewCargo"><span class="fmPreviewIcon" id="fmPreviewCargoIcon"></span><div id="fmPreviewCargoText">—</div></div>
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
    this.previewCargoIconEl = el.querySelector("#fmPreviewCargoIcon") as HTMLElement;
    this.previewCargoTextEl = el.querySelector("#fmPreviewCargoText") as HTMLElement;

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
    const selectRow = (row: HTMLTableRowElement | null, scroll = false) => {
      if (!row) return;
      const id = row.dataset.contractId ?? row.dataset.teaserId ?? "";
      if (!id) return;
      this.selectedContractId = id;
      this.markSelectedRow();
      this.renderPreview();
      if (scroll) row.scrollIntoView({ block: "nearest" });
    };
    this.tbody.addEventListener("click", (ev) => {
      const target = ev.target as HTMLElement;
      const btn = target.closest(".fmAcceptBtn") as HTMLButtonElement | null;
      const row = target.closest("tr[data-contract-id], tr[data-teaser-id]") as HTMLTableRowElement | null;
      if (btn?.dataset.id && !btn.disabled) {
        selectRow(row, false);
        this.callbacks?.onAcceptContract(btn.dataset.id);
        return;
      }
      if (btn?.disabled) {
        this.teaserUnlockHint = btn.dataset.unlock ?? "";
        selectRow(row, false);
        return;
      }
      selectRow(row, false);
    });
    this.tbody.addEventListener("mouseover", (ev) => {
      const row = (ev.target as HTMLElement).closest("tr[data-contract-id], tr[data-teaser-id]") as HTMLTableRowElement | null;
      selectRow(row, false);
    });
    const wrapEl = el.querySelector("#fmTableWrap") as HTMLElement | null;
    this.clipGuard = installScrollClipGuard(wrapEl, "tr[data-contract-id], tr[data-teaser-id]");
  }

  setCallbacks(cb: FreightMarketCallbacks): void {
    this.callbacks = cb;
  }

  /** Phase 12 WP12.4 QA hook: thumbnails cache stats (128x72 PNG data URLs rendered once). */
  getThumbnailCacheStats(): ReturnType<typeof getCargoThumbCacheStats> {
    return getCargoThumbCacheStats();
  }

  setOpen(open: boolean, filterPatch?: Partial<FreightMarketFilter>): void {
    this.open = open;
    if (filterPatch) {
      this.filter = { ...this.filter, ...filterPatch };
      this.syncFilterControls();
    }
    this.root.style.display = open ? "flex" : "none";
    if (open) {
      const playable = this.contracts
        .filter((c) => !(c.lockedTeaser || c.unlockBadge))
        .sort((a, b) => {
          const la = (a.requiredLevel ?? 1) > this.driverLevel ? 1 : 0;
          const lb = (b.requiredLevel ?? 1) > this.driverLevel ? 1 : 0;
          if (la !== lb) return la - lb;
          return b.estimatedPayNT - a.estimatedPayNT;
        });
      const firstPlayable = playable.find((c) => (c.requiredLevel ?? 1) <= this.driverLevel) ?? playable[0];
      // Always sync the inspector with a visible playable row when opening the board.
      this.selectedContractId = firstPlayable?.id ?? "";
      this.renderRows();
      this.fitTableWrapHeight();
      this.focusSelectedRow();
      this.clipGuard?.update();
    }
  }

  /**
   * Phase 12 WP12.4: size the Job Board scroll viewport to an exact row boundary
   * so at scrollTop=0 no row is sliced through Chinese/English glyphs. The
   * table remains scrollable through every remaining row + 152px bottom spacer.
   */
  private fitTableWrapHeight(): void {
    const wrap = this.root.querySelector("#fmTableWrap") as HTMLElement | null;
    if (!wrap || this.root.style.display === "none") return;
    wrap.style.boxSizing = "border-box";
    wrap.style.height = "";
    const wr = wrap.getBoundingClientRect();
    if (wr.height < 60) return;
    const cs = getComputedStyle(wrap);
    const borderV = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const thead = wrap.querySelector("thead") as HTMLElement | null;
    const headH = thead ? thead.getBoundingClientRect().height : 0;
    const rows = Array.from(this.tbody.querySelectorAll("tr")) as HTMLElement[];
    const top = wr.top;
    const viewBottom = wr.bottom;
    let lastFullBottom = top + borderV + headH;
    let fitted = 0;
    for (const row of rows) {
      const rr = row.getBoundingClientRect();
      if (rr.height < 1) continue;
      if (rr.bottom <= viewBottom - borderV + 0.25) {
        lastFullBottom = rr.bottom;
        fitted++;
      } else {
        break;
      }
    }
    if (fitted === 0) return;
    // End the viewport at the selected row's bottom edge (plus border) so the next
    // row starts exactly outside the clipped content box (zero half-glyph rows).
    const target = Math.ceil(lastFullBottom - top + borderV + 0.02);
    wrap.style.height = `${Math.max(80, target)}px`;
    this.clipGuard?.update();
  }

  /** Scroll the highlighted contract row into the table viewport so inspector and row match. */
  private focusSelectedRow(): void {
    const wrap = this.root.querySelector("#fmTableWrap") as HTMLElement | null;
    if (!wrap) return;
    const row = this.tbody.querySelector("tr.fmSelected") as HTMLTableRowElement | null;
    if (!row) return;
    const wr = wrap.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    const thead = wrap.querySelector("thead");
    const headH = thead ? thead.getBoundingClientRect().height : 0;
    const viewTop = wr.top + headH;
    const viewBottom = wr.bottom;
    if (rr.top < viewTop) {
      wrap.scrollTop -= (viewTop - rr.top) + 4;
    } else if (rr.bottom > viewBottom) {
      wrap.scrollTop += (rr.bottom - viewBottom) + 8;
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
    const rows = this.tbody.querySelectorAll("tr[data-contract-id], tr[data-teaser-id]");
    rows.forEach((r) => {
      const el = r as HTMLElement;
      const id = el.dataset.contractId ?? el.dataset.teaserId ?? "";
      el.classList.toggle("fmSelected", id === this.selectedContractId);
    });
  }

  private renderRows(): void {
    const all = filterAndSortContracts(this.contracts, this.filter);
    const teasers = this.contracts.filter((c) => c.lockedTeaser || c.unlockBadge);
    const rows = all.filter((c) => !(c.lockedTeaser || c.unlockBadge));
    // Phase 8: ALWAYS list unlocked (playable at current driver level) jobs above
    // locked high-level selectable jobs & the pinned Lv.8–15 teaser rows, preserving
    // the user's chosen pay/km/distance/mass order inside each group.
    rows.sort((a, b) => {
      const la = (a.requiredLevel ?? 1) > this.driverLevel ? 1 : 0;
      const lb = (b.requiredLevel ?? 1) > this.driverLevel ? 1 : 0;
      if (la !== lb) return la - lb;
      return 0;
    });
    const allSelectable = [...rows, ...teasers];
    this.countEl.textContent = `${rows.length} / ${this.contracts.length - teasers.length} 筆合約 · 🔒 ${teasers.length} 高階鎖定`;
    if (rows.length === 0 && teasers.length === 0) {
      this.tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;opacity:.7">目前篩選條件無符合貨運合約 — 請調整篩選或點擊刷新市場</td></tr>`;
      return;
    }
    if (!this.selectedContractId || !allSelectable.some((c) => c.id === this.selectedContractId)) {
      this.selectedContractId = rows[0]?.id ?? allSelectable[0]?.id ?? "";
    }

    const html: string[] = [];
    const ownedTrailerIds = new Set(this.ctx.ownedTrailerIds ?? []);
    for (const c of rows) {
      const tv = TRAILER_VARIANT_SPECS[c.trailer];
      const modeChip = c.cargoMarket
        ? `<span class="fmModeChip cargo">自有拖車 CARGO</span>`
        : c.mode === "freight"
          ? `<span class="fmModeChip freight">貨運市場</span>`
          : `<span class="fmModeChip quick">快速任務</span>`;
      const modsHtml = c.modifiers
        .map((m) => {
          const info = MODIFIER_LABELS[m];
          return `<span class="fmModChip" style="background:${info.color}">${info.zh} ${info.en}</span>`;
        })
        .join("");
      const isAct = c.id === this.activeContractId;
      const needsTrailer = !!(c.cargoMarket && c.requiredOwnedTrailerId && !ownedTrailerIds.has(c.requiredOwnedTrailerId));
      const locked = (c.requiredLevel ?? 1) > this.driverLevel || needsTrailer;
      const lockLabel = needsTrailer ? `需自購${c.requiredTrailerLabelZh ?? "拖車"}` : `需 Lv.${c.requiredLevel}`;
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
        <tr class="${isAct ? "activeContract" : ""} ${c.id === this.selectedContractId ? "fmSelected" : ""}" data-contract-id="${c.id}" style="${locked ? "opacity:.7" : ""}">
          <td>
            <div class="fmCargoHead">
              <span class="fmTrailerIcon" title="${tv.labelZh}">${cargoThumbInlineSvg(c.trailer, c.cargoZh, c.cargoEn, tv.labelZh)}</span>
              <div style="min-width:0">
                <div class="fmCargoZh">${modeChip}${c.cargoZh}</div>
                <div class="fmCargoEn">${c.cargoEn}</div>
              </div>
            </div>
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
              ? `<button class="fmAcceptBtn" type="button" disabled title="${lockLabel}">🔒 ${lockLabel}</button>`
              : `<button class="fmAcceptBtn" type="button" data-id="${c.id}">${c.cargoMarket ? "承接自有拖車合約" : "承接任務 Accept"}</button>`}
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
        <tr class="fmTeaserRow ${c.id === this.selectedContractId ? "fmSelected" : ""}" data-teaser-id="${c.id}">
          <td>
            <div class="fmCargoHead">
              <span class="fmTrailerIcon" title="${tv.labelZh}">${cargoThumbInlineSvg(c.trailer, c.cargoZh, c.cargoEn, tv.labelZh)}</span>
              <div style="min-width:0">
                <div class="fmCargoZh"><span class="fmTeaserTag">${c.teaserTagZh ?? "高階專案"}</span>${c.cargoZh}</div>
                <div class="fmCargoEn">${c.cargoEn}</div>
              </div>
            </div>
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
    this.fitTableWrapHeight();
    this.clipGuard?.update();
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
    const previewTv = TRAILER_VARIANT_SPECS[c.trailer];
    this.previewTitleEl.textContent = `${isTeaser ? "🔒" : "🗺"} ${c.cargoZh} · ${c.fromZh} → ${c.toZh}`;
    if (this.previewCargoIconEl) this.previewCargoIconEl.innerHTML = cargoThumbInlineSvg(c.trailer, c.cargoZh, c.cargoEn, previewTv.labelZh, true);
    if (this.previewCargoTextEl) {
      this.previewCargoTextEl.innerHTML =
        `<b>${previewTv.labelZh}</b>${c.cargoEn} · ⚖ ${c.cargoMassTonnes} t` +
        (c.modifiers.length ? ` · ${c.modifiers.map((m) => MODIFIER_LABELS[m].zh).join(" / ")}` : "") +
        (c.cargoMarket && c.requiredTrailerLabelZh ? ` · 🧰 需自有：${c.requiredTrailerLabelZh}` : "");
    }

    const positions = this.depotPositions;
    const allPts = Object.values(positions);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const expand = (px: number, pz: number) => {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    };
    for (const p of allPts) expand(p.x, p.z);
    for (const cp of this.ctx.corridorPolylines ?? []) for (const p of cp.points) expand(p.x, p.z);
    for (const c of this.ctx.coastline ?? []) expand(c.x, c.z);
    if (!Number.isFinite(minX)) { minX = -2200; maxX = 1600; minZ = -4400; maxZ = 4400; }
    // Keep the classic East Taiwan Rift Valley / Pacific preview framing generous & stable.
    minX = Math.min(minX, -2500) - 260;
    maxX = Math.max(maxX, 1320) + 280;
    minZ = Math.max(Math.min(minZ, -4700) - 260, -5000);
    maxZ = Math.min(Math.max(maxZ, 4450) + 260, 4700);
    const W = 280, H = 210, pad = 18;
    // Temporary local map: world X -> screen X (valley on left, coast on right), Z North(+)->top
    const mapX = (wx: number) => pad + ((wx - minX) / (maxX - minX)) * (W - pad * 2);
    const mapY = (wz: number) => pad + ((maxZ - wz) / (maxZ - minZ)) * (H - pad * 2);
    // Phase 12: dense screen-space polyline samples used to keep stop labels >=4 px clear.
    const routeCollisionPx: { x: number; y: number }[] = [];
    const pushCollisionPolyline = (points: readonly { x: number; z: number }[]) => {
      let prev: { x: number; y: number } | null = null;
      for (const p of points) {
        const cur = { x: mapX(p.x), y: mapY(p.z) };
        if (prev) {
          const dx = cur.x - prev.x, dy = cur.y - prev.y;
          const dist = Math.hypot(dx, dy);
          const steps = Math.max(1, Math.ceil(dist / 1.5));
          for (let k = 1; k <= steps; k++) {
            routeCollisionPx.push({ x: prev.x + (dx * k) / steps, y: prev.y + (dy * k) / steps });
          }
        } else {
          routeCollisionPx.push(cur);
        }
        prev = cur;
      }
    };

    const tg = this.ctx.terrainGrid;
    const svg: string[] = [];
    const corridorKinds = new Set((this.ctx.corridorPolylines ?? []).map((p) => p.routeCode));
    svg.push(`<svg id="fmRouteSvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Route preview" data-corridor-count="${corridorKinds.size}" data-has-terrain="${tg ? "1" : "0"}">`);
    svg.push(`<defs><pattern id="fmGrid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="rgba(120,180,210,0.07)" stroke-width="1"/></pattern></defs>`);
    svg.push(`<rect width="${W}" height="${H}" fill="#08161f"/><rect width="${W}" height="${H}" fill="url(#fmGrid)"/>`);

    // Phase 11: subtle hypsometric terrain backdrop from real TerrainField samples (not an empty grid).
    if (tg) {
      let hMin = Infinity, hMax = -Infinity;
      for (const h of tg.heights) { if (h < hMin) hMin = h; if (h > hMax) hMax = h; }
      const spanH = Math.max(1, hMax - hMin);
      const cw = (tg.maxX - tg.minX) / tg.cols;
      const ch = (tg.maxZ - tg.minZ) / tg.rows;
      for (let r = 0; r < tg.rows; r++) {
        for (let c = 0; c < tg.cols; c++) {
          const hv = (tg.heights[r * tg.cols + c] - hMin) / spanH;
          const wx = tg.minX + (c + 0.5) * cw;
          const wz = tg.minZ + (r + 0.5) * ch;
          const x0 = mapX(wx - cw * 0.5), y0 = mapY(wz + ch * 0.5);
          const x1 = mapX(wx + cw * 0.5), y1 = mapY(wz - ch * 0.5);
          const w = Math.max(0.5, x1 - x0), h = Math.max(0.5, y1 - y0);
          if (x1 < 0 || x0 > W || y1 < 0 || y0 > H) continue;
          // Low valley emerald → mid amber foothill → high slate-grey ridge (very subtle opacity)
          let fill: string;
          if (hv < 0.22) fill = `rgba(46,104,92,${(0.12 + hv * 0.28).toFixed(2)})`;
          else if (hv < 0.48) fill = `rgba(86,118,78,${(0.16 + hv * 0.16).toFixed(2)})`;
          else if (hv < 0.74) fill = `rgba(116,109,80,${(0.17 + (hv - 0.48) * 0.16).toFixed(2)})`;
          else fill = `rgba(104,112,122,${(0.18 + (hv - 0.74) * 0.18).toFixed(2)})`;
          svg.push(`<rect class="fmTerrainCell" x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}"/>`);
        }
      }
    }

    // Actual analytical Pacific coastline polygon (from map.coastXAtZ).
    const coast = this.ctx.coastline ?? [];
    if (coast.length >= 2) {
      const ordered = [...coast].sort((a, b) => b.z - a.z);
      const pts: string[] = [];
      for (const p of ordered) pts.push(`${mapX(p.x).toFixed(1)},${mapY(p.z).toFixed(1)}`);
      pts.push(`${W},${mapY(ordered[ordered.length - 1].z).toFixed(1)}`);
      pts.push(`${W},${mapY(ordered[0].z).toFixed(1)}`);
      svg.push(`<polygon data-coastline="1" fill="rgba(18,82,124,0.42)" stroke="rgba(120,200,235,0.30)" stroke-width="0.6" points="${pts.join(" ")}"/>`);
    } else {
      const oceanX = mapX(maxX - 480);
      svg.push(`<path d="M ${oceanX} 0 L ${W} 0 L ${W} ${H} L ${oceanX + 8} ${H} Z" fill="rgba(20,88,132,0.32)"/>`);
    }
    svg.push(`<text x="${W - 8}" y="${H - 8}" text-anchor="end" font-size="7.5" fill="rgba(140,205,240,0.60)" font-family="system-ui,sans-serif">PACIFIC · 太平洋</text>`);
    svg.push(`<text x="${W * 0.36}" y="${H * 0.5}" text-anchor="middle" font-size="7" fill="rgba(180,215,185,0.42)" font-family="system-ui,sans-serif" transform="rotate(-72 ${W * 0.36} ${H * 0.5})">海岸山脈 · COASTAL RANGE</text>`);
    // Subtle Rift Valley floor label
    svg.push(`<text x="${W * 0.70}" y="${H * 0.18}" text-anchor="middle" font-size="6.5" fill="rgba(165,215,180,0.42)" font-family="system-ui,sans-serif">花東縱谷 RIFT VALLEY</text>`);

    // Phase 11: REAL RoadGraph corridor polylines (台11線 / 台9線 / 台11甲 / 台30線)
    const corridorColors: Record<string, string> = {
      "台11線": "#64d3f2",
      "台9線": "#86e6a1",
      "台11甲": "#f2c14e",
      "台30線": "#ff9f63",
    };
    const corridorPolys = this.ctx.corridorPolylines ?? [];
    let corridorDrawn = 0;
    const longestByCode = new Map<string, { x: number; z: number }[]>();
    for (const cp of corridorPolys) {
      if (cp.points.length < 2) continue;
      pushCollisionPolyline(cp.points);
      const ptsStr = cp.points.map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.z).toFixed(1)}`).join(" ");
      const col = corridorColors[cp.routeCode] ?? "#9fd0e0";
      // Dark casing under lay-by line for legibility over terrain cells
      svg.push(`<polyline data-corridor-casing="${cp.routeCode}" fill="none" stroke="rgba(4,12,18,0.72)" stroke-width="3.3" stroke-linejoin="round" stroke-linecap="round" points="${ptsStr}"/>`);
      svg.push(`<polyline data-corridor="${cp.routeCode}" fill="none" stroke="${col}" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" opacity="0.88" points="${ptsStr}"/>`);
      corridorDrawn++;
      const prev = longestByCode.get(cp.routeCode);
      if (!prev || cp.points.length > prev.length) longestByCode.set(cp.routeCode, cp.points);
    }
    // Small bilingual corridor shields (direct <text>, never collide with stop-label plates)
    const labelSpots: Record<string, [number, number]> = {
      "台11線": [0.89, 0.32], "台9線": [0.12, 0.28], "台11甲": [0.48, 0.24], "台30線": [0.48, 0.60],
    };
    for (const [code, pts] of longestByCode) {
      const spot = labelSpots[code] ?? [0.5, 0.5];
      let best = pts[0], bestD = Infinity;
      for (const p of pts) {
        const tx = mapX(p.x), ty = mapY(p.z);
        const d = Math.abs(tx - spot[0] * W) + Math.abs(ty - spot[1] * H);
        if (d < bestD) { bestD = d; best = p; }
      }
      const lx = Math.max(18, Math.min(W - 18, mapX(best.x)));
      const ly = Math.max(12, Math.min(H - 12, mapY(best.z)));
      svg.push(`<text data-corridor-label="${code}" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="6.6" font-weight="800" fill="${corridorColors[code] ?? "#cfe5f2"}" stroke="rgba(4,12,18,0.85)" stroke-width="1.8" paint-order="stroke" font-family="system-ui,sans-serif">${code}</text>`);
    }
    if (corridorDrawn === 0) {
      // Fallback skeletal corridors only if no graph context was supplied.
      const eastOrder = ["hualien", "fengbin", "chenggong", "taitung"];
      const westOrder = ["fenglin", "guangfu", "yuli", "chishang"];
      const drawSpine = (order: string[], color: string) => {
        const pts = order.map((id) => positions[id]).filter(Boolean) as DepotPos[];
        if (pts.length < 2) return;
        svg.push(`<polyline fill="none" stroke="${color}" stroke-width="2.0" stroke-linecap="round" opacity="0.58" points="${pts.map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.z).toFixed(1)}`).join(" ")}"/>`);
      };
      drawSpine(eastOrder, "#7ce0ff");
      drawSpine(westOrder, "#8ef2ac");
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

    // Small depot dots (names are carried by the stop labels below to avoid duplicate collisions)
    for (const p of Object.values(positions)) {
      const px = mapX(p.x), py = mapY(p.z);
      svg.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.4" fill="#cfe5f2" opacity="0.6"/>`);
    }

    // Deadhead dashed line from current truck pin to origin depot
    const originPos = stopPts[0]?.p;
    const truckPx = mapX(this.ctx.truckX), truckPy = mapY(this.ctx.truckZ);
    if (originPos) {
      const ox = mapX(originPos.x), oy = mapY(originPos.z);
      svg.push(`<line x1="${truckPx.toFixed(1)}" y1="${truckPy.toFixed(1)}" x2="${ox.toFixed(1)}" y2="${oy.toFixed(1)}" stroke="#5cb8ff" stroke-width="1.8" stroke-dasharray="5 4" opacity="0.95"/>`);
      // Truck pin (red triangle with white stroke)
      svg.push(`<g transform="translate(${truckPx.toFixed(1)},${truckPy.toFixed(1)})"><circle r="6.2" fill="rgba(255,91,74,0.22)"/><path d="M0,-5 L4.4,4 L0,2 L-4.4,4 Z" fill="#ff5b4a" stroke="#fff" stroke-width="1"/></g>`);
    }

    // Phase 11: real A* road-network route highlight following multi-corridor splines (not straight chords)
    if (stopPts.length >= 2) {
      let highlightPts = 0;
      const legPts: { x: number; z: number }[] = [];
      for (let li = 0; li < stopPts.length - 1; li++) {
        const a = stopPts[li], b = stopPts[li + 1];
        const actual = this.ctx.routePolylineFor?.(a.id, b.id) ?? [];
        if (actual.length >= 2) {
          for (let k = 0; k < actual.length; k++) {
            if (li > 0 && k === 0) continue;
            legPts.push(actual[k]);
          }
        } else {
          if (legPts.length === 0) legPts.push(a.p);
          legPts.push(b.p);
        }
      }
      if (legPts.length >= 2) {
        highlightPts = legPts.length;
        pushCollisionPolyline(legPts);
        const routePointsStr = legPts.map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.z).toFixed(1)}`).join(" ");
        // Soft glow casing + crisp yellow route highlight
        svg.push(`<polyline data-route-casing="1" fill="none" stroke="rgba(8,22,30,0.85)" stroke-width="4.8" stroke-linejoin="round" stroke-linecap="round" points="${routePointsStr}"/>`);
        svg.push(`<polyline data-route-highlight="1" fill="none" stroke="#f6c445" stroke-width="2.7" stroke-linejoin="round" stroke-linecap="round" points="${routePointsStr}"/>`);
      }
      void highlightPts;
    }

    // Numbered leg pins (destination pins numbered 1..n; origin has a small 起 badge)
    const pinRects: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const pinPositions: { px: number; py: number; r: number }[] = [];
    stopPts.forEach((s, idx) => {
      const px = mapX(s.p.x), py = mapY(s.p.z);
      const isDest = idx === stopPts.length - 1;
      const fill = isDest ? "#26d77a" : idx === 0 ? "#cfe5f2" : "#f6c445";
      const textFill = idx === 0 ? "#0a1720" : "#08161f";
      const r = idx === 0 ? 7 : 8;
      svg.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r}" fill="${fill}" stroke="#0a1720" stroke-width="1.4"/>`);
      svg.push(`<text x="${px.toFixed(1)}" y="${(py + 2.8).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="800" fill="${textFill}" font-family="system-ui,sans-serif">${s.label}</text>`);
      pinRects.push({ x0: px - r - 1, y0: py - r - 1, x1: px + r + 1, y1: py + r + 1 });
      pinPositions.push({ px, py, r });
    });
    // Truck pin exclusion
    pinRects.push({ x0: truckPx - 7, y0: truckPy - 6, x1: truckPx + 7, y1: truckPy + 6 });
    pinPositions.push({ px: truckPx, py: truckPy, r: 6.5 });

    // ---- Collision-free SVG label layout (halo/plate + candidate search) ----
    const placedRects = [...pinRects];
    const estTextW = (txt: string, fs: number) => {
      let w = 0;
      for (const ch of txt) {
        if (/[\u2e80-\u9fff\uff00-\uffef]/.test(ch)) w += fs * 1.02;
        else if (ch === " ") w += fs * 0.35;
        else w += fs * 0.57;
      }
      return w + 7;
    };
    const rectOverlapArea = (
      a: { x0: number; y0: number; x1: number; y1: number },
      b: { x0: number; y0: number; x1: number; y1: number },
    ) => {
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      return ox > 0 && oy > 0 ? ox * oy : 0;
    };
    const LABEL_ROUTE_CLEAR_PX = 4.6;
    const countRouteHits = (rect: { x0: number; y0: number; x1: number; y1: number }): number => {
      const x0 = rect.x0 - LABEL_ROUTE_CLEAR_PX, x1 = rect.x1 + LABEL_ROUTE_CLEAR_PX;
      const y0 = rect.y0 - LABEL_ROUTE_CLEAR_PX, y1 = rect.y1 + LABEL_ROUTE_CLEAR_PX;
      let hits = 0;
      for (let i = 0; i < routeCollisionPx.length; i++) {
        const p = routeCollisionPx[i];
        if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) hits++;
      }
      return hits;
    };
    const placeLabel = (text: string, px: number, py: number, fill: string, fs = 6.9, pinR = 8) => {
      const tw = estTextW(text, fs), th = fs + 5.2;
      const baseCandidates: [number, number][] = [
        [px + pinR + 3, py - th / 2],
        [px - pinR - 3 - tw, py - th / 2],
        [px - tw / 2, py - pinR - 3 - th],
        [px - tw / 2, py + pinR + 3],
        [px + pinR * 0.7, py - pinR * 0.7 - th],
        [px + pinR * 0.7, py + pinR * 0.7],
        [px - pinR * 0.7 - tw, py - pinR * 0.7 - th],
        [px - pinR * 0.7 - tw, py + pinR * 0.7],
        [px + pinR + 13, py - th / 2],
        [px - pinR - 13 - tw, py - th / 2],
        [px - tw / 2, py - pinR - 13 - th],
        [px - tw / 2, py + pinR + 13],
      ];
      const evalCandidate = (cx0: number, cy0: number) => {
        const x = Math.max(3, Math.min(W - tw - 3, cx0));
        const y = Math.max(3, Math.min(H - th - 3, cy0));
        const rect = { x0: x, y0: y, x1: x + tw, y1: y + th };
        let score = 0;
        let overlap = 0;
        for (const pr of placedRects) overlap += rectOverlapArea(rect, pr);
        score += overlap * 8;
        let pinPenalty = 0;
        for (const pp of pinPositions) {
          const dx = Math.max(rect.x0 - pp.px, 0, pp.px - rect.x1);
          const dy = Math.max(rect.y0 - pp.py, 0, pp.py - rect.y1);
          if (Math.hypot(dx, dy) < pp.r + 1.2) pinPenalty += 90;
        }
        score += pinPenalty;
        const routeHits = countRouteHits(rect);
        score += routeHits * 4000;
        // Mild preference for staying inside the preview frame away from edges
        score += (x <= 3.5 ? 20 : 0) + (x + tw >= W - 3.5 ? 20 : 0);
        score += Math.hypot(x - cx0, y - cy0) * 0.02;
        return { x, y, score, hard: overlap > 0.01 || routeHits > 0 || pinPenalty > 0 };
      };
      let best: { x: number; y: number; score: number; hard: boolean } | null = null;
      for (const [cx0, cy0] of baseCandidates) {
        const cand = evalCandidate(cx0, cy0);
        if (!best || cand.score < best.score) best = cand;
      }
      // If every anchor candidate still touches a polyline/pin, search a 4px grid for a fully clear plate.
      if (!best || best.hard) {
        for (let gy = 3; gy <= H - th - 3; gy += 4) {
          for (let gx = 3; gx <= W - tw - 3; gx += 4) {
            const cand = evalCandidate(gx, gy);
            if (!best || cand.score < best.score) best = cand;
            if (!cand.hard && Math.hypot(gx - px, gy - py) < 34) best = cand;
          }
        }
      }
      const bx = best?.x ?? px + pinR + 3;
      const by = best?.y ?? Math.max(3, Math.min(H - th - 3, py - th / 2));
      placedRects.push({ x0: bx, y0: by, x1: bx + tw, y1: by + th });
      svg.push(`<g data-route-clear="4"><rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${tw.toFixed(1)}" height="${th.toFixed(1)}" rx="2.6" fill="rgba(6,16,26,0.86)" stroke="rgba(125,190,220,0.28)" stroke-width="0.6"/><text x="${(bx + 3.5).toFixed(1)}" y="${(by + th - 2.9).toFixed(1)}" font-size="${fs}" fill="${fill}" font-family="system-ui,sans-serif">${text}</text></g>`);
    };

    if (originPos) placeLabel("目前位置", truckPx, truckPy, "#ffd3cc", 6.8, 6.8);
    stopPts.forEach((s, idx) => {
      const px = mapX(s.p.x), py = mapY(s.p.z);
      const isDest = idx === stopPts.length - 1;
      const text = idx === 0 ? `起點 ${s.zh}` : `第${idx}段 ${s.zh}`;
      placeLabel(text, px, py, isDest ? "#b8ffd6" : "#fff2c8", 6.9, idx === 0 ? 7 : 8);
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
