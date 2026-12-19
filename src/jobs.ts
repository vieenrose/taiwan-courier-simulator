import type { World, DepotDef } from "./world";
import { cargoPenaltyNT, fatiguePenaltyNT, DISTANCE_SCALE_KM } from "./sim";
import type { TrailerVariant } from "./truck/trailerVariants";
import {
  computeContractPay,
  computeDeliverySettlement,
  defaultSkillRanks,
  type CargoModifier,
  type DeliverySettlement,
  type DockingTier,
  type JobMode,
  type SkillRanks,
} from "./career/economy";
import {
  EAST_TAIWAN_CARGOS,
  generateFreightMarket,
  type FreightContract,
  type FreightLeg,
} from "./career/freightMarket";
import { cargoDamageClaimNT, requiredLevelForModifiers } from "./career/phase6";
import {
  listOwnedTrailerIds,
  type OwnedTrailerId,
  type OwnedTrailerState,
} from "./career/trailerFleet";
import {
  evaluateDocking,
  getDepotBays,
  getTrailerCenterWorld,
  type DockingBayPose,
  type DockingEvaluation,
} from "./career/dockingController";

export { DISTANCE_SCALE_KM };

export interface SimSnapshotForJob {
  cargoDamagePct: number;
  fatiguePct: number;
  jobFinesNT: number;
  quickJobReimbursedNT?: number;
}

export type JobPhase = "toPickup" | "loading" | "toDeliver" | "docking" | "unloading" | "summary";

export interface JobState {
  contractId: string;
  mode: JobMode;
  phase: JobPhase;
  cargoZh: string;
  cargoEn: string;
  trailer: TrailerVariant;
  cargoMassTonnes: number;
  modifiers: CargoModifier[];
  from: DepotDef;
  to: DepotDef;
  payment: number;        // displayed estimated pay (basePayNT + skillBonusNT)
  basePayNT: number;
  skillBonusNT: number;
  baseXp: number;
  urgentDeadlineSec: number | null;
  requiresPhysicalCoupling: boolean;
  distanceM: number;
  distanceKmShown: number;
  elapsed: number;
  zoneTimer: number;
  // 3-tier delivery docking state
  deliveryChoiceOpen: boolean;
  dockingTier: DockingTier | null;
  activeDockBay: DockingBayPose | null;
  dockingEval: DockingEvaluation | null;
  // Settlement outputs (filled on delivery; lastPayment = NET credited)
  lastPayment: number;
  lastBonus: number;
  lastTime: number;
  lastGrossPay: number;
  lastCargoPenaltyNT: number;
  lastFatiguePenaltyNT: number;
  lastFinesNT: number;
  lastNetPay: number;
  lastDockingBonusNT: number;
  lastXpEarned: number;
  lastPerfectDock: boolean;
  lastSettlement: DeliverySettlement | null;
  cargoDamagePct: number;
  jobFinesNT: number;
  targetDepot: DepotDef;
  deliveriesCompleted: number;
  // Phase-6 multi-leg / deadline state (single-leg jobs: legs=null, legIndex=0)
  legs: readonly FreightLeg[] | null;
  legIndex: number;
  legCount: number;
  legPaymentsNT: number[];
  contractEarnedNT: number;
  finalDepot: DepotDef;
  deadlineSec: number | null;
  express: boolean;
  /** Phase 14 WP14.3: Cargo Market contract using a player-owned trailer + livery. */
  cargoMarket?: boolean;
  ownedTrailerId?: OwnedTrailerId;
  ownedTrailerLiveryId?: string;
}

export interface JobEvents {
  onMessage: (msg: string, kind?: "info" | "good" | "warn") => void;
  onLoaded: (job: JobState) => void;
  onDelivered: (job: JobState, settlement: DeliverySettlement) => void;
  /** Phase-6: an intermediate multi-leg delivery (job continues to the next leg). */
  onLegDelivered?: (job: JobState, settlement: DeliverySettlement) => void;
  onDeliveryChoiceOpen?: (job: JobState) => void;
  onDeliveryChoiceClose?: () => void;
  onDockingBayChanged?: (bay: DockingBayPose | null, evalRes: DockingEvaluation | null) => void;
}

