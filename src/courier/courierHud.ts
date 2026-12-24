/**
 * Taiwan B2C Courier M2 Diegetic HUD Overlay:
 * - Collapsible top-left multi-stop GPS route manifest (supports M1 + 4 M2 missions)
 * - Live `CurbParkingJudge`, `玉長隧道`, `雙11` overflow & `馬太鞍` detour banner strip
 * - Compact bottom-center driving mini-HUD pill (tier badge, `km/h`, gear, blinkers,
 *   dual-zone reefer `-18.0°C | +3.5°C` or cold-box `°C`, tail-lift / roll-cage / crosswind alerts)
 * - Contextual `[E]` / `[F]` prompt card (strictly hidden whenever modal is open)
 * - Corner `PDAHud` w/ Fleet Tier Switcher (`機車` / `廂車` / `3.5t` / `冷鏈`),
 *   0.3 s barcode scan bar, dry-zone photo proof, COD pouch & overflow fallback hint
 * - Readable Shift Settlement Sheet (`班次結算單`) over dimmed backdrop scrim
 */

import type { CurbParkingHudAlert } from "./curbParkingJudge.ts";
import type { FleetVehicleTier } from "./m2/index.ts";
import { resolveCockpitHudVisibility } from "./m7/index.ts";
import type { ResolvedInteractionPrompt } from "./onFootStateMachine.ts";
import type {
  CodWaistPouchState,
  DeliveryStop,
  ShiftSettlementSummary,
  TwDenomination,
} from "./parcelSystem.ts";

export interface CourierHudStopRow {
  readonly stopId: string;
  readonly townZh: string;
  readonly nameZh: string;
}

export interface CourierHudSettlementOverride {
  readonly titleZh: string;
  readonly subtitleZh: string;
  readonly starsAvg: number;
  readonly lines: readonly { readonly labelZh: string; readonly valueZh: string; readonly color?: string }[];
  readonly netPayoutNtd: number;
  readonly doubleEntry?: {
    readonly grossNtd: number;
    readonly totalDeductionsNtd: number;
    readonly netNtd: number;
    readonly discrepancyNtd: number;
  };
  readonly footerSchemaLabel?: string;
  readonly footerShiftCount?: number;
  readonly footerWalletNtd?: number;
  readonly footerUnlockedCount?: number;
}

export interface CourierHudSnapshot {
  readonly activeStopIndex: number;
  readonly completedStopIds: readonly string[];
  readonly stops: readonly (DeliveryStop | CourierHudStopRow)[];
  readonly parkingAlerts: readonly CurbParkingHudAlert[];
  readonly hazardFlashersOn: boolean;
  readonly leftBlinkOn: boolean;
  readonly rightBlinkOn: boolean;
  readonly blinkerFlashOn: boolean;
  readonly speedKmh: number;
  readonly phase: "in_cab" | "exiting_cab" | "on_foot" | "entering_cab";
  readonly staminaPct: number;
  readonly carryLabelZh: string;
  readonly pdaVisible: boolean;
  readonly pdaRaised: boolean;
  readonly pdaScanProgress01: number;
  readonly pdaStatusZh: string;
  readonly codVisible: boolean;
  readonly codDueNtd: number;
  readonly codPouch: CodWaistPouchState;
  readonly photoProofVerified: boolean;
  readonly primaryPromptE: ResolvedInteractionPrompt | null;
  readonly cabPromptF: ResolvedInteractionPrompt | null;
  readonly vanDoorsOpen: {
    readonly right: number;
    readonly left: number;
    readonly rear: number;
  };
  readonly coldBoxTempC: number;
  readonly hasInsulatedColdTote?: boolean;
  readonly activeFleetTier: FleetVehicleTier;
  readonly reeferFrozenTempC: number;
  readonly reeferChilledTempC: number;
  readonly tailLiftStateLabelZh: string;
  readonly throttleLockedByTailLift: boolean;
  readonly rollCageHazardZh: string | null;
  readonly scooterWindAlertZh: string | null;
  readonly overflowPromptZh: string | null;
  readonly detourBannerZh: string | null;
  readonly tunnelBannerZh: string | null;
  readonly missionTitleZh: string;
  readonly trolleyDeployed: boolean;
  readonly brandLabelZh: string;
  readonly consignorLabelZh?: string | null;
  readonly gearLabel: string;
  readonly settlement: ShiftSettlementSummary | null;
  readonly settlementOverride: CourierHudSettlementOverride | null;
  readonly activeDepotIdsCount: number;
  readonly manifestCollapsed: boolean;
  /** M12.6: gate top-right F3 debug telemetry pills unless ?debug=1 or F3 active. */
  readonly debugPillsVisible?: boolean;
  readonly careerCrosswindBannerZh?: string | null;
  readonly careerWorkflowCardZh?: string | null;
  readonly careerContractBoard?: {
    readonly titleZh: string;
    readonly subtitleZh: string;
    readonly preTripZh: string;
    readonly bankrollZh: string;
    readonly contracts: readonly {
      readonly titleZh: string;
      readonly metaZh: string;
      readonly payZh: string;
      readonly badgeZh: string;
    }[];
  } | null;
  readonly gamepadGlyphs?: {
    readonly profileId: string;
    readonly confirm: string;
    readonly cancel: string;
    readonly doorsLift: string;
    readonly enterExit: string;
    readonly brake: string;
    readonly throttle: string;
    readonly toggleCamera: string;
    readonly headlights: string;
    readonly wipers: string;
  } | null;
  readonly cameraPerspectiveLabel?: "1P" | "3P";
  readonly wiperModeLabel?: string;
  readonly navGuidance?: {
    readonly highwayZh: string;
    readonly nextManeuverDistanceM: number;
    readonly distanceRemainingM: number;
    readonly instructionZh: string;
    readonly etaSeconds: number;
    readonly isOffRoute: boolean;
    readonly lateralDeviationM: number;
    readonly tunnelRuleBannerZh: string | null;
  } | null;
  readonly careerPersistenceSummary?: {
    readonly odometerKm: number;
    readonly walletNtd: number;
    readonly completedShiftCount: number;
    readonly unlockedCount: number;
    readonly storageKey: string;
    readonly autoSaved: boolean;
  } | null;
  readonly cargoIntegrityPct?: number | null;
  readonly b2cExceptionLabelZh?: string | null;
  readonly speedcamBannerZh?: string | null;
  readonly roadworkBannerZh?: string | null;
  readonly mountainTelemetry?: {
    readonly corridorLabelZh: string;
    readonly gradePct: number;
    readonly brakeTempC: number;
    readonly engineBrakeGear: "D" | "D2" | "D1" | "L";
    readonly gearLabel: string;
    readonly gearNumber: number;
    readonly isParked: boolean;
    readonly isPitStop: boolean;
    readonly thermalAlertLevel: "NOMINAL" | "WARNING" | "FADE";
    readonly fuelPct: number;
    readonly tunnelBadgeZh?: string | null;
  } | null;
  readonly coldChainPill?: {
    readonly dualZoneTempText: string;
    readonly reeferMode: "eco_auto" | "continuous_max" | "defrost" | "standby_off";
    readonly worstStage: "nominal" | "warn" | "critical" | "spoiled";
    readonly compressorFuelText: string;
    readonly doorOpenSec: number;
    readonly timerBand: "green" | "amber" | "critical";
    readonly anyDoorOpen: boolean;
    readonly doorAlarmActive: boolean;
    readonly pvcCurtainFitted: boolean;
    readonly chilledTempC: number;
    readonly frozenTempC: number;
  } | null;
  readonly typhoonPill?: {
    readonly alertLabelZh: string;
    readonly phaseLabelZh: string;
    readonly gustBeaufort: number;
    readonly gustWindMs: number;
    readonly rainRateMmPerHr: number;
    readonly crosswindForceN: number;
    readonly portalShearSpike: boolean;
    readonly hydroplaneActive: boolean;
    readonly lateralMu: number;
    readonly waterFilmDepthMm: number;
    readonly detourBannerZh: string | null;
    readonly t0Locked: boolean;
    readonly gateCountdownSec?: number | null;
    readonly slaGraceSec?: number | null;
  } | null;
  /** M10.2 Compact Acoustic Telemetry Pill (`#courierAudioPill`). */
  readonly audioPill?: {
    readonly cabDba: number;
    readonly lowpassCutoffHz: number;
    readonly activeCueLabelZh: string | null;
    readonly masterMuted: boolean;
    readonly activeVoiceCount: number;
  } | null;
  /** M11.2 Compact Gamepad Haptics Telemetry Pill (`#courierHapticsPill`). */
  readonly hapticsPill?: {
    readonly activeHapticReasonZh: string;
    readonly strongMagnitude: number;
    readonly weakMagnitude: number;
    readonly profileId: "dualsense" | "xbox_standard";
    readonly isSilent: boolean;
    readonly rumbleEvents: number;
  } | null;
  /** M11.2 Hide gameplay HUD overlays cleanly while Photo Mode / 90s Replay is active. */
  readonly photoReplayActive?: boolean;
}

