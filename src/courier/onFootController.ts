/**
 * Seamless On-Foot Havok Character Controller bound to `onFootStateMachine.ts`.
 *
 * - Single Havok character capsule (`radius = 0.35 m`, `height = 1.75 m` from `COURIER_CAPSULE_SPEC`),
 *   disabled while `phase === 'in_cab'`.
 * - `F` cab exit/enter (requires `speed <= 0.5 m/s && parkingBrakeOn`), locks vehicle brakes while exited,
 *   spawns at driver-side safe offset, smoothly lerps camera via `computeActiveCameraRigOffsets`.
 * - `WASD` + mouse/gamepad look, `V` 1st/3rd-person toggle, stamina drain ONLY uphill sprint / stairs >10 kg.
 * - Visual carry modes: 1-hand (<=5 kg, PDA free), 2-hand (5-20 kg, PDA locked), collapsible 4-wheel trolley.
 * - Contextual `E` interactable prompts via `resolveContextualInteractable` (all 10 kinds).
 */

import {
  Color3,
  Mesh,
  MeshBuilder,
  PhysicsAggregate,
  PhysicsMotionType,
  PhysicsShapeType,
  Scene,
  StandardMaterial,
  TransformNode,
  UniversalCamera,
  Vector3,
} from "@babylonjs/core";
import {
  COURIER_CAPSULE_SPEC,
  calculateCarryEncumbrance,
  computeActiveCameraRigOffsets,
  computeDriverExitSpawnWorldPos,
  createOnFootStateMachine,
  requestEnterCab,
  requestExitCab,
  resolveContextualInteractable,
  stepOnFootStateMachine,
  toggleOnFootCameraPerspective,
  type CabTransitionAttemptResult,
  type CarryEncumbranceResult,
  type OnFootStateMachineState,
  type ParcelItem,
  type ResolvedInteractionPrompt,
  type Vec3,
  type WorldInteractableTarget,
} from "./index.ts";

export interface CourierCarryState {
  readonly heldParcels: readonly ParcelItem[];
  readonly pushingTrolley: boolean;
  readonly carriedToteCount: number;
  readonly encumbrance: CarryEncumbranceResult;
}

export interface OnFootStepInput {
  readonly dtSeconds: number;
  readonly forwardAxis: number; // -1..1 (W = +1)
  readonly rightAxis: number;   // -1..1 (D = +1)
  readonly yawDeltaRad: number;
  readonly pitchDeltaRad: number;
  readonly isSprinting: boolean;
  readonly vanPosition: Vec3;
  readonly vanYawRad: number;
  readonly vanSpeedMps: number;
  readonly slopeGradePct?: number;
  readonly isOnStairs?: boolean;
  readonly interactables: readonly WorldInteractableTarget[];
  readonly getGroundHeight: (x: number, z: number) => number;
}

export class OnFootController {
  readonly scene: Scene;
  readonly avatarRoot: TransformNode;
  readonly carryAnchor: TransformNode;
  private readonly capsuleMesh: Mesh;
  private readonly headMesh: Mesh;
  private readonly vestMat: StandardMaterial;
  private readonly heldBoxMesh: Mesh;
  private readonly trolleyVisual: TransformNode;
  private readonly havokEnabled: boolean;
  private capsuleAgg: PhysicsAggregate | null = null;

  state: OnFootStateMachineState;
  lookPitchRad = -0.06;
  heldParcels: ParcelItem[] = [];
  pushingTrolley = false;
  carriedToteCount = 0;
  primaryPromptE: ResolvedInteractionPrompt | null = null;
  cabPromptF: ResolvedInteractionPrompt | null = null;
  vehicleBrakeLocked = false;
  private wheelRollAngle = 0;

  constructor(
    scene: Scene,
    havokEnabled: boolean,
    initialVanPos: Vec3 = { x: 0, y: 0, z: 0 },
    initialVanYaw = 0,
  ) {
    this.scene = scene;
    this.havokEnabled = havokEnabled;
    this.state = createOnFootStateMachine(initialVanPos, initialVanYaw);

    this.avatarRoot = new TransformNode("courierAvatarRoot", scene);
    this.avatarRoot.setEnabled(false);

    // Single shared vertex-colored material across capsule, cap, trolley & held carton (-2 mats!)
    this.vestMat = new StandardMaterial("courier_avatarMat", scene);
    this.vestMat.diffuseColor = Color3.FromHexString("#2A8C6E");
    this.vestMat.emissiveColor = new Color3(0.14, 0.34, 0.26);
    this.vestMat.specularColor = new Color3(0.08, 0.08, 0.08);
    this.vestMat.disableLighting = false;

    const paintVtx = (mesh: Mesh, hex: string) => {
      const c = Color3.FromHexString(hex);
      const n = mesh.getTotalVertices();
      const buf = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        buf[i * 4 + 0] = c.r;
        buf[i * 4 + 1] = c.g;
        buf[i * 4 + 2] = c.b;
        buf[i * 4 + 3] = 1;
      }
      mesh.setVerticesData("color", buf);
    };

