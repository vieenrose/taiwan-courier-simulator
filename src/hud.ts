import type { World } from "./world";
import type { JobState } from "./jobs";
import type { RoutePreference, RouteResult, RoadRouteCode } from "./world/roadGraph";
import type { NextTurnHint } from "./systems/simSession";
import { keyLabel, type ProfileData, type Keybinds } from "./profile";
import { relativeBearingRad } from "./engine/coords";
import { resolveAssetUrl } from "./engine/assetManager";
import type { TransmissionMode } from "./physics/drivetrainModel";
import type { BlinkerState } from "./physics/vehiclePhysics";
import type { CabSeatConfig } from "./engine/cameraRig";
import type { HudMirrorMode } from "./truck/mirrorSystem";
import { TRAILER_VARIANT_SPECS, type TrailerVariant } from "./truck/trailerVariants";
import type { WiperMode } from "./truck";
import { DISTANCE_SCALE_KM } from "./sim";

export interface HudSettingsHandlers {
  onVolume(v: number): void;
  onMuted(m: boolean): void;
  onDefaultCamera(m: string): void;
  onLowfx(v: boolean): void;
  onQuality(q: "low" | "medium" | "high"): void;
  onShowFps(v: boolean): void;
  onTransmissionMode?(m: TransmissionMode): void;
  onGamepadDeadzone?(v: number): void;
  onSteeringNonLinearity?(v: number): void;
  onSteeringFollowLook?(v: boolean): void;
  onCabSeat?(seat: Partial<CabSeatConfig>): void;
  onResetCabSeat?(): void;
  onTrailerVariant?(variant: TrailerVariant): void;
  onCycleHudMirrors?(): void;
  onToggleSeatAdjust?(open?: boolean): void;
  onResetProfile(): void;
  onPhoto(): void;
  onSnapshot(): void;
  onCaptureStart(action: keyof Keybinds | null): void;
  onRoutePreference?(pref: RoutePreference): void;
  onToggleWorldMap?(open: boolean): void;
}

export const BIND_ACTIONS: { id: keyof Keybinds; label: string }[] = [
  { id: "throttle", label: "油門 Throttle" },
  { id: "brake", label: "煞車/倒車 Brake·Rev" },
  { id: "steerLeft", label: "左轉 Steer left" },
  { id: "steerRight", label: "右轉 Steer right" },
  { id: "handbrake", label: "手煞車 Handbrake" },
  { id: "couple", label: "連結/脫鉤 Couple" },
  { id: "retarderUp", label: "液壓減速+ Retarder+" },
  { id: "retarderDown", label: "液壓減速- Retarder-" },
  { id: "cruiseToggle", label: "定速巡航 Cruise" },
  { id: "cruiseUp", label: "定速 +5 CC +" },
  { id: "cruiseDown", label: "定速 -5 CC -" },
  { id: "transmissionMode", label: "自/手排 Auto/Seq" },
  { id: "shiftUp", label: "升檔 Shift up" },
  { id: "shiftDown", label: "降檔 Shift down" },
  { id: "blinkerLeft", label: "左方向燈 Signal L" },
  { id: "blinkerRight", label: "右方向燈 Signal R" },
  { id: "hazards", label: "雙黃警示 Hazards" },
  { id: "lights", label: "車燈 Lights" },
  { id: "wipers", label: "雨刷 Wipers" },
  { id: "hudMirrors", label: "虛擬鏡 HUD Mirrors" },
  { id: "seatAdjust", label: "座椅FOV Seat/FOV" },
  { id: "lookCenter", label: "視角置中 Center look" },
  { id: "camera", label: "鏡頭切換 Camera" },
  { id: "interact", label: "裝卸/服務 Interact" },
  { id: "worldMap", label: "公路地圖 Map" },
  { id: "horn", label: "喇叭 Horn" },
  { id: "mute", label: "引擎靜音 Mute" },
  { id: "photo", label: "照片模式 Photo" },
  { id: "reset", label: "重置回馬路 Reset" },
  { id: "pause", label: "暫停設定 Pause" },
];

export interface TouchInput { left: boolean; right: boolean; up: boolean; down: boolean; handbrake: boolean }

export interface HudSnapshot {
  speedKmh: number; gear: string; rpm: number;
  money: number;
  job: JobState;
  targetX: number; targetZ: number;
  truckX: number; truckZ: number; truckYaw: number;
  distanceKmShown: number;
  offroad: boolean; wrongWay: boolean; hit: boolean;
  loadingProgress: number; // 0..1, 0 = not loading
  prompt: string;
  cameraMode: string;
  // Sim cluster
  fuelLitres?: number; fuelCapacityLitres?: number;
  truckDamagePct?: number; fatiguePct?: number; cargoDamagePct?: number;
  // Phase-1 RoadGraph GPS & Elevation telemetry
  activeRoute?: RouteResult | null;
  routePreference?: RoutePreference;
  nextTurn?: NextTurnHint | null;
  currentRouteCode?: RoadRouteCode | null;
  currentRoadSpeedLimit?: number | null;
  gradePct?: number;
  elevationM?: number;
  // Phase-2 Heavy-Rig Physics, Drivetrain, Air Brakes, Retarder, Coupling & Signals
  transmissionMode?: TransmissionMode;
  turboBar?: number;
  airPressureBar?: number;
  lowAirWarning?: boolean;
  retarderStage?: 0 | 1 | 2 | 3;
  cruiseEnabled?: boolean;
  cruiseTargetKmh?: number;
  handbrake?: boolean;
  coupled?: boolean;
  cargoMassTonnes?: number;
  totalMassTonnes?: number;
  blinker?: BlinkerState;
  blinkerFlashOn?: boolean;
  lightsOn?: boolean;
  jackknifeWarning?: boolean;
  // Phase-3 Realistic View (4 GLB trailers, wipers, F2 virtual HUD mirrors)
  trailerVariant?: TrailerVariant;
  wiperMode?: WiperMode;
  hudMirrorMode?: HudMirrorMode;
}

