// POSL-NC v1.0 — Copyright (c) 2026 Luigi LIU

export interface RouteGuidancePacket {
  readonly nextTurnDistanceM: number;
  readonly maneuverKind: 'straight' | 'slight_left' | 'slight_right' | 'hairpin_right' | 'hairpin_left' | 'reverse_bay';
  readonly corridorLabel: string;
  readonly salience: number;
}

export interface ReeferTelemetryPacket {
  readonly frozenZoneTempC: number;
  readonly chilledZoneTempC: number;
  readonly targetFrozenC?: number;
  readonly targetChilledC?: number;
  readonly driftThresholdC?: number;
}

export interface ReeferLedState {
  readonly frozenColorHex: '#22C55E' | '#F59E0B';
  readonly chilledColorHex: '#22C55E' | '#F59E0B';
  readonly isNominal: boolean;
}

export interface DispatchClipboardSummary {
  readonly dispatchId: string;
  readonly carrierParodyName: '橘皮智取店' | '山貓宅急送' | '台灣海鷗通' | '東華郵務' | '東榮貨運';
  readonly routeTitle: string;
  readonly parcelCount: number;
  readonly payloadKg: number;
}

export type ContextualPromptId = 'instant_recovery' | 'reverse_mirror' | null;

export interface HudSubtractionSnapshot {
  readonly hudVisible: boolean;
  readonly debugPillsVisible: boolean;
  readonly digitalCluster2dVisible: boolean;
  readonly keybindLegendVisible: boolean;
  readonly activeToastText: string | null;
  readonly contextualPrompt: ContextualPromptId;
  readonly reeferLeds: ReeferLedState;
  readonly lastRouteGuidance: RouteGuidancePacket | null;
}

export interface HudSubtractionControllerOptions {
  readonly initialHudVisible?: boolean;
  readonly initialDebugVisible?: boolean;
  readonly accessibility2dClusterOverride?: boolean;
  /** When true (crucible/playtest overlay mode), map CourierHud DOM panels into the 1P subtraction layer. */
  readonly crucibleHudSubtraction?: boolean;
  /** Attach window-level F3 / Enter / Gamepad-A hooks (default true). */
  readonly attachKeyboardHooks?: boolean;
  readonly onGpsCradleUpdate?: (packet: RouteGuidancePacket) => void;
  readonly onReeferLedUpdate?: (leds: ReeferLedState) => void;
  readonly onSinglePressDispatchAccepted?: (summary: DispatchClipboardSummary) => void;
}

export const KEYBIND_AUTO_FADE_SPEED_KMH = 8.0;
export const DISPATCH_TOAST_DURATION_MS = 3500;
export const REEFER_LED_NOMINAL_HEX = '#22C55E' as const;
export const REEFER_LED_DRIFT_HEX = '#F59E0B' as const;

const DEBUG_PILL_SELECTORS = '[data-hud-role="debug-pill"], .hud-debug-pill, #hud-telemetry-bar';
const CLUSTER_2D_SELECTORS = '[data-hud-role="digital-cluster-2d"], .hud-speed-rpm-pill, #hud-2d-cluster';
const KEYBIND_LEGEND_SELECTORS = '[data-hud-role="keybind-legend"], .hud-keybind-legend, #hud-keybinds';
const LEGACY_MODAL_SELECTORS = '[data-hud-role="dispatch-modal-chain"], .dispatch-confirm-modal';
const HUD_ROOT_SELECTORS = '[data-hud-role="hud-root"], #hud-overlay-root';

export class HudSubtractionController {
  private hudVisible: boolean;
  private debugPillsVisible: boolean;
  private accessibility2dClusterOverride: boolean;
  private isCockpit1P = true;
  private keybindLegendVisible = true;
  private stationaryHoldSec = 2.0;

  private activeToastText: string | null = null;
  private toastRemainingMs = 0;
  private contextualPrompt: ContextualPromptId = null;
  private contextualPromptRemainingMs = 0;

  private pendingDispatch: DispatchClipboardSummary | null = null;
  private gamepadConfirmLatch = false;

