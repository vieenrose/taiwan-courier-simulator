/**
 * M5.2 Cold-Start East-Taiwan Dispatch Lobby, Career Persistence Drawer &
 * Non-Blocking 5-Step Onboarding Coach Pill (`0d / 0m`).
 *
 * Strictly delegates all catalog, save checksum/recovery, and onboarding logic to
 * `src/courier/m5/*.ts` (byte-identical locked RC modules).
 */

import {
  formatCameraTogglePrompt,
  getDispatchLobbyHubCatalog,
  type CareerLoadStatus,
  type CareerSavePayloadV1,
  type EastTaiwanDepotId,
  type FleetVehicleTier,
  type GamepadProfileId,
  type OnboardingState,
  type ShiftLobbySelection,
} from "./m5/index.ts";

import {
  CAREER_V2_STORAGE_KEY,
  COURIER_UPGRADE_CATALOG,
  COURIER_UPGRADE_IDS,
  FULL_BRAKE_SERVICE_PRICE_NTD,
  FULL_TANK_REFUEL_PRICE_NTD,
  FULL_TIRE_SERVICE_PRICE_NTD,
  SAFE_SERVICE_STATION_DISPLAY_NAME,
  buildLandmarkTourChecklist,
  normalizeControlsSettings,
  type CareerSavePayloadV2,
  type ControlsCalibrationSettings,
  type CourierUpgradeId,
  type DiscoveryLandmarkId,
} from "./m6/index.ts";

import {
  compareCrossCorridorRoutes,
  formatOdometerBaselineLabel,
  listMountainCrossingMissions,
  type MountainCrossingMissionId,
} from "./m7/index.ts";

import { listNightShiftWaves } from "./m8/m8NightShiftCatalog.ts";
import type { NightWaveId } from "./m8/m8Types.ts";
import {
  EMERGENCY_RELIEF_WAVES,
  evaluateReliefEligibility,
  quoteReliefDispatchPay,
} from "./m9/emergencyReliefDispatch.ts";
import {
  CORRIDOR_CONTROL_LABELS_ZH,
  evaluateCorridorClosureGraph,
} from "./m9/corridorClosureGraph.ts";
import { sampleTyphoonWeather } from "./m9/typhoonWeatherTimeline.ts";
import {
  AUDIO_BUS_IDS,
  AUDIO_PRESET_IDS,
  type AcousticTelemetrySnapshot,
  type AudioBusId,
  type AudioBusSettings,
  type AudioPresetId,
  type SouthernWaveId,
} from "./m10/m10Types.ts";
import { createDefaultAudioBusSettings } from "./m10/m10FoleyAndCabAudioMixer.ts";
import { listSouthernMissionWaves } from "./m10/m10SouthernMissionsAndTour.ts";
import {
  generateDailyDispatchChallenge,
  SOUTH_LINK_DISPATCH_WAVES,
} from "./m11/m11SouthLinkMissionsAndDailySeed.ts";
import type {
  DailyDispatchChallengeSpec,
  GamepadProfileId as M11GamepadProfileId,
  HapticsUserSettings,
  SouthLinkWaveId,
} from "./m11/m11Types.ts";
import pkg from "../../package.json";

export interface M5LobbyCallbacks {
  readonly onLaunchSelection: (sel: ShiftLobbySelection) => void;
  readonly onDismissLobby: () => void;
  readonly onToggleDrawer: (open: boolean) => void;
  readonly onExportJson: () => string;
  readonly onImportJson: (raw: string) => { ok: boolean; status: CareerLoadStatus; reason: string | null };
  readonly onResetSave: () => void;
  readonly onSkipOnboarding: () => void;
  readonly onReplayOnboarding: () => void;
  readonly onSelectGamepadProfile: (profileId: GamepadProfileId) => void;
  readonly onPitStopService?: (req: { refuelToFull?: boolean; replaceTires?: boolean; replaceBrakePads?: boolean }) => void;
  readonly onPurchaseUpgrade?: (upgradeId: CourierUpgradeId) => void;
  readonly onUpdateControls?: (partial: Partial<ControlsCalibrationSettings>) => void;
  readonly onLaunchDiscoveryLandmark?: (landmarkId: DiscoveryLandmarkId) => void;
  readonly onLaunchM7Mission?: (missionId: MountainCrossingMissionId) => void;
  readonly onLaunchM8Wave?: (waveId: NightWaveId) => void;
  readonly onToggleM8Precool?: () => void;
  readonly onLaunchM9Wave?: (waveId: string) => void;
  readonly onLaunchM10Wave?: (waveId: SouthernWaveId) => void;
  readonly onUpdateM10Audio?: (settings: AudioBusSettings) => void;
  readonly onLaunchM11Wave?: (waveId: SouthLinkWaveId) => void;
  readonly onLaunchM11Daily?: (challenge: DailyDispatchChallengeSpec) => void;
  readonly onUpdateM11Haptics?: (patch: Partial<HapticsUserSettings>) => void;
}

export function formatAppVersionLabel(version: string): string {
  const trimmed = version.trim().replace(/^v/i, "");
  const m = /^(\d+)\.(\d+)\.(\d+)-([a-z0-9.-]+)$/i.exec(trimmed);
  if (m && m[3] === "0") return `v${m[1]}.${m[2]}-${m[4]}`;
  return `v${trimmed}`;
}

export const APP_VERSION_LABEL = formatAppVersionLabel(pkg.version);

const NT_FMT = new Intl.NumberFormat("zh-TW");
const fmtNtd = (val: number): string => NT_FMT.format(Math.round(val));

const TIER_BADGE_ZH: Readonly<Record<FleetVehicleTier, string>> = {
  TIER_0_SCOOTER_125: "T0 機車",
  TIER_1_COMPACT_VAN: "T1 廂車",
  TIER_2A_BOX_3T5: "T2A 3.5t",
  TIER_2B_REEFER_DUAL: "T2B 冷鏈",
};

export class M5CareerLobbyUi {
  readonly lobbyEl: HTMLDivElement;
  readonly drawerBtnEl: HTMLButtonElement;
  readonly drawerEl: HTMLDivElement;
  readonly onboardingEl: HTMLDivElement;
  readonly noticeEl: HTMLDivElement;

  private lobbyVisible = false;
  private drawerOpen = false;
  private photoReplayMode = false;
  private activeTab: "hubs" | "landmarks" | "controls" | "workshop" | "planner" | "nightshift" | "typhoon" | "south_audio" | "southlink" = "hubs";
  private m11DailyDateIso = "2026-12-24";
  private m11HapticsProfile: M11GamepadProfileId = "dualsense";
  private m11HapticsEnabled = true;
  private m11HapticsIntensity01 = 0.85;
  private m11HapticsReasonZh = "待命無震動輸出";
  private m9TyphoonSeed = 20261222;
  private m9TyphoonElapsedSec = 980;
  private m8PrecoolEnabled = true;
  private m10AudioSettings: AudioBusSettings = createDefaultAudioBusSettings("balanced_cab");
  private m10BusLevels: Readonly<Record<AudioBusId, number>> = {
    master: 0.42,
    engine: 0.36,
    weather: 0.24,
    reefer: 0.16,
    foley: 0.12,
    ui: 0.08,
    ambience: 0.22,
  };
  private readonly callbacks: M5LobbyCallbacks;
  private lastPayload: CareerSavePayloadV1 | null = null;
  private lastPayloadV2: CareerSavePayloadV2 | null = null;
  private lastOnboarding: OnboardingState | null = null;
  private lastProfile: GamepadProfileId = "generic";
  private corruptNoticeText: string | null = null;
  private readonly hiddenLegacyOverlays = new Map<HTMLElement, string>();