export interface CourierHudCallbacks {
  readonly onToggleHazard: () => void;
  readonly onToggleDoor: (door: "curbside_right_sliding" | "street_left_sliding" | "rear_tailgate") => void;
  readonly onToggleTrolley: () => void;
  readonly onTogglePda: () => void;
  readonly onScanPda: () => void;
  readonly onCodGiveChange: (denom: TwDenomination) => void;
  readonly onCloseSettlement: () => void;
  readonly onSelectStop: (idx: number) => void;
  readonly onToggleManifestCollapsed: () => void;
  readonly onSelectFleetTier: (tier: FleetVehicleTier) => void;
  readonly onToggleAudioMute?: () => void;
}

const NT_FMT = new Intl.NumberFormat("zh-TW");
const fmtNtd = (val: number): string => NT_FMT.format(Math.round(val));

const TIER_SHORT_ZH: Readonly<Record<FleetVehicleTier, string>> = {
  TIER_0_SCOOTER_125: "T0 機車",
  TIER_1_COMPACT_VAN: "T1 廂車",
  TIER_2A_BOX_3T5: "T2A 3.5t",
  TIER_2B_REEFER_DUAL: "T2B 雙溫",
};

export class CourierHud {
  private readonly root: HTMLDivElement;
  private readonly manifestEl: HTMLDivElement;
  private readonly parkingBannerEl: HTMLDivElement;
  private readonly navPillEl: HTMLDivElement;
  private readonly mountainPillEl: HTMLDivElement;
  private readonly coldChainPillEl: HTMLDivElement;
  private readonly typhoonPillEl: HTMLDivElement;
  private readonly audioPillEl: HTMLDivElement;
  private readonly hapticsPillEl: HTMLDivElement;
  private readonly drivingPillEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly pdaEl: HTMLDivElement;
  private readonly contractBoardEl: HTMLDivElement;
  private readonly modalScrimEl: HTMLDivElement;
  private readonly settlementEl: HTMLDivElement;
  private readonly callbacks: CourierHudCallbacks;
  private visible = true;
  private lastSettlementShown = false;

  constructor(callbacks: CourierHudCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement("div");
    this.root.id = "courierHudRoot";
    this.root.style.cssText =
      "position:fixed;inset:0;pointer-events:none;z-index:42;font-family:'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif;color:#f5f7fa;";

    this.manifestEl = document.createElement("div");
    this.manifestEl.id = "courierManifest";
    this.manifestEl.style.cssText =
      "position:fixed;top:14px;left:14px;width:332px;max-height:380px;overflow:hidden;" +
      "background:rgba(16,24,28,0.86);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.16);" +
      "border-radius:10px;padding:9px 11px;pointer-events:auto;box-shadow:0 8px 24px rgba(0,0,0,0.35);font-size:12px;";
    this.root.appendChild(this.manifestEl);

    this.parkingBannerEl = document.createElement("div");
    this.parkingBannerEl.id = "courierParkingBanner";
    this.parkingBannerEl.style.cssText =
      "position:fixed;top:14px;left:50%;transform:translateX(-50%);display:none;" +
      "padding:8px 18px;border-radius:999px;font-weight:700;font-size:13.5px;letter-spacing:0.3px;" +
      "box-shadow:0 6px 20px rgba(0,0,0,0.45);border:2px solid rgba(255,255,255,0.35);white-space:nowrap;";
    this.root.appendChild(this.parkingBannerEl);

    this.navPillEl = document.createElement("div");
    this.navPillEl.id = "courierNavPill";
    this.navPillEl.style.cssText =
      "position:fixed;top:56px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:8px;" +
      "padding:5px 14px;border-radius:999px;background:rgba(12,24,34,0.88);backdrop-filter:blur(8px);" +
      "border:1.5px solid rgba(74,211,164,0.52);color:#e2e8f0;font-size:12px;font-weight:600;" +
      "box-shadow:0 4px 16px rgba(0,0,0,0.38);white-space:nowrap;z-index:43;";
    this.root.appendChild(this.navPillEl);

    this.mountainPillEl = document.createElement("div");
    this.mountainPillEl.id = "courierMountainTelemetry";
    this.mountainPillEl.style.cssText =
      "position:fixed;top:92px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:10px;" +
      "padding:4px 14px;border-radius:999px;background:rgba(15,23,42,0.90);backdrop-filter:blur(8px);" +
      "border:1.5px solid rgba(251,191,36,0.58);color:#f8fafc;font-size:11.5px;font-weight:700;" +
      "box-shadow:0 4px 16px rgba(0,0,0,0.40);white-space:nowrap;z-index:43;";
    this.root.appendChild(this.mountainPillEl);

    this.coldChainPillEl = document.createElement("div");
    this.coldChainPillEl.id = "courierColdChainPill";
    this.coldChainPillEl.style.cssText =
      "position:fixed;top:126px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:10px;" +
      "padding:4px 14px;border-radius:999px;background:rgba(6,24,42,0.92);backdrop-filter:blur(8px);" +
      "border:1.5px solid rgba(56,189,248,0.65);color:#e0f2fe;font-size:11.5px;font-weight:700;" +
      "box-shadow:0 4px 16px rgba(0,0,0,0.44);white-space:nowrap;z-index:43;";
    this.root.appendChild(this.coldChainPillEl);

    this.typhoonPillEl = document.createElement("div");
    this.typhoonPillEl.id = "courierTyphoonPill";
    this.typhoonPillEl.style.cssText =
      "position:fixed;top:92px;left:50%;transform:translateX(-50%);display:none;align-items:center;gap:9px;" +
      "padding:4px 13px;border-radius:999px;background:rgba(36,14,14,0.92);backdrop-filter:blur(8px);" +
      "border:1.5px solid rgba(251,146,60,0.78);color:#ffedd5;font-size:11px;font-weight:700;" +
      "box-shadow:0 4px 16px rgba(0,0,0,0.48);white-space:nowrap;z-index:43;";
    this.root.appendChild(this.typhoonPillEl);

    // M10.2 Compact Acoustic Telemetry Pill tucked cleanly below top-right Career Drawer pill
    this.audioPillEl = document.createElement("div");
    this.audioPillEl.id = "courierAudioPill";
    this.audioPillEl.style.cssText =
      "position:fixed;top:52px;right:14px;display:none;align-items:center;gap:7px;pointer-events:auto;" +
      "padding:3px 10px;border-radius:999px;background:rgba(12,24,34,0.90);backdrop-filter:blur(8px);" +
      "border:1.5px solid rgba(56,189,248,0.58);color:#e0f2fe;font-size:10.5px;font-weight:700;" +
      "box-shadow:0 4px 14px rgba(0,0,0,0.42);white-space:nowrap;z-index:43;";
    this.root.appendChild(this.audioPillEl);

    // M11.2 Compact Gamepad Haptics Telemetry Pill tucked cleanly below #courierAudioPill
    this.hapticsPillEl = document.createElement("div");
    this.hapticsPillEl.id = "courierHapticsPill";
    this.hapticsPillEl.style.cssText =
      "position:fixed;top:79px;right:14px;display:none;align-items:center;gap:6px;pointer-events:none;" +
      "padding:2px 9px;border-radius:999px;background:rgba(15,23,42,0.88);backdrop-filter:blur(8px);" +
      "border:1px solid rgba(111,230,188,0.50);color:#e2e8f0;font-size:9.5px;font-weight:700;" +
      "box-shadow:0 4px 12px rgba(0,0,0,0.40);white-space:nowrap;z-index:43;";
    this.root.appendChild(this.hapticsPillEl);

    this.drivingPillEl = document.createElement("div");
    this.drivingPillEl.id = "courierDrivingPill";
    this.drivingPillEl.style.cssText =
      "position:fixed;bottom:6px;left:50%;transform:translateX(-50%);display:none;" +
      "align-items:center;gap:10px;padding:3px 12px;border-radius:999px;" +
      "background:rgba(14,21,26,0.90);backdrop-filter:blur(8px);border:1.5px solid rgba(255,255,255,0.18);" +
      "box-shadow:0 8px 22px rgba(0,0,0,0.42);white-space:nowrap;z-index:44;";
    this.root.appendChild(this.drivingPillEl);

    this.promptEl = document.createElement("div");
    this.promptEl.id = "courierInteractPrompt";
    this.promptEl.style.cssText =
      "position:fixed;bottom:76px;left:50%;transform:translateX(-50%);display:none;" +
      "padding:7px 14px;border-radius:8px;background:rgba(15,22,26,0.92);border:1px solid rgba(244,196,48,0.8);" +
      "font-size:13px;font-weight:600;color:#ffe69b;white-space:nowrap;box-shadow:0 4px 16px rgba(0,0,0,0.45);";
    this.root.appendChild(this.promptEl);

    this.pdaEl = document.createElement("div");
    this.pdaEl.id = "courierPdaHud";
    this.pdaEl.style.cssText =
      "position:fixed;bottom:14px;left:14px;width:274px;pointer-events:auto;z-index:42;" +
      "background:rgba(18,26,31,0.92);backdrop-filter:blur(8px);border:2px solid rgba(31,110,88,0.85);" +
      "border-radius:12px;padding:9px 11px;box-shadow:0 10px 28px rgba(0,0,0,0.48);font-size:12px;";
    this.root.appendChild(this.pdaEl);

    this.contractBoardEl = document.createElement("div");
    this.contractBoardEl.id = "courierContractBoard";
    this.contractBoardEl.style.cssText =
      "position:fixed;top:66px;right:16px;width:320px;display:none;pointer-events:auto;z-index:43;" +
      "background:rgba(15,23,30,0.92);backdrop-filter:blur(8px);border:1.5px solid rgba(74,211,164,0.55);" +
      "border-radius:12px;padding:11px 13px;box-shadow:0 10px 30px rgba(0,0,0,0.46);font-size:12px;color:#f1f5f9;";
    this.root.appendChild(this.contractBoardEl);

    this.modalScrimEl = document.createElement("div");
    this.modalScrimEl.id = "courierModalScrim";
    this.modalScrimEl.style.cssText =
      "position:fixed;inset:0;display:none;pointer-events:auto;z-index:55;" +
      "background:rgba(8,14,18,0.54);backdrop-filter:blur(1.5px);";
    this.root.appendChild(this.modalScrimEl);

    this.settlementEl = document.createElement("div");
    this.settlementEl.id = "courierSettlementSheet";
    this.settlementEl.style.cssText =
      "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);width:460px;display:none;pointer-events:auto;" +
      "background:rgba(250,247,240,0.99);color:#1f2a2e;border:3px solid #1F6E58;border-radius:14px;" +
      "padding:18px 22px;box-shadow:0 24px 72px rgba(0,0,0,0.62);font-size:13px;z-index:60;";
    this.root.appendChild(this.settlementEl);

    document.body.appendChild(this.root);
    this.bindButtonDelegation();
  }

