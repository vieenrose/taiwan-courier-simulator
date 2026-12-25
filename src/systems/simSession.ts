import { Engine, Scene } from "@babylonjs/core";
import type { World } from "../world";
import type { RoutePreference, RouteResult, TurnAction, RoadRouteCode, RoadGraphQuery } from "../world/roadGraph";
import { Truck, type DriveInput, type TruckTelemetry } from "../truck";
import type { TransmissionMode } from "../physics/drivetrainModel";
import type { BlinkerState } from "../physics/vehiclePhysics";
import { Jobs, type JobState } from "../jobs";
import type { Hud } from "../hud";
import type { GamepadReader, PadState } from "../gamepad";
import { ProfileStore, keyLabel, validateProfileJson, createFreshCareerProfile, createShowcaseCareerProfile, type Keybinds } from "../profile";
import {
  SIM_CONFIG, DISTANCE_SCALE_KM, clampPct, fuelLitresPerSec, damageFromImpact, SpeedTrapTracker, fineForSpeed,
} from "../sim";
import { atmospherePhaseName } from "../sky";
import {
  WEATHER_STATE_ORDER,
  getWeatherStateDef,
  isWeatherStateId,
  type WeatherStateId,
  type WeatherVisualState,
} from "../engine/weatherStates";
import { QUALITY, HARDWARE_SCALING, IS_LOW, USE_ENV, qualityLabel, type Quality } from "../quality";
import { shouldAbortDocking } from "../world/phase9Specs";
import { getHeavyGarageClearance, P11_VEHICLE_ARCHETYPES, garageBayOffsets } from "../world/phase11Specs";
import { P14_SHADOW_SPEC, P14_RAIN_SPEC, P14_OCEAN_SPEC, P14_PADDY_SPEC, P14_WET_SPEC, P14_RECLAIM_SPEC, P14_URBAN_SPEC, P14_AUDIO_PHYSICS_SPEC, P14_CAREER_SPEC } from "../world/phase14Specs";
import {
  createDirectedGuidanceState,
  createRouteGuidanceState,
  directedRouteYawAt,
  evaluateDirectedGuidance,
  evaluateRouteGuidance,
  resetDirectedGuidanceState,
  resetRouteGuidanceState,
  type DirectedGuidanceState,
  type RouteGuidanceState,
} from "../world/routeGuidance";
import { clamp, wrapAngle, worldRightFromYaw } from "../engine/coords";
import type { CameraRig, CameraMode, CabSeatConfig } from "../engine/cameraRig";
import type { IAudioEngine, VehicleCameraAnchor } from "./interfaces";
import type { AssetManager } from "../engine/assetManager";
import type { RenderPipelineBundle } from "../engine/renderPipeline";
import { WeatherRainSystem } from "../engine/weatherSystem";
import { WheelSpraySystem } from "../engine/wheelSpray";
import type { MirrorSystem, HudMirrorMode } from "../truck/mirrorSystem";
import {
  TRAILER_VARIANT_SPECS,
  trailerVariantForCargo,
  type TrailerVariant,
} from "../truck/trailerVariants";
import type { WiperMode } from "../truck";
import {
  applyXpAward,
  computeRoadExploration,
  ecoFuelConsumptionMultiplier,
  ecoFuelPriceNTperLitre,
  fragileDamageMultiplier,
  MAX_SKILL_RANK,
  SKILL_DEFS,
  type DockingTier,
  type SkillId,
} from "../career/economy";
import {
  buildPowertrainSpec,
  buyOrEquipEngine,
  buyOrEquipGearbox,
  buyOrEquipPaint,
  buyOrToggleAccessory,
  getEngineSpec,
  getGearboxSpec,
  getPaintSpec,
  getAccessorySpec,
  getChassisSpec,
  getOrnamentSpec,
  isChassisId,
  isOrnamentId,
  type AccessoryId,
  type EngineId,
  type GearboxId,
  type PaintId,
  type ChassisId,
  type OrnamentId,
} from "../career/garage";
import {
  purchaseRegionalGarage,
  upgradeRegionalGarage,
  assignDriverToGarageSlot,
  assignDriverTruck,
  autoAssignDriver,
  simulateFleetDayLedger,
  getRegionalGarageDef,
  garageDisplayName,
  isRegionalGarageId,
} from "../career/fleet";
import { getDepotBays, isDockingTriggerAligned } from "../career/dockingController";
import {
  DRIVER_SPECIALTIES,
  getDriverSpecialties,
  trainDriverSpecialty as trainDriverSpecialtyRank,
} from "../career/driverSpecialties";
import {
  OWNED_TRAILERS,
  TRAILER_LIVERIES,
  purchaseOwnedTrailer,
  setOwnedTrailerLivery,
  type OwnedTrailerId,
} from "../career/trailerFleet";
import { getFleetTrend7Days, recordFleetHistoryDay } from "../career/fleetTrend";
import {
  ACHIEVEMENTS,
  HIRABLE_DRIVERS,
  buyTruckModel as buyTruckModelP6,
  computeMonthlyCosts,
  getTruckModel,
  newlyUnlockedAchievements,
  repayLoan as repayLoanP6,
  simulateHiredDriversMonth,
  takeLoan as takeLoanP6,
  type TruckModelId,
} from "../career/phase6";
import type { GarageTab } from "../ui/garageModal";
import type { RouteAdvisorMode, RouteAdvisorTab } from "../hud";
import { SignAtlas } from "../engine/signAtlas";
import { worldForwardFromYaw } from "../engine/coords";

export interface SimSessionDeps {
  engine: Engine;
  scene: Scene;
  canvas: HTMLCanvasElement;
  world: World;
  truck: Truck;
  hud: Hud;
  profile: ProfileStore;
  pad: GamepadReader;
  cameraRig: CameraRig;
  mirrorSystem: MirrorSystem;
  audio: IAudioEngine;
  assetManager: AssetManager;
  renderPipeline: RenderPipelineBundle;
  havokEnabled: boolean;
  havokError: string;
  keys: Set<string>;
}

export interface NextTurnHint {
  readonly action: TurnAction;
  readonly distM: number;
  readonly nodeNameZh: string;
  readonly nextRouteCode: RoadRouteCode;
  readonly nextEdgeNameZh: string;
  /** Phase 8: truck currently faces against the route's initial travel direction. */
  readonly uTurn?: boolean;
  /** Phase 12 WP12.3: directed A* forward reroute feedback banner. */
  readonly rerouting?: boolean;
}

/**
 * Driving session controller managing jobs, RoadGraph A* navigation, multi-edge pure-pursuit
 * autopilot, fuel/damage/fatigue/fines simulation, hold-to-service zones, world map overlay,
 * profile persistence, teleports, and telemetry reporting.
 */
export class SimSession {
  readonly deps: SimSessionDeps;
  readonly jobs: Jobs;
  readonly weatherRain: WeatherRainSystem;
  readonly wheelSpray: WheelSpraySystem;

  started = false;
  paused = false;
  autopilot = false;
  photoMode = false;
  worldMapOpen = false;
  seatAdjustOpen = false;
  freightMarketOpen = false;
  garageOpen = false;
  careerOpen = false;
  routePreference: RoutePreference = "fastest";
  activeRoute: RouteResult | null = null;
  padState: PadState | null = null;
  lastDrawCalls = 0;

  readonly lastInputSnapshot: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

  private fuelLitres: number;
  private truckDamagePct: number;
  private fatiguePct: number;
  private cargoDamagePct = 0;
  private jobFinesNT = 0;
  private quickJobSpentNT = 0;
  private cashCarrierNT = 0;
  private simTimeSec = 0;
  private damageCooldownSec = 0;
  private towTimerSec = 0;
  private lowFuelWarned = false;
  private restProgressSec = 0;
  private holdKind: "" | "fuel" | "repair" | "rest" = "";
  private holdStartMissing = 0;
  private holdCostNT = 0;
  private servicePromptCurrent = "";
  private serviceProgressCurrent = 0;
  private currentSpeedLimitKmh: number | null = null;
  private lastFineInfo: { cameraId: string; limitKmh: number; speedKmh: number; fineNT: number; simTimeSec: number } | null = null;
  private trapTracker = new SpeedTrapTracker();
  private wasHit = false;
  private inTunnelNow = false;
  /** Smooth 0..1 bore-exit/entry factor derived from portal distance (see computeTunnelFactor). */
  private tunnelFactorNow = 0;
  private routeTargetDepotId = "";
  private routeCursor = 0;
  private routeGuideState: RouteGuidanceState = createRouteGuidanceState();
  private directedGuideState: DirectedGuidanceState = createDirectedGuidanceState();
  private routeBoundSimSec = -999;
  private rerouteMessageUntilSec = -999;
  private rerouteCount = 0;
  private lastApronDistM = 999;
  private routeCheckAccum = 0;
  private rerouteCooldownSec = 0;
  private remainingRouteDistM = 0;
  private nextTurnHint: NextTurnHint | null = null;
  private parkingBrakeLatched = false;
  private debugCargoMassTonnes: number | null = null;
  private trailerVariantOverride: TrailerVariant | null = null;
  private exploredEdgeSet: Set<string>;
  // Phase-6: police pull-over, tolls, economy months, tutorial
  private policeStopTimerSec = 0;
  private policeOverSec = new Map<string, number>();
  private tollInside = new Set<string>(); // edge-triggered: charge on entry, re-arm on exit
  private economyDayAccumSec = 0;
  private economyDayProgress = 0; // days into current month (persisted via profile.phase6)
  private tutorialStep = -1;
  private tutorialText = "";
  private tutorialTimer = 0;
  private fatigueTipShown = false;
  // Phase 7: GPS speed-warning chimes, average-speed zone & refuel modal telemetry
  private cameraWarnArmed = new Map<string, boolean>();
  private avgZoneActive: string | null = null;
  private avgZoneTeleportSuppress: string | null = null;
  private avgZoneEntryTimeSec = 0;
  private avgZoneLastAvgKmh = 0;
  private avgZoneRemainingM = 0;
  private lastFuelPriceNow = 30;
  private lastFuelStationZh = "";
  private renderScale = 1.0;
  private playtimeNotifyAccum = 0;
  private playtimeSaveAccum = 0;
  private lastBridgeJointKey = "";
  private lastWeatherStateId: WeatherStateId = "clear";
  private lastAppliedRainOverlay = -1;

  constructor(deps: SimSessionDeps) {
    this.deps = deps;
    const { world, truck, hud, profile, pad, audio, cameraRig, renderPipeline } = deps;

    this.fuelLitres = profile.data.vehicle.fuelLitres;
    this.truckDamagePct = profile.data.vehicle.truckDamagePct;
    this.fatiguePct = profile.data.vehicle.fatiguePct;
    this.economyDayProgress = profile.data.phase6.economyDayProgress;
    this.tutorialStep = profile.data.phase6.tutorialDone ? 99 : 0;
    this.exploredEdgeSet = new Set<string>(profile.data.exploredEdges);
    this.weatherRain = new WeatherRainSystem(deps.scene, truck.cabGroup);
    this.wheelSpray = new WheelSpraySystem(deps.scene);

    // Apply persisted Phase-2, Phase-3 & Phase-4 Garage upgrades (Engine, Gearbox, Paint, 3D Accessories)
    truck.setTransmissionMode(profile.data.settings.transmissionMode);
    truck.physics.setCabSuspensionIntensity(profile.data.settings.cabSuspension);
    truck.setHeadlightMode(profile.data.settings.headlightMode);
    this.applyGarageToTruck();
    this.syncOwnedGaragesWorld();
    pad.setTuning(profile.data.settings.gamepadDeadzone, profile.data.settings.steeringNonLinearity);
    cameraRig.setSteeringFollowLook(profile.data.settings.steeringFollowLook);
    cameraRig.setCabSeat({
      seatX: profile.data.settings.cabSeatX,
      seatY: profile.data.settings.cabSeatY,
      seatZ: profile.data.settings.cabSeatZ,
      fovDeg: profile.data.settings.cabFovDeg,
    });
    // Phase-8: apply all persisted live graphics/gameplay tunings immediately at boot
    this.applyRenderScale(profile.data.settings.renderScale);
    deps.mirrorSystem.setQualityTuning({
      resolutionScale: profile.data.settings.mirrorResolution,
      distance: profile.data.settings.mirrorDistance,
    });
    renderPipeline.setShadowDistance(profile.data.settings.shadowDistance);
    world.setTrafficDensity(profile.data.settings.trafficDensity);
    truck.physics.drivetrain.speedLimiterEnabled = profile.data.settings.speedLimiterEnabled;
    if (profile.data.settings.weatherState !== "clear") {
      renderPipeline.setWeatherState(profile.data.settings.weatherState, true);
    }
    renderPipeline.setWeatherAutoCycle(profile.data.settings.weatherAutoCycle);
    this.lastWeatherStateId = profile.data.settings.weatherState;

    // Bind dynamic chunk & trailer-swap shadow casters into RenderPipeline's ShadowCasterManager
    world.setShadowCasterCallback((casters) => {
      renderPipeline.shadowManager.replaceStaticCandidates(casters);
    });
    truck.setShadowCastersChangedCallback((casters) => {
      renderPipeline.shadowManager.replaceHeroCasters(casters);
      deps.mirrorSystem.markDirty();
    });

    // Bind 3D ground elevation provider so Truck conforms to 3-8% mountain grades, bridges & tunnel!
    truck.setGroundHeightProvider((x, z) => world.getGroundHeight(x, z));

    // Spawn at Hualien Port depot zone (first pickup — boot spawn chunk already hydrated by World ctor!)
    const spawnDepot = world.depots[0];
    if (!world.terrainField.hasPrebakedCorridor()) {
      world.ensureLoadedAround(spawnDepot.zoneCenter.x, spawnDepot.zoneCenter.z);
    }
    truck.setPose(spawnDepot.zoneCenter.x, spawnDepot.zoneCenter.z, spawnDepot.yaw);
    cameraRig.snapChase(this.cameraAnchor());

    this.jobs = new Jobs(world, {
      onMessage: (m, kind) => hud.toast(m, kind === "warn" ? "warn" : "info"),
      onLoaded: () => {
        this.cargoDamagePct = 0;
        this.quickJobSpentNT = 0;
        this.syncCargoMass();
        this.syncTrailerVariantFromJob();
        this.recomputeActiveRoute(true);
      },
      onDelivered: (job, settlement) => {
        profile.data.money = this.jobs.money;
        profile.data.lifetime.deliveries = job.deliveriesCompleted;
        // Phase-6: lifetime earnings count every leg's net (final leg included here)
        profile.data.lifetime.totalEarningsNT += job.lastPayment;
        profile.data.lifetime.totalDistanceKm += job.distanceKmShown;
        const clean = settlement.cargoPenaltyNT === 0 && settlement.finesNT === 0 && settlement.damageClaimNT === 0;
        if (clean) profile.data.phase6.cleanDeliveries += 1;
        if (job.legCount > 1) profile.data.phase6.multiLegTripsCompleted += 1;
        if (job.express && settlement.expressBonusNT > 0) profile.data.phase6.expressOnTimeDeliveries += 1;
        const xpProg = applyXpAward(
          profile.data.career.xp,
          profile.data.career.level,
          profile.data.career.skillPoints,
          settlement.totalXp,
        );
        profile.data.career.xp = xpProg.xp;
        profile.data.career.level = xpProg.level;
        profile.data.career.skillPoints = xpProg.skillPoints;
        this.quickJobSpentNT = 0;
        this.syncCargoMass();
        this.syncVehicleToProfile();
        profile.save(); // Phase-6: auto-save at every delivery
        this.checkAchievements();
        hud.dockingModal.setChoiceOpen(false);
        hud.refreshSettings(profile.data);
        hud.showSummary(job, this.jobs.money, xpProg);
        hud.toast("💾 已自動存檔 — Auto-saved at delivery");
        pad.rumble(420, 0.55, 0.75);
        audio.playSfx("deliver");
      },
      onLegDelivered: (job, settlement) => {
        // Phase-6 multi-leg intermediate stop: credit XP/money, autosave, keep rolling (no summary)
        profile.data.money = this.jobs.money;
        profile.data.lifetime.totalEarningsNT += settlement.netPayNT;
        profile.data.lifetime.totalDistanceKm += job.distanceKmShown;
        if (settlement.cargoPenaltyNT === 0 && settlement.finesNT === 0 && settlement.damageClaimNT === 0) {
          profile.data.phase6.cleanDeliveries += 1;
        }
        const xpProg = applyXpAward(
          profile.data.career.xp,
          profile.data.career.level,
          profile.data.career.skillPoints,
          settlement.totalXp,
        );
        profile.data.career.xp = xpProg.xp;
        profile.data.career.level = xpProg.level;
        profile.data.career.skillPoints = xpProg.skillPoints;
        this.jobs.refreshMarket();
        this.syncCargoMass();
        this.syncVehicleToProfile();
        profile.save(); // Phase-6: auto-save at every leg delivery
        this.checkAchievements();
        hud.dockingModal.setChoiceOpen(false);
        hud.refreshSettings(profile.data);
        this.recomputeActiveRoute(true);
        pad.rumble(320, 0.5, 0.6);
        audio.playSfx("deliver");
      },
      onDeliveryChoiceOpen: (job) => {
        hud.dockingModal.setChoiceOpen(true, job.to.nameZh, job.basePayNT);
        hud.refreshModalMask();
      },
      onDeliveryChoiceClose: () => {
        hud.dockingModal.setChoiceOpen(false);
        hud.refreshModalMask();
      },
      onDockingBayChanged: (bay, evRes) => {
        world.setActiveDockingBay(bay, evRes?.colorHex ?? "#ffb32c", isDockingTriggerAligned(evRes));
      },
    });
    this.jobs.setSkillsProvider(() => profile.data.career.skills);
    this.jobs.setDriverLevelProvider(() => profile.data.career.level);
    this.jobs.setOwnedTrailersProvider(() => profile.data.phase6.ownedTrailers);
    this.jobs.money = profile.data.money;
    this.jobs.state.deliveriesCompleted = profile.data.lifetime.deliveries;
    this.syncCargoMass();
    this.syncTrailerVariantFromJob();
    this.recordExploredEdgeAt(spawnDepot.zoneCenter.x, spawnDepot.zoneCenter.z, false);
    this.recomputeActiveRoute(true);

    pad.onConnect = (id) => {
      hud.toast(`🎮 控制器已連接：${id.slice(0, 60)}`);
      hud.setPadStatus(`🎮 ${id.slice(0, 70)}`);
    };
    pad.onDisconnect = (id) => {
      hud.toast(`🎮 控制器已斷線：${id.slice(0, 50)}`, "warn");
      hud.setPadStatus("🎮 控制器已斷線 — 按任意鍵盤或重新連接");
    };

    this.wireHudCallbacks();
  }

  binds(): Keybinds {
    return this.deps.profile.data.keybinds;
  }

  cameraAnchor(): VehicleCameraAnchor {
    const t = this.deps.truck;
    const p = t.physics;
    return {
      x: t.x,
      y: t.y,
      z: t.z,
      yaw: t.yaw,
      pitch: t.pitch,
      roll: t.roll,
      cabHeaveY: p.cabHeaveY,
      cabPitch: p.cabPitch,
      cabRoll: p.cabRoll,
      steerAngle: t.steerAngle,
      inTunnel: this.inTunnelNow,
      coupled: t.coupled,
      trailerKingpinX: p.trailerKingpinX,
      trailerKingpinZ: p.trailerKingpinZ,
      trailerX: t.trailerX,
      trailerZ: t.trailerZ,
      trailerYaw: t.trailerYaw,
      speedMps: t.speed,
      offroad: t.offroad,
    };
  }

  private syncCargoMass(): void {
    const { truck } = this.deps;
    if (this.debugCargoMassTonnes !== null) {
      truck.setCargoMassTonnes(this.debugCargoMassTonnes);
      return;
    }
    const job = this.jobs.getState();
    const mass = job.phase === "toDeliver" || job.phase === "docking" ? job.cargoMassTonnes : 0;
    truck.setCargoMassTonnes(mass);
  }

  /** Apply all equipped Truck Garage upgrades (Engine, Gearbox, Paint, 3D Accessories) LIVE! */
  applyGarageToTruck(): void {
    const { truck, profile, mirrorSystem } = this.deps;
    const g = profile.data.garage;
    // Phase-6: whole-truck model scales torque (Formosa 460 baseline = 1.0, unchanged)
    const model = getTruckModel(profile.data.phase6.currentTruckModel);
    const baseSpec = buildPowertrainSpec(g.equippedEngine, g.equippedGearbox, g.equippedChassis);
    truck.setPowertrainSpec({
      ...baseSpec,
      torqueScale: baseSpec.torqueScale * model.torqueScale,
      peakTorqueNm: Math.round(baseSpec.peakTorqueNm * model.torqueScale),
    });
    truck.setTruckModelVisuals(profile.data.phase6.currentTruckModel);
    truck.setChassisConfig(g.equippedChassis);
    truck.applyCabPaint(g.equippedPaint);
    truck.setCabAccessories(g.equippedAccessories);
    truck.setCabOrnament(g.equippedOrnament);
    truck.buildCompanyDecal(g.companyName || "榮聯貨運 RONG-LIAN");
    this.syncOwnedGaragesWorld();
    mirrorSystem.markDirty();
  }

  /** Phase 10: sync owned depot fascia signage, warm lighting & bay markers in 3D world. */
  private syncOwnedGaragesWorld(): void {
    const p = this.deps.profile.data;
    this.deps.world.setOwnedGarages(
      p.phase6.ownedGarages,
      p.phase6.garageSlots,
      p.garage.companyName || "榮聯貨運 RONG-LIAN",
    );
  }

  /** Phase 10: live 3D chassis / rear-axle config (4×2 / 6×2 / 6×4). */
  setChassisConfig(id: ChassisId): ChassisId {
    const valid: ChassisId = isChassisId(id) ? id : "6x4";
    this.deps.profile.data.garage.equippedChassis = valid;
    this.applyGarageToTruck();
    this.deps.profile.save();
    this.deps.hud.refreshSettings(this.deps.profile.data);
    const spec = getChassisSpec(valid);
    this.deps.hud.toast(`🛞 底盤設定：${spec.nameZh}（${spec.axleZh}）`, "good");
    return valid;
  }

  /** Phase 10: live hanging LHD cabin charm style. */
  setCabOrnament(id: OrnamentId): OrnamentId {
    const valid: OrnamentId = isOrnamentId(id) ? id : "mazu";
    this.deps.profile.data.garage.equippedOrnament = valid;
    this.applyGarageToTruck();
    this.deps.profile.save();
    this.deps.hud.refreshSettings(this.deps.profile.data);
    const spec = getOrnamentSpec(valid);
    this.deps.hud.toast(`🎐 駕駛艙吊飾：${spec.nameZh} ${spec.nameEn}`, "good");
    return valid;
  }

  /** Phase 10: custom DynamicTexture company name decal on doors + roof header. */
  setCompanyName(name: string): boolean {
    const clean = String(name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 28);
    if (clean.length < 2) {
      this.deps.hud.toast("⚠ 公司名稱至少需 2 個字元 — Company name too short", "warn");
      return false;
    }
    this.deps.profile.data.garage.companyName = clean;
    this.applyGarageToTruck();
    this.deps.profile.save();
    this.deps.hud.refreshSettings(this.deps.profile.data);
    this.deps.hud.toast(`🏷 公司車名貼已套用：${clean}`, "good");
    return true;
  }

  private recordExploredEdgeAt(x: number, z: number, announce = true): boolean {
    const { world, profile, hud } = this.deps;
    const rq = world.queryRoadGraph(x, z);
    if (!rq || rq.distance > 28) return false;
    if (this.exploredEdgeSet.has(rq.edgeId)) return false;
    this.exploredEdgeSet.add(rq.edgeId);
    profile.data.exploredEdges = Array.from(this.exploredEdgeSet);
    profile.save();
    if (announce && this.started) {
      const stats = computeRoadExploration(this.exploredEdgeSet, world.graph.edges);
      hud.toast(`🗺 探索新路段：${rq.edge.nameZh}（花東探索率 ${stats.exploredPercent.toFixed(1)}%）`);
    }
    return true;
  }

  getExplorationStats() {
    return computeRoadExploration(this.exploredEdgeSet, this.deps.world.graph.edges);
  }

  setCargoMassTonnes(tonnes: number | null): void {
    this.debugCargoMassTonnes = tonnes === null ? null : clamp(tonnes, 0, 35);
    this.syncCargoMass();
  }

  /** Phase 10: live Gameplay "Cab Suspension" slider (0–150%, persisted in profile). */
  setCabSuspension(scale: number): number {
    const v = clamp(Number.isFinite(scale) ? scale : 1.0, 0, 1.5);
    this.deps.profile.data.settings.cabSuspension = v;
    this.deps.truck.physics.setCabSuspensionIntensity(v);
    this.deps.profile.save();
    return v;
  }

  /** Phase 10: gamepad chord cycles Cab Suspension response presets 50/100/125/150%. */
  cycleCabSuspensionPreset(): number {
    const presets = [0.5, 1.0, 1.25, 1.5];
    const cur = this.deps.profile.data.settings.cabSuspension;
    let next = presets.find((p) => p > cur + 0.02) ?? presets[0];
    if (cur >= 1.5 - 0.02) next = 0.5;
    this.setCabSuspension(next);
    this.deps.hud.refreshSettings(this.deps.profile.data);
    this.deps.hud.toast(`🛞 駕駛室懸吊 Cab Suspension ${Math.round(next * 100)}%`);
    return next;
  }