  constructor(callbacks: M5LobbyCallbacks) {
    this.callbacks = callbacks;

    // 1. Cold-Start East-Taiwan Dispatch Lobby overlay (M5.4: lighter scrim so golden-hour vista breathes behind glass card!)
    this.lobbyEl = document.createElement("div");
    this.lobbyEl.id = "courierDispatchLobby";
    this.lobbyEl.style.cssText =
      "position:fixed;inset:0;display:none;align-items:center;justify-content:center;z-index:68;" +
      "background:radial-gradient(circle at 50% 35%, rgba(16,32,38,0.22), rgba(10,18,22,0.56));" +
      "backdrop-filter:blur(3px);font-family:'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif;color:#f8fafc;";
    document.body.appendChild(this.lobbyEl);

    // 2. Compact Career / Save Drawer toggle button (top-right corner!)
    this.drawerBtnEl = document.createElement("button");
    this.drawerBtnEl.id = "courierCareerDrawerBtn";
    this.drawerBtnEl.type = "button";
    this.drawerBtnEl.textContent = "職涯 / 存檔";
    this.drawerBtnEl.style.cssText =
      "position:fixed;top:14px;right:14px;z-index:46;cursor:pointer;display:none;" +
      "padding:6px 12px;border-radius:999px;border:1px solid rgba(111,230,188,0.55);" +
      "background:rgba(14,24,30,0.88);color:#6fe6bc;font-size:11.5px;font-weight:700;" +
      "box-shadow:0 4px 14px rgba(0,0,0,0.38);";
    this.drawerBtnEl.addEventListener("click", () => {
      this.drawerOpen = !this.drawerOpen;
      this.callbacks.onToggleDrawer(this.drawerOpen);
      this.render();
    });
    document.body.appendChild(this.drawerBtnEl);

    // 3. Compact Pause / Career Persistence Drawer (Export / Import / Reset JSON)
    this.drawerEl = document.createElement("div");
    this.drawerEl.id = "courierCareerDrawer";
    this.drawerEl.style.cssText =
      "position:fixed;top:52px;right:14px;width:320px;display:none;z-index:62;" +
      "background:rgba(15,23,30,0.95);backdrop-filter:blur(10px);border:1.5px solid rgba(111,230,188,0.6);" +
      "border-radius:12px;padding:12px;color:#f1f5f9;font-size:12px;box-shadow:0 12px 32px rgba(0,0,0,0.5);";
    document.body.appendChild(this.drawerEl);

    // 4. Non-blocking Traditional Chinese 5-step Onboarding Coach Pill
    this.onboardingEl = document.createElement("div");
    this.onboardingEl.id = "courierOnboardingPill";
    this.onboardingEl.style.cssText =
      "position:fixed;bottom:14px;right:14px;width:304px;display:none;z-index:45;" +
      "background:rgba(12,26,32,0.92);backdrop-filter:blur(8px);border:1.5px solid rgba(74,211,164,0.68);" +
      "border-radius:12px;padding:9px 11px;color:#f1f5f9;font-size:11.5px;box-shadow:0 8px 24px rgba(0,0,0,0.44);";
    document.body.appendChild(this.onboardingEl);

    // 5. Non-blocking Corrupt-Save Auto-Recovery Notice Banner
    this.noticeEl = document.createElement("div");
    this.noticeEl.id = "courierSaveNotice";
    this.noticeEl.style.cssText =
      "position:fixed;top:54px;right:14px;max-width:320px;display:none;z-index:72;" +
      "background:rgba(146,64,14,0.95);border:1px solid rgba(251,191,36,0.8);border-radius:8px;" +
      "padding:7px 11px;color:#fef3c7;font-size:11.5px;font-weight:600;box-shadow:0 6px 20px rgba(0,0,0,0.42);";
    document.body.appendChild(this.noticeEl);

    this.bindEvents();
  }

  private bindEvents(): void {
    this.lobbyEl.addEventListener("click", (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest("[data-m5-act]") as HTMLElement | null;
      if (!target) return;
      const act = target.dataset.m5Act;
      if (act === "continue") {
        this.callbacks.onLaunchSelection({ mode: "continue" });
      } else if (act === "tab") {
        const t = target.dataset.tab as typeof this.activeTab | undefined;
        if (t) {
          this.activeTab = t;
          this.render();
        }
      } else if (act === "m7mission") {
        const mid = target.dataset.mission as MountainCrossingMissionId | undefined;
        if (mid) this.callbacks.onLaunchM7Mission?.(mid);
      } else if (act === "m8wave") {
        const wid = target.dataset.wave as NightWaveId | undefined;
        if (wid) this.callbacks.onLaunchM8Wave?.(wid);
      } else if (act === "m9wave") {
        const wid = target.dataset.wave;
        if (wid) this.callbacks.onLaunchM9Wave?.(wid);
      } else if (act === "m10wave") {
        const wid = target.dataset.wave as SouthernWaveId | undefined;
        if (wid) this.callbacks.onLaunchM10Wave?.(wid);
      } else if (act === "m11wave") {
        const wid = target.dataset.wave as SouthLinkWaveId | undefined;
        if (wid) this.callbacks.onLaunchM11Wave?.(wid);
      } else if (act === "m11daily") {
        const ch = generateDailyDispatchChallenge(this.m11DailyDateIso);
        this.callbacks.onLaunchM11Daily?.(ch);
      } else if (act === "m11hprof") {
        const prof = target.dataset.hprof as M11GamepadProfileId | undefined;
        if (prof) {
          this.m11HapticsProfile = prof;
          this.callbacks.onUpdateM11Haptics?.({ profileId: prof });
          this.render();
        }
      } else if (act === "m11htoggle") {
        this.m11HapticsEnabled = !this.m11HapticsEnabled;
        this.callbacks.onUpdateM11Haptics?.({ enabled: this.m11HapticsEnabled });
        this.render();
      } else if (act === "m10preset") {
        const pr = target.dataset.preset as AudioPresetId | undefined;
        if (pr) {
          this.m10AudioSettings = {
            ...createDefaultAudioBusSettings(pr),
            masterMuted: this.m10AudioSettings.masterMuted,
          };
          this.callbacks.onUpdateM10Audio?.(this.m10AudioSettings);
          this.render();
        }
      } else if (act === "m10masterMute") {
        this.m10AudioSettings = {
          ...this.m10AudioSettings,
          masterMuted: !this.m10AudioSettings.masterMuted,
        };
        this.callbacks.onUpdateM10Audio?.(this.m10AudioSettings);
        this.render();
      } else if (act === "m10busMute") {
        const b = target.dataset.bus as AudioBusId | undefined;
        if (b) {
          this.m10AudioSettings = {
            ...this.m10AudioSettings,
            busMuted: {
              ...this.m10AudioSettings.busMuted,
              [b]: !this.m10AudioSettings.busMuted[b],
            },
          };
          this.callbacks.onUpdateM10Audio?.(this.m10AudioSettings);
          this.render();
        }
      } else if (act === "m8precool") {
        this.m8PrecoolEnabled = !this.m8PrecoolEnabled;
        this.callbacks.onToggleM8Precool?.();
        this.render();
      } else if (act === "hub") {
        const depotId = target.dataset.depot as EastTaiwanDepotId | undefined;
        if (depotId) {
          this.callbacks.onLaunchSelection({ mode: "hub_shift", depotId });
        }
      } else if (act === "landmark") {
        const landmarkId = target.dataset.landmark as DiscoveryLandmarkId | undefined;
        if (landmarkId) {
          if (this.callbacks.onLaunchDiscoveryLandmark) {
            this.callbacks.onLaunchDiscoveryLandmark(landmarkId);
          } else if (landmarkId !== "yuchang_tunnel") {
            this.callbacks.onLaunchSelection({ mode: "free_roam_landmark", landmarkId });
          }
        }
      } else if (act === "pitstop") {
        const svc = target.dataset.svc;
        this.callbacks.onPitStopService?.({
          refuelToFull: svc === "fuel" || svc === "all",
          replaceTires: svc === "tires" || svc === "all",
          replaceBrakePads: svc === "brakes" || svc === "all",
        });
      } else if (act === "upgrade") {
        const uid = target.dataset.upgrade as CourierUpgradeId | undefined;
        if (uid) this.callbacks.onPurchaseUpgrade?.(uid);
      } else if (act === "profile") {
        const p = target.dataset.profile as GamepadProfileId | undefined;
        if (p) {
          this.lastProfile = p;
          this.callbacks.onSelectGamepadProfile(p);
          this.render();
        }
      } else if (act === "dismiss") {
        this.callbacks.onDismissLobby();
      }
    });

    this.lobbyEl.addEventListener("input", (ev) => {
      const el = ev.target as HTMLInputElement | null;
      const busKey = el?.dataset?.m10Bus as AudioBusId | undefined;
      if (el && busKey && AUDIO_BUS_IDS.includes(busKey)) {
        const v = Math.max(0, Math.min(1, Number(el.value)));
        if (Number.isFinite(v)) {
          this.m10AudioSettings = {
            ...this.m10AudioSettings,
            busVolumes: { ...this.m10AudioSettings.busVolumes, [busKey]: v },
          };
          this.callbacks.onUpdateM10Audio?.(this.m10AudioSettings);
          const lbl = this.lobbyEl.querySelector(`[data-m10-bus-val="${busKey}"]`);
          if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
        }
        return;
      }
      const key = el?.dataset?.m6Ctrl;
      if (!el || !key) return;
      const val = Number(el.value);
      if (!Number.isFinite(val)) return;
      if (key === "steeringDeadzone") this.callbacks.onUpdateControls?.({ steeringDeadzone: val });
      else if (key === "vibrationStrength") this.callbacks.onUpdateControls?.({ vibrationStrength: val });
      else if (key === "cockpitFovDeg") this.callbacks.onUpdateControls?.({ cockpitFovDeg: val });
    });

    this.drawerEl.addEventListener("click", (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest("[data-m5d-act]") as HTMLElement | null;
      if (!target) return;
      const act = target.dataset.m5dAct;
      const ta = this.drawerEl.querySelector("textarea") as HTMLTextAreaElement | null;
      if (act === "close") {
        this.drawerOpen = false;
        this.callbacks.onToggleDrawer(false);
        this.render();
      } else if (act === "export") {
        const raw = this.callbacks.onExportJson();
        if (ta) ta.value = raw;
      } else if (act === "import") {
        const raw = ta?.value?.trim() ?? "";
        if (!raw) return;
        const res = this.callbacks.onImportJson(raw);
        if (!res.ok) {
          this.showNotice(`存檔匯入失敗（已保留原檔）：${res.reason ?? "invalid"}`);
        } else {
          this.showNotice("存檔已匯入並通過 FNV-1a 校驗 ✓");
        }
        this.render();
      } else if (act === "reset") {
        this.callbacks.onResetSave();
        this.showNotice("已重設為預設職涯存檔（ODO 14,286 km）");
        this.render();
      } else if (act === "replayOnboard") {
        this.callbacks.onReplayOnboarding();
        this.drawerOpen = false;
        this.callbacks.onToggleDrawer(false);
        this.render();
      }
    });

    this.onboardingEl.addEventListener("click", (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest("[data-m5o-act]") as HTMLElement | null;
      if (!target) return;
      const act = target.dataset.m5oAct;
      if (act === "skip") {
        this.callbacks.onSkipOnboarding();
      } else if (act === "replay") {
        this.callbacks.onReplayOnboarding();
      }
    });
  }