  private bindButtonDelegation(): void {
    this.root.addEventListener("click", (ev) => {
      const target = ev.target as HTMLElement | null;
      const btn = target?.closest("[data-chud-act]") as HTMLElement | null;
      if (!btn) return;
      ev.stopPropagation();
      const act = btn.dataset.chudAct;
      if (act === "hazard") this.callbacks.onToggleHazard();
      else if (act === "doorR") this.callbacks.onToggleDoor("curbside_right_sliding");
      else if (act === "doorL") this.callbacks.onToggleDoor("street_left_sliding");
      else if (act === "doorRear") this.callbacks.onToggleDoor("rear_tailgate");
      else if (act === "trolley") this.callbacks.onToggleTrolley();
      else if (act === "pda") this.callbacks.onTogglePda();
      else if (act === "scan") this.callbacks.onScanPda();
      else if (act === "closeSettle") this.callbacks.onCloseSettlement();
      else if (act === "toggleManifest") this.callbacks.onToggleManifestCollapsed();
      else if (act === "toggleAudioMute") this.callbacks.onToggleAudioMute?.();
      else if (act === "tier") {
        const tier = btn.dataset.tier as FleetVehicleTier | undefined;
        if (tier) this.callbacks.onSelectFleetTier(tier);
      } else if (act === "stop") {
        const idx = Number(btn.dataset.stopIdx ?? 0);
        this.callbacks.onSelectStop(idx);
      } else if (act === "cod") {
        const d = Number(btn.dataset.denom ?? 100) as TwDenomination;
        this.callbacks.onCodGiveChange(d);
      }
    });
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.style.display = v ? "" : "none";
  }

