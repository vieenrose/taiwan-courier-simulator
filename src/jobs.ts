import type { World, DepotDef } from "./world";

export type JobPhase = "toPickup" | "loading" | "toDeliver" | "unloading" | "summary";

export interface JobState {
  phase: JobPhase;
  cargoZh: string; cargoEn: string;
  from: DepotDef; to: DepotDef;
  payment: number; distanceM: number; distanceKmShown: number;
  elapsed: number; zoneTimer: number;
  lastPayment: number; lastBonus: number; lastTime: number;
  targetDepot: DepotDef;
  deliveriesCompleted: number;
}

export interface JobEvents {
  onMessage: (msg: string, kind?: "info" | "good" | "warn") => void;
  onLoaded: (job: JobState) => void;
  onDelivered: (job: JobState) => void;
}

const CARGOS: [string, string][] = [
  ["冷凍漁獲", "Frozen seafood catch"],
  ["水泥", "Cement"],
  ["砂石建材", "Sand, gravel & building materials"],
  ["稻米", "Rice"],
  ["冷鏈民生箱貨", "Cold-chain grocery boxes"],
  ["紙箱家電", "Boxed goods & appliances"],
  ["當季水果", "Seasonal fruit"],
  ["高山茶葉", "High-mountain tea"],
  ["咖啡豆", "Coffee beans"],
  ["花卉", "Flowers"],
];

const ZONE_RADIUS = 12.5;
const STOP_SPEED = 0.6;
const LOAD_TIME = 1.4;

/** World metres are compressed for display/payments: 1 world m ≈ 40 "map metres". */
export const DISTANCE_SCALE_KM = 0.04;

export class Jobs {
  world: World;
  events: JobEvents;
  state!: JobState;
  money = 0;
  private rngState = 987654321;
  private hintCooldown = 0;

  constructor(world: World, events: JobEvents) {
    this.world = world;
    this.events = events;
    this.newJob(world.depots[0], world.depots[1]);
  }

  private rand(): number {
    // deterministic-ish LCG so runs are reproducible in tests, still varied
    this.rngState = (this.rngState * 1103515245 + 12345) & 0x7fffffff;
    return this.rngState / 0x7fffffff;
  }

  private makeState(from: DepotDef, to: DepotDef): JobState {
    const distanceM = this.world.arcDistance(from.sampleIndex, to.sampleIndex);
    const distanceKmShown = distanceM * DISTANCE_SCALE_KM;
    const payment = Math.round((850 + distanceKmShown * 95) / 10) * 10;
    const cargo = CARGOS[Math.floor(this.rand() * CARGOS.length)];
    return {
      phase: "toPickup",
      cargoZh: cargo[0], cargoEn: cargo[1],
      from, to, payment, distanceM, distanceKmShown,
      elapsed: 0, zoneTimer: 0,
      lastPayment: 0, lastBonus: 0, lastTime: 0,
      targetDepot: from,
      deliveriesCompleted: 0,
    };
  }

  newJob(from?: DepotDef, to?: DepotDef) {
    const completed = this.state?.deliveriesCompleted ?? 0;
    let f = from; let t = to;
    if (!f) {
      const pool = this.world.depots;
      f = pool[Math.floor(this.rand() * pool.length)];
    }
    if (!t || t.id === f.id) {
      const others = this.world.depots.filter((d) => d.id !== f!.id);
      t = others[Math.floor(this.rand() * others.length)];
    }
    const prevCompleted = this.state?.deliveriesCompleted ?? this.moneyDeliveries();
    void prevCompleted;
    const s = this.makeState(f, t);
    s.deliveriesCompleted = completed;
    this.hintCooldown = 5;
    this.state = s;
    this.world.setActiveDepot(f.id);
  }

  private moneyDeliveries(): number { return 0; }

  inZone(depot: DepotDef, x: number, z: number): boolean {
    const dx = x - depot.zoneCenter.x, dz = z - depot.zoneCenter.z;
    return dx * dx + dz * dz <= ZONE_RADIUS * ZONE_RADIUS;
  }

