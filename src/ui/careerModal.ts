/**
 * Phase-6 Career / Bank / Fleet / Saves modal (`Digit7` key, also from the
 * pause menu). Tabs: Bank (loans + monthly costs), Trucks (whole-truck
 * purchases with trade-in + depot garages), Hire (driver stub), Achievements,
 * Saves (multi-slot profiles + JSON export/import).
 */
import type { ProfileData } from "../profile";
import {
  ACHIEVEMENTS,
  HIRABLE_DRIVERS,
  TRUCK_MODELS,
  computeMonthlyCosts,
  getTruckModel,
  simulateHiredDriversMonth,
  tradeInValueNT,
  type TruckModelId,
} from "../career/phase6";
import { getEastTaiwanMap } from "../world/eastTaiwanMap";
import { validateProfileJson, type ProfileSlotSummary } from "../profile";

export type CareerTab = "bank" | "trucks" | "hire" | "achievements" | "saves";

export interface CareerModalCallbacks {
  onTakeLoan(amountNT: number): boolean;
  onRepayLoan(amountNT?: number): boolean;
  onBuyTruck(id: TruckModelId): boolean;
  onBuyGarage(depotId: string): boolean;
  onHireDriver(id: string): boolean;
  onFireDriver(id: string): boolean;
  onCreateSlot(name: string): string;
  onLoadSlot(id: string): boolean;
  onDeleteSlot(id: string): boolean;
  onExport(): string;
  onImport(json: string): boolean;
  onClose(): void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDebug = Record<string, any>;

export const CAREER_MODAL_CSS = `
#careerModal{position:fixed;top:16px;left:16px;bottom:16px;width:min(520px,94vw);box-sizing:border-box;display:none;flex-direction:column;background:rgba(10,18,26,.95);border:1px solid rgba(240,200,90,.45);border-radius:14px;padding:14px 16px;color:#edf5fb;box-shadow:0 18px 54px rgba(0,0,0,.64);backdrop-filter:blur(8px);pointer-events:auto;z-index:27}
#cmHeader{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
#cmHeader h2{margin:0;font-size:16px;letter-spacing:.3px}
#cmSummary{display:flex;justify-content:space-between;gap:10px;padding:8px 10px;border-radius:9px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);margin-bottom:9px;font-size:12px;flex-wrap:wrap}
#cmMoney{font-size:15px;font-weight:800;color:#9df2c0;font-variant-numeric:tabular-nums}
.cmTabBtn{padding:6px 4px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#cbe0ee;font-size:11.5px;font-weight:700;cursor:pointer;text-align:center}
.cmTabBtn.active{background:#8a6420;border-color:#f0c85a;color:#fff}
#cmBody{overflow-y:auto;overflow-x:hidden;flex:1;display:flex;flex-direction:column;gap:8px;padding-right:4px;min-width:0;scrollbar-color:#3d6a86 #0c1620;scrollbar-width:thin}
#cmBody::-webkit-scrollbar{width:9px}
#cmBody::-webkit-scrollbar-track{background:#0c1620;border-radius:6px}
#cmBody::-webkit-scrollbar-thumb{background:#3d6a86;border-radius:6px;border:2px solid #0c1620}
#cmImportStatus{font-size:11.5px;min-height:16px;margin-top:2px;color:#9df2c0}
#cmImportStatus.err{color:#ffb0a0}
.cmSlotStats{display:flex;flex-wrap:wrap;gap:3px 8px;margin-top:4px;font-size:10.5px;color:#b8d4e6;font-variant-numeric:tabular-nums}
.cmSlotStats b{color:#ffe08a}
.cmActiveBadge{display:inline-block;padding:2px 7px;border-radius:5px;background:rgba(46,196,120,.18);border:1px solid rgba(100,224,162,.5);color:#9bf2c6;font-size:10.5px;font-weight:800;white-space:nowrap}
.cmCard{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 11px;border-radius:9px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.11)}
.cmCard.equipped{border-color:#f0c85a;background:rgba(160,120,30,.16)}
.cmCard.locked{opacity:.62}
.cmTitle{font-weight:800;font-size:13px;color:#fff}
.cmSub{font-size:11px;color:#b8d4e6;margin-top:2px}
.cmPill{display:inline-block;padding:1px 6px;border-radius:4px;background:rgba(255,255,255,.1);color:#e6f2fa;font-weight:700;font-size:10.5px;margin:2px 3px 0 0}
.cmBtn{padding:6px 10px;border-radius:7px;border:0;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap;background:linear-gradient(180deg,#e0a326,#b37a12);color:#13171c}
.cmBtn.alt{background:#216e9a;color:#fff}
.cmBtn.danger{background:#8c2f26;color:#fff}
.cmBtn:disabled{opacity:.42;cursor:not-allowed}
.cmSectionLabel{font-size:11px;font-weight:800;color:#f0c85a;letter-spacing:.7px;margin:8px 0 2px;text-transform:uppercase}
.cmRowBtns{display:flex;gap:6px;flex-wrap:wrap}
`;

const comma = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const nt = (v: number) => `NT$ ${comma(v)}`;

export class CareerModal {
  readonly root: HTMLDivElement;
  open = false;
  activeTab: CareerTab = "bank";