  render(s: CourierHudSnapshot): void {
    if (!this.visible) return;
    const modalOpen = s.settlement !== null || s.settlementOverride !== null;
    if (s.photoReplayActive) {
      this.manifestEl.style.display = "none";
      this.parkingBannerEl.style.display = "none";
      this.navPillEl.style.display = "none";
      this.mountainPillEl.style.display = "none";
      this.coldChainPillEl.style.display = "none";
      this.typhoonPillEl.style.display = "none";
      this.audioPillEl.style.display = "none";
      this.hapticsPillEl.style.display = "none";
      this.drivingPillEl.style.display = "none";
      this.promptEl.style.display = "none";
      this.pdaEl.style.display = "none";
      return;
    }

    // 1. Multi-stop manifest
    const activeStop = s.stops[s.activeStopIndex];
    const toggleIcon = s.manifestCollapsed ? "▸" : "▾";
    const stopRows = s.manifestCollapsed
      ? activeStop
        ? `<div style="font-size:11px;color:#dce6ea;padding:2px 2px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">📍 <b>${s.activeStopIndex + 1}. ${activeStop.townZh}</b> ${activeStop.nameZh}</div>`
        : ""
      : s.stops
          .slice(0, 7)
          .map((st, idx) => {
            const done = s.completedStopIds.includes(st.stopId);
            const active = idx === s.activeStopIndex && !modalOpen;
            const badge = done ? "✅" : active ? "📍" : "○";
            const bg = active ? "rgba(31,110,88,0.48)" : "rgba(255,255,255,0.04)";
            const border = active ? "1px solid #4ad3a4" : "1px solid transparent";
            return `<div data-chud-act="stop" data-stop-idx="${idx}" style="cursor:pointer;display:flex;align-items:center;gap:6px;padding:3px 6px;margin-top:2.5px;border-radius:6px;background:${bg};border:${border};opacity:${done ? "0.72" : "1"};">
              <span>${badge}</span>
              <div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                <b>${idx + 1}. ${st.townZh}</b> ${st.nameZh}
              </div>
            </div>`;
          })
          .join("");

    const isReefer = s.activeFleetTier === "TIER_2B_REEFER_DUAL";
    const showColdTote = !isReefer && Boolean(s.hasInsulatedColdTote);
    const tempSuffix = isReefer
      ? ` · 冷凍 ${s.reeferFrozenTempC.toFixed(1)}°C / 冷藏 +${s.reeferChilledTempC.toFixed(1)}°C`
      : showColdTote
        ? ` · 保冷袋 ${s.coldBoxTempC.toFixed(1)}°C`
        : "";

    // M3.0: Tuck top-left manifest strictly BELOW modal scrim (z-index 42 < scrim 55),
    // matching the dimmed PDA card!
    this.manifestEl.style.opacity = modalOpen ? "0.45" : "1";
    this.manifestEl.style.zIndex = "42";
    this.manifestEl.style.pointerEvents = modalOpen ? "none" : "auto";
    this.manifestEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:${s.manifestCollapsed ? "2px" : "4px"};gap:6px;">
        <b data-chud-act="toggleManifest" style="cursor:pointer;color:#6fe6bc;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${toggleIcon} ${s.missionTitleZh} (${s.completedStopIds.length}/${s.stops.length})</b>
        <span style="background:#1F6E58;padding:1px 6px;border-radius:4px;font-size:10px;white-space:nowrap;">${TIER_SHORT_ZH[s.activeFleetTier]} · ${s.gearLabel}</span>
      </div>
      ${s.manifestCollapsed ? "" : s.consignorLabelZh && s.consignorLabelZh !== s.brandLabelZh
        ? `<div style="font-size:10px;color:#d6e2e6;margin-bottom:1px;white-space:nowrap;">委託：${s.consignorLabelZh} · 承運：${s.brandLabelZh}</div><div style="font-size:10px;color:#b8c6cc;margin-bottom:3px;white-space:nowrap;">${s.activeDepotIdsCount} 站點${tempSuffix}</div>`
        : `<div style="font-size:10.5px;color:#b8c6cc;margin-bottom:3px;">${s.brandLabelZh} · ${s.activeDepotIdsCount} 站點${tempSuffix}</div>`}
      ${stopRows}
    `;

    // 2. Top-Center Priority Banner (Detour > Tunnel > Roll-Cage > Crosswind > Parking)
    if (!modalOpen) {
      if (s.speedcamBannerZh) {
        this.parkingBannerEl.style.display = "block";
        this.parkingBannerEl.style.background = "rgba(180,83,9,0.96)";
        this.parkingBannerEl.textContent = s.speedcamBannerZh;
      } else if (s.roadworkBannerZh) {
        this.parkingBannerEl.style.display = "block";
        this.parkingBannerEl.style.background = "rgba(194,65,12,0.95)";
        this.parkingBannerEl.textContent = s.roadworkBannerZh;
      } else if (s.detourBannerZh) {
        this.parkingBannerEl.style.display = "block";
        this.parkingBannerEl.style.background = "rgba(194,65,12,0.95)";
        this.parkingBannerEl.textContent = s.detourBannerZh;
      } else if (s.tunnelBannerZh) {
        this.parkingBannerEl.style.display = "block";
        this.parkingBannerEl.style.background = "rgba(3,105,161,0.95)";
        this.parkingBannerEl.textContent = s.tunnelBannerZh;
      } else if (s.rollCageHazardZh) {
        this.parkingBannerEl.style.display = "block";
        this.parkingBannerEl.style.background = "rgba(185,28,28,0.96)";
        this.parkingBannerEl.textContent = s.rollCageHazardZh;
      } else if (s.careerCrosswindBannerZh) {
        this.parkingBannerEl.style.display = "block";
        this.parkingBannerEl.style.background = "rgba(180,83,9,0.95)";
        this.parkingBannerEl.textContent = s.careerCrosswindBannerZh;
      } else if (s.scooterWindAlertZh) {
        this.parkingBannerEl.style.display = "block";
        this.parkingBannerEl.style.background = "rgba(217,119,6,0.95)";
        this.parkingBannerEl.textContent = s.scooterWindAlertZh;
      } else if (s.parkingAlerts.length > 0) {
        const top = s.parkingAlerts[0]!;
        const bg =
          top.severity === "critical"
            ? "rgba(196,42,30,0.95)"
            : top.severity === "warning"
              ? "rgba(218,140,18,0.95)"
              : "rgba(25,112,78,0.92)";
        this.parkingBannerEl.style.display = "block";
        this.parkingBannerEl.style.background = bg;
        this.parkingBannerEl.textContent = s.parkingAlerts.map((a) => a.textZh).join(" ｜ ");
      } else {
        this.parkingBannerEl.style.display = "none";
      }
    } else {
      this.parkingBannerEl.style.display = "none";
    }

    // 2b. M5.1 Compact Turn-by-Turn Nav Pill (only shown while driving/navigating & no modal open!)
    const ng = s.navGuidance;
    if (!modalOpen && ng && s.phase === "in_cab") {
      const distStr = ng.tunnelRuleBannerZh?.startsWith("剩餘 ") && ng.nextManeuverDistanceM >= 1000
        ? `${Math.round(ng.nextManeuverDistanceM).toLocaleString("en-US")} m`
        : ng.nextManeuverDistanceM >= 1000
          ? `${(ng.nextManeuverDistanceM / 1000).toFixed(1)} km`
          : `${Math.round(ng.nextManeuverDistanceM)} m`;
      const etaM = Math.floor(ng.etaSeconds / 60);
      const etaS = Math.floor(ng.etaSeconds % 60);
      const bannerVisible = this.parkingBannerEl.style.display !== "none";
      this.navPillEl.style.top = bannerVisible ? "58px" : "14px";
      this.navPillEl.style.display = "flex";
      this.navPillEl.style.borderColor = ng.isOffRoute
        ? "rgba(251,146,60,0.85)"
        : ng.tunnelRuleBannerZh
          ? "rgba(56,189,248,0.82)"
          : "rgba(74,211,164,0.52)";
      const badge = ng.isOffRoute
        ? `<span style="background:#c2410c;color:#fff;padding:1px 6px;border-radius:4px;font-size:10.5px;font-weight:800;">偏離 ${Math.round(ng.lateralDeviationM)}m · 重算中</span>`
        : `<span style="background:#0f766e;color:#ecfdf5;padding:1px 6px;border-radius:4px;font-size:10.5px;font-weight:800;">${ng.highwayZh}</span>`;
      const extra = ng.tunnelRuleBannerZh ? `<span style="color:#7dd3fc;font-size:11px;">｜${ng.tunnelRuleBannerZh}</span>` : "";
      this.navPillEl.innerHTML = `${badge}<b style="color:#6fe6bc;font-variant-numeric:tabular-nums;">${distStr}</b><span>${ng.instructionZh}</span><span style="color:#94a3b8;font-size:11px;font-variant-numeric:tabular-nums;">ETA ${etaM}:${String(etaS).padStart(2, "0")}</span>${extra}`;
    } else {
      this.navPillEl.style.display = "none";
    }

    // 2c. M7.2/M8.0 Compact Mountain Crossing Telemetry Strip (single-source gear, fuel %, grade %)
    const mt = s.mountainTelemetry;
    if (!modalOpen && mt) {
      const navTop = this.navPillEl.style.display !== "none" ? (parseFloat(this.navPillEl.style.top) || 56) + 34 : (this.parkingBannerEl.style.display !== "none" ? 56 : 14);
      const tColor = mt.thermalAlertLevel === "FADE" ? "#f87171" : mt.thermalAlertLevel === "WARNING" ? "#fbbf24" : "#6fe6bc";
      const tBorder = mt.thermalAlertLevel === "FADE" ? "rgba(248,113,113,0.85)" : mt.thermalAlertLevel === "WARNING" ? "rgba(251,191,36,0.82)" : "rgba(74,211,164,0.55)";
      const clampedGrade = mt.isPitStop && mt.isParked ? 0.0 : mt.gradePct;
      const gradeSign = clampedGrade > 0 ? "+" : "";
      const gradeText = `${gradeSign}${clampedGrade.toFixed(1)}%`;
      const fuelInt = Math.round(mt.fuelPct);
      const engBadge = mt.isParked || mt.gearNumber === 0
        ? `<span style="background:#334155;color:#e2e8f0;padding:1px 6px;border-radius:4px;font-size:10.5px;">P/N 駐車待命</span>`
        : mt.gearNumber < 0
          ? `<span style="background:#475569;color:#fde68a;padding:1px 6px;border-radius:4px;font-size:10.5px;">R 倒車檔</span>`
          : mt.gearNumber <= 2
            ? `<span style="background:#0f766e;color:#a7f3d0;padding:1px 6px;border-radius:4px;font-size:10.5px;">${mt.gearLabel} 低速檔引擎煞車</span>`
            : `<span style="background:#334155;color:#e2e8f0;padding:1px 6px;border-radius:4px;font-size:10.5px;">${mt.gearLabel} 巡航檔</span>`;
      const alertLabel = mt.thermalAlertLevel === "FADE" ? "熱衰退警戒" : mt.thermalAlertLevel === "WARNING" ? "高溫注意" : "正常";
      const tunnelPart = mt.tunnelBadgeZh ? `<span style="color:#7dd3fc;">｜${mt.tunnelBadgeZh}</span>` : "";
      this.mountainPillEl.style.top = `${navTop}px`;
      this.mountainPillEl.style.borderColor = tBorder;
      this.mountainPillEl.style.display = "flex";
      this.mountainPillEl.dataset.gear = mt.isParked || mt.gearNumber === 0 ? "P/N" : mt.gearLabel;
      this.mountainPillEl.dataset.gearNumber = String(mt.gearNumber);
      this.mountainPillEl.dataset.fuelPct = String(fuelInt);
      this.mountainPillEl.dataset.gradePct = clampedGrade.toFixed(1);
      this.mountainPillEl.innerHTML = `<span style="color:#fde68a;">${mt.corridorLabelZh}</span><span>坡度 ${gradeText}</span><span style="color:${tColor};">煞車溫度 ${Math.round(mt.brakeTempC)}°C（${alertLabel}）</span>${engBadge}<span>油量 ${fuelInt}%</span>${tunnelPart}`;
    } else {
      this.mountainPillEl.style.display = "none";
    }

    // 2d. M8.2 Compact Cold-Chain Dual-Zone Pill (#courierColdChainPill)
    const cc = s.coldChainPill;
    if (!modalOpen && cc) {
      const topY =
        this.mountainPillEl.style.display !== "none"
          ? (parseFloat(this.mountainPillEl.style.top) || 92) + 32
          : this.navPillEl.style.display !== "none"
            ? (parseFloat(this.navPillEl.style.top) || 56) + 32
            : this.parkingBannerEl.style.display !== "none"
              ? 56
              : 14;
      const borderCol =
        cc.worstStage === "spoiled" || cc.doorAlarmActive || cc.timerBand === "critical"
          ? "rgba(248,113,113,0.92)"
          : cc.worstStage === "critical" || cc.worstStage === "warn" || cc.timerBand === "amber"
            ? "rgba(251,191,36,0.88)"
            : "rgba(56,189,248,0.68)";
      const modeZh =
        cc.reeferMode === "continuous_max"
          ? "全速強冷"
          : cc.reeferMode === "defrost"
            ? "自動除霜"
            : cc.reeferMode === "standby_off"
              ? "待機關閉"
              : "節能恆溫";
      const cSign = cc.chilledTempC >= 0 ? "+" : "";
      const doorPart = cc.anyDoorOpen
        ? `<span style="background:${cc.timerBand === "critical" ? "#991b1b" : cc.timerBand === "amber" ? "#b45309" : "#065f46"};color:#fef3c7;padding:1px 7px;border-radius:4px;font-size:10.5px;">開門失溫倒數 ${Math.round(cc.doorOpenSec)}s · 冷藏 ${cSign}${cc.chilledTempC.toFixed(1)}°C ↑</span>`
        : cc.pvcCurtainFitted
          ? `<span style="color:#a7f3d0;font-size:10.5px;">PVC 門簾 ✓</span>`
          : "";
      const alarmPart = cc.doorAlarmActive
        ? `<span style="background:#dc2626;color:#fff;padding:1px 6px;border-radius:4px;font-size:10.5px;">⚠ 未關門行駛</span>`
        : "";
      this.coldChainPillEl.style.top = `${topY}px`;
      this.coldChainPillEl.style.borderColor = borderCol;
      this.coldChainPillEl.style.display = "flex";
      this.coldChainPillEl.dataset.worstStage = cc.worstStage;
      this.coldChainPillEl.dataset.timerBand = cc.timerBand;
      this.coldChainPillEl.dataset.doorOpenSec = String(Math.round(cc.doorOpenSec));
      this.coldChainPillEl.dataset.frozenC = cc.frozenTempC.toFixed(1);
      this.coldChainPillEl.dataset.chilledC = cc.chilledTempC.toFixed(1);
      this.coldChainPillEl.innerHTML = `<span style="color:#7dd3fc;">❄ ${cc.dualZoneTempText}</span><span style="background:#0c4a6e;color:#bae6fd;padding:1px 6px;border-radius:4px;font-size:10.5px;">${modeZh}</span><span style="color:#fde68a;font-size:10.5px;">${cc.compressorFuelText}</span>${doorPart}${alarmPart}`;
    } else {
      this.coldChainPillEl.style.display = "none";
    }