const ZONE_RADIUS = 14.5;
const STOP_SPEED = 0.65;
const LOAD_TIME = 1.4;

export class Jobs {
  world: World;
  events: JobEvents;
  state!: JobState;
  money = 0;
  market: FreightContract[] = [];
  private marketSeed = 1042;
  private rngState = 987654321;
  private hintCooldown = 0;
  private skillsProvider: () => SkillRanks = () => defaultSkillRanks();
  private driverLevelProvider: () => number = () => 99;
  private ownedTrailersProvider: () => readonly OwnedTrailerState[] = () => [];
  private choiceDismissedUntilExit = false;

  constructor(world: World, events: JobEvents) {
    this.world = world;
    this.events = events;
    this.refreshMarket();
    this.newJob(world.depots[0], world.depots[1]);
  }

  setSkillsProvider(fn: () => SkillRanks): void {
    this.skillsProvider = fn;
    this.refreshMarket(this.marketSeed);
  }

  /** Phase-6: driver level gates cargo classes (fragile 2 · cold-chain 3 · heavy 2 · oversize 6). */
  setDriverLevelProvider(fn: () => number): void {
    this.driverLevelProvider = fn;
    this.refreshMarket(this.marketSeed);
  }

  /** Phase 14 WP14.3: owned trailers unlock Cargo Market contracts. */
  setOwnedTrailersProvider(fn: () => readonly OwnedTrailerState[]): void {
    this.ownedTrailersProvider = fn;
    this.refreshMarket(this.marketSeed);
  }

  ownedTrailerIds(): OwnedTrailerId[] {
    return listOwnedTrailerIds(this.ownedTrailersProvider());
  }

  driverLevel(): number { return this.driverLevelProvider(); }

  private rand(): number {
    this.rngState = (this.rngState * 1103515245 + 12345) & 0x7fffffff;
    return this.rngState / 0x7fffffff;
  }

  /** Generate / refresh >= 12 selectable East Taiwan freight & quick-job contracts. */
  refreshMarket(seed?: number): FreightContract[] {
    this.marketSeed = seed ?? (this.marketSeed + 7919);
    this.market = generateFreightMarket({
      depots: this.world.depots,
      getRouteDistanceM: (a, b) => this.world.getRouteDistance(a, b),
      skills: this.skillsProvider(),
      seed: this.marketSeed,
      count: 16,
      driverLevel: this.driverLevelProvider(),
      ownedTrailers: this.ownedTrailerIds(),
    });
    return this.market;
  }

