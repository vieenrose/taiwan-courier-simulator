/**
 * Seamless On-Foot Controller bound to `onFootStateMachine.ts`.
 *
 * M2.0 Pre-Flight Upgrades:
 * - All avatar parts stay rigidly parented to `avatarRoot` (eliminates detached Havok
 *   child-mesh drift where `courierCapsule` froze at a previous stop while `courierCap` moved).
 * - True vertex-colored courier avatar silhouette (white base `vestMat`, emerald uniform vest,
 *   marigold cap + visor, trousers, boots, arms) in 1 single merged draw call.
 * - `heldBoxMesh` strictly hidden whenever `heldParcels.length === 0`, pushing trolley,
 *   or camera is in third-person exterior (`heldPreviewHiddenWhenEmpty === true`, zero floating boxes).
 * - Wheeled folding hand trolley (4 casters, tubular handle, bumper deck) matching the van kit.
 */

import {
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  UniversalCamera,
  Vector3,
} from "@babylonjs/core";
import {
  placeContactAoQuadV2,
  registerShadowCasterV2,
} from "../rendering/pbrLightingV2";
import { V20Wp3AssetsManager } from "./v20Wp3Assets.ts";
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

function paintVtx(mesh: Mesh, hex: string): Mesh {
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
  return mesh;
}

