import type { World } from "./world";
import type { JobState } from "./jobs";
import type { RoutePreference, RouteResult, RoadRouteCode } from "./world/roadGraph";
import type { NextTurnHint } from "./systems/simSession";
import { keyLabel, type ProfileData, type Keybinds } from "./profile";
import { getPaintSpec, getGearboxSpec } from "./career/garage";
import { getRegionalGarageDef } from "./career/fleet";
import { relativeBearingRad, worldForwardFromYaw, compassHeadingFromForward, compassCardinalFromHeading } from "./engine/coords";
import { resolveAssetUrl } from "./engine/assetManager";
import type { TransmissionMode } from "./physics/drivetrainModel";
import type { BlinkerState } from "./physics/vehiclePhysics";
import type { CabSeatConfig } from "./engine/cameraRig";
import type { HudMirrorMode } from "./truck/mirrorSystem";
import { TRAILER_VARIANT_SPECS, type TrailerVariant } from "./truck/trailerVariants";
import type { WiperMode } from "./truck";
import { DISTANCE_SCALE_KM } from "./sim";
import { MODIFIER_LABELS, getXpProgress, type RoadExplorationStats, type XpProgress } from "./career/economy";
import type { FreightContract } from "./career/freightMarket";
import { FreightMarketModal, FREIGHT_MARKET_CSS } from "./ui/freightMarketModal";
import { GarageModal, GARAGE_MODAL_CSS } from "./ui/garageModal";
import { DockingModal, DOCKING_MODAL_CSS } from "./ui/dockingModal";
import { CareerModal, CAREER_MODAL_CSS } from "./ui/careerModal";
import { CitationModal, CITATION_MODAL_CSS, type CitationDetails } from "./ui/citationModal";
import { getTruckModel } from "./career/phase6";
import {
  ROUTE_ADVISOR_CSS,
  nextRouteAdvisorMode,
  nextRouteAdvisorTab,
  type RouteAdvisorMode,
  type RouteAdvisorTab,
} from "./ui/routeAdvisor";

export type { RouteAdvisorMode, RouteAdvisorTab };
export type PauseTab = "gameplay" | "graphics" | "controls";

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
  onOpenFreightMarket?(originDepotId?: string): void;
  onOpenGarage?(): void;
  onOpenCareer?(): void;
  onOpenPause?(): void;
  /** Phase-8 live graphics & gameplay tuning (applied immediately without reload). */
  onRenderScale?(v: number): void;
  onMirrorResolution?(v: number): void;
  onMirrorDistance?(v: number): void;
  onShadowDistance?(v: number): void;
  onTrafficDensity?(v: number): void;
  onSpeedLimiter?(enabled: boolean): void;
  /** Phase 10: live cab suspension, weather, wiper & headlight controls. */
  onCabSuspension?(v: number): void;
  onWeatherState?(id: string): void;
  onWeatherAutoCycle?(enabled: boolean): void;
  onWiperMode?(mode: WiperMode): void;
  onHeadlightMode?(mode: "low" | "high"): void;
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
  { id: "freightMarket", label: "貨運市場 Jobs (J)" },
  { id: "garage", label: "車庫技能 Garage (F5)" },
  { id: "routeAdvisorMode", label: "導航縮放 Advisor (F3)" },
  { id: "routeAdvisorTab", label: "導航分頁 Tab" },
  { id: "lookCenter", label: "視角置中 Center look" },
  { id: "camera", label: "鏡頭切換 Camera" },
  { id: "interact", label: "裝卸/服務 Interact" },
  { id: "worldMap", label: "公路地圖 Map" },
  { id: "horn", label: "喇叭 Horn" },
  { id: "mute", label: "引擎靜音 Mute" },
  { id: "photo", label: "照片模式 Photo" },
  { id: "reset", label: "重置回馬路 Reset" },
  { id: "pause", label: "暫停設定 Pause" },
  { id: "career", label: "生涯銀行 Career·Bank (7)" },
  { id: "wiperModes", label: "雨刷4段 Wiper OFF/INT/LOW/HIGH (O)" },
  { id: "headlightBeam", label: "遠近光燈 Beam Low/High (Y)" },
  { id: "weatherCycle", label: "天氣循環 Weather Cycle (F7)" },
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
  loadingProgress: number;
  prompt: string;
  cameraMode: string;
  fuelLitres?: number; fuelCapacityLitres?: number;
  truckDamagePct?: number; fatiguePct?: number; cargoDamagePct?: number;
  activeRoute?: RouteResult | null;
  routePreference?: RoutePreference;
  nextTurn?: NextTurnHint | null;
  currentRouteCode?: RoadRouteCode | null;
  currentRoadSpeedLimit?: number | null;
  gradePct?: number;
  elevationM?: number;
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
  headlightMode?: "low" | "high";
  jackknifeWarning?: boolean;
  trailerVariant?: TrailerVariant;
  wiperMode?: WiperMode;
  weatherState?: string;
  weatherLabelZh?: string;
  weatherIcon?: string;
  weatherAutoCycle?: boolean;
  hudMirrorMode?: HudMirrorMode;
  // Phase-4 Career, Garage, Exploration & Market telemetry
  engineHp?: number;
  gearCount?: 12 | 16;
  driverLevel?: number;
  driverXp?: number;
  skillPoints?: number;
  exploredEdges?: ReadonlySet<string>;
  exploration?: RoadExplorationStats;
  marketContracts?: readonly FreightContract[];
  // Phase-5 Time of Day & Rain telemetry
  timeOfDayHours?: number;
  rainIntensity?: number;
  timePhase?: string;
  // Phase-7 average-speed zone, refuel modal telemetry
  avgSpeedZone?: { active: boolean; avgKmh: number; limitKmh: number; remainingM: number } | null;
  refuel?: { active: boolean; litres: number; capacity: number; costNT: number; priceNT: number; stationZh: string } | null;
}

interface WorldMapDepotHit {
  depotId: string;
  mx: number;
  my: number;
}