    // 2d. M9 Typhoon Dispatch Unified Hazard Pill (#courierTyphoonPill)
    if (!modalOpen && s.typhoonPill) {
      const tp = s.typhoonPill;
      const windColor = tp.gustBeaufort >= 10 ? "#fca5a5" : tp.gustBeaufort >= 8 ? "#fdba74" : "#fde68a";
      const hydroBadge = tp.hydroplaneActive
        ? `<span style="background:#991b1b;color:#fee2e2;padding:1px 6px;border-radius:4px;font-size:10.5px;">水漂注意 μ=${tp.lateralMu.toFixed(2)}</span>`
        : `<span style="color:#93c5fd;font-size:10.5px;">水膜 ${tp.waterFilmDepthMm.toFixed(1)}mm · μ=${tp.lateralMu.toFixed(2)}</span>`;
      const shearBadge = tp.portalShearSpike
        ? `<span style="background:#c2410c;color:#ffedd5;padding:1px 6px;border-radius:4px;font-size:10.5px;">強側風剪切 ${Math.round(Math.abs(tp.crosswindForceN))}N</span>`
        : Math.abs(tp.crosswindForceN) > 400
          ? `<span style="color:#fdba74;font-size:10.5px;">側風 ${Math.round(Math.abs(tp.crosswindForceN))}N</span>`
          : "";
      const detourBadge = tp.detourBannerZh
        ? `<span style="background:#b91c1c;color:#fef08a;padding:1px 6px;border-radius:4px;font-size:10.5px;">${tp.detourBannerZh}</span>`
        : "";
      const gatePart =
        typeof tp.gateCountdownSec === "number"
          ? `<span style="background:#9a3412;color:#fef3c7;padding:1px 6px;border-radius:4px;font-size:10.5px;">放行倒數 ${Math.max(0, Math.round(tp.gateCountdownSec))}s${typeof tp.slaGraceSec === "number" && tp.slaGraceSec > 0 ? ` · +${Math.round(tp.slaGraceSec)}s SLA 寬限` : ""}</span>`
          : "";
      // Dock strictly ~8px below the lowest visible top HUD pill so center windshield stays 100% clear!
      const anchorTop =
        this.coldChainPillEl.style.display !== "none"
          ? (parseFloat(this.coldChainPillEl.style.top) || 88) + (this.coldChainPillEl.offsetHeight || 28) + 8
          : this.mountainPillEl.style.display !== "none"
            ? (parseFloat(this.mountainPillEl.style.top) || 56) + (this.mountainPillEl.offsetHeight || 26) + 8
            : this.navPillEl.style.display !== "none"
              ? (parseFloat(this.navPillEl.style.top) || 14) + (this.navPillEl.offsetHeight || 28) + 8
              : this.parkingBannerEl.style.display !== "none"
                ? 56
                : 14;
      this.typhoonPillEl.style.display = "flex";
      this.typhoonPillEl.style.top = `${Math.round(anchorTop)}px`;
      this.typhoonPillEl.style.borderColor = tp.gustBeaufort >= 10 || tp.hydroplaneActive ? "#ef4444" : "rgba(251,146,60,0.78)";
      this.typhoonPillEl.dataset.beaufort = String(tp.gustBeaufort);
      this.typhoonPillEl.dataset.rainMmHr = tp.rainRateMmPerHr.toFixed(1);
      this.typhoonPillEl.dataset.lateralMu = tp.lateralMu.toFixed(3);
      this.typhoonPillEl.dataset.hydroplane = String(tp.hydroplaneActive);
      this.typhoonPillEl.dataset.t0Locked = String(tp.t0Locked);
      this.typhoonPillEl.innerHTML = `<span style="color:#fb923c;">🌀 ${tp.alertLabelZh} · ${tp.phaseLabelZh}</span><span style="color:${windColor};">${tp.gustBeaufort}級陣風 ${tp.gustWindMs.toFixed(1)} m/s</span><span style="color:#bae6fd;font-size:10.5px;">${tp.rainRateMmPerHr.toFixed(0)} mm/h</span>${shearBadge}${hydroBadge}${detourBadge}${gatePart}`;
    } else {
      this.typhoonPillEl.style.display = "none";
    }