  private reeferLeds: ReeferLedState = {
    frozenColorHex: REEFER_LED_NOMINAL_HEX,
    chilledColorHex: REEFER_LED_NOMINAL_HEX,
    isNominal: true,
  };
  private lastRouteGuidance: RouteGuidancePacket | null = null;

  private toastElement: HTMLElement | null = null;
  private promptElement: HTMLElement | null = null;
  private ledBadgeElement: HTMLElement | null = null;
  private keydownHandler: ((ev: KeyboardEvent) => void) | null = null;

  private readonly onGpsCradleUpdate?: (packet: RouteGuidancePacket) => void;
  private readonly onReeferLedUpdate?: (leds: ReeferLedState) => void;
  private readonly onSinglePressDispatchAccepted?: (summary: DispatchClipboardSummary) => void;
  private readonly crucibleHudSubtraction: boolean;
  private readonly attachKeyboardHooks: boolean;
  private debugTelemetryElement: HTMLElement | null = null;
  private debugTelemetryText = 'GF TELEMETRY';

  public constructor(options: HudSubtractionControllerOptions = {}) {
    this.hudVisible = options.initialHudVisible ?? true;
    this.debugPillsVisible = options.initialDebugVisible ?? false;
    this.accessibility2dClusterOverride = options.accessibility2dClusterOverride ?? false;
    this.onGpsCradleUpdate = options.onGpsCradleUpdate;
    this.onReeferLedUpdate = options.onReeferLedUpdate;
    this.onSinglePressDispatchAccepted = options.onSinglePressDispatchAccepted;
    this.crucibleHudSubtraction = options.crucibleHudSubtraction ?? false;
    this.attachKeyboardHooks = options.attachKeyboardHooks ?? true;

    this.mountMinimalOverlayNodes();
    if (this.attachKeyboardHooks) this.attachKeyboardListeners();
    this.syncDomVisibility();
  }

  public setHudVisible(visible: boolean): void {
    this.hudVisible = visible;
    this.syncDomVisibility();
  }

  public setDebugTelemetryText(text: string): void {
    this.debugTelemetryText = text;
    if (this.debugTelemetryElement) this.debugTelemetryElement.textContent = text;
  }

  public isHudVisible(): boolean {
    return this.hudVisible;
  }

  public toggleDebugTelemetryPills(force?: boolean): boolean {
    this.debugPillsVisible = typeof force === 'boolean' ? force : !this.debugPillsVisible;
    this.syncDomVisibility();
    return this.debugPillsVisible;
  }

  public setCameraPerspective(isCockpit1P: boolean): void {
    if (this.isCockpit1P !== isCockpit1P) {
      this.isCockpit1P = isCockpit1P;
      this.syncDomVisibility();
    }
  }

  public setAccessibilityClusterOverride(enabled: boolean): void {
    this.accessibility2dClusterOverride = enabled;
    this.syncDomVisibility();
  }

  public pushRouteGuidance(packet: RouteGuidancePacket): void {
    this.lastRouteGuidance = packet;
    this.onGpsCradleUpdate?.(packet);
  }

  public pushReeferStatus(packet: ReeferTelemetryPacket): ReeferLedState {
    const targetFrozen = packet.targetFrozenC ?? -18.0;
    const targetChilled = packet.targetChilledC ?? 4.0;
    const driftLimit = packet.driftThresholdC ?? 1.5;

    const frozenOk = Math.abs(packet.frozenZoneTempC - targetFrozen) <= driftLimit;
    const chilledOk = Math.abs(packet.chilledZoneTempC - targetChilled) <= driftLimit;

    this.reeferLeds = {
      frozenColorHex: frozenOk ? REEFER_LED_NOMINAL_HEX : REEFER_LED_DRIFT_HEX,
      chilledColorHex: chilledOk ? REEFER_LED_NOMINAL_HEX : REEFER_LED_DRIFT_HEX,
      isNominal: frozenOk && chilledOk,
    };

    if (this.ledBadgeElement) {
      const dots = this.ledBadgeElement.querySelectorAll<HTMLElement>('[data-led-zone]');
      if (dots[0]) dots[0].style.backgroundColor = this.reeferLeds.frozenColorHex;
      if (dots[1]) dots[1].style.backgroundColor = this.reeferLeds.chilledColorHex;
    }

    this.onReeferLedUpdate?.(this.reeferLeds);
    return this.reeferLeds;
  }

