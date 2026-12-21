/**
 * Phase 6 / Phase 10 Full-Screen ETS2-Style Company HQ Modal (`Digit7` key).
 *
 * Tabs (bilingual Traditional Chinese + English, zero raw enum IDs):
 *   overview      — 公司總覽 Overview / HQ (KPI dashboard, daily fleet ledger, achievements)
 *   trucks        — 車庫與車隊 Garages & Fleet (1→3 slot regional garages + truck models)
 *   configurator  — 3D 車輛改裝廠 3D Truck Configurator (live orbiting 3D preview)
 *   drivers       — 司機與調度 Drivers & Dispatch (hire, assign bay/truck, itemized daily ledger)
 *   bank          — 銀行貸款 Bank & Loans (loans, fixed costs, fleet projection)
 *   saves         — 存檔管理 Saves (multi-slot profiles, JSON export/import)
 */
import type { ProfileData } from "../profile";
import {
  ACHIEVEMENTS,
  HIRABLE_DRIVERS,
  TRUCK_MODELS,
  computeMonthlyCosts,
  getTruckModel,
  tradeInValueNT,
  type TruckModelId,
} from "../career/phase6";
import {
  ENGINE_UPGRADES,
  GEARBOX_UPGRADES,
  CAB_PAINTS,
  CAB_ACCESSORIES,
  CAB_ORNAMENTS,
  CHASSIS_CONFIGS,
  getPaintSpec,
  getChassisSpec,
  type EngineId,
  type GearboxId,
  type PaintId,
  type AccessoryId,
  type ChassisId,
  type OrnamentId,
} from "../career/garage";
import {
  REGIONAL_GARAGES,
  buildGarageSlotRows,
  simulateFleetDayLedger,
  projectFleetMonthLedger,
  getRegionalGarageDef,
  garageSlotCount,
  totalOwnedGarageSlots,
  FLEET_DAY_NAMES_ZH,
  FLEET_DAY_NAMES_EN,
  MAX_GARAGE_SLOTS,
} from "../career/fleet";
import { validateProfileJson, type ProfileSlotSummary } from "../profile";
import {
  DRIVER_SPECIALTIES,
  MAX_DRIVER_SPECIALTY_RANK,
  driverSpecialtySummary,
  getDriverSpecialties,
  getDriverSpecialtyDef,
  primarySpecialtyForDriver,
  specialtyTrainingCostNT,
  type DriverSpecialtyId,
} from "../career/driverSpecialties";
import {
  OWNED_TRAILERS,
  TRAILER_LIVERIES,
  getOwnedTrailerState,
} from "../career/trailerFleet";
import { getFleetTrend7Days, renderFleetTrendSvg } from "../career/fleetTrend";
import { TruckConfiguratorPreview } from "./truckConfigurator";
import { installScrollClipGuard, type ScrollClipGuard } from "./scrollViewport";

export type CareerTab = "overview" | "trucks" | "configurator" | "drivers" | "bank" | "saves" | "hire" | "achievements";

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
  // Phase 10 additions
  onUpgradeGarage?(depotId: string): boolean;
  onSelectEngine?(id: EngineId): boolean;
  onSelectGearbox?(id: GearboxId): boolean;
  onSelectPaint?(id: PaintId): boolean;
  onToggleAccessory?(id: AccessoryId): boolean;
  onSelectChassis?(id: ChassisId): boolean;
  onSelectOrnament?(id: OrnamentId): boolean;
  onSetCompanyName?(name: string): boolean;
  onAssignDriverSlot?(driverId: string, garageId: string, slotIndex: number): boolean;
  onAssignDriverTruck?(driverId: string, modelId: TruckModelId): boolean;
  onToggleDriverActive?(driverId: string, active: boolean): boolean;
  /** Phase 14 WP14.3 additions. */
  onTrainDriverSpecialty?(driverId: string, specialtyId: string): boolean;
  onBuyOwnedTrailer?(trailerId: string): boolean;
  onSetOwnedTrailerLivery?(trailerId: string, liveryId: string): boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDebug = Record<string, any>;

export const CAREER_MODAL_CSS = `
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
`;