export class OnFootController {
  readonly scene: Scene;
  readonly avatarRoot: TransformNode;
  readonly carryAnchor: TransformNode;
  private readonly avatarBodyMesh: Mesh;
  private readonly vestMat: StandardMaterial;
  private readonly ownsVestMat: boolean;
  private readonly heldBoxMesh: Mesh;
  private readonly trolleyVisual: TransformNode;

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
    _havokEnabled: boolean,
    initialVanPos: Vec3 = { x: 0, y: 0, z: 0 },
    initialVanYaw = 0,
  ) {
    this.scene = scene;
    this.state = createOnFootStateMachine(initialVanPos, initialVanYaw);

    this.avatarRoot = new TransformNode("courierAvatarRoot", scene);
    this.avatarRoot.setEnabled(false);

    // Reuse shared compactVan_trimMat (white base + vertex colors) to avoid a duplicate material slot
    const existingTrim = scene.getMaterialByName("compactVan_trimMat") as StandardMaterial | null;
    if (existingTrim) {
      this.vestMat = existingTrim;
      this.ownsVestMat = false;
    } else {
      this.vestMat = new StandardMaterial("courier_avatarMat", scene);
      this.vestMat.diffuseColor = Color3.White();
      this.vestMat.emissiveColor = new Color3(0.22, 0.22, 0.22);
      this.vestMat.specularColor = new Color3(0.08, 0.08, 0.08);
      this.vestMat.ambientColor = new Color3(0.55, 0.55, 0.55);
      this.ownsVestMat = true;
    }

    // Merged stylized East-Taiwan courier avatar (1 draw call total, zero child drift!)
    const parts: Mesh[] = [];
    for (const sx of [-0.11, 0.11] as const) {
      const boot = paintVtx(
        MeshBuilder.CreateBox(`ca_boot_${sx}`, { width: 0.12, height: 0.10, depth: 0.24 }, scene),
        "#1E2428",
      );
      boot.position.set(sx, 0.05, 0.03);
      parts.push(boot);

      const leg = paintVtx(
        MeshBuilder.CreateCylinder(`ca_leg_${sx}`, { diameter: 0.145, height: 0.72, tessellation: 10 }, scene),
        "#25313A",
      );
      leg.position.set(sx, 0.44, 0);
      parts.push(leg);

      const arm = paintVtx(
        MeshBuilder.CreateCylinder(`ca_arm_${sx}`, { diameter: 0.10, height: 0.52, tessellation: 8 }, scene),
        "#1F6E58",
      );
      arm.position.set(sx * 2.55, 1.09, 0.02);
      arm.rotation.z = sx > 0 ? -0.10 : 0.10;
      parts.push(arm);
    }
    const pelvis = paintVtx(
      MeshBuilder.CreateBox("ca_pelvis", { width: 0.36, height: 0.18, depth: 0.22 }, scene),
      "#25313A",
    );
    pelvis.position.set(0, 0.80, 0);
    parts.push(pelvis);

    const torso = paintVtx(
      MeshBuilder.CreateBox("ca_torso", { width: 0.40, height: 0.54, depth: 0.24 }, scene),
      "#1F6E58",
    );
    torso.position.set(0, 1.15, 0);
    parts.push(torso);

    // High-vis reflective marigold sash stripe across vest
    const stripe = paintVtx(
      MeshBuilder.CreateBox("ca_stripe", { width: 0.415, height: 0.06, depth: 0.252 }, scene),
      "#E8A328",
    );
    stripe.position.set(0, 1.04, 0);
    parts.push(stripe);

    // Cross-body COD waist pouch
    const pouch = paintVtx(
      MeshBuilder.CreateBox("ca_pouch", { width: 0.18, height: 0.12, depth: 0.08 }, scene),
      "#2E353B",
    );
    pouch.position.set(0.08, 0.84, 0.14);
    parts.push(pouch);

    const head = paintVtx(
      MeshBuilder.CreateSphere("ca_head", { diameter: 0.24, segments: 10 }, scene),
      "#E6BE98",
    );
    head.position.set(0, 1.56, 0.01);
    parts.push(head);

    const capCrown = paintVtx(
      MeshBuilder.CreateBox("ca_cap", { width: 0.24, height: 0.11, depth: 0.26 }, scene),
      "#E8A328",
    );
    capCrown.position.set(0, 1.66, 0.01);
    parts.push(capCrown);

    const capBrim = paintVtx(
      MeshBuilder.CreateBox("ca_brim", { width: 0.22, height: 0.025, depth: 0.13 }, scene),
      "#D98B16",
    );
    capBrim.position.set(0, 1.62, 0.16);
    parts.push(capBrim);

    const mergedBody = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    if (!mergedBody) throw new Error("OnFootController: failed to merge courier avatar");
    mergedBody.name = "courierCapsule";
    mergedBody.material = this.vestMat;
    mergedBody.parent = this.avatarRoot;
    mergedBody.isPickable = false;
    mergedBody.receiveShadows = true;
    this.avatarBodyMesh = mergedBody;
    registerShadowCasterV2(scene, mergedBody);
    placeContactAoQuadV2(scene, {
      name: "contactShadow_courierAvatar",
      width: 0.92,
      depth: 0.92,
      x: 0,
      y: 0.0,
      z: 0,
      parent: this.avatarRoot,
      alpha: 0.80,
    });

    // Carry anchor in front of torso — strictly first-person only when holding parcels!
    this.carryAnchor = new TransformNode("courierCarryAnchor", scene);
    this.carryAnchor.parent = this.avatarRoot;
    this.carryAnchor.position.set(0.18, 1.05, 0.46);

    this.heldBoxMesh = paintVtx(
      MeshBuilder.CreateBox("courierHeldParcel", { width: 0.30, height: 0.22, depth: 0.32 }, scene),
      "#C89B64",
    );
    this.heldBoxMesh.material = this.vestMat;
    this.heldBoxMesh.parent = this.carryAnchor;
    this.heldBoxMesh.setEnabled(false);
    this.heldBoxMesh.isVisible = false;

    // Detailed wheeled folding hand trolley (4 caster wheels + blue ribbed deck + steel handle)
    this.trolleyVisual = new TransformNode("courierActiveTrolley", scene);
    this.trolleyVisual.parent = this.avatarRoot;
    this.trolleyVisual.position.set(0, 0.0, 0.90);
    const tParts: Mesh[] = [];
    const deck = paintVtx(
      MeshBuilder.CreateBox("courierTrolleyDeck", { width: 0.46, height: 0.045, depth: 0.72 }, scene),
      "#2E71B0",
    );
    deck.position.set(0, 0.11, 0);
    tParts.push(deck);
    for (const sx of [-0.19, 0.19] as const) {
      const tube = paintVtx(
        MeshBuilder.CreateCylinder(`ct_tube_${sx}`, { diameter: 0.032, height: 0.78, tessellation: 8 }, scene),
        "#8D97A0",
      );
      tube.position.set(sx, 0.50, -0.33);
      tParts.push(tube);
      for (const sz of [-0.26, 0.26] as const) {
        const w = paintVtx(
          MeshBuilder.CreateCylinder(`ct_w_${sx}_${sz}`, { diameter: 0.095, height: 0.035, tessellation: 10 }, scene),
          "#24282C",
        );
        w.rotation.z = Math.PI / 2;
        w.position.set(sx, 0.048, sz);
        tParts.push(w);
      }
    }
    const grip = paintVtx(
      MeshBuilder.CreateCylinder("ct_grip", { diameter: 0.036, height: 0.42, tessellation: 8 }, scene),
      "#1E2428",
    );
    grip.rotation.z = Math.PI / 2;
    grip.position.set(0, 0.89, -0.33);
    tParts.push(grip);
    const tMerged = Mesh.MergeMeshes(tParts, true, true, undefined, false, false);
    if (tMerged) {
      tMerged.name = "courierActiveTrolleyMesh";
      tMerged.material = this.vestMat;
      tMerged.parent = this.trolleyVisual;
      tMerged.isPickable = false;
    }
    this.trolleyVisual.setEnabled(false);
    // WP20.3: asynchronously replace legacy 6-box stick figure & trolley with rigged humanoid + tubular steel dolly!
    void V20Wp3AssetsManager.forScene(this.scene).mountCourierAndDolly(
      this.avatarRoot,
      this.avatarBodyMesh,
      this.trolleyVisual,
    );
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

  isHeldPreviewVisible(): boolean {
    return this.heldBoxMesh.isEnabled() && this.heldBoxMesh.isVisible;
  }

  togglePerspective(): "first_person" | "third_person" {
    this.state = toggleOnFootCameraPerspective(this.state);
    this.syncAvatarVisibility();
    this.syncVisualPose();
    return this.state.cameraPerspective;
  }

  setPerspective(p: "first_person" | "third_person"): void {
    if (this.state.cameraPerspective !== p) {
      this.state = toggleOnFootCameraPerspective(this.state);
    }
    this.syncAvatarVisibility();
    this.syncVisualPose();
  }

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
        this.avatarRoot.setEnabled(true);
        this.syncAvatarVisibility();
        this.syncVisualPose();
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
      this.syncVisualPose();
    }
    return res;
  }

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
    this.syncAvatarVisibility();
    this.syncVisualPose();
  }

  forceInCab(vanPos: Vec3, vanYawRad: number): void {
    this.state = createOnFootStateMachine(vanPos, vanYawRad);
    this.vehicleBrakeLocked = false;
    this.heldParcels = [];
    this.pushingTrolley = false;
    this.avatarRoot.setEnabled(false);
    this.heldBoxMesh.setEnabled(false);
    this.heldBoxMesh.isVisible = false;
    this.trolleyVisual.setEnabled(false);
  }

  private syncAvatarVisibility(): void {
    const showBody =
      this.state.phase === "on_foot" &&
      this.state.cameraPerspective === "third_person";
    this.avatarRoot.setEnabled(this.state.phase !== "in_cab");
    const glbLoaded = V20Wp3AssetsManager.forScene(this.scene).handles.has("wp3_courier_avatar");
    this.avatarBodyMesh.setEnabled(showBody && !glbLoaded);
    this.avatarBodyMesh.isVisible = showBody && !glbLoaded;
  }

  syncVisualPose(): void {
    this.avatarRoot.position.set(
      this.state.playerPosition.x,
      this.state.playerPosition.y,
      this.state.playerPosition.z,
    );
    this.avatarRoot.rotation.set(0, this.state.playerYawRad, 0);

    const carry = this.getCarryState();
    const hasParcels = this.heldParcels.length > 0;
    const onFoot = this.state.phase === "on_foot";
    const isFirstPerson = this.state.cameraPerspective === "first_person";

    // P0 Fix: NEVER show detached floating parcel preview box when empty OR in 3rd-person exterior!
    const showHeldPreview = onFoot && isFirstPerson && hasParcels && !this.pushingTrolley;
    this.heldBoxMesh.setEnabled(showHeldPreview);
    this.heldBoxMesh.isVisible = showHeldPreview;

    this.trolleyVisual.setEnabled(onFoot && this.pushingTrolley);

    if (showHeldPreview) {
      const top = this.heldParcels[this.heldParcels.length - 1]!;
      const scale = top.sizeTier === "S150" ? 1.25 : top.sizeTier === "S120" ? 1.1 : top.sizeTier === "S90" ? 0.94 : 0.78;
      this.heldBoxMesh.scaling.set(scale, scale, scale);
      if (carry.encumbrance.mode === "two_hand") {
        this.carryAnchor.position.set(0, 1.06, 0.48);
      } else {
        this.carryAnchor.position.set(0.24, 1.02, 0.36);
      }
    }
    this.trolleyVisual.rotation.x = this.pushingTrolley ? Math.sin(this.wheelRollAngle) * 0.01 : 0;
    if (onFoot) {
      const anim = this.pushingTrolley
        ? "Courier_PushDolly"
        : hasParcels
          ? "Courier_CarryParcel"
          : "Courier_Idle";
      V20Wp3AssetsManager.forScene(this.scene).playCourierAnim(anim);
    }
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
      this.heldParcels = [];
      this.pushingTrolley = false;
      this.avatarRoot.setEnabled(false);
      this.heldBoxMesh.setEnabled(false);
      this.heldBoxMesh.isVisible = false;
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
    this.avatarRoot.dispose(false, true);
    if (this.ownsVestMat) this.vestMat.dispose();
  }
}
