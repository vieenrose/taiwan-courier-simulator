/**
 * Phase 7 Taiwanese traffic citation / inspection slip modal
 * (`舉發違反道路交通管理事件通知單`) shown on police pull-over/stop.
 * Stylised paper slip with itemised violation, fine breakdown, [Enter/E]
 * acknowledgement and a subtle red/blue screen-edge strobe while open.
 */

export interface CitationDetails {
  checkpointZh: string;
  jurisdictionZh?: string;
  limitKmh: number;
  speedKmh: number;
  fineNT: number;
  issueTimeSec: number;
  kind: "speeding" | "inspection";
}

export interface CitationModalCallbacks {
  onAcknowledge(): void;
}

export const CITATION_MODAL_CSS = `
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
`;

export class CitationModal {
  readonly root: HTMLDivElement;
  readonly strobe: HTMLDivElement;
  open = false;
  lastAcknowledged = false;
  private readonly bodyEl: HTMLElement;
  private callbacks: CitationModalCallbacks | null = null;

  constructor(parent: HTMLElement) {
    const strobe = document.createElement("div");
    strobe.id = "citationStrobe";
    parent.appendChild(strobe);
    this.strobe = strobe;

    const el = document.createElement("div");
    el.id = "citationModal";
    el.innerHTML = `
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
    `;
    parent.appendChild(el);
    this.root = el;
    this.bodyEl = el.querySelector("#citViolationBox") as HTMLElement;
    (el.querySelector("#citAckBtn") as HTMLButtonElement).addEventListener("click", () => {
      this.callbacks?.onAcknowledge();
    });
  }

  setCallbacks(cb: CitationModalCallbacks): void { this.callbacks = cb; }

  setOpen(open: boolean, details?: CitationDetails): void {
    this.open = open;
    this.root.style.display = open ? "flex" : "none";
    this.strobe.style.display = open ? "block" : "none";
    if (open && details) {
      this.lastAcknowledged = false;
      const q = (sel: string) => this.root.querySelector(sel) as HTMLElement;
      q("#citLocation").textContent = details.checkpointZh;
      const jur = details.jurisdictionZh ?? "花蓮縣警察局";
      const subEl = q("#citSubtitle");
      if (subEl) subEl.textContent = `TAIWAN TRAFFIC CITATION & ROADSIDE INSPECTION SLIP · ${jur}交通隊`;
      const totalSec = Math.max(0, Math.round(details.issueTimeSec));
      const hh = String(Math.floor((10.25 * 3600 + totalSec) / 3600) % 24).padStart(2, "0");
      const mm = String(Math.floor(((10.25 * 3600 + totalSec) % 3600) / 60)).padStart(2, "0");
      q("#citTime").textContent = `${hh}:${mm} · ${jur}`;
      const over = Math.max(0, Math.round(details.speedKmh - details.limitKmh));
      const article = over > 40 ? 43 : 40;
      const isArt43 = article === 43;
      const base = isArt43 ? 12000 : 1200;
      const perKm = 60;
      const excessCharge = Math.min(Math.max(0, details.fineNT - base), over * perKm);
      const capped = !isArt43 && base + excessCharge > 2500;
      const art43Extra = Math.max(0, details.fineNT - base);
      const art43Capped = isArt43 && base + Math.max(0, over - 40) * 600 > 36000;
      this.bodyEl.innerHTML = `
        <div class="citViolationLine"><span>違規事實 Violation</span><b>${isArt43 ? "嚴重超速行駛 Severe Speeding（第43條）" : "超速行駛 Speeding（第40條）"}</b></div>
        <div class="citViolationLine"><span>限速 / 實測 Speed Limit / Recorded</span><b>${details.limitKmh} km/h · ${Math.round(details.speedKmh)} km/h（+${over}）</b></div>
        <div class="citViolationLine"><span>查核狀態 Inspection Status</span><b>${details.kind === "inspection" ? "路檢攔查 · 已核對駕照與行照" : "測速/攔查舉發 · 證件核對完成"}</b></div>
        <div class="citViolationLine"><span>記點 Points</span><b>${isArt43 ? "違規記點 3 點 · 吊扣牌照 6 個月（第43條）" : "違規記點 1 點 · 需參加道安講習（1 年內 2 次以上）"}</b></div>
      `;
      q("#citTbody").innerHTML = isArt43
        ? `
          <tr><td>第43條 嚴重超速（>+40 km/h）基本罰鍰 Base fine</td><td>NT$ ${base.toLocaleString()}</td></tr>
          <tr><td>超出 40 km/h 部分 +${Math.max(0, over - 40)} km/h × NT$ 600/km</td><td>NT$ ${Math.round(art43Extra).toLocaleString()}</td></tr>
          ${art43Capped ? `<tr><td>第43條法定上限調整 Statutory cap</td><td>NT$ 36,000</td></tr>` : ""}
          <tr><td>本趟罰單扣款 Job fines total</td><td>NT$ ${Math.round(details.fineNT).toLocaleString()}</td></tr>
          <tr id="citTotalRow"><td>應繳總額 TOTAL</td><td>NT$ ${Math.round(details.fineNT).toLocaleString()}</td></tr>
        `
        : `
          <tr><td>第40條 超速行駛基本罰鍰 Base fine</td><td>NT$ ${base.toLocaleString()}</td></tr>
          <tr><td>超速 ${over} km/h × NT$ ${perKm}/km</td><td>NT$ ${Math.round(excessCharge).toLocaleString()}</td></tr>
          ${capped ? `<tr><td>第40條法定罰鍰上限調整 Statutory cap</td><td>NT$ 2,500</td></tr>` : ""}
          <tr><td>本趟罰單扣款 Job fines total</td><td>NT$ ${Math.round(details.fineNT).toLocaleString()}</td></tr>
          <tr id="citTotalRow"><td>應繳總額 TOTAL</td><td>NT$ ${Math.round(details.fineNT).toLocaleString()}</td></tr>
        `;
      const noteEl = this.root.querySelector(".citNote");
      if (noteEl) {
        noteEl.textContent = isArt43
          ? "依《道路交通管理處罰條例》第 43 條第 1 項第 2 款（行車速度超過規定之最高時速 40 公里以上）及第 92 條規定舉發。請於 30 日內持本單至指定金融機構繳納罰鍰；本趟酬勞結算時將自動扣除罰鍰總額。如對舉發事實有異議，得於到案日前提出陳述。"
          : "依《道路交通管理處罰條例》第 40 條（超速行駛）及第 92 條規定舉發。請於 30 日內持本單至指定金融機構繳納罰鍰；本趟酬勞結算時將自動扣除罰鍰總額。如對舉發事實有異議，得於到案日前提出陳述。";
      }
    }
  }

  markAcknowledged(): void {
    this.lastAcknowledged = true;
    this.setOpen(false);
  }
}
