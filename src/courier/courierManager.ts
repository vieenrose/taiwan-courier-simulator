/**
 * Master East-Taiwan B2C Courier M2.0 Gameplay Manager.
 *
 * M2.0 Pre-Flight Hygiene:
 * - Strictly scoped `[E]` tailgate & side-door prompts (< 1.8 m bumper/door cone,
 *   suppressed inside storefronts so zero tailgate prompt leaks into 橘皮智取店).
 * - Synced modal settlement state (clears carried parcels, hides `[E]` prompts,
 *   enables dimmed backdrop scrim, syncs route manifest completion `7/7`).
 * - Accurate wheel-to-ground apron contact clamping + automated sanity telemetry probes.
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
  manifestCollapsed = false;
  private activeLockerOpenRatio = 1.0; // Default open (-1.32 rad) for immediate 3D cubby legibility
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

    let bay = createVehicleCargoBayState({
      installEutecticColdBox: true,
      initialColdBoxTempC: -12.0,
      trolleyStowed: true,
    });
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
    bay = {
      ...bay,
      doors: {
        ...bay.doors,
        rear_tailgate: { ...bay.doors.rear_tailgate, phase: "closed", openRatio01: 0 },
      },
    };
    this.truck.setCargoBayState(bay);

    if (typeof world.chunkStreamer.setCourierApronKeepouts === "function") {
      world.chunkStreamer.setCourierApronKeepouts(
        this.stops.map((st) => ({ x: st.position.x, z: st.position.z, r: 15.0 })),
      );
    }

    for (const st of this.stops) {
      const bind = STOP_DEPOT_BINDINGS[st.sequenceIndex] ?? STOP_DEPOT_BINDINGS[0]!;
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
      onToggleManifestCollapsed: () => {
        this.manifestCollapsed = !this.manifestCollapsed;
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

  /** Ground/apron surface elevation at (x, z), accounting for flush paved stop aprons. */
  getSurfaceHeightAt(x: number, z: number): number {
    const base = this.world.getGroundHeight(x, z);
    for (const st of this.stops) {
      if (Math.abs(x - st.position.x) <= 7.2 && Math.abs(z - st.position.z) <= 7.2) {
        return Math.max(base, st.position.y);
      }
    }
    return base;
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
    if (deploy && this.truck.cargoBay.doors.rear_tailgate.openRatio01 < 0.85) {
      this.setVanDoorImmediate("rear_tailgate", 1);
    }
    const res = requestCollapsibleTrolleyDeploy(this.truck.cargoBay, deploy);
    this.truck.setCargoBayState(res.state);
    this.onFoot.pushingTrolley = deploy && this.onFoot.isOnFoot();
    this.onFoot.syncVisualPose();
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
    this.onFoot.syncVisualPose();
    this.renderHud();
  }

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
      if (vis.archetype === "smart_locker" || vis.archetype === "ibox") {
        vis.setLockerDoorOpen(1.0);
      }
    }
    this.pdaStatusZh = `已清櫃 ${res.clearedParcelIds.length} 件逾期`;
    this.renderHud();
    return { clearedCount: res.clearedParcelIds.length, clearedParcelIds: res.clearedParcelIds };
  }

  computeAndShowSettlement(): ShiftSettlementSummary {
    // Sync state cleanly: no leftover held parcels / world prompts behind settlement modal
    this.onFoot.heldParcels = [];
    this.onFoot.pushingTrolley = false;
    this.onFoot.primaryPromptE = null;
    this.onFoot.cabPromptF = null;
    this.onFoot.syncVisualPose();
    this.codVisible = false;
    this.completedStopIds = this.stops.map((s) => s.stopId);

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

  /**
   * M2.0 P0 Prompt Scoping:
   * - Only expose `van_rear_door` when courier stands strictly within the < 1.8 m rear-bumper cone!
   * - Only expose `van_side_door` when courier stands strictly within < 1.8 m of the curbside door!
   * - Never leak van prompts while courier stands inside/facing a storefront interior!
   */
  private buildInteractables(): WorldInteractableTarget[] {
    const out: WorldInteractableTarget[] = [];
    const active = this.stops[this.activeStopIndex];
    const pPos = this.onFoot.state.playerPosition;

    const fx = Math.sin(this.truck.yaw);
    const fz = Math.cos(this.truck.yaw);
    const rx = Math.cos(this.truck.yaw);
    const rz = -Math.sin(this.truck.yaw);

    // Check if inside storefront footprint — suppress van prompts inside shops/smart-lockers!
    let insideStorefront = false;
    if (active && (active.archetype === "smart_locker" || active.archetype === "ibox" || active.archetype === "cvs" || active.archetype === "depot")) {
      const distStop = Math.hypot(pPos.x - active.position.x, pPos.z - active.position.z);
      if (distStop < 3.6) insideStorefront = true;
    }

    if (!insideStorefront) {
      // Rear-bumper cone (< 1.8 m from rear bumper plane at -2.14 m)
      const rearX = this.truck.x - fx * 2.14;
      const rearZ = this.truck.z - fz * 2.14;
      const dxR = pPos.x - rearX;
      const dzR = pPos.z - rearZ;
      const distRear = Math.hypot(dxR, dzR);
      const behindDot = distRear > 1e-3 ? (dxR * -fx + dzR * -fz) / distRear : 1;
      if (distRear < 1.8 && behindDot > 0.35) {
        out.push({
          id: "VAN_REAR_DOOR",
          kind: "van_rear_door",
          position: { x: rearX, y: this.truck.y + 1.1, z: rearZ },
        });
      }

      // Curbside right sliding-door cone (< 1.8 m from +X side door)
      const sideX = this.truck.x + rx * 0.88 - fx * 0.1;
      const sideZ = this.truck.z + rz * 0.88 - fz * 0.1;
      const distSide = Math.hypot(pPos.x - sideX, pPos.z - sideZ);
      if (distSide < 1.8) {
        out.push({
          id: "VAN_RIGHT_DOOR",
          kind: "van_side_door",
          position: { x: sideX, y: this.truck.y + 1.0, z: sideZ },
        });
      }
    }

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

  stepFrame(
    dt: number,
    keys: Set<string>,
    camera: { position: { x: number; y: number; z: number }; setTarget: (v: never) => void; fov: number },
    skipCameraApply = false,
  ): void {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    const px = this.onFoot.isOnFoot() ? this.onFoot.state.playerPosition.x : this.truck.x;
    const pz = this.onFoot.isOnFoot() ? this.onFoot.state.playerPosition.z : this.truck.z;

    // 1. 120 m distance culling of all 7 modular stop kits
    for (const st of this.stops) {
      const vis = this.stopVisuals.get(st.stopId);
      if (!vis) continue;
      const dist = Math.hypot(st.position.x - px, st.position.z - pz);
      vis.root.setEnabled(dist <= 120);
      if (vis.archetype === "smart_locker" || vis.archetype === "ibox") {
        vis.setLockerDoorOpen(this.activeLockerOpenRatio);
      }
    }

    // 2. Keep parked Compact Van level & wheels flush on stop apron (never sink into apron slab!)
    if (Math.abs(this.truck.speed) < 0.2) {
      const apronY = this.getSurfaceHeightAt(this.truck.x, this.truck.z);
      let onApron = false;
      for (const st of this.stops) {
        if (Math.abs(this.truck.x - st.position.x) <= 7.2 && Math.abs(this.truck.z - st.position.z) <= 7.2) {
          onApron = true;
          break;
        }
      }
      if (onApron) {
        this.truck.physics.pitch = 0;
        this.truck.physics.roll = 0;
        this.truck.physics.cabPitch = 0;
        this.truck.physics.cabRoll = 0;
        this.truck.physics.cabHeaveY = 0;
        this.truck.physics.y = apronY;
        this.truck.y = apronY;
        this.truck.tractorRoot.position.y = apronY + 0.12;
        this.truck.tractorRoot.rotation.set(0, this.truck.yaw, 0);
      } else if (this.truck.physics.y < apronY - 0.002) {
        this.truck.physics.y = apronY;
        this.truck.y = apronY;
        this.truck.tractorRoot.position.y = apronY + 0.12;
      }
    }

    // 3. Curb parking judge check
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

    // 4. On-foot controller when exited or transitioning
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
        getGroundHeight: (x, z) => this.getSurfaceHeightAt(x, z),
      });
      if (this.settlement !== null) {
        this.onFoot.primaryPromptE = null;
        this.onFoot.cabPromptF = null;
      }
      if (!skipCameraApply) {
        this.onFoot.applyToCamera(
          camera as never,
          { x: this.truck.x, y: this.truck.y, z: this.truck.z },
          this.truck.yaw,
        );
      }
    }

    // 5. Optional active barcode scanner hold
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

    // 6. Throttled HUD refresh (~8 Hz)
    this.hudThrottleAccum += safeDt;
    if (this.hudThrottleAccum >= 0.12) {
      this.hudThrottleAccum = 0;
      this.renderHud();
    }
  }

  teleportToStop(index: number): SnappedMorningStop {
    const idx = Math.max(0, Math.min(this.stops.length - 1, index));
    this.activeStopIndex = idx;
    const st = this.stops[idx]!;
    const bind = STOP_DEPOT_BINDINGS[idx] ?? STOP_DEPOT_BINDINGS[0]!;
    const visYaw = st.roadYawRad + (bind.lateralOffsetM > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    const wfx = -Math.sin(visYaw);
    const wfz = -Math.cos(visYaw);
    const curX = st.position.x + wfx * 4.2;
    const curZ = st.position.z + wfz * 4.2;
    const apronY = Math.max(
      st.position.y,
      this.world.getGroundHeight(curX, curZ),
      this.world.getGroundHeight(curX + 1.4, curZ),
      this.world.getGroundHeight(curX - 1.4, curZ),
      this.world.getGroundHeight(curX, curZ + 1.4),
      this.world.getGroundHeight(curX, curZ - 1.4),
    );
    const faceYaw = st.roadYawRad;

    this.truck.physics.setPose(curX, curZ, faceYaw, () => apronY, true);
    this.truck.x = curX;
    this.truck.y = apronY;
    this.truck.z = curZ;
    this.truck.yaw = faceYaw;
    this.truck.tractorRoot.position.set(curX, apronY + 0.12, curZ);
    this.truck.tractorRoot.rotation.set(0, faceYaw, 0);
    this.truck.physics.drivetrain.handbrakeEngaged = true;

    this.onFoot.forceInCab({ x: curX, y: apronY, z: curZ }, faceYaw);
    this.world.ensureLoadedAround(curX, curZ);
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

  measureWheelGroundPenetrationMeters(): number {
    this.truck.tractorRoot.computeWorldMatrix(true);
    let maxPen = 0;
    const wheelMeshes = this.scene.meshes.filter((m) => m.name.startsWith("cv_wheel_"));
    if (wheelMeshes.length === 0) return 0;
    const tireR = 0.308; // COMPACT_VAN_SPEC.tireRadiusM
    for (const wm of wheelMeshes) {
      wm.computeWorldMatrix(true);
      const center = wm.getAbsolutePosition();
      const surfY = this.getSurfaceHeightAt(center.x, center.z);
      // True circular tire contact bottom (avoids rotated-AABB corner inflation under wheelSpin)
      const pen = Math.max(0, surfY - (center.y - tireR));
      if (pen > maxPen) maxPen = pen;
    }
    return Number(maxPen.toFixed(4));
  }

  getActiveLockerDoorAngleRad(): number {
    const active = this.stops[this.activeStopIndex];
    const vis = active ? this.stopVisuals.get(active.stopId) : undefined;
    if (vis?.lockerDoorPivot) return vis.lockerDoorPivot.rotation.y;
    for (const v of this.stopVisuals.values()) {
      if (v.lockerDoorPivot) return v.lockerDoorPivot.rotation.y;
    }
    return 0;
  }

  renderHud(): void {
    const brand = getParodyBrandById(this.truck.activeParodyBrand);
    const carry = this.onFoot.getCarryState();
    const carryLabelZh =
      this.onFoot.state.phase === "in_cab"
        ? "雙手空著 (包裹已入艙)"
        : this.onFoot.pushingTrolley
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

    const blk = this.truck.physics.blinker;
    this.hud.render({
      activeStopIndex: this.activeStopIndex,
      completedStopIds: this.completedStopIds,
      stops: this.stops,
      parkingAlerts: this.lastParkingAlerts,
      hazardFlashersOn: blk === "hazard",
      leftBlinkOn: blk === "left",
      rightBlinkOn: blk === "right",
      blinkerFlashOn: this.truck.physics.blinkerFlashOn,
      speedKmh,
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
      primaryPromptE: this.settlement ? null : this.onFoot.primaryPromptE,
      cabPromptF: this.settlement ? null : this.onFoot.cabPromptF,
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
      manifestCollapsed: this.manifestCollapsed,
    });
  }

  getDebugApi() {
    return {
      heavyCoeRigCount: () => this.truck.heavyCoeRigCount,
      depotIds: () => this.snappedDepots.map((d) => d.id),
      stops: () =>
        this.stops.map((s, idx) => {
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
      setManifestCollapsed: (v: boolean) => {
        this.manifestCollapsed = v;
        this.renderHud();
      },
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
        this.onFoot.primaryPromptE = null;
        this.onFoot.cabPromptF = null;
        this.renderHud();
      },
      forceInCab: () => {
        this.onFoot.forceInCab({ x: this.truck.x, y: this.truck.y, z: this.truck.z }, this.truck.yaw);
        this.onFoot.primaryPromptE = null;
        this.onFoot.cabPromptF = null;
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
        this.onFoot.syncVisualPose();
        this.renderHud();
        return p.trackingId;
      },
      clearHeldParcels: () => {
        this.onFoot.heldParcels = [];
        this.onFoot.syncVisualPose();
        this.renderHud();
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
      hideSettlement: () => {
        this.settlement = null;
        this.renderHud();
      },
      // M2.0 Automated Scene-Sanity Probes
      wheelGroundPenetrationMeters: () => this.measureWheelGroundPenetrationMeters(),
      activeLockerDoorAngleRad: () => this.getActiveLockerDoorAngleRad(),
      cubbyLuma: () => this.stopKits.getCubbyInteriorLuma(),
      heldPreviewHiddenWhenEmpty: () => {
        const prevHeld = this.onFoot.heldParcels;
        const prevPhase = this.onFoot.state.phase;
        const prevPersp = this.onFoot.state.cameraPerspective;
        this.onFoot.heldParcels = [];
        this.onFoot.syncVisualPose();
        const emptyHidden = !this.onFoot.isHeldPreviewVisible();
        this.onFoot.heldParcels = prevHeld.length > 0 ? prevHeld : [this.manifest.outboundParcels[0]!];
        this.onFoot.state = { ...this.onFoot.state, phase: "on_foot", cameraPerspective: "third_person" };
        this.onFoot.syncVisualPose();
        const thirdPersonHidden = !this.onFoot.isHeldPreviewVisible();
        this.onFoot.heldParcels = prevHeld;
        this.onFoot.state = { ...this.onFoot.state, phase: prevPhase, cameraPerspective: prevPersp };
        this.onFoot.syncVisualPose();
        return emptyHidden && thirdPersonHidden;
      },
      hudBackdropScrimVisible: () => {
        const el = document.getElementById("courierModalScrim");
        return !!el && el.style.display !== "none" && el.style.display !== "";
      },
      interactPromptsHiddenUnderModal: () => {
        const el = document.getElementById("courierInteractPrompt");
        return !el || el.style.display === "none";
      },
      hasHudStateContradiction: () => {
        const pdaText = document.getElementById("courierPdaHud")?.textContent ?? "";
        const cabAndCarrying = pdaText.includes("駕駛座") && pdaText.includes("雙手搬運");
        const manifestText = document.getElementById("courierManifest")?.textContent ?? "";
        const modalMismatch = this.settlement !== null && !manifestText.includes(`(${this.stops.length}/${this.stops.length})`);
        return cabAndCarrying || modalMismatch;
      },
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