  /** Build a Quick Job or Freight Market JobState cleanly. */
  private buildJobStateFromContract(contract: FreightContract, startInDeliver = false): JobState {
    const legs = contract.legs && contract.legs.length >= 2 ? contract.legs : null;
    const leg0 = legs?.[0] ?? null;
    const from = this.world.depots.find((d) => d.id === (leg0?.fromId ?? contract.fromId)) ?? this.world.depots[0];
    const to = this.world.depots.find((d) => d.id === (leg0?.toId ?? contract.toId)) ?? this.world.depots[1];
    const finalDepot = this.world.depots.find((d) => d.id === contract.toId) ?? to;
    const completed = this.state?.deliveriesCompleted ?? 0;
    const phase: JobPhase = startInDeliver ? "toDeliver" : "toPickup";
    const pickupBay = getDepotBays(from).pickupBay;
    const ownedTrailer = contract.cargoMarket && contract.requiredOwnedTrailerId
      ? this.ownedTrailersProvider().find((t) => t.id === contract.requiredOwnedTrailerId)
      : undefined;
    return {
      contractId: contract.id,
      cargoMarket: !!contract.cargoMarket,
      ...(ownedTrailer ? { ownedTrailerId: ownedTrailer.id, ownedTrailerLiveryId: ownedTrailer.liveryId } : {}),
      mode: contract.mode,
      phase,
      cargoZh: contract.cargoZh,
      cargoEn: contract.cargoEn,
      trailer: contract.trailer,
      cargoMassTonnes: contract.cargoMassTonnes,
      modifiers: [...contract.modifiers],
      from,
      to,
      payment: leg0?.estimatedPayNT ?? contract.estimatedPayNT,
      basePayNT: leg0?.basePayNT ?? contract.basePayNT,
      skillBonusNT: leg0?.skillBonusNT ?? contract.skillBonusNT,
      baseXp: leg0?.baseXp ?? contract.baseXp,
      // Phase-6 general deadline takes over from the legacy urgent path when present (no double penalty)
      urgentDeadlineSec: (leg0?.deadlineSec ?? contract.deadlineSec) != null ? null : contract.urgentDeadlineSec,
      requiresPhysicalCoupling: contract.mode === "freight",
      distanceM: leg0?.distanceM ?? contract.distanceM,
      distanceKmShown: leg0?.distanceKmShown ?? contract.distanceKmShown,
      elapsed: 0,
      zoneTimer: 0,
      deliveryChoiceOpen: false,
      dockingTier: null,
      activeDockBay: phase === "toPickup" ? pickupBay : null,
      dockingEval: null,
      lastPayment: 0,
      lastBonus: 0,
      lastTime: 0,
      lastGrossPay: 0,
      lastCargoPenaltyNT: 0,
      lastFatiguePenaltyNT: 0,
      lastFinesNT: 0,
      lastNetPay: 0,
      lastDockingBonusNT: 0,
      lastXpEarned: 0,
      lastPerfectDock: false,
      lastSettlement: null,
      cargoDamagePct: 0,
      jobFinesNT: 0,
      targetDepot: phase === "toDeliver" ? to : from,
      deliveriesCompleted: completed,
      legs,
      legIndex: 0,
      legCount: legs?.length ?? 1,
      legPaymentsNT: [],
      contractEarnedNT: 0,
      finalDepot,
      deadlineSec: leg0?.deadlineSec ?? contract.deadlineSec ?? null,
      express: leg0?.express ?? !!contract.express,
    };
  }

  /**
   * Accept a selected contract from the J Freight Market / Quick Jobs board.
   * Returns the accepted JobState so SimSession can spawn the matching GLB trailer
   * (uncoupled in origin pickup bay for Freight Market; coupled employer rig for Quick Jobs).
   */
  acceptContract(contractId: string): JobState | null {
    const contract = this.market.find((c) => c.id === contractId);
    if (!contract) return null;
    const needLvl = contract.requiredLevel ?? requiredLevelForModifiers(contract.modifiers);
    if (needLvl > this.driverLevelProvider()) {
      this.events.onMessage(`🔒 ${contract.cargoZh} 需要駕駛等級 ${needLvl}（目前等級 ${this.driverLevelProvider()}）— Level ${needLvl} required`, "warn");
      return null;
    }
    if (contract.cargoMarket && contract.requiredOwnedTrailerId) {
      const owned = this.ownedTrailersProvider().find((t) => t.id === contract.requiredOwnedTrailerId);
      if (!owned) {
        this.events.onMessage(`🔒 ${contract.cargoZh} 需要自購拖車「${contract.requiredTrailerLabelZh ?? contract.requiredOwnedTrailerId}」— own the matching trailer first`, "warn");
        return null;
      }
    }
    this.choiceDismissedUntilExit = false;
    this.hintCooldown = 4;
    // Quick Jobs start already loaded & coupled at origin when accepted from board!
    // Freight Market starts in toPickup so player physically couples (`T`) the parked yard trailer!
    const startDeliver = contract.mode === "quick";
    const s = this.buildJobStateFromContract(contract, startDeliver);
    this.state = s;
    this.world.setActiveDepot(s.targetDepot.id);
    this.events.onDockingBayChanged?.(s.activeDockBay, null);
    if (startDeliver) {
      this.events.onLoaded(s);
    }
    return s;
  }

