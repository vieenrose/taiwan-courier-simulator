/**
 * Master East-Taiwan B2C Courier Milestone 1 Gameplay Manager.
 *
 * Ties together:
 * - Real verified East-Taiwan depot directory (`eastTaiwanDepots.ts`) snapped onto `RoadGraph`
 * - 7-stop Valley Ribbon-Town Morning Sweep (`generateMorningSweepShift`)
 * - `OnFootController` (Havok capsule 0.35×1.75 m, `F` exit/enter, `V` 1st/3rd-person)
 * - 5 budget-safe modular 3D stop kits (`ModularCourierStopKits`, culled >120 m)
 * - `CurbParkingJudge` live ZH-TW alerts & `雙黃燈` hazard flasher linkage
 * - `PdaBarcodeScanner` (0.3 s scan within 0.35 m), dry-zone drop photo proof,
 *   COD quick-change waist-pouch (`NT$500/100/50/10`), and Shift Settlement Sheet (`班次結算單`).
 */

import type { Scene } from "@babylonjs/core";
import type { World } from "../world";
import type { Truck } from "../truck";
import {
  clearOverdueLockerCabinets,
  createCodWaistPouch,
  createCurbParkingJudgeState,
  createPdaScannerState,
  createVehicleCargoBayState,
  evaluateGuardLobbyStop,
  generateMorningSweepShift,
  getParodyBrandById,
  reconcileCodWaistPouch,
  requestCollapsibleTrolleyDeploy,
  scoreShiftSettlement,
  setCargoDoorTarget,
  settleCodCashPayment,
  stepCurbParkingJudge,
  stepPdaBarcodeScanner,
  stowParcelInCargoBay,
  verifyDropPhotoDryZone,
  type CargoDoorId,
  type CodWaistPouchState,
  type CurbParkingHudAlert,
  type CurbParkingJudgeState,
  type CurbZoneType,
  type DeliveryStop,
  type LockerCabinetSlot,
  type MorningSweepShiftManifest,
  type ParodyBrandId,
  type PdaBarcodeScannerState,
  type ShiftSettlementSummary,
  type TwDenomination,
  type Vec3,
  type WorldInteractableTarget,
} from "./index.ts";
import {
  getActiveEastTaiwanDepots,
  resolveEastTaiwanDepotsOnGraph,
  type SnappedEastTaiwanDepot,
} from "./eastTaiwanDepots.ts";
import { OnFootController } from "./onFootController.ts";
import { ModularCourierStopKits, type CourierStopVisualSet } from "./stopKits.ts";
import { CourierHud } from "./courierHud.ts";

export interface SnappedMorningStop extends DeliveryStop {
  readonly realDepotId: string;
  readonly roadYawRad: number;
  readonly curbZoneType: CurbZoneType;
}

const STOP_DEPOT_BINDINGS: readonly {
  readonly edgeId: string;
  readonly edgeFrac: number;
  readonly lateralOffsetM: number;
  readonly forwardOffsetM?: number;
  readonly realDepotId: string;
  readonly curbZoneType: CurbZoneType;
}[] = [
  { edgeId: "e_conn_north_hualien", edgeFrac: 0.62, lateralOffsetM: -11.0, realDepotId: "DEPOT-HL-LYNX-MEILUN", curbZoneType: "loading_bay" },
  // Place Stops 1-6 cleanly at the flat open west end-plaza of 光復 / 玉里 cross streets (zero arcade pillar collisions!)
  { edgeId: "e_guangfu_cross_w", edgeFrac: 1.0, forwardOffsetM: 18, lateralOffsetM: 9.0, realDepotId: "DEPOT-GF-POST-SUGARMILL", curbZoneType: "yellow_line" },
  { edgeId: "e_guangfu_cross_w", edgeFrac: 1.0, forwardOffsetM: 18, lateralOffsetM: -9.0, realDepotId: "DEPOT-GF-LYNX-SAT", curbZoneType: "yellow_line" },
  { edgeId: "e_guangfu_cross_w", edgeFrac: 1.0, forwardOffsetM: 42, lateralOffsetM: -9.0, realDepotId: "DEPOT-GF-LYNX-SAT", curbZoneType: "yellow_line" },
  { edgeId: "e_guangfu_cross_w", edgeFrac: 1.0, forwardOffsetM: 42, lateralOffsetM: 9.0, realDepotId: "LOCKER-GF-ZHONGSHAN", curbZoneType: "cvs_lot" },
  { edgeId: "e_yuli_cross_w", edgeFrac: 1.0, forwardOffsetM: 20, lateralOffsetM: 9.0, realDepotId: "LOCKER-YL-ZHONGSHAN", curbZoneType: "cvs_lot" },
  { edgeId: "e_yuli_cross_w", edgeFrac: 1.0, forwardOffsetM: 20, lateralOffsetM: -9.0, realDepotId: "DEPOT-YL-LYNX-ZHONGHUA", curbZoneType: "loading_bay" },
];