  setLobbyVisible(visible: boolean): void {
    this.lobbyVisible = visible;
    this.render();
  }

  isLobbyVisible(): boolean {
    return this.lobbyVisible;
  }

  setDrawerOpen(open: boolean): void {
    this.drawerOpen = open;
    this.render();
  }

  showNotice(text: string): void {
    this.corruptNoticeText = text;
    this.noticeEl.textContent = text;
    this.noticeEl.style.display = "block";
    window.setTimeout(() => {
      if (this.corruptNoticeText === text) {
        this.corruptNoticeText = null;
        this.noticeEl.style.display = "none";
      }
    }, 6000);
  }

  clearNotice(): void {
    this.corruptNoticeText = null;
    this.noticeEl.style.display = "none";
  }

  setActiveTab(tab: "hubs" | "landmarks" | "controls" | "workshop" | "planner" | "nightshift" | "typhoon" | "south_audio" | "southlink"): void {
    this.activeTab = tab;
    this.render();
  }

  setM11Context(opts: {
    dailyDateIso?: string;
    profileId?: M11GamepadProfileId;
    enabled?: boolean;
    masterIntensity01?: number;
    activeReasonZh?: string;
  }): void {
    if (opts.dailyDateIso) this.m11DailyDateIso = opts.dailyDateIso;
    if (opts.profileId) this.m11HapticsProfile = opts.profileId;
    if (typeof opts.enabled === "boolean") this.m11HapticsEnabled = opts.enabled;
    if (typeof opts.masterIntensity01 === "number") this.m11HapticsIntensity01 = opts.masterIntensity01;
    if (opts.activeReasonZh) this.m11HapticsReasonZh = opts.activeReasonZh;
    if (this.lobbyVisible && this.activeTab === "southlink") this.render();
  }

  setM10AudioContext(settings: AudioBusSettings, telemetry?: AcousticTelemetrySnapshot | null): void {
    this.m10AudioSettings = settings;
    if (telemetry) {
      this.m10BusLevels = { ...telemetry.busPeakGains };
    }
    if (this.lobbyVisible && this.activeTab === "south_audio") this.render();
  }

  setM9TyphoonContext(seed: number, elapsedSec: number): void {
    this.m9TyphoonSeed = seed;
    this.m9TyphoonElapsedSec = elapsedSec;
    if (this.lobbyVisible) this.render();
  }

  getM8PrecoolEnabled(): boolean {
    return this.m8PrecoolEnabled;
  }

  update(
    payload: CareerSavePayloadV1,
    onboarding: OnboardingState,
    profileId: GamepadProfileId,
    modalOpen: boolean,
    payloadV2?: CareerSavePayloadV2 | null,
  ): void {
    this.lastPayload = payload;
    if (payloadV2 !== undefined) this.lastPayloadV2 = payloadV2;
    this.lastOnboarding = onboarding;
    this.lastProfile = profileId;
    this.render(modalOpen);
  }

  private syncLegacyOverlayVisibility(): void {
    const selectors = ["#startScreen", "#start-overlay", "#titleScreen", "#splash"];
    if (this.lobbyVisible) {
      for (const sel of selectors) {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (!el) continue;
        if (!this.hiddenLegacyOverlays.has(el)) {
          this.hiddenLegacyOverlays.set(el, el.style.display);
        }
        el.style.display = "none";
      }
      return;
    }
    const hudStarted = Boolean(document.querySelector("#hud")?.classList.contains("started"));
    if (!hudStarted) {
      for (const [el, prevDisplay] of this.hiddenLegacyOverlays.entries()) {
        el.style.display = prevDisplay;
      }
    }
    this.hiddenLegacyOverlays.clear();
  }

  /** M12 polish: hide the top-right career/save button while 90s Replay / Photo Mode is active. */
  public setPhotoReplayActive(active: boolean): void {
    this.photoReplayMode = Boolean(active);
    if (this.photoReplayMode) {
      this.drawerOpen = false;
      this.drawerBtnEl.style.display = "none";
      this.drawerEl.style.display = "none";
    }
  }

  public isPhotoReplayActive(): boolean {
    return this.photoReplayMode;
  }