  private readonly moneyEl: HTMLElement;
  private readonly summaryEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabBtns: NodeListOf<HTMLButtonElement>;
  private lastProfile: ProfileData | null = null;
  private lastDebug: AnyDebug | null = null;
  private callbacks: CareerModalCallbacks | null = null;

  constructor(parent: HTMLElement) {
    const el = document.createElement("div");
    el.id = "careerModal";
    el.innerHTML = `
      <div id="cmHeader">
        <h2>🏦 生涯・銀行・車隊 CAREER &amp; BANK</h2>
        <button class="setBtn" id="cmCloseBtn" type="button">✕ 關閉 (7)</button>
      </div>
      <div id="cmSummary">
        <div id="cmMoney">NT$ 5,000</div>
        <div id="cmSummaryText">—</div>
      </div>
      <div id="cmTabs" style="display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-bottom:10px">
        <button class="cmTabBtn active" data-tab="bank" type="button">🏦 銀行</button>
        <button class="cmTabBtn" data-tab="trucks" type="button">🚛 卡車</button>
        <button class="cmTabBtn" data-tab="hire" type="button">🧑‍✈️ 僱用</button>
        <button class="cmTabBtn" data-tab="achievements" type="button">🏆 成就</button>
        <button class="cmTabBtn" data-tab="saves" type="button">💾 存檔</button>
      </div>
      <div id="cmBody"></div>
    `;
    parent.appendChild(el);
    this.root = el;
    this.moneyEl = el.querySelector("#cmMoney") as HTMLElement;
    this.summaryEl = el.querySelector("#cmSummaryText") as HTMLElement;
    this.bodyEl = el.querySelector("#cmBody") as HTMLElement;
    this.tabBtns = el.querySelectorAll(".cmTabBtn");
    this.tabBtns.forEach((btn) => btn.addEventListener("click", () => this.setTab((btn.dataset.tab as CareerTab) ?? "bank")));
    (el.querySelector("#cmCloseBtn") as HTMLButtonElement).addEventListener("click", () => this.callbacks?.onClose());
    this.bodyEl.addEventListener("click", (e) => this.onBodyClick(e));
    this.root.addEventListener("change", (e) => {
      const input = e.target as HTMLInputElement;
      if (!input || input.id !== "cmImportFile") return;
      const file = input.files?.[0];
      const status = this.root.querySelector("#cmImportStatus") as HTMLElement | null;
      if (!file) return;
      if (file.size > 512 * 1024) {
        if (status) { status.textContent = "❌ 檔案過大（上限 512 KB）File too large"; status.className = "err"; }
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result ?? "");
        const res = validateProfileJson(text);
        if (!res.ok) {
          if (status) { status.textContent = `❌ 驗證失敗：${res.error ?? "Invalid profile file"}`; status.className = "err"; }
          return;
        }
        if (status) { status.textContent = "✅ 存檔格式與校驗碼通過 — 正在匯入並重新整理…"; status.className = ""; }
        this.callbacks?.onImport(text);
      };
      reader.onerror = () => {
        if (status) { status.textContent = "❌ 讀取檔案失敗 Failed to read file"; status.className = "err"; }
      };
      reader.readAsText(file);
      input.value = "";
    });
  }

  setCallbacks(cb: CareerModalCallbacks): void { this.callbacks = cb; }

  setTab(tab: CareerTab): void {
    this.activeTab = tab;
    this.tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    this.render();
  }

  setOpen(open: boolean, profile?: ProfileData, debug?: AnyDebug): void {
    this.open = open;
    if (profile) this.lastProfile = profile;
    if (debug) this.lastDebug = debug;
    this.root.style.display = open ? "flex" : "none";
    if (open) this.render();
  }

