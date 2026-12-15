/**
 * Phase-4 Truck Garage, Live Upgrades & 5-Tree Driver Skills Modal (`F5` key).
 *
 * Docked neatly to the right half of the screen so the player's 3D GLB COE tractor
 * stays clearly visible on the left for live cab paint livery & 3D accessory inspection!
 */

import type { ProfileData } from "../profile";
import {
  SKILL_DEFS,
  MAX_SKILL_RANK,
  getXpProgress,
  type SkillId,
} from "../career/economy";
import {
  ENGINE_UPGRADES,
  GEARBOX_UPGRADES,
  CAB_PAINTS,
  CAB_ACCESSORIES,
  type EngineId,
  type GearboxId,
  type PaintId,
  type AccessoryId,
} from "../career/garage";

export type GarageTab = "engine" | "gearbox" | "paint" | "skills";

export interface GarageModalCallbacks {
  onSelectEngine(id: EngineId): void;
  onSelectGearbox(id: GearboxId): void;
  onSelectPaint(id: PaintId): void;
  onToggleAccessory(id: AccessoryId): void;
  onUpgradeSkill(id: SkillId): void;
  onClose(): void;
}

export const GARAGE_MODAL_CSS = `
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
`;

export class GarageModal {
  readonly root: HTMLDivElement;
  open = false;
  activeTab: GarageTab = "engine";

  private readonly moneyEl: HTMLElement;
  private readonly levelTextEl: HTMLElement;
  private readonly xpFillEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabBtns: NodeListOf<HTMLButtonElement>;
  private lastProfile: ProfileData | null = null;
  private callbacks: GarageModalCallbacks | null = null;