  render(modalOpen = false): void {
    const p = this.lastPayload;
    const ob = this.lastOnboarding;

    this.syncLegacyOverlayVisibility();
    this.lobbyEl.style.display = this.lobbyVisible ? "flex" : "none";
    this.drawerBtnEl.style.display = !this.lobbyVisible && !modalOpen && !this.photoReplayMode ? "block" : "none";
    this.drawerEl.style.display = !this.lobbyVisible && this.drawerOpen && !modalOpen && !this.photoReplayMode ? "block" : "none";

    // Render Cold-Start Dispatch Lobby
    if (this.lobbyVisible && p) {
      const camPrompt = formatCameraTogglePrompt(this.lastProfile);
      const unlockedStr = p.unlockedVehicleTiers.map((t) => TIER_BADGE_ZH[t]).join(" · ");
      const tabBtn = (id: typeof this.activeTab, label: string) =>
        `<button data-m5-act="tab" data-tab="${id}" type="button" style="cursor:pointer;white-space:nowrap;padding:5px 6px;border-radius:7px;border:1px solid ${this.activeTab === id ? "#4ad3a4" : "rgba(255,255,255,0.16)"};background:${this.activeTab === id ? "rgba(15,118,110,0.65)" : "rgba(255,255,255,0.06)"};color:#f8fafc;font-size:9.5px;font-weight:700;">${label}</button>`;

      let bodyHtml = "";
      if (this.activeTab === "hubs") {
        const hubs = getDispatchLobbyHubCatalog();
        bodyHtml = `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding-right:0;">
          ${hubs
            .map(
              (h) => `<button data-m5-act="hub" data-depot="${h.depotId}" type="button" style="text-align:left;cursor:pointer;padding:8px 10px;border-radius:10px;border:1px solid ${p.activeDepotId === h.depotId ? "#4ad3a4" : "rgba(255,255,255,0.14)"};background:${p.activeDepotId === h.depotId ? "rgba(15,118,110,0.34)" : "rgba(255,255,255,0.05)"};color:#f1f5f9;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;">
                  <b style="font-size:12px;color:#ecfdf5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${h.hubNameZh}</b>
                  <span style="font-size:9.5px;padding:1px 5px;border-radius:4px;background:rgba(56,189,248,0.22);color:#bae6fd;white-space:nowrap;">${h.primaryHighway}</span>
                </div>
                <div style="font-size:10px;color:#94a3b8;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${h.townshipZh} · ${h.streetAnchorsZh[0] ?? ""}</div>
                <div style="font-size:9.5px;color:#6fe6bc;margin-top:3px;">預設 ${TIER_BADGE_ZH[h.defaultVehicleTier]} · 聲望 ${p.hubReputation[h.depotId] ?? 0}</div>
              </button>`,
            )
            .join("")}
        </div>`;
      } else if (this.activeTab === "landmarks") {
        const chk = buildLandmarkTourChecklist(this.lastPayloadV2?.discoveredLandmarkIds ?? []);
        bodyHtml = `
          <div style="margin-bottom:7px;font-size:11px;color:#cbd5e1;display:flex;justify-content:space-between;">
            <span>已收集地標印章：<b style="color:#fde68a;">${chk.discoveredCount} / ${chk.totalCount} (${chk.completionPct}%)</b></span>
            <span>點擊任一景點啟動觀景視角</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:9px;">
            ${chk.items
              .map(
                (lm) => `<button data-m5-act="landmark" data-landmark="${lm.id}" type="button" style="text-align:left;cursor:pointer;padding:10px 12px;border-radius:10px;border:1px solid ${lm.discovered ? "rgba(74,211,164,0.65)" : "rgba(251,191,36,0.42)"};background:${lm.discovered ? "rgba(15,118,110,0.22)" : "rgba(251,191,36,0.08)"};color:#f8fafc;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                    <b style="font-size:12.5px;color:#fde68a;">${lm.titleZhTw}</b>
                    <span style="font-size:10px;padding:1px 6px;border-radius:99px;background:${lm.discovered ? "#0f766e" : "rgba(255,255,255,0.12)"};color:${lm.discovered ? "#a7f3d0" : "#cbd5e1"};">${lm.discovered ? "已探索 ✓" : "未探索"}</span>
                  </div>
                  <div style="font-size:10.5px;color:#cbd5e1;margin-top:4px;">${lm.highway} · 視角 FOV ${lm.vistaCameraPreset.fovDeg}° · ${lm.vistaCameraPreset.recommendedPhase}</div>
                </button>`,
              )
              .join("")}
          </div>
        `;
      } else if (this.activeTab === "workshop") {
        const tier = this.lastPayloadV2?.activeVehicleTier ?? p.activeVehicleTier;
        const fuel = this.lastPayloadV2?.fuelByTier01[tier] ?? 1;
        const tire = this.lastPayloadV2?.tireTreadByTier01[tier] ?? 1;
        const brake = this.lastPayloadV2?.brakePadByTier01[tier] ?? 1;
        const owned = this.lastPayloadV2?.ownedUpgradeIds ?? [];
        const fuelCost = Math.round((1 - fuel) * FULL_TANK_REFUEL_PRICE_NTD[tier]);
        const tireCost = Math.round((1 - tire) * FULL_TIRE_SERVICE_PRICE_NTD[tier]);
        const brakeCost = Math.round((1 - brake) * FULL_BRAKE_SERVICE_PRICE_NTD[tier]);
        bodyHtml = `
          <div style="display:grid;grid-template-columns:1.1fr 1fr;gap:10px;">
            <div style="background:rgba(255,255,255,0.05);border:1px solid rgba(56,189,248,0.32);border-radius:10px;padding:10px;">
              <b style="color:#7dd3fc;font-size:12px;">${SAFE_SERVICE_STATION_DISPLAY_NAME} · ${TIER_BADGE_ZH[tier]} 維保</b>
              <div style="margin-top:7px;display:grid;grid-template-columns:1fr auto auto;gap:6px 8px;align-items:center;font-size:11px;color:#e2e8f0;">
                <span>油量</span><b>${Math.round(fuel * 100)}%</b><button data-m5-act="pitstop" data-svc="fuel" type="button" style="cursor:pointer;padding:3px 8px;border:none;border-radius:5px;background:#0284c7;color:#fff;font-size:10.5px;font-weight:700;">加滿 NT$ ${fmtNtd(fuelCost)}</button>
                <span>胎紋</span><b>${Math.round(tire * 100)}%</b><button data-m5-act="pitstop" data-svc="tires" type="button" style="cursor:pointer;padding:3px 8px;border:none;border-radius:5px;background:#0f766e;color:#fff;font-size:10.5px;font-weight:700;">換胎 NT$ ${fmtNtd(tireCost)}</button>
                <span>煞車</span><b>${Math.round(brake * 100)}%</b><button data-m5-act="pitstop" data-svc="brakes" type="button" style="cursor:pointer;padding:3px 8px;border:none;border-radius:5px;background:#b45309;color:#fff;font-size:10.5px;font-weight:700;">來令 NT$ ${fmtNtd(brakeCost)}</button>
              </div>
              <button data-m5-act="pitstop" data-svc="all" type="button" style="margin-top:8px;width:100%;cursor:pointer;padding:5px;border:none;border-radius:6px;background:#10b981;color:#052e22;font-size:11px;font-weight:800;">全套進站檢修 (NT$ ${fmtNtd(fuelCost + tireCost + brakeCost)})</button>
            </div>
            <div style="background:rgba(255,255,255,0.05);border:1px solid rgba(111,230,188,0.28);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:6px;">
              <b style="color:#6fe6bc;font-size:12px;">車隊裝備升級 (${owned.length}/3)</b>
              ${COURIER_UPGRADE_IDS.map((uid) => {
                const u = COURIER_UPGRADE_CATALOG[uid];
                const has = owned.includes(uid);
                return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:4px 6px;border-radius:6px;background:rgba(255,255,255,0.04);font-size:10.5px;">
                  <div><b style="color:${has ? "#6fe6bc" : "#f8fafc"};">${u.nameZhTw}</b><div style="font-size:9.5px;color:#94a3b8;">${u.summaryZhTw}</div></div>
                  <button data-m5-act="upgrade" data-upgrade="${uid}" type="button" style="cursor:pointer;white-space:nowrap;padding:3px 7px;border:none;border-radius:5px;background:${has ? "#1F6E58" : "#d97706"};color:#fff;font-size:10px;font-weight:700;">${has ? "已安裝 ✓" : `NT$ ${fmtNtd(u.priceNtd)}`}</button>
                </div>`;
              }).join("")}
            </div>
          </div>
        `;
      } else if (this.activeTab === "planner") {
        const tier = this.lastPayloadV2?.activeVehicleTier ?? p.activeVehicleTier;
        const quote = compareCrossCorridorRoutes({
          originDepotId: "YULI_ZHONGSHAN",
          destinationDepotId: "CHENGGONG_HARBOR",
          vehicleTier: tier,
          weather: "CLEAR",
          reeferActive: tier === "TIER_2B_REEFER_DUAL",
        });
        const missions = listMountainCrossingMissions();
        // M8.0: Display 3 distinct rows so row 3 reconciles directly with the outer-ring baseline cited in the banner!
        const recRow = quote.options[0];
        const altRow =
          quote.options.find((o) => o !== recRow && o.usesMountainShortcut && o.primaryCrossingCorridorId === "TA11A_GUANGFENG_CROSSING") ??
          quote.options.find((o) => o !== recRow && o.usesMountainShortcut) ??
          quote.options[1];
        const baselineRow =
          quote.options.find((o) => !o.usesMountainShortcut) ??
          quote.options[quote.options.length - 1];
        const plannerRows = [recRow, altRow, baselineRow]
          .filter((o, i, arr): o is NonNullable<typeof o> => Boolean(o) && arr.indexOf(o) === i)
          .slice(0, 3);
        const formatPlannerLabel = (opt: (typeof plannerRows)[number], idx: number): string => {
          if (!opt.usesMountainShortcut) {
            return "台9/台11 花蓮—台東外環繞行";
          }
          if (idx > 0 && opt.routeLabelZh.startsWith("花64瑞港")) {
            return opt.routeLabelZh.replace(/^花64瑞港峽谷聯絡線/, "花64瑞港・台9縱谷線");
          }
          return opt.routeLabelZh;
        };
        bodyHtml = `
          <div style="margin-bottom:8px;padding:7px 10px;border-radius:9px;background:rgba(15,118,110,0.22);border:1px solid rgba(74,211,164,0.48);font-size:11px;color:#d1fae5;line-height:1.4;">
            <b style="color:#6fe6bc;">玉里 → 成功漁港 · 跨山路線推薦：</b>${quote.recommendationZh}
          </div>
          <div style="display:grid;grid-template-columns:1.35fr 0.6fr 0.6fr 0.7fr 0.65fr 0.65fr;gap:4px 8px;padding:7px 10px;border-radius:9px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.12);font-size:10.5px;color:#e2e8f0;margin-bottom:9px;">
            <b style="color:#94a3b8;">路線選項</b><b style="color:#94a3b8;">里程</b><b style="color:#94a3b8;">ETA</b><b style="color:#94a3b8;">東油油資</b><b style="color:#94a3b8;">煞車耗損</b><b style="color:#94a3b8;">側風風險</b>
            ${plannerRows
              .map(
                (opt, idx) => `<span style="color:${idx === 0 ? "#6fe6bc" : "#f1f5f9"};font-weight:${idx === 0 ? "700" : "400"};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${idx === 0 ? "★ " : ""}${formatPlannerLabel(opt, idx)}</span><span>${opt.distanceKm} km</span><span>${opt.etaMinutes} 分</span><span>NT$ ${opt.fuelCostNtd}</span><span>${opt.brakeWearDeltaPct.toFixed(2)}%</span><span>${Math.round(opt.stormCrosswindRisk01 * 100)}%</span>`,
              )
              .join("")}
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
            ${missions
              .map(
                (ms) => `<button data-m5-act="m7mission" data-mission="${ms.missionId}" type="button" style="text-align:left;cursor:pointer;padding:8px 10px;border-radius:9px;border:1px solid rgba(251,191,36,0.45);background:rgba(251,191,36,0.08);color:#f8fafc;">
                  <div style="font-size:11.5px;font-weight:800;color:#fde68a;margin-bottom:2px;">${ms.titleZh}</div>
                  <div style="font-size:9.5px;color:#cbd5e1;line-height:1.35;margin-bottom:4px;">${ms.subtitleZh}</div>
                  <div style="font-size:9.5px;color:#6fe6bc;">${TIER_BADGE_ZH[ms.recommendedVehicleTier]} · NT$ ${fmtNtd(ms.basePayoutNtd + ms.mountainHazardBonusNtd)} · SLA ${ms.targetSlaMinutes}m</div>
                </button>`,
              )
              .join("")}
          </div>
        `;
      } else if (this.activeTab === "nightshift") {
        const waves = listNightShiftWaves();
        bodyHtml = `
          <div style="margin-bottom:8px;padding:7px 11px;border-radius:9px;background:rgba(8,47,73,0.45);border:1px solid rgba(56,189,248,0.52);display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:11px;color:#e0f2fe;">
            <div><b style="color:#7dd3fc;">❄ 東台灣夜間冷鏈班次（17:30–02:30）：</b>T2B 雙溫廂車（冷凍 -18.0°C / 冷藏 +3.5°C）· 附 PVC 門簾減緩開門失溫 0.48×</div>
            <button data-m5-act="m8precool" type="button" style="cursor:pointer;white-space:nowrap;padding:4px 9px;border-radius:6px;border:1px solid ${this.m8PrecoolEnabled ? "#38bdf8" : "rgba(148,163,184,0.4)"};background:${this.m8PrecoolEnabled ? "rgba(2,132,199,0.55)" : "rgba(30,41,59,0.65)"};color:#f8fafc;font-size:10.5px;font-weight:700;">東油岸電預冷 NT$ 180：${this.m8PrecoolEnabled ? "已預約 ✓" : "未選用"}</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;">
            ${waves
              .map(
                (w) => `<button data-m5-act="m8wave" data-wave="${w.waveId}" type="button" style="text-align:left;cursor:pointer;padding:9px 11px;border-radius:10px;border:1px solid rgba(56,189,248,0.42);background:rgba(12,32,52,0.72);color:#f8fafc;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:3px;">
                    <b style="font-size:12px;color:#7dd3fc;">${w.titleZhTw}</b>
                    <span style="background:#0f766e;color:#ecfdf5;padding:1px 6px;border-radius:4px;font-size:9.5px;white-space:nowrap;">${w.shiftSpanLabel}</span>
                  </div>
                  <div style="font-size:10px;color:#cbd5e1;line-height:1.35;margin-bottom:4px;">${w.corridorSummaryZhTw}</div>
                  <div style="display:flex;justify-content:space-between;font-size:10px;color:#6fe6bc;">
                    <span>${w.operatorBrand} · T2B 雙溫 · ${w.distanceKm} km · 坡度 ${w.peakGradePct}%</span>
                    <b>NT$ ${fmtNtd(w.baseFreightNtd)} (+${fmtNtd(w.onTimeColdBonusNtd)})</b>
                  </div>
                </button>`,
              )
              .join("")}
          </div>
        `;
      } else if (this.activeTab === "typhoon") {
        const w = sampleTyphoonWeather(this.m9TyphoonSeed, this.m9TyphoonElapsedSec);
        const cg = evaluateCorridorClosureGraph(w);
        const t0Elig = evaluateReliefEligibility("M9-RELIEF-03", "T0", w);
        const t0Locked = !t0Elig.eligible;
        const pctGauge = Math.min(100, Math.round((w.gustBeaufort / 14) * 100));
        const keyEdges = cg.edges.filter((e) =>
          ["t11a_guangfu_fengbin", "t11_yanliao_jiqi", "t11_changbin_chenggong", "t30_yuli_changbin", "t9_guangfu_ruisui"].includes(e.spec.id),
        );
        const chipLabel = (id: string, highway: string) =>
          id === "t11_yanliao_jiqi"
            ? "台11線北段"
            : id === "t11_changbin_chenggong"
              ? "台11線南段"
              : highway;
        const chipColor = (st: string) =>
          st === "closed_rockfall" || st === "closed_wave_overtopping" || st === "closed_landslide"
            ? "background:rgba(185,28,28,0.55);border-color:#f87171;color:#fee2e2;"
            : st === "single_lane_alternating"
              ? "background:rgba(194,65,12,0.52);border-color:#fb923c;color:#ffedd5;"
              : "background:rgba(15,118,110,0.45);border-color:#34d399;color:#d1fae5;";
        bodyHtml = `
          <div style="margin-bottom:7px;padding:7px 11px;border-radius:9px;background:rgba(69,10,10,0.58);border:1px solid rgba(251,146,60,0.62);font-size:11px;color:#ffedd5;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px;">
              <div><b style="color:#fb923c;">🌀 海上陸上颱風警報</b> · 蒲福風級 <b style="color:#fef08a;">${w.gustBeaufort} 級</b>（陣風 ${w.gustWindMs.toFixed(1)} m/s · 降雨 ${w.rainRateMmPerHr.toFixed(0)} mm/h · 氣壓 ${w.pressureHpa.toFixed(0)} hPa）</div>
              <span data-t0-lockout="${String(t0Locked)}" style="padding:2px 8px;border-radius:99px;font-size:10.5px;font-weight:800;background:${t0Locked ? "#b91c1c" : "#0f766e"};color:${t0Locked ? "#fef08a" : "#d1fae5"};">${t0Locked ? "T0 機車風力 > 7級安全鎖定" : "T0 機車可出勤"}</span>
            </div>
            <div style="height:6px;border-radius:99px;background:rgba(255,255,255,0.12);overflow:hidden;margin-bottom:5px;">
              <div style="height:100%;width:${pctGauge}%;background:linear-gradient(90deg,#f59e0b,#ef4444);"></div>
            </div>
            <div data-m9-corridor-chips="true" style="display:flex;flex-wrap:wrap;gap:5px;font-size:9.5px;">
              ${keyEdges.map((e) => `<span data-corridor-id="${e.spec.id}" style="padding:1px 6px;border-radius:5px;border:1px solid;${chipColor(e.status)}">${chipLabel(e.spec.id, e.spec.highway)} ${CORRIDOR_CONTROL_LABELS_ZH[e.status]}</span>`).join("")}
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;max-height:228px;overflow-y:auto;">
            ${EMERGENCY_RELIEF_WAVES.map((rw) => {
              const q = quoteReliefDispatchPay({ waveId: rw.waveId, vehicleClass: rw.allowedVehicleClasses.includes("T2B") ? "T2B" : rw.allowedVehicleClasses[0] ?? "T1", beaufort: w.gustBeaufort, detourExtraKm: 0 });
              const eligT0 = evaluateReliefEligibility(rw.waveId, "T0", w);
              const lockTag = !eligT0.eligible && rw.allowedVehicleClasses.includes("T0")
                ? `<span style="color:#fca5a5;font-size:9px;">🔒 T0鎖定</span>`
                : `<span style="color:#a7f3d0;font-size:9px;">${rw.allowedVehicleClasses.join("/")}</span>`;
              return `<button data-m5-act="m9wave" data-wave="${rw.waveId}" type="button" style="text-align:left;cursor:pointer;padding:6px 9px;border-radius:8px;border:1px solid rgba(251,146,60,0.42);background:rgba(28,16,18,0.80);color:#f8fafc;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;">
                  <b style="font-size:11px;color:#fdba74;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${rw.titleZh}</b>
                  ${lockTag}
                </div>
                <div style="display:flex;justify-content:space-between;font-size:9.5px;color:#cbd5e1;margin-top:2px;">
                  <span>${rw.sponsorBrand} · ${rw.originHubZh}→${rw.destinationHubZh} · ${rw.nominalDistanceKm} km</span>
                  <b style="color:#6fe6bc;">NT$ ${fmtNtd(q.totalQuotedPayTwd)}</b>
                </div>
              </button>`;
            }).join("")}
          </div>
        `;
      } else if (this.activeTab === "southlink") {
        const daily = generateDailyDispatchChallenge(this.m11DailyDateIso);
        const hBtn = (pid: M11GamepadProfileId, label: string) =>
          `<button data-m5-act="m11hprof" data-hprof="${pid}" type="button" style="cursor:pointer;padding:3px 8px;border-radius:6px;border:1px solid ${this.m11HapticsProfile === pid ? "#4ad3a4" : "rgba(255,255,255,0.18)"};background:${this.m11HapticsProfile === pid ? "rgba(15,118,110,0.62)" : "rgba(15,23,42,0.55)"};color:#f8fafc;font-size:9.5px;font-weight:700;white-space:nowrap;">${label}</button>`;
        bodyHtml = `
          <div style="display:grid;grid-template-columns:1.22fr 1fr;gap:10px;align-items:stretch;">
            <div style="display:grid;grid-template-columns:1fr;gap:6px;">
              ${SOUTH_LINK_DISPATCH_WAVES.map(
                (w) => `<button data-m5-act="m11wave" data-wave="${w.waveId}" type="button" style="text-align:left;cursor:pointer;padding:7px 10px;border-radius:9px;border:1px solid rgba(74,211,164,0.45);background:rgba(12,30,44,0.82);color:#f8fafc;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                    <b style="font-size:11px;color:#6fe6bc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${w.titleZh}</b>
                    <span style="background:#0f766e;color:#ecfdf5;padding:1px 6px;border-radius:4px;font-size:9px;white-space:nowrap;">${w.allowedTiers.join("/")}${w.coldChainConstraint ? " 雙溫" : w.tunnelConstraint ? " 4617m" : ""}</span>
                  </div>
                  <div style="font-size:9.5px;color:#cbd5e1;margin-top:2px;">${w.dispatchLabelZh}</div>
                  <div style="display:flex;justify-content:space-between;font-size:9.5px;color:#fde68a;margin-top:2px;">
                    <span>${w.tunnelConstraint ? "草埔速限70 · 請開頭燈" : w.coldChainConstraint ? "220V岸電待機 · 雙溫冷鏈" : "台9線南迴海岸線"}</span>
                    <b>NT$ ${fmtNtd(w.basePayoutNtd)}</b>
                  </div>
                </button>`,
              ).join("")}
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <div data-m11-daily-card="true" style="padding:9px 11px;border-radius:10px;background:rgba(30,27,75,0.68);border:1px solid rgba(251,191,36,0.58);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                  <b style="font-size:11.5px;color:#fde68a;">📅 每日限時派車挑戰</b>
                  <span style="font-size:9px;padding:1px 6px;border-radius:4px;background:rgba(251,191,36,0.22);color:#fef08a;font-family:monospace;">${daily.dateIso} · #${daily.seedHex.toUpperCase()}</span>
                </div>
                <div style="font-size:11px;font-weight:700;color:#ffffff;">${daily.corridorNameZh}</div>
                <div style="font-size:9.5px;color:#cbd5e1;margin-top:3px;">${daily.dispatchLabelZh}</div>
                <div style="display:flex;justify-content:space-between;font-size:9.5px;color:#7dd3fc;margin-top:5px;">
                  <span>車型 ${daily.assignedTier} · 金牌 ≤${Math.round(daily.parThresholds.goldSeconds / 60)}分</span>
                  <b style="color:#6fe6bc;">金牌 +NT$ ${fmtNtd(daily.rewardsNtd.goldBonusNtd)}</b>
                </div>
                <button data-m5-act="m11daily" type="button" style="margin-top:7px;width:100%;cursor:pointer;padding:5px 0;border:none;border-radius:7px;background:#d97706;color:#fff;font-size:10.5px;font-weight:800;">挑戰今日種子 #${daily.seedHex.toUpperCase()} →</button>
              </div>
              <div data-m11-haptics-card="true" style="padding:9px 11px;border-radius:10px;background:rgba(15,23,42,0.78);border:1px solid rgba(56,189,248,0.48);display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <b style="font-size:11px;color:#7dd3fc;">🎮 雙頻震動與自適應扳機</b>
                  <button data-m5-act="m11htoggle" type="button" style="cursor:pointer;border:none;border-radius:4px;padding:2px 7px;background:${this.m11HapticsEnabled ? "#0f766e" : "#7f1d1d"};color:#fff;font-size:9px;font-weight:700;">${this.m11HapticsEnabled ? "啟用中" : "已關閉"}</button>
                </div>
                <div style="display:flex;gap:5px;">
                  ${hBtn("dualsense", "PS5 DualSense")}
                  ${hBtn("xbox_standard", "Xbox 雙馬達")}
                </div>
                <div style="font-size:9.5px;color:#cbd5e1;display:flex;justify-content:space-between;">
                  <span>狀態：<b style="color:#6fe6bc;">${this.m11HapticsReasonZh}</b></span>
                  <span>強度 ${Math.round(this.m11HapticsIntensity01 * 100)}%</span>
                </div>
              </div>
            </div>
          </div>
        `;
      } else if (this.activeTab === "south_audio") {
        const sWaves = listSouthernMissionWaves();
        const PRESET_ZH: Readonly<Record<AudioPresetId, string>> = {
          balanced_cab: "均衡座艙",
          night_quiet: "夜間靜音",
          open_window: "開窗巡航",
          broadcast_clean: "實況清晰",
        };
        const BUS_ZH: Readonly<Record<AudioBusId, string>> = {
          master: "主音量",
          engine: "引擎動力",
          weather: "風雨聲場",
          reefer: "冷鏈壓縮",
          foley: "配送擬音",
          ui: "PDA 提示",
          ambience: "海岸環境",
        };
        const presetBtns = AUDIO_PRESET_IDS.map((pid) => {
          const active = this.m10AudioSettings.preset === pid;
          return `<button data-m5-act="m10preset" data-preset="${pid}" type="button" style="cursor:pointer;padding:3px 8px;border-radius:6px;border:1px solid ${active ? "#38bdf8" : "rgba(255,255,255,0.18)"};background:${active ? "rgba(2,132,199,0.52)" : "rgba(15,23,42,0.55)"};color:#f8fafc;font-size:9.5px;font-weight:700;white-space:nowrap;">${PRESET_ZH[pid]}</button>`;
        }).join("");
        const busRows = AUDIO_BUS_IDS.map((bid) => {
          const vol = this.m10AudioSettings.busVolumes[bid];
          const muted = bid === "master" ? this.m10AudioSettings.masterMuted : this.m10AudioSettings.busMuted[bid];
          const meterPct = muted ? 0 : Math.min(100, Math.round(Math.max(vol * 0.65, this.m10BusLevels[bid] ?? 0) * 100));
          const act = bid === "master" ? "m10masterMute" : "m10busMute";
          return `<div style="display:grid;grid-template-columns:56px 1fr 44px 36px 28px;align-items:center;gap:6px;font-size:9.5px;">
            <span style="color:#e2e8f0;font-weight:700;white-space:nowrap;">${BUS_ZH[bid]}</span>
            <input data-m10-bus="${bid}" type="range" min="0" max="1" step="0.01" value="${vol.toFixed(2)}" style="width:100%;height:12px;cursor:pointer;" />
            <div style="height:6px;border-radius:99px;background:rgba(255,255,255,0.12);overflow:hidden;">
              <div data-m10-meter="${bid}" style="height:100%;width:${meterPct}%;background:linear-gradient(90deg,#10b981,#38bdf8);"></div>
            </div>
            <span data-m10-bus-val="${bid}" style="color:#7dd3fc;text-align:right;font-variant-numeric:tabular-nums;">${Math.round(vol * 100)}%</span>
            <button data-m5-act="${act}" data-bus="${bid}" type="button" style="cursor:pointer;border:none;border-radius:4px;padding:1px 0;background:${muted ? "#b91c1c" : "rgba(51,65,85,0.9)"};color:#fff;font-size:9px;">${muted ? "靜" : "開"}</button>
          </div>`;
        }).join("");
        bodyHtml = `
          <div style="display:grid;grid-template-columns:1.18fr 1fr;gap:10px;align-items:stretch;">
            <div style="display:grid;grid-template-columns:1fr;gap:6px;">
              ${sWaves
                .map(
                  (sw) => `<button data-m5-act="m10wave" data-wave="${sw.waveId}" type="button" style="text-align:left;cursor:pointer;padding:7px 10px;border-radius:9px;border:1px solid rgba(56,189,248,0.45);background:rgba(12,30,44,0.82);color:#f8fafc;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                      <b style="font-size:11px;color:#7dd3fc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${sw.titleZh}</b>
                      <span style="background:#0f766e;color:#ecfdf5;padding:1px 6px;border-radius:4px;font-size:9px;white-space:nowrap;">${sw.primaryTier}${sw.dualZoneReefer ? " 雙溫" : ""}</span>
                    </div>
                    <div style="font-size:9.5px;color:#cbd5e1;margin-top:2px;">${sw.consignorCarrierLabel}</div>
                    <div style="display:flex;justify-content:space-between;font-size:9.5px;color:#6fe6bc;margin-top:2px;">
                      <span>${sw.cargoSummaryZh}</span>
                      <b>NT$ ${fmtNtd(sw.basePayoutNtd)} (+隔音 ${fmtNtd(sw.maxAcousticBonusNtd)})</b>
                    </div>
                  </button>`,
                )
                .join("")}
            </div>
            <div data-m10-mixer="true" style="padding:8px 11px;border-radius:10px;background:rgba(15,23,42,0.72);border:1px solid rgba(74,211,164,0.45);display:flex;flex-direction:column;justify-content:space-between;gap:6px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <b style="font-size:11px;color:#6fe6bc;">🔊 7-Bus 程序化音效混音台</b>
                <span style="font-size:9px;color:#94a3b8;">0 音檔 · WebAudio DSP</span>
              </div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;">${presetBtns}</div>
              <div style="display:flex;flex-direction:column;gap:5px;">${busRows}</div>
              <div style="font-size:9px;color:#94a3b8;border-top:1px solid rgba(255,255,255,0.10);padding-top:4px;display:flex;justify-content:space-between;">
                <span>1P 隔音 1350Hz · 步行開放 18000Hz</span>
                <span style="color:#a7f3d0;">≤16 Voices</span>
              </div>
            </div>
          </div>
        `;
      } else {
        const ctrl = normalizeControlsSettings(this.lastPayloadV2?.controlsSettings);
        const profBtn = (id: GamepadProfileId, label: string, prompt: string) =>
          `<button data-m5-act="profile" data-profile="${id}" type="button" style="cursor:pointer;flex:1;padding:8px;border-radius:9px;border:1px solid ${this.lastProfile === id ? "#4ad3a4" : "rgba(255,255,255,0.16)"};background:${this.lastProfile === id ? "rgba(15,118,110,0.45)" : "rgba(255,255,255,0.05)"};color:#f8fafc;font-size:11.5px;">
            <b>${label}</b><div style="color:#6fe6bc;font-size:12px;margin-top:2px;">${prompt}</div>
          </button>`;
        bodyHtml = `
          <div style="display:flex;gap:8px;margin-bottom:9px;">
            ${profBtn("dualsense", "PS5 DualSense / DS4", "R3 1P/3P")}
            ${profBtn("xbox_standard", "Xbox / XInput", "RS 1P/3P")}
            ${profBtn("generic", "鍵盤 / 滑鼠", "V 1P/3P")}
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:9px;background:rgba(255,255,255,0.05);border-radius:9px;padding:8px 10px;font-size:11px;color:#cbd5e1;">
            <label>轉向死區 <b style="color:#6fe6bc;">${ctrl.steeringDeadzone.toFixed(2)}</b><input data-m6-ctrl="steeringDeadzone" type="range" min="0.02" max="0.25" step="0.01" value="${ctrl.steeringDeadzone}" style="width:100%;" /></label>
            <label>震動強度 <b style="color:#6fe6bc;">${Math.round(ctrl.vibrationStrength * 100)}%</b><input data-m6-ctrl="vibrationStrength" type="range" min="0" max="1" step="0.05" value="${ctrl.vibrationStrength}" style="width:100%;" /></label>
            <label>駕駛艙 FOV <b style="color:#fde68a;">${ctrl.cockpitFovDeg}°</b><input data-m6-ctrl="cockpitFovDeg" type="range" min="58" max="75" step="1" value="${ctrl.cockpitFovDeg}" style="width:100%;" /></label>
          </div>
          <div style="background:rgba(255,255,255,0.05);border-radius:9px;padding:7px 11px;font-size:11px;color:#cbd5e1;line-height:1.5;">
            目前視角切換提示：<b style="color:#6fe6bc;">${camPrompt}</b> ｜ <b>WASD / LT·RT</b> 駕駛 ｜ <b>F</b> 上下車 ｜ <b>E</b> 掃描 / 門鎖 ｜ <b>雙黃燈</b> 臨停合規
          </div>
        `;
      }

      const noticeBanner = this.corruptNoticeText
        ? `<div style="margin-bottom:10px;padding:6px 10px;border-radius:8px;background:rgba(146,64,14,0.85);border:1px solid #fbbf24;color:#fef3c7;font-size:11.5px;">${this.corruptNoticeText}</div>`
        : "";

      this.lobbyEl.innerHTML = `
        <div style="width:min(1040px,96vw);background:rgba(12,22,28,0.94);border:2px solid rgba(74,211,164,0.65);border-radius:18px;padding:18px 22px;box-shadow:0 24px 64px rgba(0,0,0,0.62);">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;border-bottom:1px solid rgba(255,255,255,0.14);padding-bottom:14px;margin-bottom:14px;">
            <div>
              <div style="font-size:11px;letter-spacing:1.2px;color:#6fe6bc;font-weight:700;">TAIWAN COURIER SIMULATOR · 東台灣花東越嶺 ${APP_VERSION_LABEL}</div>
              <h1 style="margin:3px 0 4px;font-size:24px;font-weight:800;color:#ffffff;">台灣宅配模擬器 · 派單大廳</h1>
              <div style="font-size:11.5px;color:#cbd5e1;">7 座真實花東營業所連線 · 累計里程 <b style="color:#fde68a;">${formatOdometerBaselineLabel(p.odometerKm).replace(" (含車隊移交里程)", "")}</b><span style="color:#94a3b8;font-size:10.5px;">（含車隊移交里程）</span> · 已解鎖 <b style="color:#a7f3d0;">${p.unlockedVehicleTiers.length}/4 車型</b>（${unlockedStr}）</div>
            </div>
            <div style="text-align:right;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:8px 12px;">
              <div style="font-size:10px;color:#94a3b8;">職涯錢包</div>
              <div style="font-size:19px;font-weight:800;color:#6fe6bc;">NT$ ${fmtNtd(p.walletNtd)}</div>
              <div style="font-size:10px;color:#cbd5e1;">完成班次 ${p.completedShiftCount} 次</div>
            </div>
          </div>
          ${noticeBanner}
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">
            <div style="display:flex;gap:3px;flex-wrap:nowrap;overflow:hidden;">
              ${tabBtn("hubs", "7座營業所")}
              ${tabBtn("southlink", "南迴＆每日")}
              ${tabBtn("south_audio", "台東＆音效")}
              ${tabBtn("typhoon", "颱風救災")}
              ${tabBtn("nightshift", "夜間冷鏈")}
              ${tabBtn("planner", "跨山規劃")}
              ${tabBtn("landmarks", "地標巡航")}
              ${tabBtn("controls", "控制手把")}
              ${tabBtn("workshop", "保養升級")}
            </div>
            <button data-m5-act="continue" type="button" style="cursor:pointer;white-space:nowrap;flex-shrink:0;padding:8px 16px;border:none;border-radius:10px;background:#10b981;color:#052e22;font-size:12.5px;font-weight:800;box-shadow:0 4px 16px rgba(16,185,129,0.4);">繼續職涯 / 開始班次 →</button>
          </div>
          ${bodyHtml}
          <div style="margin-top:12px;padding-top:9px;border-top:1px solid rgba(255,255,255,0.10);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;font-size:10.5px;color:#94a3b8;">
            <span style="color:#cbd5e1;">DualSense: <b style="color:#6fe6bc;">✕確認 ○返回 R3 1P/3P</b> ｜ Xbox: <b style="color:#6fe6bc;">A確認 B返回 RS 1P/3P</b> ｜ 鍵盤: <b style="color:#6fe6bc;">Enter / V 1P/3P</b></span>
            <span>tts.courier.career.v5 · FNV-1a (相容 v1..v4)</span>
          </div>
        </div>
      `;
    }

    // Render Career / Save Drawer
    if (this.drawerEl.style.display === "block" && p) {
      this.drawerEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <b style="color:#6fe6bc;font-size:13px;">職涯與存檔管理</b>
          <button data-m5d-act="close" type="button" style="cursor:pointer;border:none;background:#334155;color:#fff;border-radius:5px;padding:2px 8px;font-size:11px;">關閉</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr auto;row-gap:3px;font-size:11.5px;margin-bottom:8px;color:#cbd5e1;">
          <span>累計里程 ODO</span><b style="color:#fde68a;">${p.odometerKm.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km</b>
          <span>職涯錢包</span><b style="color:#6fe6bc;">NT$ ${fmtNtd(p.walletNtd)}</b>
          <span>完成班次</span><b>${p.completedShiftCount} 次</b>
          <span>存檔鍵值</span><b style="font-size:10.5px;">${CAREER_V2_STORAGE_KEY}</b>
        </div>
        <textarea placeholder="匯出或貼上存檔 JSON..." style="width:100%;height:74px;box-sizing:border-box;border-radius:7px;border:1px solid rgba(255,255,255,0.18);background:rgba(8,14,18,0.85);color:#e2e8f0;font-size:10.5px;padding:5px;margin-bottom:7px;font-family:monospace;"></textarea>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-bottom:6px;">
          <button data-m5d-act="export" type="button" style="cursor:pointer;padding:5px;border:none;border-radius:6px;background:#0284c7;color:#fff;font-size:11px;font-weight:700;">匯出 JSON</button>
          <button data-m5d-act="import" type="button" style="cursor:pointer;padding:5px;border:none;border-radius:6px;background:#0f766e;color:#fff;font-size:11px;font-weight:700;">匯入 JSON</button>
          <button data-m5d-act="reset" type="button" style="cursor:pointer;padding:5px;border:none;border-radius:6px;background:#b91c1c;color:#fff;font-size:11px;font-weight:700;">重設存檔</button>
        </div>
        <button data-m5d-act="replayOnboard" type="button" style="width:100%;cursor:pointer;padding:5px;border:1px solid rgba(111,230,188,0.4);border-radius:6px;background:rgba(15,118,110,0.22);color:#a7f3d0;font-size:11px;font-weight:600;">重看新手教學（5 步驟）</button>
      `;
    }

    // Render Non-Blocking 5-Step Onboarding Coach Pill
    if (!this.lobbyVisible && !modalOpen && ob && !ob.isSkipped && !ob.isCompleted) {
      const pill = ob.coachPill;
      const cleanTitle = pill.titleZh.replace(/^步驟\s*\d+\/\d+\s*[：:]\s*/, "");
      this.onboardingEl.style.display = "block";
      this.onboardingEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:3px;">
          <b style="color:#6fe6bc;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">新手引導 ${pill.stepNumber}/${pill.totalSteps} · ${cleanTitle}</b>
          <button data-m5o-act="skip" type="button" style="cursor:pointer;border:none;background:rgba(255,255,255,0.14);color:#e2e8f0;border-radius:4px;padding:2px 7px;font-size:10px;white-space:nowrap;flex-shrink:0;">略過</button>
        </div>
        <div style="font-size:10.5px;color:#e2e8f0;line-height:1.45;">${pill.hintZh}</div>
        <div style="margin-top:4px;display:flex;justify-content:space-between;align-items:center;font-size:10px;color:#94a3b8;">
          <span>視角：<b style="color:#fde68a;">${pill.cameraPrompt}</b></span>
          <span>${pill.primaryActionPromptZh}</span>
        </div>
      `;
    } else {
      this.onboardingEl.style.display = "none";
    }
  }

  dispose(): void {
    for (const [el, prevDisplay] of this.hiddenLegacyOverlays.entries()) {
      el.style.display = prevDisplay;
    }
    this.hiddenLegacyOverlays.clear();
    this.lobbyEl.remove();
    this.drawerBtnEl.remove();
    this.drawerEl.remove();
    this.onboardingEl.remove();
    this.noticeEl.remove();
  }
}