    // 2e. M10.2 Compact Acoustic Telemetry Pill (#courierAudioPill, top-right clear lane)
    if (!modalOpen && s.debugPillsVisible === true && s.audioPill && !s.careerContractBoard) {
      const ap = s.audioPill;
      const dbaColor = ap.masterMuted ? "#94a3b8" : ap.cabDba >= 78 ? "#fca5a5" : "#6fe6bc";
      const cuePart = ap.activeCueLabelZh
        ? `<span data-audio-cue="true" style="background:rgba(15,118,110,0.68);color:#d1fae5;padding:1px 7px;border-radius:4px;font-size:9.5px;white-space:nowrap;">${ap.activeCueLabelZh}</span>`
        : "";
      const lpTag = ap.lowpassCutoffHz <= 1600 ? "1350Hz" : ap.lowpassCutoffHz >= 15000 ? "18000Hz" : `${Math.round(ap.lowpassCutoffHz)}Hz`;
      this.audioPillEl.style.display = "flex";
      this.audioPillEl.dataset.cabDba = ap.cabDba.toFixed(1);
      this.audioPillEl.dataset.lowpassHz = String(Math.round(ap.lowpassCutoffHz));
      this.audioPillEl.dataset.muted = String(ap.masterMuted);
      this.audioPillEl.dataset.voices = String(ap.activeVoiceCount);
      this.audioPillEl.innerHTML = `<button data-chud-act="toggleAudioMute" type="button" style="cursor:pointer;border:none;background:transparent;color:${ap.masterMuted ? "#fca5a5" : "#7dd3fc"};font-size:11px;padding:0;line-height:1;">${ap.masterMuted ? "🔇" : "🔊"}</button><span style="color:${dbaColor};font-variant-numeric:tabular-nums;">${ap.masterMuted ? "靜音" : `${ap.cabDba.toFixed(1)} dBA`}</span><span style="color:#93c5fd;font-size:9.5px;">LP ${lpTag}</span>${cuePart}`;
    } else {
      this.audioPillEl.style.display = "none";
    }

    // 2f. M11.2 Compact Gamepad Haptics Telemetry Pill (#courierHapticsPill, top-right clear lane)
    if (!modalOpen && s.debugPillsVisible === true && s.hapticsPill && !s.careerContractBoard) {
      const hp = s.hapticsPill;
      const barPct = Math.min(100, Math.round(Math.max(hp.strongMagnitude, hp.weakMagnitude) * 100));
      const profTag = hp.profileId === "dualsense" ? "DS" : "XB";
      this.hapticsPillEl.style.display = "flex";
      this.hapticsPillEl.dataset.strong = hp.strongMagnitude.toFixed(2);
      this.hapticsPillEl.dataset.weak = hp.weakMagnitude.toFixed(2);
      this.hapticsPillEl.dataset.profile = hp.profileId;
      this.hapticsPillEl.dataset.reason = hp.activeHapticReasonZh;
      this.hapticsPillEl.dataset.events = String(hp.rumbleEvents);
      this.hapticsPillEl.innerHTML = `<span style="color:#6fe6bc;">🎮 ${profTag}</span><span style="color:#cbd5e1;max-width:130px;overflow:hidden;text-overflow:ellipsis;">${hp.activeHapticReasonZh}</span><div style="width:34px;height:5px;border-radius:99px;background:rgba(255,255,255,0.12);overflow:hidden;"><div style="height:100%;width:${barPct}%;background:linear-gradient(90deg,#34d399,#fbbf24);"></div></div><span style="color:#fde68a;font-variant-numeric:tabular-nums;">${hp.strongMagnitude.toFixed(2)}/${hp.weakMagnitude.toFixed(2)}</span>`;
    } else {
      this.hapticsPillEl.style.display = "none";
    }

    // 3. Compact Bottom-Center Driving Mini-HUD Pill (governed by M7 `resolveCockpitHudVisibility`)
    const hudPolicy = resolveCockpitHudVisibility({
      cameraMode: s.cameraPerspectiveLabel === "1P" ? "cockpit_1p" : "chase_3p",
      isDrivingShiftActive: s.phase === "in_cab",
    });
    if (
      !modalOpen &&
      hudPolicy.showDrivingPill &&
      (s.phase === "in_cab" || s.activeFleetTier === "TIER_2B_REEFER_DUAL" || s.throttleLockedByTailLift)
    ) {
      const leftLit = (s.leftBlinkOn || s.hazardFlashersOn) && s.blinkerFlashOn;
      const rightLit = (s.rightBlinkOn || s.hazardFlashersOn) && s.blinkerFlashOn;
      const hazLit = s.hazardFlashersOn;
      // M3.0/M8.4: Bind driving-pill dual-zone badges directly to the same live canonical temps as #courierColdChainPill!
      const fTemp = s.coldChainPill ? s.coldChainPill.frozenTempC : s.reeferFrozenTempC;
      const cTemp = s.coldChainPill ? s.coldChainPill.chilledTempC : s.reeferChilledTempC;
      const cSign = cTemp >= 0 ? "+" : "";
      const thermalPill = isReefer
        ? `<span data-cold-chain-pill="reefer" data-frozen-c="${fTemp.toFixed(1)}" style="padding:2px 7px;border-radius:6px;background:rgba(14,165,233,0.22);border:1px solid rgba(56,189,248,0.55);color:#bae6fd;font-size:11px;font-weight:700;">冷凍 ${fTemp.toFixed(1)}°C</span>
           <span data-cold-chain-pill="reefer" data-chilled-c="${cTemp.toFixed(1)}" style="padding:2px 7px;border-radius:6px;background:rgba(16,185,129,0.20);border:1px solid rgba(52,211,153,0.55);color:#a7f3d0;font-size:11px;font-weight:700;">冷藏 ${cSign}${cTemp.toFixed(1)}°C</span>`
        : showColdTote
          ? `<span data-cold-chain-pill="tote" style="padding:2px 7px;border-radius:6px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.45);color:#bae6fd;font-size:11px;font-weight:700;">保冷袋 ${s.coldBoxTempC.toFixed(1)}°C</span>`
          : "";
      const lockBadge = s.throttleLockedByTailLift
        ? `<span style="padding:2px 6px;border-radius:6px;background:#b91c1c;color:#fff;font-size:10.5px;font-weight:800;">尾門鎖油門</span>`
        : "";
      this.drivingPillEl.style.display = "flex";
      this.drivingPillEl.innerHTML = `
        <span style="font-size:14px;font-weight:800;color:${leftLit ? "#ffb020" : "#425058"};">◀</span>
        <span style="padding:2px 6px;border-radius:5px;background:rgba(255,255,255,0.10);color:#e2e8f0;font-size:10.5px;font-weight:700;">${TIER_SHORT_ZH[s.activeFleetTier]}</span>
        <div style="display:flex;align-items:baseline;gap:3px;">
          <span style="font-size:20px;font-weight:800;font-variant-numeric:tabular-nums;color:#f8fafc;">${Math.round(s.speedKmh)}</span>
          <span style="font-size:10px;color:#94a3b8;font-weight:700;">km/h</span>
        </div>
        <span style="padding:2px 7px;border-radius:6px;background:#1F6E58;color:#ecfdf5;font-size:11px;font-weight:800;">${s.gearLabel}</span>
        <span style="font-size:13px;font-weight:800;color:${hazLit ? (s.blinkerFlashOn ? "#ffb020" : "#92400e") : "#425058"};">⚠</span>
        ${thermalPill}
        ${lockBadge}
        <span style="font-size:14px;font-weight:800;color:${rightLit ? "#ffb020" : "#425058"};">▶</span>
      `;
    } else {
      this.drivingPillEl.style.display = "none";
    }

    // 4. Contextual E / F prompt — strictly hidden whenever modal is open!
    if (modalOpen) {
      this.promptEl.style.display = "none";
    } else {
      const lines: string[] = [];
      if (s.cabPromptF) lines.push(s.cabPromptF.promptZh);
      if (s.primaryPromptE) lines.push(s.primaryPromptE.promptZh);
      if (lines.length > 0) {
        this.promptEl.style.display = "block";
        this.promptEl.textContent = lines.join("   ");
      } else {
        this.promptEl.style.display = "none";
      }
    }

