import{M as vt,g as pe,S as be,a as St,O as xe,b as ve,T as Dt,v as ye,k as we}from"./profile-Nl2E1lnx.js";import{E as ht,G as ut,C as he,a as Ct,g as Mt,b as Vt,c as Ft,d as Se,e as Te}from"./garage-RxvKxy8T.js";import{t as zt,s as It,R as Xt,b as Kt,F as _t,a as Ut,M as ft,g as ue,c as ke,p as $e}from"./fleet-CHirNDYv.js";import{w as Ce,e as Me,r as Le,f as Pe}from"./coords-D40hr2HO.js";import{T as ct}from"./trailerVariants-DG3BJsY0.js";import{D as Be}from"./sim-BmI7vzgk.js";import{D as Ee,f as Re,g as Ae,r as Ne}from"./fleetTrend-DxGirRUR.js";import{warmCargoThumbnails as De,getCargoThumbCacheStats as Fe,cargoThumbInlineSvg as Ht}from"./cargoThumbnails-CJj3g1oo.js";import{A as Yt,g as xt,T as ze,t as Ie,a as He,b as Ge,p as Oe,D as Jt,M as Qt,H as Ze,d as qe,c as We,e as je}from"./phase6-FeoWuf9L.js";import{a7 as Ve,S as Xe,C as Ke,a8 as _e,F as Ue,V as ot,H as te,h as H,D as ee,$ as qt,w as U,r as Ye,a9 as Je,a as Tt,J as Qe,b as mt,E as ae,y as Z,M as et,Q as ta}from"./index-DOXCEsEs.js";import"./steeringCurve-cbJzW5QI.js";import"./weatherStates-CL0oAsjt.js";function ea($,t,e,a=1){const n=[];let r=0;for(let o=0;o<$.length;o++){const i=$[o];if(i.bottom-i.top<=0||!(i.bottom>t+a&&i.top<e-a))continue;const c=i.top<t-a,d=i.bottom>e+a;c||d?n.push(o):r++}return{hidden:n,visible:r}}function Wt($,t){if(!$)return{update:()=>({hidden:[],visible:0}),destroy:()=>{}};const e=()=>{const r=$.getBoundingClientRect(),o=Array.from($.querySelectorAll(t)),i=o.map(p=>{const v=p.getBoundingClientRect();return{top:v.top,bottom:v.bottom}}),s=ea(i,r.top,r.bottom,1),l=r.height,c=new Set(s.hidden.filter(p=>i[p].bottom-i[p].top<=Math.max(40,l-8))),d=r.height>20&&r.width>20;return o.forEach((p,v)=>{d&&c.has(v)?p.setAttribute("data-clip-hidden","1"):p.removeAttribute("data-clip-hidden")}),{hidden:[...c],visible:s.visible}};let a=0;const n=()=>{a||(a=requestAnimationFrame(()=>{a=0,e()}))};return $.addEventListener("scroll",n,{passive:!0}),window.addEventListener("resize",n,{passive:!0}),requestAnimationFrame(e),{update:e,destroy:()=>{a&&cancelAnimationFrame(a),$.removeEventListener("scroll",n),window.removeEventListener("resize",n),$.querySelectorAll(t).forEach(r=>r.removeAttribute("data-clip-hidden"))}}}const aa=`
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
`,Gt={hualien:{x:1020,z:4220,nameEn:"Hualien Port"},fengbin:{x:1260,z:1650,nameEn:"Fengbin"},chenggong:{x:1410,z:-2060,nameEn:"Chenggong Harbour"},taitung:{x:960,z:-4180,nameEn:"Fugang / Taitung"},fenglin:{x:-1980,z:2920,nameEn:"Fenglin"},guangfu:{x:-2020,z:1580,nameEn:"Guangfu"},yuli:{x:-2060,z:-1020,nameEn:"Yuli"},chishang:{x:-1920,z:-2520,nameEn:"Chishang"}};class ia{constructor(t,e){this.filter={...Ee},this.open=!1,this.contracts=[],this.activeContractId="",this.selectedContractId="",this.callbacks=null,this.depotPositions={...Gt},this.ctx={truckX:1020,truckZ:4220,deadheadKmByFrom:{},depotPositions:Gt},this.teaserUnlockHint="",this.clipGuard=null,this.driverLevel=99,De(),typeof window<"u"&&window.addEventListener("resize",()=>{this.open&&this.fitTableWrapHeight()});const a=document.createElement("div");a.id="freightMarketModal";const n=e.map(i=>`<option value="${i.id}">${i.nameZh} (${i.nameEn})</option>`).join("");a.innerHTML=`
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
            ${n}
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
    `,t.appendChild(a),this.root=a,this.tbody=a.querySelector("#fmTbody"),this.countEl=a.querySelector("#fmCountPill"),this.originSel=a.querySelector("#fmOriginSel"),this.trailerSel=a.querySelector("#fmTrailerSel"),this.sortSel=a.querySelector("#fmSortSel"),this.modeBtns=a.querySelectorAll(".fmTabBtn"),this.previewTitleEl=a.querySelector("#fmPreviewTitle"),this.previewMetaEl=a.querySelector("#fmPreviewMeta"),this.previewSvgEl=a.querySelector("#fmPreviewSvg"),this.previewCargoIconEl=a.querySelector("#fmPreviewCargoIcon"),this.previewCargoTextEl=a.querySelector("#fmPreviewCargoText"),this.modeBtns.forEach(i=>{i.addEventListener("click",()=>{this.filter.mode=i.dataset.mode??"all",this.syncFilterControls(),this.renderRows()})}),this.originSel.addEventListener("change",()=>{this.filter.originId=this.originSel.value,this.renderRows()}),this.trailerSel.addEventListener("change",()=>{this.filter.trailer=this.trailerSel.value,this.renderRows()}),this.sortSel.addEventListener("change",()=>{this.filter.sortBy=this.sortSel.value,this.renderRows()}),a.querySelector("#fmRefreshBtn").addEventListener("click",()=>{this.callbacks?.onRefreshMarket()}),a.querySelector("#fmCloseBtn").addEventListener("click",()=>{this.callbacks?.onClose()});const r=(i,s=!1)=>{if(!i)return;const l=i.dataset.contractId??i.dataset.teaserId??"";l&&(this.selectedContractId=l,this.markSelectedRow(),this.renderPreview(),s&&i.scrollIntoView({block:"nearest"}))};this.tbody.addEventListener("click",i=>{const s=i.target,l=s.closest(".fmAcceptBtn"),c=s.closest("tr[data-contract-id], tr[data-teaser-id]");if(l?.dataset.id&&!l.disabled){r(c,!1),this.callbacks?.onAcceptContract(l.dataset.id);return}if(l?.disabled){this.teaserUnlockHint=l.dataset.unlock??"",r(c,!1);return}r(c,!1)}),this.tbody.addEventListener("mouseover",i=>{const s=i.target.closest("tr[data-contract-id], tr[data-teaser-id]");r(s,!1)});const o=a.querySelector("#fmTableWrap");this.clipGuard=Wt(o,"tr[data-contract-id], tr[data-teaser-id]")}setCallbacks(t){this.callbacks=t}getThumbnailCacheStats(){return Fe()}setOpen(t,e){if(this.open=t,e&&(this.filter={...this.filter,...e},this.syncFilterControls()),this.root.style.display=t?"flex":"none",t){const a=this.contracts.filter(r=>!(r.lockedTeaser||r.unlockBadge)).sort((r,o)=>{const i=(r.requiredLevel??1)>this.driverLevel?1:0,s=(o.requiredLevel??1)>this.driverLevel?1:0;return i!==s?i-s:o.estimatedPayNT-r.estimatedPayNT}),n=a.find(r=>(r.requiredLevel??1)<=this.driverLevel)??a[0];this.selectedContractId=n?.id??"",this.renderRows(),this.fitTableWrapHeight(),this.focusSelectedRow(),this.clipGuard?.update()}}fitTableWrapHeight(){const t=this.root.querySelector("#fmTableWrap");if(!t||this.root.style.display==="none")return;t.style.boxSizing="border-box",t.style.height="";const e=t.getBoundingClientRect();if(e.height<60)return;const a=getComputedStyle(t),n=(parseFloat(a.borderTopWidth)||0)+(parseFloat(a.borderBottomWidth)||0),r=t.querySelector("thead"),o=r?r.getBoundingClientRect().height:0,i=Array.from(this.tbody.querySelectorAll("tr")),s=e.top,l=e.bottom;let c=s+n+o,d=0;for(const v of i){const B=v.getBoundingClientRect();if(!(B.height<1))if(B.bottom<=l-n+.25)c=B.bottom,d++;else break}if(d===0)return;const p=Math.ceil(c-s+n+.02);t.style.height=`${Math.max(80,p)}px`,this.clipGuard?.update()}focusSelectedRow(){const t=this.root.querySelector("#fmTableWrap");if(!t)return;const e=this.tbody.querySelector("tr.fmSelected");if(!e)return;const a=t.getBoundingClientRect(),n=e.getBoundingClientRect(),r=t.querySelector("thead"),o=r?r.getBoundingClientRect().height:0,i=a.top+o,s=a.bottom;n.top<i?t.scrollTop-=i-n.top+4:n.bottom>s&&(t.scrollTop+=n.bottom-s+8)}setPlayerContext(t){this.ctx={...this.ctx,...t},this.depotPositions={...Gt,...t.depotPositions??this.ctx.depotPositions??{}},this.open&&this.renderRows()}setContracts(t,e,a=99,n){this.driverLevel=a,this.contracts=[...t],this.activeContractId=e,n&&this.setPlayerContext(n),this.open&&this.renderRows()}syncFilterControls(){this.modeBtns.forEach(t=>{t.classList.toggle("active",t.dataset.mode===this.filter.mode)}),this.originSel.value=this.filter.originId,this.trailerSel.value=this.filter.trailer,this.sortSel.value=this.filter.sortBy}deadheadKmFor(t){const e=this.ctx.deadheadKmByFrom?.[t.fromId];return typeof e=="number"&&Number.isFinite(e)?Math.max(0,e):0}markSelectedRow(){this.tbody.querySelectorAll("tr[data-contract-id], tr[data-teaser-id]").forEach(e=>{const a=e,n=a.dataset.contractId??a.dataset.teaserId??"";a.classList.toggle("fmSelected",n===this.selectedContractId)})}renderRows(){const t=Re(this.contracts,this.filter),e=this.contracts.filter(i=>i.lockedTeaser||i.unlockBadge),a=t.filter(i=>!(i.lockedTeaser||i.unlockBadge));a.sort((i,s)=>{const l=(i.requiredLevel??1)>this.driverLevel?1:0,c=(s.requiredLevel??1)>this.driverLevel?1:0;return l!==c?l-c:0});const n=[...a,...e];if(this.countEl.textContent=`${a.length} / ${this.contracts.length-e.length} 筆合約 · 🔒 ${e.length} 高階鎖定`,a.length===0&&e.length===0){this.tbody.innerHTML='<tr><td colspan="6" style="text-align:center;padding:24px;opacity:.7">目前篩選條件無符合貨運合約 — 請調整篩選或點擊刷新市場</td></tr>';return}(!this.selectedContractId||!n.some(i=>i.id===this.selectedContractId))&&(this.selectedContractId=a[0]?.id??n[0]?.id??"");const r=[],o=new Set(this.ctx.ownedTrailerIds??[]);for(const i of a){const s=ct[i.trailer],l=i.cargoMarket?'<span class="fmModeChip cargo">自有拖車 CARGO</span>':i.mode==="freight"?'<span class="fmModeChip freight">貨運市場</span>':'<span class="fmModeChip quick">快速任務</span>',c=i.modifiers.map(N=>{const G=vt[N];return`<span class="fmModChip" style="background:${G.color}">${G.zh} ${G.en}</span>`}).join(""),d=i.id===this.activeContractId,p=!!(i.cargoMarket&&i.requiredOwnedTrailerId&&!o.has(i.requiredOwnedTrailerId)),v=(i.requiredLevel??1)>this.driverLevel||p,B=p?`需自購${i.requiredTrailerLabelZh??"拖車"}`:`需 Lv.${i.requiredLevel}`,u=this.deadheadKmFor(i),x=`<div class="fmDeadhead ${u<.05?"zero":""}">📍 距目前位置 ${u.toFixed(1)} km${u<.05?"（已在出發站）":""}</div>`,y=[];if(i.legs&&i.legs.length>=2){y.push({name:i.legs[0].fromZh,kind:"origin"});for(let N=0;N<i.legs.length-1;N++)y.push({name:i.legs[N].toZh,kind:"mid"});y.push({name:i.legs[i.legs.length-1].toZh,kind:"dest"})}else y.push({name:i.fromZh,kind:"origin"}),y.push({name:i.toZh,kind:"dest"});const b=`<div class="fmStops" title="${y.map(N=>N.name).join(" → ")}">`+y.map((N,G)=>{const q=G===0?"起點":G===y.length-1?"終點":`第${G}停`,w=(N.kind==="mid","fmStopChip");return`${G>0?'<span class="fmStopArrow">→</span>':""}<span class="${w}"><b>${q}</b> ${N.name}</span>`}).join("")+(i.legs&&i.legs.length>=2?`<span class="fmModeChip quick" style="margin-left:2px">${i.legs.length} 段</span>`:"")+"</div>",g=i.deadlineSec?`<div style="font-size:11px;margin-top:2px">${i.express?"⚡ 特急限時":"⏱ 時限"} ${Math.floor(i.deadlineSec/60)}:${String(i.deadlineSec%60).padStart(2,"0")}</div>`:"";r.push(`
        <tr class="${d?"activeContract":""} ${i.id===this.selectedContractId?"fmSelected":""}" data-contract-id="${i.id}" style="${v?"opacity:.7":""}">
          <td>
            <div class="fmCargoHead">
              <span class="fmTrailerIcon" title="${s.labelZh}">${Ht(i.trailer,i.cargoZh,i.cargoEn,s.labelZh)}</span>
              <div style="min-width:0">
                <div class="fmCargoZh">${l}${i.cargoZh}</div>
                <div class="fmCargoEn">${i.cargoEn}</div>
              </div>
            </div>
            ${c?`<div>${c}</div>`:""}
            ${b}${g}
          </td>
          <td>
            <div class="fmRouteCol">${i.fromZh} → ${i.toZh}</div>
            ${x}
          </td>
          <td style="font-variant-numeric:tabular-nums">${i.distanceKmShown.toFixed(1)} km</td>
          <td>
            <span class="fmTrailerChip">${s.labelZh}</span>
            <div style="font-size:11px;opacity:.82;margin-top:2px">⚖ ${i.cargoMassTonnes} t</div>
          </td>
          <td>
            <div class="fmPayCell">NT$ ${i.estimatedPayNT.toLocaleString()}</div>
            <div class="fmXpSub">NT$ ${i.payPerKmNT}/km · +${i.baseXp} XP</div>
          </td>
          <td>
            ${v?`<button class="fmAcceptBtn" type="button" disabled title="${B}">🔒 ${B}</button>`:`<button class="fmAcceptBtn" type="button" data-id="${i.id}">${i.cargoMarket?"承接自有拖車合約":"承接任務 Accept"}</button>`}
          </td>
        </tr>
      `)}for(const i of e){const s=ct[i.trailer],l=(i.requiredLevel??1)<=this.driverLevel,c=i.modifiers.map(d=>{const p=vt[d];return`<span class="fmModChip" style="background:${p.color}">${p.zh} ${p.en}</span>`}).join("");r.push(`
        <tr class="fmTeaserRow ${i.id===this.selectedContractId?"fmSelected":""}" data-teaser-id="${i.id}">
          <td>
            <div class="fmCargoHead">
              <span class="fmTrailerIcon" title="${s.labelZh}">${Ht(i.trailer,i.cargoZh,i.cargoEn,s.labelZh)}</span>
              <div style="min-width:0">
                <div class="fmCargoZh"><span class="fmTeaserTag">${i.teaserTagZh??"高階專案"}</span>${i.cargoZh}</div>
                <div class="fmCargoEn">${i.cargoEn}</div>
              </div>
            </div>
            <div>${c}</div>
          </td>
          <td><div class="fmRouteCol">${i.fromZh} → ${i.toZh}</div>
            <div class="fmDeadhead">🔒 高階專案合約 · ${i.legs?`${i.legs.length} 段`:"高報酬長途"}</div>
          </td>
          <td style="font-variant-numeric:tabular-nums">${i.distanceKmShown.toFixed(1)} km</td>
          <td><span class="fmTrailerChip">${s.labelZh}</span><div style="font-size:11px;opacity:.82;margin-top:2px">⚖ ${i.cargoMassTonnes} t</div></td>
          <td><div class="fmPayCell" style="opacity:.9">NT$ ${i.estimatedPayNT.toLocaleString()}</div>
            <div class="fmXpSub">+${i.baseXp} XP</div></td>
          <td>
            <button class="fmAcceptBtn locked" type="button" disabled data-unlock="${i.unlockBadge??`需 Lv.${i.requiredLevel}`}">🔒 尚未解鎖</button>
            <div class="fmUnlockBadge">${l?"已達等級 · 重新刷新解鎖":i.unlockBadge??`需 Lv.${i.requiredLevel}`}</div>
          </td>
        </tr>
      `)}r.push('<tr class="fmBottomSpacer"><td colspan="6"></td></tr>'),this.tbody.innerHTML=r.join(""),this.renderPreview(),this.fitTableWrapHeight(),this.clipGuard?.update()}renderPreview(){const t=this.contracts.find(m=>m.id===this.selectedContractId)??this.contracts.find(m=>m.id===this.activeContractId)??this.contracts.find(m=>!(m.lockedTeaser||m.unlockBadge));if(!t){this.previewSvgEl.innerHTML='<svg id="fmRouteSvg" viewBox="0 0 280 210" role="img" aria-label="Route preview"><rect width="280" height="210" fill="#08161f"/></svg>';return}const e=!!(t.lockedTeaser||t.unlockBadge),a=ct[t.trailer];this.previewTitleEl.textContent=`${e?"🔒":"🗺"} ${t.cargoZh} · ${t.fromZh} → ${t.toZh}`,this.previewCargoIconEl&&(this.previewCargoIconEl.innerHTML=Ht(t.trailer,t.cargoZh,t.cargoEn,a.labelZh,!0)),this.previewCargoTextEl&&(this.previewCargoTextEl.innerHTML=`<b>${a.labelZh}</b>${t.cargoEn} · ⚖ ${t.cargoMassTonnes} t`+(t.modifiers.length?` · ${t.modifiers.map(m=>vt[m].zh).join(" / ")}`:"")+(t.cargoMarket&&t.requiredTrailerLabelZh?` · 🧰 需自有：${t.requiredTrailerLabelZh}`:""));const n=this.depotPositions,r=Object.values(n);let o=1/0,i=-1/0,s=1/0,l=-1/0;const c=(m,h)=>{m<o&&(o=m),m>i&&(i=m),h<s&&(s=h),h>l&&(l=h)};for(const m of r)c(m.x,m.z);for(const m of this.ctx.corridorPolylines??[])for(const h of m.points)c(h.x,h.z);for(const m of this.ctx.coastline??[])c(m.x,m.z);Number.isFinite(o)||(o=-2200,i=1600,s=-4400,l=4400),o=Math.min(o,-2500)-260,i=Math.max(i,1320)+280,s=Math.max(Math.min(s,-4700)-260,-5e3),l=Math.min(Math.max(l,4450)+260,4700);const d=280,p=210,v=18,B=m=>v+(m-o)/(i-o)*(d-v*2),u=m=>v+(l-m)/(l-s)*(p-v*2),x=[],y=m=>{let h=null;for(const S of m){const k={x:B(S.x),y:u(S.z)};if(h){const A=k.x-h.x,C=k.y-h.y,E=Math.hypot(A,C),P=Math.max(1,Math.ceil(E/1.5));for(let K=1;K<=P;K++)x.push({x:h.x+A*K/P,y:h.y+C*K/P})}else x.push(k);h=k}},b=this.ctx.terrainGrid,g=[],N=new Set((this.ctx.corridorPolylines??[]).map(m=>m.routeCode));if(g.push(`<svg id="fmRouteSvg" viewBox="0 0 ${d} ${p}" role="img" aria-label="Route preview" data-corridor-count="${N.size}" data-has-terrain="${b?"1":"0"}">`),g.push('<defs><pattern id="fmGrid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="rgba(120,180,210,0.07)" stroke-width="1"/></pattern></defs>'),g.push(`<rect width="${d}" height="${p}" fill="#08161f"/><rect width="${d}" height="${p}" fill="url(#fmGrid)"/>`),b){let m=1/0,h=-1/0;for(const C of b.heights)C<m&&(m=C),C>h&&(h=C);const S=Math.max(1,h-m),k=(b.maxX-b.minX)/b.cols,A=(b.maxZ-b.minZ)/b.rows;for(let C=0;C<b.rows;C++)for(let E=0;E<b.cols;E++){const P=(b.heights[C*b.cols+E]-m)/S,K=b.minX+(E+.5)*k,tt=b.minZ+(C+.5)*A,W=B(K-k*.5),at=u(tt+A*.5),it=B(K+k*.5),_=u(tt-A*.5),Y=Math.max(.5,it-W),j=Math.max(.5,_-at);if(it<0||W>d||_<0||at>p)continue;let J;P<.22?J=`rgba(46,104,92,${(.12+P*.28).toFixed(2)})`:P<.48?J=`rgba(86,118,78,${(.16+P*.16).toFixed(2)})`:P<.74?J=`rgba(116,109,80,${(.17+(P-.48)*.16).toFixed(2)})`:J=`rgba(104,112,122,${(.18+(P-.74)*.18).toFixed(2)})`,g.push(`<rect class="fmTerrainCell" x="${W.toFixed(1)}" y="${at.toFixed(1)}" width="${Y.toFixed(1)}" height="${j.toFixed(1)}" fill="${J}"/>`)}}const G=this.ctx.coastline??[];if(G.length>=2){const m=[...G].sort((S,k)=>k.z-S.z),h=[];for(const S of m)h.push(`${B(S.x).toFixed(1)},${u(S.z).toFixed(1)}`);h.push(`${d},${u(m[m.length-1].z).toFixed(1)}`),h.push(`${d},${u(m[0].z).toFixed(1)}`),g.push(`<polygon data-coastline="1" fill="rgba(18,82,124,0.42)" stroke="rgba(120,200,235,0.30)" stroke-width="0.6" points="${h.join(" ")}"/>`)}else{const m=B(i-480);g.push(`<path d="M ${m} 0 L ${d} 0 L ${d} ${p} L ${m+8} ${p} Z" fill="rgba(20,88,132,0.32)"/>`)}g.push(`<text x="${d-8}" y="${p-8}" text-anchor="end" font-size="7.5" fill="rgba(140,205,240,0.60)" font-family="system-ui,sans-serif">PACIFIC · 太平洋</text>`),g.push(`<text x="${d*.36}" y="${p*.5}" text-anchor="middle" font-size="7" fill="rgba(180,215,185,0.42)" font-family="system-ui,sans-serif" transform="rotate(-72 ${d*.36} ${p*.5})">海岸山脈 · COASTAL RANGE</text>`),g.push(`<text x="${d*.7}" y="${p*.18}" text-anchor="middle" font-size="6.5" fill="rgba(165,215,180,0.42)" font-family="system-ui,sans-serif">花東縱谷 RIFT VALLEY</text>`);const q={台11線:"#64d3f2",台9線:"#86e6a1",台11甲:"#f2c14e",台30線:"#ff9f63"},w=this.ctx.corridorPolylines??[];let f=0;const M=new Map;for(const m of w){if(m.points.length<2)continue;y(m.points);const h=m.points.map(A=>`${B(A.x).toFixed(1)},${u(A.z).toFixed(1)}`).join(" "),S=q[m.routeCode]??"#9fd0e0";g.push(`<polyline data-corridor-casing="${m.routeCode}" fill="none" stroke="rgba(4,12,18,0.72)" stroke-width="3.3" stroke-linejoin="round" stroke-linecap="round" points="${h}"/>`),g.push(`<polyline data-corridor="${m.routeCode}" fill="none" stroke="${S}" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" opacity="0.88" points="${h}"/>`),f++;const k=M.get(m.routeCode);(!k||m.points.length>k.length)&&M.set(m.routeCode,m.points)}const D={台11線:[.89,.32],台9線:[.12,.28],台11甲:[.48,.24],台30線:[.48,.6]};for(const[m,h]of M){const S=D[m]??[.5,.5];let k=h[0],A=1/0;for(const P of h){const K=B(P.x),tt=u(P.z),W=Math.abs(K-S[0]*d)+Math.abs(tt-S[1]*p);W<A&&(A=W,k=P)}const C=Math.max(18,Math.min(d-18,B(k.x))),E=Math.max(12,Math.min(p-12,u(k.z)));g.push(`<text data-corridor-label="${m}" x="${C.toFixed(1)}" y="${E.toFixed(1)}" text-anchor="middle" font-size="6.6" font-weight="800" fill="${q[m]??"#cfe5f2"}" stroke="rgba(4,12,18,0.85)" stroke-width="1.8" paint-order="stroke" font-family="system-ui,sans-serif">${m}</text>`)}if(f===0){const m=["hualien","fengbin","chenggong","taitung"],h=["fenglin","guangfu","yuli","chishang"],S=(k,A)=>{const C=k.map(E=>n[E]).filter(Boolean);C.length<2||g.push(`<polyline fill="none" stroke="${A}" stroke-width="2.0" stroke-linecap="round" opacity="0.58" points="${C.map(E=>`${B(E.x).toFixed(1)},${u(E.z).toFixed(1)}`).join(" ")}"/>`)};S(m,"#7ce0ff"),S(h,"#8ef2ac")}const R=[];t.legs&&t.legs.length>=2?(R.push({id:t.legs[0].fromId,zh:t.fromZh,label:"起"}),t.legs.forEach((m,h)=>{R.push({id:m.toId,zh:m.toZh,label:String(h+1)})})):(R.push({id:t.fromId,zh:t.fromZh,label:"起"}),R.push({id:t.toId,zh:t.toZh,label:"1"}));const T=R.map(m=>({...m,p:n[m.id]})).filter(m=>!!m.p);for(const m of Object.values(n)){const h=B(m.x),S=u(m.z);g.push(`<circle cx="${h.toFixed(1)}" cy="${S.toFixed(1)}" r="2.4" fill="#cfe5f2" opacity="0.6"/>`)}const F=T[0]?.p,I=B(this.ctx.truckX),z=u(this.ctx.truckZ);if(F){const m=B(F.x),h=u(F.z);g.push(`<line x1="${I.toFixed(1)}" y1="${z.toFixed(1)}" x2="${m.toFixed(1)}" y2="${h.toFixed(1)}" stroke="#5cb8ff" stroke-width="1.8" stroke-dasharray="5 4" opacity="0.95"/>`),g.push(`<g transform="translate(${I.toFixed(1)},${z.toFixed(1)})"><circle r="6.2" fill="rgba(255,91,74,0.22)"/><path d="M0,-5 L4.4,4 L0,2 L-4.4,4 Z" fill="#ff5b4a" stroke="#fff" stroke-width="1"/></g>`)}if(T.length>=2){const m=[];for(let h=0;h<T.length-1;h++){const S=T[h],k=T[h+1],A=this.ctx.routePolylineFor?.(S.id,k.id)??[];if(A.length>=2)for(let C=0;C<A.length;C++)h>0&&C===0||m.push(A[C]);else m.length===0&&m.push(S.p),m.push(k.p)}if(m.length>=2){m.length,y(m);const h=m.map(S=>`${B(S.x).toFixed(1)},${u(S.z).toFixed(1)}`).join(" ");g.push(`<polyline data-route-casing="1" fill="none" stroke="rgba(8,22,30,0.85)" stroke-width="4.8" stroke-linejoin="round" stroke-linecap="round" points="${h}"/>`),g.push(`<polyline data-route-highlight="1" fill="none" stroke="#f6c445" stroke-width="2.7" stroke-linejoin="round" stroke-linecap="round" points="${h}"/>`)}}const O=[],V=[];T.forEach((m,h)=>{const S=B(m.p.x),k=u(m.p.z),C=h===T.length-1?"#26d77a":h===0?"#cfe5f2":"#f6c445",E=h===0?"#0a1720":"#08161f",P=h===0?7:8;g.push(`<circle cx="${S.toFixed(1)}" cy="${k.toFixed(1)}" r="${P}" fill="${C}" stroke="#0a1720" stroke-width="1.4"/>`),g.push(`<text x="${S.toFixed(1)}" y="${(k+2.8).toFixed(1)}" text-anchor="middle" font-size="8" font-weight="800" fill="${E}" font-family="system-ui,sans-serif">${m.label}</text>`),O.push({x0:S-P-1,y0:k-P-1,x1:S+P+1,y1:k+P+1}),V.push({px:S,py:k,r:P})}),O.push({x0:I-7,y0:z-6,x1:I+7,y1:z+6}),V.push({px:I,py:z,r:6.5});const X=[...O],nt=(m,h)=>{let S=0;for(const k of m)/[\u2e80-\u9fff\uff00-\uffef]/.test(k)?S+=h*1.02:k===" "?S+=h*.35:S+=h*.57;return S+7},yt=(m,h)=>{const S=Math.min(m.x1,h.x1)-Math.max(m.x0,h.x0),k=Math.min(m.y1,h.y1)-Math.max(m.y0,h.y0);return S>0&&k>0?S*k:0},rt=4.6,gt=m=>{const h=m.x0-rt,S=m.x1+rt,k=m.y0-rt,A=m.y1+rt;let C=0;for(let E=0;E<x.length;E++){const P=x[E];P.x>=h&&P.x<=S&&P.y>=k&&P.y<=A&&C++}return C},wt=(m,h,S,k,A=6.9,C=8)=>{const E=nt(m,A),P=A+5.2,K=[[h+C+3,S-P/2],[h-C-3-E,S-P/2],[h-E/2,S-C-3-P],[h-E/2,S+C+3],[h+C*.7,S-C*.7-P],[h+C*.7,S+C*.7],[h-C*.7-E,S-C*.7-P],[h-C*.7-E,S+C*.7],[h+C+13,S-P/2],[h-C-13-E,S-P/2],[h-E/2,S-C-13-P],[h-E/2,S+C+13]],tt=(_,Y)=>{const j=Math.max(3,Math.min(d-E-3,_)),J=Math.max(3,Math.min(p-P-3,Y)),lt={x0:j,y0:J,x1:j+E,y1:J+P};let dt=0,At=0;for(const st of X)At+=yt(lt,st);dt+=At*8;let Nt=0;for(const st of V){const fe=Math.max(lt.x0-st.px,0,st.px-lt.x1),me=Math.max(lt.y0-st.py,0,st.py-lt.y1);Math.hypot(fe,me)<st.r+1.2&&(Nt+=90)}dt+=Nt;const jt=gt(lt);return dt+=jt*4e3,dt+=(j<=3.5?20:0)+(j+E>=d-3.5?20:0),dt+=Math.hypot(j-_,J-Y)*.02,{x:j,y:J,score:dt,hard:At>.01||jt>0||Nt>0}};let W=null;for(const[_,Y]of K){const j=tt(_,Y);(!W||j.score<W.score)&&(W=j)}if(!W||W.hard)for(let _=3;_<=p-P-3;_+=4)for(let Y=3;Y<=d-E-3;Y+=4){const j=tt(Y,_);(!W||j.score<W.score)&&(W=j),!j.hard&&Math.hypot(Y-h,_-S)<34&&(W=j)}const at=W?.x??h+C+3,it=W?.y??Math.max(3,Math.min(p-P-3,S-P/2));X.push({x0:at,y0:it,x1:at+E,y1:it+P}),g.push(`<g data-route-clear="4"><rect x="${at.toFixed(1)}" y="${it.toFixed(1)}" width="${E.toFixed(1)}" height="${P.toFixed(1)}" rx="2.6" fill="rgba(6,16,26,0.86)" stroke="rgba(125,190,220,0.28)" stroke-width="0.6"/><text x="${(at+3.5).toFixed(1)}" y="${(it+P-2.9).toFixed(1)}" font-size="${A}" fill="${k}" font-family="system-ui,sans-serif">${m}</text></g>`)};F&&wt("目前位置",I,z,"#ffd3cc",6.8,6.8),T.forEach((m,h)=>{const S=B(m.p.x),k=u(m.p.z),A=h===T.length-1,C=h===0?`起點 ${m.zh}`:`第${h}段 ${m.zh}`;wt(C,S,k,A?"#b8ffd6":"#fff2c8",6.9,h===0?7:8)}),e&&(g.push('<rect x="8" y="8" width="96" height="18" rx="4" fill="rgba(20,10,30,0.82)" stroke="rgba(186,150,255,0.6)"/>'),g.push(`<text x="56" y="20" text-anchor="middle" font-size="8" fill="#e4d4ff" font-family="system-ui,sans-serif">🔒 ${t.unlockBadge??"高階鎖定"}</text>`)),g.push("</svg>"),this.previewSvgEl.innerHTML=g.join("");const Bt=this.deadheadKmFor(t),Et=ct[t.trailer],Rt=R.length>2?`停靠 ${R.length} 站：${R.map((m,h)=>`${h===0?"起點":h===R.length-1?"終點":`第${h}停`} ${m.zh}`).join(" → ")}`:`${t.fromZh} → ${t.toZh}`;this.previewMetaEl.innerHTML=`<div><b>${Rt}</b></div><div>空車里程 Deadhead：<b style="color:#8fd6f2">距目前位置 ${Bt.toFixed(1)} km</b></div><div>總里程 ${t.distanceKmShown.toFixed(1)} km · ${Et.labelZh} · ⚖ ${t.cargoMassTonnes} t</div><div>預估酬勞 <b style="color:#9bf2c0;font-variant-numeric:tabular-nums">NT$ ${t.estimatedPayNT.toLocaleString()}</b> · NT$ ${t.payPerKmNT}/km</div>`+(e?`<div style="color:#ffc9bd">🔒 ${t.unlockBadge??`需 Lv.${t.requiredLevel}`}（目前 Lv.${this.driverLevel}）</div>`:"")}}const sa=`
#garageModal{position:fixed;top:16px;right:16px;bottom:16px;width:min(490px,92vw);display:none;flex-direction:column;background:rgba(10,18,26,.94);border:1px solid rgba(118,196,238,.42);border-radius:14px;padding:14px 16px;color:#edf5fb;box-shadow:0 18px 54px rgba(0,0,0,.64);backdrop-filter:blur(8px);pointer-events:auto;z-index:26}
#gmHeader{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
#gmHeader h2{margin:0;font-size:16px;letter-spacing:.3px}
#gmSummaryBar{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;border-radius:9px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);margin-bottom:9px;font-size:12px}
#gmMoney{font-size:15px;font-weight:800;color:#9df2c0;font-variant-numeric:tabular-nums}
#gmLevelWrap{flex:1;max-width:210px}
#gmLevelText{font-size:11.5px;font-weight:700;color:#ffd978;display:flex;justify-content:space-between}
#gmXpTrack{height:6px;border-radius:99px;background:rgba(255,255,255,.14);overflow:hidden;margin-top:3px}
#gmXpFill{height:100%;background:linear-gradient(90deg,#f5b932,#52e092);width:0%}
#gmTabs{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:10px}
.gmTabBtn{padding:6px 6px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#cbe0ee;font-size:11.5px;font-weight:700;cursor:pointer;text-align:center}
.gmTabBtn.active{background:#1c7b53;border-color:#68e5a6;color:#fff}
#gmBody{overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:8px;padding-right:2px}
.gmCard{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 11px;border-radius:9px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.11)}
.gmCard.equipped{border-color:#5ae39a;background:rgba(36,160,98,.16)}
.gmTitle{font-weight:800;font-size:13.5px;color:#fff}
.gmSub{font-size:11px;color:#b8d4e6;margin-top:2px}
.gmSpecRow{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;font-size:10.5px}
.gmPill{padding:1px 6px;border-radius:4px;background:rgba(255,255,255,.1);color:#e6f2fa;font-weight:700}
.gmActionBtn{padding:6px 11px;border-radius:7px;border:0;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap;min-width:92px}
.gmActionBtn.buy{background:linear-gradient(180deg,#e0a326,#b37a12);color:#13171c}
.gmActionBtn.equip{background:#216e9a;color:#fff}
.gmActionBtn.equipped{background:rgba(48,200,124,.22);border:1px solid #5ee29c;color:#9df5c8}
.gmActionBtn:disabled{opacity:.42;cursor:not-allowed}
.gmSwatch{width:34px;height:34px;border-radius:8px;border:2px solid rgba(255,255,255,.35);flex-shrink:0;position:relative;overflow:hidden}
.gmSwatchStripe{position:absolute;bottom:0;left:0;right:0;height:11px}
.gmSkillPips{display:flex;gap:4px;margin-top:5px}
.gmPip{width:18px;height:7px;border-radius:3px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.22)}
.gmPip.on{background:#52e092;border-color:#98f8c4}
.gmSectionLabel{font-size:11px;font-weight:800;color:#95c8e8;letter-spacing:.7px;margin:4px 0 2px;text-transform:uppercase}
`;class oa{constructor(t){this.open=!1,this.activeTab="engine",this.lastProfile=null,this.callbacks=null;const e=document.createElement("div");e.id="garageModal",e.innerHTML=`
      <div id="gmHeader">
        <h2>🔧 卡車車庫與駕駛技能 GARAGE &amp; SKILLS</h2>
        <button class="setBtn" id="gmCloseBtn" type="button">✕ 關閉 (F5)</button>
      </div>
      <div id="gmSummaryBar">
        <div id="gmMoney">NT$ 5,000</div>
        <div id="gmLevelWrap">
          <div id="gmLevelText"><span>Lv.1 菜鳥司機</span><span>0 / 350 XP</span></div>
          <div id="gmXpTrack"><div id="gmXpFill"></div></div>
        </div>
      </div>
      <div id="gmTabs">
        <button class="gmTabBtn active" data-tab="engine" type="button">⚡ 引擎動力</button>
        <button class="gmTabBtn" data-tab="gearbox" type="button">⚙ 變速箱</button>
        <button class="gmTabBtn" data-tab="paint" type="button">🎨 塗裝改裝</button>
        <button class="gmTabBtn" data-tab="skills" type="button">⭐ 駕駛技能</button>
      </div>
      <div id="gmBody"></div>
    `,t.appendChild(e),this.root=e,this.moneyEl=e.querySelector("#gmMoney"),this.levelTextEl=e.querySelector("#gmLevelText"),this.xpFillEl=e.querySelector("#gmXpFill"),this.bodyEl=e.querySelector("#gmBody"),this.tabBtns=e.querySelectorAll(".gmTabBtn"),this.tabBtns.forEach(a=>{a.addEventListener("click",()=>{this.setTab(a.dataset.tab??"engine")})}),e.querySelector("#gmCloseBtn").addEventListener("click",()=>{this.callbacks?.onClose()}),this.bodyEl.addEventListener("click",a=>{const n=a.target.closest("button[data-action]");if(!n||n.disabled)return;const r=n.dataset.action,o=n.dataset.id??"";r==="engine"?this.callbacks?.onSelectEngine(o):r==="gearbox"?this.callbacks?.onSelectGearbox(o):r==="paint"?this.callbacks?.onSelectPaint(o):r==="accessory"?this.callbacks?.onToggleAccessory(o):r==="skill"&&this.callbacks?.onUpgradeSkill(o)})}setCallbacks(t){this.callbacks=t}setTab(t){this.activeTab=t,this.tabBtns.forEach(e=>e.classList.toggle("active",e.dataset.tab===t)),this.render()}setOpen(t,e,a){this.open=t,e&&(this.lastProfile=e),a&&(this.activeTab=a),this.tabBtns.forEach(n=>n.classList.toggle("active",n.dataset.tab===this.activeTab)),this.root.style.display=t?"flex":"none",t&&this.render()}refresh(t){this.lastProfile=t,this.open&&this.render()}render(){const t=this.lastProfile;if(!t)return;const e=pe(t.career.xp,t.career.skillPoints),a=ht.find(s=>s.id===t.garage.equippedEngine)??ht[1],n=ut.find(s=>s.id===t.garage.equippedGearbox)??ut[0];this.moneyEl.innerHTML=`NT$ ${t.money.toLocaleString()}<div style="font-size:10.5px;color:#9ee0ff;font-weight:700">⚡ ${a.hp} hp · ${n.gearCount}速</div>`;const r=t.career.skillPoints>0?` · 技能點 ${t.career.skillPoints}`:"";this.levelTextEl.innerHTML=`<span>Lv.${t.career.level}${r}</span><span>${e.xpInLevel} / ${e.xpForNextLevel} XP</span>`,this.xpFillEl.style.width=`${e.progressPct}%`;const o=t.garage,i=[];if(this.activeTab==="engine"){i.push('<div class="gmSectionLabel">柴油引擎升級 — 即時套用至 120 Hz 爬坡動力模型</div>');for(const s of ht){const l=o.ownedEngines.includes(s.id),c=o.equippedEngine===s.id,d=t.money>=s.priceNT,p=c?"equipped":l?"equip":"buy",v=c?"✓ 裝備中":l?"裝備 Equip":`購買 NT$${s.priceNT.toLocaleString()}`;i.push(`
          <div class="gmCard ${c?"equipped":""}">
            <div>
              <div class="gmTitle">${s.nameZh}</div>
              <div class="gmSub">${s.descZh}</div>
              <div class="gmSpecRow">
                <span class="gmPill">${s.hp} hp</span>
                <span class="gmPill">${s.torqueNm.toLocaleString()} Nm</span>
                <span class="gmPill">油耗 ${Math.round(s.fuelMult*100)}%</span>
              </div>
            </div>
            <button class="gmActionBtn ${p}" type="button" data-action="engine" data-id="${s.id}" ${!l&&!d?"disabled":""}>${v}</button>
          </div>
        `)}}else if(this.activeTab==="gearbox"){i.push('<div class="gmSectionLabel">重型變速箱升級 — 即時改變齒比與山道爬坡檔位</div>');for(const s of ut){const l=o.ownedGearboxes.includes(s.id),c=o.equippedGearbox===s.id,d=t.money>=s.priceNT,p=c?"equipped":l?"equip":"buy",v=c?"✓ 裝備中":l?"裝備 Equip":`購買 NT$${s.priceNT.toLocaleString()}`;i.push(`
          <div class="gmCard ${c?"equipped":""}">
            <div>
              <div class="gmTitle">${s.nameZh}</div>
              <div class="gmSub">${s.descZh}</div>
              <div class="gmSpecRow">
                <span class="gmPill">${s.gearCount} 前進檔</span>
                <span class="gmPill">終傳比 ${s.finalDriveRatio.toFixed(2)}</span>
              </div>
            </div>
            <button class="gmActionBtn ${p}" type="button" data-action="gearbox" data-id="${s.id}" ${!l&&!d?"disabled":""}>${v}</button>
          </div>
        `)}}else if(this.activeTab==="paint"){i.push('<div class="gmSectionLabel">車頭金屬烤漆塗裝 LIVE CAB PAINT LIVERY</div>');for(const s of he){const l=o.ownedPaint.includes(s.id),c=o.equippedPaint===s.id,d=t.money>=s.priceNT,p=c?"equipped":l?"equip":"buy",v=c?"✓ 套用中":l?"套用 Apply":`NT$${s.priceNT.toLocaleString()}`;i.push(`
          <div class="gmCard ${c?"equipped":""}">
            <div style="display:flex;align-items:center;gap:10px">
              <div class="gmSwatch" style="background:${s.primaryHex}"><div class="gmSwatchStripe" style="background:${s.accentHex};border-top:2px solid ${s.stripeHex}"></div></div>
              <div>
                <div class="gmTitle">${s.nameZh}</div>
                <div class="gmSub">${s.nameEn}</div>
              </div>
            </div>
            <button class="gmActionBtn ${p}" type="button" data-action="paint" data-id="${s.id}" ${!l&&!d?"disabled":""}>${v}</button>
          </div>
        `)}i.push('<div class="gmSectionLabel" style="margin-top:8px">3D 車頭外觀套件 LIVE 3D CAB ACCESSORIES</div>');for(const s of Ct){const l=o.ownedAccessories.includes(s.id),c=o.equippedAccessories.includes(s.id),d=t.money>=s.priceNT,p=c?"equipped":l?"equip":"buy",v=c?"✓ 已安裝 (卸除)":l?"安裝 Mount":`購買 NT$${s.priceNT.toLocaleString()}`;i.push(`
          <div class="gmCard ${c?"equipped":""}">
            <div>
              <div class="gmTitle">${s.nameZh}</div>
              <div class="gmSub">${s.descZh}</div>
            </div>
            <button class="gmActionBtn ${p}" type="button" data-action="accessory" data-id="${s.id}" ${!l&&!d?"disabled":""}>${v}</button>
          </div>
        `)}}else{i.push(`<div class="gmSectionLabel">ETS2 五大駕駛技能樹 — 可用技能點：${t.career.skillPoints}</div>`);for(const s of be){const l=t.career.skills[s.id]??0,c=t.career.skillPoints>0&&l<St,d=Array.from({length:St},(p,v)=>`<span class="gmPip ${v<l?"on":""}"></span>`).join("");i.push(`
          <div class="gmCard ${l>0?"equipped":""}">
            <div style="flex:1">
              <div class="gmTitle">${s.icon} ${s.nameZh} <span style="font-size:11px;opacity:.75">${s.nameEn} · ${l}/${St}</span></div>
              <div class="gmSub">${s.descZh}</div>
              <div class="gmSpecRow"><span class="gmPill">${s.perRankSummary(l)}</span></div>
              <div class="gmSkillPips">${d}</div>
            </div>
            <button class="gmActionBtn ${c?"buy":"equipped"}" type="button" data-action="skill" data-id="${s.id}" ${c?"":"disabled"}>${l>=St?"已滿級":"+ 升級"}</button>
          </div>
        `)}}this.bodyEl.innerHTML=i.join("")}}const na=`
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
`;class ra{constructor(t){this.choiceOpen=!1,this.callbacks=null;const e=document.createElement("div");e.id="dockChoiceModal",e.innerHTML=`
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
          <div class="dcReward">+25 XP<small>標準酬勞</small></div>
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
    `,t.appendChild(e),this.choiceRoot=e,this.subEl=e.querySelector("#dcSub"),this.skilledBonusEl=e.querySelector("#dcSkilledBonus"),e.querySelectorAll("button[data-tier]").forEach(n=>{n.addEventListener("click",()=>{const r=n.dataset.tier;this.callbacks?.onChooseTier(r)})}),e.querySelector("#dcDismissBtn").addEventListener("click",()=>{this.callbacks?.onDismiss()});const a=document.createElement("div");a.id="dockHudMeter",a.innerHTML=`
      <div id="dockHudTitle">🔄 專業倒車入庫導引 — SKILLED REVERSE BAY</div>
      <div id="dockHudGuide">倒車對準月台亮框…</div>
      <div id="dockHudMetrics"></div>
      <div id="dockHudHints">💡 鏡頭提示：按 <b>6</b> 探頭倒車 · <b>3</b> 俯視視角 · <b>F2</b> 虛擬後視鏡 · 對準綠框後按 <b>T</b> 脫鉤交貨</div>
    `,t.appendChild(a),this.meterRoot=a,this.meterTitleEl=a.querySelector("#dockHudTitle"),this.meterGuideEl=a.querySelector("#dockHudGuide"),this.meterMetricsEl=a.querySelector("#dockHudMetrics")}setCallbacks(t){this.callbacks=t}setChoiceOpen(t,e="",a=0){if(this.choiceOpen=t,this.choiceRoot.style.display=t?"flex":"none",t){const n=Math.round(a*.25/50)*50;this.subEl.textContent=`已抵達 ${e} 貨運站 — 選擇您的卸貨停靠方式（按 1 / 2 / 3 快速選擇）：`,this.skilledBonusEl.innerHTML=`+90 XP<small>+NT$ ${n.toLocaleString()} (+25%)</small>`}}updateAlignmentMeter(t,e,a){if(!t||!a){this.meterRoot.style.display="none",this.meterRoot.classList.remove("ready");return}this.meterRoot.style.display="block",this.meterRoot.classList.toggle("ready",a.readyToUncouple),this.meterTitleEl.textContent=e==="skilled_reverse"?"🔄 專業倒車入庫導引 (+90 XP · +25% NT$)":"🚚 簡易停靠車格導引 (+25 XP)",this.meterGuideEl.textContent=a.guidanceZh,this.meterGuideEl.style.color=a.colorHex;const n=Math.abs(a.localX)<=.95,r=Math.abs(a.localZ)<=1.75,o=a.yawDiffDeg<=10,i=a.stopped;this.meterMetricsEl.innerHTML=`
      <span>左右 <b class="${n?"ok":"warn"}">${a.localX>=0?"+":""}${a.localX.toFixed(2)}m</b></span>
      <span>前後 <b class="${r?"ok":"warn"}">${a.localZ>=0?"+":""}${a.localZ.toFixed(2)}m</b></span>
      <span>偏角 <b class="${o?"ok":"warn"}">${a.yawDiffDeg.toFixed(1)}°</b></span>
      <span>車速 <b class="${i?"ok":"warn"}">${a.absSpeedKmh.toFixed(1)} km/h</b></span>
    `}}const Pt=et.Scaling(1,1,-1).multiply(et.RotationY(Math.PI)),la=et.RotationY(Math.PI),ie=Pt.clone(),Lt=Pt.multiply(la),kt=Pt.multiply(et.Translation(.155,0,0)),da=Pt.multiply(et.Translation(-.155,0,0)),$t=Lt.multiply(et.Translation(-.155,0,0)),ca=Lt.multiply(et.Translation(.155,0,0)),se=[[-1.02,3.9],[1.02,3.9],[-.95,.75],[.95,.75],[-.95,-.62],[.95,-.62]];function pa($){const t=$.lastIndexOf("/");return t<0?{rootUrl:"./",fileName:$}:{rootUrl:$.slice(0,t+1),fileName:$.slice(t+1)}}function oe($,t,e){const a=new qt($,e);return a.rotationQuaternion=new ta(0,1,0,0),a.scaling.set(1,1,-1),a.parent=t,a}function Ot($){return $<=.04045?$/12.92:Math.pow(($+.055)/1.055,2.4)}function Zt($){const t=H.FromHexString($);return[Ot(t.r),Ot(t.g),Ot(t.b)]}function ne($,t,e){const a=H.FromHexString($).toLinearSpace(),n=H.FromHexString(t).toLinearSpace();return"#"+H.Lerp(a,n,e).toGammaSpace().toHexString().slice(1)}class ha{constructor(t){this.engine=null,this.scene=null,this.camera=null,this.truckRoot=null,this.tireMesh=null,this.rimMesh=null,this.cabPaintMesh=null,this.cabPaintBaseColors=null,this.accessoryMeshes=new Map,this.axleMeshes=new Map,this.decalMat=null,this.decalTex=null,this.decalText="",this.loaded=!1,this.disposed=!1,this.active=!1,this.loadError="",this.state={chassisId:"6x4",paintId:"ivory_emerald",accessories:[],companyName:"榮聯貨運 RONG-LIAN"},this.yaw=.68,this.pitch=.2,this.radius=10.4,this.dragging=!1,this.lastPointerX=0,this.lastPointerY=0,this.framesRendered=0,this.studioBackdropMeshes=0,this.studioRollUpDoors=0,this.studioToolCabinets=0,this.studioPitGrates=0,this.studioBackdrop="enclosed-3bay-garage",this.modelTrimHex="#1f8a5a",this.lastWheelTireCount=0,this.onLoadedCb=null,this.canvas=t,this.attachPointerControls()}setOnLoaded(t){this.onLoadedCb=t}attachPointerControls(){this.canvas.addEventListener("pointerdown",e=>{this.dragging=!0,this.lastPointerX=e.clientX,this.lastPointerY=e.clientY;try{this.canvas.setPointerCapture(e.pointerId)}catch{}}),this.canvas.addEventListener("pointermove",e=>{if(!this.dragging)return;const a=e.clientX-this.lastPointerX,n=e.clientY-this.lastPointerY;this.lastPointerX=e.clientX,this.lastPointerY=e.clientY,this.yaw-=a*.008,this.pitch=Math.max(.04,Math.min(.72,this.pitch+n*.006)),this.updateCamera()});const t=e=>{if(this.dragging){this.dragging=!1;try{this.canvas.releasePointerCapture(e.pointerId)}catch{}}};this.canvas.addEventListener("pointerup",t),this.canvas.addEventListener("pointercancel",t),this.canvas.addEventListener("wheel",e=>{e.preventDefault(),this.radius=Math.max(7.4,Math.min(13.6,this.radius+e.deltaY*.008)),this.updateCamera()},{passive:!1})}setActive(t){if(this.active=!!t,!this.active){this.engine?.stopRenderLoop();return}this.engine||this.init(),this.engine&&(this.engine.resize(),this.startLoop())}setState(t){this.state={chassisId:t.chassisId,paintId:t.paintId,accessories:[...t.accessories],companyName:t.companyName},this.loaded&&this.applyState()}init(){if(!(this.engine||this.disposed))try{this.engine=new Ve(this.canvas,!0,{preserveDrawingBuffer:!0,stencil:!0,alpha:!1});const t=Math.min(window.devicePixelRatio||1,2);this.engine.setHardwareScalingLevel(1/t);const e=new Xe(this.engine);this.scene=e,e.clearColor=new Ke(.035,.045,.052,1),e.imageProcessingConfiguration.toneMappingEnabled=!0,e.imageProcessingConfiguration.toneMappingType=1,e.imageProcessingConfiguration.exposure=.96,e.imageProcessingConfiguration.contrast=1.14;try{_e(e),e.environmentIntensity=.5}catch{}const a=new Ue("previewCam",new ot(7,4,10),e);a.fov=.72,a.minZ=.1,a.maxZ=120,a.inputs.clear(),this.camera=a,e.activeCamera=a;const n=new te("previewHemi",new ot(.2,1,.15),e);n.intensity=.4,n.diffuse=new H(.76,.84,.96),n.groundColor=new H(.08,.1,.12);const r=new ee("previewKey",new ot(-.62,-.66,-.42).normalize(),e);r.intensity=1.08,r.diffuse=new H(1,.95,.88);const o=new ee("previewRim",new ot(.65,-.35,.55).normalize(),e);o.intensity=.48,o.diffuse=new H(.62,.8,1),this.buildStudioBackdrop(e),this.updateCamera(),this.loadTruck(),this.startLoop()}catch(t){this.loadError=String(t)}}buildStudioBackdrop(t){const e=new qt("configuratorStudioBackdrop",t),a=[],n=(w,f,M,D)=>{const R=new ae(w,{width:f,height:M},t,!0),T=R.getContext();return D(T,f,M),R.wrapU=2,R.wrapV=2,R.update(),R},r=n("studioFloorTex",512,512,(w,f,M)=>{w.fillStyle="#6f7476",w.fillRect(0,0,f,M);let D=9127;const R=()=>(D=Math.imul(D,1664525)+1013904223|0,(D>>>0)/4294967296);for(let T=0;T<4200;T++)w.fillStyle=R()>.5?"rgba(255,255,255,0.05)":"rgba(0,0,0,0.07)",w.fillRect(R()*f,R()*M,2,2);for(let T=0;T<16;T++){const F=R()*f,I=R()*M,z=w.createRadialGradient(F,I,1,F,I,20+R()*44);z.addColorStop(0,"rgba(20,22,24,0.24)"),z.addColorStop(1,"rgba(20,22,24,0)"),w.fillStyle=z,w.beginPath(),w.ellipse(F,I,16+R()*25,8+R()*14,0,0,Math.PI*2),w.fill()}w.strokeStyle="rgba(25,27,28,0.55)",w.lineWidth=4;for(let T=1;T<4;T++)w.beginPath(),w.moveTo(f/4*T,0),w.lineTo(f/4*T,M),w.stroke(),w.beginPath(),w.moveTo(0,M/4*T),w.lineTo(f,M/4*T),w.stroke()}),o=n("studioWallTex",512,256,(w,f,M)=>{w.fillStyle="#9aa5a8",w.fillRect(0,0,f,M);for(let D=0;D<f;D+=16)w.fillStyle="rgba(24,30,34,0.30)",w.fillRect(D,0,4,M),w.fillStyle="rgba(240,244,246,0.26)",w.fillRect(D+4,0,4,M);w.fillStyle="#73787a",w.fillRect(0,M-56,f,56),w.fillStyle="rgba(30,32,32,0.45)",w.fillRect(0,M-58,f,4);for(let D=0;D<18;D++){const R=D*79%f;w.fillStyle="rgba(110,72,48,0.16)",w.fillRect(R,20,3+D%3,60+D%5*18)}}),i=n("studioShutterTex",256,256,(w,f,M)=>{w.fillStyle="#5b656b",w.fillRect(0,0,f,M);for(let D=0;D<M;D+=24)w.fillStyle="rgba(12,16,18,0.55)",w.fillRect(0,D,f,5),w.fillStyle="rgba(220,228,232,0.22)",w.fillRect(0,D+5,f,4),w.fillStyle="rgba(10,12,14,0.20)",w.fillRect(0,D+16,f,4)}),s=new U("studioFloorMat",t);s.diffuseTexture=r,s.specularColor=new H(.22,.24,.26),s.specularPower=42;const l=new U("studioWallMat",t);l.diffuseTexture=o,l.specularColor=new H(.18,.2,.22),l.specularPower=28;const c=new U("studioRoofMat",t);c.diffuseColor=new H(.16,.19,.2),c.specularColor=new H(.12,.14,.16);const d=new U("studioTrimMat",t);d.diffuseColor=new H(.22,.26,.29),d.specularColor=new H(.3,.32,.34),d.specularPower=40;const p=new U("studioYellowMat",t);p.diffuseColor=new H(.88,.68,.16),p.emissiveColor=new H(.16,.11,.02);const v=new U("studioShutterMat",t);v.diffuseTexture=i,v.specularColor=new H(.24,.26,.28),v.specularPower=34;const B=new U("studioCabinetRedMat",t);B.diffuseColor=new H(.52,.15,.12),B.specularColor=new H(.18,.12,.12);const u=new U("studioCabinetBlueMat",t);u.diffuseColor=new H(.12,.26,.42),u.specularColor=new H(.12,.16,.22);const x=new U("studioDarkMat",t);x.diffuseColor=new H(.05,.06,.07),x.specularColor=new H(.05,.05,.05);const y=new U("studioLightMat",t);y.diffuseColor=new H(1,.88,.64),y.emissiveColor=new H(1,.78,.44),y.disableLighting=!0;const b=new U("studioPegboardMat",t);b.diffuseColor=new H(.28,.35,.31);const g=(w,f,M,D,R,T,F,I,z=0)=>{const O=Z.CreateBox(w,{width:f,height:M,depth:D},t);return O.position.set(R,T,F),O.rotation.y=z,O.material=I,O.isPickable=!1,O.parent=e,a.push(O),O};g("studioFloor",30,.24,30,0,-.13,2,s);const N=[-5.6,0,5.6];for(let w=0;w<3;w++){const f=N[w];for(const M of[-1,1])g("studioBayLine",.14,.012,10.4,f+M*2.35,.012,1,p);g("studioBayFront",4.84,.012,.14,f,.012,-4.2,p),g("studioPitFrame",1.92,.025,2.86,f,.022,.6,p),g("studioPitWell",1.72,.03,2.66,f,.032,.6,x);for(let M=0;M<7;M++)g("studioPitBar",.075,.036,2.58,f-.72+M*.24,.048,.6,d);for(let M=0;M<3;M++)g("studioPitCross",1.7,.036,.07,f,.05,-.35+M*.95,d);this.studioPitGrates++}g("studioRearWall",30,7.4,.5,0,3.7,-9.2,l);for(let w=0;w<3;w++){const f=N[w];g("studioDoorFrame",5.15,5.55,.35,f,2.9,-8.88,d);const M=g("studioRollUpDoor",4.82,5.24,.18,f,2.86,-8.66,v);w===1&&(M.position.y+=1.65);for(const D of[-1,1])g("studioDoorJamb",.18,5.4,.34,f+D*2.48,2.88,-8.84,p);g("studioDoorLintel",5.16,.22,.36,f,5.66,-8.84,d),this.studioRollUpDoors++}g("studioSideWallL",.5,7.4,30,-13.8,3.7,2,l),g("studioSideWallR",.5,7.4,30,13.8,3.7,2,l),g("studioFrontHeader",27.6,1.4,.5,0,6.55,13.8,l),g("studioRoof",29.5,.35,29.5,0,7.55,2,c);for(let w=-3;w<=3;w++)g("studioRoofTruss",27.2,.28,.26,0,7.18,2+w*3.3,d),g("studioRoofBeam",.34,.5,26,w*4.4,7.1,2,d);for(const w of N)g("studioLampHousing",3.4,.14,.42,w,6.86,1.5,d),g("studioLampStrip",3.1,.06,.28,w,6.77,1.5,y);const G=[B,u,d];for(let w=-1;w<=1;w+=2){const f=w*12.35;for(let M=0;M<4;M++){const D=-5.6+M*2.35;g("studioToolCabinet",.78,1.85,1.85,f,.94,D,G[(M+(w>0?1:0))%3]),g("studioToolCabTop",.84,.1,1.92,f,1.91,D,d);for(let R=0;R<3;R++)g("studioToolDrawer",.04,.44,1.64,f-w*.41,.42+R*.54,D,s);this.studioToolCabinets++}g("studioWorkbench",.9,.12,4.8,f-w*.15,.94,4.2,s);for(const M of[2,6.4])g("studioBenchLeg",.7,.88,.16,f-w*.15,.44,M,d);g("studioPegboard",.1,1.55,4.9,f+w*.18,2.25,4.2,b);for(const M of[6.2,7])g("studioOilDrum",1.05,1.35,1.05,f-w*1,.68,M,u)}const q=new te("studioFill",new ot(0,1,0),t);q.intensity=.1,q.diffuse=new H(1,.85,.62),q.groundColor=new H(.04,.05,.06),e.metadata={studioBackdrop:this.studioBackdrop,rollUpDoors:this.studioRollUpDoors,toolCabinets:this.studioToolCabinets,pitGrates:this.studioPitGrates,meshes:a.length},this.studioBackdropMeshes=a.length}startLoop(){!this.engine||!this.scene||(this.engine.stopRenderLoop(),this.engine.runRenderLoop(()=>{if(!this.active||!this.scene)return;this.framesRendered++;const t=Math.min(.05,this.engine.getDeltaTime()/1e3);this.dragging||(this.yaw+=t*.15),this.updateCamera(),this.scene.render()}))}updateCamera(){if(!this.camera)return;const t=new ot(0,1.85,1.9),e=Math.cos(this.pitch),a=new ot(t.x+Math.sin(this.yaw)*e*this.radius,t.y+Math.sin(this.pitch)*this.radius+.35,t.z+Math.cos(this.yaw)*e*this.radius);this.camera.position.copyFrom(a),this.camera.setTarget(t)}async loadTruck(){const t=this.scene;if(t)try{const e=Ye("models/coe-tractor.glb"),{rootUrl:a,fileName:n}=pa(e),r=await Je.LoadAssetContainerAsync(a,n,t,void 0,".glb");if(this.disposed||!this.scene){r.dispose();return}const o=r.instantiateModelsToScene(b=>`pv_${b}`,!1),i=[];for(const b of o.rootNodes)for(const g of[b,...b.getDescendants(!1)])g instanceof Tt&&g.getTotalVertices()>0&&i.push(g);const s=new qt("previewTruckRoot",t);this.truckRoot=s;const l=oe("pvCabWrap",s,t),c=oe("pvChassisWrap",s,t),d=b=>i.filter(g=>g.name.includes(b)||(g.parent?.name??"").includes(b)),p=d("TractorCab"),v=d("TractorChassis"),B=[...d("WiperLeft"),...d("WiperRight"),...d("WiperCenter")],u=d("WheelTire"),x=d("WheelRim");for(const b of t.materials)if(b instanceof Qe){b.maxSimultaneousLights=4;const g=b.name;g.includes("TruckClearcoatPaint")?(b.metallic=.1,b.roughness=.48,b.clearCoat.isEnabled=!0,b.clearCoat.intensity=.62,b.clearCoat.roughness=.2,b.environmentIntensity=.62):g.includes("TruckMetallic")?(b.metallic=.72,b.roughness=.28,b.environmentIntensity=1.25):g.includes("TruckGlassClear")?(b.alpha=.42,b.backFaceCulling=!1,b.metallic=.55,b.roughness=.06,b.clearCoat.isEnabled=!0,b.clearCoat.intensity=.85):b.environmentIntensity=.52}for(const b of p)if(b.parent=l,b.isPickable=!1,b.receiveShadows=!1,b.material?.name.includes("TruckClearcoatPaint")&&b.isVerticesDataPresent(mt.ColorKind)){const g=b.getVerticesData(mt.ColorKind);g&&(this.cabPaintMesh=b,this.cabPaintBaseColors=new Float32Array(g))}for(const b of v)b.parent=c,b.isPickable=!1,b.receiveShadows=!1;for(const b of B)b.parent=c,b.isPickable=!1,b.receiveShadows=!1;const y=b=>{const g=b[0]??null;return g?(g.parent=null,g.position.set(0,0,0),g.rotationQuaternion=null,g.rotation.set(0,0,0),g.scaling.set(1,1,1),g.isPickable=!1,g.receiveShadows=!1,g.alwaysSelectAsActiveMesh=!0,g):null};this.tireMesh=y(u),this.rimMesh=y(x),this.buildPreviewAccessories(s),this.buildPreviewAxles(s),this.buildPreviewDecalMat(t),this.loaded=!0,this.applyState();for(const b of o.rootNodes)try{b.dispose()}catch{}this.onLoadedCb?.()}catch(e){this.loadError=String(e)}}buildPreviewDecalMat(t){const e=new ae("previewCompanyDecalTex",{width:512,height:128},t,!0),a=new U("previewCompanyDecalMat",t);a.diffuseTexture=e,a.emissiveTexture=e,a.emissiveColor=new H(.62,.62,.62),a.specularColor=new H(0,0,0),a.backFaceCulling=!1,this.decalTex=e,this.decalMat=a}redrawDecal(t){if(!this.decalTex||!this.decalMat)return;const e=this.decalTex.getContext(),a=512,n=128;e.clearRect(0,0,a,n),e.fillStyle="#0a4f36",e.fillRect(0,0,a,n),e.strokeStyle="#f2e3a8",e.lineWidth=8,e.strokeRect(6,6,a-12,n-12),e.fillStyle="#fff8e6",e.textAlign="center",e.textBaseline="middle";let r=40;for(e.font=`bold ${r}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;e.measureText(t).width>a-36&&r>16;)r-=2,e.font=`bold ${r}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;e.fillText(t,a/2,n/2+2),this.decalTex.update();const o=this.truckRoot;if(!o)return;const i=o.getChildMeshes(!1).find(d=>d.name==="previewCompanyDecal");i&&i.dispose(!1,!1);const s=[];for(const d of[-1,1]){const p=Z.CreatePlane(`pvd_side_${d}`,{width:1.52,height:.42},this.scene);p.position.set(d*1.258,2.02,2.55),p.rotation.y=d>0?-Math.PI/2:Math.PI/2,s.push(p)}const l=Z.CreatePlane("pvd_roof",{width:1.86,height:.34},this.scene);l.position.set(0,3.18,4.712),l.rotation.set(-.16,Math.PI,0),s.push(l);for(const d of s)d.computeWorldMatrix(!0);const c=Tt.MergeMeshes(s,!0,!0,void 0,!1,!1);c&&(c.name="previewCompanyDecal",c.material=this.decalMat,c.isPickable=!1,c.parent=o),this.decalText=t}buildPreviewAccessories(t){const e=this.scene,a=e.materials.find(o=>o.name.includes("TruckMetallic"))??e.materials[0]??null;if(!a)return;const n=(o,i,s,l)=>{const c=o.getTotalVertices(),d=new Float32Array(c*4);for(let p=0;p<c;p++)d[p*4]=i,d[p*4+1]=s,d[p*4+2]=l,d[p*4+3]=1;o.setVerticesData(mt.ColorKind,d,!1,4)},r=(o,i)=>{if(!Ct.some(c=>c.id===o))return;const s=[];if(i(s),s.length===0)return;const l=Tt.MergeMeshes(s,!0,!0,void 0,!1,!1);l&&(l.name=`previewAcc_${o}`,l.material=a,l.useVertexColors=!0,l.isPickable=!1,l.parent=t,l.setEnabled(!1),this.accessoryMeshes.set(o,l))};r("roof_lightbar",o=>{const i=Z.CreateCylinder("pvRlbBar",{diameter:.085,height:2.16,tessellation:10},e);i.rotation.z=Math.PI*.5,i.position.set(0,3.36,4.38),n(i,.9,.93,.97),o.push(i);for(const s of[-.96,.96]){const l=Z.CreateCylinder(`pvRlbLeg${s}`,{diameter:.065,height:.24,tessellation:8},e);l.position.set(s,3.24,4.34),n(l,.84,.88,.92),o.push(l)}for(const s of[-.72,-.24,.24,.72]){const l=Z.CreateCylinder(`pvRlbPod${s}`,{diameter:.24,height:.14,tessellation:12},e);l.rotation.x=Math.PI*.5,l.position.set(s,3.49,4.44),n(l,.86,.9,.95),o.push(l);const c=Z.CreateCylinder(`pvRlbLens${s}`,{diameter:.195,height:.04,tessellation:12},e);c.rotation.x=Math.PI*.5,c.position.set(s,3.49,4.52),n(c,1,.98,.88),o.push(c)}}),r("front_bullbar",o=>{for(const i of[.82,1.18,1.54]){const s=Z.CreateCylinder(`pvBbH${i}`,{diameter:.08,height:2.18,tessellation:10},e);s.rotation.z=Math.PI*.5,s.position.set(0,i,5.14),n(s,.88,.91,.95),o.push(s)}for(const i of[-.52,.52,-1.06,1.06]){const s=Z.CreateCylinder(`pvBbV${i}`,{diameter:.085,height:.92,tessellation:10},e);s.position.set(i,1.18,5.1),n(s,.86,.9,.94),o.push(s)}}),r("sun_visor",o=>{const i=Z.CreateBox("pvSvBlade",{width:2.34,height:.14,depth:.26},e);i.position.set(0,3.04,4.66),i.rotation.x=.24,n(i,.88,.92,.96),o.push(i)}),r("roof_deflector",o=>{const i=Z.CreateBox("pvRwdMain",{width:2.3,height:.56,depth:1.42},e);i.position.set(0,3.54,3.38),i.rotation.x=-.26,n(i,.2,.23,.26),o.push(i);for(const l of[-1.16,1.16]){const c=Z.CreateBox(`pvRwdCheek${l}`,{width:.1,height:.46,depth:1.26},e);c.position.set(l,3.47,3.4),c.rotation.x=-.26,n(c,.78,.82,.86),o.push(c)}const s=Z.CreateBox("pvRwdLip",{width:2.36,height:.09,depth:.18},e);s.position.set(0,3.79,4.06),n(s,.86,.9,.94),o.push(s)}),r("led_aux_bar",o=>{const i=Z.CreateBox("pvLedBar",{width:1.92,height:.13,depth:.13},e);i.position.set(0,1.72,5.16),n(i,.18,.2,.22),o.push(i);for(let s=0;s<6;s++){const l=-.77+s*.308,c=Z.CreateCylinder(`pvLedPod${s}`,{diameter:.17,height:.1,tessellation:10},e);c.rotation.x=Math.PI*.5,c.position.set(l,1.73,5.23),n(c,.22,.24,.26),o.push(c);const d=Z.CreateCylinder(`pvLedLens${s}`,{diameter:.135,height:.035,tessellation:10},e);d.rotation.x=Math.PI*.5,d.position.set(l,1.73,5.29),n(d,1,.98,.9),o.push(d)}}),r("twin_exhaust",o=>{for(const i of[-1.14,1.14]){const s=Z.CreateCylinder(`pvExhStack${i}`,{diameter:.15,height:2.45,tessellation:12},e);s.position.set(i,2.18,1.72),n(s,.92,.94,.97),o.push(s);const l=Z.CreateCylinder(`pvExhShield${i}`,{diameter:.2,height:1.15,tessellation:12},e);l.position.set(i,2.06,1.72),n(l,.2,.22,.24),o.push(l)}})}buildPreviewAxles(t){const e=this.scene,a=e.materials.find(i=>i.name.includes("TruckMetallic"))??e.materials[0]??null;if(!a)return;const n=(i,s,l,c)=>{const d=i.getTotalVertices(),p=new Float32Array(d*4);for(let v=0;v<d;v++)p[v*4]=s,p[v*4+1]=l,p[v*4+2]=c,p[v*4+3]=1;i.setVerticesData(mt.ColorKind,p,!1,4)},r=(i,s,l=!1)=>{const c=Z.CreateSphere(`pvAxDiff${s}`,{diameter:l?.44:.52,segments:10},e);c.scaling.set(1.15,.92,1),c.position.set(0,.6,s),n(c,l?.58:.18,l?.6:.19,l?.62:.21),i.push(c);const d=Z.CreateCylinder(`pvAxBeam${s}`,{diameter:.11,height:1.62,tessellation:10},e);if(d.rotation.z=Math.PI*.5,d.position.set(0,.525,s),n(d,.23,.24,.26),i.push(d),l){const p=Z.CreateCylinder(`pvAxLift${s}`,{diameter:.16,height:.3,tessellation:10},e);p.position.set(.48,.76,s),n(p,.84,.86,.88),i.push(p)}},o=(i,s)=>{const l=[];s(l);const c=Tt.MergeMeshes(l,!0,!0,void 0,!1,!1);c&&(c.name=`previewAxle_${i}`,c.material=a,c.useVertexColors=!0,c.isPickable=!1,c.parent=t,c.setEnabled(!1),this.axleMeshes.set(i,c))};o("4x2",i=>r(i,-.62)),o("6x2",i=>{r(i,-.62),r(i,.75,!0)}),o("6x4",i=>{r(i,-.62),r(i,.75)})}updatePreviewWheels(t){if(!this.tireMesh||!this.rimMesh)return;const e=new Float32Array(20*16),a=new Float32Array(12*16);let n=0,r=0;const o=(s,l,c)=>{s.multiply(et.Translation(l,.525,c)).copyToArray(e,n*16),n++},i=(s,l,c)=>{s.multiply(et.Translation(l,.525,c)).copyToArray(a,r*16),r++};for(let s=0;s<se.length;s++){const[l,c]=se[s],d=s%2===0,p=s<2,v=s===2||s===3;t==="4x2"&&v||(p?(o(d?Lt:ie,l,c),i(d?Lt:ie,l,c)):t==="6x2"&&v?(o(d?$t:kt,l,c),i(d?$t:kt,l,c)):(o(d?$t:kt,l,c),o(d?ca:da,l,c),i(d?$t:kt,l,c)))}this.lastWheelTireCount=n,this.tireMesh.thinInstanceSetBuffer("matrix",e.subarray(0,n*16),16,!1),this.rimMesh.thinInstanceSetBuffer("matrix",a.subarray(0,r*16),16,!1)}applyCabPaint(t){if(!this.cabPaintMesh||!this.cabPaintBaseColors)return;const e=Mt(t),[a,n,r]=Zt(e.primaryHex);let o=e.accentHex;t==="ivory_emerald"&&(o=this.modelTrimHex);const i=ne(o,this.modelTrimHex,.35),s=ne(e.stripeHex,this.modelTrimHex,.55),[l,c,d]=Zt(i),[p,v,B]=Zt(s),u=this.cabPaintBaseColors,x=new Float32Array(u.length);for(let y=0;y<u.length;y+=4){const b=u[y],g=u[y+1],N=u[y+2],G=u[y+3];b>.45&&g>.45&&N>.45?(x[y]=a,x[y+1]=n,x[y+2]=r,x[y+3]=G):g>.05&&g>b*2?(x[y]=l,x[y+1]=c,x[y+2]=d,x[y+3]=G):b>.45&&g>.25&&N<.12?(x[y]=p,x[y+1]=v,x[y+2]=B,x[y+3]=G):(x[y]=b,x[y+1]=g,x[y+2]=N,x[y+3]=G)}this.cabPaintMesh.setVerticesData(mt.ColorKind,x,!0,4)}applyState(){this.updatePreviewWheels(this.state.chassisId);for(const[a,n]of this.axleMeshes)n.setEnabled(a===this.state.chassisId);this.applyCabPaint(this.state.paintId);const t=new Set(this.state.accessories);for(const[a,n]of this.accessoryMeshes)n.setEnabled(t.has(a));const e=(this.state.companyName||"榮聯貨運 RONG-LIAN").trim().slice(0,28);(e!==this.decalText||!this.truckRoot?.getChildMeshes(!1).some(a=>a.name==="previewCompanyDecal"))&&this.redrawDecal(e)}getTelemetry(){const t=[];for(const[e,a]of this.accessoryMeshes)a.isEnabled()&&t.push(e);return{initialized:!!this.engine,loaded:this.loaded,active:this.active,error:this.loadError,chassisId:this.state.chassisId,paintId:this.state.paintId,tireCount:this.lastWheelTireCount,accessoriesVisible:t,companyText:this.decalText,framesRendered:this.framesRendered,orbitYaw:+this.yaw.toFixed(3),orbitPitch:+this.pitch.toFixed(3),sceneMeshes:this.scene?.meshes.length??0,sceneMaterials:this.scene?.materials.length??0,studioBackdrop:this.studioBackdrop,studioBackdropMeshes:this.studioBackdropMeshes,studioRollUpDoors:this.studioRollUpDoors,studioToolCabinets:this.studioToolCabinets,studioPitGrates:this.studioPitGrates}}dispose(){this.disposed=!0;try{this.engine?.stopRenderLoop()}catch{}try{this.scene?.dispose()}catch{}try{this.engine?.dispose()}catch{}this.engine=null,this.scene=null}}const ua=`
#careerModal{position:fixed;top:10px;left:10px;right:10px;bottom:10px;width:auto;max-width:none;box-sizing:border-box;display:none;flex-direction:column;background:linear-gradient(160deg,rgba(8,17,25,.985),rgba(7,14,21,.99));border:1px solid rgba(240,200,90,.5);border-radius:16px;padding:14px 18px;color:#edf5fb;box-shadow:0 24px 80px rgba(0,0,0,.74);backdrop-filter:blur(10px);pointer-events:auto;z-index:27}
#cmHeader{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
#cmHeader h2{margin:0;font-size:19px;letter-spacing:.3px}
#cmSummary{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:9px 14px;border-radius:11px;background:linear-gradient(90deg,rgba(240,200,90,.14),rgba(255,255,255,.04));border:1px solid rgba(240,200,90,.26);margin-bottom:8px;font-size:12.5px;flex-wrap:wrap}
#cmMoney{font-size:22px;font-weight:900;color:#9df2c0;font-variant-numeric:tabular-nums;letter-spacing:.3px}
#cmTabs{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;margin-bottom:9px}
.cmTabBtn{padding:8px 5px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.055);color:#cbe0ee;font-size:12px;font-weight:800;cursor:pointer;text-align:center;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cmTabBtn:hover{background:rgba(255,255,255,.11)}
.cmTabBtn.active{background:linear-gradient(180deg,#a97a22,#75510f);border-color:#f0c85a;color:#fff;box-shadow:0 0 12px rgba(240,200,90,.22)}
#cmBody{--cmMaskCut:100%;--cmMaskFade:14px;overflow-y:auto;overflow-x:hidden;flex:1;display:flex;flex-direction:column;gap:8px;padding-right:4px;padding-bottom:26px;scroll-padding-bottom:36px;min-width:0;scrollbar-color:#3d6a86 #0c1620;scrollbar-width:thin;-webkit-mask-image:linear-gradient(to bottom,#000 0%,#000 calc(var(--cmMaskCut) - var(--cmMaskFade)),rgba(0,0,0,0) var(--cmMaskCut));mask-image:linear-gradient(to bottom,#000 0%,#000 calc(var(--cmMaskCut) - var(--cmMaskFade)),rgba(0,0,0,0) var(--cmMaskCut))}
#cmBody>*{flex-shrink:0}
#cmBody::-webkit-scrollbar{width:9px}
#cmBody::-webkit-scrollbar-track{background:#0c1620;border-radius:6px}
#cmBody::-webkit-scrollbar-thumb{background:#3d6a86;border-radius:6px;border:2px solid #0c1620}
#cmImportStatus{font-size:11.5px;min-height:16px;margin-top:2px;color:#9df2c0}
#cmImportStatus.err{color:#ffb0a0}
.cmDashGrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:4px}
.cmDashKpi{padding:9px 11px;border-radius:10px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.1)}
.cmDashKpi span{display:block;font-size:9.5px;letter-spacing:.06em;text-transform:uppercase;color:#8fb5cc;margin-bottom:3px}
.cmDashKpi b{font-size:16.5px;color:#ffe29a;font-variant-numeric:tabular-nums}
.cmSlotGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.cmSlotGrid .cmCard{align-items:flex-start;flex-direction:column;gap:8px}
.cmSlotGrid .cmRowBtns{align-self:flex-end}
.cmCard{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 11px;border-radius:9px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.11)}
.cmCard.equipped{border-color:#f0c85a;background:rgba(160,120,30,.16)}
.cmCard.locked{opacity:.62}
.cmCardCol{display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;gap:6px}
.cmTitle{font-weight:800;font-size:13px;color:#fff}
.cmSub{font-size:11px;color:#b8d4e6;margin-top:2px;line-height:1.35}
.cmPill{display:inline-block;padding:1px 6px;border-radius:4px;background:rgba(255,255,255,.1);color:#e6f2fa;font-weight:700;font-size:10.5px;margin:2px 3px 0 0}
.cmPill.gold{background:rgba(240,200,90,.18);color:#ffe29a;border:1px solid rgba(240,200,90,.35)}
.cmPill.green{background:rgba(46,196,120,.18);color:#9bf2c6;border:1px solid rgba(100,224,162,.4)}
.cmBtn{padding:6px 10px;border-radius:7px;border:0;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap;background:linear-gradient(180deg,#e0a326,#b37a12);color:#13171c}
.cmBtn.alt{background:#216e9a;color:#fff}
.cmBtn.danger{background:#8c2f26;color:#fff}
.cmBtn.equipped{background:rgba(48,200,124,.22);border:1px solid #5ee29c;color:#9df5c8}
.cmBtn:disabled{opacity:.42;cursor:not-allowed}
.cmSectionLabel{font-size:11px;font-weight:800;color:#f0c85a;letter-spacing:.7px;margin:7px 0 2px;text-transform:uppercase}
.cmRowBtns{display:flex;gap:6px;flex-wrap:wrap}
.cmSlotStats{display:flex;flex-wrap:wrap;gap:3px 8px;margin-top:4px;font-size:10.5px;color:#b8d4e6;font-variant-numeric:tabular-nums}
.cmSlotStats b{color:#ffe08a}
.cmActiveBadge{display:inline-block;padding:2px 7px;border-radius:5px;background:rgba(46,196,120,.18);border:1px solid rgba(100,224,162,.5);color:#9bf2c6;font-size:10.5px;font-weight:800;white-space:nowrap}
.cmGrid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;align-items:start}
.cmGrid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;align-items:start}
.cmConfigLayout{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(360px,.88fr);gap:12px;min-height:0}
.cmPreviewCard{position:relative;border-radius:12px;overflow:hidden;border:1px solid rgba(118,196,238,.35);background:#08121a;display:flex;flex-direction:column}
#cmTruckPreviewHost{position:relative;width:100%;height:min(48vh,430px);min-height:300px;background:radial-gradient(circle at 50% 35%,#132532,#07111a 72%)}
#cmTruckPreviewCanvas{width:100%;height:100%;display:block;touch-action:none;cursor:grab}
#cmTruckPreviewCanvas:active{cursor:grabbing}
.cmPreviewHint{padding:6px 10px;font-size:11px;color:#a9cbe0;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;border-top:1px solid rgba(255,255,255,.08)}
.cmPreviewBadges{display:flex;flex-wrap:wrap;gap:4px;padding:0 10px 8px}
.cmConfigPanel{--cmMaskCut:100%;--cmMaskFade:12px;display:flex;flex-direction:column;gap:6px;min-width:0;max-height:min(62vh,590px);overflow-y:auto;padding-right:4px;padding-bottom:28px;scroll-padding-bottom:36px;scrollbar-color:#3d6a86 #0c1620;scrollbar-width:thin;-webkit-mask-image:linear-gradient(to bottom,#000 0%,#000 calc(var(--cmMaskCut) - var(--cmMaskFade)),rgba(0,0,0,0) var(--cmMaskCut));mask-image:linear-gradient(to bottom,#000 0%,#000 calc(var(--cmMaskCut) - var(--cmMaskFade)),rgba(0,0,0,0) var(--cmMaskCut))}
.cmOptGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.cmOptBtn{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:7px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.045);color:#e8f3fa;cursor:pointer;text-align:left;font-size:11.5px;font-weight:700}
.cmOptBtn:hover{border-color:rgba(118,196,238,.55)}
.cmOptBtn.active{border-color:#f0c85a;background:rgba(160,120,30,.2);color:#fff}
.cmOptBtn small{font-weight:600;color:#a8c6da;font-size:10px}
.cmOptBtn .cmOptPrice{color:#ffe08a;font-weight:800;font-size:10.5px}
.cmSwatch{width:26px;height:26px;border-radius:7px;border:2px solid rgba(255,255,255,.35);flex-shrink:0;position:relative;overflow:hidden}
.cmSwatchStripe{position:absolute;bottom:0;left:0;right:0;height:8px}
.cmInputRow{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.cmTextInput{flex:1;min-width:170px;padding:6px 9px;border-radius:7px;border:1px solid rgba(255,255,255,.22);background:rgba(4,12,19,.82);color:#fff;font-size:12px;font-weight:700}
.cmSelect{padding:5px 7px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:rgba(6,16,25,.92);color:#e8f4ff;font-size:11px;font-weight:700;max-width:220px}
.cmLedgerTable{width:100%;border-collapse:collapse;font-size:11.5px;font-variant-numeric:tabular-nums}
.cmLedgerTable th{text-align:left;color:#8fb5cc;font-weight:800;font-size:10px;letter-spacing:.04em;padding:5px 6px;border-bottom:1px solid rgba(255,255,255,.12);white-space:nowrap}
.cmLedgerTable td{padding:5px 6px;border-bottom:1px solid rgba(255,255,255,.07);white-space:nowrap}
.cmLedgerTable td.num,.cmLedgerTable th.num{text-align:right}
.cmLedgerTable tr.total td{font-weight:900;color:#ffe29a;border-top:1px solid rgba(240,200,90,.35);border-bottom:none}
.cmPos{color:#9df2c0}
.cmNeg{color:#ffb0a0}
.cmBadgeRow{display:flex;flex-wrap:wrap;gap:4px;margin-top:3px}
.cmGarageSlotRow{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:4px 7px;border-radius:6px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);font-size:11px}
.cmGarageSlotRow.empty{opacity:.72;border-style:dashed}
.cmSlotDots{letter-spacing:2px;color:#f0c85a;font-size:13px}
.cmHqBanner{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border-radius:10px;background:linear-gradient(90deg,rgba(12,79,60,.55),rgba(12,48,74,.35));border:1px solid rgba(110,220,165,.32);flex-wrap:wrap}
.cmHqBanner b{color:#fff8e6;font-size:14px}
.cmTrendCard{display:flex;flex-direction:column;gap:4px;padding:6px 9px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)}
.hqTrendSvg{width:100%;max-width:680px;height:auto;display:block;border-radius:10px;border:1px solid rgba(120,175,210,.18);background:#07151f}
.cmTrendSummary{display:flex;flex-wrap:wrap;gap:5px 14px;font-size:11px;color:#b8d4e6;font-variant-numeric:tabular-nums}
.cmTrendSummary b{color:#ffe29a}
.cmSpecList{display:flex;flex-direction:column;gap:3px;margin-top:3px}
.cmSpecRow{display:flex;justify-content:space-between;align-items:center;gap:5px;padding:3px 6px;border-radius:5px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);font-size:10px;line-height:1.3}
.cmSpecName{min-width:0;overflow:hidden;text-overflow:ellipsis}
.cmSpecMiniBtn{padding:2px 6px;border-radius:5px;border:1px solid rgba(240,200,90,.4);background:rgba(240,200,90,.16);color:#ffe29a;font-size:9.5px;font-weight:800;cursor:pointer;white-space:nowrap}
.cmSpecMiniBtn:disabled{opacity:.4;cursor:not-allowed}
.cmLiveryRow{display:flex;gap:5px;flex-wrap:wrap;margin-top:4px}
.cmLiveryBtn{display:flex;flex-direction:column;align-items:center;gap:2px;padding:4px 6px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.045);color:#dcebf5;font-size:9.5px;font-weight:700;cursor:pointer}
.cmLiveryBtn:hover{border-color:rgba(118,196,238,.55)}
.cmLiveryBtn.active{border-color:#f0c85a;background:rgba(160,120,30,.22);color:#fff}
.cmLiverySwatch{width:34px;height:17px;border-radius:4px;border:1px solid rgba(255,255,255,.35);position:relative;overflow:hidden;display:block}
.cmLiverySwatch span{position:absolute;left:0;right:0;bottom:0;height:6px}
.cmTraitCard{padding:7px 9px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)}
.cmTraitCard .cmTitle{font-size:12px}
.cmTraitCard .cmSub{margin-top:1px}
[data-clip-hidden="1"]{visibility:hidden!important}
@media (max-width:980px){.cmConfigLayout{grid-template-columns:1fr}.cmDashGrid{grid-template-columns:1fr 1fr}.cmSlotGrid{grid-template-columns:1fr}.cmGrid3{grid-template-columns:1fr}.cmOptGrid{grid-template-columns:1fr}}
@media (max-width:760px){#careerModal{top:6px;left:6px;right:6px;bottom:6px;padding:10px 11px}#cmTabs{grid-template-columns:repeat(3,1fr)}.cmDashGrid{grid-template-columns:1fr 1fr}.cmGrid2{grid-template-columns:1fr}}
`,ge=$=>String(Math.round($)).replace(/\B(?=(\d{3})+(?!\d))/g,","),L=$=>`NT$ ${ge($)}`,pt=$=>String($).padStart(2,"0");function re($){const t=Math.max(0,Math.floor($||0)),e=Math.floor(t/3600),a=Math.floor(t%3600/60),n=t%60;return e>0?`${e}h ${pt(a)}m`:a>0?`${a}m ${pt(n)}s`:`${n}s`}function le($){if(!$||!Number.isFinite($))return"—";const t=new Date($);return`${t.getFullYear()}/${pt(t.getMonth()+1)}/${pt(t.getDate())} ${pt(t.getHours())}:${pt(t.getMinutes())}`}function Q($){return`${$>=0?"+":"-"}NT$ ${ge(Math.abs($))}`}class ga{constructor(t){this.open=!1,this.activeTab="overview",this.lastProfile=null,this.lastDebug=null,this.callbacks=null,this.preview=null,this.previewInitError="",this.bodyClipGuard=null,this.panelClipGuard=null;const e=document.createElement("div");e.id="careerModal",e.innerHTML=`
      <div id="cmHeader">
        <h2>🏢 榮聯貨運 · 公司總部 COMPANY HQ</h2>
        <button class="setBtn" id="cmCloseBtn" type="button">✕ 關閉 Close (7)</button>
      </div>
      <div id="cmSummary">
        <div id="cmMoney">NT$ 5,000</div>
        <div id="cmSummaryText">—</div>
      </div>
      <div id="cmTabs">
        <button class="cmTabBtn active" data-tab="overview" type="button">🏢 公司總覽<br><span style="font-weight:600;font-size:10px;opacity:.8">Overview / HQ</span></button>
        <button class="cmTabBtn" data-tab="trucks" type="button">🏭 車庫與車隊<br><span style="font-weight:600;font-size:10px;opacity:.8">Garages &amp; Fleet</span></button>
        <button class="cmTabBtn" data-tab="configurator" type="button">🛠 3D 車輛改裝廠<br><span style="font-weight:600;font-size:10px;opacity:.8">3D Configurator</span></button>
        <button class="cmTabBtn" data-tab="drivers" type="button">🧑‍✈️ 司機與調度<br><span style="font-weight:600;font-size:10px;opacity:.8">Drivers &amp; Dispatch</span></button>
        <button class="cmTabBtn" data-tab="bank" type="button">🏦 銀行貸款<br><span style="font-weight:600;font-size:10px;opacity:.8">Bank &amp; Loans</span></button>
        <button class="cmTabBtn" data-tab="saves" type="button">💾 存檔管理<br><span style="font-weight:600;font-size:10px;opacity:.8">Saves</span></button>
      </div>
      <div id="cmBody"></div>
    `,t.appendChild(e),this.root=e,this.moneyEl=e.querySelector("#cmMoney"),this.summaryEl=e.querySelector("#cmSummaryText"),this.bodyEl=e.querySelector("#cmBody"),this.tabBtns=e.querySelectorAll(".cmTabBtn"),this.previewCanvas=document.createElement("canvas"),this.previewCanvas.id="cmTruckPreviewCanvas",this.previewCanvas.width=900,this.previewCanvas.height=430,this.tabBtns.forEach(a=>a.addEventListener("click",()=>this.setTab(a.dataset.tab??"overview"))),this.bodyClipGuard=Wt(this.bodyEl,".cmCard, .cmTableWrap"),this.bodyEl.addEventListener("scroll",()=>this.applyDynamicScrollMask(this.bodyEl),{passive:!0}),typeof window<"u"&&window.addEventListener("resize",()=>{this.open&&this.syncScrollMasks()}),e.querySelector("#cmCloseBtn").addEventListener("click",()=>this.callbacks?.onClose()),this.bodyEl.addEventListener("click",a=>this.onBodyClick(a)),this.root.addEventListener("change",a=>this.onRootChange(a)),this.root.addEventListener("keydown",a=>{a.key==="Enter"&&a.target?.id==="cmCompanyInput"&&(a.preventDefault(),this.applyCompanyInput())})}setCallbacks(t){this.callbacks=t}normalizeTab(t){return t==="hire"?"drivers":t==="achievements"?"overview":t==="overview"||t==="trucks"||t==="configurator"||t==="drivers"||t==="bank"||t==="saves"?t:"overview"}setTab(t){const e=this.normalizeTab(t);this.activeTab=e,this.tabBtns.forEach(a=>a.classList.toggle("active",a.dataset.tab===e)),this.render()}setOpen(t,e,a){this.open=t,e&&(this.lastProfile=e),a&&(this.lastDebug=a),this.root.style.display=t?"flex":"none",t?this.render():this.preview?.setActive(!1)}refresh(t){t&&(this.lastProfile=t),this.open&&this.render()}getPreviewTelemetry(){return this.preview?this.preview.getTelemetry():null}getActiveTab(){return this.normalizeTab(this.activeTab)}ensurePreview(){if(!(this.preview||this.previewInitError))try{this.preview=new ha(this.previewCanvas),this.preview.setOnLoaded(()=>{const t=this.root.querySelector("#cmPreviewStatus");t&&(t.textContent="✅ 3D 預覽已載入 — 可拖曳環繞・滾輪縮放 Live 3D ready")})}catch(t){this.previewInitError=String(t)}}applyDynamicScrollMask(t){if(!t)return;const e=t.getBoundingClientRect();if(e.height<4)return;const a=e.top+t.clientTop,n=a+t.clientHeight,r=Array.from(t.children);let o=null,i=-1/0;for(const s of r){const l=getComputedStyle(s);if(l.display==="none"||l.position==="absolute"||l.position==="sticky")continue;const c=s.getBoundingClientRect();if(!(c.height<1)){if(c.bottom<=n+.5&&c.top>=a-.5)c.bottom>i&&(i=c.bottom);else if(c.top>=a-.5&&c.top<n-.5&&c.bottom>n+.5){if(c.height>t.clientHeight*.72)continue;o=s;break}}}if(t.scrollHeight<=t.clientHeight+1){t.style.setProperty("--cmMaskCut","100%"),t.style.setProperty("--cmMaskFade","0px"),t.dataset.maskCutPx=String(Math.round(t.clientHeight));return}if(o){const s=Math.max(0,o.getBoundingClientRect().top-a),l=Math.max(0,o.getBoundingClientRect().top-i),c=Math.min(10,l);t.style.setProperty("--cmMaskCut",`${s.toFixed(1)}px`),t.style.setProperty("--cmMaskFade",`${c.toFixed(1)}px`),t.dataset.maskCutPx=s.toFixed(1)}else t.style.setProperty("--cmMaskCut","100%"),t.style.setProperty("--cmMaskFade","14px"),t.dataset.maskCutPx=String(Math.round(t.clientHeight))}syncScrollMasks(){this.applyDynamicScrollMask(this.bodyEl);const t=this.root.querySelector(".cmConfigPanel");t&&(this.applyDynamicScrollMask(t),t.dataset.maskBound||(t.dataset.maskBound="1",t.addEventListener("scroll",()=>this.applyDynamicScrollMask(t),{passive:!0})),this.panelClipGuard?this.panelClipGuard.update():this.panelClipGuard=Wt(t,".cmOptBtn, .cmCard, .cmInputRow, .cmSectionLabel")),this.bodyClipGuard?.update()}render(){const t=this.lastProfile;if(!t)return;const e=t.phase6;this.moneyEl.textContent=L(t.money);const a=e.bank.monthsElapsed+1,n=zt(e.ownedGarages,e.garageSlots);this.bodyEl.classList.remove("cmDashboard"),this.summaryEl.textContent=`Lv.${t.career.level} · ${t.lifetime.deliveries} 趟 · 遊玩 ${re(t.lifetime.playTimeSec??0)} · 第 ${a} 個月至第 ${e.economyDayProgress+1}/30 天 · 本金 ${L(e.bank.loanPrincipalNT)} · 車輛 ${e.trucksOwned.length} · 車庫 ${e.ownedGarages.length} 座/${n} 車位 · 司機 ${e.hiredDrivers.length}`;const r=this.normalizeTab(this.activeTab);this.preview?.setActive(r==="configurator"&&this.open),r==="overview"?this.renderOverview(t):r==="trucks"?this.renderTrucks(t):r==="configurator"?this.renderConfigurator(t):r==="drivers"?this.renderDrivers(t):r==="bank"?this.renderBank(t):this.renderSaves(t),this.syncScrollMasks(),typeof requestAnimationFrame<"u"&&requestAnimationFrame(()=>this.syncScrollMasks())}renderOverview(t){const e=t.phase6,a=e.fleetLedgerDay,n=It(e,a),r=zt(e.ownedGarages,e.garageSlots),o=Xt.find(p=>!e.ownedGarages.includes(p.id)),i=Vt(t.garage.equippedChassis),s=Kt(e.ownedGarages,e.garageSlots,e.hiredDrivers),l=new Set(e.achievements),c=a%7,d=Yt.slice(0,8).map(p=>{const v=l.has(p.id);return`<div class="cmCard ${v?"equipped":"locked"}">
        <div><div class="cmTitle">${v?"🏆":"🔒"} ${p.nameZh} <span style="color:#9fc6e8;font-size:10.5px">${p.nameEn}</span></div>
        <div class="cmSub">${p.descZh}</div></div>
        <span class="cmPill ${v?"green":""}">${v?"已解鎖":"未解鎖"}</span>
      </div>`}).join("");this.bodyEl.innerHTML=`
      <div class="cmHqBanner">
        <div><b>🏢 ${t.garage.companyName||"榮聯貨運 RONG-LIAN"}</b>
          <div class="cmSub">花東雙走廊貨運總部 · 台11線海岸／台9線縱谷 · 自營車庫 ${e.ownedGarages.length} 座（${r} 車位）</div></div>
        <div class="cmRowBtns">
          <span class="cmPill gold">🚛 ${xt(e.currentTruckModel).nameZh}</span>
          <span class="cmPill">⚙ ${i.nameZh}</span>
          <span class="cmPill">🎨 ${Mt(t.garage.equippedPaint).nameZh}</span>
        </div>
      </div>
      <div class="cmSectionLabel">公司營運總覽 Company HQ Overview</div>
      <div class="cmDashGrid">
        <div class="cmDashKpi"><span>帳戶現金 CASH</span><b>${L(t.money)}</b></div>
        <div class="cmDashKpi"><span>今日車隊淨利 TODAY NET</span><b class="${n.totals.netProfitNT>=0?"cmPos":"cmNeg"}">${Q(n.totals.netProfitNT)}</b></div>
        <div class="cmDashKpi"><span>今日貨運收入 GROSS</span><b>${L(n.totals.grossIncomeNT)}</b></div>
        <div class="cmDashKpi"><span>司機出勤 ACTIVE DRIVERS</span><b>${n.totals.assignedDrivers}/${Math.max(1,n.totals.activeDrivers)}</b></div>
        <div class="cmDashKpi"><span>自有車庫 GARAGES</span><b>${e.ownedGarages.length} 座 · ${r} 車位</b></div>
        <div class="cmDashKpi"><span>車隊卡車 FLEET TRUCKS</span><b>${e.trucksOwned.length} 輛</b></div>
        <div class="cmDashKpi"><span>駕駛等級 LEVEL</span><b>Lv.${t.career.level}</b></div>
        <div class="cmDashKpi"><span>完成趟次 DELIVERIES</span><b>${t.lifetime.deliveries}</b></div>
      </div>
      <div class="cmSectionLabel">近 7 日營運趨勢 7-Day Revenue · Fuel · Net Trend</div>
      ${this.renderFleetTrendCard(e)}
      <div class="cmSectionLabel">今日調度財務帳 Daily Dispatch Ledger — 第 ${a+1} 駕駛日（${_t[c]} ${Ut[c]}）</div>
      ${this.renderLedgerHtml(n,!0)}
      <div class="cmGrid2">
        <div class="cmCard cmCardCol">
          <div class="cmTitle">🏭 車庫配置 Garage Snapshot</div>
          ${s.map(p=>`<div class="cmGarageSlotRow ${p.owned?"":"empty"}">
            <span>${p.garageNameZh} <span style="opacity:.65">${p.garageNameEn}</span></span>
            <span>${p.owned?`<span class="cmSlotDots">${"●".repeat(p.slots)}${"○".repeat(ft-p.slots)}</span> ${p.slots}/${ft}`:"未購置 Not Owned"}</span>
          </div>`).join("")}
          ${o?`<div class="cmSub">建議拓展：${o.cityZh} ${o.nameZh}（${L(o.purchaseCostNT)}）— 前往「車庫與車隊」分頁購置。</div>`:'<div class="cmSub">三座區域車庫皆已啟用，可升級至 3 車位擴大車隊。</div>'}
        </div>
        <div class="cmCard cmCardCol">
          <div class="cmTitle">🏦 本月財務摘要 Monthly Position</div>
          <div class="cmSub">銀行貸款本金 ${L(e.bank.loanPrincipalNT)} · 月息 1.5% · 累計已付利息 ${L(e.bank.totalInterestPaidNT)}</div>
          <div class="cmSub">今日油料 ${L(n.totals.fuelCostNT)} · 司機薪資 ${L(n.totals.driverWageNT)} · 保養 ${L(n.totals.maintenanceNT)}</div>
          <div class="cmSub">平均油耗與保修已依指派卡車馬力自動計入每日帳；月底另結算保險、車庫維護與貸款利息。</div>
          <div class="cmRowBtns"><button class="cmBtn alt" data-act="jumpBank" type="button">🏦 銀行貸款</button><button class="cmBtn" data-act="jumpConfigurator" type="button">🛠 3D 改裝廠</button><button class="cmBtn alt" data-act="jumpDrivers" type="button">🧑‍✈️ 司機調度</button></div>
        </div>
      </div>
      <div class="cmSectionLabel">成就進度 Achievements（${l.size}/${Yt.length}）</div>
      <div class="cmGrid2">${d}</div>
    `}renderFleetTrendCard(t){const e=Ae(t),a=e.reduce((i,s)=>i+s.grossNT,0),n=e.reduce((i,s)=>i+s.fuelNT,0),r=e.reduce((i,s)=>i+s.netNT,0),o=Math.round(r/Math.max(1,e.length));return`<div class="cmTrendCard">
      ${Ne(e)}
      <div class="cmTrendSummary">
        <span>7 日合計營收 <b>${L(a)}</b></span>
        <span>7 日合計油料 <b>${L(n)}</b></span>
        <span>7 日合計淨利 <b class="${r>=0?"cmPos":"cmNeg"}">${Q(r)}</b></span>
        <span>平均日淨利 <b>${Q(o)}</b></span>
        <span>實際結算日 <b>${e.filter(i=>i.source==="history").length}/7</b></span>
      </div>
    </div>`}renderLedgerHtml(t,e=!1){const a=t.drivers;if(a.length===0)return`<div class="cmCard"><div><div class="cmTitle">尚未聘用司機</div>
        <div class="cmSub">前往「司機與調度」分頁聘用司機，並指派至自有車庫車位與車隊卡車，即會每日模擬花東貨運班次並產出逐日損益帳。</div></div></div>`;const n=a.map(o=>{const i=o.netProfitNT>=0?"cmPos":"cmNeg";return`<tr>
        <td><b>${o.driverNameZh}</b> <span style="opacity:.65">${o.driverNameEn}</span><br><span style="font-size:10px;color:#9bbdd3">${o.assigned?`${o.garageNameZh} ${o.slotIndex}號位 · ${o.truckNameZh} · ${o.routeLabelZh}`:o.routeLabelZh} · 專長 ${o.primarySpecialtyZh}</span></td>
        <td class="num">${o.assigned?`${o.distanceKm.toFixed(1)} km`:"—"}</td>
        <td class="num cmPos">${L(o.grossIncomeNT)}</td>
        <td class="num cmNeg">${L(o.fuelCostNT)}</td>
        <td class="num cmNeg">${L(o.driverWageNT)}</td>
        <td class="num cmNeg">${L(o.maintenanceNT)}</td>
        <td class="num ${i}"><b>${Q(o.netProfitNT)}</b></td>
      </tr>`}).join(""),r=t.totals;return`<div class="cmTableWrap" style="overflow-x:auto"><table class="cmLedgerTable">
      <thead><tr><th>司機 / 班次 DRIVER · SHIFT</th><th class="num">里程 KM</th><th class="num">貨運收入 GROSS</th><th class="num">油料 FUEL</th><th class="num">司機薪資 WAGE</th><th class="num">保修 MAINT</th><th class="num">淨利 NET</th></tr></thead>
      <tbody>${n}
        <tr class="total"><td>合計 TOTAL（${r.assignedDrivers}/${r.activeDrivers} 出勤 · ${r.totalDistanceKm.toFixed(1)} km · 專長加成 ${Q(r.specialtyBoostNT)}）</td><td class="num">${r.totalDistanceKm.toFixed(1)}</td><td class="num">${L(r.grossIncomeNT)}</td><td class="num">${L(r.fuelCostNT)}</td><td class="num">${L(r.driverWageNT)}</td><td class="num">${L(r.maintenanceNT)}</td><td class="num">${Q(r.netProfitNT)}</td></tr>
      </tbody>
    </table></div>`}renderTrucks(t){const e=t.phase6,a=zt(e.ownedGarages,e.garageSlots),r=Kt(e.ownedGarages,e.garageSlots,e.hiredDrivers).map(s=>{const l=ue(s.garageId),c=s.owned?`${"●".repeat(s.slots)}${"○".repeat(ft-s.slots)}`:"○○○",d=s.owned?s.slots<ft&&s.nextUpgradeCostNT!==null?`<button class="cmBtn" data-act="garageUpgrade" data-id="${s.garageId}" type="button">升級 ${s.slots+1} 車位 ${L(s.nextUpgradeCostNT)}</button>`:'<span class="cmPill green">已滿 3 車位 MAX</span>':`<button class="cmBtn" data-act="garage" data-id="${s.garageId}" type="button">購置車庫 ${L(l.purchaseCostNT)}</button>`,p=s.owned?s.assignments.map(v=>`<div class="cmGarageSlotRow ${v.driverId?"":"empty"}">
            <span>車位 ${v.slotIndex+1} · ${v.driverId?`🧑‍✈️ <b>${v.driverNameZh}</b> — ${v.truckNameZh}`:"空車位 Open Bay"}</span>
            <span>${v.driverId?"出勤中":"可調度"}</span>
          </div>`).join(""):'<div class="cmSub">尚未購置 — 購置後可在 3D 世界看到自有車庫招牌與暖色車位照明，並可升級至 3 車位。</div>';return`<div class="cmCard cmCardCol ${s.owned?"equipped":""}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;width:100%">
          <div>
            <div class="cmTitle">🏭 ${l.nameZh} <span style="color:#9fc6e8;font-size:11px">${l.nameEn}</span></div>
            <div class="cmSub">${l.cityZh} · ${l.corridorZh} · 每月維護 ${L(l.monthlyUpkeepNT)} · 車位 <span class="cmSlotDots">${c}</span> ${s.slots}/${ft}</div>
          </div>
          ${d}
        </div>
        ${p}
      </div>`}).join(""),o=ze.map(s=>{const l=e.trucksOwned.includes(s.id),c=e.currentTruckModel===s.id,d=Ie(e.currentTruckModel,t.lifetime.deliveries),p=Math.max(0,s.priceNT-d),v=c?'<button class="cmBtn equipped" disabled type="button">目前車輛 Current</button>':l?`<button class="cmBtn alt" data-act="truck" data-id="${s.id}" type="button">切換車輛 Select</button>`:`<button class="cmBtn" data-act="truck" data-id="${s.id}" type="button">購買 ${L(p)}</button>`;return`<div class="cmCard cmCardCol ${c?"equipped":""}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;width:100%">
          <div><div class="cmTitle">${s.nameZh} <span style="color:#9fc6e8;font-size:11px">${s.nameEn}</span></div>
          <div class="cmSub">${s.descZh}</div>
          <div><span class="cmPill">${s.hp} hp</span><span class="cmPill">${s.torqueNm.toLocaleString()} Nm</span><span class="cmPill">油耗 ×${s.fuelMult.toFixed(2)}</span><span class="cmPill">售價 ${L(s.priceNT)}</span></div>
          ${l&&!c?"":`<div class="cmSub">以現行 ${xt(e.currentTruckModel).nameZh} 以舊換新可抵 ${L(d)}</div>`}
          </div>${v}
        </div>
      </div>`}).join(""),i=xe.map(s=>{const l=ve(e.ownedTrailers,s.id),c=!!l,d=l?Dt.find(v=>v.id===l.liveryId)??Dt[0]:null,p=l?Dt.map(v=>`<button class="cmLiveryBtn ${l.liveryId===v.id?"active":""}" data-act="trailerLivery" data-id="${s.id}" data-livery="${v.id}" type="button" title="${v.nameZh} ${v.nameEn} — ${v.descZh}">
            <span class="cmLiverySwatch" style="background:${v.primaryHex}"><span style="background:${v.accentHex};border-top:2px solid ${v.stripeHex}"></span></span>
            ${v.nameZh}${l.liveryId===v.id?" ✓":""}
          </button>`).join(""):"";return`<div class="cmCard cmCardCol ${c?"equipped":""}" data-owned-trailer="${s.id}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;width:100%">
          <div>
            <div class="cmTitle">🧰 ${s.nameZh} <span style="color:#9fc6e8;font-size:11px">${s.nameEn}</span></div>
            <div class="cmSub">${s.descZh}</div>
            <div><span class="cmPill">${s.cargoClassZh}</span><span class="cmPill">載重 ${s.capacityTonnes} t</span><span class="cmPill">月維護 ${L(s.monthlyUpkeepNT)}</span></div>
          </div>
          ${c?'<span class="cmPill green">已擁有 · 4 塗裝</span>':`<button class="cmBtn" data-act="buyTrailer" data-id="${s.id}" type="button">購置 ${L(s.priceNT)}</button>`}
        </div>
        ${c&&d?`<div class="cmSub">目前塗裝：<b>${d.nameZh} ${d.nameEn}</b> · 4 種車身塗裝可即時切換（Cargo Market 自有拖車合約）</div><div class="cmLiveryRow">${p}</div>`:'<div class="cmSub">購置後解鎖對應的 Cargo Market 自有拖車合約，並可切換 4 種塗裝（榮聯海青／太平洋深藍／縱谷晨曦金／玉石白綠）。</div>'}
      </div>`}).join("");this.bodyEl.innerHTML=`
      <div class="cmSectionLabel">區域車庫 Regional Garages（花蓮港・玉里・富岡臺東 · 1→3 車位 · 共 ${a} 車位）</div>
      <div class="cmGrid3">${r}</div>
      <div class="cmSectionLabel">車隊卡車 Truck Models（同一 COE 駕駛艙，動力／油耗依車型）</div>
      <div class="cmGrid2">${o}</div>
      <div class="cmSectionLabel">自有拖車 Owned Trailers（3 車型 × 4 塗裝 · Cargo Market 合約 ${e.ownedTrailers.length}/3 已擁有）</div>
      <div class="cmGrid3">${i}</div>
    `}renderConfigurator(t){const e=t.garage,a=ht.find(u=>u.id===e.equippedEngine)??ht[1],n=ut.find(u=>u.id===e.equippedGearbox)??ut[0],r=Mt(e.equippedPaint),o=Vt(e.equippedChassis),i=Ft.find(u=>u.id===e.equippedOrnament)??Ft[0],s=Se.map(u=>{const x=e.equippedChassis===u.id;return`<button class="cmOptBtn ${x?"active":""}" data-act="cfgChassis" data-id="${u.id}" type="button">
        <span>${u.nameZh} ${x?"✓":""}</span>
        <small>${u.nameEn} · ${u.axleZh}</small>
        <small>${u.tractorMassKg.toLocaleString()} kg · 抓地 ×${u.tractionScale.toFixed(2)} · 油耗 ×${u.fuelMult.toFixed(2)}</small>
      </button>`}).join(""),l=ht.map(u=>{const x=e.ownedEngines.includes(u.id),y=e.equippedEngine===u.id;return`<button class="cmOptBtn ${y?"active":""}" data-act="cfgEngine" data-id="${u.id}" type="button" ${!x&&t.money<u.priceNT?"disabled":""}>
        <span>${u.nameZh} ${y?"✓":""}</span>
        <small>${u.hp} hp · ${u.torqueNm.toLocaleString()} Nm · 油耗 ×${u.fuelMult.toFixed(2)}</small>
        <span class="cmOptPrice">${y?"裝備中 Equipped":x?"已擁有 — 點擊裝備":`購買 ${L(u.priceNT)}`}</span>
      </button>`}).join(""),c=ut.map(u=>{const x=e.ownedGearboxes.includes(u.id),y=e.equippedGearbox===u.id;return`<button class="cmOptBtn ${y?"active":""}" data-act="cfgGearbox" data-id="${u.id}" type="button" ${!x&&t.money<u.priceNT?"disabled":""}>
        <span>${u.nameZh} ${y?"✓":""}</span>
        <small>${u.nameEn} · ${u.gearCount} 速 · 終傳比 ${u.finalDriveRatio.toFixed(2)}</small>
        <span class="cmOptPrice">${y?"裝備中 Equipped":x?"已擁有 — 點擊裝備":`購買 ${L(u.priceNT)}`}</span>
      </button>`}).join(""),d=he.map(u=>{const x=e.ownedPaint.includes(u.id),y=e.equippedPaint===u.id;return`<button class="cmOptBtn ${y?"active":""}" data-act="cfgPaint" data-id="${u.id}" type="button" ${!x&&t.money<u.priceNT?"disabled":""}>
        <span style="display:flex;align-items:center;gap:7px"><span class="cmSwatch" style="background:${u.primaryHex}"><span class="cmSwatchStripe" style="background:${u.accentHex};border-top:2px solid ${u.stripeHex}"></span></span>${u.nameZh} ${y?"✓":""}</span>
        <small>${u.nameEn}</small>
        <span class="cmOptPrice">${y?"套用中 Applied":x?"已擁有 — 點擊套用":`購買 ${L(u.priceNT)}`}</span>
      </button>`}).join(""),p=Ct.map(u=>{const x=e.ownedAccessories.includes(u.id),y=e.equippedAccessories.includes(u.id);return`<button class="cmOptBtn ${y?"active":""}" data-act="cfgAccessory" data-id="${u.id}" type="button" ${!x&&t.money<u.priceNT?"disabled":""}>
        <span>${y?"✓":"＋"} ${u.nameZh}</span>
        <small>${u.nameEn}</small>
        <span class="cmOptPrice">${y?"已安裝 Mounted":x?"已擁有 — 點擊安裝":`購買 ${L(u.priceNT)}`}</span>
      </button>`}).join(""),v=Ft.map(u=>`<button class="cmOptBtn ${e.equippedOrnament===u.id?"active":""}" data-act="cfgOrnament" data-id="${u.id}" type="button">
        <span>${e.equippedOrnament===u.id?"✓ ":""}${u.nameZh}</span>
        <small>${u.nameEn}</small>
      </button>`).join("");this.bodyEl.innerHTML=`
      <div class="cmConfigLayout">
        <div class="cmPreviewCard">
          <div id="cmTruckPreviewHost"></div>
          <div class="cmPreviewHint">
            <span>🖱 拖曳環繞 · 滾輪縮放 · 自動旋轉 Live orbiting 3D tractor</span>
            <span id="cmPreviewStatus">${this.previewInitError?"⚠ WebGL 預覽不可用":this.preview?.getTelemetry().loaded?"✅ 3D 預覽已載入":"⏳ 載入 3D 模型中…"}</span>
          </div>
          <div class="cmPreviewBadges">
            <span class="cmPill gold">${o.nameZh}</span>
            <span class="cmPill">${a.hp} hp · ${a.torqueNm.toLocaleString()} Nm</span>
            <span class="cmPill">${n.nameZh}</span>
            <span class="cmPill">🎨 ${r.nameZh}</span>
            <span class="cmPill">✨ ${e.equippedAccessories.length}/${Ct.length} 套件</span>
            <span class="cmPill">🎐 ${i.nameZh}</span>
          </div>
        </div>
        <div class="cmConfigPanel">
          <div class="cmSectionLabel">引擎 Engine — 380 / 460 / 540 / 620 hp</div>
          <div class="cmOptGrid">${l}</div>
          <div class="cmSectionLabel">底盤與後軸 Chassis &amp; Rear Axles — 4×2 / 6×2 / 6×4</div>
          <div class="cmOptGrid">${s}</div>
          <div class="cmSectionLabel">變速箱 Transmission — 12-Speed Economy / Heavy-Haul</div>
          <div class="cmOptGrid">${c}</div>
          <div class="cmSectionLabel">車頭烤漆 Paint Livery</div>
          <div class="cmOptGrid">${d}</div>
          <div class="cmSectionLabel">外觀套件 Exterior Accessories</div>
          <div class="cmOptGrid">${p}</div>
          <div class="cmSectionLabel">公司車名貼 Company Decal（車門 + 車頂標題）</div>
          <div class="cmInputRow">
            <input class="cmTextInput" id="cmCompanyInput" type="text" maxlength="28" value="${this.escapeAttr(e.companyName)}" placeholder="輸入公司名稱 Enter company name" />
            <button class="cmBtn" data-act="cfgCompanyApply" type="button">套用貼紙 Apply</button>
          </div>
          <div class="cmSub">目前貼紙：<b>${this.escapeHtml(e.companyName)}</b> · DynamicTexture 同步套用至駕駛室車門與車頂標題</div>
          <div class="cmSectionLabel">車內吊飾 Cabin Charm（LHD 駕駛艙內即時顯示）</div>
          <div class="cmOptGrid">${v}</div>
        </div>
      </div>
    `;const B=this.bodyEl.querySelector("#cmTruckPreviewHost");B&&(B.appendChild(this.previewCanvas),this.previewInitError||(this.ensurePreview(),this.preview&&(this.preview.setState({chassisId:e.equippedChassis,paintId:e.equippedPaint,accessories:e.equippedAccessories,companyName:e.companyName}),this.preview.setActive(!0))))}escapeHtml(t){return String(t??"").replace(/[&<>"']/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[e])}escapeAttr(t){return this.escapeHtml(t)}renderDrivers(t){const e=t.phase6,a=e.fleetLedgerDay,n=It(e,a),r=[];for(const d of Xt){if(!e.ownedGarages.includes(d.id))continue;const p=ke(e.ownedGarages,e.garageSlots,d.id);for(let v=0;v<p;v++)r.push({value:`${d.id}:${v}`,label:`${d.nameZh} · 車位 ${v+1}`})}const o=e.trucksOwned.map(d=>({value:d,label:xt(d).nameZh})),i=e.hiredDrivers.length===0?'<div class="cmCard"><div><div class="cmTitle">尚未聘用司機 No drivers hired</div><div class="cmSub">聘用後系統會自動指派至第一個自有車庫車位與車隊卡車；您也可以手動調整車位與車輛，並培訓五項專長提升每日調度淨利。</div></div></div>':e.hiredDrivers.map(d=>{const p=d.garageId&&typeof d.slotIndex=="number"?`${d.garageId}:${d.slotIndex}`:"",v='<option value="">未指派 Unassigned</option>'+r.map(g=>`<option value="${g.value}" ${g.value===p?"selected":""}>${g.label}</option>`).join(""),B='<option value="">未指派 Unassigned</option>'+o.map(g=>`<option value="${g.value}" ${g.value===d.truckModel?"selected":""}>${g.label}</option>`).join(""),u=n.drivers.find(g=>g.driverId===d.id),x=He(d),y=Ge(Oe(d)),b=Jt.map(g=>{const N=x[g.id]??0,G=N>=Qt,q=je(N),w=t.money>=q;return`<div class="cmSpecRow" data-specialty-row="${d.id}:${g.id}">
            <span class="cmSpecName">${g.icon} <b>${g.nameZh}</b> Lv.${N}/${Qt} — ${g.perkZh}</span>
            <button class="cmSpecMiniBtn" data-act="trainSpecialty" data-driver="${d.id}" data-specialty="${g.id}" type="button" ${G||!w?"disabled":""}>${G?"MAX":`培訓 ${L(q)}`}</button>
          </div>`}).join("");return`<div class="cmCard cmCardCol ${u?.assigned?"equipped":""}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;flex-wrap:wrap">
            <div><div class="cmTitle">🧑‍✈️ ${d.nameZh} <span style="color:#9fc6e8;font-size:11px">${d.nameEn}</span></div>
            <div class="cmSub">技能 ${"⭐".repeat(d.skill)} · 月薪 ${L(d.wagePerMonthNT)} · 專長 <b>${y.nameZh} ${y.nameEn}</b> · ${d.active?"在職 Active":"停用 Inactive"} · ${u?.assigned?`今日跑班 ${u.routeLabelZh}（${u.distanceKm.toFixed(1)} km · 專長加成 ${Q(u.specialtyNetDeltaNT)}）`:u?.routeLabelZh??"待命 Standby — 無出勤"}</div></div>
            <div class="cmRowBtns">
              <button class="cmBtn alt" data-act="toggleDriverActive" data-id="${d.id}" type="button">${d.active?"停用 Pause":"啟用 Resume"}</button>
              <button class="cmBtn danger" data-act="fire" data-id="${d.id}" type="button">解僱 Fire</button>
            </div>
          </div>
          <div class="cmInputRow">
            <label class="cmSub">車庫車位 Garage bay <select class="cmSelect" data-driver-slot="${d.id}">${v}</select></label>
            <label class="cmSub">派任卡車 Fleet tractor <select class="cmSelect" data-driver-truck="${d.id}">${B}</select></label>
          </div>
          <div class="cmSpecList">${b}</div>
        </div>`}).join(""),s=Ze.map(d=>{const p=e.hiredDrivers.some(v=>v.id===d.id);return`<div class="cmCard ${p?"equipped":""}">
        <div><div class="cmTitle">${d.nameZh} <span style="color:#9fc6e8;font-size:11px">${d.nameEn}</span></div>
        <div class="cmSub">技能 ${"⭐".repeat(d.skill)} · 月薪 ${L(d.wagePerMonthNT)} · 專長 ${qe(d)}</div></div>
        ${p?'<span class="cmPill green">已聘用 Hired</span>':`<button class="cmBtn" data-act="hire" data-id="${d.id}" type="button">聘用 ${L(d.wagePerMonthNT)}</button>`}
      </div>`}).join(""),l=Jt.map(d=>`<div class="cmTraitCard" data-specialty-card="${d.id}">
      <div class="cmTitle">${d.icon} ${d.nameZh} <span style="color:#9fc6e8;font-size:10.5px">${d.nameEn}</span></div>
      <div class="cmSub">${d.descZh}</div>
    </div>`).join(""),c=a%7;this.bodyEl.innerHTML=`
      <div class="cmSectionLabel">司機與每日調度 Drivers &amp; Daily Dispatch — 第 ${a+1} 駕駛日（${_t[c]} ${Ut[c]}）</div>
      <div class="cmGrid2">
        <div class="cmCard cmCardCol"><div class="cmTitle">已聘司機與班次指派 Assigned Fleet</div>${i}</div>
        <div class="cmCard cmCardCol"><div class="cmTitle">聘用新司機 Hire Named Drivers</div>${s||'<div class="cmSub">所有司機皆已聘用。</div>'}</div>
      </div>
      <div class="cmSectionLabel">逐日財務帳 Itemized Per-Day Fleet Ledger</div>
      ${this.renderLedgerHtml(n)}
      <div class="cmSectionLabel">五項可培訓司機專長 Five Trainable Driver Specialties</div>
      <div class="cmGrid2">${l}</div>
      <div class="cmCard"><div><div class="cmTitle">調度說明 Dispatch Notes</div>
        <div class="cmSub">每位在職且已指派車庫車位與卡車的司機每駕駛日執行一趟東台灣貨運班次（台11線海岸／台9線縱谷／台11甲光豐／台30玉長），逐日計算貨運收入、油料、司機薪資與保養成本並計入公司現金；五項專長會依路線貨物與里程動態放大班次淨利。</div></div></div>
    `}renderBank(t){const e=t.phase6,a=We({ownedTrucks:e.trucksOwned.length,ownedGarages:e.ownedGarages.length,loanPrincipalNT:e.bank.loanPrincipalNT,driverWagesNT:0}),n=$e(e,e.fleetLedgerDay),r=It(e,e.fleetLedgerDay);this.bodyEl.innerHTML=`
      <div class="cmSectionLabel">銀行貸款 Bank Loan（月息 1.5% · 上限 NT$ 2,000,000）</div>
      <div class="cmCard">
        <div><div class="cmTitle">未償本金 ${L(e.bank.loanPrincipalNT)}</div>
        <div class="cmSub">每月利息 ${L(a.loanInterestNT)} · 累計已付利息 ${L(e.bank.totalInterestPaidNT)}</div></div>
      </div>
      <div class="cmRowBtns">
        <button class="cmBtn" data-act="loan" data-amt="100000" type="button">貸款 +10萬</button>
        <button class="cmBtn" data-act="loan" data-amt="500000" type="button">貸款 +50萬</button>
        <button class="cmBtn" data-act="loan" data-amt="1000000" type="button">貸款 +100萬</button>
        <button class="cmBtn alt" data-act="repay10" type="button">還款 10萬</button>
        <button class="cmBtn alt" data-act="repayAll" type="button">全部還清</button>
      </div>
      <div class="cmSectionLabel">每月固定成本 Monthly Fixed Costs（30 個駕駛日結算）</div>
      <div class="cmCard"><div>
        <div class="cmTitle">保險 + 車庫維護 + 貸款利息</div>
        <div class="cmSub">保險 ${L(a.insuranceNT)}（每車 NT$ 4,500）· 車庫 ${L(a.depotFeesNT)}（每座 NT$ 3,000）· 利息 ${L(a.loanInterestNT)}</div>
        <div class="cmSub">司機薪資、油料與保修已逐日計入「今日調度財務帳」；月底固定成本另扣。</div>
      </div></div>
      <div class="cmSectionLabel">車隊 30 日財務預估 30-Day Fleet Projection</div>
      <div class="cmDashGrid">
        <div class="cmDashKpi"><span>預估貨運收入 GROSS</span><b>${L(n.grossIncomeNT)}</b></div>
        <div class="cmDashKpi"><span>預估油料 FUEL</span><b>${L(n.fuelCostNT)}</b></div>
        <div class="cmDashKpi"><span>預估司機薪資 WAGES</span><b>${L(n.driverWageNT)}</b></div>
        <div class="cmDashKpi"><span>預估保修 MAINT</span><b>${L(n.maintenanceNT)}</b></div>
        <div class="cmDashKpi"><span>今日淨利 TODAY NET</span><b>${Q(r.totals.netProfitNT)}</b></div>
        <div class="cmDashKpi"><span>30日車隊淨利 FLEET NET</span><b class="${n.netProfitNT>=0?"cmPos":"cmNeg"}">${Q(n.netProfitNT)}</b></div>
        <div class="cmDashKpi"><span>固定成本 MONTHLY FIXED</span><b>-${L(a.totalNT)}</b></div>
        <div class="cmDashKpi"><span>月結後淨變動 EST. CHANGE</span><b class="${n.netProfitNT-a.totalNT>=0?"cmPos":"cmNeg"}">${Q(n.netProfitNT-a.totalNT)}</b></div>
      </div>
      <div class="cmCard"><div><div class="cmTitle">結算節奏 Settlement Rhythm</div>
        <div class="cmSub">每 180 秒真實駕駛 = 1 個遊戲日；每日結算 AI 司機班次損益並存檔，第 30 天自動扣繳保險、車庫維護與貸款利息。</div></div></div>
    `}renderSaves(t){const e=this.lastDebug?.slots??[],a=this.lastDebug?.activeSlotId??"",n=e.map(c=>c.id===a?{...c,money:t.money,deliveries:t.lifetime.deliveries,level:t.career.level,currentTruckModel:t.phase6.currentTruckModel,garageCount:t.phase6.ownedGarages.length,playTimeSec:t.lifetime.playTimeSec??0}:c),r=re,o=n.map(c=>{const d=c.active??c.id===this.lastDebug?.activeSlotId,p=c.updatedAt?le(c.updatedAt):"—",v=c.money!==void 0?`<div class="cmSlotStats">
            <span>Lv.<b>${c.level??1}</b></span>
            <span>💰 <b>${L(c.money??0)}</b></span>
            <span>📦 送達 <b>${c.deliveries??0}</b> 趟</span>
            <span>🚛 <b>${xt(c.currentTruckModel??"formosa_460").nameZh}</b></span>
            <span>🏭 車庫 <b>${c.garageCount??0}</b> 座</span>
            <span>⏱ 遊玩 <b>${r(c.playTimeSec??0)}</b></span>
          </div>`:"";return`<div class="cmCard ${d?"equipped":""}" data-slot-id="${c.id}">
        <div><div class="cmTitle">${c.name}</div><div class="cmSub">更新 ${p}${d?" · 目前作用中":""}</div>${v}</div>
        <div class="cmRowBtns">
          ${d?'<span class="cmActiveBadge">目前使用中 · 不可刪除</span>':`<button class="cmBtn alt" data-act="loadSlot" data-id="${c.id}" type="button">載入</button>
               <button class="cmBtn danger" data-act="delSlot" data-id="${c.id}" type="button">刪除</button>`}
        </div></div>`}).join(""),i=t.phase6,s=t.lifetime.playTimeSec??0,l=this.lastDebug?.slots?.find?.(c=>c.id===this.lastDebug?.activeSlotId)?.name??"";this.bodyEl.className="cmDashboard",this.bodyEl.innerHTML=`
      <div class="cmSectionLabel">生涯總覽 Career Dashboard${l?` — ${l}`:""}</div>
      <div class="cmDashGrid">
        <div class="cmDashKpi"><span>駕駛等級 LEVEL</span><b>Lv.${t.career.level}</b></div>
        <div class="cmDashKpi"><span>完成趟次 DELIVERIES</span><b>${t.lifetime.deliveries}</b></div>
        <div class="cmDashKpi"><span>累計里程 DISTANCE</span><b>${t.lifetime.totalDistanceKm.toFixed(1)} km</b></div>
        <div class="cmDashKpi"><span>遊玩時間 PLAYTIME</span><b>${r(s)}</b></div>
        <div class="cmDashKpi"><span>帳戶現金 CASH</span><b>${L(t.money)}</b></div>
        <div class="cmDashKpi"><span>累計收入 EARNINGS</span><b>${L(t.lifetime.totalEarningsNT)}</b></div>
        <div class="cmDashKpi"><span>自有車庫 GARAGES</span><b>${i.ownedGarages.length} 座</b></div>
        <div class="cmDashKpi"><span>成就 ACHIEVEMENTS</span><b>${i.achievements.length} 項</b></div>
      </div>
      <div class="cmSectionLabel">生涯存檔槽 Profiles（切換/匯入後自動重新整理 · 日期 YYYY/MM/DD）</div>
      <div class="cmSlotGrid">${o}</div>
      <div class="cmRowBtns"><button class="cmBtn" data-act="newSlot" type="button">＋ 新生涯存檔槽</button></div>
      <div class="cmSectionLabel">匯出 / 匯入 JSON Export · Import</div>
      <div class="cmRowBtns">
        <button class="cmBtn alt" data-act="export" type="button">⬇ 下載 JSON 存檔</button>
        <button class="cmBtn" data-act="importFile" type="button">⬆ 上傳 JSON 存檔（.json）</button>
      </div>
      <input type="file" id="cmImportFile" accept=".json,application/json" style="display:none" />
      <div id="cmImportStatus" aria-live="polite"></div>
      <div class="cmCard"><div><div class="cmSub">存檔驗證：上傳檔案會先檢查 JSON 語法、存檔結構與內嵌校驗碼（FNV-1a checksum）；目前作用中的生涯存檔受保護，無法刪除。自動存檔：每次送達、每段多腿送達、休息完成、每月結算與探索新路段時。</div></div></div>
    `}applyCompanyInput(){const t=this.root.querySelector("#cmCompanyInput");if(!t)return;const e=t.value.replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,28);e.length<2||this.callbacks?.onSetCompanyName?.(e)}onRootChange(t){const e=t.target;if(!e)return;if(e.id==="cmImportFile"){const r=e,o=r.files?.[0],i=this.root.querySelector("#cmImportStatus");if(!o)return;if(o.size>512*1024){i&&(i.textContent="❌ 檔案過大（上限 512 KB）File too large",i.className="err");return}const s=new FileReader;s.onload=()=>{const l=String(s.result??""),c=ye(l);if(!c.ok){i&&(i.textContent=`❌ 驗證失敗：${c.error??"Invalid profile file"}`,i.className="err");return}i&&(i.textContent="✅ 存檔格式與校驗碼通過 — 正在匯入並重新整理…",i.className=""),this.callbacks?.onImport(l)},s.onerror=()=>{i&&(i.textContent="❌ 讀取檔案失敗 Failed to read file",i.className="err")},s.readAsText(o),r.value="";return}if(e.id==="cmCompanyInput"){this.applyCompanyInput();return}const a=e.getAttribute("data-driver-slot");if(a){const r=e.value;if(!r)this.callbacks?.onAssignDriverSlot?.(a,"",-1);else{const[o,i]=r.split(":");this.callbacks?.onAssignDriverSlot?.(a,o,Number(i))}this.render();return}const n=e.getAttribute("data-driver-truck");if(n){const r=e.value;r&&this.callbacks?.onAssignDriverTruck?.(n,r),this.render()}}onBodyClick(t){const e=t.target.closest("button[data-act]");if(!e)return;const a=e.dataset.act;if(a==="jumpBank"){this.setTab("bank");return}if(a==="jumpConfigurator"){this.setTab("configurator");return}if(a==="jumpDrivers"){this.setTab("drivers");return}if(!this.callbacks||e.disabled)return;const n=e.dataset.id??"",r=this.callbacks;switch(a){case"loan":r.onTakeLoan(Number(e.dataset.amt??0));break;case"repay10":r.onRepayLoan(1e5);break;case"repayAll":r.onRepayLoan();break;case"truck":r.onBuyTruck(n);break;case"garage":r.onBuyGarage(n);break;case"garageUpgrade":r.onUpgradeGarage?.(n);break;case"hire":r.onHireDriver(n);break;case"fire":r.onFireDriver(n);break;case"toggleDriverActive":{const o=this.lastProfile?.phase6.hiredDrivers.find(i=>i.id===n);o&&r.onToggleDriverActive?.(n,!o.active);break}case"trainSpecialty":r.onTrainDriverSpecialty?.(e.dataset.driver??"",e.dataset.specialty);break;case"buyTrailer":r.onBuyOwnedTrailer?.(n);break;case"trailerLivery":r.onSetOwnedTrailerLivery?.(n,e.dataset.livery??"");break;case"cfgEngine":r.onSelectEngine?.(n);break;case"cfgGearbox":r.onSelectGearbox?.(n);break;case"cfgPaint":r.onSelectPaint?.(n);break;case"cfgAccessory":r.onToggleAccessory?.(n);break;case"cfgChassis":r.onSelectChassis?.(n);break;case"cfgOrnament":r.onSelectOrnament?.(n);break;case"cfgCompanyApply":this.applyCompanyInput();break;case"loadSlot":r.onLoadSlot(n);break;case"delSlot":r.onDeleteSlot(n);break;case"newSlot":r.onCreateSlot("生涯 "+le(Date.now()));break;case"export":{const o=r.onExport(),i=new Blob([o],{type:"application/json"}),s=URL.createObjectURL(i),l=document.createElement("a");l.href=s,l.download="taiwan-courier-profile.json",l.click(),setTimeout(()=>URL.revokeObjectURL(s),4e3);break}case"importFile":{this.root.querySelector("#cmImportFile")?.click();break}}this.open&&this.render()}}const fa=`
#citationModal{position:fixed;inset:0;display:none;align-items:center;justify-content:flex-end;padding-right:34px;pointer-events:auto;z-index:34;background:linear-gradient(90deg,rgba(4,8,14,.18),rgba(4,8,14,.55) 55%,rgba(4,8,14,.72))}
@media (max-width:900px){#citationModal{justify-content:center;padding-right:0;background:rgba(4,8,14,.62)}}
#citationStrobe{position:fixed;inset:0;pointer-events:none;z-index:33;display:none;box-shadow:inset 0 0 0 4px rgba(255,60,50,.75), inset 0 0 90px 20px rgba(255,50,40,.35);animation:citationStrobe 0.72s infinite alternate}
@keyframes citationStrobe{
  0%{box-shadow:inset 0 0 0 4px rgba(255,60,50,.8), inset 0 0 95px 24px rgba(255,50,40,.34)}
  49%{box-shadow:inset 0 0 0 4px rgba(255,60,50,.72), inset 0 0 95px 24px rgba(255,50,40,.3)}
  50%{box-shadow:inset 0 0 0 4px rgba(48,120,255,.85), inset 0 0 95px 24px rgba(40,110,255,.36)}
  100%{box-shadow:inset 0 0 0 4px rgba(48,120,255,.78), inset 0 0 95px 24px rgba(40,110,255,.32)}
}
#citationCard{width:min(560px,94vw);max-height:90vh;overflow-y:auto;background:#f5f1e3;color:#1b1f24;border-radius:6px;border:2px solid #1e3a63;box-shadow:0 22px 64px rgba(0,0,0,.7);padding:16px 20px 14px;font-family:"Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;transform:rotate(-0.6deg);scrollbar-color:#8a97a3 #f5f1e3;scrollbar-width:thin}
#citationCard::-webkit-scrollbar{width:8px}
#citationCard::-webkit-scrollbar-track{background:#e6e0d0}
#citationCard::-webkit-scrollbar-thumb{background:#8a97a3;border-radius:5px}
#citHeader{display:flex;gap:12px;align-items:center;border-bottom:2px double #1e3a63;padding-bottom:8px;margin-bottom:8px}
#citEmblem{width:48px;height:48px;border-radius:50%;background:#1e3a63;color:#f6f1df;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:22px;flex-shrink:0;border:2px solid #c8a64a}
#citTitle{font-size:17px;font-weight:900;letter-spacing:.04em;line-height:1.3}
#citSubtitle{font-size:10.5px;color:#49566a;margin-top:2px;letter-spacing:.03em}
.citMetaRow{display:grid;grid-template-columns:92px 1fr 92px 1fr;gap:4px 8px;font-size:11.5px;margin-bottom:8px}
.citMetaRow span{color:#5b6675}
.citMetaRow b{font-weight:800;color:#172330}
#citViolationBox{border:1px solid #b9b09a;background:#fbf8ee;border-radius:4px;padding:8px 9px;margin-bottom:8px}
.citViolationLine{display:flex;justify-content:space-between;gap:10px;font-size:12px;padding:3px 0;border-bottom:1px dashed rgba(90,80,60,.22)}
.citViolationLine:last-child{border-bottom:0}
.citViolationLine b{font-weight:900;color:#8f2019}
#citTable{width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:8px}
#citTable th{background:#1e3a63;color:#f7f2e2;text-align:left;padding:4px 7px;font-size:10.5px;letter-spacing:.04em}
#citTable td{padding:4px 7px;border-bottom:1px solid #d6cfbc}
#citTable td:last-child{text-align:right;font-variant-numeric:tabular-nums;font-weight:800}
#citTotalRow td{font-weight:900;font-size:12.5px;color:#8f2019;border-top:2px solid #1e3a63;border-bottom:0}
.citNote{font-size:10px;line-height:1.5;color:#546070;margin:4px 0 9px}
#citFooterRow{display:flex;justify-content:space-between;align-items:center;gap:10px;border-top:1px solid #c9c1ad;padding-top:8px}
#citStatus{font-size:10.5px;font-weight:800;color:#8f2019;transform:rotate(-2deg);border:2px solid #b62a1f;border-radius:4px;padding:2px 7px;opacity:.88}
#citAckBtn{padding:8px 15px;border-radius:6px;border:0;background:linear-gradient(180deg,#1e5a9c,#143e70);color:#fff;font-size:12.5px;font-weight:900;cursor:pointer;white-space:nowrap}
#citAckBtn:hover{filter:brightness(1.12)}
`;class ma{constructor(t){this.open=!1,this.lastAcknowledged=!1,this.callbacks=null;const e=document.createElement("div");e.id="citationStrobe",t.appendChild(e),this.strobe=e;const a=document.createElement("div");a.id="citationModal",a.innerHTML=`
      <div id="citationCard" role="dialog" aria-label="舉發違反道路交通管理事件通知單">
        <div id="citHeader">
          <div id="citEmblem">警</div>
          <div>
            <div id="citTitle">舉發違反道路交通管理事件通知單</div>
            <div id="citSubtitle">TAIWAN TRAFFIC CITATION &amp; ROADSIDE INSPECTION SLIP · 花蓮縣警察局交通隊</div>
          </div>
        </div>
        <div class="citMetaRow">
          <span>舉發時間 Time</span><b id="citTime">—</b>
          <span>地點 Location</span><b id="citLocation">—</b>
          <span>車號 Plate</span><b>AW-2688</b>
          <span>駕駛人 Driver</span><b>榮聯貨運 · 職業聯結車</b>
        </div>
        <div id="citViolationBox"></div>
        <table id="citTable">
          <thead><tr><th>項目 Item</th><th>金額 Amount (NT$)</th></tr></thead>
          <tbody id="citTbody"></tbody>
        </table>
        <div class="citNote">依《道路交通管理處罰條例》第 40 條（超速行駛）及第 92 條規定舉發。請於 30 日內持本單至指定金融機構繳納罰鍰；本趟酬勞結算時將自動扣除罰鍰總額。如對舉發事實有異議，得於到案日前提出陳述。</div>
        <div id="citFooterRow">
          <div id="citStatus">已開立 · ISSUED</div>
          <button id="citAckBtn" type="button">✔ 簽收確認 ACKNOWLEDGE (Enter / E)</button>
        </div>
      </div>
    `,t.appendChild(a),this.root=a,this.bodyEl=a.querySelector("#citViolationBox"),a.querySelector("#citAckBtn").addEventListener("click",()=>{this.callbacks?.onAcknowledge()})}setCallbacks(t){this.callbacks=t}setOpen(t,e){if(this.open=t,this.root.style.display=t?"flex":"none",this.strobe.style.display=t?"block":"none",t&&e){this.lastAcknowledged=!1;const a=g=>this.root.querySelector(g);a("#citLocation").textContent=e.checkpointZh;const n=e.jurisdictionZh??"花蓮縣警察局",r=a("#citSubtitle");r&&(r.textContent=`TAIWAN TRAFFIC CITATION & ROADSIDE INSPECTION SLIP · ${n}交通隊`);const o=Math.max(0,Math.round(e.issueTimeSec)),i=String(Math.floor((10.25*3600+o)/3600)%24).padStart(2,"0"),s=String(Math.floor((10.25*3600+o)%3600/60)).padStart(2,"0");a("#citTime").textContent=`${i}:${s} · ${n}`;const l=Math.max(0,Math.round(e.speedKmh-e.limitKmh)),d=(l>40?43:40)===43,p=d?12e3:1200,v=60,B=Math.min(Math.max(0,e.fineNT-p),l*v),u=!d&&p+B>2500,x=Math.max(0,e.fineNT-p),y=d&&p+Math.max(0,l-40)*600>36e3;this.bodyEl.innerHTML=`
        <div class="citViolationLine"><span>違規事實 Violation</span><b>${d?"嚴重超速行駛 Severe Speeding（第43條）":"超速行駛 Speeding（第40條）"}</b></div>
        <div class="citViolationLine"><span>限速 / 實測 Speed Limit / Recorded</span><b>${e.limitKmh} km/h · ${Math.round(e.speedKmh)} km/h（+${l}）</b></div>
        <div class="citViolationLine"><span>查核狀態 Inspection Status</span><b>${e.kind==="inspection"?"路檢攔查 · 已核對駕照與行照":"測速/攔查舉發 · 證件核對完成"}</b></div>
        <div class="citViolationLine"><span>記點 Points</span><b>${d?"違規記點 3 點 · 吊扣牌照 6 個月（第43條）":"違規記點 1 點 · 需參加道安講習（1 年內 2 次以上）"}</b></div>
      `,a("#citTbody").innerHTML=d?`
          <tr><td>第43條 嚴重超速（>+40 km/h）基本罰鍰 Base fine</td><td>NT$ ${p.toLocaleString()}</td></tr>
          <tr><td>超出 40 km/h 部分 +${Math.max(0,l-40)} km/h × NT$ 600/km</td><td>NT$ ${Math.round(x).toLocaleString()}</td></tr>
          ${y?"<tr><td>第43條法定上限調整 Statutory cap</td><td>NT$ 36,000</td></tr>":""}
          <tr><td>本趟罰單扣款 Job fines total</td><td>NT$ ${Math.round(e.fineNT).toLocaleString()}</td></tr>
          <tr id="citTotalRow"><td>應繳總額 TOTAL</td><td>NT$ ${Math.round(e.fineNT).toLocaleString()}</td></tr>
        `:`
          <tr><td>第40條 超速行駛基本罰鍰 Base fine</td><td>NT$ ${p.toLocaleString()}</td></tr>
          <tr><td>超速 ${l} km/h × NT$ ${v}/km</td><td>NT$ ${Math.round(B).toLocaleString()}</td></tr>
          ${u?"<tr><td>第40條法定罰鍰上限調整 Statutory cap</td><td>NT$ 2,500</td></tr>":""}
          <tr><td>本趟罰單扣款 Job fines total</td><td>NT$ ${Math.round(e.fineNT).toLocaleString()}</td></tr>
          <tr id="citTotalRow"><td>應繳總額 TOTAL</td><td>NT$ ${Math.round(e.fineNT).toLocaleString()}</td></tr>
        `;const b=this.root.querySelector(".citNote");b&&(b.textContent=d?"依《道路交通管理處罰條例》第 43 條第 1 項第 2 款（行車速度超過規定之最高時速 40 公里以上）及第 92 條規定舉發。請於 30 日內持本單至指定金融機構繳納罰鍰；本趟酬勞結算時將自動扣除罰鍰總額。如對舉發事實有異議，得於到案日前提出陳述。":"依《道路交通管理處罰條例》第 40 條（超速行駛）及第 92 條規定舉發。請於 30 日內持本單至指定金融機構繳納罰鍰；本趟酬勞結算時將自動扣除罰鍰總額。如對舉發事實有異議，得於到案日前提出陳述。")}}markAcknowledged(){this.lastAcknowledged=!0,this.setOpen(!1)}}function ba($){return $==="full"?"compact":$==="compact"?"minimal":"full"}function xa($){return $==="gps"?"job":$==="job"?"truck":"gps"}const va=`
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
`,de=[{id:"throttle",label:"油門 Throttle"},{id:"brake",label:"煞車/倒車 Brake·Rev"},{id:"steerLeft",label:"左轉 Steer left"},{id:"steerRight",label:"右轉 Steer right"},{id:"handbrake",label:"手煞車 Handbrake"},{id:"couple",label:"連結/脫鉤 Couple"},{id:"retarderUp",label:"液壓減速+ Retarder+"},{id:"retarderDown",label:"液壓減速- Retarder-"},{id:"cruiseToggle",label:"定速巡航 Cruise"},{id:"cruiseUp",label:"定速 +5 CC +"},{id:"cruiseDown",label:"定速 -5 CC -"},{id:"transmissionMode",label:"自/手排 Auto/Seq"},{id:"shiftUp",label:"升檔 Shift up"},{id:"shiftDown",label:"降檔 Shift down"},{id:"blinkerLeft",label:"左方向燈 Signal L"},{id:"blinkerRight",label:"右方向燈 Signal R"},{id:"hazards",label:"雙黃警示 Hazards"},{id:"lights",label:"車燈 Lights"},{id:"wipers",label:"雨刷 Wipers"},{id:"hudMirrors",label:"虛擬鏡 HUD Mirrors"},{id:"seatAdjust",label:"座椅FOV Seat/FOV"},{id:"freightMarket",label:"貨運市場 Jobs (J)"},{id:"garage",label:"車庫技能 Garage (F5)"},{id:"routeAdvisorMode",label:"導航縮放 Advisor (F3)"},{id:"routeAdvisorTab",label:"導航分頁 Tab"},{id:"lookCenter",label:"視角置中 Center look"},{id:"camera",label:"鏡頭切換 Camera"},{id:"interact",label:"裝卸/服務 Interact"},{id:"worldMap",label:"公路地圖 Map"},{id:"horn",label:"喇叭 Horn"},{id:"mute",label:"引擎靜音 Mute"},{id:"photo",label:"照片模式 Photo"},{id:"reset",label:"重置回馬路 Reset"},{id:"pause",label:"暫停設定 Pause"},{id:"career",label:"生涯銀行 Career·Bank (7)"},{id:"wiperModes",label:"雨刷4段 Wiper OFF/INT/LOW/HIGH (O)"},{id:"headlightBeam",label:"遠近光燈 Beam Low/High (Y)"},{id:"weatherCycle",label:"天氣循環 Weather Cycle (F7)"}];function ce($){const t=Math.max(0,Math.floor($||0)),e=Math.floor(t/3600),a=Math.floor(t%3600/60),n=t%60;return e>0?`${e}h ${String(a).padStart(2,"0")}m`:a>0?`${a}m ${String(n).padStart(2,"0")}s`:`${n}s`}function bt($){return String(Math.round($)).replace(/\B(?=(\d{3})+(?!\d))/g,",")}const ya=`
#tts-ui{position:fixed;inset:0;pointer-events:none;font-family:system-ui,-apple-system,"Noto Sans TC","Microsoft JhengHei",sans-serif;color:#fff;z-index:10}
#tts-ui .panel{background:rgba(10,20,30,.80);border:1px solid rgba(255,255,255,.17);border-radius:12px;backdrop-filter:blur(6px);box-shadow:0 4px 18px rgba(0,0,0,.38)}

/* ---- Bottom-Left Compact Instrument Cluster (Leaves Top-Left & Top-Right 100% clear for F2 HUD Mirrors!) ---- */
#dash{position:absolute;left:14px;bottom:14px;padding:10px 13px;text-align:right;min-width:238px}
#dashTopRow{display:flex;align-items:center;justify-content:space-between;gap:10px}
#sigWrap{display:flex;align-items:center;gap:6px}
.sigArrow{font-size:17px;font-weight:900;color:rgba(255,255,255,.18);padding:2px 5px;border-radius:6px;background:rgba(255,255,255,.05);line-height:1;transition:color .06s,background .06s}
.sigArrow.lit{color:#ffb300;background:rgba(255,179,0,.22);text-shadow:0 0 10px rgba(255,180,20,.95)}
#speedWrap{display:flex;align-items:baseline;gap:5px}
#speed{font-size:36px;font-weight:900;line-height:1;font-variant-numeric:tabular-nums}
#speedUnit{font-size:12px;opacity:.8;font-weight:600}
#gearRow{font-size:13px;margin-top:2px;color:#bcd6f5;font-weight:700;display:flex;justify-content:space-between;align-items:center;gap:8px}
#gear{color:#7ef5b5;font-size:15px;font-weight:900;min-width:34px;display:inline-block}
#rpmBarWrap{height:6px;background:rgba(255,255,255,.15);border-radius:4px;margin-top:5px;overflow:hidden}
#rpmBar{height:100%;width:20%;background:linear-gradient(90deg,#3fae5a,#e8c832,#d8452e);transition:width .08s}
#rigPills{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px;margin-top:6px}
.rigPill{font-size:10.5px;font-weight:800;padding:2px 6px;border-radius:6px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.16);color:#c9d8e8;font-variant-numeric:tabular-nums}
.rigPill.activeAmber{background:rgba(245,158,11,.28);border-color:#fbbf24;color:#fde68a}
.rigPill.activeCyan{background:rgba(14,165,233,.28);border-color:#38bdf8;color:#bae6fd}
.rigPill.activeRed{background:rgba(220,38,38,.36);border-color:#f87171;color:#fecaca}
.rigPill.activeGold{background:rgba(250,204,21,.22);border-color:#fde047;color:#fef08a}
#massRow{font-size:11px;margin-top:5px;color:#b8d7e8;display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:700}
#camMode{font-size:10.5px;opacity:.75;margin-top:4px;text-align:left}
#fuelRow,#fatigueRow{display:flex;align-items:center;gap:6px;font-size:11.5px;margin-top:5px;color:#d7e6f5}
#fuelBarWrap,#fatigueBarWrap{flex:1;height:5px;background:rgba(255,255,255,.15);border-radius:3px;overflow:hidden}
#fuelBar{height:100%;background:#4ade80;width:100%}
#fuelBar.low{background:#e8452e}
#fatigueBar{height:100%;background:#7a9a5a;width:0%}
#dmgRow{font-size:11.5px;margin-top:4px;color:#ffb347;font-weight:700;text-align:left}

/* ---- Route Advisor Minimap & Nav Arrow elements ---- */
#minimapWrap{position:relative;cursor:pointer;pointer-events:auto;margin-top:2px}
#minimap{display:block;width:100%;height:auto;border-radius:8px;border:1px solid rgba(255,255,255,.22);background:rgba(8,30,20,.86)}
#mapHintPill{position:absolute;bottom:5px;right:6px;font-size:10px;font-weight:700;background:rgba(10,22,32,.84);border:1px solid rgba(255,255,255,.26);padding:1px 6px;border-radius:5px;color:#ffd98a;pointer-events:none}
#navArrow{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;color:#ffb347;transition:transform .08s linear;filter:drop-shadow(0 0 5px rgba(255,160,40,.85))}
#gpsTurn{margin-top:5px;padding:4px 8px;border-radius:7px;background:rgba(14,56,42,.74);border:1px solid rgba(110,220,160,.34);font-size:11.5px;display:flex;align-items:center;gap:6px;line-height:1.25}
#gpsTurnIcon{font-size:15px;font-weight:900;color:#7ef5b5;min-width:16px;text-align:center}
#jobPhase{font-size:11px;letter-spacing:.06em;color:#8fd6a0;font-weight:800}
#jobTitle{font-size:14px;font-weight:800;margin:2px 0;color:#fff}
#jobSub{font-size:11.5px;opacity:.9;line-height:1.35}
#jobDist{font-size:11.5px;color:#ffd98a;font-weight:700;margin-top:2px}
#money{font-size:13px;font-weight:800;color:#ffd98a;font-variant-numeric:tabular-nums;white-space:nowrap}
#raMinMoney{white-space:nowrap;font-variant-numeric:tabular-nums}
#compassBadge{font-size:10px;font-weight:800;color:#bfe8ff;white-space:nowrap;font-variant-numeric:tabular-nums}
#legBadge{margin-top:5px;padding:4px 7px;border-radius:6px;background:rgba(18,52,72,.82);border:1px solid rgba(110,196,238,.4);font-size:10.5px;font-weight:800;color:#ffe29a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#raStatusStrip{margin-top:5px;padding:5px 7px;border-radius:7px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.09);display:flex;flex-direction:column;gap:3px}
.raStatusRow{display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:#cde4f2;font-variant-numeric:tabular-nums}
.raStatusRow b{font-weight:800;color:#fff}
.raStatusRow.warn b{color:#ffbd44}
.raStatusRow.danger b{color:#ff8b7a}
#routeAdvisor.mode-compact #raStatusStrip,#routeAdvisor.mode-minimal #raStatusStrip{display:none}

#fatigueVignette{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 140px 40px rgba(10,5,2,.92);opacity:0}
#centerMsg{position:absolute;left:50%;top:16%;transform:translateX(-50%);font-size:20px;font-weight:800;text-align:center;text-shadow:0 2px 10px rgba(0,0,0,.7);max-width:80vw}
#prompt{position:absolute;left:50%;bottom:18%;transform:translateX(-50%);font-size:15.5px;font-weight:700;background:rgba(10,22,32,.84);padding:7px 15px;border-radius:10px;border:1px solid rgba(255,255,255,.22)}
#warn{position:absolute;left:50%;top:104px;transform:translateX(-50%);font-size:16px;font-weight:800;color:#ff8066;text-shadow:0 2px 10px rgba(0,0,0,.85)}
#tutorialBanner{position:absolute;left:50%;top:56px;transform:translateX(-50%);max-width:min(620px,88vw);padding:7px 14px;border-radius:9px;background:rgba(12,34,48,.92);border:1px solid rgba(110,220,165,.55);color:#e9f8f1;font-size:13px;font-weight:700;text-align:center;line-height:1.4;box-shadow:0 6px 20px rgba(0,0,0,.4);display:none;z-index:19}
#loadWrap{position:absolute;left:50%;bottom:25%;transform:translateX(-50%);width:240px;height:10px;background:rgba(0,0,0,.55);border-radius:6px;overflow:hidden;border:1px solid rgba(255,255,255,.35);display:none}
#loadBar{height:100%;width:0%;background:linear-gradient(90deg,#38d986,#8ef5b5)}
#toast{position:absolute;left:50%;top:14px;transform:translateX(-50%);background:rgba(12,34,48,.92);border:1px solid rgba(110,220,165,.45);border-radius:10px;padding:7px 14px;font-size:13.5px;font-weight:700;opacity:0;transition:opacity .25s;max-width:min(680px,90vw);text-align:center;z-index:20}
#toast.warn{border-color:#ff8466;color:#ffd8cc}
#fpsCounter{position:absolute;left:50%;top:10px;transform:translateX(-50%);padding:3px 10px;font-size:11.5px;font-weight:700;font-variant-numeric:tabular-nums;color:#a8f0c8;display:none;z-index:15}

/* ---- F2 Virtual HUD Mirror Labels ---- */
.hudMirrorTag{position:fixed;top:14px;padding:2px 8px;border-radius:5px;background:rgba(8,18,26,.78);border:1px solid rgba(255,255,255,.28);font-size:10.5px;font-weight:800;letter-spacing:.04em;color:#cde8ff;display:none;pointer-events:none;z-index:18}
#hudMirrorTagL{left:14px}
#hudMirrorTagR{right:14px}
#tts-ui.hud-mirrors-both #hudMirrorTagL,#tts-ui.hud-mirrors-both #hudMirrorTagR{display:block}
#tts-ui.hud-mirrors-right #hudMirrorTagR{display:block}

/* ---- F4 Seat / FOV Adjuster ---- */
#seatAdjustModal{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);width:min(420px,90vw);padding:12px 16px;display:none;flex-direction:column;gap:7px;pointer-events:auto;z-index:24}
#seatAdjustModal h3{margin:0 0 2px;font-size:14px;color:#ffd98a;display:flex;justify-content:space-between;align-items:center}
.seatRow{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px}
.seatRow input[type=range]{flex:1;max-width:170px}
.seatVal{min-width:48px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;color:#8ef5b5}

/* ---- Start Screen, Delivery Summary & Pause Settings ---- */
#startScreen,#summary,#paused{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(6,16,24,.76);pointer-events:auto;padding:18px;z-index:24}
#summary,#paused{display:none}
#startCard,#sumCard,#pauseCard{max-width:660px;width:min(660px,94vw);background:rgba(10,22,32,.94);border:1px solid rgba(255,255,255,.22);border-radius:16px;padding:22px 24px;box-shadow:0 16px 48px rgba(0,0,0,.58);max-height:90vh;overflow-y:auto}
#startCard h1{margin:0 0 4px;font-size:30px;letter-spacing:.03em}
#startCard h2{margin:0 0 12px;font-size:15px;color:#8fd6a0;font-weight:600}
#startCard p{margin:0 0 14px;font-size:13.5px;line-height:1.55;opacity:.92}
#controlsGrid{display:grid;grid-template-columns:auto 1fr;gap:5px 14px;font-size:12.5px;margin:10px 0 16px;padding:10px 12px;background:rgba(255,255,255,.06);border-radius:10px}
#controlsGrid b{color:#ffd98a}
.bigBtn{pointer-events:auto;background:linear-gradient(180deg,#28a86b,#1a7c4d);color:#fff;border:0;border-radius:10px;padding:11px 22px;font-size:15px;font-weight:800;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35)}
.bigBtn:hover{filter:brightness(1.08)}
#padStatus{margin-top:10px;font-size:12px;opacity:.82}

#sumCard h2{margin:0 0 6px;font-size:22px;color:#8ef5b5}
#sumCargo{font-size:14.5px;font-weight:700;margin-bottom:8px;color:#d6edf9}
#sumPay{font-size:32px;font-weight:900;color:#ffd98a;margin:4px 0 10px;font-variant-numeric:tabular-nums}
#sumDetail{font-size:13px;line-height:1.65;color:#dcecf6;background:rgba(255,255,255,.05);padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.1);margin-bottom:12px}
#sumXpBox{padding:9px 12px;border-radius:10px;background:rgba(42,168,108,.14);border:1px solid rgba(98,232,164,.35);margin-bottom:14px;font-size:12.5px}
#sumXpTrack{height:7px;border-radius:99px;background:rgba(255,255,255,.16);overflow:hidden;margin-top:5px}
#sumXpFill{height:100%;background:linear-gradient(90deg,#f5b932,#52e092);width:0%}

#pauseCard h2{margin:0 0 6px;font-size:20px}
#profileSummary{font-size:12.5px;color:#ffd98a;margin-bottom:10px}
#pauseCard h3{margin:12px 0 6px;font-size:12px;letter-spacing:.06em;color:#8fd6a0;text-transform:uppercase}
.setGrid{display:grid;grid-template-columns:1fr 1fr;gap:7px 14px;font-size:12.5px;align-items:stretch}
.setRow{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px;padding:3px 8px;border-radius:7px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.07)}
.setRow>label{display:flex;align-items:center;gap:4px;line-height:1.25;flex:1 1 auto;min-width:0}
.setRow select{background:#122534;color:#fff;border:1px solid rgba(255,255,255,.24);border-radius:6px;padding:3px 6px;font-size:12px;max-width:52%}
.setRow input[type=range]{width:104px;flex:0 0 auto;accent-color:#42d68b}
.setRow input[type=checkbox]{appearance:none;-webkit-appearance:none;width:40px;height:22px;border-radius:11px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.3);position:relative;cursor:pointer;flex:0 0 40px;margin:0;transition:background .15s,border-color .15s}
.setRow input[type=checkbox]::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#cfdde8;transition:transform .15s,background .15s}
.setRow input[type=checkbox]:checked{background:#1e9f63;border-color:#7ef5b5}
.setRow input[type=checkbox]:checked::after{transform:translateX(18px);background:#fff}
.setRow input[type=checkbox]:focus-visible{outline:2px solid #7ef5b5;outline-offset:2px}
@media (max-width:760px){.setGrid{grid-template-columns:1fr}}
.valTag{font-size:11px;color:#8ef5b5;font-weight:700;min-width:38px;text-align:right;font-variant-numeric:tabular-nums}
.bindGrid{display:grid;grid-template-columns:1fr auto 1fr auto;gap:5px 10px;align-items:center;font-size:12px;max-height:180px;overflow-y:auto;padding-right:4px}
.bindBtn{pointer-events:auto;background:rgba(255,255,255,.1);color:#ffd98a;border:1px solid rgba(255,255,255,.25);border-radius:6px;padding:3px 8px;font-size:11.5px;font-weight:700;cursor:pointer;min-width:62px}
.bindBtn.capturing{background:#e0a326;color:#111;border-color:#fff}
.setBtnRow{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:10px}
.setBtn{pointer-events:auto;background:rgba(255,255,255,.11);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:6px 12px;font-size:12.5px;font-weight:700;cursor:pointer}
.setBtn:hover{background:rgba(255,255,255,.2)}
.setBtn.danger{border-color:#ff7866;color:#ffd0c8}
#lowfxNote{font-size:11.5px;color:#ffd98a;margin-top:6px;min-height:14px}

#photoBar{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);display:none;gap:10px;pointer-events:auto;z-index:25}
#tts-ui.photo > *:not(#photoBar):not(#toast){display:none !important}
#tts-ui.photo #photoBar{display:flex}

#touch{position:fixed;left:16px;right:16px;bottom:16px;display:none;justify-content:space-between;align-items:flex-end;pointer-events:none}
.tbtn{pointer-events:auto;width:58px;height:58px;border-radius:50%;background:rgba(255,255,255,.16);border:2px solid rgba(255,255,255,.45);color:#fff;font-size:22px;font-weight:900;display:flex;align-items:center;justify-content:center;user-select:none;-webkit-user-select:none;touch-action:none}
body.tts-touch #touch{display:flex}
body.tts-touch #dash{bottom:140px}

/* ---- Interactive East Taiwan World Map (M Key) with Explored-Road Highlighting ---- */
#worldMapModal{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(4,12,20,.78);pointer-events:auto;z-index:25;backdrop-filter:blur(5px)}
#worldMapCard{width:min(1040px,95vw);background:rgba(9,22,32,.96);border:1px solid rgba(120,210,175,.38);border-radius:16px;padding:15px 18px;box-shadow:0 18px 54px rgba(0,0,0,.68);display:flex;flex-direction:column;gap:9px}
#wmHeader{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
#wmTitle{font-size:19px;font-weight:900;letter-spacing:.03em;color:#e6f6ee;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
#wmExploreBadge{font-size:12.5px;font-weight:800;padding:3px 10px;border-radius:99px;background:rgba(246,196,69,.18);border:1px solid rgba(246,196,69,.55);color:#ffe082;font-variant-numeric:tabular-nums}
#wmControls{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.wmPrefBtn{pointer-events:auto;background:rgba(20,44,60,.85);color:#d8e8f2;border:1px solid rgba(255,255,255,.24);border-radius:8px;padding:5px 11px;font-size:12.5px;font-weight:700;cursor:pointer}
.wmPrefBtn:hover{border-color:#7ef5b5}
.wmPrefBtn.active{background:#187c49;color:#fff;border-color:#7ef5b5;box-shadow:0 0 10px rgba(72,220,140,.35)}
#wmCloseBtn{pointer-events:auto;background:rgba(130,42,32,.85);color:#fff;border:1px solid rgba(255,140,120,.55);border-radius:8px;padding:5px 11px;font-size:12.5px;font-weight:800;cursor:pointer}
#worldMapCanvas{width:100%;height:auto;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:#0b2330;display:block;cursor:pointer}
#wmFooter{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:12px;color:#c2dce8}
#wmLegend{display:flex;gap:13px;flex-wrap:wrap;align-items:center}
.wmDot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px;vertical-align:middle}
@media (max-width:640px){#routeAdvisor{width:236px}#speed{font-size:28px}}
/* Phase 8: hide Route Advisor whenever any modal overlay is open */
#tts-ui.modals-open #routeAdvisor{display:none!important}
#tts-ui.modals-open #dash{opacity:.35;pointer-events:none}
${va}
${aa}
${sa}
${ua}
${na}
${fa}
#cameraFlash{position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:70;transition:opacity 50ms linear}
#refuelModal{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);display:none;pointer-events:none;z-index:23}
#refuelCard{min-width:330px;max-width:440px;background:rgba(8,20,30,.94);border:1px solid rgba(110,220,165,.55);border-radius:12px;padding:11px 15px;color:#eaf7f1;box-shadow:0 12px 34px rgba(0,0,0,.55);backdrop-filter:blur(7px)}
#refuelCard .rfTitle{font-size:13.5px;font-weight:900;color:#ffd978;margin-bottom:4px}
.rfRow{display:flex;justify-content:space-between;font-size:11.5px;color:#bde3f2;margin-bottom:5px;font-variant-numeric:tabular-nums}
#rfGaugeWrap{height:11px;background:rgba(255,255,255,.14);border-radius:6px;overflow:hidden;border:1px solid rgba(255,255,255,.18)}
#rfGaugeFill{height:100%;width:0%;background:linear-gradient(90deg,#2eab6a,#7ef5b5);transition:width .08s linear}
.rfStats{display:flex;justify-content:space-between;font-size:12.5px;margin-top:6px;font-variant-numeric:tabular-nums}
.rfStats b{color:#9df2c0;font-size:14px}
.rfHint{font-size:10px;opacity:.74;margin-top:4px;text-align:center}
/* Phase 7: dark styled scrollbars everywhere (no unstyled white OS scrollbars) */
#tts-ui *{scrollbar-color:#3d6a86 #0c1620;scrollbar-width:thin}
#tts-ui *::-webkit-scrollbar{width:9px;height:9px}
#tts-ui *::-webkit-scrollbar-track{background:#0c1620;border-radius:6px}
#tts-ui *::-webkit-scrollbar-thumb{background:#3d6a86;border-radius:6px;border:2px solid #0c1620}
#tts-ui *::-webkit-scrollbar-thumb:hover{background:#4f88a8}

/* ---- Phase 7 Career Launchpad (ETS2-style orbiting truck start overlay) ---- */
#tts-ui:not(.started) #routeAdvisor{display:none}
#startScreen{background:linear-gradient(90deg,rgba(4,12,20,.88) 0%,rgba(4,12,20,.46) 24%,rgba(4,12,20,.02) 40%,rgba(4,12,20,.02) 60%,rgba(4,12,20,.46) 76%,rgba(4,12,20,.88) 100%);align-items:stretch;justify-content:center;padding:0;box-sizing:border-box}
#startCard{width:100%;max-width:none;box-sizing:border-box;background:transparent;border:0;box-shadow:none;display:grid;grid-template-columns:minmax(270px,350px) 1fr minmax(270px,350px);gap:16px;align-items:stretch;padding:20px 24px;max-height:none;overflow:hidden}
#lpLeft,#lpRight{box-sizing:border-box;display:flex;flex-direction:column;gap:10px;min-height:0;overflow-y:auto;padding:14px 15px;background:rgba(8,18,28,.82);border:1px solid rgba(120,200,240,.24);border-radius:14px;backdrop-filter:blur(7px);box-shadow:0 16px 44px rgba(0,0,0,.5)}
#lpCenterHint{align-self:end;justify-self:center;margin-bottom:16px;padding:6px 14px;border-radius:99px;background:rgba(8,18,28,.66);border:1px solid rgba(255,255,255,.16);font-size:11.5px;color:#d8eaf6;text-shadow:0 1px 6px #000;white-space:nowrap;pointer-events:none}
#startCard h1{margin:0;font-size:25px;letter-spacing:.02em;line-height:1.15}
#startCard h2{margin:0;font-size:12.5px;color:#8fd6a0;font-weight:700}
.lpSectionLabel{font-size:10px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#f0c85a;margin-top:2px}
#lpCompanyName{font-size:14px;font-weight:900;color:#fff}
#lpCompanyStats{display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px}
.lpStat{padding:6px 8px;border-radius:8px;background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.09);font-variant-numeric:tabular-nums}
.lpStat span{display:block;font-size:9.5px;opacity:.68;letter-spacing:.04em}
.lpStat b{font-size:13px;color:#ffe29a}
#lpTruckCard{padding:10px 11px;border-radius:10px;background:linear-gradient(160deg,rgba(30,64,92,.55),rgba(12,26,40,.7));border:1px solid rgba(120,200,240,.28)}
#lpTruckName{font-size:15px;font-weight:900;color:#fff}
#lpTruckSub{font-size:11px;color:#b8d6ea;margin-top:3px;line-height:1.45}
.lpSpecs{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.lpSpecs span{padding:2px 6px;border-radius:5px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.14);font-size:10px;font-weight:700;color:#dcecf8}
#lpQuickNav{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.lpNavBtn{pointer-events:auto;padding:8px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#e8f3fb;font-size:11.5px;font-weight:800;cursor:pointer;text-align:left;line-height:1.25}
.lpNavBtn:hover{background:rgba(90,170,225,.22);border-color:#7cc8ff}
#lpDriveRow{display:flex;flex-direction:column;gap:6px;margin-top:2px}
#lpRecent{font-size:10.5px;color:#a9c9dc;line-height:1.55}
.lpHomePhrase{display:inline-block;white-space:nowrap;font-size:10px;opacity:.82;margin-top:2px}
#lpControls{font-size:10.5px;line-height:1.6;display:grid;grid-template-columns:auto 1fr;gap:2px 8px;opacity:.86}
#lpControls b{color:#ffd98a;white-space:nowrap}
@media (max-width:1050px){#startCard{grid-template-columns:1fr;overflow-y:auto;gap:10px}#lpCenterHint{display:none}#lpLeft,#lpRight{overflow:visible}}

/* ---- Phase 7 Tabbed Pause / Settings ---- */
#pauseTabs{display:flex;gap:6px;margin:4px 0 10px}
.pauseTabBtn{flex:1;pointer-events:auto;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#cbe0ee;font-size:12.5px;font-weight:800;cursor:pointer}
.pauseTabBtn.active{background:#1b7d53;border-color:#5ee09e;color:#fff}
.pausePane{display:none}
.pausePane.active{display:block}
.setGrid{display:grid;grid-template-columns:1fr 1fr;gap:7px 14px;font-size:12.5px}
#pauseCard{max-width:760px;width:min(760px,95vw)}
#pauseCard h3{margin:12px 0 6px;font-size:12px;letter-spacing:.06em;color:#8fd6a0;text-transform:uppercase}
.bindGrid{max-height:240px;overflow-y:auto}
#pauseCard .setBtnRow{margin-top:10px}
`;class Aa{constructor(t){this.touch={left:!1,right:!1,up:!1,down:!1,handbrake:!1},this.cameraFlashCount=0,this.cameraFlashTimer=0,this.refuelVisible=!1,this.routeAdvisorMode="full",this.routeAdvisorTab="gps",this.cabHudOverride=!1,this.legacyDashVisible=!1,this.el={},this.miniCtx=null,this.worldMapCtx=null,this.worldMapCanvas=null,this.worldMapDepotHits=[],this.worldMapOpen=!1,this.lastSnapshot=null,this.toastTimer=0,this.lastPhase="",this.onStart=null,this.onNextJob=null,this.handlers=null,this.capturing=null,this.lastProfile=null,this.resetArmed=!1,this.resetTimer=0,this.photoMode=!1,this.compassHeadingDeg=0,this.compassCardinal="N",this.pauseTab="gameplay",this.world=t;const e=document.createElement("style");e.textContent=ya,document.head.appendChild(e);const a=document.createElement("div");a.id="tts-ui",a.innerHTML=`
      <div id="dash" class="panel">
        <div id="dashTopRow">
          <div id="sigWrap"><span id="sigLeft" class="sigArrow">◀</span><span id="sigRight" class="sigArrow">▶</span></div>
          <div id="speedWrap"><span id="speed">0</span> <span id="speedUnit">km/h</span></div>
        </div>
        <div id="gearRow"><span>排檔 <span id="gear">N</span></span><span><span id="rpm">625</span> rpm</span></div>
        <div id="rpmBarWrap"><div id="rpmBar"></div></div>
        <div id="rigPills">
          <span id="pillAir" class="rigPill">💨 10.0 bar</span>
          <span id="pillRet" class="rigPill">RET 0</span>
          <span id="pillCruise" class="rigPill">CC --</span>
          <span id="pillPark" class="rigPill">🅿</span>
          <span id="pillLights" class="rigPill">💡</span>
          <span id="pillWeather" class="rigPill">☀ 晴朗</span>
        </div>
        <div id="massRow"><span id="coupleBadge">🔗 聯結</span><span id="cargoMassText">貨載 0t · 15.3t</span></div>
        <div id="fuelRow"><span>⛽</span><div id="fuelBarWrap"><div id="fuelBar"></div></div><span id="fuelText">350L</span></div>
        <div id="fatigueRow"><span>😴</span><div id="fatigueBarWrap"><div id="fatigueBar"></div></div><span id="fatigueText">0%</span></div>
        <div id="dmgRow" style="display:none"><span id="dmgText">車損 0%</span> · 貨損 <span id="cargoDmgText">0%</span></div>
        <div id="camMode">2 追逐鏡頭 CHASE (1-6 / C)</div>
      </div>

      <!-- Compact ETS2 Bottom-Right Route Advisor Bar (F3 / Tab; auto-hides in Cab View, H to toggle) -->
      <button id="cabHudRestoreBtn" type="button" title="顯示 / 隱藏 HUD 儀表 (H)">HUD [H]</button>
      <div id="routeAdvisor" class="mode-full">
        <div id="raMiniTelemetry">
          <div style="display:flex;align-items:baseline;gap:5px"><span id="raTelSpeed">0</span><span style="font-size:9.5px;opacity:.75">km/h</span><span id="raTelGear">N</span></div>
          <span id="compassBadge">🧭 N 北 000°</span>
          <div id="raTelMeta"><span id="raTelFuel">⛽ 350L</span><span id="raTelClock">10:15 ☀</span></div>
        </div>
        <div id="raTopBar">
          <div id="raTabs">
            <button class="raTab active" data-tab="gps" type="button">GPS</button>
            <button class="raTab" data-tab="job" type="button">Job</button>
            <button class="raTab" data-tab="truck" type="button">Truck</button>
          </div>
          <div id="raTopRight">
            <span id="money">NT$ 5,000</span>
            <button id="raModeBtn" type="button" title="按 F3 切換導航精簡模式">F3</button>
          </div>
        </div>
        <div id="raMinimalBar">
          <span id="raMinInfo">台11線 · 0.0 km</span>
          <span id="raMinMoney" style="color:#ffd98a;font-weight:800">NT$ 5,000</span>
          <button class="raQuickBtn" id="raExpandBtn" type="button">F3 展開</button>
        </div>
        <div id="raBody">
          <div id="raCompactStrip"></div>

          <!-- GPS Tab -->
          <div class="raPane active raHideCompact" id="raPane-gps">
            <div id="raGpsHeader">
              <div style="display:flex;align-items:center;gap:6px">
                <span id="raSpeedLimit">80</span>
                <div>
                  <div id="gpsRoadBadge" style="font-weight:800;color:#e6f6ff">台11線</div>
                  <div id="gpsGradeText" style="font-size:10px;color:#b4d6e8">海拔 12m · 坡度 0.0%</div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:5px">
                <span id="navArrow"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2L20 21L12 16.5L4 21L12 2Z"/></svg></span>
                <span id="raExploreTag">探索 0.0%</span>
              </div>
            </div>
            <div id="legBadge">Leg 1/1 → 花蓮港 (Hualien Port)</div>
            <div id="minimapWrap" title="按 M 開啟完整花東公路地圖"><canvas id="minimap" width="228" height="114"></canvas><span id="mapHintPill">M 地圖</span></div>
            <div id="gpsTurn" style="display:none"><span id="gpsTurnIcon">↑</span><span id="gpsTurnText">—</span></div>
            <div id="raEtaRow"><span id="raRemKm">距離 0.0 km</span><span id="raEtaTxt">ETA --:--</span></div>
          </div>

          <!-- Job Tab -->
          <div class="raPane raHideCompact" id="raPane-job">
            <div id="jobPhase">📦 前往裝貨區</div>
            <div id="jobTitle">—</div>
            <div id="jobSub">—</div>
            <div id="jobDist">—</div>
            <div id="raJobMeta"></div>
            <div id="raUrgentRow">⏱ 急件倒數：<span id="raUrgentTimer">--:--</span></div>
          </div>

          <!-- Truck Tab -->
          <div class="raPane raHideCompact" id="raPane-truck">
            <div id="raTruckGrid">
              <div class="raStatBox"><span class="raStatLbl">引擎 ENGINE</span><span class="raStatVal" id="raEngVal">460 hp</span></div>
              <div class="raStatBox"><span class="raStatLbl">變速箱 GEARBOX</span><span class="raStatVal" id="raGbVal">12 速</span></div>
              <div class="raStatBox"><span class="raStatLbl">油箱續航 RANGE</span><span class="raStatVal" id="raRangeVal">350 L</span></div>
              <div class="raStatBox"><span class="raStatLbl">氣壓 AIR</span><span class="raStatVal" id="raAirVal">10.0 bar</span></div>
              <div class="raStatBox"><span class="raStatLbl">車損 / 貨損</span><span class="raStatVal" id="raDmgVal">0% / 0%</span></div>
              <div class="raStatBox"><span class="raStatLbl">司機等級 / 疲勞</span><span class="raStatVal" id="raLvlVal">Lv.1 · 0%</span></div>
            </div>
          </div>
        </div>
        <div id="raStatusStrip" class="raHideCompact">
          <div class="raStatusRow" id="raStatusFatigueRow"><span>😴 疲勞 Fatigue</span><b id="raStatusFatigue">0%</b></div>
          <div class="raStatusRow" id="raStatusCargoRow"><span>📦 貨損 Cargo Damage</span><b id="raStatusCargo">0%</b></div>
          <div class="raStatusRow" id="raStatusDeadlineRow"><span>⏱ 截止 Deadline</span><b id="raStatusDeadline">—</b></div>
          <div class="raStatusRow" id="raStatusAvgRow" style="display:none"><span>🚦 區間測速 平均 Avg</span><b id="raStatusAvg">-- km/h</b></div>
        </div>
        <div id="raShortcuts">
          <button class="raQuickBtn" id="raBtnJobs" type="button">J 貨運</button>
          <button class="raQuickBtn" id="raBtnGarage" type="button">F5 車庫</button>
          <button class="raQuickBtn" id="raBtnMap" type="button">M 地圖</button>
          <button class="raQuickBtn" id="raBtnTab" type="button">Tab 分頁</button>
          <button class="raQuickBtn" id="raBtnMirrors" type="button">F2 鏡</button>
        </div>
      </div>

      <div id="fatigueVignette"></div>
      <div id="fpsCounter" class="panel">FPS --</div>
      <div id="centerMsg"></div>
      <div id="warn"></div>
      <div id="tutorialBanner"></div>
      <div id="refuelModal"><div id="refuelCard">
        <div class="rfTitle">⛽ 加油中 REFUELING — <span id="rfStation">—</span></div>
        <div class="rfRow"><span>超級柴油 Super Diesel</span><span>NT$ <b id="rfPrice">30.0</b> / L</span></div>
        <div id="rfGaugeWrap"><div id="rfGaugeFill"></div></div>
        <div class="rfStats"><span>油量 Fuel <b id="rfLitres">0.0 L</b> / <span id="rfCap">350 L</span></span><span>本次消費 Cost <b id="rfCost">NT$ 0</b></span></div>
        <div class="rfHint">按住 E / Enter / 手把 A 持續加油，放開即停止 · Hold to refuel</div>
      </div></div>
      <div id="cameraFlash"></div>
      <div id="prompt" style="display:none"></div>
      <div id="loadWrap"><div id="loadBar"></div></div>
      <div id="toast"></div>

      <div id="photoBar">
        <button class="setBtn" id="snapshotBtn" type="button">📸 儲存截圖 PNG</button>
        <button class="setBtn" id="photoExitBtn" type="button">✕ 退出拍照 (F / Esc)</button>
      </div>

      <div id="touch">
        <div style="display:flex;gap:10px"><div class="tbtn" data-k="left">◀</div><div class="tbtn" data-k="right">▶</div></div>
        <div style="display:flex;gap:10px"><div class="tbtn" data-k="handbrake">🅿</div><div class="tbtn" data-k="down">▼</div><div class="tbtn" data-k="up">▲</div></div>
      </div>

      <!-- Interactive East Taiwan World Map (M Key) -->
      <div id="worldMapModal"><div id="worldMapCard">
        <div id="wmHeader">
          <div id="wmTitle">🗺 花東雙走廊公路網 EAST TAIWAN MAP <span id="wmExploreBadge">花東探索率 0.0%</span></div>
          <div id="wmControls">
            <button class="wmPrefBtn active" id="wmPrefFast" data-pref="fastest" type="button">⚡ 最快</button>
            <button class="wmPrefBtn" id="wmPrefCoastal" data-pref="coastal" type="button">🌊 台11海岸</button>
            <button class="wmPrefBtn" id="wmPrefValley" data-pref="valley" type="button">🌾 台9縱谷</button>
            <button id="wmCloseBtn" type="button">✕ 關閉 (M)</button>
          </div>
        </div>
        <canvas id="worldMapCanvas" width="960" height="520"></canvas>
        <div id="wmFooter">
          <div id="wmLegend">
            <span><span class="wmDot" style="background:#f6c445"></span>已探索道路 Explored</span>
            <span><span class="wmDot" style="background:#4b6173"></span>未探索道路 Unexplored</span>
            <span><span class="wmDot" style="background:#5cf5a2;box-shadow:0 0 6px #5cf5a2"></span>A* 導航路線</span>
            <span><span class="wmDot" style="background:#3cb8ff"></span>中油加油站</span>
            <span style="color:#9ef0c8">💡 點擊任一貨運站檢視該站貨運合約</span>
          </div>
          <div id="wmStats">—</div>
        </div>
      </div></div>

      <!-- ETS2 Delivery Summary -->
      <div id="summary"><div id="sumCard">
        <h2>✅ 交貨完成 DELIVERY COMPLETE</h2>
        <div id="sumCargo">—</div>
        <div id="sumPay">NT$ 0</div>
        <div id="sumDetail"></div>
        <div id="sumXpBox">
          <div id="sumXpHead" style="display:flex;justify-content:space-between;font-weight:800;color:#ffd978"></div>
          <div id="sumXpTrack"><div id="sumXpFill"></div></div>
        </div>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
          <button class="bigBtn" id="nextJobBtn" type="button">接下一份工作 NEXT JOB (Enter)</button>
          <button class="setBtn" id="sumOpenMarketBtn" type="button">📋 開啟貨運市場 (J)</button>
          <button class="setBtn" id="sumOpenGarageBtn" type="button">🔧 卡車車庫 (F5)</button>
        </div>
      </div></div>

      <!-- Pause & Settings (Phase 7 tabbed: Gameplay / Graphics / Controls) -->
      <div id="paused"><div id="pauseCard">
        <h2>⏸ 遊戲暫停與設定 PAUSED · SETTINGS</h2>
        <div id="profileSummary">—</div>
        <div class="setBtnRow" style="margin:6px 0 10px">
          <button class="setBtn" id="pauseMarketBtn" type="button">📋 貨運市場 Jobs (J)</button>
          <button class="setBtn" id="pauseGarageBtn" type="button">🔧 卡車車庫與技能 Garage (F5)</button>
          <button class="setBtn" id="pauseMapBtn" type="button">🗺 花東公路地圖 Map (M)</button>
          <button class="setBtn" id="pauseCareerBtn" type="button">🏦 生涯・銀行・車隊 Career &amp; Bank (7)</button>
        </div>
        <div id="pauseTabs">
          <button class="pauseTabBtn active" data-ptab="gameplay" type="button">🎮 遊戲 Gameplay</button>
          <button class="pauseTabBtn" data-ptab="graphics" type="button">🖼 畫面 Graphics</button>
          <button class="pauseTabBtn" data-ptab="controls" type="button">⌨ 操控 Controls</button>
        </div>

        <div class="pausePane active" id="pausePane-gameplay">
          <div class="setGrid">
            <div class="setRow"><label>🔊 音量 Volume</label><input type="range" id="setVolume" min="0" max="1" step="0.05"></div>
            <div class="setRow"><label>🔇 靜音 Muted</label><input type="checkbox" id="setMuted"></div>
            <div class="setRow"><label>🎥 預設鏡頭 Default cam</label><select id="setCamera"><option value="chase">追逐 Chase</option><option value="cab">駕駛艙 Cab</option></select></div>
            <div class="setRow"><label>⚙ 變速箱模式 Gearbox (G)</label><select id="setTransMode"><option value="auto">自動手排 Auto</option><option value="sequential">序列手排 Sequential</option></select></div>
            <div class="setRow"><label>🚛 90 km/h 商業速限 Speed limiter</label><input type="checkbox" id="setSpeedLimiter" checked></div>
            <div class="setRow"><label>👀 轉向跟隨視角 Follow look</label><input type="checkbox" id="setSteerFollow"></div>
            <div class="setRow"><label>🎯 轉向非線性 Steer curve</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setSteerNL" min="1.0" max="2.5" step="0.05"><span class="valTag" id="valSteerNL">1.80×</span></div></div>
            <div class="setRow"><label>🎮 手把死區 Pad deadzone</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setPadDZ" min="0.06" max="0.25" step="0.01"><span class="valTag" id="valPadDZ">12%</span></div></div>
            <div class="setRow"><label>📐 駕駛室視角 Cab FOV (F4)</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setCabFov" min="50" max="85" step="1"><span class="valTag" id="valCabFov">72°</span></div></div>
            <div class="setRow"><label>💺 座椅前後 Seat Fore/Aft</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setCabSeatZ" min="-0.20" max="0.20" step="0.01"><span class="valTag" id="valCabSeatZ">0.00m</span></div></div>
            <div class="setRow"><label>💺 座椅高低 Seat Height</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setCabSeatY" min="-0.15" max="0.15" step="0.01"><span class="valTag" id="valCabSeatY">0.00m</span></div></div>
            <div class="setRow"><label>🛞 駕駛室懸吊 Cab Suspension</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setCabSusp" min="0" max="1.5" step="0.05"><span class="valTag" id="valCabSusp">100%</span></div></div>
            <div class="setRow"><label>🌦 東台灣天氣 Weather</label><select id="setWeather"><option value="clear">☀ 晴空萬里 Clear Sky</option><option value="coastal_mist">🌫 海岸薄霧 Coastal Mist</option><option value="light_drizzle">🌦 輕微細雨 Light Drizzle</option><option value="pacific_downpour">🌧 太平洋暴雨 Pacific Downpour</option></select></div>
            <div class="setRow"><label>🔁 天氣自動循環 Auto-Cycle</label><input type="checkbox" id="setWeatherAuto"></div>
            <div class="setRow"><label>🌧 雨刷模式 Wipers (O/U)</label><select id="setWiperMode"><option value="off">關閉 OFF</option><option value="int">間歇 INT</option><option value="slow">低速 LOW</option><option value="fast">高速 HIGH</option></select></div>
            <div class="setRow"><label>💡 頭燈遠近 Beam (Y)</label><select id="setHeadlightMode"><option value="low">近光燈 Low-Beam</option><option value="high">遠光燈 High-Beam</option></select></div>
          </div>
          <div class="setBtnRow"><button class="setBtn" id="seatAdjOpenBtn" type="button">💺 座椅/FOV調整 Seat (F4)</button></div>
        </div>

        <div class="pausePane" id="pausePane-graphics">
          <div class="setGrid">
            <div class="setRow"><label>🖼 畫質 Quality <span style="opacity:.7;font-size:11px">(重新整理 reload)</span></label><select id="setQuality"><option value="low">低 Low</option><option value="medium">中 Medium (PBR)</option><option value="high">高 High (+SSAO)</option></select></div>
            <div class="setRow"><label>↻ 套用畫質 Apply preset</label><button class="setBtn" id="applyQualityBtn" type="button" style="padding:4px 9px;font-size:11.5px">套用並重新整理 Apply &amp; Reload</button></div>
            <div class="setRow"><label>🔍 渲染縮放 Render Scale</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setRenderScale" min="0.75" max="1.5" step="0.05"><span class="valTag" id="valRenderScale">1.00×</span></div></div>
            <div class="setRow"><label>🪞 後視鏡解析度 Mirror Res.</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setMirrorRes" min="0.5" max="1.5" step="0.05"><span class="valTag" id="valMirrorRes">100%</span></div></div>
            <div class="setRow"><label>📏 後視鏡距離 Mirror Dist.</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setMirrorDist" min="800" max="3500" step="100"><span class="valTag" id="valMirrorDist">2800m</span></div></div>
            <div class="setRow"><label>🌤 陰影距離 Shadow Dist.</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setShadowDist" min="100" max="420" step="10"><span class="valTag" id="valShadowDist">280m</span></div></div>
            <div class="setRow"><label>🚗 車流密度 Traffic Density</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setTrafficDensity" min="0.4" max="1.5" step="0.05"><span class="valTag" id="valTrafficDensity">100%</span></div></div>
            <div class="setRow"><label>📊 顯示 FPS / Draw Calls</label><input type="checkbox" id="setShowFps"></div>
            <div class="setRow"><label>✨ 低特效 Low FX</label><input type="checkbox" id="setLowfx"></div>
            <div class="setRow" id="trailerGlbRow" style="display:none"><label>🚛 拖車款式 Trailer GLB <span style="opacity:.65;font-size:10px">(QA ?debug=1)</span></label><select id="setTrailerVariant"><option value="reefer">冷凍冷藏廂式 Reefer</option><option value="container">40呎貨櫃板架 Container</option><option value="flatbed">綁帶平板車 Flatbed</option><option value="tipper">砂石傾卸車 Tipper</option><option value="iso_tank">ISO 不鏽鋼槽車 Tank</option></select></div>
          </div>
          <div id="lowfxNote"></div>
          <div style="font-size:11.5px;opacity:.72;margin-top:8px">ℹ 渲染縮放、後視鏡解析度/距離、陰影距離、車流密度與駕駛 90 km/h 速限皆<b>即時套用</b>無需重新整理；畫質預設於重新整理後套用。拖車款式由目前合約決定（QA 請使用 <b>?debug=1</b>）。</div>
        </div>

        <div class="pausePane" id="pausePane-controls">
          <h3>⌨ 鍵位綁定 ETS2 KEYBINDINGS <span style="font-weight:400;opacity:.8">— J 貨運 · F5 車庫 · F3/Tab 導航 · 1-6 鏡頭 · F2 後視鏡 · F4 座椅</span></h3>
          <div class="bindGrid" id="bindList"></div>
          <h3>🎮 手把對照 GAMEPAD MAPPING <span style="font-weight:400;opacity:.8">— W3C standard（Xbox / DualShock）</span></h3>
          <div id="padLiveStatus" style="font-size:12px;opacity:.92;margin-bottom:4px">🎮 未偵測到手把 — 按下任意手把按鍵即可連接 · No gamepad detected — press any pad button</div>
          <table style="width:100%;font-size:12px;line-height:1.7;border-collapse:collapse;opacity:.95">
            <tr><td style="width:38%">左搖桿 / D-Pad ←→</td><td>轉向 Steer（D-Pad 直達 full lock）</td></tr>
            <tr><td>右搖桿 + R3(11)</td><td>視角看四周 Look around · 置中 Center</td></tr>
            <tr><td>RT / R2 (7)</td><td>油門 Throttle（類比）</td></tr>
            <tr><td>LT / L2 (6)</td><td>煞車 / 倒車 Brake · Reverse（類比）</td></tr>
            <tr><td>Ⓐ / ✕ (0)</td><td>互動 Interact（裝卸・加油・休息，按住有效）</td></tr>
            <tr><td>Ⓑ / ◎ (1) · Ⓧ / □ (2) · Ⓨ / △ (3)</td><td>手煞車 Handbrake · 減速器循環 Retarder · 鏡頭 Camera</td></tr>
            <tr><td>LB (4) / RB (5)</td><td>左 / 右方向燈 Signals</td></tr>
            <tr><td>L3 (10) · Select (8) · Start (9)</td><td>喇叭 Horn · 重置回馬路 Reset · 暫停 Pause</td></tr>
            <tr><td>D-Pad ↑ / ↓ (12/13)</td><td>定速 +/− Cruise（序列手排時改為升降檔 Shift）</td></tr>
          </table>
          <div style="font-size:11.5px;opacity:.75;margin-top:3px">死區與轉向曲線在「遊戲 Gameplay」分頁調整 · Tuning: deadzone &amp; steer curve in Gameplay. 按鍵配置固定（W3C standard），鍵盤鍵位可在上方改鍵。</div>
          <div class="setBtnRow"><button class="setBtn" id="photoBtn" type="button">📸 照片模式 Photo mode (F)</button><button class="setBtn danger" id="resetProfileBtn" type="button">🗑 重置檔案 Reset profile</button></div>
        </div>
        <div style="text-align:center;margin-top:8px;font-size:12px;opacity:.85">按 P / Esc 繼續駕駛 · Resume</div>
      </div></div>

      <div id="hudMirrorTagL" class="hudMirrorTag">F2 左後視鏡 LEFT RTT</div>
      <div id="hudMirrorTagR" class="hudMirrorTag">F2 右後視鏡 RIGHT RTT</div>
      <div id="seatAdjustModal" class="panel">
        <h3><span>💺 駕駛座與視角調整 SEAT / FOV (F4)</span><button class="setBtn" id="seatAdjCloseBtn" type="button" style="padding:2px 8px;font-size:11px">✕</button></h3>
        <div class="seatRow"><label>左右 Left / Right (X)</label><input type="range" id="f4SeatX" min="-0.15" max="0.15" step="0.01"><span class="seatVal" id="f4ValX">0.00m</span></div>
        <div class="seatRow"><label>上下 Down / Up (Y)</label><input type="range" id="f4SeatY" min="-0.15" max="0.15" step="0.01"><span class="seatVal" id="f4ValY">0.00m</span></div>
        <div class="seatRow"><label>前後 Back / Fwd (Z)</label><input type="range" id="f4SeatZ" min="-0.20" max="0.20" step="0.01"><span class="seatVal" id="f4ValZ">0.00m</span></div>
        <div class="seatRow"><label>視野角度 Cab FOV</label><input type="range" id="f4Fov" min="50" max="85" step="1"><span class="seatVal" id="f4ValFov">72°</span></div>
        <div class="setBtnRow" style="margin-top:6px"><button class="setBtn" id="f4ResetBtn" type="button" style="padding:5px 12px;font-size:12px">↺ 重設預設 Reset</button></div>
      </div>

      <div id="startScreen"><div id="startCard">
        <div id="lpLeft">
          <div>
            <h1>📦 台灣宅配模擬器</h1>
            <h2>Taiwan Courier Simulator · 花東 B2C 宅配生涯</h2>
          </div>
          <div class="lpSectionLabel">公司摘要 Company Summary</div>
          <div id="lpCompanyName">榮聯貨運 · 花東車隊 Rong-Lian Freight</div>
          <div id="lpCompanyStats">
            <div class="lpStat"><span>駕駛等級 LEVEL</span><b id="lpStatLevel">Lv.1</b></div>
            <div class="lpStat"><span>帳戶現金 CASH</span><b id="lpStatMoney">NT$ 5,000</b></div>
            <div class="lpStat"><span>完成趟次 DELIVERIES</span><b id="lpStatDeliveries">0 趟</b></div>
            <div class="lpStat"><span>累計里程 DISTANCE</span><b id="lpStatDistance">0.0 km</b></div>
            <div class="lpStat"><span>自有車庫 GARAGES</span><b id="lpStatGarages">0 座</b></div>
            <div class="lpStat"><span>遊玩時間 PLAYTIME</span><b id="lpStatPlay">0m</b></div>
          </div>
          <div class="lpSectionLabel">主車庫 Home Garage</div>
          <div id="lpHome" class="lpStat" style="padding:8px 10px">🏭 花蓮港貨運站 · 台11線 0K · Hualien Port Depot</div>
          <div class="lpSectionLabel">操作速查 Controls</div>
          <div id="lpControls">
            <b>W / S / A / D</b><span>油門 / 煞車 / 轉向 Drive</span>
            <b>Space · T</b><span>手煞車 · 連結/脫鉤拖車</span>
            <b>E · Enter</b><span>裝卸・加油・休息・確認 Interact</span>
            <b>J · F5 · 7 · M</b><span>貨運市場 · 車庫 · 生涯 · 地圖</span>
            <b>F3/Tab · F2 · F4</b><span>路線顧問 · 虛擬鏡 · 座椅FOV</span>
            <b>1–6 / C · R</b><span>ETS2 六視角 · 視角置中</span>
            <b>K = - · B V · G</b><span>定速 · 減速器 · 自/手排</span>
          </div>
        </div>
        <div id="lpCenterHint">🚛 鏡頭正緩慢環繞您停泊於花蓮港車庫的卡車 — 按「開始駕駛」出發</div>
        <div id="lpRight">
          <div class="lpSectionLabel">愛車展示 Truck Showcase</div>
          <div id="lpTruckCard">
            <div id="lpTruckName">福爾摩沙 460</div>
            <div id="lpTruckSub">Formosa 460 COE · 台灣花東主力曳引車</div>
            <div class="lpSpecs" id="lpTruckSpecs">
              <span>460 hp</span><span>2,250 Nm</span><span>12 速</span><span>LHD 左駕</span>
            </div>
          </div>
          <div id="lpRecent">—</div>
          <div class="lpSectionLabel">快速導航 Quick Navigation</div>
          <div id="lpQuickNav">
            <button class="lpNavBtn" id="lpJobsBtn" type="button">📋 貨運市場<br><span style="opacity:.72">Freight Market (J)</span></button>
            <button class="lpNavBtn" id="lpGarageBtn" type="button">🔧 車庫技能<br><span style="opacity:.72">Garage (F5)</span></button>
            <button class="lpNavBtn" id="lpCareerBtn" type="button">🏦 生涯銀行<br><span style="opacity:.72">Career &amp; Bank (7)</span></button>
            <button class="lpNavBtn" id="lpSettingsBtn" type="button">⚙ 設定<br><span style="opacity:.72">Settings (P)</span></button>
          </div>
          <div id="lpDriveRow">
            <button class="bigBtn" id="startBtn" type="button">▶ 開始駕駛 START DRIVING</button>
            <div id="padStatus">支援鍵盤、滑鼠視角與遊戲手把（Xbox / PS）· Keyboard, Mouse Look &amp; Gamepad supported</div>
          </div>
        </div>
      </div></div>
    `,document.body.appendChild(a),this.root=a,this.freightMarket=new ia(a,t.depots),this.garageModal=new oa(a),this.careerModal=new ga(a),this.dockingModal=new ra(a),this.citationModal=new ma(a);const n=["routeAdvisor","raCompactStrip","raMinInfo","raMinMoney","raSpeedLimit","raExploreTag","raRemKm","raEtaTxt","raJobMeta","raUrgentRow","raUrgentTimer","raEngVal","raGbVal","raRangeVal","raAirVal","raDmgVal","raLvlVal","jobPhase","jobTitle","jobSub","jobDist","navArrow","gpsTurn","gpsTurnIcon","gpsTurnText","gpsRoadBadge","gpsGradeText","money","speed","gear","rpm","rpmBar","camMode","centerMsg","warn","prompt","tutorialBanner","loadWrap","loadBar","toast","startScreen","summary","sumCargo","sumPay","sumDetail","sumXpHead","sumXpFill","paused","padStatus","profileSummary","lowfxNote","fpsCounter","fuelText","fuelBar","fatigueText","fatigueBar","fatigueVignette","dmgRow","dmgText","cargoDmgText","worldMapModal","wmStats","wmExploreBadge","sigLeft","sigRight","pillAir","pillRet","pillCruise","pillPark","pillLights","pillWeather","coupleBadge","cargoMassText","valSteerNL","valPadDZ","valCabFov","valCabSeatZ","valCabSeatY","valRenderScale","valMirrorRes","valMirrorDist","valShadowDist","valTrafficDensity","valCabSusp","seatAdjustModal","f4ValX","f4ValY","f4ValZ","f4ValFov","raTelSpeed","raTelGear","raTelFuel","raTelClock","cabHudRestoreBtn","compassBadge","legBadge","raStatusStrip","raStatusFatigue","raStatusCargo","raStatusDeadline","raStatusFatigueRow","raStatusCargoRow","raStatusDeadlineRow","raStatusAvgRow","raStatusAvg","refuelModal","rfStation","rfPrice","rfGaugeFill","rfLitres","rfCap","rfCost","cameraFlash","lpCompanyName","lpStatLevel","lpStatMoney","lpStatDeliveries","lpStatDistance","lpStatGarages","lpStatPlay","lpHome","lpTruckName","lpTruckSub","lpTruckSpecs","lpRecent","lpJobsBtn","lpGarageBtn","lpCareerBtn","lpSettingsBtn"];for(const o of n)this.el[o]=a.querySelector("#"+o);this.el.cabHudRestoreBtn?.addEventListener("click",()=>this.toggleCabHudOverlay()),this.miniCtx=a.querySelector("#minimap").getContext("2d"),this.worldMapCanvas=a.querySelector("#worldMapCanvas"),this.worldMapCtx=this.worldMapCanvas.getContext("2d"),a.querySelector("#startBtn").addEventListener("click",()=>{this.onStart?.()}),a.querySelector("#nextJobBtn").addEventListener("click",()=>{this.onNextJob?.()}),a.querySelector("#sumOpenMarketBtn").addEventListener("click",()=>{this.handlers?.onOpenFreightMarket?.()}),a.querySelector("#sumOpenGarageBtn").addEventListener("click",()=>{this.handlers?.onOpenGarage?.()}),a.querySelector("#pauseMarketBtn").addEventListener("click",()=>{this.handlers?.onOpenFreightMarket?.()}),a.querySelector("#pauseGarageBtn").addEventListener("click",()=>{this.handlers?.onOpenGarage?.()}),a.querySelector("#pauseMapBtn").addEventListener("click",()=>{this.handlers?.onToggleWorldMap?.(!0)}),a.querySelector("#pauseCareerBtn").addEventListener("click",()=>{this.handlers?.onOpenCareer?.()}),a.querySelectorAll(".pauseTabBtn").forEach(o=>{o.addEventListener("click",()=>this.setPauseTab(o.dataset.ptab))});try{const o=new URLSearchParams(location.search).get("debug")==="1",i=a.querySelector("#trailerGlbRow");i&&(i.style.display=o?"flex":"none")}catch{}const r=o=>{this.root.classList.contains("started")||this.onStart?.(),window.setTimeout(o,30)};a.querySelector("#lpJobsBtn")?.addEventListener("click",()=>r(()=>this.handlers?.onOpenFreightMarket?.())),a.querySelector("#lpGarageBtn")?.addEventListener("click",()=>r(()=>this.handlers?.onOpenGarage?.())),a.querySelector("#lpCareerBtn")?.addEventListener("click",()=>r(()=>this.handlers?.onOpenCareer?.())),a.querySelector("#lpSettingsBtn")?.addEventListener("click",()=>r(()=>this.handlers?.onOpenPause?.())),a.querySelectorAll(".raTab").forEach(o=>{o.addEventListener("click",()=>{this.setRouteAdvisorTab(o.dataset.tab)})}),a.querySelector("#raModeBtn").addEventListener("click",()=>this.cycleRouteAdvisorMode()),a.querySelector("#raExpandBtn").addEventListener("click",()=>this.setRouteAdvisorMode("full")),a.querySelector("#raBtnJobs").addEventListener("click",()=>this.handlers?.onOpenFreightMarket?.()),a.querySelector("#raBtnGarage").addEventListener("click",()=>this.handlers?.onOpenGarage?.()),a.querySelector("#raBtnMap").addEventListener("click",()=>this.handlers?.onToggleWorldMap?.(!this.worldMapOpen)),a.querySelector("#raBtnTab").addEventListener("click",()=>this.cycleRouteAdvisorTab()),a.querySelector("#raBtnMirrors").addEventListener("click",()=>this.handlers?.onCycleHudMirrors?.()),a.querySelector("#minimapWrap").addEventListener("click",()=>{this.handlers?.onToggleWorldMap?.(!this.worldMapOpen)}),a.querySelector("#wmCloseBtn").addEventListener("click",()=>{this.handlers?.onToggleWorldMap?.(!1)}),a.querySelectorAll(".wmPrefBtn").forEach(o=>{o.addEventListener("click",()=>{const i=o.dataset.pref;this.handlers?.onRoutePreference?.(i)})}),this.worldMapCanvas.addEventListener("click",o=>{if(!this.worldMapOpen||!this.worldMapCanvas)return;const i=this.worldMapCanvas.getBoundingClientRect(),s=this.worldMapCanvas.width/i.width,l=this.worldMapCanvas.height/i.height,c=(o.clientX-i.left)*s,d=(o.clientY-i.top)*l;for(const p of this.worldMapDepotHits)if(Math.hypot(c-p.mx,d-p.my)<=22){this.handlers?.onToggleWorldMap?.(!1),this.handlers?.onOpenFreightMarket?.(p.depotId);return}}),this.wireSettings(a),"ontouchstart"in window&&document.body.classList.add("tts-touch"),a.querySelectorAll(".tbtn").forEach(o=>{const i=o.dataset.k,s=c=>{c.preventDefault(),this.touch[i]=!0},l=c=>{c.preventDefault(),this.touch[i]=!1};o.addEventListener("pointerdown",s),o.addEventListener("pointerup",l),o.addEventListener("pointerleave",l),o.addEventListener("pointercancel",l)})}toggleCabHudOverlay(t){const e=t!==void 0?!!t:!this.cabHudOverride;if(this.cabHudOverride=e,this.lastSnapshot){const a=this.lastSnapshot.cameraMode==="cab"&&!this.cabHudOverride;this.root.classList.toggle("cab-clean",a)}return this.cabHudOverride}syncCameraCleanCab(t){const e=t==="cab"&&!this.cabHudOverride;this.root.classList.toggle("cab-clean",e),this.lastSnapshot&&(this.lastSnapshot.cameraMode=t)}toggleLegacyDash(t){return this.legacyDashVisible=t!==void 0?!!t:!this.legacyDashVisible,this.root.classList.toggle("show-legacy-dash",this.legacyDashVisible),this.legacyDashVisible}setRouteAdvisorMode(t){this.routeAdvisorMode=t;const e=this.el.routeAdvisor;return e.classList.remove("mode-full","mode-compact","mode-minimal"),e.classList.add(`mode-${t}`),t}cycleRouteAdvisorMode(){return this.setRouteAdvisorMode(ba(this.routeAdvisorMode))}setPauseTab(t){this.pauseTab=t,this.root.querySelectorAll(".pauseTabBtn").forEach(e=>{e.classList.toggle("active",e.dataset.ptab===t)});for(const e of["gameplay","graphics","controls"]){const a=this.root.querySelector(`#pausePane-${e}`);a&&a.classList.toggle("active",e===t)}return t}setRouteAdvisorTab(t){this.routeAdvisorTab=t,this.root.querySelectorAll(".raTab").forEach(e=>{e.classList.toggle("active",e.dataset.tab===t)});for(const e of["gps","job","truck"]){const a=this.root.querySelector(`#raPane-${e}`);a&&a.classList.toggle("active",e===t)}return this.routeAdvisorMode==="minimal"&&this.setRouteAdvisorMode("full"),t}cycleRouteAdvisorTab(){return this.setRouteAdvisorTab(xa(this.routeAdvisorTab))}wireSettings(t){const e=o=>t.querySelector(o),a=e("#bindList");for(const o of de){const i=document.createElement("span");i.textContent=o.label,a.appendChild(i);const s=document.createElement("button");s.className="bindBtn",s.id="bind-"+o.id,s.type="button",s.addEventListener("click",()=>{const l=this.capturing===o.id?null:o.id;this.setCapturing(l),this.handlers?.onCaptureStart(l)}),a.appendChild(s)}e("#setVolume").addEventListener("input",o=>this.handlers?.onVolume(o.target.valueAsNumber)),e("#setMuted").addEventListener("change",o=>this.handlers?.onMuted(o.target.checked)),e("#setCamera").addEventListener("change",o=>this.handlers?.onDefaultCamera(o.target.value)),e("#setLowfx").addEventListener("change",o=>this.handlers?.onLowfx(o.target.checked)),e("#setQuality").addEventListener("change",o=>this.handlers?.onQuality(o.target.value)),e("#applyQualityBtn").addEventListener("click",()=>{const o=e("#setQuality").value;this.handlers?.onQuality(o),location.reload()}),e("#setShowFps").addEventListener("change",o=>this.handlers?.onShowFps(o.target.checked)),e("#setRenderScale").addEventListener("input",o=>{const i=o.target.valueAsNumber;this.el.valRenderScale.textContent=`${i.toFixed(2)}×`,this.handlers?.onRenderScale?.(i)}),e("#setMirrorRes").addEventListener("input",o=>{const i=o.target.valueAsNumber;this.el.valMirrorRes.textContent=`${Math.round(i*100)}%`,this.handlers?.onMirrorResolution?.(i)}),e("#setMirrorDist").addEventListener("input",o=>{const i=o.target.valueAsNumber;this.el.valMirrorDist.textContent=`${Math.round(i)}m`,this.handlers?.onMirrorDistance?.(i)}),e("#setShadowDist").addEventListener("input",o=>{const i=o.target.valueAsNumber;this.el.valShadowDist.textContent=`${Math.round(i)}m`,this.handlers?.onShadowDistance?.(i)}),e("#setTrafficDensity").addEventListener("input",o=>{const i=o.target.valueAsNumber;this.el.valTrafficDensity.textContent=`${Math.round(i*100)}%`,this.handlers?.onTrafficDensity?.(i)}),e("#setCabSusp").addEventListener("input",o=>{const i=o.target.valueAsNumber;this.el.valCabSusp.textContent=`${Math.round(i*100)}%`,this.handlers?.onCabSuspension?.(i)}),e("#setWeather").addEventListener("change",o=>{this.handlers?.onWeatherState?.(o.target.value)}),e("#setWeatherAuto").addEventListener("change",o=>{this.handlers?.onWeatherAutoCycle?.(o.target.checked)}),e("#setWiperMode").addEventListener("change",o=>{this.handlers?.onWiperMode?.(o.target.value)}),e("#setHeadlightMode").addEventListener("change",o=>{this.handlers?.onHeadlightMode?.(o.target.value)}),e("#setSpeedLimiter").addEventListener("change",o=>{this.handlers?.onSpeedLimiter?.(o.target.checked)}),e("#setTransMode").addEventListener("change",o=>{this.handlers?.onTransmissionMode?.(o.target.value)}),e("#setSteerNL").addEventListener("input",o=>{const i=o.target.valueAsNumber;this.el.valSteerNL.textContent=`${i.toFixed(2)}×`,this.handlers?.onSteeringNonLinearity?.(i)}),e("#setPadDZ").addEventListener("input",o=>{const i=o.target.valueAsNumber;this.el.valPadDZ.textContent=`${Math.round(i*100)}%`,this.handlers?.onGamepadDeadzone?.(i)}),e("#setSteerFollow").addEventListener("change",o=>{this.handlers?.onSteeringFollowLook?.(o.target.checked)}),e("#setTrailerVariant").addEventListener("change",o=>{this.handlers?.onTrailerVariant?.(o.target.value)});const n=o=>{this.handlers?.onCabSeat?.(o)};e("#setCabFov").addEventListener("input",o=>n({fovDeg:o.target.valueAsNumber})),e("#setCabSeatZ").addEventListener("input",o=>n({seatZ:o.target.valueAsNumber})),e("#setCabSeatY").addEventListener("input",o=>n({seatY:o.target.valueAsNumber})),e("#f4SeatX").addEventListener("input",o=>n({seatX:o.target.valueAsNumber})),e("#f4SeatY").addEventListener("input",o=>n({seatY:o.target.valueAsNumber})),e("#f4SeatZ").addEventListener("input",o=>n({seatZ:o.target.valueAsNumber})),e("#f4Fov").addEventListener("input",o=>n({fovDeg:o.target.valueAsNumber})),e("#f4ResetBtn").addEventListener("click",()=>this.handlers?.onResetCabSeat?.()),e("#seatAdjCloseBtn").addEventListener("click",()=>this.handlers?.onToggleSeatAdjust?.(!1)),e("#seatAdjOpenBtn").addEventListener("click",()=>this.handlers?.onToggleSeatAdjust?.(!0)),e("#photoBtn").addEventListener("click",()=>this.handlers?.onPhoto()),e("#photoExitBtn").addEventListener("click",()=>this.handlers?.onPhoto()),e("#snapshotBtn").addEventListener("click",()=>this.handlers?.onSnapshot());const r=e("#resetProfileBtn");r.addEventListener("click",()=>{this.resetArmed?(this.resetArmed=!1,window.clearTimeout(this.resetTimer),r.textContent="🗑 重置檔案 Reset profile",this.handlers?.onResetProfile()):(this.resetArmed=!0,r.textContent="⚠ 再按一次確定重置？Click again to confirm",this.resetTimer=window.setTimeout(()=>{this.resetArmed=!1,r.textContent="🗑 重置檔案 Reset profile"},4e3))})}refreshSettings(t){this.lastProfile=t;const e=a=>this.root.querySelector(a);e("#setVolume").value=String(t.settings.volume),e("#setMuted").checked=t.settings.muted,e("#setCamera").value=t.settings.defaultCamera,e("#setLowfx").checked=t.settings.lowfx,e("#setQuality").value=t.settings.quality,e("#setShowFps").checked=t.settings.showFps,e("#setSpeedLimiter").checked=t.settings.speedLimiterEnabled,e("#setRenderScale").value=String(t.settings.renderScale),this.el.valRenderScale.textContent=`${t.settings.renderScale.toFixed(2)}×`,e("#setMirrorRes").value=String(t.settings.mirrorResolution),this.el.valMirrorRes.textContent=`${Math.round(t.settings.mirrorResolution*100)}%`,e("#setMirrorDist").value=String(t.settings.mirrorDistance),this.el.valMirrorDist.textContent=`${Math.round(t.settings.mirrorDistance)}m`,e("#setShadowDist").value=String(t.settings.shadowDistance),this.el.valShadowDist.textContent=`${Math.round(t.settings.shadowDistance)}m`,e("#setTrafficDensity").value=String(t.settings.trafficDensity),this.el.valTrafficDensity.textContent=`${Math.round(t.settings.trafficDensity*100)}%`,e("#setCabSusp").value=String(t.settings.cabSuspension),this.el.valCabSusp.textContent=`${Math.round(t.settings.cabSuspension*100)}%`,e("#setWeather").value=t.settings.weatherState,e("#setWeatherAuto").checked=t.settings.weatherAutoCycle,e("#setHeadlightMode").value=t.settings.headlightMode,e("#setTransMode").value=t.settings.transmissionMode,e("#setSteerNL").value=String(t.settings.steeringNonLinearity),this.el.valSteerNL.textContent=`${t.settings.steeringNonLinearity.toFixed(2)}×`,e("#setPadDZ").value=String(t.settings.gamepadDeadzone),this.el.valPadDZ.textContent=`${Math.round(t.settings.gamepadDeadzone*100)}%`,e("#setSteerFollow").checked=t.settings.steeringFollowLook,this.syncSeatControls({seatX:t.settings.cabSeatX,seatY:t.settings.cabSeatY,seatZ:t.settings.cabSeatZ,fovDeg:t.settings.cabFovDeg}),this.el.profileSummary.textContent=`Lv.${t.career.level} (${t.career.xp} XP) · NT$ ${bt(t.money)} · 送達 ${t.lifetime.deliveries} 趟 · 里程 ${t.lifetime.totalDistanceKm.toFixed(1)} km`;for(const a of de){const n=this.root.querySelector("#bind-"+a.id);if(!n)continue;const r=this.capturing===a.id;n.classList.toggle("capturing",r),n.textContent=r?"按任意鍵… (Esc 取消)":we(t.keybinds[a.id])}this.garageModal.refresh(t),this.careerModal.refresh(t),this.refreshLaunchpad(t)}refreshLaunchpad(t){const e=(r,o)=>{this.el[r]&&(this.el[r].textContent=o)},a=xt(t.phase6.currentTruckModel),n=Math.max(0,Math.floor(t.lifetime.playTimeSec??0));if(e("lpStatLevel",`Lv.${t.career.level}`),e("lpStatMoney",`NT$ ${bt(t.money)}`),e("lpStatDeliveries",`${t.lifetime.deliveries} 趟`),e("lpStatDistance",`${t.lifetime.totalDistanceKm.toFixed(1)} km`),e("lpStatGarages",`${t.phase6.ownedGarages.length} 座`),e("lpStatPlay",ce(n)),e("lpCompanyName",`榮聯貨運 · 花東車隊 Rong-Lian Freight${t.phase6.ownedGarages.length>0?" · 自營車庫":""}`),e("lpTruckName",a.nameZh),e("lpTruckSub",`${a.nameEn} · ${a.descZh}`),this.el.lpTruckSpecs){const r=t.garage.equippedAccessories.length,o=Te(t.garage.equippedGearbox),i=t.phase6.ownedGarages.map(s=>ue(s)?.nameZh??"自有車庫").join(" · ");this.el.lpTruckSpecs.innerHTML=`<span>${a.hp} hp</span><span>${a.torqueNm.toLocaleString()} Nm</span><span>${o.gearCount} 速</span><span>LHD 左駕</span><span>🎨 ${Mt(t.garage.equippedPaint).nameZh}</span>`+(r>0?`<span>✨ ${r} 套件</span>`:"")+(t.phase6.ownedGarages.length>0?`<span>🏭 ${i}</span>`:"")}if(this.el.lpHome){const r=t.phase6.ownedGarages.includes("hualien")?'🏭 花蓮港貨運站 · 台11線 0K<br><span class="lpHomePhrase">自有車庫已啟用 · Hualien Port Home Garage</span>':'🏛 花蓮港貨運站 · 台11線 0K<br><span class="lpHomePhrase">Hualien Depot（可於生涯分頁設立自有車庫）</span>';this.el.lpHome.innerHTML=r}if(this.el.lpRecent){const r=t.phase6.achievements.length;this.el.lpRecent.innerHTML=`📦 已送達 <b>${t.lifetime.deliveries}</b> 趟 · 累計收入 <b>NT$ ${Math.round(t.lifetime.totalEarningsNT).toLocaleString()}</b> · 🏆 成就 ${r} 項<br>`+(t.lifetime.deliveries>0?`最新車隊配置：${a.nameZh}（${a.hp} hp）`:"尚未出發 — 承接第一份貨運合約，展開花東雙走廊貨運生涯！")}}updateLivePlaytime(t){this.lastProfile?.lifetime&&(this.lastProfile.lifetime.playTimeSec=t),this.el.lpStatPlay&&(this.el.lpStatPlay.textContent=ce(t))}refreshModalMask(){const t=["#paused","#worldMapModal","#freightMarketModal","#garageModal","#careerModal","#citationModal","#seatAdjustModal","#summary","#dockChoiceModal"];let e=!1;for(const a of t){const n=this.root.querySelector(a);if(!n)continue;const r=n.style.display;if(r&&r!=="none"){e=!0;break}if(!r)try{if(window.getComputedStyle(n).display!=="none"){e=!0;break}}catch{}}this.root.classList.toggle("modals-open",e)}getCompassInfo(){return{headingDeg:+this.compassHeadingDeg.toFixed(1),cardinal:this.compassCardinal}}setCapturing(t){this.capturing=t,this.lastProfile&&this.refreshSettings(this.lastProfile)}getCapturing(){return this.capturing}setLowfxNote(t){this.el.lowfxNote&&(this.el.lowfxNote.textContent=t)}triggerCameraFlash(){this.cameraFlashCount++;const t=this.el.cameraFlash;t&&(t.style.opacity="0.82",window.clearTimeout(this.cameraFlashTimer),this.cameraFlashTimer=window.setTimeout(()=>{t.style.opacity="0"},60))}getCitationInfo(){return{open:this.citationModal.open,acknowledged:this.citationModal.lastAcknowledged}}setTutorial(t,e){const a=this.el.tutorialBanner;if(a){if(t>=99||!e){a.style.display="none",a.textContent="";return}a.style.display="block",a.textContent=e}}setFps(t){const e=this.el.fpsCounter;e.style.display=t?"block":"none",t&&(e.textContent=t)}setPhotoMode(t){this.photoMode=t,this.root.classList.toggle("photo",t)}isPhotoMode(){return this.photoMode}setWorldMapOpen(t){this.worldMapOpen=t,this.el.worldMapModal.style.display=t?"flex":"none",t&&this.lastSnapshot&&this.drawWorldMap(this.lastSnapshot),this.refreshModalMask()}setSeatAdjustOpen(t){this.el.seatAdjustModal&&(this.el.seatAdjustModal.style.display=t?"flex":"none"),this.refreshModalMask()}syncSeatControls(t){const e=n=>this.root.querySelector(n),a=(n,r)=>{const o=e(n);o&&(o.value=String(r))};a("#setCabFov",t.fovDeg),a("#setCabSeatZ",t.seatZ),a("#setCabSeatY",t.seatY),a("#f4SeatX",t.seatX),a("#f4SeatY",t.seatY),a("#f4SeatZ",t.seatZ),a("#f4Fov",t.fovDeg),this.el.valCabFov&&(this.el.valCabFov.textContent=`${Math.round(t.fovDeg)}°`),this.el.valCabSeatZ&&(this.el.valCabSeatZ.textContent=`${t.seatZ>=0?"+":""}${t.seatZ.toFixed(2)}m`),this.el.valCabSeatY&&(this.el.valCabSeatY.textContent=`${t.seatY>=0?"+":""}${t.seatY.toFixed(2)}m`),this.el.f4ValX&&(this.el.f4ValX.textContent=`${t.seatX>=0?"+":""}${t.seatX.toFixed(2)}m`),this.el.f4ValY&&(this.el.f4ValY.textContent=`${t.seatY>=0?"+":""}${t.seatY.toFixed(2)}m`),this.el.f4ValZ&&(this.el.f4ValZ.textContent=`${t.seatZ>=0?"+":""}${t.seatZ.toFixed(2)}m`),this.el.f4ValFov&&(this.el.f4ValFov.textContent=`${Math.round(t.fovDeg)}°`)}syncTrailerVariantSelect(t){const e=this.root.querySelector("#setTrailerVariant");e&&(e.value=t)}syncWiperMode(t){const e=this.root.querySelector("#setWiperMode");e&&(e.value=t)}syncHeadlightMode(t){const e=this.root.querySelector("#setHeadlightMode");e&&(e.value=t)}setHudMirrorLayout(t){this.root.classList.toggle("hud-mirrors-both",t==="both"),this.root.classList.toggle("hud-mirrors-right",t==="right")}hideStart(){this.el.startScreen.style.display="none",this.root.classList.add("started"),this.refreshModalMask()}setPadStatus(t){this.el.padStatus&&(this.el.padStatus.textContent=t);const e=this.root.querySelector("#padLiveStatus");e&&(e.textContent=t)}showSummary(t,e,a){const n=t.lastSettlement,r=x=>`NT$ ${bt(x)}`,o=t.mode==="freight"?"貨運市場 Freight Market":"快速任務 Quick Job";this.el.sumCargo.textContent=`[${o}] ${t.cargoZh} (${t.cargoMassTonnes} t) · ${t.from.nameZh} → ${t.to.nameZh}`;const i=t.lastGrossPay||t.payment+t.lastBonus,s=t.lastCargoPenaltyNT,l=t.lastFatiguePenaltyNT,c=t.lastFinesNT,d=t.lastNetPay||t.lastPayment;this.el.sumPay.textContent=d===i?r(d):`NET ${r(d)}`;const p=[];n?(p.push(`基礎運費 Base pay：<b>${r(n.basePayNT)}</b>`),n.skillBonusNT>0&&p.push(`技能加成 Skill bonus：<b style="color:#8ef5b5">+${r(n.skillBonusNT)}</b>`),n.dockingBonusNT>0?p.push(`停靠獎金 ${n.dockingLabelZh}：<b style="color:#ffd978">+${r(n.dockingBonusNT)} (+25%)</b>`):p.push(`停靠方式 Docking：${n.dockingLabelZh}`),n.onTimeBonusNT>0&&p.push(`準時獎金 On-time bonus：<b style="color:#8ef5b5">+${r(n.onTimeBonusNT)}</b>`),n.expressBonusNT>0&&p.push(`特急準時獎金 Express bonus：<b style="color:#8ef5b5">+${r(n.expressBonusNT)}</b>`),n.deadlineLatePenaltyNT>0&&p.push(`逾限扣款 Late penalty：<span style="color:#ff9e85">-${r(n.deadlineLatePenaltyNT)}</span>`),n.urgentLatePenaltyNT>0&&p.push(`急件逾時扣減 Urgent late：<span style="color:#ff9e85">-${r(n.urgentLatePenaltyNT)}</span>`),n.reimbursedNT>0&&p.push(`快速任務油修報銷 Reimbursed：<b style="color:#9ee0ff">+${r(n.reimbursedNT)}</b>`),p.push(`毛運費 Gross pay：<b>${r(i)}</b>`)):p.push(`毛運費 Gross pay：<b>${r(i)}</b>`),n&&n.damageClaimNT>0&&p.push(`貨損索賠 Cargo claim (${t.cargoDamagePct.toFixed(0)}%)：<span style="color:#ff9e85">-${r(n.damageClaimNT)}</span>`),t.legCount>1&&p.push(`多段合約 Multi-leg ${t.legCount} 段合計實領：<b>${r(t.contractEarnedNT)}</b>（含本段）`),s>0&&p.push(`貨損扣款 Cargo damage (${t.cargoDamagePct.toFixed(0)}%)：-${r(s)}`),c>0&&p.push(`交通罰單 Traffic fines：-${r(c)}`),l>0&&p.push(`疲勞扣款 Fatigue penalty：-${r(l)}`),s===0&&l===0&&c===0&&!(n&&n.damageClaimNT>0)?p.push('<b style="color:#8fd6a0">✓ 完美無扣款 — NET = 毛運費 No deductions</b>'):p.push(`<b>實領 NET credited：${r(d)}</b>`),p.push(`用時 ${Math.round(t.lastTime)} 秒 · 目前錢包餘額 <b>${r(e)}</b>`),this.el.sumDetail.innerHTML=p.join("<br>");const v=a??pe(t.lastXpEarned,0),B=n?[`基礎 +${n.baseXp}`,n.dockingXp>0?`停靠 +${n.dockingXp}`:"",n.perfectDockXp>0?`完美入庫 +${n.perfectDockXp}`:"",n.cleanHaulXp>0?`無損 +${n.cleanHaulXp}`:""].filter(Boolean).join(" · "):`+${t.lastXpEarned} XP`,u=v.levelsGained>0?` 🎉 升級 Lv.${v.level} (+${v.levelsGained} 技能點)`:"";this.el.sumXpHead.innerHTML=`<span>⭐ 獲得 +${t.lastXpEarned} XP（${B}）${u}</span><span>Lv.${v.level} · ${v.xpInLevel}/${v.xpForNextLevel}</span>`,this.el.sumXpFill.style.width=`${v.progressPct}%`,this.el.summary.style.display="flex",this.el.centerMsg.textContent="",this.refreshModalMask()}hideSummary(){this.el.summary.style.display="none",this.refreshModalMask()}setPaused(t){this.el.paused.style.display=t?"flex":"none",this.el.paused.style.flexDirection="column",this.refreshModalMask()}toast(t,e="info"){const a=this.el.toast;a.textContent=t,a.className=e==="warn"?"warn":"",a.id="toast",a.style.opacity="1",window.clearTimeout(this.toastTimer),this.toastTimer=window.setTimeout(()=>{a.style.opacity="0"},3600)}update(t){this.lastSnapshot=t;const e=String(Math.round(Math.abs(t.speedKmh)));this.el.speed.textContent=e,this.el.gear.textContent=t.gear,this.el.rpm.textContent=String(t.rpm),this.el.rpmBar.style.width=`${Math.max(4,Math.min(100,(t.rpm-550)/1700*100))}%`;const a=`NT$ ${bt(t.money)}`;this.el.money.textContent=a,this.el.raMinMoney.textContent=a;const n=Ce(t.truckYaw),r=Pe(n.x,n.z);this.compassHeadingDeg=r,this.compassCardinal=Me(r);const o=["N","NE","E","SE","S","SW","W","NW"].indexOf(this.compassCardinal),i=["北","東北","東","東南","南","西南","西","西北"];this.el.compassBadge&&(this.el.compassBadge.textContent=`🧭 ${this.compassCardinal} ${i[Math.max(0,o)]} ${String(Math.round(r)%360).padStart(3,"0")}°`,this.el.compassBadge.title=`車頭方位 Chassis forward heading: ${r.toFixed(1)}° ${this.compassCardinal}`);const s=t.cameraMode==="cab"&&!this.cabHudOverride;if(this.root.classList.toggle("cab-clean",s),this.el.raTelSpeed&&(this.el.raTelSpeed.textContent=e),this.el.raTelGear&&(this.el.raTelGear.textContent=t.gear),this.el.raTelFuel&&t.fuelLitres!==void 0&&(this.el.raTelFuel.textContent=`⛽ ${Math.round(t.fuelLitres)}L`),this.el.raTelClock&&t.timeOfDayHours!==void 0){const h=(t.timeOfDayHours%24+24)%24,S=String(Math.floor(h)).padStart(2,"0"),k=String(Math.floor(h%1*60)).padStart(2,"0"),A=(t.rainIntensity??0)>.25?"🌧":t.timePhase==="Night"||h<5.5||h>=19.5?"🌙":t.timePhase==="Golden Hour"||t.timePhase==="Dusk"||t.timePhase==="Dawn"?"🌅":"☀";this.el.raTelClock.textContent=`${S}:${k} ${A}`,this.el.raTelClock.title=`動態遊戲時鐘 Game clock: ${S}:${k} · ${t.timePhase??""}（1 real sec = 1 game min）`}const l={cab:"1 駕駛艙 CAB · LHD (1-6 / C)",chase:"2 追逐鏡頭 CHASE (1-6 / C)",parking:"3 俯視停車 PARKING (1-6 / C)",roof:"4 車頂鏡頭 ROOF (1-6 / C)",hood:"5 保險桿鏡頭 HOOD (1-6 / C)",leanout:"6 探頭倒車 LEAN-OUT (1-6 / C)",orbit:"環繞鏡頭 ORBIT"};this.el.camMode.textContent=l[t.cameraMode]??"2 追逐鏡頭 CHASE (1-6 / C)";const c=!!(t.blinkerFlashOn&&(t.blinker==="left"||t.blinker==="hazard")),d=!!(t.blinkerFlashOn&&(t.blinker==="right"||t.blinker==="hazard"));this.el.sigLeft.classList.toggle("lit",c),this.el.sigRight.classList.toggle("lit",d);const p=t.airPressureBar??10;this.el.pillAir.textContent=`💨 ${p.toFixed(1)} bar`,this.el.pillAir.className=t.lowAirWarning?"rigPill activeRed":"rigPill";const v=t.retarderStage??0;this.el.pillRet.textContent=`RET ${v}`,this.el.pillRet.className=v>0?"rigPill activeAmber":"rigPill";const B=!!t.cruiseEnabled;this.el.pillCruise.textContent=B?`CC ${Math.round(t.cruiseTargetKmh??70)}`:"CC --",this.el.pillCruise.className=B?"rigPill activeCyan":"rigPill",this.el.pillPark.className=t.handbrake?"rigPill activeRed":"rigPill";const u=t.headlightMode==="high";if(this.el.pillLights.className=t.lightsOn?"rigPill activeGold":"rigPill",this.el.pillLights.textContent=t.lightsOn?u?"💡 遠光 HIGH":"💡 近光 LOW":"💡 關 OFF",this.el.pillWeather){const h=t.weatherLabelZh??"晴朗";this.el.pillWeather.textContent=`${t.weatherIcon??"☀"} ${h}${t.weatherAutoCycle?" 🔁":""}`,this.el.pillWeather.className=t.weatherState&&t.weatherState!=="clear"?"rigPill activeCyan":"rigPill",this.el.pillWeather.title=`東台灣天氣 East Taiwan weather${t.weatherAutoCycle?" · 自動循環 Auto-Cycle ON":""}`}const x=t.coupled??!0,y=t.cargoMassTonnes??0,b=t.totalMassTonnes??(x?15.3:8.5),g=t.trailerVariant?ct[t.trailerVariant]:null,N=t.wiperMode==="int"?"間歇 INT":t.wiperMode==="slow"?"低速 LOW":t.wiperMode==="fast"?"高速 HIGH":"",G=N?` · 🌧 ${N}`:"";if(this.el.coupleBadge.textContent=x?`🔗 ${g?g.labelZh:"聯結"}${G}`:`🚛 單車頭 BOBTAIL${G}`,this.el.cargoMassText.textContent=x?`貨載 ${y}t · ${b.toFixed(1)}t`:`空車頭 · ${b.toFixed(1)}t`,t.fuelLitres!==void 0){const h=t.fuelCapacityLitres??350,S=Math.max(0,Math.min(100,t.fuelLitres/h*100));this.el.fuelText.textContent=`${Math.round(t.fuelLitres)}L`,this.el.fuelBar.style.width=`${S}%`,this.el.fuelBar.className=S<15?"low":""}if(t.fatiguePct!==void 0){const h=Math.max(0,Math.min(100,t.fatiguePct));this.el.fatigueText.textContent=`${Math.round(h)}%`,this.el.fatigueBar.style.width=`${h}%`,this.el.fatigueBar.style.background=h>=80?"#b0552e":h>=50?"#c9a227":"#7a9a5a",this.el.fatigueVignette.style.opacity=h>=80?String(.38+.22*Math.sin(Date.now()/420)):"0"}const q=t.truckDamagePct??0,w=t.cargoDamagePct??0;q>.05||w>.05?(this.el.dmgRow.style.display="block",this.el.dmgText.textContent=`車損 ${q.toFixed(1)}%`,this.el.cargoDmgText.textContent=`${w.toFixed(1)}%`):this.el.dmgRow.style.display="none";const f=t.job,M=f.phase+f.cargoZh+f.from.id+f.to.id+f.mode;if(M!==this.lastPhase){this.lastPhase=M;const h={toPickup:f.requiresPhysicalCoupling?"🔗 前往出發站實體連結拖車 (T)":"📦 前往裝貨區 — GET CARGO",loading:"裝貨中 LOADING",toDeliver:"🚚 運送中 — DELIVER",docking:"🔄 停靠入庫中 — DOCKING BAY",unloading:"卸貨中 UNLOADING",summary:"✅ 已送達 DELIVERED"};this.el.jobPhase.textContent=h[f.phase]??f.phase,this.el.jobTitle.textContent=`${f.cargoZh}（${f.cargoMassTonnes} t）`,this.el.jobSub.textContent=f.phase==="summary"?`${f.from.nameZh} → ${f.finalDepot?.nameZh??f.to.nameZh} 完成！`:`${f.mode==="freight"?"貨運市場":"快速任務"} · ${f.from.nameZh} → ${f.to.nameZh}`+(f.legCount>1?`（多段 ${f.legIndex+1}/${f.legCount} · 終點 ${f.finalDepot?.nameZh??f.to.nameZh}）`:"")+(f.express?" · ⚡特急限時":"");const S=f.modifiers.map(k=>`<span class="fmModChip" style="background:${vt[k].color}">${vt[k].zh}</span>`).join("");this.el.raJobMeta.innerHTML=`<div>拖車：<b>${ct[f.trailer]?.labelZh??f.trailer}</b> · 預估 <b>+${f.baseXp} XP</b></div>`+(S?`<div style="margin-top:3px">${S}</div>`:"")}const D=f.deadlineSec??f.urgentDeadlineSec;if(D!==null&&(f.phase==="toDeliver"||f.phase==="docking")){const h=Math.max(0,Math.ceil(D-f.elapsed)),S=Math.floor(h/60),k=String(h%60).padStart(2,"0");this.el.raUrgentRow.style.display="block",this.el.raUrgentTimer.textContent=h>0?`${f.express?"⚡":"⏱"} ${S}:${k}`:"逾時 OVERDUE"}else this.el.raUrgentRow.style.display="none";const R=h=>{const S=Math.max(0,h);return S<1?`${Math.round(S*1e3)} m`:`${S.toFixed(1)} km`},T=Math.max(0,t.distanceKmShown??0),F=f.phase==="summary"||f.phase==="docking"||T<.05,I=T<.05?0:Math.max(1,Math.round(T/Math.max(35,Math.abs(t.speedKmh)||55)*60));this.el.raRemKm.textContent=f.phase==="summary"?"已完成送達":F?f.phase==="docking"?"已抵達停靠車格":"已抵達目的地":`剩餘 ${R(T)}`,this.el.raEtaTxt.textContent=f.phase==="summary"?`已結算 · NT$${f.lastPayment.toLocaleString()}`:F?f.phase==="docking"?"停靠中 DOCKING":"ETA 0 min":`ETA ~${I} min · NT$${f.payment.toLocaleString()}`;const z=t.exploration?.exploredPercent??0;if(this.el.raExploreTag.textContent=`探索 ${z.toFixed(1)}%`,this.el.wmExploreBadge.textContent=`花東探索率 ${z.toFixed(1)}%（${(t.exploration?.exploredKm??0).toFixed(1)} / ${(t.exploration?.totalKm??30).toFixed(1)} km）`,f.phase==="summary")this.el.jobDist.textContent=`已賺 NT$ ${f.lastPayment.toLocaleString()} — 按 Enter 接下一份工作`,this.el.gpsTurn.style.display="none";else if(t.loadingProgress>0)this.el.jobDist.textContent=f.phase==="toPickup"?"裝貨中… Loading cargo":"卸貨中… Unloading";else if(this.el.jobDist.textContent=F?f.phase==="docking"?"停靠中 — 對準車格後按 T 脫鉤":`已抵達目的地 — 請停靠車格 · NT$${f.payment.toLocaleString()}`:`距離 ${R(T)} · 預估 NT$ ${f.payment.toLocaleString()}`,t.nextTurn){this.el.gpsTurn.style.display="flex";const h={straight:"↑",left:"↰",right:"↱",arrive:"🏁"},S={straight:"直行",left:"左轉",right:"右轉",arrive:"抵達"},k=t.nextTurn.nextRouteCode==="connector"?"聯絡道":t.nextTurn.nextRouteCode;if(t.nextTurn.rerouting)this.el.gpsTurnIcon.textContent="⟳",this.el.gpsTurnText.textContent=`重新規劃路線 Rerouting...（${k} · ${t.nextTurn.nodeNameZh}）`;else if(t.nextTurn.uTurn)this.el.gpsTurnIcon.textContent="↺",this.el.gpsTurnText.textContent=`請迴轉 U-turn 返回路線（${k} · ${t.nextTurn.nodeNameZh}）`;else{this.el.gpsTurnIcon.textContent=h[t.nextTurn.action];const A=t.nextTurn.distM>=1e3?`${(t.nextTurn.distM/1e3).toFixed(1)} km`:`${Math.max(10,Math.round(t.nextTurn.distM/10)*10)} m`,C=t.nextTurn.distM<12&&t.nextTurn.action==="arrive";this.el.gpsTurnText.textContent=C?`已抵達 ${t.nextTurn.nodeNameZh} — 請停靠車格`:t.nextTurn.action==="arrive"?`前方 ${A} 抵達 ${t.nextTurn.nodeNameZh}`:`前方 ${A} ${S[t.nextTurn.action]} ${k}（${t.nextTurn.nodeNameZh}）`}}else this.el.gpsTurn.style.display="none";const O=t.currentRouteCode?t.currentRouteCode==="connector"?"聯絡道":t.currentRouteCode:"花東公路";this.el.gpsRoadBadge.textContent=O,this.el.raSpeedLimit.textContent=String(t.currentRoadSpeedLimit??80);const V=Math.round(t.elevationM??0),X=t.gradePct??0,nt=X>=.3?`+${X.toFixed(1)}%`:X<=-.3?`${X.toFixed(1)}%`:"0.0%";if(this.el.gpsGradeText.textContent=`海拔 ${V}m · 坡度 ${nt}`,this.el.legBadge){const h=f.phase==="summary"?f.finalDepot??f.to:f.phase==="toPickup"||f.phase==="loading"?f.from:f.to;this.el.legBadge.textContent=f.phase==="summary"?`✅ 已完成 ${h.nameZh} (${h.nameEn})`:`Leg ${f.legIndex+1}/${f.legCount} → ${h.nameZh} (${h.nameEn})`}if(this.el.raStatusStrip){const h=Math.round(t.fatiguePct??0),S=t.cargoDamagePct??0;this.el.raStatusFatigue.textContent=`${h}%`,this.el.raStatusFatigueRow.className=`raStatusRow${h>=80?" danger":h>=50?" warn":""}`,this.el.raStatusCargo.textContent=`${S.toFixed(1)}%`,this.el.raStatusCargoRow.className=`raStatusRow${S>=10?" danger":S>.05?" warn":""}`;const k=f.deadlineSec??f.urgentDeadlineSec;let A="— 無時限",C="raStatusRow";if(f.phase==="summary")A="✅ 已送達";else if(k!==null&&(f.phase==="toDeliver"||f.phase==="docking")){const E=Math.ceil(k-f.elapsed);if(E<=0)A="⚠ 逾時 OVERDUE",C="raStatusRow danger";else{const P=Math.floor(E/3600),K=Math.floor(E%3600/60),tt=String(E%60).padStart(2,"0");A=`${f.express?"⚡ ":""}${P>0?`${P}:`:""}${String(K).padStart(2,"0")}:${tt}`,C=`raStatusRow${E<60?" danger":E<180?" warn":""}`}}else if(k!==null){const E=Math.floor(k/60),P=String(k%60).padStart(2,"0");A=`尚未開始 ${E}:${P}`}this.el.raStatusDeadline.textContent=A,this.el.raStatusDeadlineRow.className=C}if(this.el.raStatusAvgRow){const h=t.avgSpeedZone;h&&h.active?(this.el.raStatusAvgRow.style.display="flex",this.el.raStatusAvgRow.className=`raStatusRow${h.avgKmh>h.limitKmh+10?" danger":h.avgKmh>h.limitKmh?" warn":""}`,this.el.raStatusAvg.textContent=`${h.avgKmh.toFixed(1)} km/h · 限 ${h.limitKmh}（剩 ${Math.max(0,Math.round(h.remainingM))} m）`):this.el.raStatusAvgRow.style.display="none"}if(this.el.refuelModal){const h=t.refuel,S=!!h?.active;S!==this.refuelVisible&&(this.refuelVisible=S,this.el.refuelModal.style.display=S?"block":"none"),S&&h&&(this.el.rfStation.textContent=h.stationZh,this.el.rfPrice.textContent=h.priceNT.toFixed(1),this.el.rfLitres.textContent=`${h.litres.toFixed(1)} L`,this.el.rfCap.textContent=`${Math.round(h.capacity)} L`,this.el.rfCost.textContent=`NT$ ${bt(h.costNT)}`,this.el.rfGaugeFill.style.width=`${Math.max(0,Math.min(100,h.litres/h.capacity*100))}%`)}this.el.raCompactStrip.innerHTML=`<b>${O}</b> (限速 ${t.currentRoadSpeedLimit??80}) · 剩餘 <b>${R(t.distanceKmShown)}</b> · 探索 ${z.toFixed(1)}%<br>${f.cargoZh} (${f.from.nameZh}→${f.to.nameZh})`,this.el.raMinInfo.textContent=`${O} · ${R(t.distanceKmShown)} · 探索 ${z.toFixed(1)}%`;const yt=Math.round(t.fuelLitres??350),rt=Math.round(yt/.32);this.el.raEngVal.textContent=`${t.engineHp??460} hp`,this.el.raGbVal.textContent=`${t.gearCount??12} 速 (${t.transmissionMode==="sequential"?"手排":"自排"})`,this.el.raRangeVal.textContent=`${yt} L (~${rt} km)`,this.el.raAirVal.textContent=`${p.toFixed(1)} bar`,this.el.raDmgVal.textContent=`${q.toFixed(1)}% / ${w.toFixed(1)}%`,this.el.raLvlVal.textContent=`Lv.${t.driverLevel??1} · 疲勞 ${Math.round(t.fatiguePct??0)}%`;const gt=f.activeDockBay,wt=gt?Math.hypot(gt.centerX-t.truckX,gt.centerZ-t.truckZ)<55:!1;this.dockingModal.updateAlignmentMeter(f.phase==="docking"&&!f.deliveryChoiceOpen&&wt,f.dockingTier,f.dockingEval);const Bt=t.targetX-t.truckX,Et=t.targetZ-t.truckZ,Rt=Le(t.truckYaw,Bt,Et);this.el.navArrow.style.transform=`rotate(${Rt*180/Math.PI}deg)`;let m="";t.lowAirWarning?m="⚠ 氣壓過低 LOW AIR PRESSURE (<5.5 bar)":t.jackknifeWarning?m="⚠ 拖車折疊警告 JACKKNIFE WARNING":t.wrongWay&&Math.abs(t.speedKmh)>8?m="⚠ 逆向行駛 WRONG WAY":t.offroad&&Math.abs(t.speedKmh)>2?m="⚠ 越野 Off-road — 回到馬路上！":t.hit&&(m="💥 碰撞！"),this.el.warn.textContent=m,this.el.prompt.style.display=t.prompt?"block":"none",this.el.prompt.textContent=t.prompt,t.loadingProgress>0?(this.el.loadWrap.style.display="block",this.el.loadBar.style.width=`${Math.round(t.loadingProgress*100)}%`):this.el.loadWrap.style.display="none",this.routeAdvisorMode==="full"&&this.routeAdvisorTab==="gps"&&this.drawGpsMinimap(t),this.worldMapOpen&&this.drawWorldMap(t)}corridorStroke(t,e){return e==="tunnel"?"#f2d680":e==="bridge"?"#ff8578":t==="台11線"?"#7ce0ff":t==="台9線"?"#8ef2ac":t==="台11甲"||t==="台30線"?"#f5c45d":"#d2dce6"}drawGpsMinimap(t){const e=this.miniCtx;if(!e)return;const a=248,n=148,r=960,o=r*n/a,i=x=>a*.5+(x-t.truckX)/r*a,s=x=>n*.5-(x-t.truckZ)/o*n;e.clearRect(0,0,a,n),e.fillStyle="#0c2b1e",e.fillRect(0,0,a,n),e.fillStyle="#114d78",e.beginPath();const l=t.truckZ+o*.65,c=t.truckZ-o*.65;e.moveTo(a+4,0);for(let x=0;x<=16;x++){const y=l+(c-l)*x/16;e.lineTo(i(this.world.map.coastXAtZ(y)),s(y))}e.lineTo(a+4,n),e.closePath(),e.fill();const d=t.truckX-r*.7,p=t.truckX+r*.7,v=t.truckZ-o*.7,B=t.truckZ+o*.7;for(const x of this.world.graph.edges){if(x.aabb.maxX<d||x.aabb.minX>p||x.aabb.maxZ<v||x.aabb.minZ>B)continue;e.save();const y=t.exploredEdges?.has(x.id)??!1;e.strokeStyle=y?"#f6c445":this.corridorStroke(x.routeCode,x.style),e.lineWidth=x.style==="mountain_pass"?2.5:3,x.style==="tunnel"&&e.setLineDash([5,4]),e.beginPath();for(let g=0;g<x.samples.length;g+=2){const N=x.samples[g],G=i(N.x),q=s(N.z);g===0?e.moveTo(G,q):e.lineTo(G,q)}const b=x.samples[x.samples.length-1];e.lineTo(i(b.x),s(b.z)),e.stroke(),e.restore()}const u=t.activeRoute;if(u&&u.found&&u.polyline.length>1){e.save(),e.strokeStyle="#ffd644",e.lineWidth=4,e.lineCap="round",e.lineJoin="round",e.beginPath();for(let y=0;y<u.polyline.length;y+=2){const b=u.polyline[y],g=i(b.x),N=s(b.z);y===0?e.moveTo(g,N):e.lineTo(g,N)}const x=u.polyline[u.polyline.length-1];e.lineTo(i(x.x),s(x.z)),e.stroke(),e.restore()}for(const x of this.world.servicePoints){if(x.kind!=="fuel")continue;const y=i(x.x),b=s(x.z);y<-10||y>a+10||b<-10||b>n+10||(e.fillStyle="#52c4ff",e.beginPath(),e.arc(y,b,3.2,0,Math.PI*2),e.fill())}for(const x of this.world.depots){const y=i(x.zoneCenter.x),b=s(x.zoneCenter.z);if(y<-24||y>a+24||b<-24||b>n+24)continue;const g=t.job.targetDepot.id===x.id&&t.job.phase!=="summary";e.fillStyle=g?"#ffb347":"#d4f0ff",e.beginPath(),e.arc(y,b,g?4.8:3.4,0,Math.PI*2),e.fill(),e.fillStyle="#ffffff",e.font='bold 10px "Noto Sans TC",sans-serif',e.textAlign="center",e.fillText(x.nameZh,y,b-7)}e.save(),e.translate(a*.5,n*.5),e.rotate(t.truckYaw),e.fillStyle="#ff4e3e",e.strokeStyle="#ffffff",e.lineWidth=1.4,e.beginPath(),e.moveTo(0,-8),e.lineTo(5.5,6),e.lineTo(0,3),e.lineTo(-5.5,6),e.closePath(),e.fill(),e.stroke(),e.restore()}drawWorldMap(t){const e=this.worldMapCtx;if(!e)return;const a=960,n=520,r=t.routePreference??"fastest";this.root.querySelectorAll(".wmPrefBtn").forEach(T=>{T.classList.toggle("active",T.dataset.pref===r)});const o=-3250,i=2550,s=-4850,l=4850,p=Math.min((a-48*2)/(i-o),(n-26*2)/(l-s)),v=(o+i)*.5,B=(s+l)*.5,u=T=>a*.5+(T-v)*p,x=T=>n*.5-(T-B)*p;e.clearRect(0,0,a,n),e.fillStyle="#0e2920",e.fillRect(0,0,a,n),e.fillStyle="#0d4a75",e.beginPath(),e.moveTo(a,0);for(let T=0;T<=40;T++){const F=l-(l-s)*T/40;e.lineTo(u(this.world.map.coastXAtZ(F)),x(F))}e.lineTo(a,n),e.closePath(),e.fill(),e.strokeStyle="rgba(170,226,245,0.45)",e.lineWidth=1.6,e.beginPath();for(let T=0;T<=40;T++){const F=l-(l-s)*T/40,I=u(this.world.map.coastXAtZ(F)),z=x(F);T===0?e.moveTo(I,z):e.lineTo(I,z)}e.stroke(),e.fillStyle="rgba(162,220,255,0.42)",e.font='bold 17px "Noto Sans TC",sans-serif',e.textAlign="center",e.fillText("太 平 洋   PACIFIC OCEAN",u(2190),n*.52),e.fillStyle="rgba(176,220,185,0.34)",e.fillText("海岸山脈",u(-360),x(360)),e.fillText("中央山脈",u(-2820),x(-200));const y=t.exploredEdges??new Set;for(const T of this.world.graph.edges){const F=y.has(T.id);e.save(),e.strokeStyle=F?"#f6c445":"#4b6173",e.lineWidth=F?4.4:3.4,e.lineCap="round",T.style==="tunnel"&&e.setLineDash([7,5]),e.beginPath();for(let z=0;z<T.samples.length;z+=2){const O=T.samples[z],V=u(O.x),X=x(O.z);z===0?e.moveTo(V,X):e.lineTo(V,X)}const I=T.samples[T.samples.length-1];e.lineTo(u(I.x),x(I.z)),e.stroke(),e.restore()}const b=t.activeRoute;if(b&&b.found&&b.polyline.length>1){e.save(),e.shadowColor="rgba(92, 245, 162, 0.85)",e.shadowBlur=10,e.strokeStyle="#5cf5a2",e.lineWidth=4.8,e.lineCap="round",e.lineJoin="round",e.beginPath();for(let F=0;F<b.polyline.length;F+=2){const I=b.polyline[F],z=u(I.x),O=x(I.z);F===0?e.moveTo(z,O):e.lineTo(z,O)}const T=b.polyline[b.polyline.length-1];e.lineTo(u(T.x),x(T.z)),e.stroke(),e.restore()}const g=(T,F,I,z)=>{const O=u(F),V=x(I);e.fillStyle=z,e.strokeStyle="#ffffff",e.lineWidth=1.5,e.beginPath(),e.roundRect(O-24,V-11,48,22,6),e.fill(),e.stroke(),e.fillStyle="#ffffff",e.font='bold 11px "Noto Sans TC",sans-serif',e.textAlign="center",e.textBaseline="middle",e.fillText(T,O,V+.5)};g("台11線",1560,2350,"#0c6b94"),g("台11線",1600,-1450,"#0c6b94"),g("台9線",-2320,2100,"#147542"),g("台9線",-2280,-1800,"#147542"),g("台11甲",-360,2100,"#a86a12"),g("台30線",-230,-1310,"#a86a12"),e.fillStyle="#ffe7a8",e.font='bold 11px "Noto Sans TC",sans-serif',e.textAlign="center",e.textBaseline="alphabetic",e.fillText("🚇 玉長隧道 620m",u(-230),x(-960)-14),e.textAlign="left",e.fillText("🌉 東河橋",u(1420),x(-2930)+4),e.fillText("🏝 三仙台",u(1740),x(-1960)+4),e.fillText("🌉 秀姑巒溪橋",u(-1960),x(320)+4);for(const T of this.world.servicePoints)T.kind==="fuel"&&(e.fillStyle="#3cb8ff",e.beginPath(),e.arc(u(T.x),x(T.z),4.5,0,Math.PI*2),e.fill());const N=new Map;if(t.marketContracts)for(const T of t.marketContracts)N.set(T.fromId,(N.get(T.fromId)??0)+1);this.worldMapDepotHits=[];for(const T of this.world.depots){const F=u(T.zoneCenter.x),I=x(T.zoneCenter.z);this.worldMapDepotHits.push({depotId:T.id,mx:F,my:I});const z=t.job.targetDepot.id===T.id&&t.job.phase!=="summary",O=t.job.to.id===T.id,V=t.job.from.id===T.id;e.fillStyle=z?"#ffb347":O?"#7ef5b5":V?"#7cc8ff":"#e8f4ff",e.strokeStyle="#081822",e.lineWidth=2,e.beginPath(),e.arc(F,I,z?7.5:5.8,0,Math.PI*2),e.fill(),e.stroke(),z&&(e.strokeStyle="#ffe082",e.lineWidth=2,e.beginPath(),e.arc(F,I,12+Math.sin(Date.now()/190)*2,0,Math.PI*2),e.stroke());const X=N.get(T.id)??0,nt=T.corridor==="台11線";e.fillStyle="#ffffff",e.font=`bold ${z?13:11.5}px "Noto Sans TC",sans-serif`,e.textAlign=nt?"left":"right",e.fillText(`${T.nameZh}${X>0?` (${X})`:""}`,F+(nt?12:-12),I+4)}const G=u(t.truckX),q=x(t.truckZ);e.save(),e.translate(G,q),e.rotate(t.truckYaw),e.fillStyle="#ff4e3e",e.strokeStyle="#ffffff",e.lineWidth=1.8,e.beginPath(),e.moveTo(0,-10),e.lineTo(7,8),e.lineTo(0,4.5),e.lineTo(-7,8),e.closePath(),e.fill(),e.stroke(),e.restore();const w=(this.world.totalLength/1e3).toFixed(1),f=b?.found?(b.totalLengthM/1e3).toFixed(2):"—",M=b?.found?(b.totalLengthM*Be).toFixed(1):"—",D=b?.found?Array.from(new Set(b.steps.map(T=>T.edge.routeCode==="connector"?"聯絡道":T.edge.routeCode))).join(" → "):"—",R=`${(t.exploration?.exploredPercent??0).toFixed(1)}%`;this.el.wmStats.textContent=`路網 ${w} km · 探索 ${R} · 導航 ${f} km (顯示 ${M} km) · ${D}`}}export{de as BIND_ACTIONS,Aa as Hud,ce as formatPlaytime};