  refresh(profile?: ProfileData): void {
    if (profile) this.lastProfile = profile;
    if (this.open) this.render();
  }

  private render(): void {
    const p = this.lastProfile;
    if (!p) return;
    const p6 = p.phase6;
    this.moneyEl.textContent = nt(p.money);
    const month = p6.bank.monthsElapsed + 1;
    this.summaryEl.textContent =
      `Lv.${p.career.level} · ${p.lifetime.deliveries} 趟 · 第 ${month} 個月（第 ${p6.economyDayProgress + 1}/30 天） · ` +
      `本金 ${nt(p6.bank.loanPrincipalNT)} · 車輛 ${p6.trucksOwned.length} · 司機 ${p6.hiredDrivers.length}`;
    if (this.activeTab === "bank") this.renderBank(p);
    else if (this.activeTab === "trucks") this.renderTrucks(p);
    else if (this.activeTab === "hire") this.renderHire(p);
    else if (this.activeTab === "achievements") this.renderAchievements(p);
    else this.renderSaves(p);
  }

  private renderBank(p: ProfileData): void {
    const p6 = p.phase6;
    const costs = computeMonthlyCosts({
      ownedTrucks: p6.trucksOwned.length,
      ownedGarages: p6.ownedGarages.length,
      loanPrincipalNT: p6.bank.loanPrincipalNT,
      driverWagesNT: p6.hiredDrivers.filter((d) => d.active).reduce((s, d) => s + d.wagePerMonthNT, 0),
    });
    const hired = simulateHiredDriversMonth(p6.hiredDrivers, p6.bank.monthsElapsed);
    this.bodyEl.innerHTML = `
      <div class="cmSectionLabel">銀行貸款 Bank Loan（月息 1.5% · 上限 NT$ 2,000,000）</div>
      <div class="cmCard">
        <div><div class="cmTitle">未償本金 ${nt(p6.bank.loanPrincipalNT)}</div>
        <div class="cmSub">每月利息 ${nt(costs.loanInterestNT)} · 累計已付利息 ${nt(p6.bank.totalInterestPaidNT)}</div></div>
      </div>
      <div class="cmRowBtns">
        <button class="cmBtn" data-act="loan" data-amt="100000" type="button">貸款 +10萬</button>
        <button class="cmBtn" data-act="loan" data-amt="500000" type="button">貸款 +50萬</button>
        <button class="cmBtn" data-act="loan" data-amt="1000000" type="button">貸款 +100萬</button>
        <button class="cmBtn alt" data-act="repay10" type="button">還款 10萬</button>
        <button class="cmBtn alt" data-act="repayAll" type="button">全部還清</button>
      </div>
      <div class="cmSectionLabel">每月固定成本 Monthly Costs（30 個駕駛日結算）</div>
      <div class="cmCard"><div><div class="cmTitle">保險 + 車庫維護 + 利息 + 薪資</div>
        <div class="cmSub">保險 ${nt(costs.insuranceNT)}（每車 NT$ 4,500）· 車庫 ${nt(costs.depotFeesNT)}（每座 NT$ 3,000）· 利息 ${nt(costs.loanInterestNT)} · 薪資 ${nt(costs.driverWagesNT)}</div>
        <div class="cmSub">僱用司機每月收入約 ${nt(hired.grossNT)}（stub 模擬）→ 每月淨支出約 ${nt(costs.totalNT - hired.grossNT)}</div></div></div>
      <div class="cmCard"><div><div class="cmTitle">結算節奏</div>
        <div class="cmSub">每 180 秒真實駕駛 = 1 個遊戲日；第 30 天自動結算並存檔。偶爾休息與送達也會自動存檔。</div></div></div>
    `;
  }