    // 5. Diegetic corner PDA + Fleet Tier Switcher + Overflow Prompt + COD pouch
    const effectiveCarryLabel =
      s.phase === "in_cab" ? "雙手空著 (包裹已入艙)" : s.carryLabelZh;
    const hazBg = s.hazardFlashersOn ? "#d97706" : "#2f3d44";
    const pctScan = Math.round(s.pdaScanProgress01 * 100);
    const tierButtons = (
      [
        ["TIER_0_SCOOTER_125", "機車"],
        ["TIER_1_COMPACT_VAN", "廂車"],
        ["TIER_2A_BOX_3T5", "3.5t"],
        ["TIER_2B_REEFER_DUAL", "冷鏈"],
      ] as const
    )
      .map(
        ([t, label]) =>
          `<button data-chud-act="tier" data-tier="${t}" style="flex:1;cursor:pointer;padding:3px 2px;border:none;border-radius:4px;background:${s.activeFleetTier === t ? "#0284c7" : "#29353c"};color:#fff;font-size:10px;font-weight:${s.activeFleetTier === t ? "800" : "500"};">${label}</button>`,
      )
      .join("");

    const overflowHtml =
      s.overflowPromptZh && !modalOpen
        ? `<div style="margin-top:5px;padding:5px 7px;border-radius:6px;background:rgba(234,88,12,0.22);border:1px solid rgba(251,146,60,0.65);font-size:10.5px;color:#fed7aa;font-weight:700;">${s.overflowPromptZh}</div>`
        : "";

    const workflowHtml =
      (s.careerWorkflowCardZh || s.b2cExceptionLabelZh) && !modalOpen
        ? `<div style="margin-top:5px;padding:5px 7px;border-radius:6px;background:rgba(14,116,144,0.26);border:1px solid rgba(56,189,248,0.58);font-size:10.5px;color:#e0f2fe;font-weight:600;">${s.b2cExceptionLabelZh ?? s.careerWorkflowCardZh}</div>`
        : "";
    const integrityHtml =
      typeof s.cargoIntegrityPct === "number" && !modalOpen
        ? `<div style="margin-top:4px;padding:3px 7px;border-radius:6px;background:rgba(16,185,129,0.18);border:1px solid rgba(52,211,153,0.48);font-size:10.5px;color:#a7f3d0;font-weight:700;display:flex;justify-content:space-between;"><span>貨物完整度</span><span>${Math.round(s.cargoIntegrityPct)}% ${s.cargoIntegrityPct >= 95 ? "無損 ✓" : s.cargoIntegrityPct >= 90 ? "完好 ✓" : "注意減速"}</span></div>`
        : "";

    const glyphHtml =
      s.gamepadGlyphs && !modalOpen
        ? `<div data-gamepad-profile="${s.gamepadGlyphs.profileId}" style="margin-top:5px;padding:4px 6px;border-radius:6px;background:rgba(30,41,59,0.78);border:1px solid rgba(148,163,184,0.35);font-size:9.5px;color:#e2e8f0;display:flex;flex-wrap:wrap;gap:5px;justify-content:center;">
            <span><b>${s.gamepadGlyphs.confirm}</b>掃描</span>
            <span><b>${s.gamepadGlyphs.cancel}</b>返回</span>
            <span><b>${s.gamepadGlyphs.doorsLift}</b>尾門</span>
            <span><b>${s.gamepadGlyphs.enterExit}</b>上下車</span>
            <span><b>${s.gamepadGlyphs.brake}/${s.gamepadGlyphs.throttle}</b>煞/油</span>
            <span><b>${s.gamepadGlyphs.profileId === "xbox_standard" ? "RS" : s.gamepadGlyphs.profileId === "generic" ? "V" : s.gamepadGlyphs.toggleCamera}</b> 1P/3P</span>
          </div>`
        : "";

    const codHtml =
      s.codVisible && !modalOpen
        ? `<div style="margin-top:6px;padding:6px;border-radius:6px;background:rgba(244,196,48,0.14);border:1px solid rgba(244,196,48,0.45);">
            <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;">
              <b style="color:#ffd86b;">COD 找零腰包</b>
              <span>應收 NT$ ${fmtNtd(s.codDueNtd)}</span>
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              ${([500, 100, 50, 10] as const)
                .map(
                  (d) =>
                    `<button data-chud-act="cod" data-denom="${d}" style="flex:1;cursor:pointer;padding:3px 2px;border:none;border-radius:4px;background:#e8a328;color:#1b2226;font-weight:700;font-size:11px;">$${d}<br><span style="font-weight:400;font-size:9px;">×${s.codPouch.bills[d] ?? 0}</span></button>`,
                )
                .join("")}
            </div>
          </div>`
        : "";