  /** Phase 10: low/high-beam headlight mode (persisted in profile). */
  setHeadlightMode(mode: "low" | "high"): "low" | "high" {
    const m = this.deps.truck.setHeadlightMode(mode);
    this.deps.profile.data.settings.headlightMode = m;
    this.deps.profile.save();
    this.deps.hud.syncHeadlightMode(m);
    return m;
  }

  toggleHeadlightMode(): "low" | "high" {
    const m = this.deps.truck.toggleHeadlightMode();
    this.deps.profile.data.settings.headlightMode = m;
    this.deps.profile.save();
    this.deps.hud.syncHeadlightMode(m);
    this.deps.audio.playSfx("beamClick");
    this.deps.hud.toast(m === "high" ? "💡 遠光燈 High-Beam ON" : "💡 近光燈 Low-Beam ON");
    return m;
  }

  toggleHandbrake(): boolean {
    this.parkingBrakeLatched = !this.parkingBrakeLatched;
    this.deps.audio.playSfx("parkingBrake");
    this.deps.hud.toast(
      this.parkingBrakeLatched
        ? "🅿 手煞車已拉起 — Parking brake ON"
        : "🅿 手煞車已釋放 — Parking brake OFF",
    );
    return this.parkingBrakeLatched;
  }

  setHandbrake(on: boolean): void {
    this.parkingBrakeLatched = !!on;
  }

  toggleCoupling(): ReturnType<Truck["toggleCoupling"]> {
    const { truck, hud, audio } = this.deps;
    if (truck.courierMode) {
      hud.toast("輕型廂式貨車無需掛接半拖車", "good");
      return { ok: false, action: "none", reason: "none", distM: 0, yawDiffDeg: 0 } as unknown as ReturnType<Truck["toggleCoupling"]>;
    }
    const job = this.jobs.getState();

    // During ETS2 3-Tier Delivery Docking, pressing T when aligned green uncouples & settles delivery!
    if (job.phase === "docking" && truck.coupled) {
      if (job.dockingEval?.readyToUncouple) {
        const res = truck.toggleCoupling();
        if (res.ok && res.action === "uncoupled") {
          audio.playSfx("couple");
          this.jobs.completeDockedDelivery(this.simSnapshotForJob());
          return res;
        }
      } else {
        hud.toast("⚠ 拖車尚未對準綠色車格或未完全煞停 — Align green & stop before uncoupling", "warn");
        return { ok: false, action: "none", reason: "misaligned", distM: 0, yawDiffDeg: job.dockingEval?.yawDiffDeg ?? 0 };
      }
    }

    const res = truck.toggleCoupling();
    if (res.ok && res.action === "uncoupled") {
      audio.playSfx("couple");
      hud.toast("🔓 拖車已脫鉤 — 撐腳放下（單車頭 BOBTAIL 模式）", "good");
    } else if (res.ok && res.action === "coupled") {
      audio.playSfx("couple");
      const pickedUp = this.jobs.notifyTrailerCoupled(truck.x, truck.z);
      this.syncCargoMass();
      if (!pickedUp) {
        hud.toast("🔗 第五輪已鎖定連結拖車 — 撐腳收起（COUPLED）", "good");
      }
    } else if (res.reason === "too_fast") {
      hud.toast("⚠ 請先完全停車再連結/脫鉤拖車 — Stop first (<2 km/h)", "warn");
    } else if (res.reason === "too_far") {
      hud.toast(`⚠ 距離拖車牽引銷過遠 (${res.distM.toFixed(1)}m > 1.35m) — 倒車對準第五輪`, "warn");
    } else if (res.reason === "misaligned") {
      hud.toast(`⚠ 車身角度偏差過大 (${res.yawDiffDeg.toFixed(0)}° > 26°) — 請對齊拖車`, "warn");
    }
    return res;
  }

  // ---- Phase-4 Freight Market, Garage, Docking & Route Advisor Controls ----

  toggleFreightMarket(force?: boolean, originDepotId?: string): boolean {
    if (this.deps.truck.courierMode) {
      if (force !== false) this.deps.hud.toast("宅配模式：請依晨間掃街路線單配送（無重型大宗貨運市場）", "good");
      this.freightMarketOpen = false;
      return false;
    }
    const next = force ?? !this.freightMarketOpen;
    if (next) {
      if (this.paused) this.setPaused(false);
      if (this.worldMapOpen) this.toggleWorldMap(false);
      if (this.garageOpen) this.toggleGarage(false);
      if (this.careerOpen) this.toggleCareer(false);
      if (this.seatAdjustOpen) this.toggleSeatAdjust(false);
      if (this.photoMode) this.togglePhotoMode(false);
      this.deps.hud.hideSummary();
      this.deps.hud.freightMarket.setContracts(
        this.jobs.market,
        this.jobs.getState().contractId,
        this.deps.profile.data.career.level,
        this.buildMarketContext(),
      );
    }
    this.freightMarketOpen = next;
    this.deps.hud.freightMarket.setOpen(
      next,
      originDepotId ? { originId: originDepotId } : undefined,
    );
    this.deps.hud.refreshModalMask();
    return next;
  }