const CSS = `
#tts-ui{position:fixed;inset:0;pointer-events:none;font-family:system-ui,-apple-system,"Noto Sans TC","Microsoft JhengHei",sans-serif;color:#fff;z-index:10}
#tts-ui .panel{background:rgba(10,22,32,.76);border:1px solid rgba(255,255,255,.18);border-radius:12px;backdrop-filter:blur(6px);box-shadow:0 4px 18px rgba(0,0,0,.35)}
#jobPanel{position:absolute;top:14px;left:14px;padding:10px 14px;max-width:350px}
#jobPhase{font-size:12px;letter-spacing:.08em;color:#8fd6a0;font-weight:700}
#jobTitle{font-size:18px;font-weight:800;margin:2px 0}
#jobSub{font-size:13px;opacity:.92;line-height:1.4}
#jobDist{font-size:13px;color:#ffd98a;font-weight:700;margin-top:2px}
#arrowWrap{display:flex;align-items:center;gap:8px;margin-top:6px;font-size:20px}
#navArrow{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;color:#ffb347;transition:transform .08s linear;filter:drop-shadow(0 0 6px rgba(255,160,40,.85))}
#gpsTurn{margin-top:6px;padding:5px 9px;border-radius:8px;background:rgba(14,56,42,.72);border:1px solid rgba(110,220,160,.32);font-size:12px;display:flex;align-items:center;gap:7px;line-height:1.3}
#gpsTurnIcon{font-size:16px;font-weight:900;color:#7ef5b5;min-width:18px;text-align:center}
#gpsElev{font-size:11px;color:#b8d7e8;margin-top:4px;display:flex;justify-content:space-between;gap:10px;opacity:.9}
#moneyPanel{position:absolute;top:14px;right:14px;padding:8px 12px;text-align:right}
#money{font-size:21px;font-weight:800;color:#ffd98a}
#minimapWrap{position:absolute;top:74px;right:14px;pointer-events:auto;cursor:pointer}
#minimap{display:block;border-radius:12px;border:1px solid rgba(255,255,255,.28);background:rgba(8,30,20,.82);box-shadow:0 4px 16px rgba(0,0,0,.4)}
#mapHintPill{position:absolute;bottom:6px;right:7px;font-size:10px;font-weight:700;background:rgba(10,22,32,.82);border:1px solid rgba(255,255,255,.28);padding:2px 6px;border-radius:6px;color:#ffd98a;pointer-events:none}
#dash{position:absolute;right:16px;bottom:16px;padding:11px 15px;text-align:right;min-width:248px}
#dashTopRow{display:flex;align-items:center;justify-content:space-between;gap:10px}
#sigWrap{display:flex;align-items:center;gap:6px}
.sigArrow{font-size:18px;font-weight:900;color:rgba(255,255,255,.18);padding:2px 5px;border-radius:6px;background:rgba(255,255,255,.05);line-height:1;transition:color .06s,background .06s}
.sigArrow.lit{color:#ffb300;background:rgba(255,179,0,.22);text-shadow:0 0 10px rgba(255,180,20,.95)}
#speedWrap{display:flex;align-items:baseline;gap:5px}
#speed{font-size:40px;font-weight:900;line-height:1;font-variant-numeric:tabular-nums}
#speedUnit{font-size:13px;opacity:.8;font-weight:600}
#gearRow{font-size:14px;margin-top:3px;color:#bcd6f5;font-weight:700;display:flex;justify-content:space-between;align-items:center;gap:8px}
#gear{color:#7ef5b5;font-size:16px;font-weight:900;min-width:34px;display:inline-block}
#rpmBarWrap{height:7px;background:rgba(255,255,255,.15);border-radius:4px;margin-top:6px;overflow:hidden}
#rpmBar{height:100%;width:20%;background:linear-gradient(90deg,#3fae5a,#e8c832,#d8452e);transition:width .08s}
#rigPills{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:5px;margin-top:7px}
.rigPill{font-size:11px;font-weight:800;padding:2px 7px;border-radius:6px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.16);color:#c9d8e8;font-variant-numeric:tabular-nums}
.rigPill.activeAmber{background:rgba(245,158,11,.28);border-color:#fbbf24;color:#fde68a}
.rigPill.activeCyan{background:rgba(14,165,233,.28);border-color:#38bdf8;color:#bae6fd}
.rigPill.activeRed{background:rgba(220,38,38,.36);border-color:#f87171;color:#fecaca}
.rigPill.activeGold{background:rgba(250,204,21,.22);border-color:#fde047;color:#fef08a}
#massRow{font-size:11.5px;margin-top:6px;color:#b8d7e8;display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:700}
#camMode{font-size:11px;opacity:.76;margin-top:5px}
#fuelRow,#fatigueRow{display:flex;align-items:center;gap:7px;font-size:12px;margin-top:7px;color:#d7e6f5}
#fuelBarWrap,#fatigueBarWrap{flex:1;height:6px;background:rgba(255,255,255,.15);border-radius:3px;overflow:hidden}
#fuelBar{height:100%;background:#4ade80;width:100%}
#fuelBar.low{background:#e8452e}
#fatigueBar{height:100%;background:#7a9a5a;width:0%}
#dmgRow{font-size:12px;margin-top:5px;color:#ffb347;font-weight:700}
#fatigueVignette{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 140px 40px rgba(10,5,2,.92);opacity:0}
#centerMsg{position:absolute;left:50%;top:16%;transform:translateX(-50%);font-size:22px;font-weight:800;text-align:center;text-shadow:0 2px 10px rgba(0,0,0,.7);max-width:80vw}
#prompt{position:absolute;left:50%;bottom:21%;transform:translateX(-50%);font-size:17px;font-weight:700;background:rgba(10,22,32,.78);padding:8px 16px;border-radius:10px;border:1px solid rgba(255,255,255,.2)}
#warn{position:absolute;left:50%;bottom:30%;transform:translateX(-50%);font-size:19px;font-weight:900;color:#ff6b5e;text-shadow:0 2px 8px #000;letter-spacing:.05em}
#loadWrap{position:absolute;left:50%;bottom:15%;transform:translateX(-50%);width:260px;height:12px;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.35);border-radius:6px;overflow:hidden;display:none}
#loadBar{height:100%;width:0%;background:linear-gradient(90deg,#38d986,#ffd98a)}
#toast{position:absolute;left:50%;top:76px;transform:translateX(-50%);background:rgba(12,48,30,.92);border:1px solid #57d68a;padding:9px 18px;border-radius:10px;font-size:15px;font-weight:700;opacity:0;transition:opacity .25s;text-align:center;max-width:84vw}
#toast.warn{background:rgba(70,28,16,.92);border-color:#ff8a75}
#startScreen{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 40%,rgba(12,34,48,.78),rgba(5,12,20,.93));pointer-events:auto;z-index:20}
#startCard{max-width:560px;width:92vw;padding:28px 30px;text-align:center;background:rgba(10,22,34,.88);border:1px solid rgba(255,255,255,.22);border-radius:18px;box-shadow:0 16px 48px rgba(0,0,0,.55)}
#startCard h1{margin:0;font-size:32px;letter-spacing:.03em}
#startCard h2{margin:4px 0 14px;font-size:15px;font-weight:600;color:#9cd6b0}
#startCard p{font-size:14px;line-height:1.55;opacity:.92;margin:8px 0 16px}
#controlsGrid{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;text-align:left;font-size:13px;background:rgba(255,255,255,.06);padding:12px 16px;border-radius:10px;margin-bottom:18px}
#controlsGrid b{color:#ffd98a}
.bigBtn{pointer-events:auto;background:linear-gradient(180deg,#25a85b,#197a42);color:#fff;border:2px solid #6be39a;font-size:19px;font-weight:900;padding:12px 34px;border-radius:12px;cursor:pointer;box-shadow:0 6px 20px rgba(20,120,60,.45)}
.bigBtn:hover{filter:brightness(1.08)}
#padStatus{margin-top:12px;font-size:12px;color:#9cd6b0;min-height:16px}
#summary{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(5,14,22,.68);pointer-events:auto;z-index:18}
#summaryCard{background:rgba(10,24,36,.95);border:1px solid #6be39a;border-radius:16px;padding:26px 32px;text-align:center;max-width:440px;width:90vw;box-shadow:0 14px 40px rgba(0,0,0,.6)}
#summaryCard h2{margin:0 0 10px;color:#7ef5b5;font-size:25px}
#paused{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(5,12,20,.72);pointer-events:auto;z-index:19}
#settingsCard{max-width:800px;width:94vw;max-height:92vh;overflow:auto;padding:12px 20px;text-align:left;font-size:12.5px}
#settingsCard h2{margin:0 0 2px;font-size:18px;text-align:center}
#settingsCard h3{margin:8px 0 4px;font-size:12.5px;color:#8fd6a0;letter-spacing:.05em}
.setCols{display:grid;grid-template-columns:1fr 1fr;gap:2px 18px}
.setRow{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:3px 0}
.setRow label{opacity:.95;font-size:12px}
.setRow input[type=range]{width:124px;accent-color:#57d68a}
.setRow .valTag{font-family:ui-monospace,monospace;font-size:11.5px;color:#ffd98a;min-width:34px;text-align:right}
.setRow select{background:#12283a;color:#fff;border:1px solid rgba(255,255,255,.3);border-radius:6px;padding:2px 6px;font-size:12px}
.setRow input[type=checkbox]{width:16px;height:16px;accent-color:#57d68a}
#profileSummary{text-align:center;color:#ffd98a;font-weight:700;font-size:12.5px;margin:2px 0 4px}
#lowfxNote{font-size:11px;color:#ffb347;min-height:14px;margin-top:2px}
.bindGrid{display:grid;grid-template-columns:1fr auto 1fr auto;gap:3px 12px;align-items:center;font-size:11.5px}
.bindBtn{pointer-events:auto;background:#12283a;color:#ffd98a;border:1px solid rgba(255,255,255,.35);border-radius:6px;padding:2px 8px;font-family:ui-monospace,monospace;font-weight:800;font-size:11px;cursor:pointer;min-width:68px}
.bindBtn:hover{border-color:#57d68a}
.bindBtn.capturing{background:#7a4a12;color:#fff;border-color:#ffb347;animation:bindPulse 1s infinite alternate}
@keyframes bindPulse{from{opacity:.75}to{opacity:1}}
.setBtn{pointer-events:auto;background:#1d8a4a;color:#fff;border:2px solid #57d68a;font-size:14px;font-weight:800;padding:8px 16px;border-radius:10px;cursor:pointer}
.setBtn:hover{background:#27a856}
.setBtn.danger{background:#8a2a1d;border-color:#ff8a75}
.setBtnRow{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px}
#fpsCounter{position:absolute;top:10px;left:50%;transform:translateX(-50%);font-family:ui-monospace,monospace;font-size:12px;font-weight:700;background:rgba(8,14,20,.65);padding:3px 10px;border-radius:8px;display:none}
#photoBar{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);display:none;gap:10px;pointer-events:auto;background:rgba(10,22,32,.8);border:1px solid rgba(255,255,255,.25);border-radius:12px;padding:9px 14px;align-items:center;font-size:13px}
#tts-ui.photo #photoBar{display:flex}
#tts-ui.photo #jobPanel,#tts-ui.photo #moneyPanel,#tts-ui.photo #minimapWrap,#tts-ui.photo #dash,#tts-ui.photo #prompt,#tts-ui.photo #toast,#tts-ui.photo #warn,#tts-ui.photo #centerMsg,#tts-ui.photo #loadWrap,#tts-ui.photo #touch,#tts-ui.photo #fpsCounter,#tts-ui.photo #paused,#tts-ui.photo #fatigueVignette,#tts-ui.photo #worldMapModal,#tts-ui.photo #seatAdjustModal,#tts-ui.photo .hudMirrorTag{display:none !important}
#tts-ui.hud-mirrors-both #jobPanel{top:296px}
#tts-ui.hud-mirrors-both #moneyPanel,#tts-ui.hud-mirrors-right #moneyPanel{top:12px;left:50%;right:auto;transform:translateX(-50%)}
#tts-ui.hud-mirrors-both #minimapWrap,#tts-ui.hud-mirrors-right #minimapWrap{top:296px;right:14px}
.hudMirrorTag{position:absolute;top:268px;display:none;font-size:11px;font-weight:800;letter-spacing:.04em;color:#bfe6ff;background:rgba(8,18,28,.82);border:1px solid rgba(110,190,235,.38);padding:2px 8px;border-radius:6px;pointer-events:none}
#hudMirrorTagL{left:18px}
#hudMirrorTagR{right:18px}
#tts-ui.started.hud-mirrors-both #hudMirrorTagL,#tts-ui.started.hud-mirrors-both #hudMirrorTagR,#tts-ui.started.hud-mirrors-right #hudMirrorTagR{display:block}
#seatAdjustModal{position:absolute;top:50%;right:20px;transform:translateY(-50%);width:310px;display:none;flex-direction:column;gap:8px;padding:14px 16px;pointer-events:auto;z-index:22}
#seatAdjustModal h3{margin:0 0 4px;font-size:15px;color:#8fd6a0;display:flex;justify-content:space-between;align-items:center}
.seatRow{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px}
.seatRow input[type=range]{width:128px;accent-color:#34d399}
.seatVal{font-family:ui-monospace,monospace;font-size:11px;color:#ffd98a;min-width:48px;text-align:right}
#touch{position:absolute;inset:auto 0 0 0;display:none;justify-content:space-between;padding:0 10px 84px;pointer-events:none}
#tts-ui:not(.started) #jobPanel,#tts-ui:not(.started) #moneyPanel,#tts-ui:not(.started) #minimapWrap,#tts-ui:not(.started) #dash,#tts-ui:not(.started) #touch{display:none !important}
#touch .cluster{display:flex;gap:10px;pointer-events:none}
.tbtn{pointer-events:auto;width:62px;height:62px;border-radius:50%;background:rgba(255,255,255,.16);border:2px solid rgba(255,255,255,.45);color:#fff;font-size:24px;font-weight:900;display:flex;align-items:center;justify-content:center;user-select:none;-webkit-user-select:none;touch-action:none}
.tbtn:active{background:rgba(255,255,255,.35)}
body.tts-touch #touch{display:flex}
body.tts-touch #dash{bottom:158px}

/* ---- Interactive East Taiwan World Map (M Key) ---- */
#worldMapModal{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(4,12,20,.78);pointer-events:auto;z-index:25;backdrop-filter:blur(5px)}
#worldMapCard{width:min(1040px,95vw);background:rgba(9,22,32,.96);border:1px solid rgba(120,210,175,.38);border-radius:16px;padding:16px 20px;box-shadow:0 18px 54px rgba(0,0,0,.68);display:flex;flex-direction:column;gap:10px}
#wmHeader{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
#wmTitle{font-size:20px;font-weight:900;letter-spacing:.03em;color:#e6f6ee}
#wmTitle span{font-size:13px;font-weight:600;color:#8fd6a0;margin-left:8px}
#wmControls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.wmPrefBtn{pointer-events:auto;background:rgba(20,44,60,.85);color:#d8e8f2;border:1px solid rgba(255,255,255,.24);border-radius:8px;padding:6px 12px;font-size:13px;font-weight:700;cursor:pointer}
.wmPrefBtn:hover{border-color:#7ef5b5}
.wmPrefBtn.active{background:#187c49;color:#fff;border-color:#7ef5b5;box-shadow:0 0 10px rgba(72,220,140,.35)}
#wmCloseBtn{pointer-events:auto;background:rgba(130,42,32,.85);color:#fff;border:1px solid rgba(255,140,120,.55);border-radius:8px;padding:6px 12px;font-size:13px;font-weight:800;cursor:pointer}
#worldMapCanvas{width:100%;height:auto;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:#0b2330;display:block}
#wmFooter{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:12px;color:#c2dce8}
#wmLegend{display:flex;gap:14px;flex-wrap:wrap;align-items:center}
.wmDot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px;vertical-align:middle}
@media (max-width:640px){#jobPanel{max-width:230px}#jobTitle{font-size:15px}#minimap{width:130px;height:118px}#speed{font-size:32px}}
`;