  /** Returns true when a delivery was just completed this step. */
  update(dt: number, x: number, z: number, speed: number): boolean {
    const s = this.state;
    if (s.phase === "summary") return false;
    this.hintCooldown = Math.max(0, this.hintCooldown - dt);
    s.elapsed += dt;
    const stopped = Math.abs(speed) < STOP_SPEED;

    if (s.phase === "toPickup") {
      s.targetDepot = s.from;
      if (this.inZone(s.from, x, z)) {
        if (stopped) {
          s.zoneTimer += dt;
          if (s.zoneTimer >= LOAD_TIME) {
            s.phase = "toDeliver";
            s.zoneTimer = 0;
            s.elapsed = 0;
            s.targetDepot = s.to;
            this.hintCooldown = 5;
            this.world.setActiveDepot(s.to.id);
            this.events.onMessage(`已裝載 ${s.cargoZh} — 前往 ${s.to.nameZh}！`, "good");
            this.events.onLoaded(s);
            return false;
          }
        } else {
          s.zoneTimer = 0;
        }
      } else {
        s.zoneTimer = 0;
        // stopped in the wrong depot: gentle hint, never completes anything
        for (const d of this.world.depots) {
          if (this.hintCooldown <= 0 && d.id !== s.from.id && stopped && this.inZone(d, x, z)) {
            this.events.onMessage(`這是${d.nameZh} — 先去${s.from.nameZh}裝貨`, "warn");
            break;
          }
        }
      }
    } else if (s.phase === "loading") {
      // folded into toPickup timer (kept for state-name completeness)
    } else if (s.phase === "toDeliver") {
      s.targetDepot = s.to;
      if (this.inZone(s.to, x, z)) {
        if (stopped) {
          s.zoneTimer += dt;
          if (s.zoneTimer >= LOAD_TIME) {
            // delivered!
            const parTime = Math.max(25, s.distanceM / 11);
            const bonus = s.elapsed < parTime ? 400 : 0;
            s.lastBonus = bonus;
            s.lastTime = s.elapsed;
            s.lastPayment = s.payment + bonus;
            this.money += s.lastPayment;
            s.deliveriesCompleted += 1;
            s.phase = "summary";
            s.zoneTimer = 0;
            this.world.setActiveDepot(null);
            this.events.onMessage(`送達 ${s.to.nameZh}！NT$ ${s.lastPayment.toLocaleString()}`, "good");
            this.events.onDelivered(s);
            return true;
          }
        } else {
          s.zoneTimer = 0;
        }
      } else {
        s.zoneTimer = 0;
        if (stopped) {
          for (const d of this.world.depots) {
            if (this.hintCooldown <= 0 && d.id !== s.to.id && this.inZone(d, x, z)) {
              this.events.onMessage(`卸貨區錯誤：這是${d.nameZh}，目的地是${s.to.nameZh}`, "warn");
              break;
            }
          }
        }
      }
    }
    return false;
  }

  acceptNextJob() {
    const completed = this.state.deliveriesCompleted;
    this.newJob(undefined, undefined);
    this.state.deliveriesCompleted = completed;
    this.events.onMessage(`新工作：${this.state.cargoZh} ${this.state.from.nameZh} → ${this.state.to.nameZh}`, "info");
  }

  /**
   * Interact action (Enter / E / pad A-Cross): when stopped inside the active
   * zone it confirms loading/unloading immediately. Returns true if it applied.
   * Never completes anything from the wrong zone or while moving.
   */
  interact(x: number, z: number, speed: number): boolean {
    const s = this.state;
    if (Math.abs(speed) >= STOP_SPEED) return false;
    if (s.phase === "toPickup" && this.inZone(s.from, x, z)) { s.zoneTimer = LOAD_TIME; return true; }
    if (s.phase === "toDeliver" && this.inZone(s.to, x, z)) { s.zoneTimer = LOAD_TIME; return true; }
    return false;
  }

  getState(): JobState { return this.state; }
  zoneRadius(): number { return ZONE_RADIUS; }
  isLoadingOrUnloading(): boolean {
    return this.state.zoneTimer > 0.05 && (this.state.phase === "toPickup" || this.state.phase === "toDeliver");
  }
}