  /**
   * Default starter job / next-job creator (preserves legacy Phase 0-3 signature).
   * Starts as a Quick Job in `toPickup` so automated autopilot & headless verification work cleanly.
   */
  newJob(from?: DepotDef, to?: DepotDef): JobState {
    const completed = this.state?.deliveriesCompleted ?? 0;
    let f = from;
    let t = to;
    if (!f) {
      const pool = this.world.depots;
      f = pool[Math.floor(this.rand() * pool.length)];
    }
    if (!t || t.id === f.id) {
      const others = this.world.depots.filter((d) => d.id !== f!.id);
      t = others[Math.floor(this.rand() * others.length)];
    }
    const distanceM = this.world.getRouteDistance(f.id, t.id);
    const distanceKmShown = +(distanceM * DISTANCE_SCALE_KM).toFixed(1);
    const isBootStarter = completed === 0 && f.id === this.world.depots[0]?.id && t.id === this.world.depots[1]?.id;
    const cargo = isBootStarter
      ? (EAST_TAIWAN_CARGOS.find((c) => c.id === "cold_grocery") ?? EAST_TAIWAN_CARGOS[0])
      : EAST_TAIWAN_CARGOS[Math.floor(this.rand() * EAST_TAIWAN_CARGOS.length)];
    const pay = computeContractPay({
      distanceKmShown,
      cargoMassTonnes: cargo.massTonnes,
      mode: "quick",
      modifiers: cargo.modifiers,
      skills: this.skillsProvider(),
    });
    const contract: FreightContract = {
      id: `starter_${f.id}_${t.id}_${completed}`,
      mode: "quick",
      cargoId: cargo.id,
      cargoZh: cargo.cargoZh,
      cargoEn: cargo.cargoEn,
      trailer: cargo.trailer,
      cargoMassTonnes: cargo.massTonnes,
      modifiers: [...cargo.modifiers],
      fromId: f.id,
      fromZh: f.nameZh,
      toId: t.id,
      toZh: t.nameZh,
      distanceM: Math.round(distanceM),
      distanceKmShown,
      basePayNT: pay.basePayNT,
      skillBonusNT: pay.skillBonusNT,
      estimatedPayNT: pay.estimatedPayNT,
      payPerKmNT: pay.payPerKmNT,
      baseXp: pay.baseXp,
      urgentDeadlineSec: cargo.modifiers.includes("urgent") ? Math.max(95, Math.round(distanceM / 11.5)) : null,
    };
    this.choiceDismissedUntilExit = false;
    this.hintCooldown = 5;
    const s = this.buildJobStateFromContract(contract, false);
    s.deliveriesCompleted = completed;
    this.state = s;
    this.world.setActiveDepot(f.id);
    this.events.onDockingBayChanged?.(s.activeDockBay, null);
    return s;
  }

  inZone(depot: DepotDef, x: number, z: number): boolean {
    const dx = x - depot.zoneCenter.x;
    const dz = z - depot.zoneCenter.z;
    return dx * dx + dz * dz <= ZONE_RADIUS * ZONE_RADIUS;
  }