  constructor(parent: HTMLElement) {
    const el = document.createElement("div");
    el.id = "garageModal";
    el.innerHTML = `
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
    `;
    parent.appendChild(el);
    this.root = el;
    this.moneyEl = el.querySelector("#gmMoney") as HTMLElement;
    this.levelTextEl = el.querySelector("#gmLevelText") as HTMLElement;
    this.xpFillEl = el.querySelector("#gmXpFill") as HTMLElement;
    this.bodyEl = el.querySelector("#gmBody") as HTMLElement;
    this.tabBtns = el.querySelectorAll(".gmTabBtn");

    this.tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        this.setTab((btn.dataset.tab as GarageTab) ?? "engine");
      });
    });
    (el.querySelector("#gmCloseBtn") as HTMLButtonElement).addEventListener("click", () => {
      this.callbacks?.onClose();
    });
    this.bodyEl.addEventListener("click", (ev) => {
      const btn = (ev.target as HTMLElement).closest("button[data-action]") as HTMLButtonElement | null;
      if (!btn || btn.disabled) return;
      const action = btn.dataset.action;
      const id = btn.dataset.id ?? "";
      if (action === "engine") this.callbacks?.onSelectEngine(id as EngineId);
      else if (action === "gearbox") this.callbacks?.onSelectGearbox(id as GearboxId);
      else if (action === "paint") this.callbacks?.onSelectPaint(id as PaintId);
      else if (action === "accessory") this.callbacks?.onToggleAccessory(id as AccessoryId);
      else if (action === "skill") this.callbacks?.onUpgradeSkill(id as SkillId);
    });
  }

  setCallbacks(cb: GarageModalCallbacks): void {
    this.callbacks = cb;
  }

  setTab(tab: GarageTab): void {
    this.activeTab = tab;
    this.tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    this.render();
  }

  setOpen(open: boolean, profile?: ProfileData, tab?: GarageTab): void {
    this.open = open;
    if (profile) this.lastProfile = profile;
    if (tab) this.activeTab = tab;
    this.tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === this.activeTab));
    this.root.style.display = open ? "flex" : "none";
    if (open) this.render();
  }

  refresh(profile: ProfileData): void {
    this.lastProfile = profile;
    if (this.open) this.render();
  }

  private render(): void {
    const p = this.lastProfile;
    if (!p) return;

    const prog = getXpProgress(p.career.xp, p.career.skillPoints);
    const curEng = ENGINE_UPGRADES.find((e) => e.id === p.garage.equippedEngine) ?? ENGINE_UPGRADES[1];
    const curGb = GEARBOX_UPGRADES.find((gb) => gb.id === p.garage.equippedGearbox) ?? GEARBOX_UPGRADES[0];
    this.moneyEl.innerHTML = `NT$ ${p.money.toLocaleString()}<div style="font-size:10.5px;color:#9ee0ff;font-weight:700">⚡ ${curEng.hp} hp · ${curGb.gearCount}速</div>`;
    const spBadge = p.career.skillPoints > 0 ? ` · 技能點 ${p.career.skillPoints}` : "";
    this.levelTextEl.innerHTML = `<span>Lv.${p.career.level}${spBadge}</span><span>${prog.xpInLevel} / ${prog.xpForNextLevel} XP</span>`;
    this.xpFillEl.style.width = `${prog.progressPct}%`;

    const g = p.garage;
    const parts: string[] = [];

    if (this.activeTab === "engine") {
      parts.push(`<div class="gmSectionLabel">柴油引擎升級 — 即時套用至 120 Hz 爬坡動力模型</div>`);
      for (const eng of ENGINE_UPGRADES) {
        const owned = g.ownedEngines.includes(eng.id);
        const equipped = g.equippedEngine === eng.id;
        const canAfford = p.money >= eng.priceNT;
        const btnClass = equipped ? "equipped" : owned ? "equip" : "buy";
        const btnLabel = equipped ? "✓ 裝備中" : owned ? "裝備 Equip" : `購買 NT$${eng.priceNT.toLocaleString()}`;
        parts.push(`
          <div class="gmCard ${equipped ? "equipped" : ""}">
            <div>
              <div class="gmTitle">${eng.nameZh}</div>
              <div class="gmSub">${eng.descZh}</div>
              <div class="gmSpecRow">
                <span class="gmPill">${eng.hp} hp</span>
                <span class="gmPill">${eng.torqueNm.toLocaleString()} Nm</span>
                <span class="gmPill">油耗 ${Math.round(eng.fuelMult * 100)}%</span>
              </div>
            </div>
            <button class="gmActionBtn ${btnClass}" type="button" data-action="engine" data-id="${eng.id}" ${!owned && !canAfford ? "disabled" : ""}>${btnLabel}</button>
          </div>
        `);
      }
    } else if (this.activeTab === "gearbox") {
      parts.push(`<div class="gmSectionLabel">重型變速箱升級 — 即時改變齒比與山道爬坡檔位</div>`);
      for (const gb of GEARBOX_UPGRADES) {
        const owned = g.ownedGearboxes.includes(gb.id);
        const equipped = g.equippedGearbox === gb.id;
        const canAfford = p.money >= gb.priceNT;
        const btnClass = equipped ? "equipped" : owned ? "equip" : "buy";
        const btnLabel = equipped ? "✓ 裝備中" : owned ? "裝備 Equip" : `購買 NT$${gb.priceNT.toLocaleString()}`;
        parts.push(`
          <div class="gmCard ${equipped ? "equipped" : ""}">
            <div>
              <div class="gmTitle">${gb.nameZh}</div>
              <div class="gmSub">${gb.descZh}</div>
              <div class="gmSpecRow">
                <span class="gmPill">${gb.gearCount} 前進檔</span>
                <span class="gmPill">終傳比 ${gb.finalDriveRatio.toFixed(2)}</span>
              </div>
            </div>
            <button class="gmActionBtn ${btnClass}" type="button" data-action="gearbox" data-id="${gb.id}" ${!owned && !canAfford ? "disabled" : ""}>${btnLabel}</button>
          </div>
        `);
      }
    } else if (this.activeTab === "paint") {
      parts.push(`<div class="gmSectionLabel">車頭金屬烤漆塗裝 LIVE CAB PAINT LIVERY</div>`);
      for (const pt of CAB_PAINTS) {
        const owned = g.ownedPaint.includes(pt.id);
        const equipped = g.equippedPaint === pt.id;
        const canAfford = p.money >= pt.priceNT;
        const btnClass = equipped ? "equipped" : owned ? "equip" : "buy";
        const btnLabel = equipped ? "✓ 套用中" : owned ? "套用 Apply" : `NT$${pt.priceNT.toLocaleString()}`;
        parts.push(`
          <div class="gmCard ${equipped ? "equipped" : ""}">
            <div style="display:flex;align-items:center;gap:10px">
              <div class="gmSwatch" style="background:${pt.primaryHex}"><div class="gmSwatchStripe" style="background:${pt.accentHex};border-top:2px solid ${pt.stripeHex}"></div></div>
              <div>
                <div class="gmTitle">${pt.nameZh}</div>
                <div class="gmSub">${pt.nameEn}</div>
              </div>
            </div>
            <button class="gmActionBtn ${btnClass}" type="button" data-action="paint" data-id="${pt.id}" ${!owned && !canAfford ? "disabled" : ""}>${btnLabel}</button>
          </div>
        `);
      }

      parts.push(`<div class="gmSectionLabel" style="margin-top:8px">3D 車頭外觀套件 LIVE 3D CAB ACCESSORIES</div>`);
      for (const acc of CAB_ACCESSORIES) {
        const owned = g.ownedAccessories.includes(acc.id);
        const equipped = g.equippedAccessories.includes(acc.id);
        const canAfford = p.money >= acc.priceNT;
        const btnClass = equipped ? "equipped" : owned ? "equip" : "buy";
        const btnLabel = equipped ? "✓ 已安裝 (卸除)" : owned ? "安裝 Mount" : `購買 NT$${acc.priceNT.toLocaleString()}`;
        parts.push(`
          <div class="gmCard ${equipped ? "equipped" : ""}">
            <div>
              <div class="gmTitle">${acc.nameZh}</div>
              <div class="gmSub">${acc.descZh}</div>
            </div>
            <button class="gmActionBtn ${btnClass}" type="button" data-action="accessory" data-id="${acc.id}" ${!owned && !canAfford ? "disabled" : ""}>${btnLabel}</button>
          </div>
        `);
      }
    } else {
      parts.push(`<div class="gmSectionLabel">ETS2 五大駕駛技能樹 — 可用技能點：${p.career.skillPoints}</div>`);
      for (const sk of SKILL_DEFS) {
        const rank = p.career.skills[sk.id] ?? 0;
        const canUp = p.career.skillPoints > 0 && rank < MAX_SKILL_RANK;
        const pips = Array.from({ length: MAX_SKILL_RANK }, (_, idx) => `<span class="gmPip ${idx < rank ? "on" : ""}"></span>`).join("");
        parts.push(`
          <div class="gmCard ${rank > 0 ? "equipped" : ""}">
            <div style="flex:1">
              <div class="gmTitle">${sk.icon} ${sk.nameZh} <span style="font-size:11px;opacity:.75">${sk.nameEn} · ${rank}/${MAX_SKILL_RANK}</span></div>
              <div class="gmSub">${sk.descZh}</div>
              <div class="gmSpecRow"><span class="gmPill">${sk.perRankSummary(rank)}</span></div>
              <div class="gmSkillPips">${pips}</div>
            </div>
            <button class="gmActionBtn ${canUp ? "buy" : "equipped"}" type="button" data-action="skill" data-id="${sk.id}" ${!canUp ? "disabled" : ""}>${rank >= MAX_SKILL_RANK ? "已滿級" : "+ 升級"}</button>
          </div>
        `);
      }
    }

    this.bodyEl.innerHTML = parts.join("");
  }
}