export class Hud {
  root: HTMLDivElement;
  touch: TouchInput = { left: false, right: false, up: false, down: false, handbrake: false };
  private el: Record<string, HTMLElement> = {};
  private miniCtx: CanvasRenderingContext2D | null = null;
  private worldMapCtx: CanvasRenderingContext2D | null = null;
  private worldMapOpen = false;
  private lastSnapshot: HudSnapshot | null = null;
  private toastTimer = 0;
  private lastPhase = "";
  onStart: (() => void) | null = null;
  onNextJob: (() => void) | null = null;
  handlers: HudSettingsHandlers | null = null;
  private capturing: keyof Keybinds | null = null;
  private lastProfile: ProfileData | null = null;
  private resetArmed = false;
  private resetTimer = 0;
  private photoMode = false;
  private world: World;

  constructor(world: World) {
    this.world = world;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    const root = document.createElement("div");
    root.id = "tts-ui";
    root.innerHTML = `
      <div id="jobPanel" class="panel">
        <div id="jobPhase">前往裝貨區</div>
        <div id="jobTitle">—</div>
        <div id="jobSub">—</div>
        <div id="jobDist">—</div>
        <div id="gpsTurn" style="display:none"><span id="gpsTurnIcon">↑</span><span id="gpsTurnText">—</span></div>
        <div id="arrowWrap"><span id="navArrow"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2L20 21L12 16.5L4 21L12 2Z"/></svg></span><span id="navLabel" style="font-size:12px;opacity:.85">目的地方向</span></div>
        <div id="gpsElev"><span id="gpsRoadBadge">台11線</span><span id="gpsGradeText">海拔 12m · 坡度 0.0%</span></div>
      </div>
      <div id="moneyPanel" class="panel"><div style="font-size:11px;opacity:.8">總收入 EARNINGS</div><div id="money">NT$ 0</div></div>
      <div id="minimapWrap" title="按 M 開啟完整花東公路地圖"><canvas id="minimap" width="204" height="184"></canvas><span id="mapHintPill">M 地圖</span></div>
      <div id="dash" class="panel">
        <div id="dashTopRow">
          <div id="sigWrap"><span id="sigLeft" class="sigArrow">◀</span><span id="sigRight" class="sigArrow">▶</span></div>
          <div id="speedWrap"><span id="speed">0</span> <span id="speedUnit">km/h</span></div>
        </div>
        <div id="gearRow"><span>排檔 <span id="gear">N</span></span><span><span id="rpm">625</span> rpm</span></div>
        <div id="rpmBarWrap"><div id="rpmBar"></div></div>
        <div id="rigPills">
          <span class="rigPill" id="pillAir">💨 10.0 bar</span>
          <span class="rigPill" id="pillRet">RET 0</span>
          <span class="rigPill" id="pillCruise">CC --</span>
          <span class="rigPill" id="pillPark">P</span>
          <span class="rigPill" id="pillLights">💡</span>
        </div>
        <div id="massRow"><span id="coupleBadge">🔗 聯結 COUPLED</span><span id="cargoMassText">0t · 15.3t</span></div>
        <div id="fuelRow"><span>⛽</span><span id="fuelText">350 L</span><div id="fuelBarWrap"><div id="fuelBar"></div></div></div>
        <div id="fatigueRow"><span>😴</span><span id="fatigueText">0%</span><div id="fatigueBarWrap"><div id="fatigueBar"></div></div></div>
        <div id="dmgRow" style="display:none">🔧 <span id="dmgText"></span> · 📦貨損 <span id="cargoDmgText"></span></div>
        <div id="camMode">追逐鏡頭 CHASE (C)</div>
      </div>
      <div id="fatigueVignette"></div>
      <div id="fpsCounter">— FPS</div>
      <div id="photoBar"><span>📸 照片模式</span><button class="setBtn" id="snapshotBtn">⬇ 儲存截圖 Snapshot PNG</button><button class="setBtn" id="photoExitBtn">✕ 離開 (F / Esc)</button></div>
      <div id="centerMsg"></div>
      <div id="warn"></div>
      <div id="prompt" style="display:none"></div>
      <div id="loadWrap"><div id="loadBar"></div></div>
      <div id="toast"></div>
      <div id="touch">
        <div class="cluster"><div class="tbtn" data-k="left">◀</div><div class="tbtn" data-k="right">▶</div></div>
        <div class="cluster"><div class="tbtn" data-k="handbrake" style="font-size:13px">手煞車</div><div class="tbtn" data-k="down">▼</div><div class="tbtn" data-k="up">▲</div></div>
      </div>
      <div id="worldMapModal"><div id="worldMapCard">
        <div id="wmHeader">
          <div id="wmTitle">🗺 花東公路網地圖 <span>EAST TAIWAN · 台11線 + 台9線 + 台11甲 + 台30線</span></div>
          <div id="wmControls">
            <button class="wmPrefBtn active" id="wmPrefFastest" data-pref="fastest">⚡ 最快 Fastest</button>
            <button class="wmPrefBtn" id="wmPrefCoastal" data-pref="coastal">🌊 海岸線 台11線</button>
            <button class="wmPrefBtn" id="wmPrefValley" data-pref="valley">🌾 縱谷線 台9線</button>
            <button id="wmCloseBtn">✕ 關閉 (M)</button>
          </div>
        </div>
        <canvas id="worldMapCanvas" width="960" height="540"></canvas>
        <div id="wmFooter">
          <div id="wmStats">—</div>
          <div id="wmLegend">
            <span><i class="wmDot" style="background:#53d8ff"></i>台11線 海岸</span>
            <span><i class="wmDot" style="background:#7ce89e"></i>台9線 縱谷</span>
            <span><i class="wmDot" style="background:#f5bd52"></i>台11甲 / 台30線 山道</span>
            <span><i class="wmDot" style="background:#ffd447"></i>A* 導航路線</span>
            <span>⛽ 加油站</span>
          </div>
        </div>
      </div></div>
      <div id="summary"><div id="summaryCard">
        <h2>✅ 送達完成！DELIVERED</h2>
        <div id="sumCargo" style="font-size:16px"></div>
        <div id="sumPay" style="font-size:30px;font-weight:900;color:#ffd98a;margin:8px 0"></div>
        <div id="sumDetail" style="font-size:13px;opacity:.9"></div>
        <div style="margin-top:16px"><button class="bigBtn" id="nextJobBtn">下一份工作 (Enter)</button></div>
      </div></div>
      <div id="paused"><div id="settingsCard" class="panel">
        <h2>⏸ 暫停 · 駕駛與控制設定 PAUSED / ETS2 SETTINGS</h2>
        <div id="profileSummary">—</div>
        <h3>⚙ 駕駛物理與控制器 DRIVING &amp; STEERING</h3>
        <div class="setCols">
          <div class="setRow"><label>⚙ 變速箱模式 Transmission (G)</label><select id="setTransMode"><option value="auto">自動排檔 Real Automatic (A1–12)</option><option value="sequential">序列手排 Sequential (Shift/Ctrl)</option></select></div>
          <div class="setRow"><label>👀 轉向跟隨視角 Steer-follow cab look</label><input type="checkbox" id="setSteerFollow"></div>
          <div class="setRow"><label>🎯 轉向非線性 Non-linearity</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setSteerNL" min="1.0" max="2.5" step="0.05"><span class="valTag" id="valSteerNL">1.80×</span></div></div>
          <div class="setRow"><label>🎮 搖桿死區 Gamepad deadzone</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setPadDZ" min="0.06" max="0.25" step="0.01"><span class="valTag" id="valPadDZ">12%</span></div></div>
          <div class="setRow"><label>🔊 音量 Volume</label><input type="range" id="setVolume" min="0" max="1" step="0.01"></div>
          <div class="setRow"><label>🔇 靜音 Mute</label><input type="checkbox" id="setMuted"></div>
          <div class="setRow"><label>🎥 預設鏡頭 Default camera</label><select id="setCamera"><option value="chase">追逐鏡頭 Chase</option><option value="cab">駕駛艙 Cab</option></select></div>
          <div class="setRow"><label>📊 FPS 顯示 FPS counter</label><input type="checkbox" id="setShowFps"></div>
          <div class="setRow"><label>🖼 畫質 Quality <span style="opacity:.7;font-size:11px">(reload)</span></label><select id="setQuality"><option value="low">低 Low</option><option value="medium">中 Medium (PBR)</option><option value="high">高 High (+SSAO)</option></select></div>
          <div class="setRow"><label>✨ 低特效 Low FX <span style="opacity:.7;font-size:11px">(legacy)</span></label><input type="checkbox" id="setLowfx"></div>
          <div class="setRow"><label>🚛 拖車款式 Trailer GLB</label><select id="setTrailerVariant"><option value="reefer">冷凍冷藏廂式 Reefer</option><option value="container">40呎貨櫃板架 Container</option><option value="flatbed">綁帶平板車 Flatbed</option><option value="tipper">砂石傾卸車 Tipper</option></select></div>
          <div class="setRow"><label>📐 駕駛室視角 Cab FOV (F4)</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setCabFov" min="50" max="85" step="1"><span class="valTag" id="valCabFov">68°</span></div></div>
          <div class="setRow"><label>💺 座椅前後 Seat Fore/Aft</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setCabSeatZ" min="-0.20" max="0.20" step="0.01"><span class="valTag" id="valCabSeatZ">0.00m</span></div></div>
          <div class="setRow"><label>💺 座椅高低 Seat Height</label><div style="display:flex;align-items:center;gap:6px"><input type="range" id="setCabSeatY" min="-0.15" max="0.15" step="0.01"><span class="valTag" id="valCabSeatY">0.00m</span></div></div>
        </div>
        <div id="lowfxNote"></div>
        <h3>⌨ 鍵位綁定 ETS2 KEYBINDINGS <span style="font-weight:400;opacity:.8">— 1-6 鏡頭 · F2 虛擬後視鏡 · F4 座椅FOV · U 雨刷 · 滑鼠/右搖桿轉頭 · R 置中</span></h3>
        <div class="bindGrid" id="bindList"></div>
        <div class="setBtnRow"><button class="setBtn" id="seatAdjOpenBtn">💺 座椅/FOV調整 Seat (F4)</button><button class="setBtn" id="photoBtn">📸 照片模式 Photo mode (F)</button><button class="setBtn danger" id="resetProfileBtn">🗑 重置檔案 Reset profile</button></div>
        <div style="text-align:center;margin-top:8px;font-size:12px;opacity:.85">按 P / Esc 繼續駕駛 · Resume</div>
      </div></div>
      <div id="hudMirrorTagL" class="hudMirrorTag">F2 左後視鏡 LEFT RTT</div>
      <div id="hudMirrorTagR" class="hudMirrorTag">F2 右後視鏡 RIGHT RTT</div>
      <div id="seatAdjustModal" class="panel">
        <h3><span>💺 駕駛座與視角調整 SEAT / FOV (F4)</span><button class="setBtn" id="seatAdjCloseBtn" style="padding:2px 8px;font-size:11px">✕</button></h3>
        <div class="seatRow"><label>左右 Left / Right (X)</label><input type="range" id="f4SeatX" min="-0.15" max="0.15" step="0.01"><span class="seatVal" id="f4ValX">0.00m</span></div>
        <div class="seatRow"><label>上下 Down / Up (Y)</label><input type="range" id="f4SeatY" min="-0.15" max="0.15" step="0.01"><span class="seatVal" id="f4ValY">0.00m</span></div>
        <div class="seatRow"><label>前後 Back / Fwd (Z)</label><input type="range" id="f4SeatZ" min="-0.20" max="0.20" step="0.01"><span class="seatVal" id="f4ValZ">0.00m</span></div>
        <div class="seatRow"><label>視野角度 Cab FOV</label><input type="range" id="f4Fov" min="50" max="85" step="1"><span class="seatVal" id="f4ValFov">68°</span></div>
        <div class="setBtnRow" style="margin-top:6px"><button class="setBtn" id="f4ResetBtn" style="padding:5px 12px;font-size:12px">↺ 重設預設 Reset</button></div>
      </div>
      <div id="startScreen"><div id="startCard">
        <h1>🚛 臺灣貨運模擬器</h1>
        <h2>Taiwan Truck Simulator · 花東雙走廊公路網</h2>
        <p>駕駛 460hp 12速重型聯結車縱橫花東 ~30 km 真實路網：3D懸吊與氣壓煞車、3段液壓減速器、<br>實體第五輪連結拖車，翻越光豐公路與穿越玉長隧道，往返 8 座貨運站賺取 NT$！<br>
        Drive a 460 hp 12-speed heavy rig across East Taiwan's coastal cliffs, Rift Valley &amp; mountain passes.</p>
        <div id="controlsGrid">
          <b>W / S / A / D</b><span>油門 / 煞車 / 轉向 Drive</span>
          <b>Space / T</b><span>手煞車 / 連結脫鉤拖車</span>
          <b>B / V · K / = / -</b><span>液壓減速器 · 定速巡航</span>
          <b>G · Shift / Ctrl</b><span>自排/序列手排 · 升降檔</span>
          <b>[ / ] / X · L</b><span>左右方向燈 / 雙黃燈 · 車燈</span>
          <b>C · 滑鼠拖曳 / R</b><span>鏡頭切換 · 轉頭視角 / 置中</span>
          <b>M / E / F</b><span>花東地圖 / 裝卸服務 / 拍照</span>
          <b>P / Esc</b><span>暫停與完整設定 Settings</span>
        </div>
        <button class="bigBtn" id="startBtn">開始駕駛 START DRIVING</button>
        <div id="padStatus">支援鍵盤、滑鼠視角與遊戲手把（Xbox / PS）· Keyboard, Mouse Look &amp; Gamepad supported</div>
      </div></div>
    `;
    document.body.appendChild(root);
    this.root = root;

    const ids = [
      "jobPhase", "jobTitle", "jobSub", "jobDist", "navArrow", "gpsTurn", "gpsTurnIcon", "gpsTurnText",
      "gpsRoadBadge", "gpsGradeText", "money", "speed", "gear", "rpm", "rpmBar", "camMode", "centerMsg",
      "warn", "prompt", "loadWrap", "loadBar", "toast", "startScreen", "summary", "sumCargo", "sumPay",
      "sumDetail", "paused", "padStatus", "profileSummary", "lowfxNote", "fpsCounter", "fuelText", "fuelBar",
      "fatigueText", "fatigueBar", "fatigueVignette", "dmgRow", "dmgText", "cargoDmgText",
      "worldMapModal", "wmStats",
      "sigLeft", "sigRight", "pillAir", "pillRet", "pillCruise", "pillPark", "pillLights",
      "coupleBadge", "cargoMassText", "valSteerNL", "valPadDZ",
      "valCabFov", "valCabSeatZ", "valCabSeatY",
      "seatAdjustModal", "f4ValX", "f4ValY", "f4ValZ", "f4ValFov",
    ];
    for (const id of ids) this.el[id] = root.querySelector("#" + id) as HTMLElement;
    this.miniCtx = (root.querySelector("#minimap") as HTMLCanvasElement).getContext("2d");
    this.worldMapCtx = (root.querySelector("#worldMapCanvas") as HTMLCanvasElement).getContext("2d");

    (root.querySelector("#startBtn") as HTMLButtonElement).addEventListener("click", () => { this.onStart?.(); });
    (root.querySelector("#nextJobBtn") as HTMLButtonElement).addEventListener("click", () => { this.onNextJob?.(); });
    (root.querySelector("#minimapWrap") as HTMLElement).addEventListener("click", () => {
      this.handlers?.onToggleWorldMap?.(!this.worldMapOpen);
    });
    (root.querySelector("#wmCloseBtn") as HTMLButtonElement).addEventListener("click", () => {
      this.handlers?.onToggleWorldMap?.(false);
    });
    root.querySelectorAll(".wmPrefBtn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pref = (btn as HTMLElement).dataset.pref as RoutePreference;
        this.handlers?.onRoutePreference?.(pref);
      });
    });

    this.wireSettings(root);

    {
      const url = resolveAssetUrl("textures/generated/key-art-taiwan-coast.jpg");
      const screen = this.el.startScreen;
      screen.style.backgroundImage = `linear-gradient(180deg, rgba(6,18,28,.42), rgba(6,18,28,.8)), url("${url}")`;
      screen.style.backgroundSize = "cover";
      screen.style.backgroundPosition = "center";
    }

    if ("ontouchstart" in window) document.body.classList.add("tts-touch");
    root.querySelectorAll(".tbtn").forEach((btn) => {
      const key = (btn as HTMLElement).dataset.k as keyof TouchInput;
      const on = (e: Event) => { e.preventDefault(); this.touch[key] = true; };
      const off = (e: Event) => { e.preventDefault(); this.touch[key] = false; };
      btn.addEventListener("pointerdown", on);
      btn.addEventListener("pointerup", off);
      btn.addEventListener("pointerleave", off);
      btn.addEventListener("pointercancel", off);
    });
  }

  private wireSettings(root: HTMLDivElement) {
    const q = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
    const bindList = q<HTMLDivElement>("#bindList");
    for (const a of BIND_ACTIONS) {
      const lab = document.createElement("span"); lab.textContent = a.label; bindList.appendChild(lab);
      const btn = document.createElement("button"); btn.className = "bindBtn"; btn.id = "bind-" + a.id; btn.type = "button";
      btn.addEventListener("click", () => {
        const next = this.capturing === a.id ? null : a.id;
        this.setCapturing(next);
        this.handlers?.onCaptureStart(next);
      });
      bindList.appendChild(btn);
    }
    q<HTMLInputElement>("#setVolume").addEventListener("input", (e) => this.handlers?.onVolume((e.target as HTMLInputElement).valueAsNumber));
    q<HTMLInputElement>("#setMuted").addEventListener("change", (e) => this.handlers?.onMuted((e.target as HTMLInputElement).checked));
    q<HTMLSelectElement>("#setCamera").addEventListener("change", (e) => this.handlers?.onDefaultCamera((e.target as HTMLSelectElement).value));
    q<HTMLInputElement>("#setLowfx").addEventListener("change", (e) => this.handlers?.onLowfx((e.target as HTMLInputElement).checked));
    q<HTMLSelectElement>("#setQuality").addEventListener("change", (e) => this.handlers?.onQuality((e.target as HTMLSelectElement).value as "low" | "medium" | "high"));
    q<HTMLInputElement>("#setShowFps").addEventListener("change", (e) => this.handlers?.onShowFps((e.target as HTMLInputElement).checked));
    q<HTMLSelectElement>("#setTransMode").addEventListener("change", (e) => {
      this.handlers?.onTransmissionMode?.((e.target as HTMLSelectElement).value as TransmissionMode);
    });
    q<HTMLInputElement>("#setSteerNL").addEventListener("input", (e) => {
      const v = (e.target as HTMLInputElement).valueAsNumber;
      this.el.valSteerNL.textContent = `${v.toFixed(2)}×`;
      this.handlers?.onSteeringNonLinearity?.(v);
    });
    q<HTMLInputElement>("#setPadDZ").addEventListener("input", (e) => {
      const v = (e.target as HTMLInputElement).valueAsNumber;
      this.el.valPadDZ.textContent = `${Math.round(v * 100)}%`;
      this.handlers?.onGamepadDeadzone?.(v);
    });
    q<HTMLInputElement>("#setSteerFollow").addEventListener("change", (e) => {
      this.handlers?.onSteeringFollowLook?.((e.target as HTMLInputElement).checked);
    });
    q<HTMLSelectElement>("#setTrailerVariant").addEventListener("change", (e) => {
      this.handlers?.onTrailerVariant?.((e.target as HTMLSelectElement).value as TrailerVariant);
    });
    const emitSeat = (patch: Partial<CabSeatConfig>) => this.handlers?.onCabSeat?.(patch);
    q<HTMLInputElement>("#setCabFov").addEventListener("input", (e) => emitSeat({ fovDeg: (e.target as HTMLInputElement).valueAsNumber }));
    q<HTMLInputElement>("#setCabSeatZ").addEventListener("input", (e) => emitSeat({ seatZ: (e.target as HTMLInputElement).valueAsNumber }));
    q<HTMLInputElement>("#setCabSeatY").addEventListener("input", (e) => emitSeat({ seatY: (e.target as HTMLInputElement).valueAsNumber }));
    q<HTMLInputElement>("#f4SeatX").addEventListener("input", (e) => emitSeat({ seatX: (e.target as HTMLInputElement).valueAsNumber }));
    q<HTMLInputElement>("#f4SeatY").addEventListener("input", (e) => emitSeat({ seatY: (e.target as HTMLInputElement).valueAsNumber }));
    q<HTMLInputElement>("#f4SeatZ").addEventListener("input", (e) => emitSeat({ seatZ: (e.target as HTMLInputElement).valueAsNumber }));
    q<HTMLInputElement>("#f4Fov").addEventListener("input", (e) => emitSeat({ fovDeg: (e.target as HTMLInputElement).valueAsNumber }));
    q<HTMLButtonElement>("#f4ResetBtn").addEventListener("click", () => this.handlers?.onResetCabSeat?.());
    q<HTMLButtonElement>("#seatAdjCloseBtn").addEventListener("click", () => this.handlers?.onToggleSeatAdjust?.(false));
    q<HTMLButtonElement>("#seatAdjOpenBtn").addEventListener("click", () => this.handlers?.onToggleSeatAdjust?.(true));
    q<HTMLButtonElement>("#photoBtn").addEventListener("click", () => this.handlers?.onPhoto());
    q<HTMLButtonElement>("#photoExitBtn").addEventListener("click", () => this.handlers?.onPhoto());
    q<HTMLButtonElement>("#snapshotBtn").addEventListener("click", () => this.handlers?.onSnapshot());
    const resetBtn = q<HTMLButtonElement>("#resetProfileBtn");
    resetBtn.addEventListener("click", () => {
      if (this.resetArmed) {
        this.resetArmed = false; window.clearTimeout(this.resetTimer);
        resetBtn.textContent = "🗑 重置檔案 Reset profile";
        this.handlers?.onResetProfile();
      } else {
        this.resetArmed = true;
        resetBtn.textContent = "⚠ 再按一次確定重置？Click again to confirm";
        this.resetTimer = window.setTimeout(() => { this.resetArmed = false; resetBtn.textContent = "🗑 重置檔案 Reset profile"; }, 4000);
      }
    });
  }

  refreshSettings(p: ProfileData) {
    this.lastProfile = p;
    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector(sel) as T;
    (q<HTMLInputElement>("#setVolume")).value = String(p.settings.volume);
    (q<HTMLInputElement>("#setMuted")).checked = p.settings.muted;
    (q<HTMLSelectElement>("#setCamera")).value = p.settings.defaultCamera;
    (q<HTMLInputElement>("#setLowfx")).checked = p.settings.lowfx;
    (q<HTMLSelectElement>("#setQuality")).value = p.settings.quality;
    (q<HTMLInputElement>("#setShowFps")).checked = p.settings.showFps;
    (q<HTMLSelectElement>("#setTransMode")).value = p.settings.transmissionMode;
    (q<HTMLInputElement>("#setSteerNL")).value = String(p.settings.steeringNonLinearity);
    this.el.valSteerNL.textContent = `${p.settings.steeringNonLinearity.toFixed(2)}×`;
    (q<HTMLInputElement>("#setPadDZ")).value = String(p.settings.gamepadDeadzone);
    this.el.valPadDZ.textContent = `${Math.round(p.settings.gamepadDeadzone * 100)}%`;
    (q<HTMLInputElement>("#setSteerFollow")).checked = p.settings.steeringFollowLook;
    this.syncSeatControls({
      seatX: p.settings.cabSeatX,
      seatY: p.settings.cabSeatY,
      seatZ: p.settings.cabSeatZ,
      fovDeg: p.settings.cabFovDeg,
    });
    this.el.profileSummary.textContent = `NT$ ${Math.round(p.money).toLocaleString()} · 送達 ${p.lifetime.deliveries} 趟 · 里程 ${p.lifetime.totalDistanceKm.toFixed(1)} km · 累計收入 NT$ ${Math.round(p.lifetime.totalEarningsNT).toLocaleString()}`;
    for (const a of BIND_ACTIONS) {
      const btn = this.root.querySelector("#bind-" + a.id) as HTMLButtonElement | null;
      if (!btn) continue;
      const isCap = this.capturing === a.id;
      btn.classList.toggle("capturing", isCap);
      btn.textContent = isCap ? "按任意鍵… (Esc 取消)" : keyLabel(p.keybinds[a.id]);
    }
  }

  setCapturing(action: keyof Keybinds | null) {
    this.capturing = action;
    if (this.lastProfile) this.refreshSettings(this.lastProfile);
  }
  getCapturing() { return this.capturing; }
  setLowfxNote(text: string) { if (this.el.lowfxNote) this.el.lowfxNote.textContent = text; }
  setFps(text: string | null) {
    const el = this.el.fpsCounter;
    el.style.display = text ? "block" : "none";
    if (text) el.textContent = text;
  }
  setPhotoMode(v: boolean) {
    this.photoMode = v;
    this.root.classList.toggle("photo", v);
  }
  isPhotoMode() { return this.photoMode; }

  setWorldMapOpen(v: boolean) {
    this.worldMapOpen = v;
    this.el.worldMapModal.style.display = v ? "flex" : "none";
    if (v && this.lastSnapshot) {
      this.drawWorldMap(this.lastSnapshot);
    }
  }

  setSeatAdjustOpen(v: boolean) {
    if (this.el.seatAdjustModal) {
      this.el.seatAdjustModal.style.display = v ? "flex" : "none";
    }
  }

  syncSeatControls(seat: CabSeatConfig) {
    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector(sel) as T | null;
    const setVal = (sel: string, v: number) => { const el = q<HTMLInputElement>(sel); if (el) el.value = String(v); };
    setVal("#setCabFov", seat.fovDeg);
    setVal("#setCabSeatZ", seat.seatZ);
    setVal("#setCabSeatY", seat.seatY);
    setVal("#f4SeatX", seat.seatX);
    setVal("#f4SeatY", seat.seatY);
    setVal("#f4SeatZ", seat.seatZ);
    setVal("#f4Fov", seat.fovDeg);
    if (this.el.valCabFov) this.el.valCabFov.textContent = `${Math.round(seat.fovDeg)}°`;
    if (this.el.valCabSeatZ) this.el.valCabSeatZ.textContent = `${seat.seatZ >= 0 ? "+" : ""}${seat.seatZ.toFixed(2)}m`;
    if (this.el.valCabSeatY) this.el.valCabSeatY.textContent = `${seat.seatY >= 0 ? "+" : ""}${seat.seatY.toFixed(2)}m`;
    if (this.el.f4ValX) this.el.f4ValX.textContent = `${seat.seatX >= 0 ? "+" : ""}${seat.seatX.toFixed(2)}m`;
    if (this.el.f4ValY) this.el.f4ValY.textContent = `${seat.seatY >= 0 ? "+" : ""}${seat.seatY.toFixed(2)}m`;
    if (this.el.f4ValZ) this.el.f4ValZ.textContent = `${seat.seatZ >= 0 ? "+" : ""}${seat.seatZ.toFixed(2)}m`;
    if (this.el.f4ValFov) this.el.f4ValFov.textContent = `${Math.round(seat.fovDeg)}°`;
  }

  syncTrailerVariantSelect(variant: TrailerVariant) {
    const sel = this.root.querySelector("#setTrailerVariant") as HTMLSelectElement | null;
    if (sel) sel.value = variant;
  }

  setHudMirrorLayout(mode: HudMirrorMode) {
    this.root.classList.toggle("hud-mirrors-both", mode === "both");
    this.root.classList.toggle("hud-mirrors-right", mode === "right");
  }

  hideStart() { this.el.startScreen.style.display = "none"; this.root.classList.add("started"); }
  setPadStatus(text: string) { if (this.el.padStatus) this.el.padStatus.textContent = text; }
  showSummary(job: JobState, money: number) {
    this.el.sumCargo.textContent = `${job.cargoZh} · ${job.from.nameZh} → ${job.to.nameZh}`;
    const nt = (v: number) => `NT$ ${Math.round(v).toLocaleString()}`;
    const gross = job.lastGrossPay || job.payment + job.lastBonus;
    const cargoPen = job.lastCargoPenaltyNT;
    const fatPen = job.lastFatiguePenaltyNT;
    const fines = job.lastFinesNT;
    const net = job.lastNetPay || job.lastPayment;
    this.el.sumPay.textContent = net === gross ? nt(net) : `NET ${nt(net)}`;
    const clean = cargoPen === 0 && fatPen === 0 && fines === 0;
    this.el.sumDetail.innerHTML =
      `毛運費 Gross pay：<b>${nt(gross)}</b>（運費 ${nt(job.payment)}${job.lastBonus ? ` + 準時獎金 ${nt(job.lastBonus)}` : ""}）<br>` +
      `貨損扣款 Cargo damage ${job.cargoDamagePct.toFixed(0)}%：-${nt(cargoPen)}<br>` +
      `超速罰款 Speeding fines：-${nt(fines)}<br>` +
      `疲勞扣款 Fatigue penalty：-${nt(fatPen)}<br>` +
      (clean
        ? `<b style="color:#8fd6a0">無扣款 — NET = 毛運費 ✓ No deductions</b><br>`
        : `<b>實領 NET credited：${nt(net)}</b><br>`) +
      `用時 ${Math.round(job.lastTime)} 秒 · 錢包總額 NT$ ${Math.round(money).toLocaleString()}`;
    this.el.summary.style.display = "flex";
    this.el.centerMsg.textContent = "";
  }
  hideSummary() { this.el.summary.style.display = "none"; }
  setPaused(v: boolean) { this.el.paused.style.display = v ? "flex" : "none"; this.el.paused.style.flexDirection = "column"; }

  toast(msg: string, kind: "info" | "good" | "warn" = "info") {
    const t = this.el.toast;
    t.textContent = msg;
    t.className = kind === "warn" ? "warn" : "";
    t.id = "toast";
    t.style.opacity = "1";
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { t.style.opacity = "0"; }, 3600);
  }

  update(s: HudSnapshot) {
    this.lastSnapshot = s;
    this.el.speed.textContent = String(Math.round(Math.abs(s.speedKmh)));
    this.el.gear.textContent = s.gear;
    this.el.rpm.textContent = String(s.rpm);
    this.el.rpmBar.style.width = `${Math.max(4, Math.min(100, ((s.rpm - 550) / 1700) * 100))}%`;
    this.el.money.textContent = `NT$ ${s.money.toLocaleString()}`;

    const camLabels: Record<string, string> = {
      cab: "1 駕駛艙 CAB · LHD (1-6 / C)",
      chase: "2 追逐鏡頭 CHASE (1-6 / C)",
      parking: "3 俯視停車 PARKING (1-6 / C)",
      roof: "4 車頂鏡頭 ROOF (1-6 / C)",
      hood: "5 保險桿鏡頭 HOOD (1-6 / C)",
      leanout: "6 探頭倒車 LEAN-OUT (1-6 / C)",
      orbit: "環繞鏡頭 ORBIT",
    };
    this.el.camMode.textContent = camLabels[s.cameraMode] ?? "2 追逐鏡頭 CHASE (1-6 / C)";

    // Phase-2 Turn Signals, Air Pressure, Retarder, Cruise Control, Handbrake, Lights & Cargo Mass
    const leftLit = Boolean(s.blinkerFlashOn && (s.blinker === "left" || s.blinker === "hazard"));
    const rightLit = Boolean(s.blinkerFlashOn && (s.blinker === "right" || s.blinker === "hazard"));
    this.el.sigLeft.classList.toggle("lit", leftLit);
    this.el.sigRight.classList.toggle("lit", rightLit);

    const airBar = s.airPressureBar ?? 10.0;
    this.el.pillAir.textContent = `💨 ${airBar.toFixed(1)} bar`;
    this.el.pillAir.className = s.lowAirWarning ? "rigPill activeRed" : "rigPill";

    const ret = s.retarderStage ?? 0;
    this.el.pillRet.textContent = `RET ${ret}`;
    this.el.pillRet.className = ret > 0 ? "rigPill activeAmber" : "rigPill";

    const ccOn = Boolean(s.cruiseEnabled);
    this.el.pillCruise.textContent = ccOn ? `CC ${Math.round(s.cruiseTargetKmh ?? 70)}` : "CC --";
    this.el.pillCruise.className = ccOn ? "rigPill activeCyan" : "rigPill";

    this.el.pillPark.className = s.handbrake ? "rigPill activeRed" : "rigPill";
    this.el.pillLights.className = s.lightsOn ? "rigPill activeGold" : "rigPill";

    const coupled = s.coupled ?? true;
    const cargoT = s.cargoMassTonnes ?? 0;
    const totalT = s.totalMassTonnes ?? (coupled ? 15.3 : 8.5);
    const tvSpec = s.trailerVariant ? TRAILER_VARIANT_SPECS[s.trailerVariant] : null;
    const wiperTag = s.wiperMode && s.wiperMode !== "off" ? ` · 🌧 ${s.wiperMode.toUpperCase()}` : "";
    this.el.coupleBadge.textContent = coupled
      ? `🔗 ${tvSpec ? tvSpec.labelZh : "聯結 COUPLED"}${wiperTag}`
      : `🚛 單車頭 BOBTAIL${wiperTag}`;
    this.el.cargoMassText.textContent = coupled
      ? `貨載 ${cargoT}t · 總重 ${totalT.toFixed(1)}t`
      : `空車頭 · ${totalT.toFixed(1)}t`;

    if (s.fuelLitres !== undefined) {
      const cap = s.fuelCapacityLitres ?? 350;
      const pct = Math.max(0, Math.min(100, (s.fuelLitres / cap) * 100));
      this.el.fuelText.textContent = `${Math.round(s.fuelLitres)} L · ${Math.round(pct)}%`;
      this.el.fuelBar.style.width = `${pct}%`;
      this.el.fuelBar.className = pct < 15 ? "low" : "";
    }
    if (s.fatiguePct !== undefined) {
      const f = Math.max(0, Math.min(100, s.fatiguePct));
      this.el.fatigueText.textContent = `${Math.round(f)}%`;
      this.el.fatigueBar.style.width = `${f}%`;
      this.el.fatigueBar.style.background = f >= 80 ? "#b0552e" : f >= 50 ? "#c9a227" : "#7a9a5a";
      this.el.fatigueVignette.style.opacity = f >= 80 ? String(0.38 + 0.22 * Math.sin(Date.now() / 420)) : "0";
    }
    const dmg = s.truckDamagePct ?? 0, cdmg = s.cargoDamagePct ?? 0;
    if (dmg > 0.05 || cdmg > 0.05) {
      this.el.dmgRow.style.display = "block";
      this.el.dmgText.textContent = `車損 ${dmg.toFixed(1)}%`;
      this.el.cargoDmgText.textContent = `${cdmg.toFixed(1)}%`;
    } else {
      this.el.dmgRow.style.display = "none";
    }

    const job = s.job;
    const phaseKey = job.phase + job.cargoZh + job.from.id + job.to.id;
    if (phaseKey !== this.lastPhase) {
      this.lastPhase = phaseKey;
      const phaseZh: Record<string, string> = {
        toPickup: "📦 前往裝貨區 — GET CARGO",
        loading: "裝貨中 LOADING",
        toDeliver: "🚚 運送中 — DELIVER",
        unloading: "卸貨中 UNLOADING",
        summary: "✅ 已送達 DELIVERED",
      };
      this.el.jobPhase.textContent = phaseZh[job.phase] ?? job.phase;
      this.el.jobTitle.textContent = `${job.cargoZh}（${job.cargoEn}）`;
      this.el.jobSub.textContent = job.phase === "summary"
        ? `${job.from.nameZh} → ${job.to.nameZh} 完成！`
        : `從 ${job.from.nameZh} 運往 ${job.to.nameZh}`;
    }
    if (job.phase === "summary") {
      this.el.jobDist.textContent = `已賺 NT$ ${job.lastPayment.toLocaleString()} — 按 Enter 接下一份工作`;
      this.el.gpsTurn.style.display = "none";
    } else if (s.loadingProgress > 0) {
      this.el.jobDist.textContent = job.phase === "toPickup" ? "裝貨中… Loading cargo" : "卸貨中… Unloading";
    } else {
      this.el.jobDist.textContent = `路線距離 ${s.distanceKmShown.toFixed(1)} km · 酬勞 NT$ ${job.payment.toLocaleString()}`;
      if (s.nextTurn) {
        this.el.gpsTurn.style.display = "flex";
        const iconMap = { straight: "↑", left: "↰", right: "↱", arrive: "🏁" };
        const labelMap = { straight: "直行", left: "左轉", right: "右轉", arrive: "抵達" };
        this.el.gpsTurnIcon.textContent = iconMap[s.nextTurn.action];
        const dStr = s.nextTurn.distM >= 1000
          ? `${(s.nextTurn.distM / 1000).toFixed(1)} km`
          : `${Math.round(s.nextTurn.distM / 10) * 10}m`;
        const routeStr = s.nextTurn.nextRouteCode === "connector" ? "聯絡道" : s.nextTurn.nextRouteCode;
        this.el.gpsTurnText.textContent = s.nextTurn.action === "arrive"
          ? `前方 ${dStr} 抵達 ${s.nextTurn.nodeNameZh}`
          : `前方 ${dStr} ${labelMap[s.nextTurn.action]} ${routeStr}（${s.nextTurn.nodeNameZh}）`;
      } else {
        this.el.gpsTurn.style.display = "none";
      }
    }

    // Current corridor + elevation & slope readout
    const roadTag = s.currentRouteCode
      ? `${s.currentRouteCode === "connector" ? "聯絡道" : s.currentRouteCode}${s.currentRoadSpeedLimit ? ` · 限速 ${s.currentRoadSpeedLimit}` : ""}`
      : "花東公路";
    this.el.gpsRoadBadge.textContent = roadTag;
    const elev = Math.round(s.elevationM ?? 0);
    const gr = s.gradePct ?? 0;
    const grSign = gr >= 0.3 ? `+${gr.toFixed(1)}%` : gr <= -0.3 ? `${gr.toFixed(1)}%` : "0.0%";
    this.el.gpsGradeText.textContent = `海拔 ${elev}m · 坡度 ${grSign}`;

    // #navArrow: exact signed bearing to destination in Babylon LH (+ right -> CW, - left -> CCW)
    const dx = s.targetX - s.truckX, dz = s.targetZ - s.truckZ;
    const rel = relativeBearingRad(s.truckYaw, dx, dz);
    this.el.navArrow.style.transform = `rotate(${(rel * 180) / Math.PI}deg)`;

    let warn = "";
    if (s.lowAirWarning) warn = "⚠ 氣壓過低 LOW AIR PRESSURE (<5.5 bar)";
    else if (s.jackknifeWarning) warn = "⚠ 拖車折疊警告 JACKKNIFE WARNING";
    else if (s.wrongWay && Math.abs(s.speedKmh) > 8) warn = "⚠ 逆向行駛 WRONG WAY";
    else if (s.offroad && Math.abs(s.speedKmh) > 2) warn = "⚠ 越野 Off-road — 回到馬路上！";
    else if (s.hit) warn = "💥 碰撞！";
    this.el.warn.textContent = warn;
    this.el.prompt.style.display = s.prompt ? "block" : "none";
    this.el.prompt.textContent = s.prompt;
    if (s.loadingProgress > 0) {
      this.el.loadWrap.style.display = "block";
      this.el.loadBar.style.width = `${Math.round(s.loadingProgress * 100)}%`;
    } else {
      this.el.loadWrap.style.display = "none";
    }

    this.drawGpsMinimap(s);
    if (this.worldMapOpen) {
      this.drawWorldMap(s);
    }
  }

  private corridorStroke(code: RoadRouteCode, style: string): string {
    if (style === "tunnel") return "#f2d680";
    if (style === "bridge") return "#ff8578";
    if (code === "台11線") return "#7ce0ff";
    if (code === "台9線") return "#8ef2ac";
    if (code === "台11甲" || code === "台30線") return "#f5c45d";
    return "#d2dce6";
  }

  /** Player-centered tracking GPS minimap showing local RoadGraph, coastline & active A* route! */
  private drawGpsMinimap(s: HudSnapshot) {
    const ctx = this.miniCtx;
    if (!ctx) return;
    const W = 204, H = 184;
    const spanX = 920; // metres visible horizontally around truck
    const spanZ = (spanX * H) / W;

    const toX = (wx: number) => W * 0.5 + ((wx - s.truckX) / spanX) * W;
    const toY = (wz: number) => H * 0.5 - ((wz - s.truckZ) / spanZ) * H;

    ctx.clearRect(0, 0, W, H);
    // Lush dark emerald terrain backdrop
    ctx.fillStyle = "#0c2b1e";
    ctx.fillRect(0, 0, W, H);

    // Draw organic East Pacific coastline polygon inside GPS window
    ctx.fillStyle = "#114d78";
    ctx.beginPath();
    const zTop = s.truckZ + spanZ * 0.65;
    const zBot = s.truckZ - spanZ * 0.65;
    ctx.moveTo(W + 4, 0);
    for (let i = 0; i <= 18; i++) {
      const z = zTop + ((zBot - zTop) * i) / 18;
      const cx = this.world.map.coastXAtZ(z);
      ctx.lineTo(toX(cx), toY(z));
    }
    ctx.lineTo(W + 4, H);
    ctx.closePath();
    ctx.fill();

    // Subtle coastline foam stroke
    ctx.strokeStyle = "rgba(170, 226, 240, 0.45)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= 18; i++) {
      const z = zTop + ((zBot - zTop) * i) / 18;
      const cx = this.world.map.coastXAtZ(z);
      if (i === 0) ctx.moveTo(toX(cx), toY(z));
      else ctx.lineTo(toX(cx), toY(z));
    }
    ctx.stroke();

    // Draw nearby RoadGraph edges
    const minX = s.truckX - spanX * 0.7, maxX = s.truckX + spanX * 0.7;
    const minZ = s.truckZ - spanZ * 0.7, maxZ = s.truckZ + spanZ * 0.7;

    for (const e of this.world.graph.edges) {
      if (e.aabb.maxX < minX || e.aabb.minX > maxX || e.aabb.maxZ < minZ || e.aabb.minZ > maxZ) continue;
      ctx.save();
      ctx.strokeStyle = this.corridorStroke(e.routeCode, e.style);
      ctx.lineWidth = e.style === "mountain_pass" ? 2.6 : 3.2;
      if (e.style === "tunnel") ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (let i = 0; i < e.samples.length; i += 2) {
        const pt = e.samples[i];
        const mx = toX(pt.x), my = toY(pt.z);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      const last = e.samples[e.samples.length - 1];
      ctx.lineTo(toX(last.x), toY(last.z));
      ctx.stroke();
      ctx.restore();
    }

    // Highlight active A* route polyline in bright gold!
    const route = s.activeRoute;
    if (route && route.found && route.polyline.length > 1) {
      ctx.save();
      ctx.strokeStyle = "#ffd644";
      ctx.lineWidth = 4.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < route.polyline.length; i += 2) {
        const pt = route.polyline[i];
        const mx = toX(pt.x), my = toY(pt.z);
        if (!started) { ctx.moveTo(mx, my); started = true; }
        else ctx.lineTo(mx, my);
      }
      const lastP = route.polyline[route.polyline.length - 1];
      ctx.lineTo(toX(lastP.x), toY(lastP.z));
      ctx.stroke();
      ctx.restore();
    }

    // Nearby fuel stations & depots
    for (const sp of this.world.servicePoints) {
      if (sp.kind !== "fuel") continue;
      const mx = toX(sp.x), my = toY(sp.z);
      if (mx < -10 || mx > W + 10 || my < -10 || my > H + 10) continue;
      ctx.fillStyle = "#52c4ff";
      ctx.beginPath();
      ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const d of this.world.depots) {
      const mx = toX(d.zoneCenter.x), my = toY(d.zoneCenter.z);
      if (mx < -24 || mx > W + 24 || my < -24 || my > H + 24) continue;
      const isTarget = s.job.targetDepot.id === d.id && s.job.phase !== "summary";
      ctx.fillStyle = isTarget ? "#ffb347" : "#d4f0ff";
      ctx.beginPath();
      ctx.arc(mx, my, isTarget ? 5.2 : 3.6, 0, Math.PI * 2);
      ctx.fill();
      if (isTarget) {
        ctx.strokeStyle = "#ffe28a";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(mx, my, 8 + Math.sin(Date.now() / 180) * 1.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = "#ffffff";
      ctx.font = 'bold 10px "Noto Sans TC",sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(d.nameZh, mx, my - 8);
    }

    // North compass & GPS scale badge
    ctx.fillStyle = "rgba(255,255,255,0.82)";
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("N ↑  GPS", 7, 14);

    // Centered player truck triangle (yaw=0 +Z North points UP, +pi/2 +X East points RIGHT)
    ctx.save();
    ctx.translate(W * 0.5, H * 0.5);
    ctx.rotate(s.truckYaw);
    ctx.fillStyle = "#ff4e3e";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(5.2, 6);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-5.2, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /** Full-screen Interactive East Taiwan Highway World Map (M key). */
  private drawWorldMap(s: HudSnapshot) {
    const ctx = this.worldMapCtx;
    if (!ctx) return;
    const W = 960, H = 540;

    // Sync active corridor preference button styling
    const pref = s.routePreference ?? "fastest";
    this.root.querySelectorAll(".wmPrefBtn").forEach((btn) => {
      const el = btn as HTMLElement;
      el.classList.toggle("active", el.dataset.pref === pref);
    });

    // Map projection: rotate subtly OR keep pure North-UP canonical LH (North=+Z UP, East=+X RIGHT)!
    // X spans [-3200..+2400] (5600 m), Z spans [-4750..+4750] (9500 m).
    // Fit nicely inside 960x540 with crisp padding!
    const worldMinX = -3250, worldMaxX = 2550;
    const worldMinZ = -4800, worldMaxZ = 4800;
    const padX = 56, padY = 26;
    const scaleX = (W - padX * 2) / (worldMaxX - worldMinX);
    const scaleZ = (H - padY * 2) / (worldMaxZ - worldMinZ);
    // Keep slight horizontal wideness for readability while preserving clear East-West geography
    const mapX = (wx: number) => padX + (wx - worldMinX) * scaleX;
    const mapY = (wz: number) => padY + (worldMaxZ - wz) * scaleZ;

    ctx.clearRect(0, 0, W, H);

    // 1. Layered East Taiwan topographic land zones
    // Central Mountain Range (far west)
    ctx.fillStyle = "#0e2920";
    ctx.fillRect(0, 0, W, H);
    const centralGrad = ctx.createLinearGradient(0, 0, mapX(-2350), 0);
    centralGrad.addColorStop(0, "#153a2a");
    centralGrad.addColorStop(1, "#18462c");
    ctx.fillStyle = centralGrad;
    ctx.fillRect(0, 0, mapX(-2350), H);

    // Fertile Hualien-Taitung Rift Valley (花東縱谷)
    ctx.fillStyle = "#1f5331";
    ctx.fillRect(mapX(-2380), 0, mapX(-1500) - mapX(-2380), H);

    // Coastal Range (海岸山脈) emerald mountain band
    const crGrad = ctx.createLinearGradient(mapX(-1500), 0, mapX(1150), 0);
    crGrad.addColorStop(0, "#18452a");
    crGrad.addColorStop(0.5, "#113724");
    crGrad.addColorStop(1, "#1e5235");
    ctx.fillStyle = crGrad;
    ctx.fillRect(mapX(-1500), 0, mapX(1450) - mapX(-1500), H);

    // 2. Organic East Pacific Ocean (+X east of coastline)
    const seaGrad = ctx.createLinearGradient(mapX(1000), 0, W, 0);
    seaGrad.addColorStop(0, "#186b8c");
    seaGrad.addColorStop(0.35, "#0e4970");
    seaGrad.addColorStop(1, "#08294a");
    ctx.fillStyle = seaGrad;
    ctx.beginPath();
    ctx.moveTo(W, 0);
    for (let i = 0; i <= 48; i++) {
      const z = worldMaxZ - ((worldMaxZ - worldMinZ) * i) / 48;
      const cx = this.world.map.coastXAtZ(z);
      ctx.lineTo(mapX(cx), mapY(z));
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // Crisp coastline stroke
    ctx.strokeStyle = "rgba(170, 232, 245, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const z = worldMaxZ - ((worldMaxZ - worldMinZ) * i) / 48;
      const cx = this.world.map.coastXAtZ(z);
      if (i === 0) ctx.moveTo(mapX(cx), mapY(z));
      else ctx.lineTo(mapX(cx), mapY(z));
    }
    ctx.stroke();

    // Subtle regional geography labels
    ctx.fillStyle = "rgba(215, 240, 225, 0.30)";
    ctx.font = 'bold 15px "Noto Sans TC",sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("中 央 山 脈", mapX(-2820), mapY(200));
    ctx.fillText("花 東 縱 谷", mapX(-1940), mapY(-200));
    ctx.fillText("海 岸 山 脈", mapX(-260), mapY(460));
    ctx.fillStyle = "rgba(165, 224, 250, 0.44)";
    ctx.font = 'bold 16px "Noto Sans TC",sans-serif';
    ctx.fillText("太 平 洋", mapX(2130), mapY(-120));
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText("PACIFIC OCEAN", mapX(2130), mapY(-420));

    // North compass rose
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("N ↑", 16, 26);

    // 3. Draw every RoadGraph edge
    for (const e of this.world.graph.edges) {
      ctx.save();
      ctx.strokeStyle = this.corridorStroke(e.routeCode, e.style);
      ctx.lineWidth = e.style === "mountain_pass" ? 3.2 : 4.2;
      ctx.lineCap = "round";
      if (e.style === "tunnel") {
        ctx.setLineDash([7, 5]);
        ctx.lineWidth = 4.6;
      }
      ctx.beginPath();
      for (let i = 0; i < e.samples.length; i += 2) {
        const p = e.samples[i];
        const mx = mapX(p.x), my = mapY(p.z);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      const last = e.samples[e.samples.length - 1];
      ctx.lineTo(mapX(last.x), mapY(last.z));
      ctx.stroke();
      ctx.restore();
    }

    // 4. Draw highlighted active A* route on top with luminous gold glow!
    const route = s.activeRoute;
    if (route && route.found && route.polyline.length > 1) {
      ctx.save();
      ctx.shadowColor = "rgba(255, 214, 68, 0.85)";
      ctx.shadowBlur = 10;
      ctx.strokeStyle = "#ffd644";
      ctx.lineWidth = 5.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (let i = 0; i < route.polyline.length; i += 2) {
        const p = route.polyline[i];
        const mx = mapX(p.x), my = mapY(p.z);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      const lp = route.polyline[route.polyline.length - 1];
      ctx.lineTo(mapX(lp.x), mapY(lp.z));
      ctx.stroke();
      ctx.restore();
    }

    // 5. Highway Route Shields (台11, 台9, 台11甲, 台30)
    const drawShield = (text: string, wx: number, wz: number, bg: string) => {
      const mx = mapX(wx), my = mapY(wz);
      ctx.fillStyle = bg;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(mx - 24, my - 11, 48, 22, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = 'bold 11px "Noto Sans TC",sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, mx, my + 0.5);
    };
    drawShield("台11線", 1560, 2350, "#0c6b94");
    drawShield("台11線", 1600, -1450, "#0c6b94");
    drawShield("台9線", -2320, 2100, "#147542");
    drawShield("台9線", -2280, -1800, "#147542");
    drawShield("台11甲", -360, 2100, "#a86a12");
    drawShield("台30線", -230, -1310, "#a86a12");

    // Key civil landmarks
    ctx.fillStyle = "#ffe7a8";
    ctx.font = 'bold 11px "Noto Sans TC",sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("🚇 玉長隧道 620m", mapX(-230), mapY(-960) - 14);
    ctx.textAlign = "left";
    ctx.fillText("🌉 東河橋", mapX(1420), mapY(-2930) + 4);
    ctx.fillText("🏝 三仙台", mapX(1740), mapY(-1960) + 4);
    ctx.fillText("🌉 秀姑巒溪橋", mapX(-1960), mapY(320) + 4);

    // 6. Fuel stations
    for (const sp of this.world.servicePoints) {
      if (sp.kind !== "fuel") continue;
      const mx = mapX(sp.x), my = mapY(sp.z);
      ctx.fillStyle = "#3cb8ff";
      ctx.beginPath();
      ctx.arc(mx, my, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. All 8 Depots with status badges
    for (const d of this.world.depots) {
      const mx = mapX(d.zoneCenter.x), my = mapY(d.zoneCenter.z);
      const isTarget = s.job.targetDepot.id === d.id && s.job.phase !== "summary";
      const isOrigin = s.job.from.id === d.id;
      const isDest = s.job.to.id === d.id;

      ctx.fillStyle = isTarget ? "#ffb347" : isDest ? "#7ef5b5" : isOrigin ? "#7cc8ff" : "#e8f4ff";
      ctx.strokeStyle = "#081822";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, isTarget ? 7.5 : 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (isTarget) {
        ctx.strokeStyle = "#ffe082";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(mx, my, 12 + Math.sin(Date.now() / 190) * 2, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${isTarget ? 13 : 11}px "Noto Sans TC",sans-serif`;
      const isEast = d.corridor === "台11線";
      ctx.textAlign = isEast ? "left" : "right";
      ctx.fillText(d.nameZh, mx + (isEast ? 12 : -12), my + 4);
    }

    // 8. Player Truck position & heading arrow
    const px = mapX(s.truckX), py = mapY(s.truckZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(s.truckYaw);
    ctx.fillStyle = "#ff4e3e";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4.5);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Footer telemetry stats
    const netKm = (this.world.totalLength / 1000).toFixed(1);
    const routeWorldKm = route?.found ? (route.totalLengthM / 1000).toFixed(2) : "—";
    const routeShownKm = route?.found ? (route.totalLengthM * DISTANCE_SCALE_KM).toFixed(1) : "—";
    const corrList = route?.found
      ? Array.from(new Set(route.steps.map((st) => st.edge.routeCode === "connector" ? "聯絡道" : st.edge.routeCode))).join(" → ")
      : "—";
    this.el.wmStats.textContent =
      `總路網 ${netKm} km · ${this.world.depots.length} 座貨運站 · 當前路線 ${routeWorldKm} km (顯示 ${routeShownKm} km) · 走廊：${corrList}`;
  }
}