  /**
   * Called by SimSession when the player physically couples (`T`) the parked Freight Market
   * trailer at the origin depot yard — immediately transitions `toPickup -> toDeliver`!
   */
  notifyTrailerCoupled(x: number, z: number): boolean {
    const s = this.state;
    if (s.phase !== "toPickup") return false;
    const distOrigin = Math.hypot(x - s.from.zoneCenter.x, z - s.from.zoneCenter.z);
    if (distOrigin > 42) return false;
    s.cargoDamagePct = 0;
    s.phase = "toDeliver";
    s.zoneTimer = 0;
    s.elapsed = 0;
    s.targetDepot = s.to;
    s.activeDockBay = null;
    s.dockingEval = null;
    this.choiceDismissedUntilExit = false;
    this.hintCooldown = 4;
    this.world.setActiveDepot(s.to.id);
    this.events.onDockingBayChanged?.(null, null);
    this.events.onMessage(`🔗 已連結 ${s.cargoZh} 貨櫃 — 出發前往 ${s.to.nameZh}！`, "good");
    this.events.onLoaded(s);
    return true;
  }

  /**
   * Player chooses one of the 3 ETS2 delivery parking tiers at the destination depot:
   *  - `skilled_reverse` ([1]): Reverse-Bay Warehouse Loading Dock (+90 XP & +25% NT$ + Perfect Dock +30 XP)
   *  - `easy_pull`       ([2]): Easy Pull-Through Bay (+25 XP)
   *  - `auto_skip`       ([3]): Instant auto-park delivery (+0 XP)
   */
  chooseDockingTier(tier: DockingTier, sim?: SimSnapshotForJob): boolean {
    const s = this.state;
    if (s.phase !== "toDeliver" && s.phase !== "docking") return false;
    s.deliveryChoiceOpen = false;
    s.dockingTier = tier;

    if (tier === "auto_skip") {
      s.activeDockBay = null;
      s.dockingEval = null;
      this.events.onDockingBayChanged?.(null, null);
      this.completeDelivery("auto_skip", false, sim);
      return true;
    }

    const bays = getDepotBays(s.to);
    s.phase = "docking";
    s.activeDockBay = tier === "skilled_reverse" ? bays.skilledBay : bays.easyBay;
    s.dockingEval = null;
    this.events.onDockingBayChanged?.(s.activeDockBay, null);
    this.events.onMessage(
      tier === "skilled_reverse"
        ? "🔄 專業倒車入庫模式 (+90 XP · +25% NT$) — 對準綠色月台方框後按 T 脫鉤交貨！"
        : "🚚 簡易停靠模式 (+25 XP) — 駛入指定車格對正後按 T 脫鉤交貨！",
      "info",
    );
    return true;
  }

  /**
   * Phase 9: cleanly abort the docking sub-phase back to transit when the
   * truck leaves the depot zone or is teleported to a highway edge, so the
   * HUD never retains a stale "停靠中 DOCKING" banner.
   */
  abortDocking(): boolean {
    const s = this.state;
    if (s.phase !== "docking") return false;
    s.phase = "toDeliver";
    s.dockingTier = null;
    s.dockingEval = null;
    s.activeDockBay = null;
    s.zoneTimer = 0;
    s.deliveryChoiceOpen = false;
    this.choiceDismissedUntilExit = false;
    this.hintCooldown = 3;
    this.world.setActiveDepot(s.to.id);
    this.events.onDockingBayChanged?.(null, null);
    return true;
  }

  /** Dismiss the parking choice overlay temporarily (re-opens if re-entering or pressing E). */
  dismissDeliveryChoice(): void {
    this.state.deliveryChoiceOpen = false;
    this.choiceDismissedUntilExit = true;
  }

  /**
   * Called by SimSession when player presses `T` while in `docking` phase and `readyToUncouple === true`.
   * Completes the delivery with the earned Docking Tier bonus (+90 XP / +25% NT$ / Perfect Dock)!
   */
  completeDockedDelivery(sim?: SimSnapshotForJob): boolean {
    const s = this.state;
    if (s.phase !== "docking" || !s.dockingEval?.readyToUncouple) return false;
    const tier: DockingTier = s.dockingTier ?? "easy_pull";
    const perfect = s.dockingEval.perfect;
    this.completeDelivery(tier, perfect, sim);
    return true;
  }