    this.pdaEl.style.opacity = modalOpen ? "0.45" : "1";
    this.pdaEl.style.zIndex = "42";
    this.pdaEl.style.pointerEvents = modalOpen ? "none" : "auto";
    this.pdaEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
        <b style="color:#78e8c3;">📱 宅配 PDA 終端</b>
        <span style="font-size:10.5px;color:#c9d6dc;">${s.phase === "in_cab" ? "駕駛座" : "步行配送中"} · 體力 ${Math.round(s.staminaPct)}%</span>
      </div>
      <div style="display:flex;gap:3px;margin-bottom:5px;">${tierButtons}</div>
      <div style="font-size:11px;color:#e5ecef;margin-bottom:4px;display:flex;justify-content:space-between;">
        <span>${effectiveCarryLabel}</span>
        <span style="color:${s.photoProofVerified ? "#5ce5a8" : "#ffd86b"};">${s.photoProofVerified ? "拍照✓" : s.pdaStatusZh}</span>
      </div>
      <div style="height:5px;background:rgba(255,255,255,0.12);border-radius:99px;overflow:hidden;margin-bottom:6px;">
        <div style="height:100%;width:${pctScan}%;background:#46e0a8;transition:width 0.08s linear;"></div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;">
        <button data-chud-act="hazard" style="cursor:pointer;padding:4px 2px;border:none;border-radius:5px;background:${hazBg};color:#fff;font-size:10.5px;font-weight:700;">雙黃燈</button>
        <button data-chud-act="doorR" style="cursor:pointer;padding:4px 2px;border:none;border-radius:5px;background:${s.vanDoorsOpen.right > 0.5 ? "#1f6e58" : "#2f3d44"};color:#fff;font-size:10.5px;">右滑門</button>
        <button data-chud-act="doorRear" style="cursor:pointer;padding:4px 2px;border:none;border-radius:5px;background:${s.vanDoorsOpen.rear > 0.5 ? "#1f6e58" : "#2f3d44"};color:#fff;font-size:10.5px;">後尾門</button>
        <button data-chud-act="trolley" style="cursor:pointer;padding:4px 2px;border:none;border-radius:5px;background:${s.trolleyDeployed ? "#2b6cb0" : "#2f3d44"};color:#fff;font-size:10.5px;">手推車</button>
      </div>
      <div style="display:flex;gap:4px;margin-top:4px;">
        <button data-chud-act="scan" style="flex:1;cursor:pointer;padding:4px;border:none;border-radius:5px;background:#0f766e;color:#fff;font-size:11px;font-weight:700;">掃描條碼 (0.3s)</button>
        <button data-chud-act="pda" style="cursor:pointer;padding:4px 8px;border:none;border-radius:5px;background:#334155;color:#fff;font-size:11px;">PDA</button>
      </div>
      ${overflowHtml}
      ${integrityHtml}
      ${workflowHtml}
      ${codHtml}
      ${glyphHtml}
    `;
    // M12.6: auto-collapse the 10-button PDA terminal above 5 km/h in 3P chase.
    this.pdaEl.style.display = s.cameraPerspectiveLabel === "3P" && s.speedKmh > 5 ? "none" : "";

    // 5b. M3.1 Depot Contract Board & Pre-Trip Check Card
    if (!modalOpen && s.careerContractBoard) {
      const cb = s.careerContractBoard;
      this.contractBoardEl.style.display = "block";
      const rows = cb.contracts
        .map(
          (c) => `<div style="padding:6px 8px;margin-top:5px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <b style="color:#f8fafc;font-size:11.5px;">${c.titleZh}</b>
              <span style="background:#0284c7;color:#fff;font-size:9.5px;padding:1px 5px;border-radius:4px;white-space:nowrap;">${c.badgeZh}</span>
            </div>
            <div style="display:flex;justify-content:space-between;margin-top:2px;font-size:10.5px;color:#cbd5e1;">
              <span>${c.metaZh}</span>
              <b style="color:#6fe6bc;">${c.payZh}</b>
            </div>
          </div>`,
        )
        .join("");
      this.contractBoardEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,0.14);padding-bottom:5px;margin-bottom:5px;">
          <div>
            <b style="color:#6fe6bc;font-size:12.5px;">${cb.titleZh}</b>
            <div style="font-size:10px;color:#94a3b8;">${cb.subtitleZh}</div>
          </div>
          <b style="color:#fde68a;font-size:11.5px;">${cb.bankrollZh}</b>
        </div>
        <div style="padding:4px 8px;border-radius:999px;background:rgba(16,185,129,0.22);border:1px solid rgba(52,211,153,0.55);color:#a7f3d0;font-size:10.5px;font-weight:700;text-align:center;">${cb.preTripZh}</div>
        ${rows}
      `;
    } else {
      this.contractBoardEl.style.display = "none";
    }

    const renderStarSlots = (rating: number): string => {
      const filled = rating >= 4.75 ? 5 : Math.max(1, Math.min(4, Math.floor(rating + 0.25)));
      const empty = Math.max(0, 5 - filled);
      return (
        "★".repeat(filled) +
        (empty > 0
          ? `<span data-star-empty="true" style="opacity:0.25;color:#94a3b8;">${"☆".repeat(empty)}</span>`
          : "")
      );
    };

    // 6. Dimmed Backdrop Scrim + Shift Settlement Sheet (班次結算單)
    if (s.settlementOverride) {
      this.modalScrimEl.style.display = "block";
      this.settlementEl.style.display = "block";
      const ov = s.settlementOverride;
      const stars = renderStarSlots(ov.starsAvg);
      const rowsHtml = ov.lines
        .map(
          (l) =>
            `<span>${l.labelZh}</span><b style="color:${l.color ?? "#1f2a2e"};">${l.valueZh}</b>`,
        )
        .join("");
      if (ov.doubleEntry) {
        this.settlementEl.dataset.grossNtd = String(ov.doubleEntry.grossNtd);
        this.settlementEl.dataset.deductionsNtd = String(ov.doubleEntry.totalDeductionsNtd);
        this.settlementEl.dataset.netNtd = String(ov.doubleEntry.netNtd);
        this.settlementEl.dataset.discrepancyNtd = String(ov.doubleEntry.discrepancyNtd);
      } else {
        delete this.settlementEl.dataset.grossNtd;
        delete this.settlementEl.dataset.deductionsNtd;
        delete this.settlementEl.dataset.netNtd;
        delete this.settlementEl.dataset.discrepancyNtd;
      }
      this.settlementEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #1F6E58;padding-bottom:8px;margin-bottom:10px;">
          <div>
            <div style="font-size:18px;font-weight:800;color:#1F6E58;">${ov.titleZh}</div>
            <div style="font-size:11px;color:#556368;">${ov.subtitleZh}</div>
          </div>
          <div style="text-align:right;font-size:18px;color:#d4a64a;">${stars}<div style="font-size:11px;color:#445257;">${ov.starsAvg.toFixed(2)} / 5.0</div></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr auto;row-gap:5px;font-size:12.5px;margin-bottom:10px;">
          ${rowsHtml}
          <div style="grid-column:1 / -1;border-top:2px solid #cbd5d1;margin:4px 0;"></div>
          <span style="font-size:16px;font-weight:800;">實領淨收入</span>
          <span style="font-size:18px;font-weight:800;color:#1F6E58;">NT$ ${fmtNtd(ov.netPayoutNtd)}</span>
        </div>
        ${
          s.careerPersistenceSummary
            ? (() => {
                const shiftN = ov.footerShiftCount ?? s.careerPersistenceSummary.completedShiftCount;
                const walletN = ov.footerWalletNtd ?? s.careerPersistenceSummary.walletNtd;
                const unlockedN = ov.footerUnlockedCount ?? s.careerPersistenceSummary.unlockedCount;
                return `<div style="margin-bottom:10px;padding:7px 9px;border-radius:8px;background:#ecfdf5;border:1px solid #6ee7b7;font-size:11px;color:#065f46;">
                <div style="display:flex;justify-content:space-between;font-weight:800;">
                  <span>${ov.footerSchemaLabel ?? '已自動存檔 ✓ (tts.courier.career.v2) <small style="opacity:0.7;font-weight:500;">← tts.courier.career.v1</small>'}</span>
                  <span>班次 #${shiftN}</span>
                </div>
                <div style="display:flex;justify-content:space-between;margin-top:2px;color:#047857;">
                  <span>累計里程 ${s.careerPersistenceSummary.odometerKm.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km</span>
                  <span>累計錢包 NT$ ${fmtNtd(walletN)} · 車型 ${unlockedN}/4</span>
                </div>
              </div>`;
              })()
            : ""
        }
        <button data-chud-act="closeSettle" style="width:100%;cursor:pointer;padding:9px;border:none;border-radius:8px;background:#1F6E58;color:#fff;font-size:14px;font-weight:700;">確認簽核並返回路線</button>
      `;
      this.lastSettlementShown = true;
    } else if (s.settlement) {
      this.modalScrimEl.style.display = "block";
      this.settlementEl.style.display = "block";
      const st = s.settlement;
      const townEntries = Object.values(st.townReputation);
      const avgStars =
        townEntries.length > 0
          ? townEntries.reduce((sum, t) => sum + t.updatedStars, 0) / townEntries.length
          : 4.5;
      const stars = renderStarSlots(avgStars);
      const scamRefused = Math.max(0, s.stops.length > 0 ? 1 : 0);
      delete this.settlementEl.dataset.grossNtd;
      delete this.settlementEl.dataset.deductionsNtd;
      delete this.settlementEl.dataset.netNtd;
      delete this.settlementEl.dataset.discrepancyNtd;
      this.settlementEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #1F6E58;padding-bottom:8px;margin-bottom:10px;">
          <div>
            <div style="font-size:18px;font-weight:800;color:#1F6E58;">班次結算單</div>
            <div style="font-size:11px;color:#556368;">花蓮營業所 → 光復 → 玉里（${s.completedStopIds.length}/${s.stops.length} 站點已完成）</div>
          </div>
          <div style="text-align:right;font-size:18px;color:#d98b16;">${stars}<div style="font-size:11px;color:#445257;">${avgStars.toFixed(2)} / 5.0</div></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr auto;row-gap:5px;font-size:13px;margin-bottom:12px;">
          <span>件數基本報酬（${st.slaOnTimeCount}/${st.slaEligibleCount} 件準時 SLA，含${scamRefused}件詐騙勸退）</span><b>NT$ ${fmtNtd(st.pieceEarningsNtd)}</b>
          <span>準時 SLA 加成 (+20%)</span><b style="color:#1b7a57;">+ NT$ ${fmtNtd(st.slaBonusNtd)}</b>
          <span>路邊違停罰單扣除</span><b style="color:#b83227;">- NT$ ${fmtNtd(st.ticketDeductionNtd)}</b>
          <span>濕損／壓損／失溫理賠</span><b style="color:#b83227;">- NT$ ${fmtNtd(st.wetClaimDeductionNtd + st.crushClaimDeductionNtd + st.thawClaimDeductionNtd)}</b>
          <span>COD 代收現金帳差</span><b style="color:${st.codMismatchDeductionNtd > 0 ? "#b83227" : "#1b7a57"};">${st.codMismatchDeductionNtd > 0 ? `- NT$ ${fmtNtd(st.codMismatchDeductionNtd)}` : "NT$ 0 ✓"}</b>
          <div style="grid-column:1 / -1;border-top:2px solid #cbd5d1;margin:4px 0;"></div>
          <span style="font-size:16px;font-weight:800;">實領淨收入</span>
          <span style="font-size:18px;font-weight:800;color:#1F6E58;">NT$ ${fmtNtd(st.netPayoutNtd)}</span>
        </div>
        <button data-chud-act="closeSettle" style="width:100%;cursor:pointer;padding:9px;border:none;border-radius:8px;background:#1F6E58;color:#fff;font-size:14px;font-weight:700;">確認簽核並返回路線</button>
      `;
      this.lastSettlementShown = true;
    } else if (this.lastSettlementShown) {
      this.modalScrimEl.style.display = "none";
      this.settlementEl.style.display = "none";
      this.lastSettlementShown = false;
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