    this.capsuleMesh = MeshBuilder.CreateCapsule(
      "courierCapsule",
      {
        radius: COURIER_CAPSULE_SPEC.radiusM,
        height: COURIER_CAPSULE_SPEC.heightM,
        tessellation: 12,
        subdivisions: 2,
      },
      scene,
    );
    paintVtx(this.capsuleMesh, "#1F6E58"); // 山貓宅急送 emerald uniform vest
    this.capsuleMesh.position.y = COURIER_CAPSULE_SPEC.heightM * 0.5;
    this.capsuleMesh.material = this.vestMat;
    this.capsuleMesh.parent = this.avatarRoot;
    this.capsuleMesh.isPickable = false;

    this.headMesh = MeshBuilder.CreateBox(
      "courierCap",
      { width: 0.24, height: 0.14, depth: 0.30 },
      scene,
    );
    paintVtx(this.headMesh, "#E8A328"); // marigold courier cap
    this.headMesh.position.set(0, COURIER_CAPSULE_SPEC.heightM - 0.05, 0.04);
    this.headMesh.material = this.vestMat;
    this.headMesh.parent = this.avatarRoot;
    this.headMesh.isPickable = false;

    // Carry anchor in front of torso for 1-hand / 2-hand visual parcel feedback
    this.carryAnchor = new TransformNode("courierCarryAnchor", scene);
    this.carryAnchor.parent = this.avatarRoot;
    this.carryAnchor.position.set(0.18, 1.05, 0.44);

    this.heldBoxMesh = MeshBuilder.CreateBox(
      "courierHeldParcel",
      { width: 0.32, height: 0.24, depth: 0.34 },
      scene,
    );
    paintVtx(this.heldBoxMesh, "#C99F6D");
    this.heldBoxMesh.material = this.vestMat;
    this.heldBoxMesh.parent = this.carryAnchor;
    this.heldBoxMesh.setEnabled(false);