  /** Returns true when this was the FINAL delivery (summary); false for an intermediate multi-leg stop. */
  private completeDelivery(tier: DockingTier, perfectDock: boolean, sim?: SimSnapshotForJob): boolean {
    const s = this.state;
    const parTime = Math.max(45, s.distanceM / 10.5);
    const simCargo = sim?.cargoDamagePct ?? s.cargoDamagePct;
    const fines = Math.round(sim?.jobFinesNT ?? s.jobFinesNT);

    const settlement = computeDeliverySettlement({
      basePayNT: s.basePayNT,
      skillBonusNT: s.skillBonusNT,
      baseXp: s.baseXp,
      mode: s.mode,
      modifiers: s.modifiers,
      dockingTier: tier,
      perfectDock,
      elapsedSec: s.elapsed,
      parTimeSec: parTime,
      urgentDeadlineSec: s.urgentDeadlineSec,
      cargoDamagePct: simCargo,
      fatiguePct: sim?.fatiguePct ?? 0,
      finesNT: fines,
      quickJobReimbursedNT: sim?.quickJobReimbursedNT ?? 0,
      deadlineSec: s.deadlineSec,
      express: s.express,
      damageClaimNT: cargoDamageClaimNT(s.basePayNT, s.modifiers, simCargo),
    });

    s.lastTime = s.elapsed;
    s.lastBonus = settlement.onTimeBonusNT + settlement.dockingBonusNT;
    s.lastGrossPay = settlement.grossPayNT;
    s.lastCargoPenaltyNT = settlement.cargoPenaltyNT;
    s.lastFatiguePenaltyNT = settlement.fatiguePenaltyNT;
    s.lastFinesNT = settlement.finesNT;
    s.lastNetPay = settlement.netPayNT;
    s.lastPayment = settlement.netPayNT;
    s.lastDockingBonusNT = settlement.dockingBonusNT;
    s.lastXpEarned = settlement.totalXp;
    s.lastPerfectDock = perfectDock;
    s.lastSettlement = settlement;
    s.cargoDamagePct = simCargo;
    s.jobFinesNT = fines;
    s.deliveryChoiceOpen = false;
    s.activeDockBay = null;
    s.dockingEval = null;

    this.money += settlement.netPayNT;
    s.legPaymentsNT.push(settlement.netPayNT);
    s.contractEarnedNT += settlement.netPayNT;

    // Phase-6 multi-leg: intermediate stop — cargo stays coupled, roll to the next leg.
    if (s.legs && s.legIndex < s.legs.length - 1) {
      const nextLeg = s.legs[s.legIndex + 1];
      const nextTo = this.world.depots.find((d) => d.id === nextLeg.toId) ?? s.to;
      const dockNote = settlement.dockingBonusNT > 0
        ? `（含倒車獎金 +NT$ ${settlement.dockingBonusNT.toLocaleString()}）`
        : "";
      this.events.onMessage(
        `✅ 第 ${s.legIndex + 1}/${s.legCount} 段送達 ${s.to.nameZh}！實領 NT$ ${settlement.netPayNT.toLocaleString()} ${dockNote} — 繼續前往 ${nextTo.nameZh}（第 ${s.legIndex + 2} 段）`,
        "good",
      );
      s.legIndex += 1;
      s.to = nextTo;
      s.from = this.world.depots.find((d) => d.id === nextLeg.fromId) ?? s.from;
      s.basePayNT = nextLeg.basePayNT;
      s.skillBonusNT = nextLeg.skillBonusNT;
      s.payment = nextLeg.estimatedPayNT;
      s.baseXp = nextLeg.baseXp;
      s.distanceM = nextLeg.distanceM;
      s.distanceKmShown = nextLeg.distanceKmShown;
      s.deadlineSec = nextLeg.deadlineSec;
      s.express = nextLeg.express;
      s.urgentDeadlineSec = null;
      s.elapsed = 0;
      s.zoneTimer = 0;
      s.phase = "toDeliver";
      s.targetDepot = nextTo;
      s.lastSettlement = settlement;
      this.choiceDismissedUntilExit = false;
      this.hintCooldown = 4;
      this.world.setActiveDepot(nextTo.id);
      this.events.onDockingBayChanged?.(null, null);
      this.events.onLegDelivered?.(s, settlement);
      return false;
    }

    s.deliveriesCompleted += 1;
    s.phase = "summary";
    s.zoneTimer = 0;
    this.world.setActiveDepot(null);
    this.events.onDockingBayChanged?.(null, null);

    const dockNote = settlement.dockingBonusNT > 0
      ? `（含倒車獎金 +NT$ ${settlement.dockingBonusNT.toLocaleString()} · +${settlement.totalXp} XP）`
      : `（+${settlement.totalXp} XP）`;
    const legNote = s.legCount > 1 ? `（${s.legCount} 段合計 NT$ ${s.contractEarnedNT.toLocaleString()}） ` : "";
    this.events.onMessage(
      `✅ 送達 ${s.finalDepot.nameZh}！實領 NT$ ${settlement.netPayNT.toLocaleString()} ${legNote}${dockNote}`,
      "good",
    );
    this.events.onDelivered(s, settlement);
    return true;
  }