  public stageDispatchForSinglePress(summary: DispatchClipboardSummary): void {
    this.pendingDispatch = summary;
    this.applySelectorVisibility(LEGACY_MODAL_SELECTORS, false);
  }

  public confirmDispatchSinglePress(explicitSummary?: DispatchClipboardSummary): DispatchClipboardSummary | null {
    const summary = explicitSummary ?? this.pendingDispatch;
    if (!summary) return null;
    this.pendingDispatch = null;
    this.applySelectorVisibility(LEGACY_MODAL_SELECTORS, false);

    const toastCopy = `${summary.carrierParodyName} · ${summary.routeTitle}（${summary.parcelCount} 件・${Math.round(summary.payloadKg)} kg）已簽收出發`;
    this.showClipboardToast(toastCopy, DISPATCH_TOAST_DURATION_MS);
    this.onSinglePressDispatchAccepted?.(summary);
    return summary;
  }

  public showClipboardToast(message: string, durationMs = DISPATCH_TOAST_DURATION_MS): void {
    this.activeToastText = message;
    this.toastRemainingMs = Math.max(250, durationMs);
    if (this.toastElement) {
      this.toastElement.textContent = message;
    }
    this.syncDomVisibility();
  }

  public notifyContextualPrompt(prompt: ContextualPromptId, durationMs = 2600): void {
    this.contextualPrompt = prompt;
    this.contextualPromptRemainingMs = prompt ? Math.max(250, durationMs) : 0;
    if (this.promptElement) {
      if (prompt === 'instant_recovery') {
        this.promptElement.textContent = '[R] 即時復位至最近駐點';
      } else if (prompt === 'reverse_mirror') {
        this.promptElement.textContent = '[Gear R] 左後視鏡倒車靠台視角已啟用';
      } else {
        this.promptElement.textContent = '';
      }
    }
    this.syncDomVisibility();
  }

  public updateFrame(params: {
    readonly speedKmh: number;
    readonly isCockpit1P: boolean;
    readonly isReverse: boolean;
    readonly isStalledOrPinned?: boolean;
    readonly dtSec: number;
  }): void {
    const dtMs = Math.max(0, params.dtSec * 1000);
    let visibilityDirty = this.isCockpit1P !== params.isCockpit1P;
    this.isCockpit1P = params.isCockpit1P;

    if (params.speedKmh > KEYBIND_AUTO_FADE_SPEED_KMH) {
      this.stationaryHoldSec = 0;
      if (this.keybindLegendVisible) {
        this.keybindLegendVisible = false;
        visibilityDirty = true;
      }
    } else {
      this.stationaryHoldSec += params.dtSec;
      if (this.stationaryHoldSec >= 1.2 && !this.keybindLegendVisible) {
        this.keybindLegendVisible = true;
        visibilityDirty = true;
      }
    }

    if (params.isStalledOrPinned && this.contextualPrompt !== 'instant_recovery') {
      this.notifyContextualPrompt('instant_recovery', 2800);
    } else if (params.isReverse && this.contextualPrompt === null) {
      this.notifyContextualPrompt('reverse_mirror', 1800);
    } else if (!params.isReverse && this.contextualPrompt === 'reverse_mirror') {
      this.contextualPrompt = null;
      this.contextualPromptRemainingMs = 0;
      visibilityDirty = true;
    }

    if (this.toastRemainingMs > 0) {
      this.toastRemainingMs = Math.max(0, this.toastRemainingMs - dtMs);
      if (this.toastRemainingMs === 0 && this.activeToastText !== null) {
        this.activeToastText = null;
        visibilityDirty = true;
      }
    }

    if (this.contextualPromptRemainingMs > 0) {
      this.contextualPromptRemainingMs = Math.max(0, this.contextualPromptRemainingMs - dtMs);
      if (this.contextualPromptRemainingMs === 0 && this.contextualPrompt !== null) {
        this.contextualPrompt = null;
        visibilityDirty = true;
      }
    }

    this.pollGamepadSinglePressDispatch();

    if (visibilityDirty) {
      this.syncDomVisibility();
    }
  }