  private renderTrucks(p: ProfileData): void {
    const p6 = p.phase6;
    const cards = TRUCK_MODELS.map((t) => {
      const owned = p6.trucksOwned.includes(t.id);
      const current = p6.currentTruckModel === t.id;
      const tradeIn = tradeInValueNT(p6.currentTruckModel, p.lifetime.deliveries);
      const netCost = Math.max(0, t.priceNT - tradeIn);
      const btn = current
        ? `<button class="cmBtn" disabled type="button">目前車輛</button>`
        : owned
          ? `<button class="cmBtn alt" data-act="truck" data-id="${t.id}" type="button">切換車輛</button>`
          : `<button class="cmBtn" data-act="truck" data-id="${t.id}" type="button">購買 ${nt(netCost)}</button>`;
      return `<div class="cmCard ${current ? "equipped" : ""}">
        <div><div class="cmTitle">${t.nameZh} <span style="color:#9fc6e8;font-size:11px">${t.nameEn}</span></div>
        <div class="cmSub">${t.descZh}</div>
        <div><span class="cmPill">${t.hp} hp</span><span class="cmPill">${t.torqueNm.toLocaleString()} Nm</span><span class="cmPill">油耗 ×${t.fuelMult.toFixed(2)}</span><span class="cmPill">售價 ${nt(t.priceNT)}</span></div>
        ${owned && !current ? "" : `<div class="cmSub">以現行 ${getTruckModel(p6.currentTruckModel).nameZh} 以舊換新可抵 ${nt(tradeIn)}</div>`}
        </div>${btn}</div>`;
    }).join("");
    const depots = getEastTaiwanMap().depots.map((d) => {
      const owned = p6.ownedGarages.includes(d.id);
      return `<div class="cmCard ${owned ? "equipped" : ""}">
        <div><div class="cmTitle">${d.nameZh} 車庫</div><div class="cmSub">${owned ? "已擁有（每月維護 NT$ 3,000）" : "設立費 NT$ 300,000 · 每月維護 NT$ 3,000"}</div></div>
        ${owned ? `<button class="cmBtn" disabled type="button">已擁有</button>` : `<button class="cmBtn" data-act="garage" data-id="${d.id}" type="button">設立車庫</button>`}
      </div>`;
    }).join("");
    this.bodyEl.innerHTML = `
      <div class="cmSectionLabel">卡車車型 Truck Models（同一 COE 駕駛艙，動力/油耗依車型）</div>
      ${cards}
      <div class="cmSectionLabel">據點車庫 Depot Garages</div>
      ${depots}`;
  }

  private renderHire(p: ProfileData): void {
    const hired = simulateHiredDriversMonth(p.phase6.hiredDrivers, p.phase6.bank.monthsElapsed);
    const cards = HIRABLE_DRIVERS.map((d) => {
      const isHired = p.phase6.hiredDrivers.some((h) => h.id === d.id);
      const gross = simulateHiredDriversMonth([d], p.phase6.bank.monthsElapsed).grossNT;
      return `<div class="cmCard ${isHired ? "equipped" : ""}">
        <div><div class="cmTitle">${d.nameZh} <span style="color:#9fc6e8;font-size:11px">${d.nameEn}</span></div>
        <div class="cmSub">技能 ${"⭐".repeat(d.skill)} · 月薪 ${nt(d.wagePerMonthNT)} · 每月預估收入 ${nt(gross)}</div></div>
        ${isHired
          ? `<button class="cmBtn danger" data-act="fire" data-id="${d.id}" type="button">解僱</button>`
          : `<button class="cmBtn" data-act="hire" data-id="${d.id}" type="button">聘用（首月薪資）</button>`}
      </div>`;
    }).join("");
    this.bodyEl.innerHTML = `
      <div class="cmSectionLabel">僱用駕駛 Hire-a-Driver（stub：每月自動結算收入−薪資）</div>
      ${cards}
      <div class="cmCard"><div><div class="cmTitle">目前小隊月結</div>
        <div class="cmSub">收入 ${nt(hired.grossNT)} − 薪資 ${nt(hired.wagesNT)} = 淨 ${nt(hired.netNT)}（不含保險/利息）</div></div></div>
    `;
  }

  private renderAchievements(p: ProfileData): void {
    const unlocked = new Set(p.phase6.achievements);
    const cards = ACHIEVEMENTS.map((a) => {
      const got = unlocked.has(a.id);
      return `<div class="cmCard ${got ? "equipped" : "locked"}">
        <div><div class="cmTitle">${got ? "🏆" : "🔒"} ${a.nameZh} <span style="color:#9fc6e8;font-size:11px">${a.nameEn}</span></div>
        <div class="cmSub">${a.descZh}</div></div>
        <div>${got ? `<span class="cmPill">已解鎖</span>` : `<span class="cmPill">未解鎖</span>`}</div>
      </div>`;
    }).join("");
    this.bodyEl.innerHTML = `<div class="cmSectionLabel">成就 Achievements（${unlocked.size}/${ACHIEVEMENTS.length}）</div>${cards}`;
  }