  /**
   * Step job state machine each frame.
   * Returns true when a delivery was completed during this step.
   */
  update(
    dt: number,
    x: number,
    z: number,
    speed: number,
    sim?: SimSnapshotForJob,
    opts?: {
      coupled?: boolean;
      autopilotActive?: boolean;
      trailerKingpinX?: number;
      trailerKingpinZ?: number;
      trailerYaw?: number;
    },
  ): boolean {
    const s = this.state;
    if (s.phase === "summary") return false;
    this.hintCooldown = Math.max(0, this.hintCooldown - dt);
    s.elapsed += dt;
    const stopped = Math.abs(speed) < STOP_SPEED;
    const coupled = opts?.coupled ?? true;
    const autopilotActive = opts?.autopilotActive ?? false;

    if (s.phase === "toPickup") {
      s.targetDepot = s.from;
      // Freight Market requires physical coupling (`T`) rather than magic disc auto-load!
      if (s.requiresPhysicalCoupling) {
        s.zoneTimer = 0;
        return false;
      }
      if (this.inZone(s.from, x, z) && coupled) {
        if (stopped) {
          s.zoneTimer += dt;
          if (s.zoneTimer >= LOAD_TIME) {
            s.cargoDamagePct = 0;
            s.phase = "toDeliver";
            s.zoneTimer = 0;
            s.elapsed = 0;
            s.targetDepot = s.to;
            s.activeDockBay = null;
            this.hintCooldown = 5;
            this.world.setActiveDepot(s.to.id);
            this.events.onDockingBayChanged?.(null, null);
            this.events.onMessage(`📦 已裝載 ${s.cargoZh} — 前往 ${s.to.nameZh}！`, "good");
            this.events.onLoaded(s);
            return false;
          }
        } else {
          s.zoneTimer = 0;
        }
      } else {
        s.zoneTimer = 0;
        for (const d of this.world.depots) {
          if (this.hintCooldown <= 0 && d.id !== s.from.id && stopped && this.inZone(d, x, z)) {
            this.events.onMessage(`這是${d.nameZh} — 先去${s.from.nameZh}裝貨`, "warn");
            this.hintCooldown = 4;
            break;
          }
        }
      }
    } else if (s.phase === "toDeliver") {
      s.targetDepot = s.to;
      const inside = this.inZone(s.to, x, z);
      if (!inside) {
        if (s.deliveryChoiceOpen) {
          s.deliveryChoiceOpen = false;
          this.events.onDeliveryChoiceClose?.();
        }
        this.choiceDismissedUntilExit = false;
        s.zoneTimer = 0;
        if (stopped) {
          for (const d of this.world.depots) {
            if (this.hintCooldown <= 0 && d.id !== s.to.id && this.inZone(d, x, z)) {
              this.events.onMessage(`卸貨區錯誤：這是${d.nameZh}，目的地是${s.to.nameZh}`, "warn");
              this.hintCooldown = 4;
              break;
            }
          }
        }
      } else if (coupled) {
        if (autopilotActive) {
          // Autopilot pulls in, stops, and auto-completes cleanly (preserves verify-headless.mjs!)
          if (stopped) {
            s.zoneTimer += dt;
            if (s.zoneTimer >= LOAD_TIME) {
              return this.completeDelivery("auto_skip", false, sim);
            }
          } else {
            s.zoneTimer = 0;
          }
        } else if (!s.deliveryChoiceOpen && !this.choiceDismissedUntilExit && Math.abs(speed) < 6.5) {
          // Manual driver entering destination depot -> open 3-tier ETS2 Delivery Parking Choice!
          s.deliveryChoiceOpen = true;
          this.events.onDeliveryChoiceOpen?.(s);
        }
      }
    } else if (s.phase === "docking" && s.activeDockBay) {
      s.targetDepot = s.to;
      const kpX = opts?.trailerKingpinX ?? x;
      const kpZ = opts?.trailerKingpinZ ?? z;
      const tYaw = opts?.trailerYaw ?? 0;
      const tc = getTrailerCenterWorld(kpX, kpZ, tYaw);
      const evRes = evaluateDocking(s.activeDockBay, tc.x, tc.z, tYaw, speed * 3.6);
      s.dockingEval = evRes;
      this.events.onDockingBayChanged?.(s.activeDockBay, evRes);
    }

    return false;
  }