  public getSnapshot(): HudSubtractionSnapshot {
    const digitalCluster2dVisible = this.hudVisible && (!this.isCockpit1P || this.accessibility2dClusterOverride);
    return {
      hudVisible: this.hudVisible,
      debugPillsVisible: this.hudVisible && this.debugPillsVisible,
      digitalCluster2dVisible,
      keybindLegendVisible: this.hudVisible && this.keybindLegendVisible,
      activeToastText: this.hudVisible ? this.activeToastText : null,
      contextualPrompt: this.hudVisible ? this.contextualPrompt : null,
      reeferLeds: this.reeferLeds,
      lastRouteGuidance: this.lastRouteGuidance,
    };
  }

  public dispose(): void {
    if (typeof window !== 'undefined' && this.keydownHandler) {
      window.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
    this.toastElement?.remove();
    this.promptElement?.remove();
    this.ledBadgeElement?.remove();
    this.debugTelemetryElement?.remove();
    this.toastElement = null;
    this.promptElement = null;
    this.ledBadgeElement = null;
    this.debugTelemetryElement = null;
  }

  private mountMinimalOverlayNodes(): void {
    if (typeof document === 'undefined' || !document.body) return;

    const toast = document.createElement('div');
    toast.setAttribute('data-gf-hud', 'clipboard-toast');
    Object.assign(toast.style, {
      position: 'fixed',
      top: '58px',
      right: '14px',
      maxWidth: '72vw',
      whiteSpace: 'normal',
      textAlign: 'right',
      zIndex: '40',
      padding: '10px 16px',
      borderRadius: '8px',
      background: 'rgba(18, 24, 32, 0.88)',
      borderLeft: '4px solid #F59E0B',
      color: '#F8FAFC',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: 'clamp(14px, 1.05vw, 20px)',
      fontWeight: '600',
      letterSpacing: '0.02em',
      pointerEvents: 'none',
      transition: 'opacity 180ms ease-out',
      opacity: '0',
      visibility: 'hidden',
    });
    document.body.appendChild(toast);
    this.toastElement = toast;

    const prompt = document.createElement('div');
    prompt.setAttribute('data-gf-hud', 'contextual-prompt');
    Object.assign(prompt.style, {
      position: 'fixed',
      bottom: '10.5vh',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '40',
      padding: '7px 14px',
      borderRadius: '6px',
      background: 'rgba(15, 23, 42, 0.82)',
      border: '1px solid rgba(248, 250, 252, 0.22)',
      color: '#E2E8F0',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      fontSize: 'clamp(13px, 0.95vw, 18px)',
      fontWeight: '600',
      pointerEvents: 'none',
      transition: 'opacity 160ms ease-out',
      opacity: '0',
      visibility: 'hidden',
    });
    document.body.appendChild(prompt);
    this.promptElement = prompt;

    const ledWrap = document.createElement('div');
    ledWrap.setAttribute('data-gf-hud', 'diegetic-reefer-leds');
    Object.assign(ledWrap.style, {
      position: 'fixed',
      top: '36%',
      left: '26%',
      zIndex: '38',
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      padding: '4px 8px',
      borderRadius: '999px',
      background: 'rgba(15, 23, 42, 0.72)',
      border: '1px solid rgba(255, 255, 255, 0.14)',
      pointerEvents: 'none',
    });
    for (let i = 0; i < 2; i += 1) {
      const dot = document.createElement('span');
      dot.setAttribute('data-led-zone', i === 0 ? 'frozen' : 'chilled');
      Object.assign(dot.style, {
        width: '8px',
        height: '8px',
        borderRadius: '50%',
        backgroundColor: REEFER_LED_NOMINAL_HEX,
        display: 'inline-block',
      });
      ledWrap.appendChild(dot);
    }
    document.body.appendChild(ledWrap);
    this.ledBadgeElement = ledWrap;

    const debugEl = document.createElement('div');
    debugEl.setAttribute('data-gf-hud', 'debug-telemetry-overlay');
    Object.assign(debugEl.style, {
      position: 'fixed',
      top: '14px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '41',
      padding: '5px 12px',
      borderRadius: '999px',
      background: 'rgba(8, 15, 22, 0.86)',
      border: '1px solid rgba(111, 230, 188, 0.55)',
      color: '#a7f3d0',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: '11px',
      fontWeight: '600',
      letterSpacing: '0.02em',
      pointerEvents: 'none',
      whiteSpace: 'nowrap',
      opacity: '0',
      visibility: 'hidden',
    });
    debugEl.textContent = this.debugTelemetryText;
    document.body.appendChild(debugEl);
    this.debugTelemetryElement = debugEl;
  }

  private attachKeyboardListeners(): void {
    if (typeof window === 'undefined') return;
    this.keydownHandler = (ev: KeyboardEvent) => {
      if (ev.code === 'F3') {
        ev.preventDefault();
        this.toggleDebugTelemetryPills();
      } else if (ev.code === 'Enter' && this.pendingDispatch) {
        ev.preventDefault();
        this.confirmDispatchSinglePress();
      }
    };
    window.addEventListener('keydown', this.keydownHandler);
  }

  private pollGamepadSinglePressDispatch(): void {
    if (!this.pendingDispatch || typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }
    let pads: (Gamepad | null)[];
    try {
      pads = navigator.getGamepads();
    } catch {
      return;
    }
    let pressed = false;
    for (let i = 0; i < pads.length; i += 1) {
      const pad = pads[i];
      if (pad?.connected && pad.buttons[0]?.pressed) {
        pressed = true;
        break;
      }
    }
    if (pressed && !this.gamepadConfirmLatch) {
      this.gamepadConfirmLatch = true;
      this.confirmDispatchSinglePress();
    } else if (!pressed) {
      this.gamepadConfirmLatch = false;
    }
  }

  private syncDomVisibility(): void {
    const showHud = this.hudVisible;
    const showDebug = showHud && this.debugPillsVisible;
    const showCluster2d = showHud && (!this.isCockpit1P || this.accessibility2dClusterOverride);
    const showKeybinds = showHud && this.keybindLegendVisible;

    this.applySelectorVisibility(HUD_ROOT_SELECTORS, showHud);
    const showCourierHud = showHud && !(this.crucibleHudSubtraction && this.isCockpit1P);
    this.applySelectorVisibility('#courierHudRoot', showCourierHud);
    this.applySelectorVisibility(DEBUG_PILL_SELECTORS, showDebug);
    this.applySelectorVisibility(CLUSTER_2D_SELECTORS, showCluster2d);
    this.applySelectorVisibility(KEYBIND_LEGEND_SELECTORS, showKeybinds);

    if (this.toastElement) {
      const toastOn = showHud && this.activeToastText !== null && this.toastRemainingMs > 0;
      this.toastElement.style.opacity = toastOn ? '1' : '0';
      this.toastElement.style.visibility = toastOn ? 'visible' : 'hidden';
    }
    if (this.promptElement) {
      const promptOn = showHud && this.contextualPrompt !== null && this.contextualPromptRemainingMs > 0;
      this.promptElement.style.opacity = promptOn ? '1' : '0';
      this.promptElement.style.visibility = promptOn ? 'visible' : 'hidden';
    }
    if (this.ledBadgeElement) {
      const showLeds = showHud && this.isCockpit1P;
      this.ledBadgeElement.style.opacity = showLeds ? '1' : '0';
      this.ledBadgeElement.style.visibility = showLeds ? 'visible' : 'hidden';
    }
    if (this.debugTelemetryElement) {
      this.debugTelemetryElement.textContent = this.debugTelemetryText;
      this.debugTelemetryElement.style.opacity = showDebug ? '1' : '0';
      this.debugTelemetryElement.style.visibility = showDebug ? 'visible' : 'hidden';
    }
  }

  private applySelectorVisibility(selector: string, visible: boolean): void {
    if (typeof document === 'undefined') return;
    const nodes = document.querySelectorAll<HTMLElement>(selector);
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      el.setAttribute('data-gf-hidden', visible ? '0' : '1');
      el.style.opacity = visible ? '' : '0';
      el.style.visibility = visible ? '' : 'hidden';
      el.style.pointerEvents = visible ? '' : 'none';
    }
  }
}