    // Collapsible 4-wheel hand trolley pushed ahead when `pushingTrolley` is active
    this.trolleyVisual = new TransformNode("courierActiveTrolley", scene);
    this.trolleyVisual.parent = this.avatarRoot;
    this.trolleyVisual.position.set(0, 0.05, 0.92);
    const deck = MeshBuilder.CreateBox(
      "courierTrolleyDeck",
      { width: 0.44, height: 0.05, depth: 0.72 },
      scene,
    );
    paintVtx(deck, "#2E71B0");
    deck.material = this.vestMat;
    deck.parent = this.trolleyVisual;
    const handle = MeshBuilder.CreateBox(
      "courierTrolleyHandle",
      { width: 0.42, height: 0.80, depth: 0.04 },
      scene,
    );
    paintVtx(handle, "#E8A328");
    handle.position.set(0, 0.42, -0.34);
    handle.material = this.vestMat;
    handle.parent = this.trolleyVisual;
    this.trolleyVisual.setEnabled(false);
  }

  private enableCapsulePhysics(): void {
    if (!this.havokEnabled || this.capsuleAgg) return;
    try {
      this.capsuleAgg = new PhysicsAggregate(
        this.capsuleMesh,
        PhysicsShapeType.CAPSULE,
        { mass: 72, restitution: 0, friction: 0.4 },
        this.scene,
      );
      this.capsuleAgg.body.setMotionType(PhysicsMotionType.ANIMATED);
    } catch {
      this.capsuleAgg = null;
    }
  }

  private disableCapsulePhysics(): void {
    if (this.capsuleAgg) {
      try {
        this.capsuleAgg.dispose();
      } catch {
        // ignore
      }
      this.capsuleAgg = null;
    }
  }

  getCarryState(): CourierCarryState {
    const encumbrance = calculateCarryEncumbrance({
      parcels: this.heldParcels,
      usingTrolley: this.pushingTrolley,
      surface: "smooth",
      explicitToteCount: this.carriedToteCount,
    });
    return {
      heldParcels: this.heldParcels,
      pushingTrolley: this.pushingTrolley,
      carriedToteCount: this.carriedToteCount,
      encumbrance,
    };
  }

  isOnFootOrTransitioning(): boolean {
    return this.state.phase !== "in_cab";
  }

  isInCab(): boolean {
    return this.state.phase === "in_cab";
  }

  isOnFoot(): boolean {
    return this.state.phase === "on_foot";
  }

  togglePerspective(): "first_person" | "third_person" {
    this.state = toggleOnFootCameraPerspective(this.state);
    this.syncAvatarVisibility();
    return this.state.cameraPerspective;
  }

  setPerspective(p: "first_person" | "third_person"): void {
    if (this.state.cameraPerspective !== p) {
      this.state = toggleOnFootCameraPerspective(this.state);
    }
    this.syncAvatarVisibility();
  }

  /** Attempt `F` cab exit or enter via `onFootStateMachine.ts`. */
  tryToggleCab(params: {
    vanPosition: Vec3;
    vanYawRad: number;
    vanSpeedMps: number;
    parkingBrakeOn: boolean;
    driverDoorBlocked?: boolean;
  }): CabTransitionAttemptResult {
    if (this.state.phase === "in_cab") {
      const res = requestExitCab(this.state, {
        speedMps: params.vanSpeedMps,
        parkingBrakeOn: params.parkingBrakeOn,
        vanPosition: params.vanPosition,
        vanYawRad: params.vanYawRad,
        driverDoorBlocked: params.driverDoorBlocked,
      });
      this.state = res.state;
      if (res.accepted) {
        this.vehicleBrakeLocked = true;
        this.enableCapsulePhysics();
        this.avatarRoot.setEnabled(true);
        this.syncAvatarVisibility();
      }
      return res;
    }

    const res = requestEnterCab(this.state, {
      vanPosition: params.vanPosition,
      vanYawRad: params.vanYawRad,
      carryingParcelCount: this.heldParcels.length,
      pushingTrolley: this.pushingTrolley,
    });
    this.state = res.state;
    if (res.accepted) {
      this.syncAvatarVisibility();
    }
    return res;
  }

  /** Instantly place courier on foot at a world pose (used by verification/captures). */
  forceOnFootAt(pos: Vec3, yawRad: number, perspective: "first_person" | "third_person" = "third_person"): void {
    this.state = {
      phase: "on_foot",
      transitionProgress01: 0,
      playerPosition: pos,
      playerYawRad: yawRad,
      cameraPerspective: perspective,
      staminaPct: 100,
    };
    this.vehicleBrakeLocked = true;
    this.enableCapsulePhysics();
    this.syncAvatarVisibility();
    this.syncVisualPose();
  }

  /** Force courier cleanly back into the cab. */
  forceInCab(vanPos: Vec3, vanYawRad: number): void {
    this.state = createOnFootStateMachine(vanPos, vanYawRad);
    this.vehicleBrakeLocked = false;
    this.disableCapsulePhysics();
    this.avatarRoot.setEnabled(false);
  }

  private syncAvatarVisibility(): void {
    const showBody =
      this.state.phase === "on_foot" &&
      this.state.cameraPerspective === "third_person";
    this.avatarRoot.setEnabled(this.state.phase !== "in_cab");
    this.capsuleMesh.setEnabled(showBody);
    this.headMesh.setEnabled(showBody);
  }

  private syncVisualPose(): void {
    this.avatarRoot.position.set(
      this.state.playerPosition.x,
      this.state.playerPosition.y,
      this.state.playerPosition.z,
    );
    this.avatarRoot.rotation.set(0, this.state.playerYawRad, 0);

    const carry = this.getCarryState();
    const hasParcels = this.heldParcels.length > 0;
    this.trolleyVisual.setEnabled(this.pushingTrolley && this.state.phase === "on_foot");
    this.heldBoxMesh.setEnabled(hasParcels && !this.pushingTrolley);

    if (hasParcels) {
      const top = this.heldParcels[this.heldParcels.length - 1]!;
      const scale = top.sizeTier === "S150" ? 1.35 : top.sizeTier === "S120" ? 1.15 : top.sizeTier === "S90" ? 0.96 : 0.78;
      this.heldBoxMesh.scaling.set(scale, scale, scale);
      if (carry.encumbrance.mode === "two_hand") {
        this.carryAnchor.position.set(0, 1.06, 0.48);
      } else {
        this.carryAnchor.position.set(0.24, 1.02, 0.36);
      }
    }
    this.trolleyVisual.rotation.x = this.pushingTrolley ? Math.sin(this.wheelRollAngle) * 0.015 : 0;
  }

  step(input: OnFootStepInput): void {
    const carry = this.getCarryState();
    const sprintMult = input.isSprinting && !this.pushingTrolley && carry.encumbrance.mode !== "two_hand" ? 1.35 : 1.0;
    const effectiveSpeed = carry.encumbrance.speedMps * sprintMult;

    this.lookPitchRad = Math.max(-0.9, Math.min(0.85, this.lookPitchRad + input.pitchDeltaRad));
    const moveMag = Math.hypot(input.forwardAxis, input.rightAxis);
    const moveVec =
      moveMag > 1e-3
        ? {
            x: input.rightAxis / moveMag,
            y: 0,
            z: input.forwardAxis / moveMag,
          }
        : undefined;

    const prevPhase = this.state.phase;
    this.state = stepOnFootStateMachine(this.state, {
      dtSeconds: input.dtSeconds,
      moveLocalVector: moveVec,
      effectiveSpeedMps: effectiveSpeed,
      yawDeltaRad: input.yawDeltaRad,
      isSprinting: input.isSprinting,
      slopeGradePct: input.slopeGradePct ?? 0,
      isOnStairs: input.isOnStairs ?? false,
      carriedWeightKg: carry.encumbrance.totalWeightKg,
      vanPosition: input.vanPosition,
      vanYawRad: input.vanYawRad,
    });

    if (prevPhase === "entering_cab" && this.state.phase === "in_cab") {
      this.vehicleBrakeLocked = false;
      this.disableCapsulePhysics();
      this.avatarRoot.setEnabled(false);
    }

    if (this.state.phase === "on_foot") {
      const groundY = input.getGroundHeight(
        this.state.playerPosition.x,
        this.state.playerPosition.z,
      );
      this.state = {
        ...this.state,
        playerPosition: {
          ...this.state.playerPosition,
          y: groundY,
        },
      };
      if (moveVec) {
        this.wheelRollAngle += input.dtSeconds * effectiveSpeed * 6;
      }
      this.syncAvatarVisibility();
      this.syncVisualPose();
    }

    // Contextual E / F prompts
    const fwdX = Math.sin(this.state.playerYawRad) * Math.cos(this.lookPitchRad);
    const fwdY = Math.sin(this.lookPitchRad);
    const fwdZ = Math.cos(this.state.playerYawRad) * Math.cos(this.lookPitchRad);
    const driverDoorWorld = computeDriverExitSpawnWorldPos(
      input.vanPosition,
      input.vanYawRad,
      false,
    );
    const prompts = resolveContextualInteractable({
      state: this.state,
      lookForwardWorld: { x: fwdX, y: fwdY, z: fwdZ },
      targets: input.interactables,
      pdaFree: carry.encumbrance.pdaFree,
      vanDriverDoorWorld: driverDoorWorld,
      handsEmpty: this.heldParcels.length === 0 && !this.pushingTrolley,
      minLookDot: 0.25,
    });
    this.primaryPromptE = prompts.primaryE;
    this.cabPromptF = prompts.cabF;
  }

  /** Apply smooth cab <-> on-foot camera transform to the active camera. */
  applyToCamera(
    camera: { position: Vector3; setTarget: (v: Vector3) => void; fov: number } | UniversalCamera,
    vanPos: Vec3,
    vanYawRad: number,
  ): void {
    const rig = computeActiveCameraRigOffsets(this.state, vanPos, vanYawRad);
    camera.position.set(
      rig.worldEyePosition.x,
      rig.worldEyePosition.y,
      rig.worldEyePosition.z,
    );
    if (this.state.phase === "on_foot" && this.state.cameraPerspective === "third_person") {
      // Look slightly ahead of courier shoulders
      const lookX = this.state.playerPosition.x + Math.sin(this.state.playerYawRad) * 6.0;
      const lookY = this.state.playerPosition.y + 1.32 + Math.sin(this.lookPitchRad) * 4.0;
      const lookZ = this.state.playerPosition.z + Math.cos(this.state.playerYawRad) * 6.0;
      camera.setTarget(new Vector3(lookX, lookY, lookZ));
    } else {
      const lookX = rig.worldEyePosition.x + Math.sin(this.state.playerYawRad) * Math.cos(this.lookPitchRad) * 12;
      const lookY = rig.worldEyePosition.y + Math.sin(this.lookPitchRad) * 12;
      const lookZ = rig.worldEyePosition.z + Math.cos(this.state.playerYawRad) * Math.cos(this.lookPitchRad) * 12;
      camera.setTarget(new Vector3(lookX, lookY, lookZ));
    }
    camera.fov = this.state.cameraPerspective === "first_person" ? 1.05 : 0.92;
  }

  dispose(): void {
    this.disableCapsulePhysics();
    this.avatarRoot.dispose(false, true);
    this.vestMat.dispose();
  }
}