  private renderSaves(p: ProfileData): void {
    const slots = (this.lastDebug?.slots as Array<Partial<ProfileSlotSummary> & { id: string; name: string; updatedAt: number }> | undefined) ?? [];
    const fmtPlay = (sec: number) => {
      const s = Math.max(0, Math.floor(sec));
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
      return h > 0 ? `${h}h ${m}m` : `${m}m`;
    };
    const slotCards = slots.map((s) => {
      const active = s.active ?? (s.id === this.lastDebug?.activeSlotId);
      const when = s.updatedAt ? new Date(s.updatedAt).toLocaleString() : "—";
      const stats = s.money !== undefined
        ? `<div class="cmSlotStats">
            <span>Lv.<b>${s.level ?? 1}</b></span>
            <span>💰 <b>${nt(s.money ?? 0)}</b></span>
            <span>📦 送達 <b>${s.deliveries ?? 0}</b> 趟</span>
            <span>🚛 <b>${getTruckModel((s.currentTruckModel ?? "formosa_460") as TruckModelId).nameZh}</b></span>
            <span>🏭 車庫 <b>${s.garageCount ?? 0}</b> 座</span>
            <span>⏱ 遊玩 <b>${fmtPlay(s.playTimeSec ?? 0)}</b></span>
          </div>`
        : "";
      return `<div class="cmCard ${active ? "equipped" : ""}" data-slot-id="${s.id}">
        <div><div class="cmTitle">${s.name}</div><div class="cmSub">${when}${active ? " · 目前作用中" : ""}</div>${stats}</div>
        <div class="cmRowBtns">
          ${active
            ? `<span class="cmActiveBadge">目前使用中 · 不可刪除</span>`
            : `<button class="cmBtn alt" data-act="loadSlot" data-id="${s.id}" type="button">載入</button>
               <button class="cmBtn danger" data-act="delSlot" data-id="${s.id}" type="button">刪除</button>`}
        </div></div>`;
    }).join("");
    this.bodyEl.innerHTML = `
      <div class="cmSectionLabel">生涯存檔槽 Profiles（切換/匯入後自動重新整理）</div>
      ${slotCards}
      <div class="cmRowBtns"><button class="cmBtn" data-act="newSlot" type="button">＋ 新生涯存檔槽</button></div>
      <div class="cmSectionLabel">匯出 / 匯入 JSON Export · Import</div>
      <div class="cmRowBtns">
        <button class="cmBtn alt" data-act="export" type="button">⬇ 下載 JSON 存檔</button>
        <button class="cmBtn" data-act="importFile" type="button">⬆ 上傳 JSON 存檔（.json）</button>
      </div>
      <input type="file" id="cmImportFile" accept=".json,application/json" style="display:none" />
      <div id="cmImportStatus" aria-live="polite"></div>
      <div class="cmCard"><div><div class="cmSub">存檔驗證：上傳檔案會先檢查 JSON 語法、存檔結構與內嵌校驗碼（FNV-1a checksum）；目前作用中的生涯存檔受保護，無法刪除。自動存檔：每次送達、每段多腿送達、休息完成、每月結算與探索新路段時。</div></div></div>
    `;
    void p;
  }

  private onBodyClick(e: MouseEvent): void {
    const btn = (e.target as HTMLElement).closest("button[data-act]") as HTMLButtonElement | null;
    if (!btn || !this.callbacks) return;
    const act = btn.dataset.act;
    const id = btn.dataset.id ?? "";
    const cb = this.callbacks;
    switch (act) {
      case "loan": cb.onTakeLoan(Number(btn.dataset.amt ?? 0)); break;
      case "repay10": cb.onRepayLoan(100_000); break;
      case "repayAll": cb.onRepayLoan(); break;
      case "truck": cb.onBuyTruck(id as TruckModelId); break;
      case "garage": cb.onBuyGarage(id); break;
      case "hire": cb.onHireDriver(id); break;
      case "fire": cb.onFireDriver(id); break;
      case "loadSlot": cb.onLoadSlot(id); break;
      case "delSlot": cb.onDeleteSlot(id); break;
      case "newSlot": cb.onCreateSlot("生涯 " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })); break;
      case "export": {
        const json = cb.onExport();
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "taiwan-truck-profile.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        break;
      }
      case "importFile": {
        const inp = this.root.querySelector("#cmImportFile") as HTMLInputElement | null;
        inp?.click();
        break;
      }
      default: break;
    }
    // Re-render from the (possibly updated) profile snapshot kept by Hud refresh;
    // SimSession also calls hud.refreshSettings which refreshes this modal.
    this.render();
  }
}