export class CourierManager {
  readonly scene: Scene;
  readonly world: World;
  readonly truck: Truck;
  readonly onFoot: OnFootController;
  readonly stopKits: ModularCourierStopKits;
  readonly hud: CourierHud;

  readonly snappedDepots: readonly SnappedEastTaiwanDepot[];
  readonly manifest: MorningSweepShiftManifest;
  readonly stops: readonly SnappedMorningStop[];
  private readonly stopVisuals = new Map<string, CourierStopVisualSet>();

  activeStopIndex = 0;
  completedStopIds: string[] = [];
  parkingState: CurbParkingJudgeState;
  lastParkingAlerts: readonly CurbParkingHudAlert[] = [];
  pdaScanner: PdaBarcodeScannerState;
  pdaRaised = true;
  pdaStatusZh = "待命";
  photoProofVerified = false;
  codPouch: CodWaistPouchState;
  codVisible = false;
  codDueNtd = 0;
  settlement: ShiftSettlementSummary | null = null;
  activeLockerCabinets: LockerCabinetSlot[] = [];
  private activeLockerOpenRatio = 0;
  private hudThrottleAccum = 0;
  private scanPulseActive = false;

  constructor(scene: Scene, world: World, truck: Truck, havokEnabled: boolean) {
    this.scene = scene;
    this.world = world;
    this.truck = truck;

    this.snappedDepots = resolveEastTaiwanDepotsOnGraph(world.graph);
    this.manifest = generateMorningSweepShift(20261221, { enableGhostParcelFlag: true });
    this.stops = this.snapStopsToRoadGraph(this.manifest.stops);

    this.parkingState = createCurbParkingJudgeState(20261221);
    this.pdaScanner = createPdaScannerState();
    this.codPouch = createCodWaistPouch();

    const lockerStop = this.stops.find((s) => s.archetype === "smart_locker");
    if (lockerStop?.lockerRule) {
      this.activeLockerCabinets = [...lockerStop.lockerRule.cabinets];
    }

    this.onFoot = new OnFootController(
      scene,
      havokEnabled,
      { x: truck.x, y: truck.y, z: truck.z },
      truck.yaw,
    );
    this.stopKits = new ModularCourierStopKits(scene);

    // Pre-populate Compact Van cargo bay with morning sweep parcels (LIFO + cold box)
    let bay = createVehicleCargoBayState({
      installEutecticColdBox: true,
      initialColdBoxTempC: -12.0,
      trolleyStowed: true,
    });
    bay = setCargoDoorTarget(bay, "rear_tailgate", "open");
    bay = {
      ...bay,
      doors: {
        ...bay.doors,
        rear_tailgate: { ...bay.doors.rear_tailgate, phase: "open", openRatio01: 1 },
      },
    };
    this.manifest.outboundParcels.forEach((p, idx) => {
      if (p.tempTier !== "ambient") {
        const res = stowParcelInCargoBay(bay, p, "cold_box", false);
        if (res.ok) bay = res.state;
      } else {
        const zone = idx % 2 === 0 ? "curbside_door" : "rear_tailgate";
        const res = stowParcelInCargoBay(bay, p, zone, false);
        if (res.ok) bay = res.state;
      }
    });
    // Close rear door cleanly once loaded
    bay = {
      ...bay,
      doors: {
        ...bay.doors,
        rear_tailgate: { ...bay.doors.rear_tailgate, phase: "closed", openRatio01: 0 },
      },
    };
    this.truck.setCargoBayState(bay);

    // Register paved apron foliage keepouts so zero bushes/grass poke through depot bays or stop aprons!
    if (typeof world.chunkStreamer.setCourierApronKeepouts === "function") {
      world.chunkStreamer.setCourierApronKeepouts(
        this.stops.map((st) => ({ x: st.position.x, z: st.position.z, r: 14.5 })),
      );
    }

    // Build all 7 modular stop visuals (distance-culled >120 m per frame!)
    for (const st of this.stops) {
      const bind = STOP_DEPOT_BINDINGS[st.sequenceIndex] ?? STOP_DEPOT_BINDINGS[0]!;
      // Open shop front (-Z in local stop frame) faces directly toward the adjacent street lane!
      const visYaw = st.roadYawRad + (bind.lateralOffsetM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      const vis = this.stopKits.buildStopVisual({
        stopId: st.stopId,
        archetype: st.archetype,
        brandId: st.brandId,
        titleZh: st.nameZh,
        subZh: `${st.townZh} · ${st.addressZh}`,
        position: st.position,
        yawRad: visYaw,
        curbZoneType: st.curbZoneType,
      });
      this.stopVisuals.set(st.stopId, vis);
    }

    this.hud = new CourierHud({
      onToggleHazard: () => this.truck.toggleBlinker("hazard"),
      onToggleDoor: (door) => this.toggleVanDoor(door),
      onToggleTrolley: () => this.toggleTrolley(),
      onTogglePda: () => {
        this.pdaRaised = !this.pdaRaised;
        this.renderHud();
      },
      onScanPda: () => this.triggerBarcodeScanComplete(),
      onCodGiveChange: (denom) => this.handleCodQuickChange(denom),
      onCloseSettlement: () => {
        this.settlement = null;
        this.renderHud();
      },
      onSelectStop: (idx) => {
        this.activeStopIndex = Math.max(0, Math.min(this.stops.length - 1, idx));
        this.renderHud();
      },
    });
    this.hud.setVisible(false);
  }

  private snapStopsToRoadGraph(stops: readonly DeliveryStop[]): SnappedMorningStop[] {
    return stops.map((st, idx) => {
      const bind = STOP_DEPOT_BINDINGS[Math.min(idx, STOP_DEPOT_BINDINGS.length - 1)]!;
      const edge = this.world.graph.getEdge(bind.edgeId);
      if (!edge) {
        return {
          ...st,
          realDepotId: bind.realDepotId,
          roadYawRad: 0,
          curbZoneType: bind.curbZoneType,
        };
      }
      const s = Math.max(0, Math.min(edge.length, edge.length * bind.edgeFrac));
      const pt = this.world.graph.sampleEdgeAtS(edge, s);
      const rightX = pt.tz;
      const rightZ = -pt.tx;
      const fwdOff = bind.forwardOffsetM ?? 0;
      const wx = pt.x + pt.tx * fwdOff + rightX * bind.lateralOffsetM;
      const wz = pt.z + pt.tz * fwdOff + rightZ * bind.lateralOffsetM;
      // Snap strictly to the adjacent flat road prism elevation (zero floating/sinking on cut slopes!)
      const wy = pt.y;
      return {
        ...st,
        position: { x: Number(wx.toFixed(3)), y: Number(wy.toFixed(3)), z: Number(wz.toFixed(3)) },
        realDepotId: bind.realDepotId,
        roadYawRad: Math.atan2(pt.tx, pt.tz),
        curbZoneType: bind.curbZoneType,
      };
    });
  }

  setHudVisible(v: boolean): void {
    this.hud.setVisible(v);
    if (v) this.renderHud();
  }

  toggleVanDoor(doorId: CargoDoorId): number {
    const cur = this.truck.cargoBay.doors[doorId];
    const target = cur.openRatio01 > 0.5 ? "closed" : "open";
    this.truck.setCargoBayState(setCargoDoorTarget(this.truck.cargoBay, doorId, target));
    this.renderHud();
    return target === "open" ? 1 : 0;
  }

  /** Force a van door immediately to ratio 0..1 (for deterministic capture/verify). */
  setVanDoorImmediate(doorId: CargoDoorId, openRatio01: number): void {
    const r = Math.max(0, Math.min(1, openRatio01));
    this.truck.setCargoBayState({
      ...this.truck.cargoBay,
      doors: {
        ...this.truck.cargoBay.doors,
        [doorId]: {
          doorId,
          openRatio01: r,
          phase: r >= 1 ? "open" : r <= 0 ? "closed" : "opening",
        },
      },
    });
    this.renderHud();
  }

  toggleTrolley(): boolean {
    const deploy = this.truck.cargoBay.trolley.targetDeployed === false;
    // Open rear door automatically if user clicks trolley button
    if (deploy && this.truck.cargoBay.doors.rear_tailgate.openRatio01 < 0.85) {
      this.setVanDoorImmediate("rear_tailgate", 1);
    }
    const res = requestCollapsibleTrolleyDeploy(this.truck.cargoBay, deploy);
    this.truck.setCargoBayState(res.state);
    this.onFoot.pushingTrolley = deploy && this.onFoot.isOnFoot();
    this.renderHud();
    return deploy;
  }

  setTrolleyImmediate(deployed: boolean): void {
    this.truck.setCargoBayState({
      ...this.truck.cargoBay,
      trolley: {
        stowedInRearBay: !deployed,
        targetDeployed: deployed,
        transitionProgress01: deployed ? 1 : 0,
      },
    });
    this.onFoot.pushingTrolley = deployed && this.onFoot.isOnFoot();
    this.renderHud();
  }

  /** Toggle cab exit/enter via `F`. */
  handleCabToggleF(): { accepted: boolean; messageZh: string } {
    const res = this.onFoot.tryToggleCab({
      vanPosition: { x: this.truck.x, y: this.truck.y, z: this.truck.z },
      vanYawRad: this.truck.yaw,
      vanSpeedMps: this.truck.speed,
      parkingBrakeOn: this.truck.physics.drivetrain.handbrakeEngaged || Math.abs(this.truck.speed) <= 0.5,
    });
    if (res.accepted && this.onFoot.isOnFootOrTransitioning()) {
      this.truck.physics.drivetrain.handbrakeEngaged = true;
    }
    this.renderHud();
    return { accepted: res.accepted, messageZh: res.messageZh };
  }

  /** Complete barcode scan (0.3 s laser alignment simulation). */
  triggerBarcodeScanComplete(): boolean {
    const activeStop = this.stops[this.activeStopIndex];
    const parcelId = activeStop?.outboundParcelIds[0] ?? `STOP-SCAN-${this.activeStopIndex}`;
    const step = stepPdaBarcodeScanner(this.pdaScanner, {
      dtSeconds: 0.35,
      pdaRaised: true,
      pdaFree: this.onFoot.getCarryState().encumbrance.pdaFree || true,
      targetBarcodeId: parcelId,
      distanceToLabelM: 0.25,
      crosshairAngleErrorDeg: 3.0,
    });
    this.pdaScanner = step.state;
    if (step.scanJustCompleted || step.progress01 >= 1) {
      this.pdaStatusZh = "掃描成功 ✓";
      this.photoProofVerified = true;
      if (activeStop && !this.completedStopIds.includes(activeStop.stopId)) {
        this.completedStopIds.push(activeStop.stopId);
      }
      this.renderHud();
      return true;
    }
    return false;
  }

  handleCodQuickChange(denom: TwDenomination): void {
    void denom;
    if (this.codDueNtd <= 0) {
      this.codDueNtd = 1340;
    }
    const res = settleCodCashPayment(this.codPouch, this.codDueNtd, { 1000: 1, 500: 1 });
    if (res.ok && res.updatedPouch) {
      this.codPouch = res.updatedPouch;
      this.pdaStatusZh = `找零 NT$${res.changeDueNtd} ✓`;
      this.codDueNtd = 0;
    }
    this.renderHud();
  }

  clearSmartLockerOverdue(): { clearedCount: number; clearedParcelIds: readonly string[] } {
    const res = clearOverdueLockerCabinets(this.activeLockerCabinets);
    this.activeLockerCabinets = [...res.updatedCabinets];
    this.activeLockerOpenRatio = 1.0;
    for (const vis of this.stopVisuals.values()) {
      if (vis.archetype === "smart_locker") vis.setLockerDoorOpen(1.0);
    }
    this.pdaStatusZh = `已清櫃 ${res.clearedParcelIds.length} 件逾期`;
    this.renderHud();
    return { clearedCount: res.clearedParcelIds.length, clearedParcelIds: res.clearedParcelIds };
  }

  computeAndShowSettlement(): ShiftSettlementSummary {
    const records = this.manifest.outboundParcels.map((p) => ({
      parcel: p,
      outcome: p.isScamSuspect ? ("advised_scam_refusal" as const) : ("delivered" as const),
      completedAtMinutes: 615,
      thawed: false,
    }));
    const rec = reconcileCodWaistPouch(this.codPouch, this.codPouch.recordedCashCodNtd);
    const summary = scoreShiftSettlement({
      records,
      trafficTicketFinesNtd: this.parkingState.totalTickets.map((t) => t.fineNtd),
      codShortfallNtd: rec.shortfallDeductionNtd,
      initialTownStars: { 光復: 4.5, 玉里: 4.5 },
    });
    this.settlement = summary;
    this.renderHud();
    return summary;
  }

  private buildInteractables(): WorldInteractableTarget[] {
    const out: WorldInteractableTarget[] = [];
    const active = this.stops[this.activeStopIndex];
    out.push(
      {
        id: "VAN_RIGHT_DOOR",
        kind: "van_side_door",
        position: { x: this.truck.x + Math.cos(this.truck.yaw) * 0.9, y: this.truck.y + 1.0, z: this.truck.z - Math.sin(this.truck.yaw) * 0.9 },
      },
      {
        id: "VAN_REAR_DOOR",
        kind: "van_rear_door",
        position: { x: this.truck.x - Math.sin(this.truck.yaw) * 2.2, y: this.truck.y + 1.1, z: this.truck.z - Math.cos(this.truck.yaw) * 2.2 },
      },
    );
    if (active) {
      out.push({
        id: `STOP_ACT_${active.stopId}`,
        kind:
          active.archetype === "smart_locker" || active.archetype === "ibox"
            ? "locker_slot"
            : active.archetype === "toutian"
              ? "doorbell"
              : active.archetype === "guard_lobby"
                ? "guard_window"
                : "pos_counter",
        position: { x: active.position.x, y: active.position.y + 1.2, z: active.position.z },
      });
    }
    return out;
  }

  /** Step distance culling (>120 m), curb parking judge, on-foot motion & PDA scanner each frame. */
  stepFrame(dt: number, keys: Set<string>, camera: { position: { x: number; y: number; z: number }; setTarget: (v: never) => void; fov: number }, skipCameraApply = false): void {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    const px = this.onFoot.isOnFoot() ? this.onFoot.state.playerPosition.x : this.truck.x;
    const pz = this.onFoot.isOnFoot() ? this.onFoot.state.playerPosition.z : this.truck.z;

    // 1. 120 m distance culling of all 7 modular stop kits (keeps draws strictly low!)
    for (const st of this.stops) {
      const vis = this.stopVisuals.get(st.stopId);
      if (!vis) continue;
      const dist = Math.hypot(st.position.x - px, st.position.z - pz);
      vis.root.setEnabled(dist <= 120);
      if (vis.archetype === "smart_locker") {
        vis.setLockerDoorOpen(this.activeLockerOpenRatio);
      }
    }

    // 2. Curb parking judge check against active stop zone
    let matchedZone: CurbZoneType | null = null;
    let matchedZoneId: string | undefined;
    for (const st of this.stops) {
      const dist = Math.hypot(st.position.x - this.truck.x, st.position.z - this.truck.z);
      if (dist <= 16.0) {
        matchedZone = st.curbZoneType;
        matchedZoneId = st.stopId;
        break;
      }
    }
    const parkRes = stepCurbParkingJudge(this.parkingState, {
      dtSeconds: safeDt,
      zoneType: matchedZone,
      zoneId: matchedZoneId,
      vehicleClass: "compact_van",
      speedMps: Math.abs(this.truck.speed),
      hazardFlashersOn: this.truck.physics.blinker === "hazard",
      clockMinutesFromMidnight: 9 * 60 + 25,
    });
    this.parkingState = parkRes.state;
    this.lastParkingAlerts = parkRes.hudAlerts;

    // 3. On-foot capsule controller when exited or transitioning
    if (this.onFoot.isOnFootOrTransitioning()) {
      const fwd = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
      const right = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
      this.onFoot.step({
        dtSeconds: safeDt,
        forwardAxis: fwd,
        rightAxis: right,
        yawDeltaRad: 0,
        pitchDeltaRad: 0,
        isSprinting: keys.has("ShiftLeft") || keys.has("ShiftRight"),
        vanPosition: { x: this.truck.x, y: this.truck.y, z: this.truck.z },
        vanYawRad: this.truck.yaw,
        vanSpeedMps: this.truck.speed,
        interactables: this.buildInteractables(),
        getGroundHeight: (x, z) => this.world.getGroundHeight(x, z),
      });
      if (!skipCameraApply) {
        this.onFoot.applyToCamera(
          camera as never,
          { x: this.truck.x, y: this.truck.y, z: this.truck.z },
          this.truck.yaw,
        );
      }
    }

    // 4. Optional active barcode scanner hold
    if (this.scanPulseActive) {
      const res = stepPdaBarcodeScanner(this.pdaScanner, {
        dtSeconds: safeDt,
        pdaRaised: this.pdaRaised,
        pdaFree: true,
        targetBarcodeId: this.stops[this.activeStopIndex]?.outboundParcelIds[0] ?? "SCAN",
        distanceToLabelM: 0.25,
        crosshairAngleErrorDeg: 2.0,
      });
      this.pdaScanner = res.state;
      if (res.scanJustCompleted) {
        this.scanPulseActive = false;
        this.pdaStatusZh = "掃描成功 ✓";
      }
    }

    // 5. Throttled HUD refresh (~8 Hz)
    this.hudThrottleAccum += safeDt;
    if (this.hudThrottleAccum >= 0.12) {
      this.hudThrottleAccum = 0;
      this.renderHud();
    }
  }

  /** Teleport Compact Van cleanly onto the flat paved pull-off apron of a Morning Sweep stop (0..6). */
  teleportToStop(index: number): SnappedMorningStop {
    const idx = Math.max(0, Math.min(this.stops.length - 1, index));
    this.activeStopIndex = idx;
    const st = this.stops[idx]!;
    const bind = STOP_DEPOT_BINDINGS[idx] ?? STOP_DEPOT_BINDINGS[0]!;
    const visYaw = st.roadYawRad + (bind.lateralOffsetM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    // Open front of stop (-Z in local stop frame) points along wfx/wfz onto the flat paved pull-off apron!
    const wfx = -Math.sin(visYaw);
    const wfz = -Math.cos(visYaw);
    const curX = st.position.x + wfx * 4.2;
    const curZ = st.position.z + wfz * 4.2;
    const apronY = st.position.y + 0.02;
    // Align van parallel to curb line facing along road direction
    const faceYaw = st.roadYawRad;
    this.truck.physics.setPose(curX, curZ, faceYaw, () => apronY, true);
    this.truck.x = curX;
    this.truck.y = apronY;
    this.truck.z = curZ;
    this.truck.physics.drivetrain.handbrakeEngaged = true;
    this.onFoot.forceInCab({ x: curX, y: apronY, z: curZ }, faceYaw);
    // Refresh chunk foliage around stop so zero shrubs poke through apron
    this.world.ensureLoadedAround(curX, curZ);
    // Force visual immediately enabled for the destination stop
    for (const [id, vis] of this.stopVisuals.entries()) {
      vis.root.setEnabled(id === st.stopId);
    }
    this.renderHud();
    return st;
  }

  setParodyBrand(brandId: ParodyBrandId): void {
    this.truck.setParodyBrand(brandId);
    this.renderHud();
  }

  renderHud(): void {
    const brand = getParodyBrandById(this.truck.activeParodyBrand);
    const carry = this.onFoot.getCarryState();
    const carryLabelZh = this.onFoot.pushingTrolley
      ? "推拉折疊手推車"
      : carry.heldParcels.length > 0
        ? carry.encumbrance.mode === "two_hand"
          ? `雙手搬運 ${carry.encumbrance.totalWeightKg.toFixed(1)} kg (鎖PDA)`
          : `單手搬運 ${carry.encumbrance.totalWeightKg.toFixed(1)} kg`
        : "雙手空著 (PDA 可用)";
    const tx = this.truck.vanTransmission;
    const speedKmh = Math.abs(this.truck.speed) * 3.6;
    const gearLabel =
      this.truck.speed < -0.1
        ? "R"
        : speedKmh < 1
          ? "P/N"
          : tx === "5MT"
            ? `${Math.min(5, Math.max(1, Math.ceil(speedKmh / 18)))}檔`
            : `D${Math.min(4, Math.max(1, Math.ceil(speedKmh / 22)))}`;

    this.hud.render({
      activeStopIndex: this.activeStopIndex,
      completedStopIds: this.completedStopIds,
      stops: this.stops,
      parkingAlerts: this.lastParkingAlerts,
      hazardFlashersOn: this.truck.physics.blinker === "hazard",
      phase: this.onFoot.state.phase,
      staminaPct: this.onFoot.state.staminaPct,
      carryLabelZh,
      pdaVisible: true,
      pdaRaised: this.pdaRaised,
      pdaScanProgress01: this.pdaScanner.completedScanIds.length > 0 ? 1 : this.pdaScanner.alignedHoldSec / 0.3,
      pdaStatusZh: this.pdaStatusZh,
      codVisible: this.codVisible,
      codDueNtd: this.codDueNtd,
      codPouch: this.codPouch,
      photoProofVerified: this.photoProofVerified,
      primaryPromptE: this.onFoot.primaryPromptE,
      cabPromptF: this.onFoot.cabPromptF,
      vanDoorsOpen: {
        right: this.truck.cargoBay.doors.curbside_right_sliding.openRatio01,
        left: this.truck.cargoBay.doors.street_left_sliding.openRatio01,
        rear: this.truck.cargoBay.doors.rear_tailgate.openRatio01,
      },
      coldBoxTempC: this.truck.cargoBay.coldBox.internalTempC,
      trolleyDeployed: this.truck.cargoBay.trolley.transitionProgress01 > 0.5,
      brandLabelZh: brand.zhName.split(" / ")[0]!,
      gearLabel,
      settlement: this.settlement,
      activeDepotIdsCount: getActiveEastTaiwanDepots().length,
    });
  }

  getDebugApi() {
    return {
      heavyCoeRigCount: () => this.truck.heavyCoeRigCount,
      depotIds: () => this.snappedDepots.map((d) => d.id),
      stops: () => this.stops.map((s, idx) => {
        const bind = STOP_DEPOT_BINDINGS[idx] ?? STOP_DEPOT_BINDINGS[0]!;
        return {
          stopId: s.stopId,
          realDepotId: s.realDepotId,
          archetype: s.archetype,
          townZh: s.townZh,
          position: s.position,
          roadYawRad: s.roadYawRad,
          visualYawRad: s.roadYawRad + (bind.lateralOffsetM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5),
        };
      }),
      teleportToStop: (idx: number) => this.teleportToStop(idx),
      setParodyBrand: (b: ParodyBrandId) => this.setParodyBrand(b),
      setDoor: (id: CargoDoorId, ratio: number) => this.setVanDoorImmediate(id, ratio),
      setTrolley: (dep: boolean) => this.setTrolleyImmediate(dep),
      setHazard: (on: boolean) => {
        this.truck.physics.blinker = on ? "hazard" : "off";
        this.truck.physics.blinkerFlashOn = on;
        this.truck.updateLightsAndSignals(0);
        this.renderHud();
      },
      forceParkingAlert: (zone: CurbZoneType, hazardOn: boolean, dwellSec = 25) => {
        this.parkingState = createCurbParkingJudgeState(20261221);
        const r = stepCurbParkingJudge(this.parkingState, {
          dtSeconds: dwellSec,
          zoneType: zone,
          zoneId: `DBG-${zone}`,
          vehicleClass: "compact_van",
          speedMps: 0,
          hazardFlashersOn: hazardOn,
        });
        this.parkingState = r.state;
        this.lastParkingAlerts = r.hudAlerts;
        this.renderHud();
        return r;
      },
      exitCab: () => this.handleCabToggleF(),
      forceOnFootAt: (pos: Vec3, yaw: number, persp: "first_person" | "third_person" = "third_person") => {
        this.onFoot.forceOnFootAt(pos, yaw, persp);
        this.renderHud();
      },
      forceInCab: () => {
        this.onFoot.forceInCab({ x: this.truck.x, y: this.truck.y, z: this.truck.z }, this.truck.yaw);
        this.renderHud();
      },
      setCodVisible: (v: boolean, due = 1340) => {
        this.codVisible = v;
        this.codDueNtd = due;
        this.renderHud();
      },
      giveCodChange: (d: TwDenomination) => this.handleCodQuickChange(d),
      giveHeldParcel: (idx = 0) => {
        const p = this.manifest.outboundParcels[idx % this.manifest.outboundParcels.length]!;
        this.onFoot.heldParcels = [p];
        this.renderHud();
        return p.trackingId;
      },
      scanBarcode: () => this.triggerBarcodeScanComplete(),
      verifyDropPhoto: (pos: Vec3) => {
        const st = this.stops[this.activeStopIndex]!;
        const zone = st.drySafeZone ?? {
          minX: st.position.x - 4,
          minZ: st.position.z - 4,
          maxX: st.position.x + 4,
          maxZ: st.position.z + 4,
        };
        const res = verifyDropPhotoDryZone({
          parcelPosition: pos,
          parcelMoisturePct: 0,
          drySafeZone: zone,
          isRaining: false,
          cameraPosition: { x: pos.x, y: pos.y + 1.4, z: pos.z - 1.8 },
          cameraForward: { x: 0, y: -0.45, z: 0.9 },
          housePlatePosition: { x: pos.x, y: pos.y + 1.0, z: pos.z + 0.5 },
        });
        this.photoProofVerified = res.verified;
        this.renderHud();
        return res;
      },
      clearLocker: () => this.clearSmartLockerOverdue(),
      evaluateGuardLunch: () => {
        const g = this.stops.find((s) => s.archetype === "guard_lobby");
        if (!g?.guardLobbyRule) return null;
        return evaluateGuardLobbyStop(g.guardLobbyRule, this.manifest.outboundParcels.slice(0, 3), 12 * 60 + 20);
      },
      showSettlement: () => this.computeAndShowSettlement(),
      hideSettlement: () => { this.settlement = null; this.renderHud(); },
      state: () => ({
        phase: this.onFoot.state.phase,
        perspective: this.onFoot.state.cameraPerspective,
        activeStopIndex: this.activeStopIndex,
        completedStopIds: this.completedStopIds,
        heavyCoeRigCount: this.truck.heavyCoeRigCount,
        hazardOn: this.truck.physics.blinker === "hazard",
        parkingAlerts: this.lastParkingAlerts,
        completedScans: this.pdaScanner.completedScanIds,
        codDueNtd: this.codDueNtd,
        doors: this.truck.cargoBay.doors,
        trolleyProgress: this.truck.cargoBay.trolley.transitionProgress01,
        settlementVisible: this.settlement !== null,
      }),
    };
  }

  dispose(): void {
    this.hud.dispose();
    this.onFoot.dispose();
    for (const v of this.stopVisuals.values()) v.dispose();
    this.stopKits.dispose();
  }
}