export function formatPlaytime(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, "0")}s`;
  return `${sec}s`;
}

function fmtNT(v: number): string {
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

const CSS = `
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
${ROUTE_ADVISOR_CSS}
${FREIGHT_MARKET_CSS}
${GARAGE_MODAL_CSS}
${CAREER_MODAL_CSS}
${DOCKING_MODAL_CSS}
${CITATION_MODAL_CSS}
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
`;

export class Hud {
  root: HTMLDivElement;
  touch: TouchInput = { left: false, right: false, up: false, down: false, handbrake: false };
  readonly freightMarket: FreightMarketModal;
  readonly garageModal: GarageModal;
  readonly careerModal: CareerModal;
  readonly dockingModal: DockingModal;
  readonly citationModal: CitationModal;
  cameraFlashCount = 0;
  private cameraFlashTimer = 0;
  private refuelVisible = false;

  routeAdvisorMode: RouteAdvisorMode = "full";
  routeAdvisorTab: RouteAdvisorTab = "gps";
  /** In Cab View, duplicate HUD panels hide automatically unless toggled back on (`H`). */
  cabHudOverride = false;
  /** Optional legacy bottom-left `#dash` card (off by default in compact ETS2 mode). */
  legacyDashVisible = false;

  private el: Record<string, HTMLElement> = {};
  private miniCtx: CanvasRenderingContext2D | null = null;
  private worldMapCtx: CanvasRenderingContext2D | null = null;
  private worldMapCanvas: HTMLCanvasElement | null = null;
  private worldMapDepotHits: WorldMapDepotHit[] = [];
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
  compassHeadingDeg = 0;
  compassCardinal = "N";

  constructor(world: World) {
    this.world = world;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    const root = document.createElement("div");
    root.id = "tts-ui";
    root.innerHTML = `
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
    `;
    document.body.appendChild(root);
    this.root = root;

    // Mount modular Phase-4 overlays
    this.freightMarket = new FreightMarketModal(root, world.depots);
    this.garageModal = new GarageModal(root);
    this.careerModal = new CareerModal(root);
    this.dockingModal = new DockingModal(root);
    this.citationModal = new CitationModal(root);

    const ids = [
      "routeAdvisor", "raCompactStrip", "raMinInfo", "raMinMoney", "raSpeedLimit", "raExploreTag",
      "raRemKm", "raEtaTxt", "raJobMeta", "raUrgentRow", "raUrgentTimer",
      "raEngVal", "raGbVal", "raRangeVal", "raAirVal", "raDmgVal", "raLvlVal",
      "jobPhase", "jobTitle", "jobSub", "jobDist", "navArrow", "gpsTurn", "gpsTurnIcon", "gpsTurnText",
      "gpsRoadBadge", "gpsGradeText", "money", "speed", "gear", "rpm", "rpmBar", "camMode", "centerMsg",
      "warn", "prompt", "tutorialBanner", "loadWrap", "loadBar", "toast", "startScreen", "summary", "sumCargo", "sumPay",
      "sumDetail", "sumXpHead", "sumXpFill", "paused", "padStatus", "profileSummary", "lowfxNote", "fpsCounter",
      "fuelText", "fuelBar", "fatigueText", "fatigueBar", "fatigueVignette", "dmgRow", "dmgText", "cargoDmgText",
      "worldMapModal", "wmStats", "wmExploreBadge",
      "sigLeft", "sigRight", "pillAir", "pillRet", "pillCruise", "pillPark", "pillLights", "pillWeather",
      "coupleBadge", "cargoMassText", "valSteerNL", "valPadDZ",
      "valCabFov", "valCabSeatZ", "valCabSeatY",
      "valRenderScale", "valMirrorRes", "valMirrorDist", "valShadowDist", "valTrafficDensity",
      "valCabSusp",
      "seatAdjustModal", "f4ValX", "f4ValY", "f4ValZ", "f4ValFov",
      "raTelSpeed", "raTelGear", "raTelFuel", "raTelClock", "cabHudRestoreBtn",
      "compassBadge", "legBadge", "raStatusStrip", "raStatusFatigue", "raStatusCargo", "raStatusDeadline",
      "raStatusFatigueRow", "raStatusCargoRow", "raStatusDeadlineRow",
      "raStatusAvgRow", "raStatusAvg", "refuelModal", "rfStation", "rfPrice", "rfGaugeFill", "rfLitres", "rfCap", "rfCost", "cameraFlash",
      "lpCompanyName", "lpStatLevel", "lpStatMoney", "lpStatDeliveries", "lpStatDistance",
      "lpStatGarages", "lpStatPlay", "lpHome", "lpTruckName", "lpTruckSub", "lpTruckSpecs", "lpRecent",
      "lpJobsBtn", "lpGarageBtn", "lpCareerBtn", "lpSettingsBtn",
    ];
    for (const id of ids) this.el[id] = root.querySelector("#" + id) as HTMLElement;
    this.el.cabHudRestoreBtn?.addEventListener("click", () => this.toggleCabHudOverlay());
    this.miniCtx = (root.querySelector("#minimap") as HTMLCanvasElement).getContext("2d");
    this.worldMapCanvas = root.querySelector("#worldMapCanvas") as HTMLCanvasElement;
    this.worldMapCtx = this.worldMapCanvas.getContext("2d");

    (root.querySelector("#startBtn") as HTMLButtonElement).addEventListener("click", () => { this.onStart?.(); });
    (root.querySelector("#nextJobBtn") as HTMLButtonElement).addEventListener("click", () => { this.onNextJob?.(); });
    (root.querySelector("#sumOpenMarketBtn") as HTMLButtonElement).addEventListener("click", () => { this.handlers?.onOpenFreightMarket?.(); });
    (root.querySelector("#sumOpenGarageBtn") as HTMLButtonElement).addEventListener("click", () => { this.handlers?.onOpenGarage?.(); });
    (root.querySelector("#pauseMarketBtn") as HTMLButtonElement).addEventListener("click", () => { this.handlers?.onOpenFreightMarket?.(); });
    (root.querySelector("#pauseGarageBtn") as HTMLButtonElement).addEventListener("click", () => { this.handlers?.onOpenGarage?.(); });
    (root.querySelector("#pauseMapBtn") as HTMLButtonElement).addEventListener("click", () => { this.handlers?.onToggleWorldMap?.(true); });
    (root.querySelector("#pauseCareerBtn") as HTMLButtonElement).addEventListener("click", () => { this.handlers?.onOpenCareer?.(); });

    // Phase 7: tabbed Pause/Settings (Gameplay / Graphics / Controls)
    root.querySelectorAll(".pauseTabBtn").forEach((btn) => {
      btn.addEventListener("click", () => this.setPauseTab((btn as HTMLElement).dataset.ptab as PauseTab));
    });
    // Player settings no longer expose manual trailer GLB swap; keep QA override behind ?debug=1
    try {
      const dbg = new URLSearchParams(location.search).get("debug") === "1";
      const trailerRow = root.querySelector("#trailerGlbRow") as HTMLElement | null;
      if (trailerRow) trailerRow.style.display = dbg ? "flex" : "none";
    } catch { /* ignore */ }

    // Phase 7: Career Launchpad quick navigation (starts career then opens chosen panel)
    const navAfterStart = (fn: () => void) => {
      if (!this.root.classList.contains("started")) this.onStart?.();
      window.setTimeout(fn, 30);
    };
    (root.querySelector("#lpJobsBtn") as HTMLButtonElement)?.addEventListener("click", () => navAfterStart(() => this.handlers?.onOpenFreightMarket?.()));
    (root.querySelector("#lpGarageBtn") as HTMLButtonElement)?.addEventListener("click", () => navAfterStart(() => this.handlers?.onOpenGarage?.()));
    (root.querySelector("#lpCareerBtn") as HTMLButtonElement)?.addEventListener("click", () => navAfterStart(() => this.handlers?.onOpenCareer?.()));
    (root.querySelector("#lpSettingsBtn") as HTMLButtonElement)?.addEventListener("click", () => navAfterStart(() => this.handlers?.onOpenPause?.()));

    // Route Advisor controls
    root.querySelectorAll(".raTab").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.setRouteAdvisorTab((btn as HTMLElement).dataset.tab as RouteAdvisorTab);
      });
    });
    (root.querySelector("#raModeBtn") as HTMLButtonElement).addEventListener("click", () => this.cycleRouteAdvisorMode());
    (root.querySelector("#raExpandBtn") as HTMLButtonElement).addEventListener("click", () => this.setRouteAdvisorMode("full"));
    (root.querySelector("#raBtnJobs") as HTMLButtonElement).addEventListener("click", () => this.handlers?.onOpenFreightMarket?.());
    (root.querySelector("#raBtnGarage") as HTMLButtonElement).addEventListener("click", () => this.handlers?.onOpenGarage?.());
    (root.querySelector("#raBtnMap") as HTMLButtonElement).addEventListener("click", () => this.handlers?.onToggleWorldMap?.(!this.worldMapOpen));
    (root.querySelector("#raBtnTab") as HTMLButtonElement).addEventListener("click", () => this.cycleRouteAdvisorTab());
    (root.querySelector("#raBtnMirrors") as HTMLButtonElement).addEventListener("click", () => this.handlers?.onCycleHudMirrors?.());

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

    // Clickable depot pins on M World Map -> open Freight Market filtered to that depot!
    this.worldMapCanvas.addEventListener("click", (ev) => {
      if (!this.worldMapOpen || !this.worldMapCanvas) return;
      const rect = this.worldMapCanvas.getBoundingClientRect();
      const scaleX = this.worldMapCanvas.width / rect.width;
      const scaleY = this.worldMapCanvas.height / rect.height;
      const cx = (ev.clientX - rect.left) * scaleX;
      const cy = (ev.clientY - rect.top) * scaleY;
      for (const hit of this.worldMapDepotHits) {
        if (Math.hypot(cx - hit.mx, cy - hit.my) <= 22) {
          this.handlers?.onToggleWorldMap?.(false);
          this.handlers?.onOpenFreightMarket?.(hit.depotId);
          return;
        }
      }
    });

    this.wireSettings(root);

    // Phase 7 Career Launchpad intentionally keeps #startScreen transparent in the
    // center so the live 3D camera slowly orbiting the parked home-garage truck shows through.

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

  toggleCabHudOverlay(v?: boolean): boolean {
    const next = v !== undefined ? Boolean(v) : !this.cabHudOverride;
    this.cabHudOverride = next;
    if (this.lastSnapshot) {
      const cleanCab = this.lastSnapshot.cameraMode === "cab" && !this.cabHudOverride;
      this.root.classList.toggle("cab-clean", cleanCab);
    }
    return this.cabHudOverride;
  }

  /** Phase 14 stabilization: sync cab HUD visibility immediately on camera mode switch (no one-frame/headless RTT lag). */
  syncCameraCleanCab(mode: string): void {
    const cleanCab = mode === "cab" && !this.cabHudOverride;
    this.root.classList.toggle("cab-clean", cleanCab);
    if (this.lastSnapshot) this.lastSnapshot.cameraMode = mode as HudSnapshot["cameraMode"];
  }

  toggleLegacyDash(v?: boolean): boolean {
    this.legacyDashVisible = v !== undefined ? Boolean(v) : !this.legacyDashVisible;
    this.root.classList.toggle("show-legacy-dash", this.legacyDashVisible);
    return this.legacyDashVisible;
  }

  setRouteAdvisorMode(mode: RouteAdvisorMode): RouteAdvisorMode {
    this.routeAdvisorMode = mode;
    const ra = this.el.routeAdvisor;
    ra.classList.remove("mode-full", "mode-compact", "mode-minimal");
    ra.classList.add(`mode-${mode}`);
    return mode;
  }

  cycleRouteAdvisorMode(): RouteAdvisorMode {
    return this.setRouteAdvisorMode(nextRouteAdvisorMode(this.routeAdvisorMode));
  }

  pauseTab: PauseTab = "gameplay";
  setPauseTab(tab: PauseTab): PauseTab {
    this.pauseTab = tab;
    this.root.querySelectorAll(".pauseTabBtn").forEach((b) => {
      b.classList.toggle("active", (b as HTMLElement).dataset.ptab === tab);
    });
    for (const t of ["gameplay", "graphics", "controls"] as const) {
      const pane = this.root.querySelector(`#pausePane-${t}`);
      if (pane) pane.classList.toggle("active", t === tab);
    }
    return tab;
  }

  setRouteAdvisorTab(tab: RouteAdvisorTab): RouteAdvisorTab {
    this.routeAdvisorTab = tab;
    this.root.querySelectorAll(".raTab").forEach((b) => {
      b.classList.toggle("active", (b as HTMLElement).dataset.tab === tab);
    });
    for (const t of ["gps", "job", "truck"] as const) {
      const pane = this.root.querySelector(`#raPane-${t}`);
      if (pane) pane.classList.toggle("active", t === tab);
    }
    if (this.routeAdvisorMode === "minimal") {
      this.setRouteAdvisorMode("full");
    }
    return tab;
  }

  cycleRouteAdvisorTab(): RouteAdvisorTab {
    return this.setRouteAdvisorTab(nextRouteAdvisorTab(this.routeAdvisorTab));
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
    q<HTMLButtonElement>("#applyQualityBtn").addEventListener("click", () => {
      const sel = q<HTMLSelectElement>("#setQuality").value as "low" | "medium" | "high";
      this.handlers?.onQuality(sel);
      location.reload();
    });
    q<HTMLInputElement>("#setShowFps").addEventListener("change", (e) => this.handlers?.onShowFps((e.target as HTMLInputElement).checked));
    q<HTMLInputElement>("#setRenderScale").addEventListener("input", (e) => {
      const v = (e.target as HTMLInputElement).valueAsNumber;
      this.el.valRenderScale.textContent = `${v.toFixed(2)}×`;
      this.handlers?.onRenderScale?.(v);
    });
    q<HTMLInputElement>("#setMirrorRes").addEventListener("input", (e) => {
      const v = (e.target as HTMLInputElement).valueAsNumber;
      this.el.valMirrorRes.textContent = `${Math.round(v * 100)}%`;
      this.handlers?.onMirrorResolution?.(v);
    });
    q<HTMLInputElement>("#setMirrorDist").addEventListener("input", (e) => {
      const v = (e.target as HTMLInputElement).valueAsNumber;
      this.el.valMirrorDist.textContent = `${Math.round(v)}m`;
      this.handlers?.onMirrorDistance?.(v);
    });
    q<HTMLInputElement>("#setShadowDist").addEventListener("input", (e) => {
      const v = (e.target as HTMLInputElement).valueAsNumber;
      this.el.valShadowDist.textContent = `${Math.round(v)}m`;
      this.handlers?.onShadowDistance?.(v);
    });
    q<HTMLInputElement>("#setTrafficDensity").addEventListener("input", (e) => {
      const v = (e.target as HTMLInputElement).valueAsNumber;
      this.el.valTrafficDensity.textContent = `${Math.round(v * 100)}%`;
      this.handlers?.onTrafficDensity?.(v);
    });
    q<HTMLInputElement>("#setCabSusp").addEventListener("input", (e) => {
      const v = (e.target as HTMLInputElement).valueAsNumber;
      this.el.valCabSusp.textContent = `${Math.round(v * 100)}%`;
      this.handlers?.onCabSuspension?.(v);
    });
    q<HTMLSelectElement>("#setWeather").addEventListener("change", (e) => {
      this.handlers?.onWeatherState?.((e.target as HTMLSelectElement).value);
    });
    q<HTMLInputElement>("#setWeatherAuto").addEventListener("change", (e) => {
      this.handlers?.onWeatherAutoCycle?.((e.target as HTMLInputElement).checked);
    });
    q<HTMLSelectElement>("#setWiperMode").addEventListener("change", (e) => {
      this.handlers?.onWiperMode?.((e.target as HTMLSelectElement).value as WiperMode);
    });
    q<HTMLSelectElement>("#setHeadlightMode").addEventListener("change", (e) => {
      this.handlers?.onHeadlightMode?.((e.target as HTMLSelectElement).value as "low" | "high");
    });
    q<HTMLInputElement>("#setSpeedLimiter").addEventListener("change", (e) => {
      this.handlers?.onSpeedLimiter?.((e.target as HTMLInputElement).checked);
    });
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

    const emitSeat = (patch: Partial<CabSeatConfig>) => { this.handlers?.onCabSeat?.(patch); };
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
    (q<HTMLInputElement>("#setSpeedLimiter")).checked = p.settings.speedLimiterEnabled;
    (q<HTMLInputElement>("#setRenderScale")).value = String(p.settings.renderScale);
    this.el.valRenderScale.textContent = `${p.settings.renderScale.toFixed(2)}×`;
    (q<HTMLInputElement>("#setMirrorRes")).value = String(p.settings.mirrorResolution);
    this.el.valMirrorRes.textContent = `${Math.round(p.settings.mirrorResolution * 100)}%`;
    (q<HTMLInputElement>("#setMirrorDist")).value = String(p.settings.mirrorDistance);
    this.el.valMirrorDist.textContent = `${Math.round(p.settings.mirrorDistance)}m`;
    (q<HTMLInputElement>("#setShadowDist")).value = String(p.settings.shadowDistance);
    this.el.valShadowDist.textContent = `${Math.round(p.settings.shadowDistance)}m`;
    (q<HTMLInputElement>("#setTrafficDensity")).value = String(p.settings.trafficDensity);
    this.el.valTrafficDensity.textContent = `${Math.round(p.settings.trafficDensity * 100)}%`;
    (q<HTMLInputElement>("#setCabSusp")).value = String(p.settings.cabSuspension);
    this.el.valCabSusp.textContent = `${Math.round(p.settings.cabSuspension * 100)}%`;
    (q<HTMLSelectElement>("#setWeather")).value = p.settings.weatherState;
    (q<HTMLInputElement>("#setWeatherAuto")).checked = p.settings.weatherAutoCycle;
    (q<HTMLSelectElement>("#setHeadlightMode")).value = p.settings.headlightMode;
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
    this.el.profileSummary.textContent =
      `Lv.${p.career.level} (${p.career.xp} XP) · NT$ ${fmtNT(p.money)} · 送達 ${p.lifetime.deliveries} 趟 · 里程 ${p.lifetime.totalDistanceKm.toFixed(1)} km`;
    for (const a of BIND_ACTIONS) {
      const btn = this.root.querySelector("#bind-" + a.id) as HTMLButtonElement | null;
      if (!btn) continue;
      const isCap = this.capturing === a.id;
      btn.classList.toggle("capturing", isCap);
      btn.textContent = isCap ? "按任意鍵… (Esc 取消)" : keyLabel(p.keybinds[a.id]);
    }
    this.garageModal.refresh(p);
    this.careerModal.refresh(p);
    this.refreshLaunchpad(p);
  }

  /** Phase 7 ETS2 Career Launchpad: company summary, active truck showcase & quick nav. */
  private refreshLaunchpad(p: ProfileData): void {
    const set = (id: string, text: string) => { if (this.el[id]) this.el[id].textContent = text; };
    const model = getTruckModel(p.phase6.currentTruckModel);
    const play = Math.max(0, Math.floor(p.lifetime.playTimeSec ?? 0));
    const ph = Math.floor(play / 3600), pm = Math.floor((play % 3600) / 60);
    set("lpStatLevel", `Lv.${p.career.level}`);
    set("lpStatMoney", `NT$ ${fmtNT(p.money)}`);
    set("lpStatDeliveries", `${p.lifetime.deliveries} 趟`);
    set("lpStatDistance", `${p.lifetime.totalDistanceKm.toFixed(1)} km`);
    set("lpStatGarages", `${p.phase6.ownedGarages.length} 座`);
    set("lpStatPlay", formatPlaytime(play));
    set("lpCompanyName", `榮聯貨運 · 花東車隊 Rong-Lian Freight${p.phase6.ownedGarages.length > 0 ? " · 自營車庫" : ""}`);
    set("lpTruckName", model.nameZh);
    set("lpTruckSub", `${model.nameEn} · ${model.descZh}`);
    if (this.el.lpTruckSpecs) {
      const acc = p.garage.equippedAccessories.length;
      const gb = getGearboxSpec(p.garage.equippedGearbox);
      const garageNames = p.phase6.ownedGarages
        .map((id) => getRegionalGarageDef(id)?.nameZh ?? "自有車庫")
        .join(" · ");
      this.el.lpTruckSpecs.innerHTML =
        `<span>${model.hp} hp</span><span>${model.torqueNm.toLocaleString()} Nm</span>` +
        `<span>${gb.gearCount} 速</span><span>LHD 左駕</span>` +
        `<span>🎨 ${getPaintSpec(p.garage.equippedPaint).nameZh}</span>` +
        (acc > 0 ? `<span>✨ ${acc} 套件</span>` : "") +
        (p.phase6.ownedGarages.length > 0 ? `<span>🏭 ${garageNames}</span>` : "");
    }
    if (this.el.lpHome) {
      const home = p.phase6.ownedGarages.includes("hualien")
        ? "🏭 花蓮港貨運站 · 台11線 0K<br><span class=\"lpHomePhrase\">自有車庫已啟用 · Hualien Port Home Garage</span>"
        : "🏛 花蓮港貨運站 · 台11線 0K<br><span class=\"lpHomePhrase\">Hualien Depot（可於生涯分頁設立自有車庫）</span>";
      this.el.lpHome.innerHTML = home;
    }
    if (this.el.lpRecent) {
      const ach = p.phase6.achievements.length;
      this.el.lpRecent.innerHTML =
        `📦 已送達 <b>${p.lifetime.deliveries}</b> 趟 · 累計收入 <b>NT$ ${Math.round(p.lifetime.totalEarningsNT).toLocaleString()}</b> · 🏆 成就 ${ach} 項<br>` +
        (p.lifetime.deliveries > 0
          ? `最新車隊配置：${model.nameZh}（${model.hp} hp）`
          : `尚未出發 — 承接第一份貨運合約，展開花東雙走廊貨運生涯！`);
    }
  }

  /** Phase-8: live playtime readout (called ~2 Hz while driving so Launchpad/Saves never show stale 0m). */
  updateLivePlaytime(totalSec: number): void {
    if (this.lastProfile?.lifetime) this.lastProfile.lifetime.playTimeSec = totalSec;
    if (this.el.lpStatPlay) this.el.lpStatPlay.textContent = formatPlaytime(totalSec);
  }

  /** Phase-8: hide Route Advisor while any blocking modal is visible. */
  refreshModalMask(): void {
    const selectors = ["#paused", "#worldMapModal", "#freightMarketModal", "#garageModal", "#careerModal", "#citationModal", "#seatAdjustModal", "#summary", "#dockChoiceModal"];
    let anyOpen = false;
    for (const sel of selectors) {
      const el = this.root.querySelector(sel) as HTMLElement | null;
      if (!el) continue;
      const inline = el.style.display;
      if (inline && inline !== "none") { anyOpen = true; break; }
      if (!inline) {
        try { if (window.getComputedStyle(el).display !== "none") { anyOpen = true; break; } } catch { /* ignore */ }
      }
    }
    this.root.classList.toggle("modals-open", anyOpen);
  }

  getCompassInfo(): { headingDeg: number; cardinal: string } {
    return { headingDeg: +this.compassHeadingDeg.toFixed(1), cardinal: this.compassCardinal };
  }

  setCapturing(action: keyof Keybinds | null) {
    this.capturing = action;
    if (this.lastProfile) this.refreshSettings(this.lastProfile);
  }
  getCapturing() { return this.capturing; }
  setLowfxNote(text: string) { if (this.el.lowfxNote) this.el.lowfxNote.textContent = text; }
  /** Phase 7: 60 ms white screen-flash when a speed camera / average-speed zone fires. */
  triggerCameraFlash(): void {
    this.cameraFlashCount++;
    const el = this.el.cameraFlash;
    if (!el) return;
    el.style.opacity = "0.82";
    window.clearTimeout(this.cameraFlashTimer);
    this.cameraFlashTimer = window.setTimeout(() => { el.style.opacity = "0"; }, 60);
  }

  getCitationInfo(): { open: boolean; acknowledged: boolean } {
    return { open: this.citationModal.open, acknowledged: this.citationModal.lastAcknowledged };
  }

  setTutorial(step: number, text: string): void {
    const el = this.el.tutorialBanner;
    if (!el) return;
    if (step >= 99 || !text) {
      el.style.display = "none";
      el.textContent = "";
      return;
    }
    el.style.display = "block";
    el.textContent = text;
  }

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
    this.refreshModalMask();
  }

  setSeatAdjustOpen(v: boolean) {
    if (this.el.seatAdjustModal) {
      this.el.seatAdjustModal.style.display = v ? "flex" : "none";
    }
    this.refreshModalMask();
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

  /** Phase 10: keep Settings wiper selector in sync with U/O key & gamepad cycling. */
  syncWiperMode(mode: WiperMode) {
    const sel = this.root.querySelector("#setWiperMode") as HTMLSelectElement | null;
    if (sel) sel.value = mode;
  }

  syncHeadlightMode(mode: "low" | "high") {
    const sel = this.root.querySelector("#setHeadlightMode") as HTMLSelectElement | null;
    if (sel) sel.value = mode;
  }

  setHudMirrorLayout(mode: HudMirrorMode) {
    this.root.classList.toggle("hud-mirrors-both", mode === "both");
    this.root.classList.toggle("hud-mirrors-right", mode === "right");
  }

  hideStart() { this.el.startScreen.style.display = "none"; this.root.classList.add("started"); this.refreshModalMask(); }
  setPadStatus(text: string) {
    if (this.el.padStatus) this.el.padStatus.textContent = text;
    const live = this.root.querySelector("#padLiveStatus") as HTMLElement | null;
    if (live) live.textContent = text;
  }

  showSummary(job: JobState, money: number, xpProg?: XpProgress) {
    const st = job.lastSettlement;
    const nt = (v: number) => `NT$ ${fmtNT(v)}`;
    const modeTag = job.mode === "freight" ? "貨運市場 Freight Market" : "快速任務 Quick Job";
    this.el.sumCargo.textContent = `[${modeTag}] ${job.cargoZh} (${job.cargoMassTonnes} t) · ${job.from.nameZh} → ${job.to.nameZh}`;

    const gross = job.lastGrossPay || job.payment + job.lastBonus;
    const cargoPen = job.lastCargoPenaltyNT;
    const fatPen = job.lastFatiguePenaltyNT;
    const fines = job.lastFinesNT;
    const net = job.lastNetPay || job.lastPayment;
    this.el.sumPay.textContent = net === gross ? nt(net) : `NET ${nt(net)}`;

    const lines: string[] = [];
    if (st) {
      lines.push(`基礎運費 Base pay：<b>${nt(st.basePayNT)}</b>`);
      if (st.skillBonusNT > 0) lines.push(`技能加成 Skill bonus：<b style="color:#8ef5b5">+${nt(st.skillBonusNT)}</b>`);
      if (st.dockingBonusNT > 0) lines.push(`停靠獎金 ${st.dockingLabelZh}：<b style="color:#ffd978">+${nt(st.dockingBonusNT)} (+25%)</b>`);
      else lines.push(`停靠方式 Docking：${st.dockingLabelZh}`);
      if (st.onTimeBonusNT > 0) lines.push(`準時獎金 On-time bonus：<b style="color:#8ef5b5">+${nt(st.onTimeBonusNT)}</b>`);
      if (st.expressBonusNT > 0) lines.push(`特急準時獎金 Express bonus：<b style="color:#8ef5b5">+${nt(st.expressBonusNT)}</b>`);
      if (st.deadlineLatePenaltyNT > 0) lines.push(`逾限扣款 Late penalty：<span style="color:#ff9e85">-${nt(st.deadlineLatePenaltyNT)}</span>`);
      if (st.urgentLatePenaltyNT > 0) lines.push(`急件逾時扣減 Urgent late：<span style="color:#ff9e85">-${nt(st.urgentLatePenaltyNT)}</span>`);
      if (st.reimbursedNT > 0) lines.push(`快速任務油修報銷 Reimbursed：<b style="color:#9ee0ff">+${nt(st.reimbursedNT)}</b>`);
      lines.push(`毛運費 Gross pay：<b>${nt(gross)}</b>`);
    } else {
      lines.push(`毛運費 Gross pay：<b>${nt(gross)}</b>`);
    }
    if (st && st.damageClaimNT > 0) lines.push(`貨損索賠 Cargo claim (${job.cargoDamagePct.toFixed(0)}%)：<span style="color:#ff9e85">-${nt(st.damageClaimNT)}</span>`);
    if (job.legCount > 1) lines.push(`多段合約 Multi-leg ${job.legCount} 段合計實領：<b>${nt(job.contractEarnedNT)}</b>（含本段）`);
    if (cargoPen > 0) lines.push(`貨損扣款 Cargo damage (${job.cargoDamagePct.toFixed(0)}%)：-${nt(cargoPen)}`);
    if (fines > 0) lines.push(`交通罰單 Traffic fines：-${nt(fines)}`);
    if (fatPen > 0) lines.push(`疲勞扣款 Fatigue penalty：-${nt(fatPen)}`);
    if (cargoPen === 0 && fatPen === 0 && fines === 0 && !(st && st.damageClaimNT > 0)) {
      lines.push(`<b style="color:#8fd6a0">✓ 完美無扣款 — NET = 毛運費 No deductions</b>`);
    } else {
      lines.push(`<b>實領 NET credited：${nt(net)}</b>`);
    }
    lines.push(`用時 ${Math.round(job.lastTime)} 秒 · 目前錢包餘額 <b>${nt(money)}</b>`);
    this.el.sumDetail.innerHTML = lines.join("<br>");

    // XP & Level bar
    const prog = xpProg ?? getXpProgress(job.lastXpEarned, 0);
    const xpDetailParts = st
      ? [
          `基礎 +${st.baseXp}`,
          st.dockingXp > 0 ? `停靠 +${st.dockingXp}` : "",
          st.perfectDockXp > 0 ? `完美入庫 +${st.perfectDockXp}` : "",
          st.cleanHaulXp > 0 ? `無損 +${st.cleanHaulXp}` : "",
        ].filter(Boolean).join(" · ")
      : `+${job.lastXpEarned} XP`;
    const lvlUpBadge = prog.levelsGained > 0 ? ` 🎉 升級 Lv.${prog.level} (+${prog.levelsGained} 技能點)` : "";
    this.el.sumXpHead.innerHTML = `<span>⭐ 獲得 +${job.lastXpEarned} XP（${xpDetailParts}）${lvlUpBadge}</span><span>Lv.${prog.level} · ${prog.xpInLevel}/${prog.xpForNextLevel}</span>`;
    this.el.sumXpFill.style.width = `${prog.progressPct}%`;

    this.el.summary.style.display = "flex";
    this.el.centerMsg.textContent = "";
    this.refreshModalMask();
  }

  hideSummary() { this.el.summary.style.display = "none"; this.refreshModalMask(); }
  setPaused(v: boolean) {
    this.el.paused.style.display = v ? "flex" : "none";
    this.el.paused.style.flexDirection = "column";
    this.refreshModalMask();
  }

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
    const speedRounded = String(Math.round(Math.abs(s.speedKmh)));
    this.el.speed.textContent = speedRounded;
    this.el.gear.textContent = s.gear;
    this.el.rpm.textContent = String(s.rpm);
    this.el.rpmBar.style.width = `${Math.max(4, Math.min(100, ((s.rpm - 550) / 1700) * 100))}%`;
    const moneyText = `NT$ ${fmtNT(s.money)}`;
    this.el.money.textContent = moneyText;
    this.el.raMinMoney.textContent = moneyText;

    // Phase 7: compass heading from the truck CHASSIS WORLD FORWARD VECTOR
    // (Math.atan2(fwd.x, fwd.z), matching LH map N=+Z / E=+X / S=-Z / W=-X).
    // Never derived from velocity, so a stopped south-facing truck reads S, not N.
    const chassisFwd = worldForwardFromYaw(s.truckYaw);
    const headingDeg = compassHeadingFromForward(chassisFwd.x, chassisFwd.z);
    this.compassHeadingDeg = headingDeg;
    this.compassCardinal = compassCardinalFromHeading(headingDeg);
    const cardIdx = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"].indexOf(this.compassCardinal);
    const dirsZh = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"];
    if (this.el.compassBadge) {
      this.el.compassBadge.textContent = `🧭 ${this.compassCardinal} ${dirsZh[Math.max(0, cardIdx)]} ${String(Math.round(headingDeg) % 360).padStart(3, "0")}°`;
      this.el.compassBadge.title = `車頭方位 Chassis forward heading: ${headingDeg.toFixed(1)}° ${this.compassCardinal}`;
    }

    // Compact ETS2 bottom-right micro-telemetry ribbon + auto-hide duplicate HUD panels in Cab View!
    const cleanCab = s.cameraMode === "cab" && !this.cabHudOverride;
    this.root.classList.toggle("cab-clean", cleanCab);
    if (this.el.raTelSpeed) this.el.raTelSpeed.textContent = speedRounded;
    if (this.el.raTelGear) this.el.raTelGear.textContent = s.gear;
    if (this.el.raTelFuel && s.fuelLitres !== undefined) {
      this.el.raTelFuel.textContent = `⛽ ${Math.round(s.fuelLitres)}L`;
    }
    if (this.el.raTelClock && s.timeOfDayHours !== undefined) {
      const h = ((s.timeOfDayHours % 24) + 24) % 24;
      const hh = String(Math.floor(h)).padStart(2, "0");
      const mm = String(Math.floor((h % 1) * 60)).padStart(2, "0");
      const icon = (s.rainIntensity ?? 0) > 0.25 ? "🌧" : (s.timePhase === "Night" || h < 5.5 || h >= 19.5) ? "🌙" : (s.timePhase === "Golden Hour" || s.timePhase === "Dusk" || s.timePhase === "Dawn") ? "🌅" : "☀";
      this.el.raTelClock.textContent = `${hh}:${mm} ${icon}`;
      this.el.raTelClock.title = `動態遊戲時鐘 Game clock: ${hh}:${mm} · ${s.timePhase ?? ""}（1 real sec = 1 game min）`;
    }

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
    const beamHigh = s.headlightMode === "high";
    this.el.pillLights.className = s.lightsOn ? "rigPill activeGold" : "rigPill";
    this.el.pillLights.textContent = s.lightsOn ? (beamHigh ? "💡 遠光 HIGH" : "💡 近光 LOW") : "💡 關 OFF";
    if (this.el.pillWeather) {
      const wLabel = s.weatherLabelZh ?? "晴朗";
      this.el.pillWeather.textContent = `${s.weatherIcon ?? "☀"} ${wLabel}${s.weatherAutoCycle ? " 🔁" : ""}`;
      this.el.pillWeather.className = s.weatherState && s.weatherState !== "clear" ? "rigPill activeCyan" : "rigPill";
      this.el.pillWeather.title = `東台灣天氣 East Taiwan weather${s.weatherAutoCycle ? " · 自動循環 Auto-Cycle ON" : ""}`;
    }

    const coupled = s.coupled ?? true;
    const cargoT = s.cargoMassTonnes ?? 0;
    const totalT = s.totalMassTonnes ?? (coupled ? 15.3 : 8.5);
    const tvSpec = s.trailerVariant ? TRAILER_VARIANT_SPECS[s.trailerVariant] : null;
    const wiperLabel = s.wiperMode === "int" ? "間歇 INT" : s.wiperMode === "slow" ? "低速 LOW" : s.wiperMode === "fast" ? "高速 HIGH" : "";
    const wiperTag = wiperLabel ? ` · 🌧 ${wiperLabel}` : "";
    this.el.coupleBadge.textContent = coupled
      ? `🔗 ${tvSpec ? tvSpec.labelZh : "聯結"}${wiperTag}`
      : `🚛 單車頭 BOBTAIL${wiperTag}`;
    this.el.cargoMassText.textContent = coupled
      ? `貨載 ${cargoT}t · ${totalT.toFixed(1)}t`
      : `空車頭 · ${totalT.toFixed(1)}t`;

    if (s.fuelLitres !== undefined) {
      const cap = s.fuelCapacityLitres ?? 350;
      const pct = Math.max(0, Math.min(100, (s.fuelLitres / cap) * 100));
      this.el.fuelText.textContent = `${Math.round(s.fuelLitres)}L`;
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

    // ---- Route Advisor GPS / Job / Truck & Compact/Minimal Updates ----
    const job = s.job;
    const phaseKey = job.phase + job.cargoZh + job.from.id + job.to.id + job.mode;
    if (phaseKey !== this.lastPhase) {
      this.lastPhase = phaseKey;
      const phaseZh: Record<string, string> = {
        toPickup: job.requiresPhysicalCoupling ? "🔗 前往出發站實體連結拖車 (T)" : "📦 前往裝貨區 — GET CARGO",
        loading: "裝貨中 LOADING",
        toDeliver: "🚚 運送中 — DELIVER",
        docking: "🔄 停靠入庫中 — DOCKING BAY",
        unloading: "卸貨中 UNLOADING",
        summary: "✅ 已送達 DELIVERED",
      };
      this.el.jobPhase.textContent = phaseZh[job.phase] ?? job.phase;
      this.el.jobTitle.textContent = `${job.cargoZh}（${job.cargoMassTonnes} t）`;
      this.el.jobSub.textContent = job.phase === "summary"
        ? `${job.from.nameZh} → ${job.finalDepot?.nameZh ?? job.to.nameZh} 完成！`
        : `${job.mode === "freight" ? "貨運市場" : "快速任務"} · ${job.from.nameZh} → ${job.to.nameZh}` +
          (job.legCount > 1 ? `（多段 ${job.legIndex + 1}/${job.legCount} · 終點 ${job.finalDepot?.nameZh ?? job.to.nameZh}）` : "") +
          (job.express ? " · ⚡特急限時" : "");
      const modsHtml = job.modifiers
        .map((m) => `<span class="fmModChip" style="background:${MODIFIER_LABELS[m].color}">${MODIFIER_LABELS[m].zh}</span>`)
        .join("");
      this.el.raJobMeta.innerHTML =
        `<div>拖車：<b>${TRAILER_VARIANT_SPECS[job.trailer]?.labelZh ?? job.trailer}</b> · 預估 <b>+${job.baseXp} XP</b></div>` +
        (modsHtml ? `<div style="margin-top:3px">${modsHtml}</div>` : "");
    }

    const effDeadline = job.deadlineSec ?? job.urgentDeadlineSec;
    if (effDeadline !== null && (job.phase === "toDeliver" || job.phase === "docking")) {
      const remSec = Math.max(0, Math.ceil(effDeadline - job.elapsed));
      const mm = Math.floor(remSec / 60);
      const ss = String(remSec % 60).padStart(2, "0");
      this.el.raUrgentRow.style.display = "block";
      this.el.raUrgentTimer.textContent = remSec > 0 ? `${job.express ? "⚡" : "⏱"} ${mm}:${ss}` : "逾時 OVERDUE";
    } else {
      this.el.raUrgentRow.style.display = "none";
    }

    const fmtKm = (km: number) => {
      const v = Math.max(0, km);
      return v < 1 ? `${Math.round(v * 1000)} m` : `${v.toFixed(1)} km`;
    };
    const distKmNow = Math.max(0, s.distanceKmShown ?? 0);
    const atDestination = job.phase === "summary" || job.phase === "docking" || distKmNow < 0.05;
    const etaMin = distKmNow < 0.05
      ? 0
      : Math.max(1, Math.round((distKmNow / Math.max(35, Math.abs(s.speedKmh) || 55)) * 60));
    this.el.raRemKm.textContent = job.phase === "summary"
      ? "已完成送達"
      : atDestination
        ? (job.phase === "docking" ? "已抵達停靠車格" : "已抵達目的地")
        : `剩餘 ${fmtKm(distKmNow)}`;
    this.el.raEtaTxt.textContent = job.phase === "summary"
      ? `已結算 · NT$${job.lastPayment.toLocaleString()}`
      : atDestination
        ? (job.phase === "docking" ? "停靠中 DOCKING" : "ETA 0 min")
        : `ETA ~${etaMin} min · NT$${job.payment.toLocaleString()}`;

    const expPct = s.exploration?.exploredPercent ?? 0;
    this.el.raExploreTag.textContent = `探索 ${expPct.toFixed(1)}%`;
    this.el.wmExploreBadge.textContent = `花東探索率 ${expPct.toFixed(1)}%（${(s.exploration?.exploredKm ?? 0).toFixed(1)} / ${(s.exploration?.totalKm ?? 30).toFixed(1)} km）`;

    if (job.phase === "summary") {
      this.el.jobDist.textContent = `已賺 NT$ ${job.lastPayment.toLocaleString()} — 按 Enter 接下一份工作`;
      this.el.gpsTurn.style.display = "none";
    } else if (s.loadingProgress > 0) {
      this.el.jobDist.textContent = job.phase === "toPickup" ? "裝貨中… Loading cargo" : "卸貨中… Unloading";
    } else {
      this.el.jobDist.textContent = atDestination
        ? (job.phase === "docking" ? "停靠中 — 對準車格後按 T 脫鉤" : `已抵達目的地 — 請停靠車格 · NT$${job.payment.toLocaleString()}`)
        : `距離 ${fmtKm(distKmNow)} · 預估 NT$ ${job.payment.toLocaleString()}`;
      if (s.nextTurn) {
        this.el.gpsTurn.style.display = "flex";
        const iconMap = { straight: "↑", left: "↰", right: "↱", arrive: "🏁" };
        const labelMap = { straight: "直行", left: "左轉", right: "右轉", arrive: "抵達" };
        const routeStr = s.nextTurn.nextRouteCode === "connector" ? "聯絡道" : s.nextTurn.nextRouteCode;
        if (s.nextTurn.rerouting) {
          this.el.gpsTurnIcon.textContent = "⟳";
          this.el.gpsTurnText.textContent = `重新規劃路線 Rerouting...（${routeStr} · ${s.nextTurn.nodeNameZh}）`;
        } else if (s.nextTurn.uTurn) {
          this.el.gpsTurnIcon.textContent = "↺";
          this.el.gpsTurnText.textContent = `請迴轉 U-turn 返回路線（${routeStr} · ${s.nextTurn.nodeNameZh}）`;
        } else {
          this.el.gpsTurnIcon.textContent = iconMap[s.nextTurn.action];
          const dStr = s.nextTurn.distM >= 1000
            ? `${(s.nextTurn.distM / 1000).toFixed(1)} km`
            : `${Math.max(10, Math.round(s.nextTurn.distM / 10) * 10)} m`;
          const arrivedNow = s.nextTurn.distM < 12 && s.nextTurn.action === "arrive";
          this.el.gpsTurnText.textContent = arrivedNow
            ? `已抵達 ${s.nextTurn.nodeNameZh} — 請停靠車格`
            : s.nextTurn.action === "arrive"
              ? `前方 ${dStr} 抵達 ${s.nextTurn.nodeNameZh}`
              : `前方 ${dStr} ${labelMap[s.nextTurn.action]} ${routeStr}（${s.nextTurn.nodeNameZh}）`;
        }
      } else {
        this.el.gpsTurn.style.display = "none";
      }
    }

    const roadCodeStr = s.currentRouteCode
      ? (s.currentRouteCode === "connector" ? "聯絡道" : s.currentRouteCode)
      : "花東公路";
    this.el.gpsRoadBadge.textContent = roadCodeStr;
    this.el.raSpeedLimit.textContent = String(s.currentRoadSpeedLimit ?? 80);
    const elev = Math.round(s.elevationM ?? 0);
    const gr = s.gradePct ?? 0;
    const grSign = gr >= 0.3 ? `+${gr.toFixed(1)}%` : gr <= -0.3 ? `${gr.toFixed(1)}%` : "0.0%";
    this.el.gpsGradeText.textContent = `海拔 ${elev}m · 坡度 ${grSign}`;

    // Phase 7: compact active leg/destination badge above minimap
    if (this.el.legBadge) {
      const dest = job.phase === "summary"
        ? (job.finalDepot ?? job.to)
        : (job.phase === "toPickup" || job.phase === "loading" ? job.from : job.to);
      this.el.legBadge.textContent = job.phase === "summary"
        ? `✅ 已完成 ${dest.nameZh} (${dest.nameEn})`
        : `Leg ${job.legIndex + 1}/${job.legCount} → ${dest.nameZh} (${dest.nameEn})`;
    }

    // Phase 7: 3-row F3 status strip (Fatigue % / Cargo Damage % / Deadline Remaining)
    if (this.el.raStatusStrip) {
      const fat = Math.round(s.fatiguePct ?? 0);
      const cd = (s.cargoDamagePct ?? 0);
      this.el.raStatusFatigue.textContent = `${fat}%`;
      this.el.raStatusFatigueRow.className = `raStatusRow${fat >= 80 ? " danger" : fat >= 50 ? " warn" : ""}`;
      this.el.raStatusCargo.textContent = `${cd.toFixed(1)}%`;
      this.el.raStatusCargoRow.className = `raStatusRow${cd >= 10 ? " danger" : cd > 0.05 ? " warn" : ""}`;
      const stripDeadline = job.deadlineSec ?? job.urgentDeadlineSec;
      let dlText = "— 無時限";
      let dlCls = "raStatusRow";
      if (job.phase === "summary") {
        dlText = "✅ 已送達";
      } else if (stripDeadline !== null && (job.phase === "toDeliver" || job.phase === "docking")) {
        const rem = Math.ceil(stripDeadline - job.elapsed);
        if (rem <= 0) { dlText = "⚠ 逾時 OVERDUE"; dlCls = "raStatusRow danger"; }
        else {
          const hh = Math.floor(rem / 3600);
          const mm = Math.floor((rem % 3600) / 60);
          const ss = String(rem % 60).padStart(2, "0");
          dlText = `${job.express ? "⚡ " : ""}${hh > 0 ? `${hh}:` : ""}${String(mm).padStart(2, "0")}:${ss}`;
          dlCls = `raStatusRow${rem < 60 ? " danger" : rem < 180 ? " warn" : ""}`;
        }
      } else if (stripDeadline !== null) {
        const mm = Math.floor(stripDeadline / 60);
        const ss = String(stripDeadline % 60).padStart(2, "0");
        dlText = `尚未開始 ${mm}:${ss}`;
      }
      this.el.raStatusDeadline.textContent = dlText;
      this.el.raStatusDeadlineRow.className = dlCls;
    }

    // Phase 7: live average-speed zone (區間測速) readout
    if (this.el.raStatusAvgRow) {
      const az = s.avgSpeedZone;
      if (az && az.active) {
        this.el.raStatusAvgRow.style.display = "flex";
        this.el.raStatusAvgRow.className = `raStatusRow${az.avgKmh > az.limitKmh + 10 ? " danger" : az.avgKmh > az.limitKmh ? " warn" : ""}`;
        this.el.raStatusAvg.textContent = `${az.avgKmh.toFixed(1)} km/h · 限 ${az.limitKmh}（剩 ${Math.max(0, Math.round(az.remainingM))} m）`;
      } else {
        this.el.raStatusAvgRow.style.display = "none";
      }
    }

    // Phase 7: tactile hold-to-refuel modal telemetry
    if (this.el.refuelModal) {
      const rf = s.refuel;
      const on = !!rf?.active;
      if (on !== this.refuelVisible) {
        this.refuelVisible = on;
        this.el.refuelModal.style.display = on ? "block" : "none";
      }
      if (on && rf) {
        this.el.rfStation.textContent = rf.stationZh;
        this.el.rfPrice.textContent = rf.priceNT.toFixed(1);
        this.el.rfLitres.textContent = `${rf.litres.toFixed(1)} L`;
        this.el.rfCap.textContent = `${Math.round(rf.capacity)} L`;
        this.el.rfCost.textContent = `NT$ ${fmtNT(rf.costNT)}`;
        this.el.rfGaugeFill.style.width = `${Math.max(0, Math.min(100, (rf.litres / rf.capacity) * 100))}%`;
      }
    }

    // Compact & Minimal Route Advisor summaries
    this.el.raCompactStrip.innerHTML =
      `<b>${roadCodeStr}</b> (限速 ${s.currentRoadSpeedLimit ?? 80}) · 剩餘 <b>${fmtKm(s.distanceKmShown)}</b> · 探索 ${expPct.toFixed(1)}%<br>` +
      `${job.cargoZh} (${job.from.nameZh}→${job.to.nameZh})`;
    this.el.raMinInfo.textContent = `${roadCodeStr} · ${fmtKm(s.distanceKmShown)} · 探索 ${expPct.toFixed(1)}%`;

    // Truck Tab live values
    const fuelL = Math.round(s.fuelLitres ?? 350);
    const estRangeKm = Math.round(fuelL / 0.32);
    this.el.raEngVal.textContent = `${s.engineHp ?? 460} hp`;
    this.el.raGbVal.textContent = `${s.gearCount ?? 12} 速 (${s.transmissionMode === "sequential" ? "手排" : "自排"})`;
    this.el.raRangeVal.textContent = `${fuelL} L (~${estRangeKm} km)`;
    this.el.raAirVal.textContent = `${airBar.toFixed(1)} bar`;
    this.el.raDmgVal.textContent = `${dmg.toFixed(1)}% / ${cdmg.toFixed(1)}%`;
    this.el.raLvlVal.textContent = `Lv.${s.driverLevel ?? 1} · 疲勞 ${Math.round(s.fatiguePct ?? 0)}%`;

    // Live Docking alignment meter (only while actually within sight of the active bay — never as a
    // stray huge-offset overlay when far away on the highway)
    const activeBay = job.activeDockBay;
    const nearDockBay = activeBay
      ? Math.hypot(activeBay.centerX - s.truckX, activeBay.centerZ - s.truckZ) < 55
      : false;
    this.dockingModal.updateAlignmentMeter(
      job.phase === "docking" && !job.deliveryChoiceOpen && nearDockBay,
      job.dockingTier,
      job.dockingEval,
    );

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

    if (this.routeAdvisorMode === "full" && this.routeAdvisorTab === "gps") {
      this.drawGpsMinimap(s);
    }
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

  private drawGpsMinimap(s: HudSnapshot) {
    const ctx = this.miniCtx;
    if (!ctx) return;
    const W = 248, H = 148;
    const spanX = 960;
    const spanZ = (spanX * H) / W;

    const toX = (wx: number) => W * 0.5 + ((wx - s.truckX) / spanX) * W;
    const toY = (wz: number) => H * 0.5 - ((wz - s.truckZ) / spanZ) * H;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0c2b1e";
    ctx.fillRect(0, 0, W, H);

    // Organic East Pacific coastline
    ctx.fillStyle = "#114d78";
    ctx.beginPath();
    const zTop = s.truckZ + spanZ * 0.65;
    const zBot = s.truckZ - spanZ * 0.65;
    ctx.moveTo(W + 4, 0);
    for (let i = 0; i <= 16; i++) {
      const z = zTop + ((zBot - zTop) * i) / 16;
      ctx.lineTo(toX(this.world.map.coastXAtZ(z)), toY(z));
    }
    ctx.lineTo(W + 4, H);
    ctx.closePath();
    ctx.fill();

    // Nearby RoadGraph edges
    const minX = s.truckX - spanX * 0.7, maxX = s.truckX + spanX * 0.7;
    const minZ = s.truckZ - spanZ * 0.7, maxZ = s.truckZ + spanZ * 0.7;
    for (const e of this.world.graph.edges) {
      if (e.aabb.maxX < minX || e.aabb.minX > maxX || e.aabb.maxZ < minZ || e.aabb.minZ > maxZ) continue;
      ctx.save();
      const isExplored = s.exploredEdges?.has(e.id) ?? false;
      ctx.strokeStyle = isExplored ? "#f6c445" : this.corridorStroke(e.routeCode, e.style);
      ctx.lineWidth = e.style === "mountain_pass" ? 2.5 : 3.0;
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

    // Active gold A* route
    const route = s.activeRoute;
    if (route && route.found && route.polyline.length > 1) {
      ctx.save();
      ctx.strokeStyle = "#ffd644";
      ctx.lineWidth = 4.0;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (let i = 0; i < route.polyline.length; i += 2) {
        const pt = route.polyline[i];
        const mx = toX(pt.x), my = toY(pt.z);
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      const lastP = route.polyline[route.polyline.length - 1];
      ctx.lineTo(toX(lastP.x), toY(lastP.z));
      ctx.stroke();
      ctx.restore();
    }

    // Fuel stations & Depots
    for (const sp of this.world.servicePoints) {
      if (sp.kind !== "fuel") continue;
      const mx = toX(sp.x), my = toY(sp.z);
      if (mx < -10 || mx > W + 10 || my < -10 || my > H + 10) continue;
      ctx.fillStyle = "#52c4ff";
      ctx.beginPath(); ctx.arc(mx, my, 3.2, 0, Math.PI * 2); ctx.fill();
    }
    for (const d of this.world.depots) {
      const mx = toX(d.zoneCenter.x), my = toY(d.zoneCenter.z);
      if (mx < -24 || mx > W + 24 || my < -24 || my > H + 24) continue;
      const isTarget = s.job.targetDepot.id === d.id && s.job.phase !== "summary";
      ctx.fillStyle = isTarget ? "#ffb347" : "#d4f0ff";
      ctx.beginPath(); ctx.arc(mx, my, isTarget ? 4.8 : 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = 'bold 10px "Noto Sans TC",sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(d.nameZh, mx, my - 7);
    }

    // Player Truck chevron at center
    ctx.save();
    ctx.translate(W * 0.5, H * 0.5);
    ctx.rotate(s.truckYaw);
    ctx.fillStyle = "#ff4e3e";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  /**
   * Full interactive East Taiwan World Map (`M` Key):
   *  - Explored RoadEdges rendered in bright luminous gold/amber (`#f6c445`)
   *  - Unexplored RoadEdges rendered in muted slate (`#4b6173`)
   *  - Clickable depot pins showing Freight Market contract counts!
   */
  private drawWorldMap(s: HudSnapshot) {
    const ctx = this.worldMapCtx;
    if (!ctx) return;
    const W = 960, H = 520;

    // Sync route preference active buttons
    const pref = s.routePreference ?? "fastest";
    this.root.querySelectorAll(".wmPrefBtn").forEach((b) => {
      b.classList.toggle("active", (b as HTMLElement).dataset.pref === pref);
    });

    const minX = -3250, maxX = 2550;
    const minZ = -4850, maxZ = 4850;
    const padX = 48, padY = 26;
    const scale = Math.min((W - padX * 2) / (maxX - minX), (H - padY * 2) / (maxZ - minZ));
    const midX = (minX + maxX) * 0.5;
    const midZ = (minZ + maxZ) * 0.5;
    const mapX = (wx: number) => W * 0.5 + (wx - midX) * scale;
    const mapY = (wz: number) => H * 0.5 - (wz - midZ) * scale;

    ctx.clearRect(0, 0, W, H);

    // Terrain & Pacific Ocean backdrop
    ctx.fillStyle = "#0e2920";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#0d4a75";
    ctx.beginPath();
    ctx.moveTo(W, 0);
    for (let i = 0; i <= 40; i++) {
      const z = maxZ - ((maxZ - minZ) * i) / 40;
      ctx.lineTo(mapX(this.world.map.coastXAtZ(z)), mapY(z));
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // Subtle coastline foam line
    ctx.strokeStyle = "rgba(170,226,245,0.45)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const z = maxZ - ((maxZ - minZ) * i) / 40;
      const mx = mapX(this.world.map.coastXAtZ(z)), my = mapY(z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.stroke();

    // Geographic labels
    ctx.fillStyle = "rgba(162,220,255,0.42)";
    ctx.font = 'bold 17px "Noto Sans TC",sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("太 平 洋   PACIFIC OCEAN", mapX(2190), H * 0.52);
    ctx.fillStyle = "rgba(176,220,185,0.34)";
    ctx.fillText("海岸山脈", mapX(-360), mapY(360));
    ctx.fillText("中央山脈", mapX(-2820), mapY(-200));

    // 3. Draw RoadGraph edges: EXPLORED = bright gold/amber (#f6c445) vs UNEXPLORED = muted slate (#4b6173)!
    const exploredSet = s.exploredEdges ?? new Set<string>();
    for (const e of this.world.graph.edges) {
      const isExplored = exploredSet.has(e.id);
      ctx.save();
      ctx.strokeStyle = isExplored ? "#f6c445" : "#4b6173";
      ctx.lineWidth = isExplored ? 4.4 : 3.4;
      ctx.lineCap = "round";
      if (e.style === "tunnel") ctx.setLineDash([7, 5]);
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

    // 4. Active A* Route Polyline on top with crisp green-gold glow
    const route = s.activeRoute;
    if (route && route.found && route.polyline.length > 1) {
      ctx.save();
      ctx.shadowColor = "rgba(92, 245, 162, 0.85)";
      ctx.shadowBlur = 10;
      ctx.strokeStyle = "#5cf5a2";
      ctx.lineWidth = 4.8;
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

    // 5. Highway Route Shields
    const drawShield = (text: string, wx: number, wz: number, bg: string) => {
      const mx = mapX(wx), my = mapY(wz);
      ctx.fillStyle = bg;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(mx - 24, my - 11, 48, 22, 6);
      ctx.fill(); ctx.stroke();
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

    // Key landmarks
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
      ctx.fillStyle = "#3cb8ff";
      ctx.beginPath(); ctx.arc(mapX(sp.x), mapY(sp.z), 4.5, 0, Math.PI * 2); ctx.fill();
    }

    // 7. Count Freight Market contracts departing from each depot & render clickable depot pins!
    const countsByDepot = new Map<string, number>();
    if (s.marketContracts) {
      for (const c of s.marketContracts) {
        countsByDepot.set(c.fromId, (countsByDepot.get(c.fromId) ?? 0) + 1);
      }
    }
    this.worldMapDepotHits = [];
    for (const d of this.world.depots) {
      const mx = mapX(d.zoneCenter.x), my = mapY(d.zoneCenter.z);
      this.worldMapDepotHits.push({ depotId: d.id, mx, my });
      const isTarget = s.job.targetDepot.id === d.id && s.job.phase !== "summary";
      const isDest = s.job.to.id === d.id;
      const isOrigin = s.job.from.id === d.id;

      ctx.fillStyle = isTarget ? "#ffb347" : isDest ? "#7ef5b5" : isOrigin ? "#7cc8ff" : "#e8f4ff";
      ctx.strokeStyle = "#081822";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(mx, my, isTarget ? 7.5 : 5.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      if (isTarget) {
        ctx.strokeStyle = "#ffe082";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(mx, my, 12 + Math.sin(Date.now() / 190) * 2, 0, Math.PI * 2); ctx.stroke();
      }

      const cnt = countsByDepot.get(d.id) ?? 0;
      const isEast = d.corridor === "台11線";
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${isTarget ? 13 : 11.5}px "Noto Sans TC",sans-serif`;
      ctx.textAlign = isEast ? "left" : "right";
      ctx.fillText(`${d.nameZh}${cnt > 0 ? ` (${cnt})` : ""}`, mx + (isEast ? 12 : -12), my + 4);
    }

    // 8. Player truck chevron
    const px = mapX(s.truckX), py = mapY(s.truckZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(s.truckYaw);
    ctx.fillStyle = "#ff4e3e";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4.5); ctx.lineTo(-7, 8);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    const netKm = (this.world.totalLength / 1000).toFixed(1);
    const routeWorldKm = route?.found ? (route.totalLengthM / 1000).toFixed(2) : "—";
    const routeShownKm = route?.found ? (route.totalLengthM * DISTANCE_SCALE_KM).toFixed(1) : "—";
    const corrList = route?.found
      ? Array.from(new Set(route.steps.map((st) => st.edge.routeCode === "connector" ? "聯絡道" : st.edge.routeCode))).join(" → ")
      : "—";
    const expStr = `${(s.exploration?.exploredPercent ?? 0).toFixed(1)}%`;
    this.el.wmStats.textContent = `路網 ${netKm} km · 探索 ${expStr} · 導航 ${routeWorldKm} km (顯示 ${routeShownKm} km) · ${corrList}`;
  }
}