  /** Phase-7/11: player truck pin + road-Graph corridor splines + terrain/coast context for Job Board map. */
  private buildMarketContext() {
    const { world, truck, profile } = this.deps;
    const deadheadKmByFrom: Record<string, number> = {};
    const depotPositions: Record<string, { x: number; z: number; nameEn?: string }> = {};
    for (const d of world.depots) {
      depotPositions[d.id] = { x: d.zoneCenter.x, z: d.zoneCenter.z, nameEn: d.nameEn };
      const r = world.findRouteFromPosToDepot(truck.x, truck.z, d.id, this.routePreference);
      const distM = r && r.found ? r.totalLengthM : Math.hypot(d.zoneCenter.x - truck.x, d.zoneCenter.z - truck.z);
      deadheadKmByFrom[d.id] = +(distM * DISTANCE_SCALE_KM).toFixed(1);
    }
    // Real RoadGraph corridor polylines (台11線 / 台9線 / 台11甲 / 台30線) sampled in world XZ.
    const corridorPolylines: { routeCode: string; points: { x: number; z: number; y: number }[] }[] = [];
    // Phase 12 WP12.4: omit the disconnected south-of-Yuli 台9 spur from the
    // base corridor backdrop (A* route highlights still draw every leg legibly).
    const omittedCorridorEdges = new Set(["e_ta9_yuli_chishang", "e_ta9_chishang_guanshan", "e_ta9_guanshan_taitung"]);
    for (const e of world.graph.edges) {
      if (!["台11線", "台9線", "台11甲", "台30線"].includes(e.routeCode)) continue;
      if (omittedCorridorEdges.has(e.id)) continue;
      const pts: { x: number; z: number; y: number }[] = [];
      const stride = e.samples.length > 42 ? 2 : 1;
      for (let i = 0; i < e.samples.length; i += stride) {
        const sm = e.samples[i];
        pts.push({ x: +sm.x.toFixed(1), z: +sm.z.toFixed(1), y: +sm.y.toFixed(1) });
      }
      const last = e.samples[e.samples.length - 1];
      pts.push({ x: +last.x.toFixed(1), z: +last.z.toFixed(1), y: +last.y.toFixed(1) });
      corridorPolylines.push({ routeCode: e.routeCode, points: pts });
    }
    // Actual coastline polyline from map analytical coastXAtZ.
    const b = world.graph.bounds;
    const coastline: { x: number; z: number }[] = [];
    for (let z = b.minZ - 260; z <= b.maxZ + 260; z += 110) {
      coastline.push({ x: +world.map.coastXAtZ(z).toFixed(1), z: +z.toFixed(1) });
    }
    // Coarse terrain elevation grid for subtle shaded backdrop context (from TerrainField).
    const gridCols = 16, gridRows = 20;
    const gMinX = b.minX - 420, gMaxX = b.maxX + 420;
    const gMinZ = b.minZ - 300, gMaxZ = b.maxZ + 300;
    const heights: number[] = [];
    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const gx = gMinX + ((c + 0.5) / gridCols) * (gMaxX - gMinX);
        const gz = gMinZ + ((r + 0.5) / gridRows) * (gMaxZ - gMinZ);
        heights.push(+world.terrainField.getTerrainHeight(gx, gz).toFixed(1));
      }
    }
    // Cached exact A* depot-to-depot routes for the highlighted multi-corridor job leg splines.
    const routeCache = new Map<string, { x: number; z: number }[]>();
    const routePolylineFor = (fromId: string, toId: string): { x: number; z: number }[] => {
      const key = `${fromId}|${toId}`;
      const hit = routeCache.get(key);
      if (hit) return hit;
      const r = world.findRouteBetweenDepots(fromId, toId, this.routePreference);
      const pts = r.found ? r.polyline.map((p) => ({ x: +p.x.toFixed(1), z: +p.z.toFixed(1) })) : [];
      routeCache.set(key, pts);
      return pts;
    };
    return {
      truckX: truck.x, truckZ: truck.z, deadheadKmByFrom, depotPositions,
      corridorPolylines, coastline,
      terrainGrid: { minX: gMinX, maxX: gMaxX, minZ: gMinZ, maxZ: gMaxZ, cols: gridCols, rows: gridRows, heights },
      routePolylineFor,
      ownedTrailerIds: profile.data.phase6.ownedTrailers.map((t) => t.id),
    };
  }

  acceptFreightContract(contractId: string): boolean {
    const { world, truck, hud, cameraRig, renderPipeline, mirrorSystem } = this.deps;
    const job = this.jobs.acceptContract(contractId);
    if (!job) return false;

    this.toggleFreightMarket(false);
    hud.hideSummary();
    this.cargoDamagePct = 0;
    this.jobFinesNT = 0;
    this.quickJobSpentNT = 0;
    this.trailerVariantOverride = null;
    this.parkingBrakeLatched = false;

    // Load origin depot chunks & swap exact job GLB trailer variant!
    world.ensureLoadedAround(job.from.zoneCenter.x, job.from.zoneCenter.z);
    this.syncTrailerVariantFromJob();

    const bays = getDepotBays(job.from);
    if (job.mode === "freight") {
      // Freight Market: spawn matching job GLB trailer parked on extended landing gear in origin pickup bay,
      // and place player's own upgraded bobtail tractor ~7.5 m ahead facing forward (ready to reverse & press T)!
      const fwd = worldForwardFromYaw(bays.pickupBay.yaw);
      const bobX = bays.pickupBay.idealKingpinX + fwd.x * 6.8;
      const bobZ = bays.pickupBay.idealKingpinZ + fwd.z * 6.8;
      truck.setPose(bobX, bobZ, bays.pickupBay.yaw, false);
      truck.placeTrailerUncoupled(bays.pickupBay.idealKingpinX, bays.pickupBay.idealKingpinZ, bays.pickupBay.yaw);
      world.setActiveDockingBay(bays.pickupBay, "#eef5ff");
      if (job.cargoMarket) {
        const trDef = OWNED_TRAILERS.find((x) => x.id === job.ownedTrailerId);
        const livery = TRAILER_LIVERIES.find((l) => l.id === job.ownedTrailerLiveryId);
        hud.toast(`🧰 已承接自有拖車合約：${job.cargoZh} — ${trDef?.nameZh ?? "自有拖車"} · ${livery?.nameZh ?? "標準塗裝"}，請倒車按 T 連結！`, "good");
      } else {
        hud.toast(`📋 已承接貨運市場：${job.cargoZh} (${job.cargoMassTonnes}t) — 請倒車對準拖車按 T 實體連結！`, "good");
      }
    } else {
      // Quick Job: employer-supplied rig starts coupled cleanly at origin depot ready to roll!
      truck.setPose(bays.pickupBay.idealKingpinX, bays.pickupBay.idealKingpinZ, bays.pickupBay.yaw, false);
      world.setActiveDockingBay(null);
      hud.toast(`⚡ 已承接快速任務：${job.cargoZh} (${job.cargoMassTonnes}t) — 前往 ${job.to.nameZh}！`, "good");
    }

    this.syncCargoMass();
    this.abortDockingIfOutside(true);
    this.recomputeActiveRoute(true);
    cameraRig.snapChase(this.cameraAnchor());
    renderPipeline.shadowManager.markDirty();
    mirrorSystem.markDirty();
    return true;
  }

  toggleCareer(force?: boolean): boolean {
    const next = force ?? !this.careerOpen;
    if (next) {
      if (this.paused) this.setPaused(false);
      if (this.worldMapOpen) this.toggleWorldMap(false);
      if (this.freightMarketOpen) this.toggleFreightMarket(false);
      if (this.garageOpen) this.toggleGarage(false);
      if (this.seatAdjustOpen) this.toggleSeatAdjust(false);
      if (this.photoMode) this.togglePhotoMode(false);
      this.deps.hud.hideSummary();
    }
    this.careerOpen = next;
    this.deps.hud.careerModal.setOpen(next, this.deps.profile.data, this.getPhase6Debug() as never);
    this.deps.hud.refreshModalMask();
    return next;
  }

  toggleGarage(force?: boolean, tab?: GarageTab): boolean {
    const next = force ?? !this.garageOpen;
    if (next) {
      if (this.paused) this.setPaused(false);
      if (this.worldMapOpen) this.toggleWorldMap(false);
      if (this.freightMarketOpen) this.toggleFreightMarket(false);
      if (this.careerOpen) this.toggleCareer(false);
      if (this.seatAdjustOpen) this.toggleSeatAdjust(false);
      if (this.photoMode) this.togglePhotoMode(false);
      this.deps.hud.hideSummary();
    }
    this.garageOpen = next;
    this.deps.hud.garageModal.setOpen(next, this.deps.profile.data, tab);
    this.deps.hud.refreshModalMask();
    return next;
  }

  purchaseOrEquipEngine(id: EngineId): boolean {
    const { profile, hud, audio } = this.deps;
    const res = buyOrEquipEngine(profile.data.garage, profile.data.money, id);
    if (!res.ok) {
      hud.toast("⚠ 餘額不足，無法購買此引擎 — Insufficient NT$", "warn");
      return false;
    }
    this.setMoneyNT(res.moneyAfter);
    this.applyGarageToTruck();
    profile.save();
    hud.refreshSettings(profile.data);
    const spec = getEngineSpec(id);
    if (res.costNT > 0) audio.playSfx("deliver");
    hud.toast(`⚡ 已裝備引擎：${spec.nameZh} (${spec.hp} hp / ${spec.torqueNm} Nm)`, "good");
    return true;
  }

  purchaseOrEquipGearbox(id: GearboxId): boolean {
    const { profile, hud, audio } = this.deps;
    const res = buyOrEquipGearbox(profile.data.garage, profile.data.money, id);
    if (!res.ok) {
      hud.toast("⚠ 餘額不足，無法購買此變速箱 — Insufficient NT$", "warn");
      return false;
    }
    this.setMoneyNT(res.moneyAfter);
    this.applyGarageToTruck();
    profile.save();
    hud.refreshSettings(profile.data);
    if (res.costNT > 0) audio.playSfx("deliver");
    const gbSpec = getGearboxSpec(id);
    hud.toast(`⚙ 已裝備變速箱：${gbSpec.nameZh} ${gbSpec.nameEn}`, "good");
    return true;
  }

  purchaseOrEquipPaint(id: PaintId): boolean {
    const { profile, hud, audio } = this.deps;
    const res = buyOrEquipPaint(profile.data.garage, profile.data.money, id);
    if (!res.ok) {
      hud.toast("⚠ 餘額不足，無法購買此塗裝 — Insufficient NT$", "warn");
      return false;
    }
    this.setMoneyNT(res.moneyAfter);
    this.applyGarageToTruck();
    profile.save();
    hud.refreshSettings(profile.data);
    if (res.costNT > 0) audio.playSfx("deliver");
    hud.toast(`🎨 已套用新塗裝 Paint livery applied: ${getPaintSpec(id).nameZh} ${getPaintSpec(id).nameEn}`, "good");
    return true;
  }

  purchaseOrToggleAccessory(id: AccessoryId): boolean {
    const { profile, hud, audio } = this.deps;
    const res = buyOrToggleAccessory(profile.data.garage, profile.data.money, id);
    if (!res.ok) {
      hud.toast("⚠ 餘額不足，無法購買此套件 — Insufficient NT$", "warn");
      return false;
    }
    this.setMoneyNT(res.moneyAfter);
    this.applyGarageToTruck();
    profile.save();
    hud.refreshSettings(profile.data);
    if (res.costNT > 0) audio.playSfx("deliver");
    const accName = getAccessorySpec(id)?.nameZh ?? "外觀套件";
    hud.toast(res.equippedNow ? `✨ 已安裝 3D 套件：${accName}` : `🔧 已卸除 3D 套件：${accName}`, "good");
    return true;
  }

  upgradeDriverSkill(id: SkillId): boolean {
    const { profile, hud } = this.deps;
    const cur = profile.data.career.skills[id] ?? 0;
    if (profile.data.career.skillPoints <= 0 || cur >= MAX_SKILL_RANK) {
      hud.toast("⚠ 無可用技能點或已達最高等級", "warn");
      return false;
    }
    profile.data.career.skillPoints -= 1;
    profile.data.career.skills[id] = cur + 1;
    profile.save();
    this.jobs.refreshMarket();
    hud.refreshSettings(profile.data);
    const def = SKILL_DEFS.find((s) => s.id === id);
    hud.toast(`⭐ 技能升級：${def?.nameZh ?? id} Lv.${cur + 1}/${MAX_SKILL_RANK}`, "good");
    return true;
  }

  chooseDockingTier(tier: DockingTier): boolean {
    const ok = this.jobs.chooseDockingTier(tier, this.simSnapshotForJob());
    if (ok) {
      this.deps.hud.dockingModal.setChoiceOpen(false);
    }
    return ok;
  }

  dismissDockingChoice(): void {
    this.jobs.dismissDeliveryChoice();
    this.deps.hud.dockingModal.setChoiceOpen(false);
  }

  get citationOpen(): boolean {
    return this.deps.hud.citationModal.open;
  }

  /** Phase 7: [Enter/E] acknowledgement of the Taiwanese traffic citation slip. */
  acknowledgeCitation(): boolean {
    const { hud } = this.deps;
    if (!hud.citationModal.open) return false;
    hud.citationModal.markAcknowledged();
    hud.refreshModalMask();
    this.policeStopTimerSec = 0;
    this.deps.world.poiSystem.setPoliceAlert(false);
    hud.toast("✅ 已簽收舉發通知單 — 可繼續上路，請注意速限！Citation acknowledged", "info");
    return true;
  }

  /**
   * Align coupled rig cleanly into the active pickup or delivery dock bay
   * (used by automated QA & reverse-docking showcase verification!).
   */
  alignRigToActiveBay(yawErrorDeg = 0): boolean {
    const bay = this.jobs.getState().activeDockBay;
    if (!bay) return false;
    const yawRad = wrapAngle(bay.yaw + (yawErrorDeg * Math.PI) / 180);
    const fwd = worldForwardFromYaw(yawRad);
    // Tractor rear axle sits 0.50 m behind kingpin along -fwd
    const tx = bay.idealKingpinX - fwd.x * 0.50;
    const tz = bay.idealKingpinZ - fwd.z * 0.50;
    this.deps.world.ensureLoadedAround(tx, tz);
    this.deps.truck.setPose(tx, tz, yawRad, false);
    this.deps.truck.speed = 0;
    // Immediately evaluate alignment so HUD brackets & dockingEval turn bright green!
    this.jobs.update(0.016, this.deps.truck.x, this.deps.truck.z, 0, this.simSnapshotForJob(), {
      coupled: this.deps.truck.coupled,
      autopilotActive: false,
      trailerKingpinX: this.deps.truck.physics.trailerKingpinX,
      trailerKingpinZ: this.deps.truck.physics.trailerKingpinZ,
      trailerYaw: this.deps.truck.trailerYaw,
    });
    this.deps.cameraRig.snapChase(this.cameraAnchor());
    return true;
  }

  cycleRouteAdvisorMode(): RouteAdvisorMode {
    const next = this.deps.hud.cycleRouteAdvisorMode();
    this.deps.hud.toast(`🧭 路線導航模式 Route Advisor: ${next.toUpperCase()}`);
    return next;
  }

  cycleRouteAdvisorTab(): RouteAdvisorTab {
    return this.deps.hud.cycleRouteAdvisorTab();
  }

  setTransmissionMode(mode: TransmissionMode, notify = true): void {
    const { truck, profile, hud } = this.deps;
    const next: TransmissionMode = mode === "sequential" ? "sequential" : "auto";
    truck.setTransmissionMode(next);
    profile.data.settings.transmissionMode = next;
    profile.save();
    hud.refreshSettings(profile.data);
    if (notify) {
      hud.toast(
        next === "auto"
          ? "⚙ 變速箱：自動排檔 Real Automatic (A1–A12)"
          : "⚙ 變速箱：序列手排 Sequential Manual (Shift 升檔 / Ctrl 降檔)",
      );
    }
  }

  toggleTransmissionMode(): TransmissionMode {
    const cur = this.deps.truck.physics.drivetrain.mode;
    const next: TransmissionMode = cur === "auto" ? "sequential" : "auto";
    this.setTransmissionMode(next, true);
    return next;
  }

  shiftUp(): boolean {
    const { truck, hud, audio } = this.deps;
    if (truck.physics.drivetrain.mode !== "sequential") {
      hud.toast("⚙ 目前為自動排檔 — 按 G 切換序列手排");
      return false;
    }
    const ok = truck.shiftUp();
    if (ok) audio.playSfx("shift");
    return ok;
  }

  shiftDown(): boolean {
    const { truck, hud, audio } = this.deps;
    if (truck.physics.drivetrain.mode !== "sequential") {
      hud.toast("⚙ 目前為自動排檔 — 按 G 切換序列手排");
      return false;
    }
    const ok = truck.shiftDown();
    if (ok) audio.playSfx("shift");
    return ok;
  }

  retarderUp(): 0 | 1 | 2 | 3 {
    const st = this.deps.truck.retarderUp();
    this.deps.hud.toast(`🛑 液壓減速器 Retarder Stage ${st}`);
    return st;
  }

  retarderDown(): 0 | 1 | 2 | 3 {
    const st = this.deps.truck.retarderDown();
    this.deps.hud.toast(st === 0 ? "🛑 液壓減速器關閉 Retarder OFF" : `🛑 液壓減速器 Retarder Stage ${st}`);
    return st;
  }

  cycleRetarder(): 0 | 1 | 2 | 3 {
    const cur = this.deps.truck.physics.drivetrain.retarderStage;
    const next = ((cur + 1) % 4) as 0 | 1 | 2 | 3;
    this.deps.truck.setRetarderStage(next);
    this.deps.hud.toast(next === 0 ? "🛑 液壓減速器關閉 Retarder OFF" : `🛑 液壓減速器 Retarder Stage ${next}`);
    return next;
  }

  toggleCruise(): boolean {
    const { truck, hud } = this.deps;
    const wasOn = truck.physics.drivetrain.cruiseEnabled;
    const nowOn = truck.toggleCruise();
    if (nowOn) {
      hud.toast(`🛣 定速巡航啟動 CC ${Math.round(truck.physics.drivetrain.cruiseTargetKmh)} km/h`, "good");
    } else if (wasOn) {
      hud.toast("🛣 定速巡航已關閉 Cruise OFF");
    } else {
      hud.toast("⚠ 需達 30 km/h 且放開手煞車才可開啟定速巡航", "warn");
    }
    return nowOn;
  }

  adjustCruise(deltaKmh: number): number {
    const target = this.deps.truck.adjustCruise(deltaKmh);
    if (this.deps.truck.physics.drivetrain.cruiseEnabled) {
      this.deps.hud.toast(`🛣 定速設定 CC ${Math.round(target)} km/h`);
    }
    return target;
  }

  toggleBlinker(side: "left" | "right" | "hazard"): BlinkerState {
    const state = this.deps.truck.toggleBlinker(side);
    this.deps.audio.playSfx("blinker");
    return state;
  }

  toggleLights(): boolean {
    const on = this.deps.truck.toggleLights();
    this.deps.hud.toast(on ? "💡 頭燈與車身示廓燈已開啟 — Lights ON" : "💡 車燈已關閉 — Lights OFF");
    return on;
  }

  private syncTrailerVariantFromJob(): void {
    const { truck, hud, mirrorSystem } = this.deps;
    const job = this.jobs.getState();
    if (this.trailerVariantOverride) {
      truck.setTrailerVariant(this.trailerVariantOverride);
      truck.setContractCargo(this.trailerVariantOverride, job.cargoZh, job.cargoEn, job.modifiers);
      hud.syncTrailerVariantSelect(this.trailerVariantOverride);
      mirrorSystem.markDirty();
      return;
    }
    const mapped = trailerVariantForCargo(job.cargoZh, job.cargoEn);
    truck.setTrailerVariant(mapped);
    truck.setContractCargo(mapped, job.cargoZh, job.cargoEn, job.modifiers);
    hud.syncTrailerVariantSelect(mapped);
    mirrorSystem.markDirty();
  }

  setTrailerVariant(variant: TrailerVariant | null, announce = true): TrailerVariant {
    const { truck, hud, mirrorSystem } = this.deps;
    this.trailerVariantOverride = variant;
    const next = variant ?? trailerVariantForCargo(this.jobs.getState().cargoZh, this.jobs.getState().cargoEn);
    const applied = truck.setTrailerVariant(next);
    const jb = this.jobs.getState();
    truck.setContractCargo(applied, jb.cargoZh, jb.cargoEn, jb.modifiers);
    hud.syncTrailerVariantSelect(applied);
    mirrorSystem.markDirty();
    if (announce) {
      const sp = TRAILER_VARIANT_SPECS[applied];
      hud.toast(`🚛 拖車切換：${sp.labelZh} (${sp.labelEn})`);
    }
    return applied;
  }

  // ---- Phase-8 Live Performance & Gameplay Tunables (no reload) ----

  /** Apply High-DPR-aware hardware scaling times the user's 0.75x–1.5x render-scale slider. */
  applyRenderScale(scale: number): number {
    const clamped = clamp(Number.isFinite(scale) ? scale : 1.0, 0.75, 1.5);
    this.renderScale = clamped;
    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const baseScaling = QUALITY === "high" ? 1 / dpr : HARDWARE_SCALING;
    this.deps.engine.setHardwareScalingLevel(baseScaling / clamped);
    this.deps.engine.resize();
    return clamped;
  }

  setRenderScale(scale: number): number {
    const v = this.applyRenderScale(scale);
    this.deps.profile.data.settings.renderScale = v;
    this.deps.profile.save();
    return v;
  }

  setMirrorResolution(scale: number): number {
    const v = clamp(Number.isFinite(scale) ? scale : 1.0, 0.5, 1.5);
    this.deps.profile.data.settings.mirrorResolution = v;
    this.deps.mirrorSystem.setQualityTuning({ resolutionScale: v });
    this.deps.profile.save();
    return v;
  }

  setMirrorDistance(metres: number): number {
    const v = clamp(Number.isFinite(metres) ? metres : 2800, 800, 3500);
    this.deps.profile.data.settings.mirrorDistance = v;
    this.deps.mirrorSystem.setQualityTuning({ distance: v });
    this.deps.profile.save();
    return v;
  }

  setShadowDistance(metres: number): number {
    const v = this.deps.renderPipeline.setShadowDistance(metres);
    this.deps.profile.data.settings.shadowDistance = v;
    this.deps.profile.save();
    return v;
  }

  setTrafficDensity(mult: number): number {
    const v = this.deps.world.setTrafficDensity(mult);
    this.deps.profile.data.settings.trafficDensity = v;
    this.deps.profile.save();
    return v;
  }

  setSpeedLimiter(enabled: boolean): boolean {
    const on = Boolean(enabled);
    this.deps.truck.physics.drivetrain.speedLimiterEnabled = on;
    if (!on) {
      // Keep cruise target achievable when the commercial limiter is switched off
    } else if (this.deps.truck.physics.drivetrain.cruiseTargetKmh > 90) {
      this.deps.truck.physics.drivetrain.cruiseTargetKmh = 90;
    }
    this.deps.profile.data.settings.speedLimiterEnabled = on;
    this.deps.profile.save();
    return on;
  }

  getPerformanceSettings(): Record<string, unknown> {
    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    return {
      renderScale: this.renderScale,
      hardwareScalingLevel: this.deps.engine.getHardwareScalingLevel(),
      devicePixelRatio: dpr,
      mirrorResolution: this.deps.profile.data.settings.mirrorResolution,
      mirrorDistance: this.deps.profile.data.settings.mirrorDistance,
      shadowDistance: this.deps.renderPipeline.getShadowDistance(),
      trafficDensity: this.deps.world.getTrafficDensity(),
      speedLimiterEnabled: this.deps.truck.physics.drivetrain.speedLimiterEnabled,
    };
  }

  private wiperModeText(mode: WiperMode): string {
    return mode === "off" ? "雨刷關閉 Wipers OFF"
      : mode === "int" ? "🌧 雨刷間歇 Wipers INT"
        : mode === "slow" ? "🌧 雨刷低速 Wipers LOW"
          : "🌧 雨刷高速 Wipers HIGH";
  }

  cycleWipers(): WiperMode {
    const mode = this.deps.truck.cycleWipers();
    this.deps.hud.syncWiperMode(mode);
    this.deps.hud.toast(this.wiperModeText(mode));
    return mode;
  }

  /** Phase 10: full 4-state cycle OFF -> INT -> LOW -> HIGH -> OFF (`O` key). */
  cycleWiperModes4(): WiperMode {
    const mode = this.deps.truck.cycleWiperModes4();
    this.deps.hud.syncWiperMode(mode);
    this.deps.hud.toast(this.wiperModeText(mode));
    this.deps.audio.playSfx("wiperSwipe");
    return mode;
  }

  setWiperMode(mode: WiperMode): WiperMode {
    const m = this.deps.truck.setWiperMode(mode);
    this.deps.hud.syncWiperMode(m);
    return m;
  }

  cycleHudMirrors(): HudMirrorMode {
    const next = this.deps.mirrorSystem.cycleHudMode();
    this.deps.hud.setHudMirrorLayout(next);
    const lbl = next === "off" ? "🪞 虛擬後視鏡關閉 F2 Mirrors OFF" : next === "both" ? "🪞 虛擬後視鏡：左 + 右 F2 Mirrors BOTH" : "🪞 虛擬後視鏡：僅右側 F2 Mirror RIGHT";
    this.deps.hud.toast(lbl);
    return next;
  }

  setHudMirrors(mode: HudMirrorMode): HudMirrorMode {
    this.deps.mirrorSystem.setHudMode(mode);
    this.deps.hud.setHudMirrorLayout(mode);
    return this.deps.mirrorSystem.getHudMode();
  }

  toggleSeatAdjust(force?: boolean): boolean {
    const next = force ?? !this.seatAdjustOpen;
    if (next && this.paused) this.setPaused(false);
    if (next && this.worldMapOpen) this.toggleWorldMap(false);
    if (next && this.photoMode) this.togglePhotoMode(false);
    this.seatAdjustOpen = next;
    this.deps.hud.setSeatAdjustOpen(next);
    if (next) {
      this.deps.hud.syncSeatControls(this.deps.cameraRig.getCabSeat());
      if (this.deps.cameraRig.getMode() !== "cab") {
        this.applyCameraMode("cab");
      }
    }
    return next;
  }

  setCabSeat(patch: Partial<CabSeatConfig>): CabSeatConfig {
    const { cameraRig, profile, hud } = this.deps;
    const seat = cameraRig.setCabSeat(patch);
    profile.data.settings.cabSeatX = seat.seatX;
    profile.data.settings.cabSeatY = seat.seatY;
    profile.data.settings.cabSeatZ = seat.seatZ;
    profile.data.settings.cabFovDeg = seat.fovDeg;
    profile.save();
    hud.syncSeatControls(seat);
    return seat;
  }

  resetCabSeat(): CabSeatConfig {
    const { cameraRig, profile, hud } = this.deps;
    const seat = cameraRig.resetCabSeat();
    profile.data.settings.cabSeatX = seat.seatX;
    profile.data.settings.cabSeatY = seat.seatY;
    profile.data.settings.cabSeatZ = seat.seatZ;
    profile.data.settings.cabFovDeg = seat.fovDeg;
    profile.save();
    hud.syncSeatControls(seat);
    hud.toast("💺 駕駛座與 FOV 已重設預設值 — Seat & FOV reset");
    return seat;
  }

  centerLook(): void {
    this.deps.cameraRig.resetLook(false);
  }

  startGame(): void {
    if (this.started) return;
    this.started = true;
    this.deps.hud.hideStart();
    this.deps.audio.init();
    this.deps.audio.resume();
    this.deps.cameraRig.snapChase(this.cameraAnchor());
    this.recomputeActiveRoute(true);
    this.deps.hud.toast("歡迎駕駛台灣花東貨運！按 M 開啟花東公路地圖 · 停進綠色區域裝貨");
  }

  setPaused(v: boolean): void {
    if (this.photoMode && v) this.togglePhotoMode(false);
    if (this.worldMapOpen && v) this.toggleWorldMap(false);
    if (this.seatAdjustOpen && v) this.toggleSeatAdjust(false);
    if (this.freightMarketOpen && v) this.toggleFreightMarket(false);
    if (this.garageOpen && v) this.toggleGarage(false);
    if (this.careerOpen && v) this.toggleCareer(false);
    this.paused = v;
    this.deps.hud.setPaused(v);
    if (v) {
      this.deps.hud.refreshSettings(this.deps.profile.data);
      this.deps.hud.syncTrailerVariantSelect(this.deps.truck.getTrailerVariant());
      this.updateLowfxNote();
    } else {
      this.deps.hud.setCapturing(null);
    }
  }

  toggleWorldMap(force?: boolean): void {
    const next = force ?? !this.worldMapOpen;
    if (next && this.photoMode) this.togglePhotoMode(false);
    if (next && this.paused) this.setPaused(false);
    if (next && this.freightMarketOpen) this.toggleFreightMarket(false);
    if (next && this.garageOpen) this.toggleGarage(false);
    this.worldMapOpen = next;
    if (next) this.recomputeActiveRoute(true);
    this.deps.hud.setWorldMapOpen(next);
  }

  setRoutePreference(pref: RoutePreference): void {
    if (pref !== "fastest" && pref !== "coastal" && pref !== "valley") return;
    this.routePreference = pref;
    this.recomputeActiveRoute(true);
    const label = pref === "coastal" ? "🌊 台11線 海岸優先" : pref === "valley" ? "🌾 台9線 縱谷優先" : "⚡ 最快路線";
    this.deps.hud.toast(`導航偏好：${label}`);
  }

  togglePhotoMode(force?: boolean): void {
    const next = force ?? !this.photoMode;
    if (next && this.paused) this.setPaused(false);
    if (next && this.worldMapOpen) this.toggleWorldMap(false);
    this.photoMode = next;
    this.deps.hud.setPhotoMode(next);
    if (!next) this.deps.cameraRig.snapChase(this.cameraAnchor());
  }

  applyCameraMode(mode: string, announce = false): void {
    const m: CameraMode =
      mode === "cab" ? "cab"
        : mode === "hood" ? "hood"
          : mode === "parking" ? "parking"
            : mode === "roof" ? "roof"
              : mode === "leanout" ? "leanout"
                : mode === "orbit" ? "orbit"
                  : "chase";
    this.deps.cameraRig.setMode(m, this.cameraAnchor());
    this.deps.hud.syncCameraCleanCab(m);
    // Phase 3: NEVER hide cab shell in Cab View!
    this.deps.truck.setCabVisible(true);
    this.deps.mirrorSystem.markDirty();
    if (announce) {
      const labels: Record<CameraMode, string> = {
        cab: "1 駕駛室視角 CAB VIEW（3D 左駕 LHD）",
        chase: "2 追逐視角 CHASE VIEW",
        parking: "3 俯視停車視角 TOP-DOWN PARKING",
        roof: "4 車頂視角 ROOF / CAB-TOP",
        hood: "5 保險桿視角 BUMPER / HOOD",
        leanout: "6 探頭倒車視角 LEAN-OUT REVERSE",
        orbit: "環繞視角 ORBIT VIEW",
      };
      this.deps.hud.toast(labels[m]);
    }
  }

  toggleCameraMode(): void {
    const next = this.deps.cameraRig.toggleDriveMode(this.cameraAnchor());
    this.deps.truck.setCabVisible(true);
    this.deps.mirrorSystem.markDirty();
    const labels: Record<CameraMode, string> = {
      cab: "1 駕駛室視角 CAB VIEW（3D 左駕 LHD）",
      chase: "2 追逐視角 CHASE VIEW",
      parking: "3 俯視停車視角 TOP-DOWN PARKING",
      roof: "4 車頂視角 ROOF / CAB-TOP",
      hood: "5 保險桿視角 BUMPER / HOOD",
      leanout: "6 探頭倒車視角 LEAN-OUT REVERSE",
      orbit: "環繞視角 ORBIT VIEW",
    };
    this.deps.hud.toast(labels[next]);
  }

  snapshotPng(): void {
    const { canvas, scene, hud } = this.deps;
    try {
      scene.render();
      canvas.toBlob((blob) => {
        if (!blob) { hud.toast("截圖失敗 Snapshot failed", "warn"); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = `tts-photo-${Date.now()}.png`; a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        hud.toast("📸 已儲存截圖 Snapshot PNG saved");
      }, "image/png");
    } catch {
      hud.toast("截圖失敗 Snapshot failed", "warn");
    }
  }

  doResetProfile(): void {
    const { profile, hud, audio } = this.deps;
    profile.reset();
    audio.setMuted(profile.data.settings.muted);
    audio.setVolume(profile.data.settings.volume);
    this.deps.truck.setTransmissionMode(profile.data.settings.transmissionMode);
    this.deps.pad.setTuning(profile.data.settings.gamepadDeadzone, profile.data.settings.steeringNonLinearity);
    this.deps.cameraRig.setSteeringFollowLook(profile.data.settings.steeringFollowLook);
    this.deps.cameraRig.resetCabSeat();
    this.applyRenderScale(profile.data.settings.renderScale);
    this.deps.mirrorSystem.setQualityTuning({
      resolutionScale: profile.data.settings.mirrorResolution,
      distance: profile.data.settings.mirrorDistance,
    });
    this.deps.renderPipeline.setShadowDistance(profile.data.settings.shadowDistance);
    this.deps.world.setTrafficDensity(profile.data.settings.trafficDensity);
    this.deps.truck.physics.drivetrain.speedLimiterEnabled = profile.data.settings.speedLimiterEnabled;
    this.playtimeNotifyAccum = 0;
    this.playtimeSaveAccum = 0;
    hud.updateLivePlaytime(0);
    this.jobs.money = profile.data.money;
    this.jobs.state.deliveriesCompleted = 0;
    this.exploredEdgeSet.clear();
    this.applyGarageToTruck();
    this.applySimReset();
    hud.setCapturing(null);
    this.applyCameraMode(profile.data.settings.defaultCamera);
    hud.setFps(null);
    hud.refreshSettings(profile.data);
    this.updateLowfxNote();
    hud.toast("檔案已重置 Profile reset — NT$ 5,000、滿油、無疲勞");
  }

  /**
   * Phase-5b smooth tunnel-bore occlusion factor `uTunnelFactor` [0..1]:
   * ramps 0->1 over the first ~45 m inside either 玉長隧道 portal, holds at 1
   * through the bore, and eases back out over the last ~45 m so sun/IBL do not
   * pop. Approaching a mouth on the correct lateral alignment pre-darkens
   * slightly (shadow of the headwall) up to 0.35. `inTunnelNow` stays the
   * strict binary flag for audio/weather; this drives lighting exposure.
   */
  private computeTunnelFactor(
    rq: RoadGraphQuery | null,
    x: number,
    z: number,
  ): number {
    const smooth = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
    let f = 0;
    if (rq?.style === "tunnel" && rq.distance <= rq.asphaltHalfWidth + 3.5) {
      const depth = Math.min(rq.s, Math.max(0, rq.edge.length - rq.s));
      f = Math.max(f, smooth(depth / 45));
    }
    for (const p of this.deps.world.map.tunnelPortals) {
      const dx = x - p.x;
      const dz = z - p.z;
      const along = dx * p.dirX + dz * p.dirZ; // + into the bore
      const lat = Math.abs(dx * p.dirZ - dz * p.dirX);
      if (lat > 10) continue;
      if (along >= 0 && along < 45) f = Math.max(f, smooth(along / 45));
      else if (along < 0 && along > -38) f = Math.max(f, 0.35 * smooth((along + 38) / 38));
    }
    return Math.max(0, Math.min(1, f));
  }

  private placeTruckAndRefresh(x: number, z: number, yaw: number): void {
    const { world, truck, cameraRig, renderPipeline } = this.deps;
    world.ensureLoadedAround(x, z);
    const rq = world.queryRoadGraph(x, z);
    this.inTunnelNow = Boolean(rq?.inTunnel);
    this.tunnelFactorNow = this.computeTunnelFactor(rq, x, z);
    this.parkingBrakeLatched = false;
    truck.setPose(x, z, yaw);
    truck.speed = 0;
    // WP16.1b: reset interval speed-camera (區間測速) accumulator on any pose teleport so
    // parked/teleported captures never show a stale >120 km/h average-speed state.
    this.avgZoneActive = null;
    this.avgZoneEntryTimeSec = 0;
    this.avgZoneLastAvgKmh = 0;
    this.avgZoneRemainingM = 0;
    this.avgZoneTeleportSuppress = null;
    for (const zone of world.poiSystem.avgSpeedZones) {
      if (rq && rq.edgeId === zone.edgeId && rq.distance < 16 && rq.s >= zone.entryS && rq.s < zone.exitS) {
        this.avgZoneTeleportSuppress = zone.id;
        break;
      }
    }
    world.clearTrafficSpawnBubble(x, z, yaw);
    this.recomputeActiveRoute(true);
    cameraRig.snapChase(this.cameraAnchor());
    renderPipeline.shadowManager.markDirty();
    this.deps.mirrorSystem.markDirty();
  }

  resetTruckToRoad(): void {
    const { world, truck, hud } = this.deps;
    const rq = world.queryRoadGraph(truck.x, truck.z);
    if (!rq) return;
    const laneOff = rq.laneWidth * 0.56;
    const x = rq.point.x + rq.rightNormal.x * laneOff;
    const z = rq.point.z + rq.rightNormal.z * laneOff;
    this.placeTruckAndRefresh(x, z, rq.yaw);
    hud.toast("🚛 已重置到馬路上 Reset to road");
  }

  teleportToDepot(id: string): void {
    const { world } = this.deps;
    const dep = world.depots.find((d) => d.id === id) ?? world.depots[0];
    this.placeTruckAndRefresh(dep.zoneCenter.x, dep.zoneCenter.z, dep.yaw);
  }

  teleportToService(id: string): void {
    const { world } = this.deps;
    const sp = world.servicePoints.find((s) => s.id === id) ?? world.servicePoints[0];
    if (!sp) return;
    this.placeTruckAndRefresh(sp.x, sp.z, sp.yaw);
  }

  teleportToSpeedCamera(id: string): void {
    const { world } = this.deps;
    const cam = world.speedCameras.find((c) => c.id === id) ?? world.speedCameras[0];
    if (!cam) return;
    const edge = world.graph.getEdge(cam.edgeId);
    if (!edge) return;
    const samp = world.graph.sampleEdgeAtS(edge, cam.edgeS);
    const laneOff = edge.laneWidth * 0.56;
    this.placeTruckAndRefresh(samp.x + samp.rx * laneOff, samp.z + samp.rz * laneOff, samp.yaw);
  }

  teleportNearDepot(id: string, metresBefore = 70): void {
    const { world } = this.deps;
    const dep = world.depots.find((d) => d.id === id) ?? world.depots[0];
    const edge = world.graph.getEdge(dep.edgeId);
    if (!edge) { this.teleportToDepot(id); return; }
    const s = clamp(dep.edgeS - metresBefore, 10, edge.length - 10);
    const samp = world.graph.sampleEdgeAtS(edge, s);
    const laneOff = edge.laneWidth * 0.56;
    this.placeTruckAndRefresh(samp.x + samp.rx * laneOff, samp.z + samp.rz * laneOff, samp.yaw);
  }

  /** Place truck cleanly in the right-hand lane of ANY RoadGraph edge (0..1 fraction, dir +1 or -1). */
  teleportToEdge(edgeId: string, frac = 0.5, dir: 1 | -1 = 1): void {
    const { world } = this.deps;
    const edge = world.graph.getEdge(edgeId) ?? world.graph.edges[0];
    const s = clamp(frac, 0.04, 0.96) * edge.length;
    const samp = world.graph.sampleEdgeAtS(edge, s);
    const yaw = dir === 1 ? samp.yaw : wrapAngle(samp.yaw + Math.PI);
    const right = worldRightFromYaw(yaw);
    const laneOff = edge.laneWidth * 0.56;
    this.placeTruckAndRefresh(samp.x + right.x * laneOff, samp.z + right.z * laneOff, yaw);
  }

  /** Place truck approaching a named junction node along an incoming edge. */
  teleportToJunction(nodeId: string, metresBefore = 42, incomingEdgeId?: string): void {
    const { world } = this.deps;
    const connected = world.graph.getConnectedEdges(nodeId);
    if (connected.length === 0) return;
    const adj = (incomingEdgeId ? connected.find((c) => c.edge.id === incomingEdgeId) : null) ?? connected[0];
    const isStart = adj.direction === 1;
    const s = isStart ? Math.min(adj.edge.length - 8, adj.edge.trimStart + metresBefore) : Math.max(8, adj.edge.length - adj.edge.trimEnd - metresBefore);
    const samp = world.graph.sampleEdgeAtS(adj.edge, s);
    const yaw = isStart ? wrapAngle(samp.yaw + Math.PI) : samp.yaw;
    const right = worldRightFromYaw(yaw);
    const laneOff = adj.edge.laneWidth * 0.56;
    this.placeTruckAndRefresh(samp.x + right.x * laneOff, samp.z + right.z * laneOff, yaw);
  }

  teleportToStraightRoad(): { x: number; y: number; z: number; yaw: number; edgeId: string } {
    const pose = this.deps.world.getStraightHighwayPose();
    this.autopilot = false;
    this.deps.pad.simulate(null);
    this.placeTruckAndRefresh(pose.x, pose.z, pose.yaw);
    return pose;
  }

  handleInteractTap(): void {
    if (!this.started) { this.startGame(); return; }
    const job = this.jobs.getState();
    if (job.phase === "summary") { this.deps.hud.onNextJob?.(); return; }
    if (!this.serviceApplicableHere() && this.jobs.interact(this.deps.truck.x, this.deps.truck.z, this.deps.truck.speed)) {
      this.deps.hud.toast(job.phase === "toPickup" ? "裝貨中… Loading" : "卸貨中… Unloading");
    }
  }

  /**
   * Phase 12 WP12.4: explicit mid-career showcase/test seed (Lv.6 · 18 deliveries ·
   * 4h20m playtime · NT$3.486M · 3 owned garages × 3 bays · 4 drivers / 4 tractors).
   * Keeps fresh career init isolated from showcase state.
   */
  debugSeedShowcaseCareer() {
    const next = createShowcaseCareerProfile();
    this.deps.profile.data = next;
    this.deps.profile.save();
    this.fuelLitres = next.vehicle.fuelLitres;
    this.truckDamagePct = next.vehicle.truckDamagePct;
    this.fatiguePct = next.vehicle.fatiguePct;
    this.cargoDamagePct = 0;
    this.jobFinesNT = 0;
    this.applyGarageToTruck();
    this.syncOwnedGaragesWorld();
    this.deps.truck.setTruckModelVisuals(next.phase6.currentTruckModel);
    this.deps.hud.refreshSettings(next);
    this.recomputeActiveRoute(true);
    return this.getDebugState();
  }

  /** Phase 12 WP12.4: restore a pristine fresh-career profile (Lv.1 · NT$5,000 · 0 trips · 0s). */
  debugSeedFreshCareer() {
    const next = createFreshCareerProfile();
    this.deps.profile.data = next;
    this.deps.profile.save();
    this.fuelLitres = next.vehicle.fuelLitres;
    this.truckDamagePct = next.vehicle.truckDamagePct;
    this.fatiguePct = next.vehicle.fatiguePct;
    this.cargoDamagePct = 0;
    this.jobFinesNT = 0;
    this.applyGarageToTruck();
    this.syncOwnedGaragesWorld();
    this.deps.truck.setTruckModelVisuals(next.phase6.currentTruckModel);
    this.deps.hud.refreshSettings(next);
    this.recomputeActiveRoute(true);
    return this.getDebugState();
  }

  debugSetSim(o: Record<string, unknown> | null | undefined) {
    if (o && typeof o === "object") {
      if (typeof o.fuel === "number") this.fuelLitres = clamp(o.fuel, 0, SIM_CONFIG.tankCapacityLitres);
      if (typeof o.dmg === "number") this.truckDamagePct = clampPct(o.dmg);
      if (typeof o.cargoDmg === "number") this.cargoDamagePct = clampPct(o.cargoDmg);
      if (typeof o.fatigue === "number") this.fatiguePct = clampPct(o.fatigue);
      if (typeof o.money === "number") this.setMoneyNT(o.money);
      if (typeof o.speedKmh === "number" && Number.isFinite(o.speedKmh)) this.deps.truck.speed = o.speedKmh / 3.6;
      if (typeof o.speed === "number" && Number.isFinite(o.speed)) this.deps.truck.speed = o.speed;
      if (typeof o.cargoMassTonnes === "number") this.setCargoMassTonnes(o.cargoMassTonnes);
      else if (o.cargoMassTonnes === null) this.setCargoMassTonnes(null);
      if (typeof o.retarderStage === "number") this.deps.truck.setRetarderStage(clamp(Math.round(o.retarderStage), 0, 3) as 0 | 1 | 2 | 3);
      if (typeof o.handbrake === "boolean") this.parkingBrakeLatched = o.handbrake;
      if (typeof o.airPressureBar === "number") this.deps.truck.physics.drivetrain.airPressureBar = clamp(o.airPressureBar, 0, 10.5);
      this.syncVehicleToProfile();
      this.deps.profile.save();
    }
    return this.simStateValues();
  }

  /** Destination-side phases (delivery/docking/unloading/summary) target `job.to`; pickup targets `job.from`. */
  private targetDepotFor(job: JobState): typeof job.from {
    const onDelivery = job.phase === "toDeliver" || job.phase === "docking" || job.phase === "unloading" || job.phase === "summary";
    return onDelivery ? job.to : job.from;
  }

  /** Recompute the active A* route from the truck's current position to the current job target depot. */
  recomputeActiveRoute(force = false): void {
    const { world, truck } = this.deps;
    const job = this.jobs.getState();
    const target = this.targetDepotFor(job);
    if (!force && this.activeRoute && this.routeTargetDepotId === target.id) return;
    this.routeTargetDepotId = target.id;
    this.activeRoute = world.findRouteFromPosToDepot(truck.x, truck.z, target.id, this.routePreference);
    this.routeCursor = 0;
    resetRouteGuidanceState(this.routeGuideState);
    resetDirectedGuidanceState(this.directedGuideState);
    this.routeBoundSimSec = this.simTimeSec;
    this.rerouteCooldownSec = 2.5;
    this.updateRouteProgress(false, 0);
  }

  /** Phase 12 WP12.3: compute distance to nearest depot/garage apron for yard suppression. */
  private nearestApronDistanceM(x: number, z: number): number {
    let best = Infinity;
    for (const dep of this.deps.world.depots) {
      const d = Math.hypot(dep.zoneCenter.x - x, dep.zoneCenter.z - z);
      if (d < best) best = d;
    }
    return best;
  }

  /** Phase 12 WP12.3: perform directed forward A* reroute from the legal forward lane. */
  private performForwardReroute(target: { id: string; nameZh: string }, laneDir?: 1 | -1): "ok" | "uturn" {
    const { world, truck } = this.deps;
    const fx = Math.sin(truck.yaw), fz = Math.cos(truck.yaw);
    const res = world.findForwardRouteFromPosToDepot(
      truck.x, truck.z, target.id, this.routePreference, laneDir, { x: fx, z: fz },
    );
    if (res.forwardFound && res.route.found && !res.fallbackUturn && res.route.polyline.length > 1) {
      const prevCount = this.directedGuideState.rerouteTriggerCount;
      this.activeRoute = res.route;
      this.routeTargetDepotId = target.id;
      this.routeCursor = 0;
      resetRouteGuidanceState(this.routeGuideState);
      resetDirectedGuidanceState(this.directedGuideState);
      this.directedGuideState.rerouteTriggerCount = prevCount + 1;
      this.directedGuideState.rerouteCooldownSec = 3.0;
      this.rerouteCooldownSec = 3.0;
      this.rerouteMessageUntilSec = this.simTimeSec + 1.2;
      this.routeBoundSimSec = -999;
      this.rerouteCount++;
      return "ok";
    }
    // True dead-end spur / no legal forward cycle: surface genuine turnaround guidance.
    this.directedGuideState.uTurnVisible = true;
    this.directedGuideState.offRouteForwardSec = 0;
    this.rerouteCooldownSec = 3.0;
    this.directedGuideState.rerouteCooldownSec = 3.0;
    return "uturn";
  }

  private updateRouteProgress(allowReroute = true, dtSec = 0.12): void {
    const { truck, world } = this.deps;
    const route = this.activeRoute;
    const job = this.jobs.getState();
    const target = this.targetDepotFor(job);
    const straightDist = Math.hypot(target.zoneCenter.x - truck.x, target.zoneCenter.z - truck.z);

    if (!route || !route.found || route.polyline.length === 0) {
      this.remainingRouteDistM = straightDist;
      this.nextTurnHint = null;
      resetRouteGuidanceState(this.routeGuideState);
      resetDirectedGuidanceState(this.directedGuideState);
      return;
    }

    const poly = route.polyline;
    // Phase 11: robust directed route-polyline projection + sustained wrong-way detection.
    const guidance = evaluateRouteGuidance(
      poly,
      route.instructions,
      truck.x,
      truck.z,
      truck.yaw,
      dtSec,
      this.routeGuideState,
    );
    const bestIdx = guidance.bestIdx;
    const progressM = guidance.progressM;
    const bestDistM = guidance.bestDistM;
    this.routeCursor = bestIdx;
    this.remainingRouteDistM = Math.max(straightDist < 85 ? straightDist : 0, route.totalLengthM - progressM);

    // During docking / after delivery summary, guide by the active bay (or stop
    // nagging with a stale highway arrival instruction).
    if (job.phase === "docking" && job.activeDockBay) {
      const bay = job.activeDockBay;
      this.remainingRouteDistM = Math.hypot(bay.centerX - truck.x, bay.centerZ - truck.z);
    }
    if (job.phase === "docking" || job.phase === "summary") {
      this.nextTurnHint = null;
      this.directedGuideState.uTurnVisible = false;
      this.directedGuideState.rerouteRequested = false;
      return;
    }

    // ---- Phase 12 WP12.3: two-vector directed lane GPS state machine ----
    const fwdX = Math.sin(truck.yaw), fwdZ = Math.cos(truck.yaw);
    const lane = world.graph.queryDirectedLane(truck.x, truck.z, 26, { x: fwdX, z: fwdZ });
    const dLane = lane ? fwdX * lane.tx + fwdZ * lane.tz : 1;
    const routeTangentYaw = directedRouteYawAt(poly, bestIdx);
    const dRoute = Math.cos(wrapAngle(truck.yaw - routeTangentYaw));
    const speedAbs = Math.abs(truck.speed);
    const apronDist = this.nearestApronDistanceM(truck.x, truck.z);
    this.lastApronDistM = apronDist;
    const justBound = this.routeBoundSimSec >= 0 && (this.simTimeSec - this.routeBoundSimSec) <= 0.9;
    const directed = evaluateDirectedGuidance(
      this.directedGuideState,
      {
        dLane,
        dRoute,
        speedMps: speedAbs,
        signedSpeedMps: truck.speed,
        lateralRouteDistM: bestDistM,
        apronDistanceM: apronDist,
        justBound,
      },
      dtSec,
    );

    let hint: NextTurnHint | null = null;
    let directedFallbackUturn = false;
    if (allowReroute && directed.rerouteRequested && !directed.suppressed) {
      const res = this.performForwardReroute(target, lane?.direction);
      if (res === "uturn") {
        directedFallbackUturn = true;
      } else {
        // Fresh directed route installed: show Rerouting... banner until timer expires.
        this.nextTurnHint = {
          action: "straight",
          distM: 0,
          nodeNameZh: target.nameZh,
          nextRouteCode: this.activeRoute?.steps[0]?.edge.routeCode ?? "台11線",
          nextEdgeNameZh: this.activeRoute?.steps[0]?.edge.nameZh ?? target.nameZh,
          rerouting: true,
        };
        return;
      }
    }
    if (directedFallbackUturn) {
      hint = {
        action: "straight",
        distM: 0,
        nodeNameZh: `前方迴轉 Turn around ahead · ${target.nameZh}`,
        nextRouteCode: route.steps[0]?.edge.routeCode ?? "台11線",
        nextEdgeNameZh: target.nameZh,
        uTurn: true,
      };
      this.nextTurnHint = hint;
      return;
    }

    // Standard next upcoming turn instruction ahead of current progressM.
    const inst = guidance.nextInstruction;
    if (inst) {
      const dAhead = inst.distanceAlongRouteM - progressM;
      hint = {
        action: inst.action,
        distM: Math.max(0, dAhead),
        nodeNameZh: inst.nodeNameZh,
        nextRouteCode: inst.nextRouteCode as RoadRouteCode,
        nextEdgeNameZh: inst.nextEdgeNameZh,
      };
    }
    // Genuine oncoming wrong-way / sustained reverse / dead-end fallback U-turn.
    if (directed.uTurnVisible) {
      hint = {
        action: hint?.action ?? "straight",
        distM: 0,
        nodeNameZh: hint?.nodeNameZh ?? target.nameZh,
        nextRouteCode: hint?.nextRouteCode ?? route.steps[0]?.edge.routeCode ?? "台11線",
        nextEdgeNameZh: hint?.nextEdgeNameZh ?? target.nameZh,
        uTurn: true,
      };
    }
    // Reroute feedback banner "重新規劃路線 Rerouting..." persists for 1.2 s.
    if (this.simTimeSec < this.rerouteMessageUntilSec) {
      hint = {
        action: hint?.action ?? "straight",
        distM: hint?.distM ?? 0,
        nodeNameZh: hint?.nodeNameZh ?? target.nameZh,
        nextRouteCode: hint?.nextRouteCode ?? "台11線",
        nextEdgeNameZh: hint?.nextEdgeNameZh ?? target.nameZh,
        rerouting: true,
      };
    }
    this.nextTurnHint = hint;

    // Legacy offroad auto-reroute fallback for stationary off-road positions only
    // (legal forward miss/teleport is handled by directed A* above with 3s cooldown).
    if (allowReroute && this.rerouteCooldownSec <= 0 && bestDistM > 95 && straightDist > 80 && speedAbs < 1.5) {
      this.recomputeActiveRoute(true);
    }
  }

  stepFrame(rawDt: number): void {
    const dt = this.paused ? 0 : rawDt;
    const { pad, world, truck, audio, cameraRig, renderPipeline, keys } = this.deps;

    this.padState = pad.poll(rawDt);
    this.handlePadEdgeActions();
    if (this.started && !this.paused && !this.worldMapOpen && this.padState) {
      cameraRig.applyRightStickLook(this.padState.lookX, this.padState.lookY, rawDt);
    }

    let tele = truck.telemetry();
    if (!this.paused) {
      const rq = world.queryRoadGraph(truck.x, truck.z);
      const roadEval = world.queryRoad(truck.x, truck.z, truck.yaw, truck.speed);
      const offroad = roadEval.offroad;
      const wrongWay = roadEval.wrongWay;
      this.inTunnelNow = Boolean(rq?.inTunnel);
      this.tunnelFactorNow = this.computeTunnelFactor(rq, truck.x, truck.z);

      // Keep active A* route synced with target depot & player progress
      const jobPhase = this.jobs.getState().phase;
      const targetDep = jobPhase === "toDeliver" || jobPhase === "docking" || jobPhase === "unloading"
        ? this.jobs.getState().to
        : this.jobs.getState().from;
      if (targetDep.id !== this.routeTargetDepotId) {
        this.recomputeActiveRoute(true);
      }
      if (this.rerouteCooldownSec > 0) this.rerouteCooldownSec = Math.max(0, this.rerouteCooldownSec - dt);
      this.routeCheckAccum += dt;
      if (this.routeCheckAccum >= 0.12) {
        const routeStepDt = this.routeCheckAccum;
        this.routeCheckAccum = 0;
        this.updateRouteProgress(true, routeStepDt);
        if (this.started && !offroad && Math.abs(truck.speed) > 1.0) {
          this.recordExploredEdgeAt(truck.x, truck.z, true);
        }
      }

      this.syncCargoMass();
      if (this.started && this.deps.profile.data.lifetime) {
        this.deps.profile.data.lifetime.playTimeSec = (this.deps.profile.data.lifetime.playTimeSec ?? 0) + dt;
        this.playtimeNotifyAccum += dt;
        if (this.playtimeNotifyAccum >= 0.5) {
          this.playtimeNotifyAccum = 0;
          this.deps.hud.updateLivePlaytime(this.deps.profile.data.lifetime.playTimeSec);
        }
        this.playtimeSaveAccum += dt;
        if (this.playtimeSaveAccum >= 10) {
          this.playtimeSaveAccum = 0;
          this.deps.profile.save();
        }
      }
      if (this.autopilot) this.parkingBrakeLatched = false;

      let input = this.gatherInput();
      const modalBlockingDrive =
        !this.started ||
        jobPhase === "summary" ||
        this.worldMapOpen ||
        this.freightMarketOpen ||
        this.garageOpen ||
        this.careerOpen ||
        this.policeStopTimerSec > 0 ||
        this.deps.hud.citationModal.open ||
        this.jobs.getState().deliveryChoiceOpen;
      if (modalBlockingDrive) {
        input = { throttle: 0, brake: 0, steer: 0, handbrake: true };
      }
      this.lastInputSnapshot.throttle = input.throttle;
      this.lastInputSnapshot.brake = input.brake;
      this.lastInputSnapshot.steer = input.steer;
      this.lastInputSnapshot.handbrake = input.handbrake;

      // Phase 10: trigger bridge expansion-joint thumps every ~20 m on 東河橋 / 秀姑巒溪橋.
      if (rq?.onBridge && Math.abs(truck.speed) > 1.5) {
        const jointIdx = Math.floor(rq.s / 20);
        const jointKey = `${rq.edgeId}:${jointIdx}`;
        if (jointKey !== this.lastBridgeJointKey) {
          this.lastBridgeJointKey = jointKey;
          const strength = 0.30 + Math.min(0.32, (Math.abs(truck.speed) / 28) * 0.32);
          truck.physics.applyCabJointImpulse(strength);
        }
      } else if (!rq?.onBridge) {
        this.lastBridgeJointKey = "";
      }

      if (this.started) {
        if (jobPhase !== "summary") {
          const snap = truck.update(dt, input, {
            offroad,
            wrongWay,
            obstacles: world.getNearbyObstacles(truck.x, truck.z),
            dynamicProps: world.getDynamicPropColliders(truck.x, truck.z),
            onPropHit: (hit) => world.applyPropHit(hit),
            getGroundHeight: (x, z) => world.getGroundHeight(x, z),
          });
          if (snap.airHissEvent) audio.playSfx("airBrake");
          if (snap.shiftEvent) audio.playSfx("shift");
          if (snap.blinkerTickEvent) audio.playSfx("blinker");
          if (snap.jointThumpEvent) audio.playSfx("jointThump");
        }
        this.jobs.update(dt, truck.x, truck.z, truck.speed, this.simSnapshotForJob(), {
          coupled: truck.coupled,
          autopilotActive: this.autopilot,
          trailerKingpinX: truck.physics.trailerKingpinX,
          trailerKingpinZ: truck.physics.trailerKingpinZ,
          trailerYaw: truck.trailerYaw,
        });
        this.stepSim(dt, input, truck.telemetry());
        if (this.started) this.updateTutorial(dt);
      }

      world.update(dt, truck.x, truck.z, truck.speed, truck.yaw, cameraRig.camera.position, {
        x: truck.x,
        z: truck.z,
        yaw: truck.yaw,
        speedMps: truck.speed,
        trailerX: truck.trailerX,
        trailerZ: truck.trailerZ,
        coupled: truck.coupled,
      });
      tele = truck.telemetry();
      tele.offroad = offroad;
      tele.wrongWay = wrongWay;
      if (tele.hitSomething && !this.wasHit) {
        pad.rumble(260, 0.8, 0.4);
        audio.playSfx("collision");
      }
      this.wasHit = tele.hitSomething;

      const hornActive = !!(this.padState?.horn || keys.has(this.binds().horn));
      const coastalProximity = world.getCoastalProximity(truck.x, truck.z);
      const preWeather = renderPipeline.getWeatherState();
      audio.updateEngine(tele.rpm, input.throttle, hornActive, this.started && !this.paused, {
        turboBar: tele.turboBar,
        retarderStage: tele.retarderStage,
        speedMps: tele.speed,
        inTunnel: this.inTunnelNow,
        coastalProximity,
        gradePct: rq ? rq.grade * 100 : 0,
        cabView: cameraRig.getMode() === "cab",
        wiperMode: tele.wiperMode,
        wiperSweep: tele.wiperSweep,
        wiperSweepVel: tele.wiperSweepVel,
        wiperMoving: tele.wiperMoving,
        rainIntensity: preWeather.rainIntensity,
        weatherMist: preWeather.mist,
        weatherWind: preWeather.wind,
        wetness: renderPipeline.getWetness(),
        throttle: input.throttle,
      });
    }

    cameraRig.update(dt, this.cameraAnchor(), { started: this.started });

    // Update live 3D cockpit gauges & embedded in-dash GPS satnav
    const jobNow = this.jobs.getState();
    const destDepot = this.targetDepotFor(jobNow);
    const rqHud = world.queryRoadGraph(truck.x, truck.z);
    const fuelPctNow = (this.fuelLitres / SIM_CONFIG.tankCapacityLitres) * 100;
    const remDistM = this.activeRoute?.found
      ? this.remainingRouteDistM
      : Math.hypot(destDepot.zoneCenter.x - truck.x, destDepot.zoneCenter.z - truck.z);
    truck.updateCockpitDisplays(dt, cameraRig.getMode() === "cab", fuelPctNow, {
      truckX: truck.x,
      truckZ: truck.z,
      truckYaw: truck.yaw,
      speedLimitKmh: rqHud?.speedLimitKmh ?? null,
      routeCode: rqHud?.edge.routeCode ?? null,
      activeRoute: this.activeRoute,
      nextTurn: this.nextTurnHint,
      destNameZh: destDepot.nameZh,
      remainingKm: remDistM * DISTANCE_SCALE_KM,
      graph: world.graph,
    });

    // Step 3D RTT side/wide mirrors & F2 Virtual HUD mirrors (strictly <= 1 RTT pass/frame!)
    const nowMs = performance.now();
    const atmoForMirror = this.deps.renderPipeline.getAtmosphere();
    this.deps.mirrorSystem.update({
      cameraMode: cameraRig.getMode(),
      photoMode: this.photoMode,
      started: this.started,
      nowMs,
      nightFactor: Math.max(0, 1 - atmoForMirror.dayFactor * 1.25),
      rainIntensity: this.deps.renderPipeline.getRainIntensity(),
    });

    renderPipeline.update(truck.x, truck.z, nowMs, truck.y, this.inTunnelNow, dt, this.tunnelFactorNow);
    world.setClockHours(renderPipeline.getTimeOfDay());
    const atmo = renderPipeline.getAtmosphere();
    const weatherNow = renderPipeline.getWeatherState();
    const rainAmt = weatherNow.rainIntensity;
    if (Math.abs(rainAmt - this.lastAppliedRainOverlay) > 0.003) {
      this.lastAppliedRainOverlay = rainAmt;
      this.weatherRain.setRainIntensity(rainAmt);
    }
    if (weatherNow.stateId !== this.lastWeatherStateId) {
      this.lastWeatherStateId = weatherNow.stateId;
      this.deps.profile.data.settings.weatherState = weatherNow.stateId;
      this.deps.profile.save();
    }
    world.setAtmosphereAndWeather(atmo, rainAmt, renderPipeline.getWetness());
    truck.setHeadlightEnvironment(Math.max(0, 1 - atmo.dayFactor * 1.25), this.inTunnelNow, rainAmt);
    truck.physics.setWetGripFactor(this.weatherRain.getWetGripFactor());
    this.weatherRain.update(
      dt,
      cameraRig.camera.position,
      cameraRig.getMode() === "cab",
      this.inTunnelNow,
      truck.wiperMode,
      truck.wiperLeftPivot.rotation.z,
      truck.wiperRightPivot.rotation.z,
      truck.speed,
    );
    // Phase 13 WP13.2: merged GPU wet-road wheel spray (rooster tails behind player & AI).
    this.wheelSpray.update({
      dtSec: dt,
      rainIntensity: rainAmt,
      wetness: renderPipeline.getWetness(),
      inTunnel: this.inTunnelNow,
      cameraPos: cameraRig.camera.position,
      playerX: truck.x,
      playerY: truck.y,
      playerZ: truck.z,
      playerYaw: truck.yaw,
      playerSpeedMps: Math.abs(truck.speed),
      trailerX: truck.trailerX,
      trailerZ: truck.trailerZ,
      trailerYaw: tele.trailerHeading,
      coupled: truck.coupled,
      aiVehicles: world.traffic.map((v) => ({
        x: v.pos.x,
        z: v.pos.z,
        yaw: v.yaw,
        speedMps: v.speed,
        len: v.len,
        width: v.width,
        isScooter: v.vehicleClass === "scooter",
      })),
    });
    this.updateHud(tele);
  }

  /** Phase-5 24h Day/Night & Dynamic Weather controls. */
  setTimeOfDay(hours: number): number {
    this.deps.renderPipeline.setTimeOfDay(hours);
    const atmo = this.deps.renderPipeline.getAtmosphere();
    const rainAmt = this.deps.renderPipeline.getRainIntensity();
    this.deps.world.setAtmosphereAndWeather(atmo, rainAmt, this.deps.renderPipeline.getWetness());
    this.deps.truck.setHeadlightEnvironment(Math.max(0, 1 - atmo.dayFactor * 1.25), this.inTunnelNow, rainAmt);
    return this.deps.renderPipeline.getTimeOfDay();
  }

  setTimeScale(scale: number): number {
    this.deps.renderPipeline.setTimeScale(scale);
    return this.deps.renderPipeline.getTimeScale();
  }

  cycleTimeOfDayPreset(): number {
    const cur = this.deps.renderPipeline.getTimeOfDay();
    const presets = [10.25, 17.6, 22.0, 6.2];
    const next = presets.find((p) => p > cur + 0.5) ?? presets[0];
    this.setTimeOfDay(next);
    const label = next >= 20 || next < 5 ? "🌙 深夜 Night (22:00)" : next >= 16.5 ? "🌅 黃昏 Dusk (17:36)" : next < 8 ? "🌄 清晨 Dawn (06:12)" : "☀ 白晝 Day (10:15)";
    this.deps.hud.toast(`時間切換：${label}`);
    return next;
  }

  setRainIntensity(intensity: number): number {
    const v = clamp(intensity, 0, 1);
    this.deps.renderPipeline.setRainIntensity(v);
    this.weatherRain.setRainIntensity(v);
    this.lastAppliedRainOverlay = v;
    const vis = this.deps.renderPipeline.getWeatherState();
    this.lastWeatherStateId = vis.stateId;
    this.deps.profile.data.settings.weatherState = vis.stateId;
    const atmo = this.deps.renderPipeline.getAtmosphere();
    this.deps.world.setAtmosphereAndWeather(
      atmo,
      vis.rainIntensity,
      this.deps.renderPipeline.getWetness(),
    );
    this.deps.truck.setHeadlightEnvironment(Math.max(0, 1 - atmo.dayFactor * 1.25), this.inTunnelNow, vis.rainIntensity);
    this.deps.truck.updateLightsAndSignals(0);
    this.deps.truck.physics.setWetGripFactor(this.weatherRain.getWetGripFactor());
    return v;
  }

  /** Phase 10: live East Taiwan weather state selector (smooth transition, no reload). */
  setWeatherState(id: string, instant = false, announce = true): WeatherVisualState {
    const stateId: WeatherStateId = isWeatherStateId(id) ? id : "clear";
    const vis = this.deps.renderPipeline.setWeatherState(stateId, instant);
    if (instant) {
      this.weatherRain.setRainIntensity(vis.rainIntensity);
      this.lastAppliedRainOverlay = vis.rainIntensity;
    }
    this.lastWeatherStateId = vis.stateId;
    this.deps.profile.data.settings.weatherState = vis.stateId;
    this.deps.profile.save();
    const atmo = this.deps.renderPipeline.getAtmosphere();
    this.deps.world.setAtmosphereAndWeather(atmo, vis.rainIntensity, vis.wetness);
    this.deps.truck.setHeadlightEnvironment(Math.max(0, 1 - atmo.dayFactor * 1.25), this.inTunnelNow, vis.rainIntensity);
    this.deps.truck.updateLightsAndSignals(0);
    if (!instant) this.weatherRain.update(0, this.deps.cameraRig.camera.position, false, false, "off", 0, 0, 0);
    if (announce) {
      const def = getWeatherStateDef(vis.stateId);
      this.deps.hud.toast(`${def.icon} 天氣切換：${def.nameZh} ${def.nameEn} · 濕滑路面 ${Math.round(vis.wetness * 100)}%`);
    }
    this.deps.hud.refreshSettings(this.deps.profile.data);
    return vis;
  }

  setWeatherAutoCycle(enabled: boolean): boolean {
    const on = Boolean(enabled);
    this.deps.renderPipeline.setWeatherAutoCycle(on);
    this.deps.profile.data.settings.weatherAutoCycle = on;
    this.deps.profile.save();
    this.deps.hud.toast(on ? "🔁 東台灣天氣自動循環 ON（每 95 秒變換）" : "🔁 天氣自動循環 OFF");
    return on;
  }

  cycleWeatherState(): WeatherVisualState {
    const cur = this.deps.renderPipeline.getWeatherState().stateId;
    const idx = WEATHER_STATE_ORDER.indexOf(cur);
    const next = WEATHER_STATE_ORDER[(idx + 1) % WEATHER_STATE_ORDER.length];
    return this.setWeatherState(next, false, true);
  }

  advanceWeatherForDebug(seconds: number): WeatherVisualState {
    const vis = this.deps.renderPipeline.advanceWeather(seconds);
    this.weatherRain.setRainIntensity(vis.rainIntensity);
    this.lastAppliedRainOverlay = vis.rainIntensity;
    this.lastWeatherStateId = vis.stateId;
    this.deps.profile.data.settings.weatherState = vis.stateId;
    const atmo = this.deps.renderPipeline.getAtmosphere();
    this.deps.world.setAtmosphereAndWeather(atmo, vis.rainIntensity, vis.wetness);
    this.deps.truck.setHeadlightEnvironment(Math.max(0, 1 - atmo.dayFactor * 1.25), this.inTunnelNow, vis.rainIntensity);
    this.deps.truck.updateLightsAndSignals(0);
    return vis;
  }

  toggleRain(): number {
    const next = this.deps.renderPipeline.getRainIntensity() > 0.1 ? 0 : 0.85;
    this.setRainIntensity(next);
    this.deps.hud.toast(next > 0 ? "🌧 東台灣豪雨 Rain ON（按 U 開啟雨刷）" : "☀ 天氣放晴 Clear sky");
    return next;
  }

  getDebugState() {
    const { world, truck, scene, engine, profile, cameraRig, assetManager, renderPipeline, havokEnabled, havokError } = this.deps;
    const job = this.jobs.getState();
    const rq = world.queryRoadGraph(truck.x, truck.z);
    const tele = truck.telemetry();
    const chunkStats = world.chunkStreamer.getStats();

    // Verify all active AI traffic vehicles are strictly in their right-hand lane on their travel edge
    let trafficRightLaneCount = 0;
    let trafficDirPos = 0;
    let trafficDirNeg = 0;
    for (const v of world.traffic) {
      if (v.direction === 1) trafficDirPos++;
      else trafficDirNeg++;
      const samp = world.graph.sampleEdgeAtS(v.edge, clamp(v.s, 0, v.edge.length));
      const signedLeft = (v.pos.x - samp.x) * samp.lx + (v.pos.z - samp.z) * samp.lz;
      const onRight = v.direction === 1 ? signedLeft < -0.3 : signedLeft > 0.3;
      if (onRight) trafficRightLaneCount++;
    }
    const trafficStats = world.trafficSystem.getStats();
    const exploration = this.getExplorationStats();
    const pt = truck.getPowertrainSpec();
    const neonDiscCount = scene.meshes.filter((m) => /^zone_|^beaconArrow_/i.test(m.name) && !m.isDisposed()).length;

    return {
      started: this.started,
      paused: this.paused,
      worldMapOpen: this.worldMapOpen,
      freightMarketOpen: this.freightMarketOpen,
      garageOpen: this.garageOpen,
      cameraMode: cameraRig.getMode(),
      autopilot: this.autopilot,
      havokEnabled,
      havokError,
      money: profile.data.money,
      career: { ...profile.data.career },
      garage: { ...profile.data.garage, engineHp: pt.peakHp, gearCount: pt.gearCount },
      exploration,
      marketCount: this.jobs.market.length,
      neonDiscCount,
      routeAdvisor: {
        mode: this.deps.hud.routeAdvisorMode,
        tab: this.deps.hud.routeAdvisorTab,
      },
      trafficLights: world.trafficLights.controller.getSummary(),
      docking: {
        choiceOpen: job.deliveryChoiceOpen,
        tier: job.dockingTier,
        activeBay: job.activeDockBay,
        eval: job.dockingEval,
      },
      truck: {
        x: truck.x, y: truck.y, z: truck.z,
        yaw: truck.yaw, pitch: truck.pitch, roll: truck.roll,
        cabHeaveY: tele.cabHeaveY, cabPitch: tele.cabPitch, cabRoll: tele.cabRoll,
        cabMountCompression: truck.physics.getCabSuspensionTelemetry().mounts,
        jointThumpEvent: tele.jointThumpEvent, jointThumpStrength: tele.jointThumpStrength,
        chassisId: tele.chassisId, ornamentId: tele.ornamentId, companyName: tele.companyName,
        headlightMode: tele.headlightMode,
        speed: truck.speed, speedKmh: truck.speed * 3.6,
        rpm: tele.rpm, gear: tele.gear, gearIndex: tele.gearIndex,
        transmissionMode: tele.transmissionMode,
        turboBar: tele.turboBar,
        airPressureBar: tele.airPressureBar,
        lowAirWarning: tele.lowAirWarning,
        retarderStage: tele.retarderStage,
        cruiseEnabled: tele.cruiseEnabled,
        cruiseTargetKmh: tele.cruiseTargetKmh,
        handbrake: tele.handbrake,
        coupled: tele.coupled,
        landingGearDeploy: tele.landingGearDeploy,
        cargoMassTonnes: tele.cargoMassTonnes,
        totalMassTonnes: tele.totalMassTonnes,
        blinker: tele.blinker,
        blinkerFlashOn: tele.blinkerFlashOn,
        lightsOn: tele.lightsOn,
        glancingScrape: tele.glancingScrape,
        glancingScrapeCount: truck.physics.glancingScrapeCount,
        couplingStatus: tele.couplingStatus,
        trailerX: truck.trailerX, trailerY: truck.trailerY, trailerZ: truck.trailerZ,
        trailerYaw: truck.trailerYaw, trailerPitch: truck.trailerPitch, trailerRoll: truck.trailerRoll,
        jackknife: tele.jackknife,
        jackknifeWarning: tele.jackknifeWarning,
        understeerFactor: tele.understeerFactor,
        tandemScrub: tele.tandemScrub,
        tandemScrubResistanceN: tele.tandemScrubResistanceN,
        tandemScrubActive: tele.tandemScrubActive,
        cabRollDamping: tele.cabRollDamping,
      },
      cameraLook: cameraRig.getLookOffset(),
      input: { ...this.lastInputSnapshot },
      road: {
        edgeId: rq?.edgeId ?? "",
        routeCode: rq?.edge.routeCode ?? "",
        style: rq?.style ?? "",
        s: rq?.s ?? 0,
        lateral: rq?.lateralOffset ?? 0,
        dist: rq?.distance ?? 999,
        gradePct: rq ? +(rq.grade * 100).toFixed(2) : 0,
        elevation: rq?.point.y ?? 0,
        inTunnel: Boolean(rq?.inTunnel),
        onBridge: Boolean(rq?.onBridge),
        totalLength: world.totalLength,
      },
      route: this.activeRoute ? {
        found: this.activeRoute.found,
        preference: this.routePreference,
        totalLengthM: Math.round(this.activeRoute.totalLengthM),
        remainingM: Math.round(this.remainingRouteDistM),
        stepCount: this.activeRoute.steps.length,
        corridors: Array.from(new Set(this.activeRoute.steps.map((s) => s.edge.routeCode))),
        nextTurn: this.nextTurnHint,
        // Phase 11 directed route-guidance diagnostics
        progressM: +this.routeGuideState.progressM.toFixed(1),
        yawDot: +this.routeGuideState.yawDot.toFixed(3),
        wrongWaySec: +this.routeGuideState.wrongWaySec.toFixed(3),
        routeDirYaw: +this.routeGuideState.routeDirYaw.toFixed(3),
        missedJunction: this.routeGuideState.missedJunction,
        // Phase 12 WP12.3 two-vector directed GPS diagnostics
        dLane: +this.directedGuideState.dLane.toFixed(3),
        dRoute: +this.directedGuideState.dRoute.toFixed(3),
        offRouteForwardSec: +this.directedGuideState.offRouteForwardSec.toFixed(3),
        uTurnVisible: this.nextTurnHint?.uTurn === true,
        reroutingVisible: this.simTimeSec < this.rerouteMessageUntilSec,
        rerouteCount: this.rerouteCount,
        directedBranch: this.directedGuideState.branch,
        directedSuppressed: this.directedGuideState.suppressed,
        apronDistM: Math.round(this.lastApronDistM),
        nearestLaneEdgeId: world.graph.queryDirectedLane(truck.x, truck.z, 26)?.edgeId ?? "",
      } : null,
      chunks: chunkStats,
      traffic: {
        total: world.traffic.length,
        rightLaneCount: trafficRightLaneCount,
        dirPos: trafficDirPos,
        dirNeg: trafficDirNeg,
        byClass: trafficStats.byClass,
        brakingCount: trafficStats.brakingCount,
        turningCount: trafficStats.turningCount,
        stoppedAtLightCount: trafficStats.stoppedAtLightCount,
        sameLaneOverlapCount: trafficStats.sameLaneOverlapCount,
        minSameLaneGapM: trafficStats.minSameLaneGapM,
        visibleCount: trafficStats.visibleCount,
        density: trafficStats.density,
        nightFactor: trafficStats.nightFactor,
        headlightActiveCount: trafficStats.headlightActiveCount,
        archetypeCount: trafficStats.archetypeCount,
      },
      job: {
        contractId: job.contractId, mode: job.mode,
        phase: job.phase, cargoZh: job.cargoZh, cargoEn: job.cargoEn,
        trailer: job.trailer, cargoMassTonnes: job.cargoMassTonnes, modifiers: job.modifiers,
        from: job.from.id, fromZh: job.from.nameZh, to: job.to.id, toZh: job.to.nameZh,
        payment: job.payment, lastPayment: job.lastPayment, distanceM: job.distanceM,
        grossPay: job.lastGrossPay, cargoPenaltyNT: job.lastCargoPenaltyNT,
        fatiguePenaltyNT: job.lastFatiguePenaltyNT, finesNT: job.lastFinesNT, netPay: job.lastNetPay,
        damageClaimNT: job.lastSettlement?.damageClaimNT ?? 0,
        expressBonusNT: job.lastSettlement?.expressBonusNT ?? 0,
        deadlineLatePenaltyNT: job.lastSettlement?.deadlineLatePenaltyNT ?? 0,
        dockingBonusNT: job.lastDockingBonusNT, xpEarned: job.lastXpEarned, perfectDock: job.lastPerfectDock,
        elapsed: job.elapsed, zoneTimer: job.zoneTimer, deliveriesCompleted: job.deliveriesCompleted,
        targetId: this.targetDepotFor(job).id,
      },
      depots: world.depots.map((d) => ({ id: d.id, zh: d.nameZh, corridor: d.corridor, x: d.zoneCenter.x, y: d.elevation, z: d.zoneCenter.z })),
      conesKnocked: world.cones.filter((c) => c.knocked).length,
      pad: this.padState ? {
        connected: this.padState.connected, id: this.padState.id, mapping: this.padState.mapping,
        steer: this.padState.steer, throttle: this.padState.throttle, brake: this.padState.brake,
      } : null,
      fps: Math.round(engine.getFps()),
      photoMode: this.photoMode,
      profile: JSON.parse(JSON.stringify(profile.data)),
      fuelLitres: this.fuelLitres,
      fuelPct: (this.fuelLitres / SIM_CONFIG.tankCapacityLitres) * 100,
      truckDamagePct: this.truckDamagePct,
      cargoDamagePct: this.cargoDamagePct,
      fatiguePct: this.fatiguePct,
      jobFinesNT: this.jobFinesNT,
      accruedPenaltyNT: this.jobs.accruedPenaltyNT(this.simSnapshotForJob()),
      speedLimitKmh: this.currentSpeedLimitKmh,
      lastFine: this.lastFineInfo,
      simConfig: SIM_CONFIG,
      servicePoints: world.servicePoints.map((s) => ({
        id: s.id, labelZh: s.labelZh, kind: s.kind, depotId: s.depotId ?? null,
        x: s.x, y: s.y, z: s.z, radiusM: s.radiusM, yaw: s.yaw,
        // Effective charged price (Phase-6 per-station base × Eco-Driving discount)
        fuelPriceNTperLitre: s.kind === "fuel" && s.fuelPriceNTperLitre
          ? Math.round(s.fuelPriceNTperLitre * (ecoFuelPriceNTperLitre(profile.data.career.skills) / SIM_CONFIG.fuelPriceNTperLitre) * 10) / 10
          : ecoFuelPriceNTperLitre(profile.data.career.skills),
      })),
      speedCameras: world.speedCameras.map((c) => ({
        id: c.id, labelZh: c.labelZh, edgeId: c.edgeId, edgeS: c.edgeS,
        x: c.x, y: c.y, z: c.z, limitKmh: c.limitKmh, radiusM: c.radiusM,
      })),
      meshes: scene.meshes.length,
      totalMeshes: scene.meshes.length,
      activeMeshes: scene.getActiveMeshes().length,
      materials: scene.materials.length,
      drawCalls: this.lastDrawCalls,
      heroRigDrawCalls: truck.getHeroRigDrawCallCount(),
      shadowCasters: renderPipeline.shadowManager.activeCasterCount,
      shadows: renderPipeline.getShadowDiagnostics(),
      timeOfDayHours: +renderPipeline.getTimeOfDay().toFixed(2),
      timeScale: renderPipeline.getTimeScale(),
      weather: this.weatherRain.getStats(),
      weatherState: renderPipeline.getWeatherState(),
      surfaceWetness: +renderPipeline.getWetness().toFixed(3),
      fogDensity: +scene.fogDensity.toFixed(6),
      cabSuspension: truck.physics.getCabSuspensionTelemetry(),
      cabInertia: cameraRig.getCabInertiaState(),
      headlights: truck.getHeadlightTelemetry(),
      wheelRender: truck.getWheelRenderState(),
      wiperTelemetry: truck.getWiperTelemetry(),
      cabSuspensionIntensity: truck.physics.getCabSuspensionIntensity(),
      foliage: world.getFoliageStats(),
      glbLoadedCount: assetManager.glbLoadedCount,
      glbInstanceCount: assetManager.glbInstanceCount,
      quality: QUALITY,
      environment: USE_ENV,
      trailerVariant: truck.getTrailerVariant(),
      wiperMode: truck.wiperMode,
      cabSeat: cameraRig.getCabSeat(),
      seatAdjustOpen: this.seatAdjustOpen,
      cockpit: {
        clusterUpdates: truck.cockpitDisplays.clusterUpdates,
        gpsUpdates: truck.cockpitDisplays.gpsUpdates,
      },
      mirrors: this.deps.mirrorSystem.getTelemetry(),
      audio: this.deps.audio.getTelemetry ? this.deps.audio.getTelemetry() : null,
      phase6: this.getPhase6Debug(),
      phase7: {
        compass: this.deps.hud.getCompassInfo(),
        bayTrigger: world.getActiveBayTriggerState(),
        tutorialText: this.tutorialText,
        launchpad: !this.started,
        contractCargo: this.deps.truck.getContractCargoState(),
        modelVisuals: this.deps.truck.getModelVisualState(),
        clockPhase: atmospherePhaseName(renderPipeline.getTimeOfDay()),
        poi: world.poiSystem.getState(),
        speedWarnings: world.poiSystem.speedWarnings.map((w) => ({ ...w })),
        avgSpeedZone: {
          active: this.avgZoneActive !== null,
          avgKmh: +this.avgZoneLastAvgKmh.toFixed(1),
          remainingM: Math.round(this.avgZoneRemainingM),
          zones: world.poiSystem.avgSpeedZones.map((z) => ({ ...z })),
        },
        citation: this.deps.hud.getCitationInfo(),
        cameraFlashCount: this.deps.hud.cameraFlashCount,
        landmarks: { ...world.chunkStreamer.landmarkTriCounts },
        refuelActive: this.holdKind === "fuel",
        depots: Array.from(world.chunkStreamer.depotDebug.entries()).map(([id, v]) => ({ id, ...v })),
        townStats: { ...world.chunkStreamer.getTownStats(), garageLotDepots: world.chunkStreamer.getGarageLotDepots() },
        phase9: {
          chunk: world.chunkStreamer.getPhase9Stats(),
          poi: world.poiSystem.getState(),
          foliageSnap: world.chunkStreamer.getFoliageSnapStats(),
          terrainSplatMaterial: world.chunkStreamer.getTerrainMaterialName(),
        },
        paving: world.chunkStreamer.getPavingStats(),
        signAtlas: SignAtlas.forScene(scene).getStats(),
        speedLimitKmh: this.currentSpeedLimitKmh,
        fuelStations: Array.from(world.chunkStreamer.fuelDebug.entries()).map(([id, v]) => ({ id, ...v })),
      },
      phase12: world.getPhase12Stats(),
      phase13: (() => {
        const base = world.getPhase13Stats(this.deps.mirrorSystem.getTelemetry()) as Record<string, unknown>;
        const atmo = renderPipeline.getAtmosphere();
        const skyMat = renderPipeline.skyRig?.material.albedoColor;
        return {
          ...base,
          wheelSpray: this.wheelSpray.getStats(),
          tunnelSky: {
            skyDayFactor: +atmo.dayFactor.toFixed(3),
            tunnelFactor: +renderPipeline.getTunnelFactor().toFixed(3),
            exposure: +(renderPipeline.defaultPipeline?.imageProcessing.exposure ?? 1).toFixed(3),
            skyAlbedoLuma: skyMat ? +(skyMat.r * 0.299 + skyMat.g * 0.587 + skyMat.b * 0.114).toFixed(3) : 0,
            horizonLuma: +(atmo.horizonColor.r * 0.299 + atmo.horizonColor.g * 0.587 + atmo.horizonColor.b * 0.114).toFixed(3),
            cliffDaylightLift: +(0.105 + 0.42 * atmo.dayFactor).toFixed(3),
            daylightCliffFill: true,
          },
        };
      })(),
      phase14: {
        ...(world.getPhase14Stats() as Record<string, unknown>),
        career: (() => {
          const p6 = profile.data.phase6;
          const trend7 = getFleetTrend7Days(p6);
          const led = simulateFleetDayLedger(p6, p6.fleetLedgerDay);
          const cargoCons = this.jobs.market.filter((c) => c.cargoMarket);
          return {
            driverSpecialties: DRIVER_SPECIALTIES.length,
            specialtyIds: DRIVER_SPECIALTIES.map((s) => s.id),
            specialtyPerksUnique: new Set(DRIVER_SPECIALTIES.map((s) => s.perkZh)).size === DRIVER_SPECIALTIES.length,
            driverSpecialtyRanks: p6.hiredDrivers.map((d) => ({ id: d.id, primarySpecialty: d.primarySpecialty, ranks: getDriverSpecialties(d) })),
            ownedTrailers: p6.ownedTrailers.map((t) => ({ ...t })),
            ownedTrailerCount: p6.ownedTrailers.length,
            ownedTrailerIds: p6.ownedTrailers.map((t) => t.id),
            ownedTrailerLiveries: TRAILER_LIVERIES.length,
            liveryIds: TRAILER_LIVERIES.map((l) => l.id),
            trendDays: trend7.length,
            trendHistory: trend7.filter((d) => d.source === "history").length,
            trendLatest: trend7[trend7.length - 1] ?? null,
            trendTotals: {
              grossNT: trend7.reduce((s, d) => s + d.grossNT, 0),
              fuelNT: trend7.reduce((s, d) => s + d.fuelNT, 0),
              netNT: trend7.reduce((s, d) => s + d.netNT, 0),
            },
            cargoMarketContractCount: cargoCons.length,
            cargoMarketContractIds: cargoCons.map((c) => c.id),
            cargoMarketOwnedUnlockCount: cargoCons.filter((c) => c.requiredOwnedTrailerId && p6.ownedTrailers.some((t) => t.id === c.requiredOwnedTrailerId)).length,
            specialtyBoostNT: led.totals.specialtyBoostNT,
            fleetHistoryLength: p6.fleetHistory.length,
          };
        })(),
        audioPhysics: (() => {
          const a = (this.deps.audio.getTelemetry ? this.deps.audio.getTelemetry() : null) as {
            initialized?: boolean; samplesLoaded?: number; samplesTotal?: number;
            dieselMix?: { idle: number; mid: number; load: number };
            retarderWhine?: { active: boolean; stage: number; mainGain: number; hiGain: number; loGain: number; rate: number };
            sampledLayersUsed?: string[]; pureOscillatorFatigue?: boolean;
            turboSampleActive?: boolean; airBrakeSampleActive?: boolean; indicatorRelaySampleActive?: boolean;
          } | null;
          return {
            audioInitialized: Boolean(a?.initialized),
            samplesLoaded: a?.samplesLoaded ?? 0,
            samplesTotal: a?.samplesTotal ?? 0,
            dieselMix: a?.dieselMix ?? null,
            retarderWhine: a?.retarderWhine ?? null,
            sampledLayersUsed: a?.sampledLayersUsed ?? [],
            pureOscillatorFatigue: a?.pureOscillatorFatigue ?? false,
            turboSampleActive: a?.turboSampleActive ?? false,
            airBrakeSampleActive: a?.airBrakeSampleActive ?? false,
            indicatorRelaySampleActive: a?.indicatorRelaySampleActive ?? false,
            understeerFactor: tele.understeerFactor,
            tandemScrub: tele.tandemScrub,
            tandemScrubResistanceN: tele.tandemScrubResistanceN,
            tandemScrubActive: tele.tandemScrubActive,
            cabRollDamping: tele.cabRollDamping,
          };
        })(),
        specs: {
          shadow: P14_SHADOW_SPEC,
          rain: P14_RAIN_SPEC,
          ocean: P14_OCEAN_SPEC,
          paddy: P14_PADDY_SPEC,
          wet: P14_WET_SPEC,
          reclaim: P14_RECLAIM_SPEC,
          urban: P14_URBAN_SPEC,
          audioPhysics: P14_AUDIO_PHYSICS_SPEC,
          career: P14_CAREER_SPEC,
        },
      },
      craft: this.deps.truck.getCraftTelemetry(),
      phase11: {
        chunk: world.chunkStreamer.getPhase11Stats(),
        garages: world.chunkStreamer.getGarageOverlayState(),
        garageSpec: getHeavyGarageClearance(),
        vehicleArchetypes: P11_VEHICLE_ARCHETYPES.map((a) => ({ id: a.id, nameZh: a.nameZh, nameEn: a.nameEn, atlasKey: a.atlasKey })),
        garageBayOffsets: [...garageBayOffsets()],
        fourWayHubs: world.map.fourWayHubs.map((h) => ({
          ...h,
          kind: world.graph.getNode(h.nodeId)?.kind ?? "",
          connectedEdges: world.graph.getConnectedEdges(h.nodeId).length,
          crossEdgeLengthM: Math.round(world.graph.getEdge(h.crossEdgeId)?.length ?? 0),
        })),
      },
      careerOpen: this.careerOpen,
      performance: this.getPerformanceSettings(),
      modalMaskActive: this.deps.hud.root.classList.contains("modals-open"),
    };
  }

  // ---------------------------------------------------------------- internals

  private wireHudCallbacks(): void {
    const { hud, profile, audio } = this.deps;
    hud.handlers = {
      onVolume: (v) => {
        const clamped = clamp(v, 0, 1);
        profile.data.settings.volume = clamped;
        audio.setVolume(clamped);
        profile.save();
      },
      onMuted: (m) => {
        profile.data.settings.muted = m;
        audio.setMuted(m);
        profile.save();
        hud.refreshSettings(profile.data);
      },
      onDefaultCamera: (m) => {
        profile.data.settings.defaultCamera = m === "cab" ? "cab" : "chase";
        profile.save();
        this.applyCameraMode(m);
      },
      onLowfx: (v) => {
        profile.data.settings.lowfx = v;
        profile.data.settings.quality = v ? "low" : (profile.data.settings.quality === "low" ? "medium" : profile.data.settings.quality);
        profile.save();
        this.updateLowfxNote();
        hud.refreshSettings(profile.data);
      },
      onQuality: (q: Quality) => {
        profile.data.settings.quality = q;
        profile.data.settings.lowfx = q === "low";
        profile.save();
        this.updateLowfxNote();
        hud.refreshSettings(profile.data);
        hud.toast(`🖼 畫質設為 ${qualityLabel(q)} — 重新整理後套用 (reload to apply)`);
      },
      onShowFps: (v) => {
        profile.data.settings.showFps = v;
        profile.save();
        if (!v) hud.setFps(null);
      },
      onRenderScale: (v) => { this.setRenderScale(v); },
      onMirrorResolution: (v) => { this.setMirrorResolution(v); },
      onMirrorDistance: (v) => { this.setMirrorDistance(v); },
      onShadowDistance: (v) => { this.setShadowDistance(v); },
      onTrafficDensity: (v) => { this.setTrafficDensity(v); },
      onSpeedLimiter: (on) => {
        this.setSpeedLimiter(on);
        hud.toast(on ? "🚛 已啟用 90 km/h 商業速限 Speed limiter ON" : "🚛 已停用 90 km/h 速限 Speed limiter OFF（自然風阻/滾阻限速）");
      },
      onCabSuspension: (v) => { this.setCabSuspension(v); },
      onHeadlightMode: (mode) => {
        const m = this.setHeadlightMode(mode);
        this.deps.hud.toast(m === "high" ? "💡 遠光燈 High-Beam" : "💡 近光燈 Low-Beam");
      },
      onWiperMode: (mode) => { this.setWiperMode(mode); },
      onWeatherState: (id) => { this.setWeatherState(id, false, true); },
      onWeatherAutoCycle: (enabled) => { this.setWeatherAutoCycle(enabled); },
      onTransmissionMode: (m) => {
        this.setTransmissionMode(m, true);
      },
      onGamepadDeadzone: (v) => {
        const clamped = clamp(v, 0.06, 0.25);
        profile.data.settings.gamepadDeadzone = clamped;
        this.deps.pad.setTuning(clamped, profile.data.settings.steeringNonLinearity);
        profile.save();
      },
      onSteeringNonLinearity: (v) => {
        const clamped = clamp(v, 1.0, 2.5);
        profile.data.settings.steeringNonLinearity = clamped;
        this.deps.pad.setTuning(profile.data.settings.gamepadDeadzone, clamped);
        profile.save();
      },
      onSteeringFollowLook: (v) => {
        profile.data.settings.steeringFollowLook = v;
        this.deps.cameraRig.setSteeringFollowLook(v);
        profile.save();
      },
      onCabSeat: (seat) => this.setCabSeat(seat),
      onResetCabSeat: () => this.resetCabSeat(),
      onTrailerVariant: (variant) => this.setTrailerVariant(variant, true),
      onCycleHudMirrors: () => this.cycleHudMirrors(),
      onToggleSeatAdjust: (open) => this.toggleSeatAdjust(open),
      onResetProfile: () => this.doResetProfile(),
      onPhoto: () => this.togglePhotoMode(),
      onSnapshot: () => this.snapshotPng(),
      onCaptureStart: () => { /* capture state lives in Hud */ },
      onRoutePreference: (pref) => this.setRoutePreference(pref),
      onToggleWorldMap: (open) => this.toggleWorldMap(open),
      onOpenFreightMarket: (originId) => this.toggleFreightMarket(true, originId),
      onOpenGarage: () => this.toggleGarage(true),
      onOpenCareer: () => this.toggleCareer(true),
      onOpenPause: () => { if (!this.started) this.startGame(); this.setPaused(true); },
    };
    hud.freightMarket.setCallbacks({
      onAcceptContract: (id) => this.acceptFreightContract(id),
      onRefreshMarket: () => {
        const list = this.jobs.refreshMarket();
        hud.freightMarket.setContracts(list, this.jobs.getState().contractId, profile.data.career.level, this.buildMarketContext());
        const openCount = list.filter((c) => !c.lockedTeaser).length;
        hud.toast(`🔄 貨運市場已刷新（共 ${openCount} 筆可承接・${list.length - openCount} 筆高階鎖定）`);
      },
      onClose: () => this.toggleFreightMarket(false),
    });
    hud.garageModal.setCallbacks({
      onSelectEngine: (id) => this.purchaseOrEquipEngine(id),
      onSelectGearbox: (id) => this.purchaseOrEquipGearbox(id),
      onSelectPaint: (id) => this.purchaseOrEquipPaint(id),
      onToggleAccessory: (id) => this.purchaseOrToggleAccessory(id),
      onUpgradeSkill: (id) => this.upgradeDriverSkill(id),
      onClose: () => this.toggleGarage(false),
    });
    hud.dockingModal.setCallbacks({
      onChooseTier: (tier) => this.chooseDockingTier(tier),
      onDismiss: () => this.dismissDockingChoice(),
    });
    hud.citationModal.setCallbacks({
      onAcknowledge: () => this.acknowledgeCitation(),
    });
    hud.careerModal.setCallbacks({
      onTakeLoan: (amt) => this.takeLoanNT(amt),
      onRepayLoan: (amt) => this.repayLoanNT(amt),
      onBuyTruck: (id) => this.buyTruckModelById(id),
      onBuyGarage: (depotId) => this.buyGarageAtDepot(depotId),
      onHireDriver: (id) => this.hireDriverById(id),
      onFireDriver: (id) => this.fireDriver(id),
      onUpgradeGarage: (depotId) => this.upgradeGarageSlot(depotId),
      onSelectEngine: (id) => this.purchaseOrEquipEngine(id),
      onSelectGearbox: (id) => this.purchaseOrEquipGearbox(id),
      onSelectPaint: (id) => this.purchaseOrEquipPaint(id),
      onToggleAccessory: (id) => this.purchaseOrToggleAccessory(id),
      onSelectChassis: (id) => { this.setChassisConfig(id); return true; },
      onSelectOrnament: (id) => { this.setCabOrnament(id); return true; },
      onSetCompanyName: (name) => this.setCompanyName(name),
      onAssignDriverSlot: (driverId, garageId, slotIndex) => this.assignDriverToBay(driverId, garageId, slotIndex),
      onAssignDriverTruck: (driverId, modelId) => this.assignDriverTruckModel(driverId, modelId),
      onToggleDriverActive: (driverId, active) => this.toggleDriverActive(driverId, active),
      onTrainDriverSpecialty: (driverId, specialtyId) => this.trainDriverSpecialty(driverId, specialtyId),
      onBuyOwnedTrailer: (id) => this.buyOwnedTrailer(id),
      onSetOwnedTrailerLivery: (id, liveryId) => this.setOwnedTrailerLivery(id, liveryId),
      onCreateSlot: (name) => {
        // Switching careers live would leak the old session's cached
        // vehicle/money state into the new slot on the next autosave, so
        // persist the switch and reload (the slot index is already saved).
        const id = profile.createSlot(name);
        hud.toast(`💾 已建立新存檔槽「${profile.activeSlotName}」— 重新整理中… (reloading as new career)`);
        window.setTimeout(() => location.reload(), 650);
        return id;
      },
      onLoadSlot: (id) => {
        const ok = profile.loadSlot(id);
        if (ok) {
          hud.toast("💾 存檔槽已切換 — 重新整理中… (reloading career)");
          window.setTimeout(() => location.reload(), 650);
        } else hud.toast("💾 存檔槽不存在", "warn");
        return ok;
      },
      onDeleteSlot: (id) => {
        if (id === profile.activeSlotId) {
          hud.toast("🔒 目前作用中的生涯存檔受保護，無法刪除 — Active profile cannot be deleted", "warn");
          return false;
        }
        const ok = profile.deleteSlot(id);
        if (ok) {
          hud.toast("💾 存檔槽已刪除", "good");
          hud.refreshSettings(profile.data);
        } else {
          hud.toast("💾 無法刪除（至少保留一個存檔槽）", "warn");
        }
        return ok;
      },
      onExport: () => profile.exportJSON(),
      onImport: (json) => {
        const check = validateProfileJson(json);
        if (!check.ok) {
          hud.toast(`💾 匯入失敗：${check.error ?? "JSON 格式無效"}`, "warn");
          return false;
        }
        const ok = profile.importJSON(json);
        if (ok) {
          hud.toast("💾 存檔匯入完成 — 重新整理中套用 (reloading)", "good");
          window.setTimeout(() => location.reload(), 650);
        } else hud.toast("💾 匯入失敗：JSON 格式無效", "warn");
        return ok;
      },
      onClose: () => this.toggleCareer(false),
    });
    hud.refreshSettings(profile.data);
    this.updateLowfxNote();

    hud.onStart = () => this.startGame();
    hud.onNextJob = () => {
      if (this.jobs.getState().phase === "summary") {
        hud.hideSummary();
        this.jobs.acceptNextJob();
        this.cargoDamagePct = 0;
        this.jobFinesNT = 0;
        this.trailerVariantOverride = null;
        this.syncTrailerVariantFromJob();
        this.recomputeActiveRoute(true);
        const j = this.jobs.getState();
        hud.toast(`新工作：${j.cargoZh} ${j.from.nameZh} → ${j.to.nameZh}`);
      }
    };
  }

  private updateLowfxNote(): void {
    const boot = QUALITY;
    const sel = this.deps.profile.data.settings.quality;
    this.deps.hud.setLowfxNote(sel !== boot
      ? `⚠ 畫質變更將在重新整理後套用（目前 ${qualityLabel(boot)} → 下次 ${qualityLabel(sel)}）— takes effect on reload`
      : `目前畫質 Preset: ${qualityLabel(boot)}${boot === "low" ? " (old lowfx path)" : boot === "high" ? " (PBR + HDR IBL + 2-cascade 2048 CSM + SSAO)" : " (PBR + HDR IBL + 2-cascade CSM)"}.`);
  }

  private handlePadEdgeActions(): void {
    const ps = this.padState;
    if (!ps) return;
    if (ps.interact) {
      if (this.deps.hud.citationModal.open) this.acknowledgeCitation();
      else this.handleInteractTap();
    }
    if (ps.camera && this.started) this.toggleCameraMode();
    if (ps.blinkerLeft && this.started) this.toggleBlinker("left");
    if (ps.blinkerRight && this.started) this.toggleBlinker("right");
    if (ps.retarderCycle && this.started) this.cycleRetarder();
    if (ps.lookCenter && this.started) this.centerLook();
    if (ps.dpadUp && this.started) {
      if (this.deps.truck.physics.drivetrain.cruiseEnabled) this.adjustCruise(5);
      else if (this.deps.truck.physics.drivetrain.mode === "sequential") this.shiftUp();
    }
    if (ps.dpadDown && this.started) {
      if (this.deps.truck.physics.drivetrain.cruiseEnabled) this.adjustCruise(-5);
      else if (this.deps.truck.physics.drivetrain.mode === "sequential") this.shiftDown();
    }
    // Phase 10 gamepad chord parity (LB+RB wiper, L3+R3 beam, D-pad L+R weather, Up+Down cab suspension)
    if (ps.wiperCycle && this.started) this.cycleWiperModes4();
    if (ps.headlightMode && this.started) this.toggleHeadlightMode();
    if (ps.weatherCycle && this.started) this.cycleWeatherState();
    if (ps.cabSuspensionCycle && this.started) this.cycleCabSuspensionPreset();
    if (ps.pause && this.started && this.jobs.getState().phase !== "summary") {
      if (this.photoMode) this.togglePhotoMode(false);
      else if (this.worldMapOpen) this.toggleWorldMap(false);
      else this.setPaused(!this.paused);
    }
    if (ps.reset && this.started) this.resetTruckToRoad();
  }

  private interactHeldNow(): boolean {
    const { keys } = this.deps;
    return keys.has(this.binds().interact) || keys.has("Enter") || Boolean(this.padState?.interactHeld);
  }

  private gatherInput(): DriveInput {
    if (this.autopilot) return this.autopilotInput();
    const b = this.binds();
    const { keys, hud } = this.deps;
    const t = hud.touch;
    const left = keys.has(b.steerLeft) || keys.has("ArrowLeft") || t.left;
    const right = keys.has(b.steerRight) || keys.has("ArrowRight") || t.right;
    const kbSteer = (left ? 1 : 0) + (right ? -1 : 0);
    const kbThrottle = (keys.has(b.throttle) || keys.has("ArrowUp") || t.up) ? 1 : 0;
    const kbBrake = (keys.has(b.brake) || keys.has("ArrowDown") || t.down) ? 1 : 0;
    const ps = this.padState;
    const padSteer = ps?.steer ?? 0;
    const useKbSteer = kbSteer !== 0 || Math.abs(padSteer) < 0.001;
    return {
      throttle: Math.max(kbThrottle, ps?.throttle ?? 0),
      brake: Math.max(kbBrake, ps?.brake ?? 0),
      steer: kbSteer !== 0 ? kbSteer : padSteer,
      handbrake: this.parkingBrakeLatched || t.handbrake || (ps?.handbrake ?? false),
      steerIsDigital: useKbSteer,
    };
  }

  /**
   * Multi-edge RoadGraph A* pure-pursuit autopilot:
   * Follows `activeRoute.polyline` in the right-hand lane across corridors, junctions,
   * 3–8% mountain climbs, bridges, and `玉長隧道`, slowing for sharp bends & speed cameras,
   * and smoothly turning into the destination depot driveway!
   */
  private autopilotInput(): DriveInput {
    const zero: DriveInput = { throttle: 0, brake: 1, steer: 0, handbrake: false };
    const job = this.jobs.getState();
    if (!this.started || this.paused || job.phase === "summary") return zero;
    const { truck } = this.deps;
    const target = job.phase === "toPickup" || job.phase === "loading" ? job.from : job.to;

    const dxZ = target.zoneCenter.x - truck.x;
    const dzZ = target.zoneCenter.z - truck.z;
    const distZone = Math.hypot(dxZ, dzZ);

    // Arrived in loading/unloading zone: stop cleanly!
    if (distZone < 9.5 && Math.abs(truck.speed) < 1.5) {
      return { throttle: 0, brake: 1, steer: 0, handbrake: true };
    }

    let tx: number;
    let tz: number;
    let desiredSpeed: number;

    const route = this.activeRoute;
    if (distZone < 62 || !route || !route.found || route.polyline.length < 2) {
      // Smooth depot driveway turn-in & deceleration
      tx = target.zoneCenter.x;
      tz = target.zoneCenter.z;
      desiredSpeed = clamp((distZone - 4.5) * 0.22, 1.8, 9.5);
    } else {
      this.updateRouteProgress();
      const poly = route.polyline;
      const curPt = poly[this.routeCursor];
      const lookDist = clamp(13 + Math.abs(truck.speed) * 0.65, 13, 22);
      const targetDist = curPt.distAlongRouteM + lookDist;

      let lookIdx = this.routeCursor;
      while (lookIdx < poly.length - 1 && poly[lookIdx].distAlongRouteM < targetDist) {
        lookIdx++;
      }
      const lookPt = poly[lookIdx];
      tx = lookPt.x;
      tz = lookPt.z;

      // Scan ahead ~70 m for sharp curves or junction turns to slow safely
      let maxBend = 0;
      let minLimitKmh = lookPt.speedLimitKmh;
      const scanEnd = curPt.distAlongRouteM + 85;
      for (let i = lookIdx; i < poly.length && poly[i].distAlongRouteM <= scanEnd; i++) {
        const dyaw = Math.abs(wrapAngle(poly[i].yaw - curPt.yaw));
        if (dyaw > maxBend) maxBend = dyaw;
        if (poly[i].speedLimitKmh < minLimitKmh) minLimitKmh = poly[i].speedLimitKmh;
      }

      // Respect speed limits (staying 4 km/h below camera limit so zero speeding fines!)
      const limitMps = Math.max(9, (minLimitKmh - 4) / 3.6);
      const bendCap = maxBend > 0.9 ? 9.2 : maxBend > 0.45 ? 12.2 : maxBend > 0.22 ? 15.5 : 20.0;
      desiredSpeed = Math.min(limitMps, bendCap);
    }

    const desiredYaw = Math.atan2(tx - truck.x, tz - truck.z);
    const diff = wrapAngle(desiredYaw - truck.yaw);
    const steer = clamp(-diff / 0.44, -1, 1);

    // Ease off throttle in tight turns
    if (Math.abs(diff) > 0.55) desiredSpeed = Math.min(desiredSpeed, 8.5);
    // Target behind us (wrong-way start / U-turn): crawl so the rig pivots
    // tightly instead of swinging wide across lanes into guardrails/traffic.
    if (Math.abs(diff) > 1.9) desiredSpeed = Math.min(desiredSpeed, 3.2);

    // Adaptive forward headway: smoothly follow slower AI vehicles in OUR lane (ignoring opposite lane & outer slow-lane scooters!)
    const fwdX = Math.sin(truck.yaw);
    const fwdZ = Math.cos(truck.yaw);
    const rightX = Math.cos(truck.yaw);
    const rightZ = -Math.sin(truck.yaw);
    for (const v of this.deps.world.traffic) {
      const rx = v.pos.x - truck.x;
      const rz = v.pos.z - truck.z;
      const ahead = rx * fwdX + rz * fwdZ;
      if (ahead < 2 || ahead > 58) continue;
      const lat = Math.abs(rx * rightX + rz * rightZ);
      const laneThresh = v.vehicleClass === "scooter" ? 1.55 : 2.35;
      if (lat > laneThresh) continue;
      const sameDir = Math.cos(wrapAngle(v.yaw - truck.yaw)) > 0.45;
      const bumperGap = ahead - 3.9 - v.len * 0.5;
      if (sameDir) {
        const closingMps = Math.max(0, truck.speed - v.speed);
        const stopMargin = 10.5 + (closingMps * closingMps) / 8.0;
        if (bumperGap < 10.5) {
          desiredSpeed = 0;
        } else if (bumperGap < stopMargin) {
          desiredSpeed = Math.min(desiredSpeed, Math.max(0, v.speed * 0.35));
        } else if (bumperGap < 34) {
          desiredSpeed = Math.min(desiredSpeed, Math.max(0, v.speed * ((bumperGap - 9.5) / 24.5)));
        } else {
          desiredSpeed = Math.min(desiredSpeed, v.speed * 0.98);
        }
      } else if (bumperGap < 18 && lat < 1.85) {
        desiredSpeed = Math.min(desiredSpeed, 4.0);
      }
    }

    // Depot apron / yard pull-out gate (Phase 9):
    // Yield ONLY while the rig is still clearly off the carriageway (yard apron / gravel
    // shoulder), checking traffic approaching our merge point in the target-side lane.
    // Once on the asphalt, commit cleanly — the previous check gated on `latFromAiPath < 4.5`
    // and could brake to a stop in the live lane in front of an approaching AI vehicle.
    let nearDepotYard = false;
    for (const d of this.deps.world.depots) {
      if (Math.hypot(d.zoneCenter.x - truck.x, d.zoneCenter.z - truck.z) < 75) { nearDepotYard = true; break; }
    }
    if (nearDepotYard && distZone > 14) {
      const rqYard = this.deps.world.queryRoadGraph(truck.x, truck.z);
      if (rqYard && rqYard.distance > rqYard.asphaltHalfWidth + 0.85) {
        const laneSide = Math.sign(rqYard.lateralOffset) || 1;
        const mergeX = rqYard.point.x, mergeZ = rqYard.point.z;
        for (const v of this.deps.world.traffic) {
          if (v.speed < 0.8) continue;
          const vfX = Math.sin(v.yaw);
          const vfZ = Math.cos(v.yaw);
          const dToMerge = (mergeX - v.pos.x) * vfX + (mergeZ - v.pos.z) * vfZ;
          if (dToMerge < -5 || dToMerge > 58) continue;
          const vq = this.deps.world.queryRoadGraph(v.pos.x, v.pos.z);
          if (vq && vq.edge.id === rqYard.edge.id && Math.sign(vq.lateralOffset || 0) !== laneSide) continue;
          const arrivalSec = Math.max(0, dToMerge) / Math.max(v.speed, 0.5);
          if (arrivalSec < 2.4) { desiredSpeed = 0; break; }
        }
      }
    }

    // Obey active signalized red/amber traffic lights cleanly during autopilot!
    const rqAp = this.deps.world.queryRoadGraph(truck.x, truck.z);
    if (rqAp && distZone > 24) {
      const fwdEdgeDot = fwdX * rqAp.tangent.x + fwdZ * rqAp.tangent.z;
      const apDir: 1 | -1 = fwdEdgeDot >= 0 ? 1 : -1;
      const sig = this.deps.world.trafficLights.controller.getApproachForEdgeTravel(rqAp.edge, apDir);
      if (sig && (sig.aspect === "red" || sig.aspect === "amber")) {
        const distToBar = (sig.approach.stopBarS - rqAp.s) * apDir - 4.5;
        if (distToBar > 0.5 && distToBar < 46) {
          desiredSpeed = distToBar < 6.5 ? 0 : Math.min(desiredSpeed, (distToBar - 4.5) * 0.38);
        }
      }
    }

    let throttle = 0;
    let brake = 0;
    let handbrake = false;
    if (desiredSpeed <= 0.1 && truck.speed < 0.8) {
      handbrake = true;
    } else if (truck.speed < desiredSpeed - 0.35) {
      throttle = 1;
    } else if (truck.speed > desiredSpeed + 0.45) {
      brake = clamp((truck.speed - desiredSpeed) / 2.8, 0.35, 1);
    }
    if (distZone < 22 && truck.speed > 2.6) brake = 1;
    return { throttle, brake, steer, handbrake };
  }

  private syncVehicleToProfile(): void {
    const v = this.deps.profile.data.vehicle;
    v.fuelLitres = this.fuelLitres;
    v.truckDamagePct = this.truckDamagePct;
    v.fatiguePct = this.fatiguePct;
  }

  private setMoneyNT(v: number): void {
    this.deps.profile.data.money = Math.round(v);
    this.jobs.money = this.deps.profile.data.money;
  }

  private spendNT(amount: number): number {
    if (amount <= 0) return 0;
    this.cashCarrierNT += amount;
    const whole = Math.floor(this.cashCarrierNT + 1e-9);
    if (whole <= 0) return 0;
    this.cashCarrierNT -= whole;
    this.setMoneyNT(this.deps.profile.data.money - whole);
    return whole;
  }

  private applySimReset(): void {
    const v = this.deps.profile.data.vehicle;
    this.fuelLitres = v.fuelLitres;
    this.truckDamagePct = v.truckDamagePct;
    this.fatiguePct = v.fatiguePct;
    this.cargoDamagePct = 0; this.jobFinesNT = 0; this.cashCarrierNT = 0;
    this.restProgressSec = 0; this.holdKind = ""; this.holdCostNT = 0;
    this.lowFuelWarned = false; this.lastFineInfo = null;
    this.trapTracker.reset();
  }

  private isLoadedNow(): boolean {
    const p = this.jobs.getState().phase;
    return p === "toDeliver" || p === "docking";
  }

  private simSnapshotForJob() {
    return {
      cargoDamagePct: this.cargoDamagePct,
      fatiguePct: this.fatiguePct,
      jobFinesNT: this.jobFinesNT,
      quickJobReimbursedNT: this.quickJobSpentNT,
    };
  }

  private simStateValues() {
    return {
      fuelLitres: this.fuelLitres,
      truckDamagePct: this.truckDamagePct,
      cargoDamagePct: this.cargoDamagePct,
      fatiguePct: this.fatiguePct,
      jobFinesNT: this.jobFinesNT,
      accruedPenaltyNT: this.jobs.accruedPenaltyNT(this.simSnapshotForJob()),
      money: this.deps.profile.data.money,
    };
  }

  private currentServicePoint() {
    const { world, truck } = this.deps;
    let best: (typeof world.servicePoints)[number] | null = null;
    let bestD = Infinity;
    for (const sp of world.servicePoints) {
      const d = Math.hypot(sp.x - truck.x, sp.z - truck.z);
      if (d <= sp.radiusM && d < bestD) { best = sp; bestD = d; }
    }
    return best;
  }

  private serviceDesiredKind(sp: ReturnType<SimSession["currentServicePoint"]>): "" | "fuel" | "repair" | "rest" {
    if (!sp) return "";
    if (sp.kind === "rest") return this.fatiguePct > 0.05 ? "rest" : "";
    if (sp.kind === "fuel") return this.fuelLitres < SIM_CONFIG.tankCapacityLitres - 0.05 ? "fuel" : "";
    if (this.truckDamagePct > 0.05) return "repair";
    if (this.fuelLitres < SIM_CONFIG.tankCapacityLitres - 0.05) return "fuel";
    if (this.fatiguePct > 0.05) return "rest";
    return "";
  }

  serviceApplicableHere(): boolean {
    if (!this.started || Math.abs(this.deps.truck.speed) >= 0.6) return false;
    return this.serviceDesiredKind(this.currentServicePoint()) !== "";
  }

  private doTow(): void {
    const { world, truck, profile, hud, pad } = this.deps;
    let dep = world.depots[0]; let bd = Infinity;
    for (const d of world.depots) {
      const dd = Math.hypot(d.zoneCenter.x - truck.x, d.zoneCenter.z - truck.z);
      if (dd < bd) { bd = dd; dep = d; }
    }
    this.setMoneyNT(profile.data.money - SIM_CONFIG.towFeeNT);
    this.fuelLitres = SIM_CONFIG.towFuelLitres;
    this.lowFuelWarned = false; this.towTimerSec = 0;
    this.placeTruckAndRefresh(dep.zoneCenter.x, dep.zoneCenter.z, dep.yaw);
    this.syncVehicleToProfile();
    profile.save();
    hud.toast(`⛽ 沒油了！拖車費 NT$ ${SIM_CONFIG.towFeeNT.toLocaleString()} — 送往 ${dep.nameZh} 補給 ${SIM_CONFIG.towFuelLitres}L`, "warn");
    pad.rumble(300, 0.6, 0.5);
  }

  private endHold(saveIt = true): void {
    this.holdKind = ""; this.holdCostNT = 0; this.restProgressSec = 0;
    this.deps.audio.setFuelPump?.(false);
    if (saveIt) { this.syncVehicleToProfile(); this.deps.profile.save(); }
  }

  private stepServices(dt: number): void {
    const { truck, hud, profile } = this.deps;
    const sp = this.currentServicePoint();
    if (!sp || Math.abs(truck.speed) >= 0.6 || this.jobs.getState().phase === "summary") {
      if (this.holdKind !== "") this.endHold();
      return;
    }
    const desired = this.serviceDesiredKind(sp);
    const keyTxt = keyLabel(this.binds().interact);
    if (!desired) {
      // Depot service pads must never mask the job arrival / [E] Unload prompt.
      if (sp.kind === "depot") {
        this.servicePromptCurrent = "";
      } else {
        this.servicePromptCurrent = sp.kind === "rest"
          ? `😴 休息區 Rest area — 疲勞 ${Math.round(this.fatiguePct)}%（按住 ${keyTxt} 休息）`
          : `⛽ 加油站 Fuel station — 油已滿 (${Math.round(this.fuelLitres)}L)`;
      }
      if (this.holdKind !== "") this.endHold();
      return;
    }
    // Phase-6: per-station diesel prices (roadside stations vary ±12% around the NT$30 base,
    // then the Eco-Driving skill discount applies on top)
    const ecoPrice = ecoFuelPriceNTperLitre(profile.data.career.skills);
    const fuelPriceNow = sp.kind === "fuel" && sp.fuelPriceNTperLitre
      ? Math.max(1, Math.round(sp.fuelPriceNTperLitre * (ecoPrice / SIM_CONFIG.fuelPriceNTperLitre) * 10) / 10)
      : ecoPrice;
    this.lastFuelPriceNow = fuelPriceNow;
    this.lastFuelStationZh = sp.labelZh;
    this.servicePromptCurrent = desired === "fuel"
      ? `⛽ 按住 ${keyTxt} 加油 NT$${fuelPriceNow}/L（${Math.round(this.fuelLitres)}L）— Hold to refuel`
      : desired === "repair"
        ? `🔧 按住 ${keyTxt} 維修 NT$${SIM_CONFIG.repairPriceNTperPct}/%（車損 ${this.truckDamagePct.toFixed(1)}%）— Hold to repair`
        : `😴 按住 ${keyTxt} 休息 ${SIM_CONFIG.restDurationSec} 秒（疲勞 ${Math.round(this.fatiguePct)}%）— Hold to rest`;
    if (!this.interactHeldNow()) {
      if (desired === "rest" && this.restProgressSec > 0) {
        this.restProgressSec = Math.max(0, this.restProgressSec - dt * 2);
        this.serviceProgressCurrent = this.restProgressSec / SIM_CONFIG.restDurationSec;
      }
      if (this.holdKind !== "") this.endHold();
      return;
    }
    if (this.holdKind !== desired) {
      this.holdKind = desired; this.holdCostNT = 0;
      this.holdStartMissing = desired === "fuel" ? SIM_CONFIG.tankCapacityLitres - this.fuelLitres
        : desired === "repair" ? this.truckDamagePct : SIM_CONFIG.restDurationSec;
      if (desired !== "rest") this.restProgressSec = 0;
    }
    if (desired === "fuel") {
      let add = Math.min(SIM_CONFIG.refuelRateLitresPerSec * dt, SIM_CONFIG.tankCapacityLitres - this.fuelLitres);
      let cost = add * fuelPriceNow;
      const affordableNT = profile.data.money + this.cashCarrierNT;
      if (cost > affordableNT) { add = Math.max(0, affordableNT / fuelPriceNow); cost = add * fuelPriceNow; }
      if (add > 0.0001) {
        this.fuelLitres += add;
        const paid = this.spendNT(cost);
        this.holdCostNT += paid;
        if (this.jobs.getState().mode === "quick") this.quickJobSpentNT += paid;
      }
      this.serviceProgressCurrent = this.holdStartMissing > 0.01
        ? clamp((this.holdStartMissing - (SIM_CONFIG.tankCapacityLitres - this.fuelLitres)) / this.holdStartMissing, 0, 1) : 1;
      this.servicePromptCurrent = add > 0.0001
        ? `⛽ 加油中 Refuelling… ${Math.round(this.fuelLitres)}L（本段 -NT$ ${this.holdCostNT.toLocaleString()}）`
        : `⛽ 錢不足無法加油 Insufficient NT$ for fuel`;
      if (SIM_CONFIG.tankCapacityLitres - this.fuelLitres < 0.05) {
        hud.toast(`⛽ 加滿油 ${Math.round(this.fuelLitres)}L（-NT$ ${this.holdCostNT.toLocaleString()}）`, "good");
        this.endHold();
      }
    } else if (desired === "repair") {
      let fix = Math.min(SIM_CONFIG.repairRatePctPerSec * dt, this.truckDamagePct);
      let cost = fix * SIM_CONFIG.repairPriceNTperPct;
      const affordableNT = profile.data.money + this.cashCarrierNT;
      if (cost > affordableNT) { fix = Math.max(0, affordableNT / SIM_CONFIG.repairPriceNTperPct); cost = fix * SIM_CONFIG.repairPriceNTperPct; }
      if (fix > 0.0001) {
        this.truckDamagePct -= fix;
        const paid = this.spendNT(cost);
        this.holdCostNT += paid;
        if (this.jobs.getState().mode === "quick") this.quickJobSpentNT += paid;
      }
      this.serviceProgressCurrent = this.holdStartMissing > 0.01
        ? clamp((this.holdStartMissing - this.truckDamagePct) / this.holdStartMissing, 0, 1) : 1;
      this.servicePromptCurrent = fix > 0.0001
        ? `🔧 維修中 Repairing… 車損 ${this.truckDamagePct.toFixed(1)}%（本段 -NT$ ${this.holdCostNT.toLocaleString()}）`
        : `🔧 錢不足無法維修 Insufficient NT$ for repair`;
      if (this.truckDamagePct <= 0.05) {
        this.truckDamagePct = 0;
        hud.toast(`🔧 維修完成！車損歸零（-NT$ ${this.holdCostNT.toLocaleString()}）`, "good");
        this.endHold();
      }
    } else {
      this.restProgressSec += dt;
      this.serviceProgressCurrent = Math.min(1, this.restProgressSec / SIM_CONFIG.restDurationSec);
      this.servicePromptCurrent = `😴 休息中 Resting… ${Math.ceil(Math.max(0, SIM_CONFIG.restDurationSec - this.restProgressSec))}s`;
      if (this.restProgressSec >= SIM_CONFIG.restDurationSec) {
        this.fatiguePct = 0;
        hud.toast("😴 休息完畢！精神飽滿，已自動存檔 — Fatigue reset · auto-saved", "good");
        this.endHold(); // endHold syncs vehicle state + saves (Phase-6: auto-save at rest stops)
      }
    }
  }

  /**
   * Phase 7 guided onboarding (single persistent banner, never overlapping toasts):
   *  1) Cab / RTT mirrors / seat setup -> 2) bay approach & physical T coupling ->
   *  3) ETS2 multi-tier parking choice -> 4/5) docking / summary hand-off.
   */
  private updateTutorial(dt: number): void {
    const { truck, hud, profile, cameraRig, mirrorSystem } = this.deps;
    this.tutorialTimer += dt;
    const job = this.jobs.getState();
    const setStep = (n: number, text: string) => {
      this.tutorialStep = n;
      this.tutorialText = text;
      this.tutorialTimer = 0;
      hud.setTutorial(n, text);
    };
    if (this.tutorialStep === 99) return;
    if (this.tutorialStep === 0) {
      setStep(1, "教學 1/5 · 駕駛艙與後視鏡：按 1 進 3D 左駕駕駛艙、F2 開虛擬後視鏡、F4 調座椅與 FOV；完成後按 W 出發");
      return;
    }
    if (this.tutorialStep === 1) {
      const didSetup = cameraRig.getMode() === "cab" || mirrorSystem.getHudMode() !== "off";
      if (didSetup || Math.abs(truck.speed) > 1.5 || this.tutorialTimer > 12) {
        const coupledNeeded = job.phase === "toPickup" && job.requiresPhysicalCoupling;
        setStep(2, coupledNeeded
          ? "教學 2/5 · 車格接近與實體聯結：跟隨 GPS 開往出發站亮框車格；倒車對準拖車牽引銷按 T 連結（±0.4m・±5° 轉綠）"
          : "教學 2/5 · 車格接近：跟隨 GPS 沿台9線 / 台11線行駛，開往亮框車格（琥珀＝接近・綠色＝對正停穩）");
      }
      return;
    }
    const targetDep = job.phase === "toPickup" ? job.from : (job.finalDepot ?? job.to);
    const targetBay = job.activeDockBay ?? getDepotBays(targetDep).pickupBay;
    const bayDist = Math.hypot(targetBay.centerX - truck.x, targetBay.centerZ - truck.z);
    const nearTarget = bayDist < 85 || this.jobs.inZone(targetDep, truck.x, truck.z);
    if (this.tutorialStep === 2) {
      // Physical coupling callout when in a Freight Market pickup yard before coupling
      if (job.phase === "toPickup" && job.requiresPhysicalCoupling && !truck.coupled && bayDist < 26) {
        hud.setTutorial(2, "教學 2/5 · 實體聯結：倒車讓第五輪對準拖車牽引銷（≤1.35 m）並停穩，按 T 連結拖車");
        this.tutorialText = "教學 2/5 · 實體聯結：倒車對準拖車牽引銷按 T 連結";
        return;
      }
      if (nearTarget || job.phase === "toDeliver" || job.phase === "docking" || job.deliveryChoiceOpen) {
        setStep(3, "教學 3/5 · ETS2 三種停靠：停穩後按 E / 1 / 2 / 3 選擇 — [3] 跳過 0 XP · [2] 安全前進 +25 XP · [1] 專業倒車 +90 XP");
      }
      return;
    }
    if (this.tutorialStep === 3) {
      if (job.phase === "docking" || job.phase === "unloading" || job.deliveryChoiceOpen || job.dockingTier !== null || job.phase === "summary") {
        setStep(4, "教學 4/5 · 對準立體綠框（±0.4 m・±5°）並完全停穩，按 T 脫鉤交貨；按 6 探頭 / F2 後視鏡輔助倒車");
      }
      return;
    }
    if (this.tutorialStep === 4) {
      if (job.phase === "summary") {
        this.tutorialStep = 99;
        this.tutorialText = "";
        profile.data.phase6.tutorialDone = true;
        profile.save();
        hud.setTutorial(99, "");
        hud.toast("🎓 教學完成！按 Enter 接下一份工作，J 貨運市場、F5 車庫、7 生涯銀行", "good");
      }
      return;
    }
  }

  // ---- Phase-6: police pull-over, tolls, economy months, tutorial, achievements ----

  private stepPhase6(dt: number): void {
    const { world, truck, hud, pad, audio, profile } = this.deps;
    const poi = world.poiSystem;
    poi.update(this.simTimeSec);
    const speedKmh = Math.abs(truck.speed * 3.6);

    // Police pull-over: sustained speeding through a checkpoint zone
    if (this.policeStopTimerSec > 0) {
      this.policeStopTimerSec -= dt;
      if (this.policeStopTimerSec <= 0) {
        poi.setPoliceAlert(false);
        if (hud.citationModal.open) hud.citationModal.markAcknowledged();
        hud.toast("🚔 警察登記完成 — 可以繼續上路，注意限速！Drive safe", "good");
      }
    } else {
      for (const cp of poi.checkpoints) {
        const d2 = (truck.x - cp.x) ** 2 + (truck.z - cp.z) ** 2;
        const inside = d2 <= cp.radiusM * cp.radiusM;
        const over = inside && speedKmh > cp.limitKmh + 12;
        const acc = (this.policeOverSec.get(cp.id) ?? 0) + (over ? dt : -dt * 2);
        this.policeOverSec.set(cp.id, Math.max(0, acc));
        if (acc >= 1.2) {
          this.policeOverSec.set(cp.id, 0);
          const fineNT = fineForSpeed(cp.limitKmh, speedKmh);
          this.jobFinesNT += fineNT;
          this.lastFineInfo = { cameraId: `police_${cp.id}`, limitKmh: cp.limitKmh, speedKmh: Math.round(speedKmh), fineNT, simTimeSec: Math.round(this.simTimeSec * 10) / 10 };
          this.policeStopTimerSec = 6;
          poi.setPoliceAlert(true);
          hud.citationModal.setOpen(true, {
            checkpointZh: cp.labelZh,
            jurisdictionZh: cp.jurisdictionZh,
            limitKmh: cp.limitKmh,
            speedKmh,
            fineNT,
            issueTimeSec: this.simTimeSec,
            kind: "speeding",
          });
          hud.refreshModalMask();
          hud.toast(`🚔 警察攔查！超速（限速 ${cp.limitKmh} · 時速 ${Math.round(speedKmh)}）— 請靠邊停車受檢，罰款 NT$ ${fineNT.toLocaleString()}`, "warn");
          pad.rumble(300, 0.7, 0.6);
          audio.playSfx("fine");
          break;
        }
      }
    }

    // Toll gantries: drive-through charge on entry (re-arms after leaving the gate zone)
    for (const toll of poi.tolls) {
      const d2 = (truck.x - toll.x) ** 2 + (truck.z - toll.z) ** 2;
      const inside = d2 <= toll.radiusM * toll.radiusM;
      if (inside && !this.tollInside.has(toll.id)) {
        this.tollInside.add(toll.id);
        const paid = this.spendNT(toll.feeNT);
        hud.toast(`🛣 收費站 ${toll.labelZh} — ETC 自動扣款 NT$ ${paid.toLocaleString()}`, "info");
      } else if (!inside) {
        this.tollInside.delete(toll.id);
      }
    }

    // Contextual fatigue tip
    if (this.fatiguePct >= SIM_CONFIG.fatigueWarningPct && !this.fatigueTipShown) {
      this.fatigueTipShown = true;
      hud.toast("😴 疲勞警告！前往休息區或貨運站按住 E 休息 — Find a rest area and hold E to rest", "warn");
    }
    if (this.fatiguePct < 50) this.fatigueTipShown = false;

    void hud;

    // Economy calendar: 1 driving-day = 180 s real driving; 30 days = 1 month of costs
    this.economyDayAccumSec += dt;
    if (this.economyDayAccumSec >= 180) {
      this.economyDayAccumSec -= 180;
      this.advanceEconomyDay();
    }
  }

  private advanceEconomyDay(): void {
    const { profile, hud } = this.deps;
    const p6 = profile.data.phase6;
    // Phase 10: settle the itemized daily AI fleet dispatch ledger for the completed day.
    const ledger = simulateFleetDayLedger(p6, p6.fleetLedgerDay);
    // Phase 14 WP14.3: persist the settled day for the 7-day HQ trend chart.
    recordFleetHistoryDay(p6, ledger);
    const netNT = ledger.totals.netProfitNT;
    if (ledger.totals.assignedDrivers > 0) {
      this.setMoneyNT(profile.data.money + netNT);
      p6.fleetLifetime.grossNT += ledger.totals.grossIncomeNT;
      p6.fleetLifetime.fuelNT += ledger.totals.fuelCostNT;
      p6.fleetLifetime.wageNT += ledger.totals.driverWageNT;
      p6.fleetLifetime.maintNT += ledger.totals.maintenanceNT;
      p6.fleetLifetime.netNT += netNT;
      hud.toast(
        `🚛 第 ${p6.fleetLedgerDay + 1} 駕駛日車隊帳：收入 +NT$ ${ledger.totals.grossIncomeNT.toLocaleString()} · 油料 -NT$ ${ledger.totals.fuelCostNT.toLocaleString()} · 薪資 -NT$ ${ledger.totals.driverWageNT.toLocaleString()} · 保修 -NT$ ${ledger.totals.maintenanceNT.toLocaleString()} → 淨 ${netNT >= 0 ? "+" : ""}NT$ ${netNT.toLocaleString()}`,
        netNT >= 0 ? "good" : "warn",
      );
    }
    p6.fleetLedgerDay += 1;
    this.economyDayProgress += 1;
    p6.economyDayProgress = this.economyDayProgress;
    if (this.economyDayProgress >= 30) {
      this.economyDayProgress = 0;
      p6.economyDayProgress = 0;
      this.chargeMonth();
    } else {
      profile.save();
      if (this.careerOpen) hud.refreshSettings(profile.data);
    }
  }

  /** Charge one month: fixed insurance + depot fees + loan interest (daily fleet ledger handles wages/fuel/maint). */
  chargeMonth(): void {
    const { profile, hud } = this.deps;
    const p6 = profile.data.phase6;
    const bank = p6.bank;
    const costs = computeMonthlyCosts({
      ownedTrucks: p6.trucksOwned.length,
      ownedGarages: p6.ownedGarages.length,
      loanPrincipalNT: bank.loanPrincipalNT,
      driverWagesNT: 0,
    });
    const netNT = -costs.totalNT;
    this.setMoneyNT(profile.data.money + netNT);
    bank.totalInterestPaidNT += costs.loanInterestNT;
    bank.monthsElapsed += 1;
    p6.monthsCharged += 1;
    profile.save();
    hud.toast(
      `🏦 第 ${bank.monthsElapsed} 個月固定成本結算：保險 -NT$ ${costs.insuranceNT.toLocaleString()} · 車庫費 -NT$ ${costs.depotFeesNT.toLocaleString()} · 利息 -NT$ ${costs.loanInterestNT.toLocaleString()}（司機薪資/油料/保修已逐日入帳）`,
      netNT >= 0 ? "good" : "warn",
    );
    this.checkAchievements();
    if (this.careerOpen) hud.refreshSettings(profile.data);
  }

  /** Debug/QA hook: fast-forward the economy calendar by whole driving-days. */
  advanceEconomyDaysForDebug(n: number): void {
    const days = Math.max(0, Math.min(365, Math.floor(n)));
    for (let i = 0; i < days; i++) this.advanceEconomyDay();
  }

  checkAchievements(): string[] {
    const { profile, hud } = this.deps;
    const stats = computeRoadExploration(this.exploredEdgeSet, this.deps.world.graph.edges);
    const unlocked = new Set(profile.data.phase6.achievements);
    const fresh = newlyUnlockedAchievements({
      deliveries: profile.data.lifetime.deliveries,
      lifetimeEarningsNT: profile.data.lifetime.totalEarningsNT,
      moneyNT: profile.data.money,
      level: profile.data.career.level,
      exploredPercent: stats.exploredPercent,
      cleanDeliveries: profile.data.phase6.cleanDeliveries,
      multiLegTripsCompleted: profile.data.phase6.multiLegTripsCompleted,
      expressOnTimeDeliveries: profile.data.phase6.expressOnTimeDeliveries,
      ownedTrucks: profile.data.phase6.trucksOwned.length,
      totalDistanceKm: profile.data.lifetime.totalDistanceKm,
    }, unlocked);
    if (fresh.length > 0) {
      for (const id of fresh) {
        profile.data.phase6.achievements.push(id);
        const def = ACHIEVEMENTS.find((a) => a.id === id);
        hud.toast(`🏆 成就解鎖 Achievement：${def?.nameZh ?? id} — ${def?.nameEn ?? ""}`, "good");
      }
      profile.save();
    }
    return fresh;
  }

  // ---- Phase-6 career APIs (bank / trucks / garages / hired drivers) ----

  takeLoanNT(amountNT: number): boolean {
    const { profile, hud } = this.deps;
    const res = takeLoanP6(profile.data.phase6.bank, amountNT);
    if (!res.ok) { hud.toast(`🏦 貸款失敗：${res.reason === "credit_limit" ? "已達信用額度上限 NT$ 2,000,000" : "金額無效"}`, "warn"); return false; }
    this.setMoneyNT(profile.data.money + res.creditedNT);
    profile.save();
    hud.toast(`🏦 銀行貸款撥款 NT$ ${res.creditedNT.toLocaleString()}（未償本金 NT$ ${profile.data.phase6.bank.loanPrincipalNT.toLocaleString()} · 月息 1.5%）`, "good");
    hud.refreshSettings(profile.data);
    return true;
  }

  repayLoanNT(amountNT?: number): boolean {
    const { profile, hud } = this.deps;
    const res = repayLoanP6(profile.data.phase6.bank, profile.data.money, amountNT);
    if (res.paidNT <= 0) { hud.toast("🏦 無可償還的貸款或餘額不足", "warn"); return false; }
    this.setMoneyNT(res.moneyAfterNT);
    profile.save();
    hud.toast(`🏦 已償還貸款 NT$ ${res.paidNT.toLocaleString()}（剩餘本金 NT$ ${profile.data.phase6.bank.loanPrincipalNT.toLocaleString()}）`, "good");
    hud.refreshSettings(profile.data);
    return true;
  }

  buyTruckModelById(id: TruckModelId): boolean {
    const { profile, hud } = this.deps;
    const p6 = profile.data.phase6;
    const res = buyTruckModelP6(p6.trucksOwned, p6.currentTruckModel, profile.data.money, id, profile.data.lifetime.deliveries);
    if (!res.ok) {
      hud.toast(res.reason === "insufficient_funds"
        ? `🚛 資金不足：${getTruckModel(id).nameZh} 需 NT$ ${res.costNT.toLocaleString()}（含以舊換新抵 NT$ ${res.tradeInNT.toLocaleString()}）`
        : res.reason === "already_owned" ? "🚛 已擁有此車型 — 已切換為目前車輛" : "🚛 無效車型",
        "warn");
      if (res.reason === "already_owned") { p6.currentTruckModel = id; this.applyGarageToTruck(); profile.save(); }
      return false;
    }
    p6.currentTruckModel = res.modelId;
    this.setMoneyNT(res.moneyAfterNT);
    this.applyGarageToTruck();
    profile.save();
    hud.toast(`🚛 購入 ${getTruckModel(id).nameZh}！以舊換新抵 NT$ ${res.tradeInNT.toLocaleString()}，實付 NT$ ${res.costNT.toLocaleString()}`, "good");
    hud.refreshSettings(profile.data);
    this.checkAchievements();
    return true;
  }

  buyGarageAtDepot(depotId: string): boolean {
    const { profile, hud } = this.deps;
    const p6 = profile.data.phase6;
    const res = purchaseRegionalGarage(p6.ownedGarages, p6.garageSlots, profile.data.money, depotId);
    if (!res.ok) {
      if (res.reason === "already_owned") hud.toast("🏭 已在該據點擁有車庫", "warn");
      else if (res.reason === "invalid_location") hud.toast("🏭 僅開放花蓮港、玉里、富岡臺東三座區域車庫 — Regional garages only", "warn");
      else hud.toast(`🏭 資金不足：購置區域車庫需 NT$ ${res.costNT.toLocaleString()}（另有每月 NT$ 3,000 維護費）`, "warn");
      return false;
    }
    this.setMoneyNT(res.moneyAfterNT);
    profile.save();
    this.applyGarageToTruck();
    this.syncOwnedGaragesWorld();
    const def = getRegionalGarageDef(depotId);
    hud.toast(`🏭 已於 ${def?.nameZh ?? depotId} 購置區域車庫（1/3 車位）！3D 世界已更新自營招牌與暖色車位照明`, "good");
    hud.refreshSettings(profile.data);
    return true;
  }

  /** Phase 10: upgrade owned regional garage bay capacity 1→2→3. */
  upgradeGarageSlot(depotId: string): boolean {
    const { profile, hud } = this.deps;
    const p6 = profile.data.phase6;
    const res = upgradeRegionalGarage(p6.ownedGarages, p6.garageSlots, profile.data.money, depotId);
    if (!res.ok) {
      if (res.reason === "not_owned") hud.toast("🏭 尚未購置此區域車庫", "warn");
      else if (res.reason === "max_slots") hud.toast("🏭 此車庫已達 3 車位上限", "warn");
      else if (res.reason === "invalid_location") hud.toast("🏭 無效的車庫據點", "warn");
      else hud.toast(`🏭 資金不足：升級至 ${res.slotsBefore + 1} 車位需 NT$ ${res.costNT.toLocaleString()}`, "warn");
      return false;
    }
    this.setMoneyNT(res.moneyAfterNT);
    profile.save();
    this.syncOwnedGaragesWorld();
    const def = getRegionalGarageDef(depotId);
    const hd = this.deps.hud;
    hd.toast(`🏭 ${def?.nameZh ?? depotId} 車庫升級完成：${res.slotsBefore} → ${res.slotsAfter} 車位`, "good");
    hd.refreshSettings(profile.data);
    return true;
  }

  hireDriverById(id: string): boolean {
    const { profile, hud } = this.deps;
    const spec = HIRABLE_DRIVERS.find((d) => d.id === id);
    if (!spec) return false;
    const p6 = profile.data.phase6;
    if (p6.hiredDrivers.some((d) => d.id === id)) { hud.toast("🧑‍✈️ 該駕駛已聘用", "warn"); return false; }
    if (profile.data.money < spec.wagePerMonthNT) { hud.toast(`🧑‍✈️ 資金不足：需先付 NT$ ${spec.wagePerMonthNT.toLocaleString()} 首月薪資`, "warn"); return false; }
    p6.hiredDrivers.push({ ...spec });
    const assigned = autoAssignDriver(p6.ownedGarages, p6.garageSlots, p6.trucksOwned, p6.hiredDrivers, id);
    this.setMoneyNT(profile.data.money - spec.wagePerMonthNT);
    profile.save();
    const slotTxt = assigned?.garageId && typeof assigned.slotIndex === "number"
      ? `已自動指派 ${garageDisplayName(assigned.garageId)} 車位 ${assigned.slotIndex + 1} + ${assigned.truckModel ? getTruckModel(assigned.truckModel as TruckModelId).nameZh : "卡車"}`
      : "尚未指派車庫車位／卡車 — 請至司機與調度分頁指派";
    hud.toast(`🧑‍✈️ 已聘用 ${spec.nameZh}（技能 ${spec.skill} · 月薪 NT$ ${spec.wagePerMonthNT.toLocaleString()} · ${slotTxt}）`, "good");
    hud.refreshSettings(profile.data);
    return true;
  }

  fireDriver(id: string): boolean {
    const { profile, hud } = this.deps;
    const before = profile.data.phase6.hiredDrivers.length;
    profile.data.phase6.hiredDrivers = profile.data.phase6.hiredDrivers.filter((d) => d.id !== id);
    const done = profile.data.phase6.hiredDrivers.length < before;
    if (done) { profile.save(); hud.toast("🧑‍✈️ 已解除聘用 — Driver removed from dispatch", "info"); hud.refreshSettings(profile.data); }
    return done;
  }

  /** Phase 10: assign or unassign a hired driver to an owned garage bay slot. */
  assignDriverToBay(driverId: string, garageId: string, slotIndex: number): boolean {
    const { profile, hud } = this.deps;
    const p6 = profile.data.phase6;
    const driver = p6.hiredDrivers.find((d) => d.id === driverId);
    if (!driver) return false;
    if (!garageId || slotIndex < 0) {
      delete driver.garageId;
      delete driver.slotIndex;
      profile.save();
      hud.refreshSettings(profile.data);
      return true;
    }
    if (!isRegionalGarageId(garageId)) return false;
    const res = assignDriverToGarageSlot(p6.ownedGarages, p6.garageSlots, p6.hiredDrivers, driverId, garageId, slotIndex);
    if (!res.ok) {
      const msg = res.reason === "slot_occupied" ? "此車位已有其他司機"
        : res.reason === "slot_out_of_range" ? "車位超出目前容量（請先升級車庫）"
          : res.reason === "garage_not_owned" ? "尚未購置此車庫" : "指派失敗";
      hud.toast(`⚠ ${msg}`, "warn");
      return false;
    }
    profile.save();
    hud.toast(`🧑‍✈️ ${driver.nameZh} → ${garageDisplayName(garageId)} 車位 ${slotIndex + 1}`, "good");
    hud.refreshSettings(profile.data);
    return true;
  }

  /** Phase 10: assign an owned fleet tractor to a hired driver. */
  assignDriverTruckModel(driverId: string, modelId: TruckModelId): boolean {
    const { profile, hud } = this.deps;
    const p6 = profile.data.phase6;
    const res = assignDriverTruck(p6.trucksOwned, p6.hiredDrivers, driverId, modelId);
    if (!res.ok) { hud.toast("⚠ 尚未擁有此車型，無法派任", "warn"); return false; }
    profile.save();
    hud.refreshSettings(profile.data);
    hud.toast(`🚛 ${res.driver?.nameZh ?? "司機"} 派任 ${getTruckModel(modelId).nameZh}`, "good");
    return true;
  }

  toggleDriverActive(driverId: string, active: boolean): boolean {
    const { profile, hud } = this.deps;
    const d = profile.data.phase6.hiredDrivers.find((x) => x.id === driverId);
    if (!d) return false;
    d.active = Boolean(active);
    profile.save();
    hud.refreshSettings(profile.data);
    return true;
  }

  /** Phase 14 WP14.3: train one of the five driver specialties using company cash. */
  trainDriverSpecialty(driverId: string, specialtyId: string): boolean {
    const { profile, hud } = this.deps;
    const d = profile.data.phase6.hiredDrivers.find((x) => x.id === driverId);
    if (!d) return false;
    const res = trainDriverSpecialtyRank(d, specialtyId, profile.data.money);
    if (!res.ok) {
      if (res.reason === "max_rank") hud.toast("🎓 此專長已達 Lv.5 上限", "warn");
      else if (res.reason === "invalid_specialty") hud.toast("⚠ 無效的專長類型", "warn");
      else hud.toast(`🎓 資金不足：專長培訓需 NT$ ${res.costNT.toLocaleString()}`, "warn");
      return false;
    }
    this.setMoneyNT(res.moneyAfterNT);
    profile.save();
    hud.refreshSettings(profile.data);
    const def = DRIVER_SPECIALTIES.find((s) => s.id === specialtyId);
    hud.toast(`🎓 ${d.nameZh} 專長培訓完成：${def?.nameZh ?? specialtyId} Lv.${res.rankAfter}（-NT$ ${res.costNT.toLocaleString()}）`, "good");
    return true;
  }

  /** Phase 14 WP14.3: purchase one of the three owned trailers for Cargo Market contracts. */
  buyOwnedTrailer(trailerId: string): boolean {
    const { profile, hud } = this.deps;
    const p6 = profile.data.phase6;
    const res = purchaseOwnedTrailer(p6.ownedTrailers, profile.data.money, trailerId);
    if (!res.ok) {
      if (res.reason === "already_owned") hud.toast("🧰 已擁有此自有拖車", "warn");
      else if (res.reason === "invalid_trailer") hud.toast("⚠ 無效的拖車類型", "warn");
      else hud.toast(`🧰 資金不足：需 NT$ ${res.costNT.toLocaleString()}`, "warn");
      return false;
    }
    this.setMoneyNT(res.moneyAfterNT);
    profile.save();
    const list = this.jobs.refreshMarket();
    if (this.freightMarketOpen) {
      this.deps.hud.freightMarket.setContracts(list, this.jobs.getState().contractId, profile.data.career.level, this.buildMarketContext());
    }
    hud.refreshSettings(profile.data);
    const def = OWNED_TRAILERS.find((t) => t.id === trailerId);
    hud.toast(`🧰 已購入${def?.nameZh ?? trailerId}！Cargo Market 自有拖車合約已解鎖`, "good");
    return true;
  }

  /** Phase 14 WP14.3: apply one of the four trailer liveries to an owned trailer. */
  setOwnedTrailerLivery(trailerId: string, liveryId: string): boolean {
    const { profile, hud } = this.deps;
    const res = setOwnedTrailerLivery(profile.data.phase6.ownedTrailers, trailerId as OwnedTrailerId, liveryId);
    if (!res.ok) {
      hud.toast(res.reason === "invalid_livery" ? "⚠ 無效的拖車塗裝" : "🧰 尚未擁有此拖車", "warn");
      return false;
    }
    profile.save();
    this.jobs.refreshMarket();
    hud.refreshSettings(profile.data);
    const def = OWNED_TRAILERS.find((t) => t.id === trailerId);
    const liv = TRAILER_LIVERIES.find((l) => l.id === liveryId);
    hud.toast(`🎨 ${def?.nameZh ?? trailerId} 塗裝已套用：${liv?.nameZh ?? liveryId}`, "good");
    return true;
  }

  teleportToPoi(kind: "checkpoint" | "toll" | "rest" | "nightMarket", id?: string): void {
    const { world } = this.deps;
    const poi = world.poiSystem;
    const lists = { checkpoint: poi.checkpoints, toll: poi.tolls, rest: poi.restAreas, nightMarket: poi.nightMarkets };
    const list = lists[kind];
    const p = list.find((x) => x.id === id) ?? list[0];
    if (!p) return;
    this.placeTruckAndRefresh(p.x, p.z, p.yaw);
  }

  getPhase6Debug() {
    const { profile, world } = this.deps;
    const p6 = profile.data.phase6;
    const job = this.jobs.getState();
    return {
      bank: { ...p6.bank },
      trucksOwned: [...p6.trucksOwned],
      currentTruckModel: p6.currentTruckModel,
      ownedGarages: [...p6.ownedGarages],
      hiredDrivers: p6.hiredDrivers.map((d) => ({ ...d })),
      achievements: [...p6.achievements],
      cleanDeliveries: p6.cleanDeliveries,
      multiLegTripsCompleted: p6.multiLegTripsCompleted,
      expressOnTimeDeliveries: p6.expressOnTimeDeliveries,
      tutorialDone: p6.tutorialDone,
      tutorialStep: this.tutorialStep,
      tutorialText: this.tutorialText,
      monthsCharged: p6.monthsCharged,
      economyDayProgress: this.economyDayProgress,
      garageSlots: { ...p6.garageSlots },
      fleetLedgerDay: p6.fleetLedgerDay,
      fleetLifetime: { ...p6.fleetLifetime },
      ownedTrailers: p6.ownedTrailers.map((t) => ({ ...t })),
      fleetHistory: p6.fleetHistory.map((h) => ({ ...h })),
      fleetTrend7: getFleetTrend7Days(p6),
      driverSpecialties: DRIVER_SPECIALTIES.map((s) => ({ id: s.id, nameZh: s.nameZh, nameEn: s.nameEn, perkZh: s.perkZh })),
      fleetLedgerToday: simulateFleetDayLedger(p6, p6.fleetLedgerDay),
      garageOverlay: this.deps.world.chunkStreamer.getGarageOverlayState(),
      policeStopActive: this.policeStopTimerSec > 0,
      slots: profile.listSlotSummaries(),
      activeSlotId: profile.activeSlotId,
      poi: {
        tolls: world.poiSystem.tolls.map((t) => ({ id: t.id, labelZh: t.labelZh, feeNT: t.feeNT, x: t.x, z: t.z })),
        checkpoints: world.poiSystem.checkpoints.map((c) => ({ id: c.id, labelZh: c.labelZh, limitKmh: c.limitKmh, jurisdictionZh: c.jurisdictionZh, x: c.x, z: c.z })),
        restAreas: world.poiSystem.restAreas.map((r) => ({ id: r.id, labelZh: r.labelZh, x: r.x, z: r.z })),
        nightMarkets: world.poiSystem.nightMarkets.map((n) => ({ id: n.id, labelZh: n.labelZh, x: n.x, z: n.z })),
      },
      jobLegs: job.legs ? job.legs.map((l) => ({ fromId: l.fromId, toId: l.toId, basePayNT: l.basePayNT, deadlineSec: l.deadlineSec, express: l.express })) : null,
      legIndex: job.legIndex,
      legCount: job.legCount,
      deadlineSec: job.deadlineSec,
      express: job.express,
    };
  }

  private stepSim(dt: number, input: DriveInput, teleNow: TruckTelemetry): void {
    const { world, truck, hud, pad, audio } = this.deps;
    this.simTimeSec += dt;
    this.damageCooldownSec -= dt;
    this.servicePromptCurrent = "";
    this.serviceProgressCurrent = 0;

    if (teleNow.hitSomething && this.damageCooldownSec <= 0) {
      const dmg = damageFromImpact(teleNow.impactKmh);
      if (dmg > 0) {
        this.truckDamagePct = clampPct(this.truckDamagePct + dmg);
        this.damageCooldownSec = 1;
        let extra = "";
        // Phase 9: light AI traffic contact (sedan/scooter/bus bump) cannot damage the 30 t
        // secured cargo load — only barrier/structure impacts transfer cargo damage. This
        // keeps autopilot deliveries deterministic even when AI traffic grazes the rig.
        const trafficContact = teleNow.hitKind === "traffic";
        if (this.isLoadedNow() && !trafficContact) {
          const fragMult = fragileDamageMultiplier(
            this.deps.profile.data.career.skills,
            this.jobs.getState().modifiers,
          );
          const cd = Math.min(12, dmg * 0.75 * fragMult);
          this.cargoDamagePct = clampPct(this.cargoDamagePct + cd);
          extra = ` · 貨損 +${cd.toFixed(1)}%`;
        }
        hud.toast(`💥 碰撞！車損 +${dmg.toFixed(1)}%（共 ${this.truckDamagePct.toFixed(0)}%）${extra}`, "warn");
      }
    }

    const loaded = this.isLoadedNow();
    if (this.fuelLitres > 0) {
      const ecoMult = ecoFuelConsumptionMultiplier(this.deps.profile.data.career.skills);
      const modelMult = getTruckModel(this.deps.profile.data.phase6.currentTruckModel).fuelMult;
      const engMult = getEngineSpec(this.deps.profile.data.garage.equippedEngine).fuelMult * modelMult;
      this.fuelLitres = Math.max(0, this.fuelLitres - fuelLitresPerSec({
        speedMps: truck.speed, throttle: input.throttle, rpm: teleNow.rpm, loaded,
        fuelMultiplier: ecoMult * engMult,
      }) * dt);
    }
    const fuelPctNow = (this.fuelLitres / SIM_CONFIG.tankCapacityLitres) * 100;
    if (fuelPctNow < SIM_CONFIG.lowFuelPct && this.fuelLitres > 0 && !this.lowFuelWarned) {
      this.lowFuelWarned = true;
      hud.toast(`⛽ 低油警告！剩餘 ${Math.round(this.fuelLitres)}L — 請前往加油站`, "warn");
    }
    if (fuelPctNow >= SIM_CONFIG.lowFuelPct + 2) this.lowFuelWarned = false;

    if (this.fuelLitres <= 0 && Math.abs(truck.speed) < 0.3) {
      this.towTimerSec += dt;
      if (this.towTimerSec >= 1) this.doTow();
    } else {
      this.towTimerSec = 0;
    }

    if (Math.abs(truck.speed) > 1 && this.jobs.getState().phase !== "summary") {
      this.fatiguePct = clampPct(this.fatiguePct + SIM_CONFIG.fatigueRatePctPerSec * (IS_LOW ? 2 : 1) * dt);
    }

    this.currentSpeedLimitKmh = world.townSpeedLimitAt(truck.x, truck.z);
    for (const cam of world.speedCameras) {
      const dx = truck.x - cam.x, dz = truck.z - cam.z;
      if (dx * dx + dz * dz <= cam.radiusM * cam.radiusM) { this.currentSpeedLimitKmh = cam.limitKmh; break; }
    }
    const fine = this.trapTracker.update(dt, world.speedCameras, truck.x, truck.z, Math.abs(truck.speed * 3.6), this.simTimeSec);
    if (fine) {
      this.jobFinesNT += fine.fineNT;
      this.lastFineInfo = {
        cameraId: fine.cameraId, limitKmh: fine.limitKmh, speedKmh: Math.round(fine.speedKmh),
        fineNT: fine.fineNT, simTimeSec: Math.round(this.simTimeSec * 10) / 10,
      };
      hud.toast(`📷 超速照相罰單！速限 ${fine.limitKmh} km/h · 時速 ${Math.round(fine.speedKmh)} — 罰款 NT$ ${fine.fineNT.toLocaleString()}（計入本趟）`, "warn");
      hud.triggerCameraFlash();
      audio.playSfx("shutter");
      pad.rumble(220, 0.5, 0.5);
      audio.playSfx("fine");
    }

    // Phase 7: GPS speed-camera chime at 200 m upstream + one 台11線 區間測速 average-speed zone
    for (const cam of world.speedCameras) {
      const d = Math.hypot(truck.x - cam.x, truck.z - cam.z);
      const armed = this.cameraWarnArmed.get(cam.id) ?? false;
      if (d <= 200 && !armed) {
        this.cameraWarnArmed.set(cam.id, true);
        audio.playSfx("gpsChime");
        hud.toast(`📣 GPS 測速預警：前方 200 m 測速照相（限速 ${cam.limitKmh} km/h）`, "info");
      } else if (d > 330 && armed) {
        this.cameraWarnArmed.set(cam.id, false);
      }
    }
    const avgZones = world.poiSystem.avgSpeedZones;
    if (avgZones.length > 0) {
      const zone = avgZones[0];
      const rqA = world.queryRoadGraph(truck.x, truck.z);
      if (this.avgZoneTeleportSuppress === zone.id) {
        // Teleported mid-zone: stay reset (no bogus high average) until the truck
        // leaves the interval zone, so the next normal entry measures cleanly.
        this.avgZoneActive = null;
        this.avgZoneLastAvgKmh = 0;
        this.avgZoneRemainingM = 0;
        if (!(rqA && rqA.edgeId === zone.edgeId && rqA.distance < 16 && rqA.s >= zone.entryS && rqA.s < zone.exitS)) {
          this.avgZoneTeleportSuppress = null;
        }
      } else if (rqA && rqA.edgeId === zone.edgeId && rqA.distance < 16) {
        if (rqA.s >= zone.entryS && rqA.s < zone.exitS) {
          if (this.avgZoneActive !== zone.id) {
            this.avgZoneActive = zone.id;
            this.avgZoneEntryTimeSec = this.simTimeSec;
            hud.toast(`🚦 進入區間測速：${zone.labelZh}（限速 ${zone.limitKmh} km/h）`, "info");
          }
          const distM = Math.max(1, rqA.s - zone.entryS);
          const elapsed = Math.max(0.25, this.simTimeSec - this.avgZoneEntryTimeSec);
          this.avgZoneLastAvgKmh = (distM / elapsed) * 3.6;
          this.avgZoneRemainingM = Math.max(0, zone.exitS - rqA.s);
        } else if (rqA.s >= zone.exitS && this.avgZoneActive === zone.id) {
          const elapsed = Math.max(0.25, this.simTimeSec - this.avgZoneEntryTimeSec);
          const avg = ((zone.exitS - zone.entryS) / elapsed) * 3.6;
          this.avgZoneLastAvgKmh = avg;
          if (avg > zone.limitKmh + 10 && elapsed > 1) {
            const avgFine = fineForSpeed(zone.limitKmh, avg);
            this.jobFinesNT += avgFine;
            this.lastFineInfo = {
              cameraId: `avg_${zone.id}`, limitKmh: zone.limitKmh, speedKmh: Math.round(avg),
              fineNT: avgFine, simTimeSec: Math.round(this.simTimeSec * 10) / 10,
            };
            hud.toast(`📷 區間測速超速！平均 ${avg.toFixed(1)} km/h · 限速 ${zone.limitKmh} — 罰款 NT$ ${avgFine.toLocaleString()}`, "warn");
            hud.triggerCameraFlash();
            audio.playSfx("shutter");
            pad.rumble(220, 0.5, 0.5);
          } else {
            hud.toast(`✅ 區間測速通過：平均 ${avg.toFixed(1)} km/h（限速 ${zone.limitKmh}）`, "good");
          }
          this.avgZoneActive = null;
          this.avgZoneRemainingM = 0;
        } else if (this.avgZoneActive === zone.id && rqA.s < zone.entryS - 25) {
          this.avgZoneActive = null;
          this.avgZoneRemainingM = 0;
        }
      } else if (this.avgZoneActive === zone.id) {
        this.avgZoneActive = null;
        this.avgZoneRemainingM = 0;
      }
    }

    // Signalized intersection red-light violation enforcement (-NT$ 1,800)
    const redLightFine = world.trafficLights.controller.checkPlayerRedLight(
      truck.x, truck.z, truck.yaw, truck.speed, this.simTimeSec,
    );
    if (redLightFine) {
      this.jobFinesNT += redLightFine.fineNT;
      this.lastFineInfo = {
        cameraId: `redlight_${redLightFine.nodeId}`,
        limitKmh: 0,
        speedKmh: redLightFine.speedKmh,
        fineNT: redLightFine.fineNT,
        simTimeSec: Math.round(this.simTimeSec * 10) / 10,
      };
      hud.toast(`🚦 闖紅燈罰單 Red-light violation (${redLightFine.nodeNameZh}) -NT$ ${redLightFine.fineNT.toLocaleString()}`, "warn");
      pad.rumble(240, 0.55, 0.55);
      audio.playSfx("fine");
    }
    this.stepPhase6(dt);
    this.stepServices(dt);
    this.deps.audio.setFuelPump?.(this.holdKind === "fuel");
    this.syncVehicleToProfile();
  }

  /** Phase 9: reset docking state + HUD banner whenever leaving the depot / teleporting away. */
  private abortDockingIfOutside(force = false): void {
    const job = this.jobs.getState();
    if (job.phase !== "docking") return;
    const truck = this.deps.truck;
    const outside = force || shouldAbortDocking(job.phase, truck.x, truck.z, job.to, job.activeDockBay);
    if (!outside) return;
    if (this.jobs.abortDocking()) {
      this.deps.hud.dockingModal.setChoiceOpen(false);
      this.deps.world.setActiveDockingBay(null, "#ffb32c");
    }
  }

  private updateHud(tele: TruckTelemetry): void {
    this.abortDockingIfOutside();
    const { world, truck, hud, cameraRig, profile } = this.deps;
    const job = this.jobs.getState();
    const target = this.targetDepotFor(job);
    const dx = target.zoneCenter.x - truck.x, dz = target.zoneCenter.z - truck.z;
    const distM = Math.hypot(dx, dz);
    const stopped = Math.abs(truck.speed) < 0.6;
    const stoppedArrival = Math.abs(truck.speed) < 2.0; // ETS2 "below 2 km/h" bay trigger threshold
    const inZoneNow = this.jobs.inZone(target, truck.x, truck.z);
    const bayNow = job.activeDockBay
      ?? (job.phase === "toPickup"
        ? getDepotBays(target).pickupBay
        : (job.phase === "toDeliver" || job.phase === "docking" ? getDepotBays(target).easyBay : null));
    const overlapsBay = inZoneNow || (bayNow !== null && Math.hypot(bayNow.centerX - truck.x, bayNow.centerZ - truck.z) <= 11.5);
    let prompt = "";
    if (this.started && job.phase !== "summary") {
      if (job.phase === "docking") {
        prompt = ""; // #dockHudMeter renders dedicated reverse-bay alignment status cleanly without duplication
      } else if (tele.couplingStatus.canCouple) {
        prompt = "🔗 [T] 連結拖車 / Couple trailer";
      } else if (this.parkingBrakeLatched && this.lastInputSnapshot.throttle > 0.1 && stopped) {
        prompt = "🅿 手煞車拉起中 — 按 Space 釋放手煞車";
      } else if (overlapsBay && stoppedArrival) {
        // Stationary arrival state: explicit unload / load / coupling / parking-tier prompt
        if (job.phase === "toDeliver") {
          prompt = "[E] 卸貨 / Unload — 選擇停靠方式：1 專業倒車 +90 XP · 2 安全前進 +25 XP · 3 跳過 0 XP";
        } else if (job.phase === "toPickup") {
          if (!truck.coupled) {
            prompt = "🔗 [T] 連結拖車 / Couple trailer — 倒車對準牽引銷後按 T";
          } else if (job.zoneTimer > 0) {
            prompt = "📦 裝貨中… Loading — 保持在車格內";
          } else {
            prompt = "[E] 裝貨 / Load — 停入亮框車格";
          }
        }
      } else if (overlapsBay && !stoppedArrival) {
        prompt = job.phase === "toPickup" ? "🅿 停入亮框車格（琥珀→綠色）— Stop in bay" : "🅿 減速停入亮框車格 — 選擇停靠方式";
      } else if (!overlapsBay && distM < 45) {
        prompt = job.phase === "toPickup" ? "裝貨貨運站就在前方 ▸ Pickup depot ahead" : "卸貨貨運站就在前方 ▸ Delivery depot ahead";
      }
    }
    if (this.servicePromptCurrent && !(overlapsBay && stoppedArrival && job.phase !== "docking" && !job.deliveryChoiceOpen && this.servicePromptCurrent.startsWith("🔧"))) {
      prompt = this.servicePromptCurrent;
    } else if (this.currentSpeedLimitKmh && Math.abs(truck.speed * 3.6) > this.currentSpeedLimitKmh) {
      prompt = `📷 測速照相！速限 ${this.currentSpeedLimitKmh} km/h — 時速 ${Math.round(Math.abs(truck.speed * 3.6))}（超速將罰款）`;
    }

    const rq = world.queryRoadGraph(truck.x, truck.z);
    let routeDistM = this.activeRoute?.found ? this.remainingRouteDistM : distM;
    if (job.phase === "docking" && bayNow) {
      routeDistM = Math.hypot(bayNow.centerX - truck.x, bayNow.centerZ - truck.z);
    } else if (job.phase === "toPickup" && bayNow && !overlapsBay) {
      const bayD = Math.hypot(bayNow.centerX - truck.x, bayNow.centerZ - truck.z);
      if (routeDistM < 6) routeDistM = Math.max(routeDistM, bayD);
    }
    const pt = truck.getPowertrainSpec();

    hud.update({
      speedKmh: tele.speedKmh, gear: tele.gear, rpm: tele.rpm,
      fuelLitres: this.fuelLitres, fuelCapacityLitres: SIM_CONFIG.tankCapacityLitres,
      truckDamagePct: this.truckDamagePct, fatiguePct: this.fatiguePct, cargoDamagePct: this.cargoDamagePct,
      money: this.jobs.money, job,
      targetX: target.zoneCenter.x, targetZ: target.zoneCenter.z,
      truckX: truck.x, truckZ: truck.z, truckYaw: truck.yaw,
      distanceKmShown: routeDistM * DISTANCE_SCALE_KM,
      offroad: tele.offroad, wrongWay: tele.wrongWay, hit: tele.hitSomething,
      loadingProgress: this.serviceProgressCurrent > 0 ? this.serviceProgressCurrent : job.zoneTimer > 0 ? clamp(job.zoneTimer / 1.4, 0, 1) : 0,
      prompt, cameraMode: cameraRig.getMode(),
      activeRoute: this.activeRoute,
      routePreference: this.routePreference,
      nextTurn: this.nextTurnHint,
      currentRouteCode: rq?.edge.routeCode ?? null,
      currentRoadSpeedLimit: world.effectiveSpeedLimitAt(truck.x, truck.z, rq?.speedLimitKmh),
      gradePct: rq ? rq.grade * 100 : 0,
      elevationM: truck.y,
      transmissionMode: tele.transmissionMode,
      turboBar: tele.turboBar,
      airPressureBar: tele.airPressureBar,
      lowAirWarning: tele.lowAirWarning,
      retarderStage: tele.retarderStage,
      cruiseEnabled: tele.cruiseEnabled,
      cruiseTargetKmh: tele.cruiseTargetKmh,
      handbrake: tele.handbrake,
      coupled: tele.coupled,
      cargoMassTonnes: tele.cargoMassTonnes,
      totalMassTonnes: tele.totalMassTonnes,
      blinker: tele.blinker,
      blinkerFlashOn: tele.blinkerFlashOn,
      lightsOn: tele.lightsOn,
      jackknifeWarning: tele.jackknifeWarning,
      trailerVariant: tele.trailerVariant,
      wiperMode: tele.wiperMode,
      headlightMode: tele.headlightMode,
      weatherState: this.deps.renderPipeline.getWeatherState().stateId,
      weatherLabelZh: this.deps.renderPipeline.getWeatherState().nameZh,
      weatherIcon: this.deps.renderPipeline.getWeatherState().icon,
      weatherAutoCycle: this.deps.renderPipeline.getWeatherState().autoCycle,
      hudMirrorMode: this.deps.mirrorSystem.getHudMode(),
      engineHp: pt.peakHp,
      gearCount: pt.gearCount,
      driverLevel: profile.data.career.level,
      driverXp: profile.data.career.xp,
      skillPoints: profile.data.career.skillPoints,
      exploredEdges: this.exploredEdgeSet,
      exploration: this.getExplorationStats(),
      marketContracts: this.jobs.market,
      timeOfDayHours: this.deps.renderPipeline.getTimeOfDay(),
      rainIntensity: this.deps.renderPipeline.getRainIntensity(),
      timePhase: atmospherePhaseName(this.deps.renderPipeline.getTimeOfDay()),
      avgSpeedZone: world.poiSystem.avgSpeedZones.length > 0
        ? {
            active: this.avgZoneActive !== null,
            avgKmh: this.avgZoneLastAvgKmh,
            limitKmh: world.poiSystem.avgSpeedZones[0].limitKmh,
            remainingM: this.avgZoneRemainingM,
          }
        : null,
      refuel: this.holdKind === "fuel"
        ? {
            active: true,
            litres: this.fuelLitres,
            capacity: SIM_CONFIG.tankCapacityLitres,
            costNT: this.holdCostNT,
            priceNT: this.lastFuelPriceNow,
            stationZh: this.lastFuelStationZh || "加油站",
          }
        : { active: false, litres: this.fuelLitres, capacity: SIM_CONFIG.tankCapacityLitres, costNT: 0, priceNT: this.lastFuelPriceNow, stationZh: "" },
    });
  }
}