  /** Projected penalties (NT$) against the current job if delivered now. */
  accruedPenaltyNT(sim?: SimSnapshotForJob): number {
    const gross = this.state.payment;
    return cargoPenaltyNT(gross, sim?.cargoDamagePct ?? this.state.cargoDamagePct)
      + fatiguePenaltyNT(gross, sim?.fatiguePct ?? 0)
      + Math.round(sim?.jobFinesNT ?? this.state.jobFinesNT);
  }

  acceptNextJob(): void {
    const completed = this.state.deliveriesCompleted;
    this.refreshMarket();
    this.newJob(undefined, undefined);
    this.state.deliveriesCompleted = completed;
    this.events.onMessage(
      `新工作：${this.state.cargoZh} ${this.state.from.nameZh} → ${this.state.to.nameZh}（NT$ ${this.state.payment.toLocaleString()}）`,
      "info",
    );
  }

  /**
   * Interact action (`E` / Enter / pad A-Cross):
   *  - At Quick Job pickup zone: accelerates loading cleanly
   *  - At Destination depot while stopped: opens 3-Tier Delivery Parking Choice overlay
   */
  interact(x: number, z: number, speed: number, coupled = true): boolean {
    const s = this.state;
    if (Math.abs(speed) >= STOP_SPEED) return false;
    if (s.phase === "toPickup" && !s.requiresPhysicalCoupling && coupled && this.inZone(s.from, x, z)) {
      s.zoneTimer = LOAD_TIME;
      return true;
    }
    if (s.phase === "toDeliver" && coupled && this.inZone(s.to, x, z)) {
      s.deliveryChoiceOpen = true;
      this.choiceDismissedUntilExit = false;
      this.events.onDeliveryChoiceOpen?.(s);
      return true;
    }
    return false;
  }

  getState(): JobState { return this.state; }
  zoneRadius(): number { return ZONE_RADIUS; }
  isLoadingOrUnloading(): boolean {
    return this.state.zoneTimer > 0.05 && (this.state.phase === "toPickup" || this.state.phase === "toDeliver");
  }
}