const comma = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const nt = (v: number) => `NT$ ${comma(v)}`;
const pad2 = (n: number) => String(n).padStart(2, "0");
function fmtPlay(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h > 0) return `${h}h ${pad2(m)}m`;
  if (m > 0) return `${m}m ${pad2(r)}s`;
  return `${r}s`;
}
function fmtYmdHm(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return "—";
  const d = new Date(ts);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function signedNT(v: number): string {
  return `${v >= 0 ? "+" : "-"}NT$ ${comma(Math.abs(v))}`;
}

export class CareerModal {
  readonly root: HTMLDivElement;
  open = false;
  activeTab: CareerTab = "overview";

  private readonly moneyEl: HTMLElement;
  private readonly summaryEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabBtns: NodeListOf<HTMLButtonElement>;
  private lastProfile: ProfileData | null = null;
  private lastDebug: AnyDebug | null = null;
  private callbacks: CareerModalCallbacks | null = null;
  private readonly previewCanvas: HTMLCanvasElement;
  private preview: TruckConfiguratorPreview | null = null;
  private previewInitError = "";
  private bodyClipGuard: ScrollClipGuard | null = null;
  private panelClipGuard: ScrollClipGuard | null = null;

  constructor(parent: HTMLElement) {
    const el = document.createElement("div");
    el.id = "careerModal";
    el.innerHTML = `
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
    `;
    parent.appendChild(el);
    this.root = el;
    this.moneyEl = el.querySelector("#cmMoney") as HTMLElement;
    this.summaryEl = el.querySelector("#cmSummaryText") as HTMLElement;
    this.bodyEl = el.querySelector("#cmBody") as HTMLElement;
    this.tabBtns = el.querySelectorAll(".cmTabBtn");
    this.previewCanvas = document.createElement("canvas");
    this.previewCanvas.id = "cmTruckPreviewCanvas";
    this.previewCanvas.width = 900;
    this.previewCanvas.height = 430;

    this.tabBtns.forEach((btn) => btn.addEventListener("click", () => this.setTab((btn.dataset.tab as CareerTab) ?? "overview")));
    this.bodyClipGuard = installScrollClipGuard(this.bodyEl, ".cmCard, .cmTableWrap");
    this.bodyEl.addEventListener("scroll", () => this.applyDynamicScrollMask(this.bodyEl), { passive: true });
    if (typeof window !== "undefined") {
      window.addEventListener("resize", () => { if (this.open) this.syncScrollMasks(); });
    }
    (el.querySelector("#cmCloseBtn") as HTMLButtonElement).addEventListener("click", () => this.callbacks?.onClose());
    this.bodyEl.addEventListener("click", (e) => this.onBodyClick(e));
    this.root.addEventListener("change", (e) => this.onRootChange(e));
    this.root.addEventListener("keydown", (e) => {
      const ke = e as KeyboardEvent;
      if (ke.key === "Enter" && (e.target as HTMLElement)?.id === "cmCompanyInput") {
        e.preventDefault();
        this.applyCompanyInput();
      }
    });
  }

  setCallbacks(cb: CareerModalCallbacks): void { this.callbacks = cb; }

  private normalizeTab(tab: CareerTab): Exclude<CareerTab, "hire" | "achievements"> {
    if (tab === "hire") return "drivers";
    if (tab === "achievements") return "overview";
    if (tab === "overview" || tab === "trucks" || tab === "configurator" || tab === "drivers" || tab === "bank" || tab === "saves") {
      return tab;
    }
    return "overview";
  }

  setTab(tab: CareerTab): void {
    const norm = this.normalizeTab(tab);
    this.activeTab = norm;
    this.tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === norm));
    this.render();
  }

  setOpen(open: boolean, profile?: ProfileData, debug?: AnyDebug): void {
    this.open = open;
    if (profile) this.lastProfile = profile;
    if (debug) this.lastDebug = debug;
    this.root.style.display = open ? "flex" : "none";
    if (open) {
      this.render();
    } else {
      this.preview?.setActive(false);
    }
  }

  refresh(profile?: ProfileData): void {
    if (profile) this.lastProfile = profile;
    if (this.open) this.render();
  }

  /** QA hook: telemetry from the live 3D configurator preview scene. */
  getPreviewTelemetry(): ReturnType<TruckConfiguratorPreview["getTelemetry"]> | null {
    return this.preview ? this.preview.getTelemetry() : null;
  }

  /** QA hook: current active tab. */
  getActiveTab(): string {
    return this.normalizeTab(this.activeTab);
  }

  private ensurePreview(): void {
    if (this.preview || this.previewInitError) return;
    try {
      this.preview = new TruckConfiguratorPreview(this.previewCanvas);
      this.preview.setOnLoaded(() => {
        const st = this.root.querySelector("#cmPreviewStatus");
        if (st) st.textContent = "✅ 3D 預覽已載入 — 可拖曳環繞・滾輪縮放 Live 3D ready";
      });
    } catch (err) {
      this.previewInitError = String(err);
    }
  }

  /** Phase 12 WP12.4: align a fade mask to the first partially clipped child so no card slices through glyphs. */
  private applyDynamicScrollMask(el: HTMLElement | null): void {
    if (!el) return;
    const er = el.getBoundingClientRect();
    if (er.height < 4) return;
    const top = er.top + el.clientTop;
    const bottom = top + el.clientHeight;
    const children = Array.from(el.children) as HTMLElement[];
    let partial: HTMLElement | null = null;
    let lastFullBottom = -Infinity;
    for (const ch of children) {
      const cs = getComputedStyle(ch);
      if (cs.display === "none" || cs.position === "absolute" || cs.position === "sticky") continue;
      const r = ch.getBoundingClientRect();
      if (r.height < 1) continue;
      if (r.bottom <= bottom + 0.5 && r.top >= top - 0.5) {
        if (r.bottom > lastFullBottom) lastFullBottom = r.bottom;
      } else if (r.top >= top - 0.5 && r.top < bottom - 0.5 && r.bottom > bottom + 0.5) {
        // Phase 12: tall scroll-spanning wrappers (e.g. Drivers 2-column grid) must NOT
        // anchor the fade mask at their top (that would blank the entire tab). Let the
        // inner leaf cards / clip guard handle their own edges instead.
        if (r.height > el.clientHeight * 0.72) continue;
        partial = ch;
        break;
      }
    }
    if (el.scrollHeight <= el.clientHeight + 1) {
      el.style.setProperty("--cmMaskCut", "100%");
      el.style.setProperty("--cmMaskFade", "0px");
      el.dataset.maskCutPx = String(Math.round(el.clientHeight));
      return;
    }
    if (partial) {
      const cutPx = Math.max(0, partial.getBoundingClientRect().top - top);
      const gap = Math.max(0, partial.getBoundingClientRect().top - lastFullBottom);
      const fade = Math.min(10, gap);
      el.style.setProperty("--cmMaskCut", `${cutPx.toFixed(1)}px`);
      el.style.setProperty("--cmMaskFade", `${fade.toFixed(1)}px`);
      el.dataset.maskCutPx = cutPx.toFixed(1);
    } else {
      el.style.setProperty("--cmMaskCut", "100%");
      el.style.setProperty("--cmMaskFade", "14px");
      el.dataset.maskCutPx = String(Math.round(el.clientHeight));
    }
  }

  private syncScrollMasks(): void {
    this.applyDynamicScrollMask(this.bodyEl);
    const panel = this.root.querySelector(".cmConfigPanel") as HTMLElement | null;
    if (panel) {
      this.applyDynamicScrollMask(panel);
      if (!panel.dataset.maskBound) {
        panel.dataset.maskBound = "1";
        panel.addEventListener("scroll", () => this.applyDynamicScrollMask(panel), { passive: true });
      }
      if (!this.panelClipGuard) {
        this.panelClipGuard = installScrollClipGuard(panel, ".cmOptBtn, .cmCard, .cmInputRow, .cmSectionLabel");
      } else {
        this.panelClipGuard.update();
      }
    }
    this.bodyClipGuard?.update();
  }

  private render(): void {
    const p = this.lastProfile;
    if (!p) return;
    const p6 = p.phase6;
    this.moneyEl.textContent = nt(p.money);
    const month = p6.bank.monthsElapsed + 1;
    const totalSlots = totalOwnedGarageSlots(p6.ownedGarages, p6.garageSlots);
    this.bodyEl.classList.remove("cmDashboard");
    this.summaryEl.textContent =
      `Lv.${p.career.level} · ${p.lifetime.deliveries} 趟 · 遊玩 ${fmtPlay(p.lifetime.playTimeSec ?? 0)} · 第 ${month} 個月至第 ${p6.economyDayProgress + 1}/30 天 · ` +
      `本金 ${nt(p6.bank.loanPrincipalNT)} · 車輛 ${p6.trucksOwned.length} · 車庫 ${p6.ownedGarages.length} 座/${totalSlots} 車位 · 司機 ${p6.hiredDrivers.length}`;
    const tab = this.normalizeTab(this.activeTab);
    this.preview?.setActive(tab === "configurator" && this.open);
    if (tab === "overview") this.renderOverview(p);
    else if (tab === "trucks") this.renderTrucks(p);
    else if (tab === "configurator") this.renderConfigurator(p);
    else if (tab === "drivers") this.renderDrivers(p);
    else if (tab === "bank") this.renderBank(p);
    else this.renderSaves(p);
    this.syncScrollMasks();
    if (typeof requestAnimationFrame !== "undefined") {
      requestAnimationFrame(() => this.syncScrollMasks());
    }
  }

  // ---------------------------------------------------------------- Overview / HQ
  private renderOverview(p: ProfileData): void {
    const p6 = p.phase6;
    const day = p6.fleetLedgerDay;
    const ledger = simulateFleetDayLedger(p6, day);
    const totalSlots = totalOwnedGarageSlots(p6.ownedGarages, p6.garageSlots);
    const nextGarage = REGIONAL_GARAGES.find((g) => !p6.ownedGarages.includes(g.id));
    const gspec = getChassisSpec(p.garage.equippedChassis);
    const hqRows = buildGarageSlotRows(p6.ownedGarages, p6.garageSlots, p6.hiredDrivers);
    const unlocked = new Set(p6.achievements);
    const weekIdx = day % 7;
    const achCards = ACHIEVEMENTS.slice(0, 8).map((a) => {
      const got = unlocked.has(a.id);
      return `<div class="cmCard ${got ? "equipped" : "locked"}">
        <div><div class="cmTitle">${got ? "🏆" : "🔒"} ${a.nameZh} <span style="color:#9fc6e8;font-size:10.5px">${a.nameEn}</span></div>
        <div class="cmSub">${a.descZh}</div></div>
        <span class="cmPill ${got ? "green" : ""}">${got ? "已解鎖" : "未解鎖"}</span>
      </div>`;
    }).join("");
    this.bodyEl.innerHTML = `
      <div class="cmHqBanner">
        <div><b>🏢 ${p.garage.companyName || "榮聯貨運 RONG-LIAN"}</b>
          <div class="cmSub">花東雙走廊貨運總部 · 台11線海岸／台9線縱谷 · 自營車庫 ${p6.ownedGarages.length} 座（${totalSlots} 車位）</div></div>
        <div class="cmRowBtns">
          <span class="cmPill gold">🚛 ${getTruckModel(p6.currentTruckModel).nameZh}</span>
          <span class="cmPill">⚙ ${gspec.nameZh}</span>
          <span class="cmPill">🎨 ${getPaintSpec(p.garage.equippedPaint).nameZh}</span>
        </div>
      </div>
      <div class="cmSectionLabel">公司營運總覽 Company HQ Overview</div>
      <div class="cmDashGrid">
        <div class="cmDashKpi"><span>帳戶現金 CASH</span><b>${nt(p.money)}</b></div>
        <div class="cmDashKpi"><span>今日車隊淨利 TODAY NET</span><b class="${ledger.totals.netProfitNT >= 0 ? "cmPos" : "cmNeg"}">${signedNT(ledger.totals.netProfitNT)}</b></div>
        <div class="cmDashKpi"><span>今日貨運收入 GROSS</span><b>${nt(ledger.totals.grossIncomeNT)}</b></div>
        <div class="cmDashKpi"><span>司機出勤 ACTIVE DRIVERS</span><b>${ledger.totals.assignedDrivers}/${Math.max(1, ledger.totals.activeDrivers)}</b></div>
        <div class="cmDashKpi"><span>自有車庫 GARAGES</span><b>${p6.ownedGarages.length} 座 · ${totalSlots} 車位</b></div>
        <div class="cmDashKpi"><span>車隊卡車 FLEET TRUCKS</span><b>${p6.trucksOwned.length} 輛</b></div>
        <div class="cmDashKpi"><span>駕駛等級 LEVEL</span><b>Lv.${p.career.level}</b></div>
        <div class="cmDashKpi"><span>完成趟次 DELIVERIES</span><b>${p.lifetime.deliveries}</b></div>
      </div>
      <div class="cmSectionLabel">近 7 日營運趨勢 7-Day Revenue · Fuel · Net Trend</div>
      ${this.renderFleetTrendCard(p6)}
      <div class="cmSectionLabel">今日調度財務帳 Daily Dispatch Ledger — 第 ${day + 1} 駕駛日（${FLEET_DAY_NAMES_ZH[weekIdx]} ${FLEET_DAY_NAMES_EN[weekIdx]}）</div>
      ${this.renderLedgerHtml(ledger, true)}
      <div class="cmGrid2">
        <div class="cmCard cmCardCol">
          <div class="cmTitle">🏭 車庫配置 Garage Snapshot</div>
          ${hqRows.map((r) => `<div class="cmGarageSlotRow ${r.owned ? "" : "empty"}">
            <span>${r.garageNameZh} <span style="opacity:.65">${r.garageNameEn}</span></span>
            <span>${r.owned ? `<span class="cmSlotDots">${"●".repeat(r.slots)}${"○".repeat(MAX_GARAGE_SLOTS - r.slots)}</span> ${r.slots}/${MAX_GARAGE_SLOTS}` : "未購置 Not Owned"}</span>
          </div>`).join("")}
          ${nextGarage ? `<div class="cmSub">建議拓展：${nextGarage.cityZh} ${nextGarage.nameZh}（${nt(nextGarage.purchaseCostNT)}）— 前往「車庫與車隊」分頁購置。</div>` : `<div class="cmSub">三座區域車庫皆已啟用，可升級至 3 車位擴大車隊。</div>`}
        </div>
        <div class="cmCard cmCardCol">
          <div class="cmTitle">🏦 本月財務摘要 Monthly Position</div>
          <div class="cmSub">銀行貸款本金 ${nt(p6.bank.loanPrincipalNT)} · 月息 1.5% · 累計已付利息 ${nt(p6.bank.totalInterestPaidNT)}</div>
          <div class="cmSub">今日油料 ${nt(ledger.totals.fuelCostNT)} · 司機薪資 ${nt(ledger.totals.driverWageNT)} · 保養 ${nt(ledger.totals.maintenanceNT)}</div>
          <div class="cmSub">平均油耗與保修已依指派卡車馬力自動計入每日帳；月底另結算保險、車庫維護與貸款利息。</div>
          <div class="cmRowBtns"><button class="cmBtn alt" data-act="jumpBank" type="button">🏦 銀行貸款</button><button class="cmBtn" data-act="jumpConfigurator" type="button">🛠 3D 改裝廠</button><button class="cmBtn alt" data-act="jumpDrivers" type="button">🧑‍✈️ 司機調度</button></div>
        </div>
      </div>
      <div class="cmSectionLabel">成就進度 Achievements（${unlocked.size}/${ACHIEVEMENTS.length}）</div>
      <div class="cmGrid2">${achCards}</div>
    `;
  }

  private renderFleetTrendCard(p6: ProfileData["phase6"]): string {
    const days = getFleetTrend7Days(p6);
    const grossNT = days.reduce((s, d) => s + d.grossNT, 0);
    const fuelNT = days.reduce((s, d) => s + d.fuelNT, 0);
    const netNT = days.reduce((s, d) => s + d.netNT, 0);
    const avgNet = Math.round(netNT / Math.max(1, days.length));
    return `<div class="cmTrendCard">
      ${renderFleetTrendSvg(days)}
      <div class="cmTrendSummary">
        <span>7 日合計營收 <b>${nt(grossNT)}</b></span>
        <span>7 日合計油料 <b>${nt(fuelNT)}</b></span>
        <span>7 日合計淨利 <b class="${netNT >= 0 ? "cmPos" : "cmNeg"}">${signedNT(netNT)}</b></span>
        <span>平均日淨利 <b>${signedNT(avgNet)}</b></span>
        <span>實際結算日 <b>${days.filter((d) => d.source === "history").length}/7</b></span>
      </div>
    </div>`;
  }

  private renderLedgerHtml(ledger: ReturnType<typeof simulateFleetDayLedger>, compact = false): string {
    const rows = ledger.drivers;
    if (rows.length === 0) {
      return `<div class="cmCard"><div><div class="cmTitle">尚未聘用司機</div>
        <div class="cmSub">前往「司機與調度」分頁聘用司機，並指派至自有車庫車位與車隊卡車，即會每日模擬花東貨運班次並產出逐日損益帳。</div></div></div>`;
    }
    const body = rows.map((r) => {
      const netCls = r.netProfitNT >= 0 ? "cmPos" : "cmNeg";
      return `<tr>
        <td><b>${r.driverNameZh}</b> <span style="opacity:.65">${r.driverNameEn}</span><br><span style="font-size:10px;color:#9bbdd3">${r.assigned ? `${r.garageNameZh} ${r.slotIndex}號位 · ${r.truckNameZh} · ${r.routeLabelZh}` : r.routeLabelZh} · 專長 ${r.primarySpecialtyZh}</span></td>
        <td class="num">${r.assigned ? `${r.distanceKm.toFixed(1)} km` : "—"}</td>
        <td class="num cmPos">${nt(r.grossIncomeNT)}</td>
        <td class="num cmNeg">${nt(r.fuelCostNT)}</td>
        <td class="num cmNeg">${nt(r.driverWageNT)}</td>
        <td class="num cmNeg">${nt(r.maintenanceNT)}</td>
        <td class="num ${netCls}"><b>${signedNT(r.netProfitNT)}</b></td>
      </tr>`;
    }).join("");
    const t = ledger.totals;
    return `<div class="cmTableWrap" style="overflow-x:auto"><table class="cmLedgerTable">
      <thead><tr><th>司機 / 班次 DRIVER · SHIFT</th><th class="num">里程 KM</th><th class="num">貨運收入 GROSS</th><th class="num">油料 FUEL</th><th class="num">司機薪資 WAGE</th><th class="num">保修 MAINT</th><th class="num">淨利 NET</th></tr></thead>
      <tbody>${body}
        <tr class="total"><td>合計 TOTAL（${t.assignedDrivers}/${t.activeDrivers} 出勤 · ${t.totalDistanceKm.toFixed(1)} km · 專長加成 ${signedNT(t.specialtyBoostNT)}）</td><td class="num">${t.totalDistanceKm.toFixed(1)}</td><td class="num">${nt(t.grossIncomeNT)}</td><td class="num">${nt(t.fuelCostNT)}</td><td class="num">${nt(t.driverWageNT)}</td><td class="num">${nt(t.maintenanceNT)}</td><td class="num">${signedNT(t.netProfitNT)}</td></tr>
      </tbody>
    </table></div>${compact ? "" : ""}`;
  }

  // ---------------------------------------------------------------- Garages & Fleet
  private renderTrucks(p: ProfileData): void {
    const p6 = p.phase6;
    const totalSlots = totalOwnedGarageSlots(p6.ownedGarages, p6.garageSlots);
    const garageRows = buildGarageSlotRows(p6.ownedGarages, p6.garageSlots, p6.hiredDrivers);
    const garageCards = garageRows.map((row) => {
      const def = getRegionalGarageDef(row.garageId)!;
      const dots = row.owned ? `${"●".repeat(row.slots)}${"○".repeat(MAX_GARAGE_SLOTS - row.slots)}` : "○○○";
      const btn = !row.owned
        ? `<button class="cmBtn" data-act="garage" data-id="${row.garageId}" type="button">購置車庫 ${nt(def.purchaseCostNT)}</button>`
        : row.slots < MAX_GARAGE_SLOTS && row.nextUpgradeCostNT !== null
          ? `<button class="cmBtn" data-act="garageUpgrade" data-id="${row.garageId}" type="button">升級 ${row.slots + 1} 車位 ${nt(row.nextUpgradeCostNT)}</button>`
          : `<span class="cmPill green">已滿 3 車位 MAX</span>`;
      const slotsHtml = row.owned
        ? row.assignments.map((s) => `<div class="cmGarageSlotRow ${s.driverId ? "" : "empty"}">
            <span>車位 ${s.slotIndex + 1} · ${s.driverId ? `🧑‍✈️ <b>${s.driverNameZh}</b> — ${s.truckNameZh}` : "空車位 Open Bay"}</span>
            <span>${s.driverId ? "出勤中" : "可調度"}</span>
          </div>`).join("")
        : `<div class="cmSub">尚未購置 — 購置後可在 3D 世界看到自有車庫招牌與暖色車位照明，並可升級至 3 車位。</div>`;
      return `<div class="cmCard cmCardCol ${row.owned ? "equipped" : ""}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;width:100%">
          <div>
            <div class="cmTitle">🏭 ${def.nameZh} <span style="color:#9fc6e8;font-size:11px">${def.nameEn}</span></div>
            <div class="cmSub">${def.cityZh} · ${def.corridorZh} · 每月維護 ${nt(def.monthlyUpkeepNT)} · 車位 <span class="cmSlotDots">${dots}</span> ${row.slots}/${MAX_GARAGE_SLOTS}</div>
          </div>
          ${btn}
        </div>
        ${slotsHtml}
      </div>`;
    }).join("");

    const cards = TRUCK_MODELS.map((t) => {
      const owned = p6.trucksOwned.includes(t.id);
      const current = p6.currentTruckModel === t.id;
      const tradeIn = tradeInValueNT(p6.currentTruckModel, p.lifetime.deliveries);
      const netCost = Math.max(0, t.priceNT - tradeIn);
      const btn = current
        ? `<button class="cmBtn equipped" disabled type="button">目前車輛 Current</button>`
        : owned
          ? `<button class="cmBtn alt" data-act="truck" data-id="${t.id}" type="button">切換車輛 Select</button>`
          : `<button class="cmBtn" data-act="truck" data-id="${t.id}" type="button">購買 ${nt(netCost)}</button>`;
      return `<div class="cmCard cmCardCol ${current ? "equipped" : ""}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;width:100%">
          <div><div class="cmTitle">${t.nameZh} <span style="color:#9fc6e8;font-size:11px">${t.nameEn}</span></div>
          <div class="cmSub">${t.descZh}</div>
          <div><span class="cmPill">${t.hp} hp</span><span class="cmPill">${t.torqueNm.toLocaleString()} Nm</span><span class="cmPill">油耗 ×${t.fuelMult.toFixed(2)}</span><span class="cmPill">售價 ${nt(t.priceNT)}</span></div>
          ${owned && !current ? "" : `<div class="cmSub">以現行 ${getTruckModel(p6.currentTruckModel).nameZh} 以舊換新可抵 ${nt(tradeIn)}</div>`}
          </div>${btn}
        </div>
      </div>`;
    }).join("");

    const ownedTrailerCards = OWNED_TRAILERS.map((def) => {
      const state = getOwnedTrailerState(p6.ownedTrailers, def.id);
      const owned = !!state;
      const currentLivery = state
        ? TRAILER_LIVERIES.find((l) => l.id === state.liveryId) ?? TRAILER_LIVERIES[0]
        : null;
      const liveryButtons = state
        ? TRAILER_LIVERIES.map((l) => `<button class="cmLiveryBtn ${state.liveryId === l.id ? "active" : ""}" data-act="trailerLivery" data-id="${def.id}" data-livery="${l.id}" type="button" title="${l.nameZh} ${l.nameEn} — ${l.descZh}">
            <span class="cmLiverySwatch" style="background:${l.primaryHex}"><span style="background:${l.accentHex};border-top:2px solid ${l.stripeHex}"></span></span>
            ${l.nameZh}${state.liveryId === l.id ? " ✓" : ""}
          </button>`).join("")
        : "";
      return `<div class="cmCard cmCardCol ${owned ? "equipped" : ""}" data-owned-trailer="${def.id}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;width:100%">
          <div>
            <div class="cmTitle">🧰 ${def.nameZh} <span style="color:#9fc6e8;font-size:11px">${def.nameEn}</span></div>
            <div class="cmSub">${def.descZh}</div>
            <div><span class="cmPill">${def.cargoClassZh}</span><span class="cmPill">載重 ${def.capacityTonnes} t</span><span class="cmPill">月維護 ${nt(def.monthlyUpkeepNT)}</span></div>
          </div>
          ${owned ? `<span class="cmPill green">已擁有 · 4 塗裝</span>` : `<button class="cmBtn" data-act="buyTrailer" data-id="${def.id}" type="button">購置 ${nt(def.priceNT)}</button>`}
        </div>
        ${owned && currentLivery
          ? `<div class="cmSub">目前塗裝：<b>${currentLivery.nameZh} ${currentLivery.nameEn}</b> · 4 種車身塗裝可即時切換（Cargo Market 自有拖車合約）</div><div class="cmLiveryRow">${liveryButtons}</div>`
          : `<div class="cmSub">購置後解鎖對應的 Cargo Market 自有拖車合約，並可切換 4 種塗裝（榮聯海青／太平洋深藍／縱谷晨曦金／玉石白綠）。</div>`}
      </div>`;
    }).join("");

    this.bodyEl.innerHTML = `
      <div class="cmSectionLabel">區域車庫 Regional Garages（花蓮港・玉里・富岡臺東 · 1→3 車位 · 共 ${totalSlots} 車位）</div>
      <div class="cmGrid3">${garageCards}</div>
      <div class="cmSectionLabel">車隊卡車 Truck Models（同一 COE 駕駛艙，動力／油耗依車型）</div>
      <div class="cmGrid2">${cards}</div>
      <div class="cmSectionLabel">自有拖車 Owned Trailers（3 車型 × 4 塗裝 · Cargo Market 合約 ${p6.ownedTrailers.length}/3 已擁有）</div>
      <div class="cmGrid3">${ownedTrailerCards}</div>
    `;
  }

  // ---------------------------------------------------------------- 3D Truck Configurator
  private renderConfigurator(p: ProfileData): void {
    const g = p.garage;
    const eng = ENGINE_UPGRADES.find((e) => e.id === g.equippedEngine) ?? ENGINE_UPGRADES[1];
    const gb = GEARBOX_UPGRADES.find((x) => x.id === g.equippedGearbox) ?? GEARBOX_UPGRADES[0];
    const paint = getPaintSpec(g.equippedPaint);
    const chassis = getChassisSpec(g.equippedChassis);
    const ornament = CAB_ORNAMENTS.find((o) => o.id === g.equippedOrnament) ?? CAB_ORNAMENTS[0];
    const chassisOptions = CHASSIS_CONFIGS.map((c) => {
      const active = g.equippedChassis === c.id;
      return `<button class="cmOptBtn ${active ? "active" : ""}" data-act="cfgChassis" data-id="${c.id}" type="button">
        <span>${c.nameZh} ${active ? "✓" : ""}</span>
        <small>${c.nameEn} · ${c.axleZh}</small>
        <small>${c.tractorMassKg.toLocaleString()} kg · 抓地 ×${c.tractionScale.toFixed(2)} · 油耗 ×${c.fuelMult.toFixed(2)}</small>
      </button>`;
    }).join("");
    const engineOptions = ENGINE_UPGRADES.map((e) => {
      const owned = g.ownedEngines.includes(e.id);
      const active = g.equippedEngine === e.id;
      return `<button class="cmOptBtn ${active ? "active" : ""}" data-act="cfgEngine" data-id="${e.id}" type="button" ${!owned && p.money < e.priceNT ? "disabled" : ""}>
        <span>${e.nameZh} ${active ? "✓" : ""}</span>
        <small>${e.hp} hp · ${e.torqueNm.toLocaleString()} Nm · 油耗 ×${e.fuelMult.toFixed(2)}</small>
        <span class="cmOptPrice">${active ? "裝備中 Equipped" : owned ? "已擁有 — 點擊裝備" : `購買 ${nt(e.priceNT)}`}</span>
      </button>`;
    }).join("");
    const gearboxOptions = GEARBOX_UPGRADES.map((x) => {
      const owned = g.ownedGearboxes.includes(x.id);
      const active = g.equippedGearbox === x.id;
      return `<button class="cmOptBtn ${active ? "active" : ""}" data-act="cfgGearbox" data-id="${x.id}" type="button" ${!owned && p.money < x.priceNT ? "disabled" : ""}>
        <span>${x.nameZh} ${active ? "✓" : ""}</span>
        <small>${x.nameEn} · ${x.gearCount} 速 · 終傳比 ${x.finalDriveRatio.toFixed(2)}</small>
        <span class="cmOptPrice">${active ? "裝備中 Equipped" : owned ? "已擁有 — 點擊裝備" : `購買 ${nt(x.priceNT)}`}</span>
      </button>`;
    }).join("");
    const paintOptions = CAB_PAINTS.map((pt) => {
      const owned = g.ownedPaint.includes(pt.id);
      const active = g.equippedPaint === pt.id;
      return `<button class="cmOptBtn ${active ? "active" : ""}" data-act="cfgPaint" data-id="${pt.id}" type="button" ${!owned && p.money < pt.priceNT ? "disabled" : ""}>
        <span style="display:flex;align-items:center;gap:7px"><span class="cmSwatch" style="background:${pt.primaryHex}"><span class="cmSwatchStripe" style="background:${pt.accentHex};border-top:2px solid ${pt.stripeHex}"></span></span>${pt.nameZh} ${active ? "✓" : ""}</span>
        <small>${pt.nameEn}</small>
        <span class="cmOptPrice">${active ? "套用中 Applied" : owned ? "已擁有 — 點擊套用" : `購買 ${nt(pt.priceNT)}`}</span>
      </button>`;
    }).join("");
    const accOptions = CAB_ACCESSORIES.map((acc) => {
      const owned = g.ownedAccessories.includes(acc.id);
      const active = g.equippedAccessories.includes(acc.id);
      return `<button class="cmOptBtn ${active ? "active" : ""}" data-act="cfgAccessory" data-id="${acc.id}" type="button" ${!owned && p.money < acc.priceNT ? "disabled" : ""}>
        <span>${active ? "✓" : "＋"} ${acc.nameZh}</span>
        <small>${acc.nameEn}</small>
        <span class="cmOptPrice">${active ? "已安裝 Mounted" : owned ? "已擁有 — 點擊安裝" : `購買 ${nt(acc.priceNT)}`}</span>
      </button>`;
    }).join("");
    const ornamentOptions = CAB_ORNAMENTS.map((o) => `<button class="cmOptBtn ${g.equippedOrnament === o.id ? "active" : ""}" data-act="cfgOrnament" data-id="${o.id}" type="button">
        <span>${g.equippedOrnament === o.id ? "✓ " : ""}${o.nameZh}</span>
        <small>${o.nameEn}</small>
      </button>`).join("");

    this.bodyEl.innerHTML = `
      <div class="cmConfigLayout">
        <div class="cmPreviewCard">
          <div id="cmTruckPreviewHost"></div>
          <div class="cmPreviewHint">
            <span>🖱 拖曳環繞 · 滾輪縮放 · 自動旋轉 Live orbiting 3D tractor</span>
            <span id="cmPreviewStatus">${this.previewInitError ? "⚠ WebGL 預覽不可用" : this.preview?.getTelemetry().loaded ? "✅ 3D 預覽已載入" : "⏳ 載入 3D 模型中…"}</span>
          </div>
          <div class="cmPreviewBadges">
            <span class="cmPill gold">${chassis.nameZh}</span>
            <span class="cmPill">${eng.hp} hp · ${eng.torqueNm.toLocaleString()} Nm</span>
            <span class="cmPill">${gb.nameZh}</span>
            <span class="cmPill">🎨 ${paint.nameZh}</span>
            <span class="cmPill">✨ ${g.equippedAccessories.length}/${CAB_ACCESSORIES.length} 套件</span>
            <span class="cmPill">🎐 ${ornament.nameZh}</span>
          </div>
        </div>
        <div class="cmConfigPanel">
          <div class="cmSectionLabel">引擎 Engine — 380 / 460 / 540 / 620 hp</div>
          <div class="cmOptGrid">${engineOptions}</div>
          <div class="cmSectionLabel">底盤與後軸 Chassis &amp; Rear Axles — 4×2 / 6×2 / 6×4</div>
          <div class="cmOptGrid">${chassisOptions}</div>
          <div class="cmSectionLabel">變速箱 Transmission — 12-Speed Economy / Heavy-Haul</div>
          <div class="cmOptGrid">${gearboxOptions}</div>
          <div class="cmSectionLabel">車頭烤漆 Paint Livery</div>
          <div class="cmOptGrid">${paintOptions}</div>
          <div class="cmSectionLabel">外觀套件 Exterior Accessories</div>
          <div class="cmOptGrid">${accOptions}</div>
          <div class="cmSectionLabel">公司車名貼 Company Decal（車門 + 車頂標題）</div>
          <div class="cmInputRow">
            <input class="cmTextInput" id="cmCompanyInput" type="text" maxlength="28" value="${this.escapeAttr(g.companyName)}" placeholder="輸入公司名稱 Enter company name" />
            <button class="cmBtn" data-act="cfgCompanyApply" type="button">套用貼紙 Apply</button>
          </div>
          <div class="cmSub">目前貼紙：<b>${this.escapeHtml(g.companyName)}</b> · DynamicTexture 同步套用至駕駛室車門與車頂標題</div>
          <div class="cmSectionLabel">車內吊飾 Cabin Charm（LHD 駕駛艙內即時顯示）</div>
          <div class="cmOptGrid">${ornamentOptions}</div>
        </div>
      </div>
    `;
    const host = this.bodyEl.querySelector("#cmTruckPreviewHost") as HTMLElement | null;
    if (host) {
      host.appendChild(this.previewCanvas);
      if (!this.previewInitError) {
        this.ensurePreview();
        if (this.preview) {
          this.preview.setState({
            chassisId: g.equippedChassis,
            paintId: g.equippedPaint,
            accessories: g.equippedAccessories,
            companyName: g.companyName,
          });
          this.preview.setActive(true);
        }
      }
    }
  }

  private escapeHtml(s: string): string {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c] as string));
  }
  private escapeAttr(s: string): string { return this.escapeHtml(s); }

  // ---------------------------------------------------------------- Drivers & Dispatch
  private renderDrivers(p: ProfileData): void {
    const p6 = p.phase6;
    const day = p6.fleetLedgerDay;
    const ledger = simulateFleetDayLedger(p6, day);
    const ownedSlotOptions: { value: string; label: string }[] = [];
    for (const def of REGIONAL_GARAGES) {
      if (!p6.ownedGarages.includes(def.id)) continue;
      const slots = garageSlotCount(p6.ownedGarages, p6.garageSlots, def.id);
      for (let i = 0; i < slots; i++) ownedSlotOptions.push({ value: `${def.id}:${i}`, label: `${def.nameZh} · 車位 ${i + 1}` });
    }
    const truckOptions = p6.trucksOwned.map((id) => ({ value: id, label: getTruckModel(id).nameZh }));

    const hiredCards = p6.hiredDrivers.length === 0
      ? `<div class="cmCard"><div><div class="cmTitle">尚未聘用司機 No drivers hired</div><div class="cmSub">聘用後系統會自動指派至第一個自有車庫車位與車隊卡車；您也可以手動調整車位與車輛，並培訓五項專長提升每日調度淨利。</div></div></div>`
      : p6.hiredDrivers.map((d) => {
        const curSlot = d.garageId && typeof d.slotIndex === "number" ? `${d.garageId}:${d.slotIndex}` : "";
        const slotOpts = `<option value="">未指派 Unassigned</option>` + ownedSlotOptions.map((o) => `<option value="${o.value}" ${o.value === curSlot ? "selected" : ""}>${o.label}</option>`).join("");
        const truckOpts = `<option value="">未指派 Unassigned</option>` + truckOptions.map((o) => `<option value="${o.value}" ${o.value === d.truckModel ? "selected" : ""}>${o.label}</option>`).join("");
        const row = ledger.drivers.find((r) => r.driverId === d.id);
        const ranks = getDriverSpecialties(d);
        const primaryDef = getDriverSpecialtyDef(primarySpecialtyForDriver(d));
        const specRows = DRIVER_SPECIALTIES.map((spec) => {
          const rank = ranks[spec.id] ?? 0;
          const maxed = rank >= MAX_DRIVER_SPECIALTY_RANK;
          const cost = specialtyTrainingCostNT(rank);
          const afford = p.money >= cost;
          return `<div class="cmSpecRow" data-specialty-row="${d.id}:${spec.id}">
            <span class="cmSpecName">${spec.icon} <b>${spec.nameZh}</b> Lv.${rank}/${MAX_DRIVER_SPECIALTY_RANK} — ${spec.perkZh}</span>
            <button class="cmSpecMiniBtn" data-act="trainSpecialty" data-driver="${d.id}" data-specialty="${spec.id}" type="button" ${maxed || !afford ? "disabled" : ""}>${maxed ? "MAX" : `培訓 ${nt(cost)}`}</button>
          </div>`;
        }).join("");
        return `<div class="cmCard cmCardCol ${row?.assigned ? "equipped" : ""}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;flex-wrap:wrap">
            <div><div class="cmTitle">🧑‍✈️ ${d.nameZh} <span style="color:#9fc6e8;font-size:11px">${d.nameEn}</span></div>
            <div class="cmSub">技能 ${"⭐".repeat(d.skill)} · 月薪 ${nt(d.wagePerMonthNT)} · 專長 <b>${primaryDef.nameZh} ${primaryDef.nameEn}</b> · ${d.active ? "在職 Active" : "停用 Inactive"} · ${row?.assigned ? `今日跑班 ${row.routeLabelZh}（${row.distanceKm.toFixed(1)} km · 專長加成 ${signedNT(row.specialtyNetDeltaNT)}）` : (row?.routeLabelZh ?? "待命 Standby — 無出勤")}</div></div>
            <div class="cmRowBtns">
              <button class="cmBtn alt" data-act="toggleDriverActive" data-id="${d.id}" type="button">${d.active ? "停用 Pause" : "啟用 Resume"}</button>
              <button class="cmBtn danger" data-act="fire" data-id="${d.id}" type="button">解僱 Fire</button>
            </div>
          </div>
          <div class="cmInputRow">
            <label class="cmSub">車庫車位 Garage bay <select class="cmSelect" data-driver-slot="${d.id}">${slotOpts}</select></label>
            <label class="cmSub">派任卡車 Fleet tractor <select class="cmSelect" data-driver-truck="${d.id}">${truckOpts}</select></label>
          </div>
          <div class="cmSpecList">${specRows}</div>
        </div>`;
      }).join("");

    const hirable = HIRABLE_DRIVERS.map((d) => {
      const isHired = p6.hiredDrivers.some((h) => h.id === d.id);
      return `<div class="cmCard ${isHired ? "equipped" : ""}">
        <div><div class="cmTitle">${d.nameZh} <span style="color:#9fc6e8;font-size:11px">${d.nameEn}</span></div>
        <div class="cmSub">技能 ${"⭐".repeat(d.skill)} · 月薪 ${nt(d.wagePerMonthNT)} · 專長 ${driverSpecialtySummary(d)}</div></div>
        ${isHired
          ? `<span class="cmPill green">已聘用 Hired</span>`
          : `<button class="cmBtn" data-act="hire" data-id="${d.id}" type="button">聘用 ${nt(d.wagePerMonthNT)}</button>`}
      </div>`;
    }).join("");

    const specialtyLegend = DRIVER_SPECIALTIES.map((spec) => `<div class="cmTraitCard" data-specialty-card="${spec.id}">
      <div class="cmTitle">${spec.icon} ${spec.nameZh} <span style="color:#9fc6e8;font-size:10.5px">${spec.nameEn}</span></div>
      <div class="cmSub">${spec.descZh}</div>
    </div>`).join("");

    const weekIdx = day % 7;
    this.bodyEl.innerHTML = `
      <div class="cmSectionLabel">司機與每日調度 Drivers &amp; Daily Dispatch — 第 ${day + 1} 駕駛日（${FLEET_DAY_NAMES_ZH[weekIdx]} ${FLEET_DAY_NAMES_EN[weekIdx]}）</div>
      <div class="cmGrid2">
        <div class="cmCard cmCardCol"><div class="cmTitle">已聘司機與班次指派 Assigned Fleet</div>${hiredCards}</div>
        <div class="cmCard cmCardCol"><div class="cmTitle">聘用新司機 Hire Named Drivers</div>${hirable || '<div class="cmSub">所有司機皆已聘用。</div>'}</div>
      </div>
      <div class="cmSectionLabel">逐日財務帳 Itemized Per-Day Fleet Ledger</div>
      ${this.renderLedgerHtml(ledger)}
      <div class="cmSectionLabel">五項可培訓司機專長 Five Trainable Driver Specialties</div>
      <div class="cmGrid2">${specialtyLegend}</div>
      <div class="cmCard"><div><div class="cmTitle">調度說明 Dispatch Notes</div>
        <div class="cmSub">每位在職且已指派車庫車位與卡車的司機每駕駛日執行一趟東台灣貨運班次（台11線海岸／台9線縱谷／台11甲光豐／台30玉長），逐日計算貨運收入、油料、司機薪資與保養成本並計入公司現金；五項專長會依路線貨物與里程動態放大班次淨利。</div></div></div>
    `;
  }

  // ---------------------------------------------------------------- Bank & Loans
  private renderBank(p: ProfileData): void {
    const p6 = p.phase6;
    const costs = computeMonthlyCosts({
      ownedTrucks: p6.trucksOwned.length,
      ownedGarages: p6.ownedGarages.length,
      loanPrincipalNT: p6.bank.loanPrincipalNT,
      driverWagesNT: 0,
    });
    const fleetMonth = projectFleetMonthLedger(p6, p6.fleetLedgerDay);
    const ledger = simulateFleetDayLedger(p6, p6.fleetLedgerDay);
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
      <div class="cmSectionLabel">每月固定成本 Monthly Fixed Costs（30 個駕駛日結算）</div>
      <div class="cmCard"><div>
        <div class="cmTitle">保險 + 車庫維護 + 貸款利息</div>
        <div class="cmSub">保險 ${nt(costs.insuranceNT)}（每車 NT$ 4,500）· 車庫 ${nt(costs.depotFeesNT)}（每座 NT$ 3,000）· 利息 ${nt(costs.loanInterestNT)}</div>
        <div class="cmSub">司機薪資、油料與保修已逐日計入「今日調度財務帳」；月底固定成本另扣。</div>
      </div></div>
      <div class="cmSectionLabel">車隊 30 日財務預估 30-Day Fleet Projection</div>
      <div class="cmDashGrid">
        <div class="cmDashKpi"><span>預估貨運收入 GROSS</span><b>${nt(fleetMonth.grossIncomeNT)}</b></div>
        <div class="cmDashKpi"><span>預估油料 FUEL</span><b>${nt(fleetMonth.fuelCostNT)}</b></div>
        <div class="cmDashKpi"><span>預估司機薪資 WAGES</span><b>${nt(fleetMonth.driverWageNT)}</b></div>
        <div class="cmDashKpi"><span>預估保修 MAINT</span><b>${nt(fleetMonth.maintenanceNT)}</b></div>
        <div class="cmDashKpi"><span>今日淨利 TODAY NET</span><b>${signedNT(ledger.totals.netProfitNT)}</b></div>
        <div class="cmDashKpi"><span>30日車隊淨利 FLEET NET</span><b class="${fleetMonth.netProfitNT >= 0 ? "cmPos" : "cmNeg"}">${signedNT(fleetMonth.netProfitNT)}</b></div>
        <div class="cmDashKpi"><span>固定成本 MONTHLY FIXED</span><b>-${nt(costs.totalNT)}</b></div>
        <div class="cmDashKpi"><span>月結後淨變動 EST. CHANGE</span><b class="${fleetMonth.netProfitNT - costs.totalNT >= 0 ? "cmPos" : "cmNeg"}">${signedNT(fleetMonth.netProfitNT - costs.totalNT)}</b></div>
      </div>
      <div class="cmCard"><div><div class="cmTitle">結算節奏 Settlement Rhythm</div>
        <div class="cmSub">每 180 秒真實駕駛 = 1 個遊戲日；每日結算 AI 司機班次損益並存檔，第 30 天自動扣繳保險、車庫維護與貸款利息。</div></div></div>
    `;
  }

  // ---------------------------------------------------------------- Saves (Phase 6/7/8 contract preserved)
  private renderSaves(p: ProfileData): void {
    const rawSlots = (this.lastDebug?.slots as Array<Partial<ProfileSlotSummary> & { id: string; name: string; updatedAt: number }> | undefined) ?? [];
    const activeId = this.lastDebug?.activeSlotId ?? "";
    const slots = rawSlots.map((s) => (s.id === activeId ? {
      ...s,
      money: p.money,
      deliveries: p.lifetime.deliveries,
      level: p.career.level,
      currentTruckModel: p.phase6.currentTruckModel,
      garageCount: p.phase6.ownedGarages.length,
      playTimeSec: p.lifetime.playTimeSec ?? 0,
    } : s));
    const fmtSlotPlay = fmtPlay;
    const slotCards = slots.map((s) => {
      const active = s.active ?? (s.id === this.lastDebug?.activeSlotId);
      const when = s.updatedAt ? fmtYmdHm(s.updatedAt) : "—";
      const stats = s.money !== undefined
        ? `<div class="cmSlotStats">
            <span>Lv.<b>${s.level ?? 1}</b></span>
            <span>💰 <b>${nt(s.money ?? 0)}</b></span>
            <span>📦 送達 <b>${s.deliveries ?? 0}</b> 趟</span>
            <span>🚛 <b>${getTruckModel((s.currentTruckModel ?? "formosa_460") as TruckModelId).nameZh}</b></span>
            <span>🏭 車庫 <b>${s.garageCount ?? 0}</b> 座</span>
            <span>⏱ 遊玩 <b>${fmtSlotPlay(s.playTimeSec ?? 0)}</b></span>
          </div>`
        : "";
      return `<div class="cmCard ${active ? "equipped" : ""}" data-slot-id="${s.id}">
        <div><div class="cmTitle">${s.name}</div><div class="cmSub">更新 ${when}${active ? " · 目前作用中" : ""}</div>${stats}</div>
        <div class="cmRowBtns">
          ${active
            ? `<span class="cmActiveBadge">目前使用中 · 不可刪除</span>`
            : `<button class="cmBtn alt" data-act="loadSlot" data-id="${s.id}" type="button">載入</button>
               <button class="cmBtn danger" data-act="delSlot" data-id="${s.id}" type="button">刪除</button>`}
        </div></div>`;
    }).join("");
    const p6 = p.phase6;
    const playSec = p.lifetime.playTimeSec ?? 0;
    const activeSlotName = (this.lastDebug?.slots as Array<{ id: string; name: string }> | undefined)?.find?.((x) => x.id === this.lastDebug?.activeSlotId)?.name ?? "";
    this.bodyEl.className = "cmDashboard";
    this.bodyEl.innerHTML = `
      <div class="cmSectionLabel">生涯總覽 Career Dashboard${activeSlotName ? ` — ${activeSlotName}` : ""}</div>
      <div class="cmDashGrid">
        <div class="cmDashKpi"><span>駕駛等級 LEVEL</span><b>Lv.${p.career.level}</b></div>
        <div class="cmDashKpi"><span>完成趟次 DELIVERIES</span><b>${p.lifetime.deliveries}</b></div>
        <div class="cmDashKpi"><span>累計里程 DISTANCE</span><b>${p.lifetime.totalDistanceKm.toFixed(1)} km</b></div>
        <div class="cmDashKpi"><span>遊玩時間 PLAYTIME</span><b>${fmtSlotPlay(playSec)}</b></div>
        <div class="cmDashKpi"><span>帳戶現金 CASH</span><b>${nt(p.money)}</b></div>
        <div class="cmDashKpi"><span>累計收入 EARNINGS</span><b>${nt(p.lifetime.totalEarningsNT)}</b></div>
        <div class="cmDashKpi"><span>自有車庫 GARAGES</span><b>${p6.ownedGarages.length} 座</b></div>
        <div class="cmDashKpi"><span>成就 ACHIEVEMENTS</span><b>${p6.achievements.length} 項</b></div>
      </div>
      <div class="cmSectionLabel">生涯存檔槽 Profiles（切換/匯入後自動重新整理 · 日期 YYYY/MM/DD）</div>
      <div class="cmSlotGrid">${slotCards}</div>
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
  }

  private applyCompanyInput(): void {
    const inp = this.root.querySelector("#cmCompanyInput") as HTMLInputElement | null;
    if (!inp) return;
    const raw = inp.value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 28);
    if (raw.length < 2) return;
    this.callbacks?.onSetCompanyName?.(raw);
  }

  private onRootChange(e: Event): void {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    if (t.id === "cmImportFile") {
      const input = t as HTMLInputElement;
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
      return;
    }
    if (t.id === "cmCompanyInput") { this.applyCompanyInput(); return; }
    const driverSlotId = t.getAttribute("data-driver-slot");
    if (driverSlotId) {
      const val = (t as HTMLSelectElement).value;
      if (!val) {
        this.callbacks?.onAssignDriverSlot?.(driverSlotId, "", -1);
      } else {
        const [gid, idxStr] = val.split(":");
        this.callbacks?.onAssignDriverSlot?.(driverSlotId, gid, Number(idxStr));
      }
      this.render();
      return;
    }
    const driverTruckId = t.getAttribute("data-driver-truck");
    if (driverTruckId) {
      const val = (t as HTMLSelectElement).value;
      if (val) this.callbacks?.onAssignDriverTruck?.(driverTruckId, val as TruckModelId);
      this.render();
    }
  }

  private onBodyClick(e: MouseEvent): void {
    const btn = (e.target as HTMLElement).closest("button[data-act]") as HTMLButtonElement | null;
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === "jumpBank") { this.setTab("bank"); return; }
    if (act === "jumpConfigurator") { this.setTab("configurator"); return; }
    if (act === "jumpDrivers") { this.setTab("drivers"); return; }
    if (!this.callbacks) return;
    if (btn.disabled) return;
    const id = btn.dataset.id ?? "";
    const cb = this.callbacks;
    switch (act) {
      case "loan": cb.onTakeLoan(Number(btn.dataset.amt ?? 0)); break;
      case "repay10": cb.onRepayLoan(100_000); break;
      case "repayAll": cb.onRepayLoan(); break;
      case "truck": cb.onBuyTruck(id as TruckModelId); break;
      case "garage": cb.onBuyGarage(id); break;
      case "garageUpgrade": cb.onUpgradeGarage?.(id); break;
      case "hire": cb.onHireDriver(id); break;
      case "fire": cb.onFireDriver(id); break;
      case "toggleDriverActive": {
        const d = this.lastProfile?.phase6.hiredDrivers.find((x) => x.id === id);
        if (d) cb.onToggleDriverActive?.(id, !d.active);
        break;
      }
      case "trainSpecialty": cb.onTrainDriverSpecialty?.(btn.dataset.driver ?? "", btn.dataset.specialty as DriverSpecialtyId); break;
      case "buyTrailer": cb.onBuyOwnedTrailer?.(id); break;
      case "trailerLivery": cb.onSetOwnedTrailerLivery?.(id, btn.dataset.livery ?? ""); break;
      case "cfgEngine": cb.onSelectEngine?.(id as EngineId); break;
      case "cfgGearbox": cb.onSelectGearbox?.(id as GearboxId); break;
      case "cfgPaint": cb.onSelectPaint?.(id as PaintId); break;
      case "cfgAccessory": cb.onToggleAccessory?.(id as AccessoryId); break;
      case "cfgChassis": cb.onSelectChassis?.(id as ChassisId); break;
      case "cfgOrnament": cb.onSelectOrnament?.(id as OrnamentId); break;
      case "cfgCompanyApply": this.applyCompanyInput(); break;
      case "loadSlot": cb.onLoadSlot(id); break;
      case "delSlot": cb.onDeleteSlot(id); break;
      case "newSlot": cb.onCreateSlot("生涯 " + fmtYmdHm(Date.now())); break;
      case "export": {
        const json = cb.onExport();
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "taiwan-courier-profile.json";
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
    if (this.open) this.render();
  }
}
