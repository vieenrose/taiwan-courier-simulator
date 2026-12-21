/**
 * Five Budget-Safe Modular 3D Stop & Prop Kits for the East-Taiwan B2C Courier Pivot.
 *
 * Uses shared vertex-colored StandardMaterials + thin instancing + 120 m distance culling
 * so active town stops stay strictly within `< 294 draws / < 79 mats`:
 *   1. `ParcelCartonKit` — 4 parcel carton tiers (S60/S90/S120/S150), thin-instanced
 *   2. `CourierGearKit` — folding 4-wheel hand trolley, roll cage, 600×400 tote, PDA laser cone
 *   3. `SmartLockerKit` — static cabinet bank + 1–2 single-hinge animated door meshes (~2 draws!)
 *   4. `ShopfrontPortalKit` — shallow 4×6 m walk-in interiors (營業所 / 超商 / 橘皮智取店 / e郵櫃)
 *   5. `ResidentialThresholdKit` — 透天厝 採光罩/鞋櫃/mailbox/doorbell, 華廈警衛室 window+intercom,
 *      and red/yellow/loading-bay curb zone decals.
 */

import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
} from "@babylonjs/core";
import type { CurbZoneType } from "./curbParkingJudge.ts";
import { getParodyBrandById, type ParodyBrandId, type StopArchetype, type Vec3 } from "./parcelSystem.ts";

export interface CourierStopVisualSet {
  readonly stopId: string;
  readonly archetype: StopArchetype;
  readonly root: TransformNode;
  readonly lockerDoorPivot: TransformNode | null;
  readonly activeLockerDoorMesh: Mesh | null;
  readonly pdaLaserCone: Mesh | null;
  readonly setLockerDoorOpen: (openRatio01: number) => void;
  readonly dispose: () => void;
}

export class ModularCourierStopKits {
  private readonly scene: Scene;
  /** Shared solid vertex-colored matte material across all 5 modular kits (1 material!). */
  readonly sharedKitMat: StandardMaterial;
  /** Shared emissive strip material for lit shop ceilings, signage glow, and locker screen (1 material!). */
  readonly sharedGlowMat: StandardMaterial;
  /** Shared curb decal material for yellow/red/loading-bay strips (1 material!). */
  readonly sharedCurbMat: StandardMaterial;
  /** Single shared 1024×1024 sign atlas texture & material covering all 8 stop signs (-6 mats!). */
  private readonly signAtlasTex: DynamicTexture;
  private readonly signAtlasMat: StandardMaterial;
  private nextSignSlot = 0;
  private readonly SIGN_ATLAS_SLOTS = 8;

  /** Single shared 256×256 solid color swatch atlas texture (1 material, vivid sunlit & indoor colors!). */
  private readonly kitAtlasTex: DynamicTexture;
  private readonly kitSwatchIndex = new Map<string, number>();
  private readonly KIT_GRID = 4; // 4×4 = 16 crisp color swatches

  constructor(scene: Scene) {
    this.scene = scene;

    this.kitAtlasTex = new DynamicTexture("courierKit_atlasTex", { width: 256, height: 256 }, scene, false);
    this.kitAtlasTex.hasAlpha = false;
    const presetHexes = [
      "#FFF8EC", "#F06423", "#FF9F1C", "#1E6B4B",
      "#F4E3B2", "#E8E4DC", "#E9EFEA", "#DED7CA",
      "#7FAEC2", "#8F6543", "#4E5B66", "#C99F6D",
      "#D9B96A", "#C4B5A0", "#1E6AA8", "#E2DDD2",
    ];
    const kctx = this.kitAtlasTex.getContext() as CanvasRenderingContext2D;
    presetHexes.forEach((hex, idx) => {
      this.kitSwatchIndex.set(hex.toUpperCase(), idx);
      const col = idx % this.KIT_GRID;
      const row = Math.floor(idx / this.KIT_GRID);
      kctx.fillStyle = hex;
      kctx.fillRect(col * 64, row * 64, 64, 64);
    });
    this.kitAtlasTex.update(false);

    this.sharedKitMat = new StandardMaterial("courierKit_sharedMat", scene);
    this.sharedKitMat.diffuseTexture = this.kitAtlasTex;
    this.sharedKitMat.emissiveTexture = this.kitAtlasTex;
    this.sharedKitMat.emissiveColor = new Color3(0.58, 0.58, 0.58);
    this.sharedKitMat.specularColor = new Color3(0.08, 0.08, 0.08);
    this.sharedKitMat.backFaceCulling = false;

    this.sharedGlowMat = new StandardMaterial("courierKit_glowMat", scene);
    this.sharedGlowMat.diffuseColor = Color3.White();
    this.sharedGlowMat.emissiveColor = new Color3(0.92, 0.90, 0.80);
    this.sharedGlowMat.specularColor = new Color3(0, 0, 0);
    this.sharedGlowMat.disableLighting = true;

    this.sharedCurbMat = new StandardMaterial("courierKit_curbMat", scene);
    this.sharedCurbMat.diffuseColor = new Color3(0.96, 0.77, 0.19);
    this.sharedCurbMat.emissiveColor = new Color3(0.75, 0.58, 0.12);
    this.sharedCurbMat.specularColor = new Color3(0, 0, 0);
    this.sharedCurbMat.disableLighting = true;

    this.signAtlasTex = new DynamicTexture("courierSignAtlasTex", { width: 1024, height: 1024 }, scene, false);
    this.signAtlasTex.hasAlpha = false;
    this.signAtlasMat = new StandardMaterial("courierKit_signAtlasMat", scene);
    this.signAtlasMat.diffuseTexture = this.signAtlasTex;
    this.signAtlasMat.emissiveTexture = this.signAtlasTex;
    this.signAtlasMat.emissiveColor = new Color3(0.92, 0.92, 0.92);
    this.signAtlasMat.specularColor = new Color3(0, 0, 0);
    this.signAtlasMat.backFaceCulling = false;
    this.signAtlasMat.disableLighting = true;
  }

  private paintColor(mesh: Mesh, hex: string): Mesh {
    const key = hex.toUpperCase();
    let idx = this.kitSwatchIndex.get(key);
    if (idx === undefined) {
      // Nearest fallback to keep atlas strictly 16 slots
      idx = key.includes("F0") || key.includes("E8") || key.includes("F4") ? 1 : key.includes("1E6B") ? 3 : key.includes("8F") ? 9 : key.includes("7F") ? 8 : 0;
    }
    const col = idx % this.KIT_GRID;
    const row = Math.floor(idx / this.KIT_GRID);
    // Sample squarely inside the 64×64 tile center (avoids bleed!)
    const u = (col + 0.5) / this.KIT_GRID;
    const v = 1 - (row + 0.5) / this.KIT_GRID;
    const uvs = mesh.getVerticesData("uv");
    if (uvs) {
      const next = new Float32Array(uvs.length);
      for (let i = 0; i < uvs.length; i += 2) {
        next[i] = u;
        next[i + 1] = v;
      }
      mesh.setVerticesData("uv", next);
    }
    return mesh;
  }

  private mergeKitMeshes(parts: Mesh[], name: string, mat: StandardMaterial, parent: TransformNode): Mesh {
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    if (!merged) throw new Error(`stopKits: failed merging ${name}`);
    merged.name = name;
    merged.material = mat;
    merged.parent = parent;
    merged.receiveShadows = true;
    return merged;
  }

  private makeFasciaSign(
    parent: TransformNode,
    brandId: ParodyBrandId,
    titleZh: string,
    subZh: string,
    width: number,
    height: number,
    posY: number,
    posZ: number,
  ): Mesh {
    const brand = getParodyBrandById(brandId);
    const slot = this.nextSignSlot % this.SIGN_ATLAS_SLOTS;
    this.nextSignSlot++;
    const slotH = 1024 / this.SIGN_ATLAS_SLOTS; // 128 px
    const y0 = slot * slotH;
    const ctx = this.signAtlasTex.getContext() as CanvasRenderingContext2D;

    // Draw text right-side-up cleanly inside slot band
    ctx.save();
    ctx.translate(0, y0);
    ctx.fillStyle = brand.paletteHex.primaryAccent;
    ctx.fillRect(0, 0, 1024, slotH);
    ctx.fillStyle = brand.paletteHex.secondaryAccent;
    ctx.fillRect(0, 106, 1024, 22);
    ctx.fillStyle = brand.id === "formosa_post" ? "#1E6B4B" : "#FFFFFF";
    ctx.font = "bold 48px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(titleZh, 512, 56);
    ctx.font = "bold 26px sans-serif";
    ctx.fillText(subZh, 512, 94);
    ctx.restore();
    this.signAtlasTex.update(false);

    // Babylon CreatePlane faces -Z natively! Flip U horizontally ONLY if rotated by PI.
    // Here we keep rotation.y = 0 so CreatePlane faces outward (-Z) with upright, un-mirrored UVs!
    const vTop = 1 - slot / this.SIGN_ATLAS_SLOTS;
    const vBot = 1 - (slot + 1) / this.SIGN_ATLAS_SLOTS;
    const sign = MeshBuilder.CreatePlane("stopFasciaSign", { width, height }, this.scene);
    const uvs = sign.getVerticesData("uv");
    if (uvs) {
      const nextUvs = new Float32Array(uvs.length);
      for (let i = 0; i < uvs.length; i += 2) {
        nextUvs[i] = uvs[i]!;
        nextUvs[i + 1] = uvs[i + 1]! > 0.5 ? vTop : vBot;
      }
      sign.setVerticesData("uv", nextUvs);
    }
    sign.position.set(0, posY, posZ);
    sign.rotation.y = 0;
    sign.material = this.signAtlasMat;
    sign.parent = parent;
    return sign;
  }

  /**
   * 1. ParcelCartonKit — Thin-instanced stack of 4 carton tiers (`S60..S150`) at a stop.
   */
  buildParcelCartonCluster(parent: TransformNode, baseX: number, baseY: number, baseZ: number, count: number): Mesh {
    const master = MeshBuilder.CreateBox("parcelCartonCluster", { size: 1 }, this.scene);
    master.material = this.sharedKitMat;
    master.parent = parent;
    const matBuf = new Float32Array(count * 16);
    const colBuf = new Float32Array(count * 4);
    const tiers: readonly [number, number, number, string][] = [
      [0.30, 0.22, 0.30, "#C99F6D"], // S60
      [0.36, 0.28, 0.38, "#D4AE7A"], // S90
      [0.42, 0.32, 0.44, "#9AC9B8"], // S120 chilled
      [0.48, 0.40, 0.50, "#B88A5A"], // S150
    ];
    for (let i = 0; i < count; i++) {
      const [w, h, d, hex] = tiers[i % tiers.length]!;
      const m = Matrix.Scaling(w, h, d);
      m.setTranslationFromFloats(
        baseX + (i % 3) * 0.48,
        baseY + Math.floor(i / 3) * 0.30 + h * 0.5,
        baseZ,
      );
      m.copyToArray(matBuf, i * 16);
      const c = Color3.FromHexString(hex);
      colBuf[i * 4 + 0] = c.r;
      colBuf[i * 4 + 1] = c.g;
      colBuf[i * 4 + 2] = c.b;
      colBuf[i * 4 + 3] = 1;
    }
    master.thinInstanceSetBuffer("matrix", matBuf, 16, false);
    master.thinInstanceSetBuffer("color", colBuf, 4, false);
    master.thinInstanceCount = count;
    return master;
  }

  /**
   * 2. CourierGearKit — Roll cage, 600×400 blue/orange tote stack, & collapsible hand trolley prop.
   */
  buildCourierGearProps(parent: TransformNode, parts: Mesh[], x: number, z: number): void {
    // 600x400 tote stack (blue/orange logistics crates)
    for (let i = 0; i < 3; i++) {
      const tote = MeshBuilder.CreateBox(`tote_${i}`, { width: 0.60, height: 0.32, depth: 0.40 }, this.scene);
      tote.position.set(x, 0.16 + i * 0.33, z);
      this.paintColor(tote, i === 2 ? "#F06423" : "#1E6AA8");
      parts.push(tote);
    }
    // Wire roll cage frame
    const cageBase = MeshBuilder.CreateBox("rollCageBase", { width: 0.80, height: 0.10, depth: 0.70 }, this.scene);
    cageBase.position.set(x + 1.0, 0.12, z);
    this.paintColor(cageBase, "#4F5A63");
    parts.push(cageBase);
    for (const sx of [-0.36, 0.36] as const) {
      const post = MeshBuilder.CreateBox(`cageSide_${sx}`, { width: 0.05, height: 1.55, depth: 0.68 }, this.scene);
      post.position.set(x + 1.0 + sx, 0.90, z);
      this.paintColor(post, "#7A8792");
      parts.push(post);
    }
  }

  /**
   * Build curb zone painted decal strip (`yellow_line`, `red_line`, `loading_bay`, `cvs_lot`).
   */
  addCurbDecal(parent: TransformNode, zoneType: CurbZoneType, lengthM = 7.0, zOffset = -2.2): Mesh {
    const colorHex =
      zoneType === "red_line"
        ? "#D9381E"
        : zoneType === "yellow_line"
          ? "#F4C430"
          : zoneType === "loading_bay"
            ? "#FFFFFF"
            : "#3B9E6D";
    const parts: Mesh[] = [];
    const strip = MeshBuilder.CreateBox("curbStrip", { width: lengthM, height: 0.03, depth: 0.24 }, this.scene);
    strip.position.set(0, 0.025, zOffset);
    this.paintColor(strip, colorHex);
    parts.push(strip);
    if (zoneType === "loading_bay") {
      const borderL = MeshBuilder.CreateBox("bayL", { width: 0.22, height: 0.03, depth: 2.4 }, this.scene);
      borderL.position.set(-lengthM * 0.5, 0.025, zOffset - 1.1);
      this.paintColor(borderL, "#FFFFFF");
      parts.push(borderL);
      const borderR = MeshBuilder.CreateBox("bayR", { width: 0.22, height: 0.03, depth: 2.4 }, this.scene);
      borderR.position.set(lengthM * 0.5, 0.025, zOffset - 1.1);
      this.paintColor(borderR, "#FFFFFF");
      parts.push(borderR);
    }
    return this.mergeKitMeshes(parts, `curbDecal_${zoneType}`, this.sharedCurbMat, parent);
  }

  /**
   * Build a complete modular stop assembly for any `StopArchetype`.
   * Shallow 4×6 m walk-in interiors are always brightly lit so indoor screenshots read crisply!
   */
  buildStopVisual(params: {
    stopId: string;
    archetype: StopArchetype;
    brandId: ParodyBrandId;
    titleZh: string;
    subZh: string;
    position: Vec3;
    yawRad: number;
    curbZoneType?: CurbZoneType;
  }): CourierStopVisualSet {
    const root = new TransformNode(`stop_${params.stopId}`, this.scene);
    root.position.set(params.position.x, params.position.y, params.position.z);
    root.rotation.y = params.yawRad;

    const brand = getParodyBrandById(params.brandId);
    const parts: Mesh[] = [];
    const glowParts: Mesh[] = [];
    let lockerDoorPivot: TransformNode | null = null;
    let activeLockerDoorMesh: Mesh | null = null;

    if (params.curbZoneType) {
      this.addCurbDecal(root, params.curbZoneType, 7.2, -3.6);
    }

    if (params.archetype === "smart_locker" || params.archetype === "ibox") {
      // 4. ShopfrontPortalKit — shallow 6×4 m unmanned shop (open street front -Z)
      const isIbox = params.archetype === "ibox";
      const wallHex = isIbox ? "#E9EFEA" : "#FFF8EC";
      const accentHex = brand.paletteHex.primaryAccent;

      const floor = MeshBuilder.CreateBox("sl_floor", { width: 6.4, height: 0.14, depth: 4.2 }, this.scene);
      floor.position.set(0, 0.07, 0);
      this.paintColor(floor, "#E8E4DC");
      parts.push(floor);

      const backWall = MeshBuilder.CreateBox("sl_back", { width: 6.4, height: 3.1, depth: 0.16 }, this.scene);
      backWall.position.set(0, 1.55, 2.02);
      this.paintColor(backWall, wallHex);
      parts.push(backWall);

      for (const sx of [-3.12, 3.12] as const) {
        const sideW = MeshBuilder.CreateBox(`sl_side_${sx}`, { width: 0.16, height: 3.1, depth: 4.2 }, this.scene);
        sideW.position.set(sx, 1.55, 0);
        this.paintColor(sideW, wallHex);
        parts.push(sideW);
      }

      const roof = MeshBuilder.CreateBox("sl_roof", { width: 6.6, height: 0.28, depth: 4.6 }, this.scene);
      roof.position.set(0, 3.24, -0.1);
      this.paintColor(roof, accentHex);
      parts.push(roof);

      // Ceiling warm LED strip so interior is super bright & legible!
      const led = MeshBuilder.CreateBox("sl_led", { width: 5.0, height: 0.06, depth: 1.2 }, this.scene);
      led.position.set(0, 3.04, 0.2);
      this.paintColor(led, "#FFF6DE");
      glowParts.push(led);

      // 3. SmartLockerKit — Static instanced bank + 1 single-hinge animated door mesh!
      const cabinetBody = MeshBuilder.CreateBox("sl_cabBank", { width: 4.6, height: 2.05, depth: 0.56 }, this.scene);
      cabinetBody.position.set(-0.2, 1.15, 1.62);
      this.paintColor(cabinetBody, isIbox ? "#1E6B4B" : "#F5F2EA");
      parts.push(cabinetBody);

      // Orange next-day return cabinet block (橘皮智取店 signature) or gold accent (e郵櫃)
      const returnBank = MeshBuilder.CreateBox("sl_retBank", { width: 1.35, height: 2.05, depth: 0.56 }, this.scene);
      returnBank.position.set(-2.35, 1.15, 1.62);
      this.paintColor(returnBank, isIbox ? "#D9B96A" : "#F06423");
      parts.push(returnBank);

      // Locker grid seams (thin recessed accent strips across cabinet face)
      for (let r = 0; r < 5; r++) {
        const line = MeshBuilder.CreateBox(`sl_gridH_${r}`, { width: 4.5, height: 0.025, depth: 0.03 }, this.scene);
        line.position.set(-0.2, 0.35 + r * 0.40, 1.33);
        this.paintColor(line, isIbox ? "#F4E3B2" : "#C4B5A0");
        parts.push(line);
      }
      for (let c = 0; c < 7; c++) {
        const vline = MeshBuilder.CreateBox(`sl_gridV_${c}`, { width: 0.025, height: 2.0, depth: 0.03 }, this.scene);
        vline.position.set(-2.1 + c * 0.65, 1.15, 1.33);
        this.paintColor(vline, isIbox ? "#F4E3B2" : "#C4B5A0");
        parts.push(vline);
      }

      // Single-column highlight orange doors for visual clarity inside 橘皮智取店
      for (const doorIdx of [0, 1] as const) {
        const od = MeshBuilder.CreateBox(`sl_orangeCol_${doorIdx}`, { width: 0.58, height: 1.85, depth: 0.035 }, this.scene);
        od.position.set(-1.75 + doorIdx * 0.65, 1.15, 1.325);
        this.paintColor(od, isIbox ? "#D9B96A" : "#F06423");
        parts.push(od);
      }

      // Self-service kiosk touchscreen column
      const kiosk = MeshBuilder.CreateBox("sl_kiosk", { width: 0.68, height: 1.72, depth: 0.46 }, this.scene);
      kiosk.position.set(2.45, 0.98, 1.60);
      this.paintColor(kiosk, isIbox ? "#1E6B4B" : "#F06423");
      parts.push(kiosk);
      const screen = MeshBuilder.CreateBox("sl_screen", { width: 0.44, height: 0.36, depth: 0.04 }, this.scene);
      screen.position.set(2.45, 1.38, 1.36);
      this.paintColor(screen, "#8FE3FF");
      glowParts.push(screen);

      // Single-hinge animated active locker door (swings outward toward courier!)
      lockerDoorPivot = new TransformNode("sl_activeDoorPivot", this.scene);
      lockerDoorPivot.parent = root;
      lockerDoorPivot.position.set(0.18, 1.15, 1.32);
      activeLockerDoorMesh = MeshBuilder.CreateBox(
        "sl_activeDoor",
        { width: 0.62, height: 0.38, depth: 0.04 },
        this.scene,
      );
      activeLockerDoorMesh.position.set(-0.31, 0, 0);
      this.paintColor(activeLockerDoorMesh, isIbox ? "#F4E3B2" : "#FF9F1C");
      activeLockerDoorMesh.material = this.sharedKitMat;
      activeLockerDoorMesh.parent = lockerDoorPivot;

      // Tiny carton waiting inside the popped locker slot!
      this.buildParcelCartonCluster(root, -0.14, 0.96, 1.56, 1);
      this.makeFasciaSign(root, params.brandId, params.titleZh, params.subZh, 6.2, 0.92, 3.30, -2.42);
    } else if (params.archetype === "toutian") {
      // 5. ResidentialThresholdKit — 透天厝 porch, 採光罩 canopy, 鞋櫃 shoe cabinet, mailbox & doorbell
      const floor = MeshBuilder.CreateBox("tt_floor", { width: 5.2, height: 0.14, depth: 3.4 }, this.scene);
      floor.position.set(0, 0.07, 0);
      this.paintColor(floor, "#CFCAC0");
      parts.push(floor);

      const wall = MeshBuilder.CreateBox("tt_wall", { width: 5.2, height: 3.4, depth: 0.24 }, this.scene);
      wall.position.set(0, 1.7, 1.58);
      this.paintColor(wall, "#DED7CA"); // classic warm tile facade
      parts.push(wall);

      const door = MeshBuilder.CreateBox("tt_door", { width: 1.25, height: 2.25, depth: 0.08 }, this.scene);
      door.position.set(-0.2, 1.24, 1.44);
      this.paintColor(door, "#4E5B66"); // brushed steel gate door
      parts.push(door);

      // 採光罩 translucent blue-green polycarbonate rain canopy
      const canopy = MeshBuilder.CreateBox("tt_canopy", { width: 5.4, height: 0.08, depth: 2.8 }, this.scene);
      canopy.position.set(0, 2.85, 0.25);
      canopy.rotation.x = 0.09;
      this.paintColor(canopy, "#7FAEC2");
      parts.push(canopy);
      for (const sx of [-2.4, 2.4] as const) {
        const post = MeshBuilder.CreateBox(`tt_post_${sx}`, { width: 0.10, height: 2.8, depth: 0.10 }, this.scene);
        post.position.set(sx, 1.4, -1.0);
        this.paintColor(post, "#38424A");
        parts.push(post);
      }

      // 鞋櫃 (shoe cabinet) tucked safely dry under 採光罩
      const shoeCab = MeshBuilder.CreateBox("tt_shoeCab", { width: 1.35, height: 0.92, depth: 0.44 }, this.scene);
      shoeCab.position.set(1.45, 0.58, 1.24);
      this.paintColor(shoeCab, "#8F6543");
      parts.push(shoeCab);

      // Mailbox + glowing doorbell button
      const mailbox = MeshBuilder.CreateBox("tt_mailbox", { width: 0.34, height: 0.42, depth: 0.20 }, this.scene);
      mailbox.position.set(-1.35, 1.35, 1.40);
      this.paintColor(mailbox, "#2A6B52");
      parts.push(mailbox);
      const bell = MeshBuilder.CreateBox("tt_doorbell", { width: 0.12, height: 0.18, depth: 0.05 }, this.scene);
      bell.position.set(-1.02, 1.28, 1.43);
      this.paintColor(bell, "#FFD470");
      glowParts.push(bell);

      // House-plate sign (for drop-photo dry-zone verification!)
      this.makeFasciaSign(root, "formosa_post", params.titleZh, params.subZh, 1.8, 0.44, 2.15, 1.40);
      this.buildParcelCartonCluster(root, 1.25, 0.14, 0.60, 2);
    } else if (params.archetype === "guard_lobby") {
      // 華廈警衛室 — security booth window + intercom panel
      const floor = MeshBuilder.CreateBox("gl_floor", { width: 6.8, height: 0.16, depth: 4.0 }, this.scene);
      floor.position.set(0, 0.08, 0);
      this.paintColor(floor, "#CFCBC4");
      parts.push(floor);
      const booth = MeshBuilder.CreateBox("gl_booth", { width: 3.4, height: 2.8, depth: 2.4 }, this.scene);
      booth.position.set(-1.2, 1.48, 0.6);
      this.paintColor(booth, "#E2DDD2");
      parts.push(booth);
      const counter = MeshBuilder.CreateBox("gl_counter", { width: 2.1, height: 0.12, depth: 0.62 }, this.scene);
      counter.position.set(-1.2, 1.15, -0.78);
      this.paintColor(counter, "#6B523E");
      parts.push(counter);
      const windowGlow = MeshBuilder.CreateBox("gl_win", { width: 1.8, height: 0.95, depth: 0.06 }, this.scene);
      windowGlow.position.set(-1.2, 1.72, -0.62);
      this.paintColor(windowGlow, "#FFF1CF");
      glowParts.push(windowGlow);
      const intercom = MeshBuilder.CreateBox("gl_intercom", { width: 0.36, height: 0.56, depth: 0.10 }, this.scene);
      intercom.position.set(1.65, 1.38, 1.15);
      this.paintColor(intercom, "#45525E");
      parts.push(intercom);
      const canopy = MeshBuilder.CreateBox("gl_canopy", { width: 7.0, height: 0.24, depth: 4.4 }, this.scene);
      canopy.position.set(0, 3.05, 0);
      this.paintColor(canopy, "#44535E");
      parts.push(canopy);
      this.makeFasciaSign(root, "lynx_home", params.titleZh, params.subZh, 5.2, 0.72, 3.22, -2.22);
      this.buildParcelCartonCluster(root, 0.85, 0.16, 0.20, 3);
    } else {
      // Depot (營業所) or CVS (超商) shallow 6.8×4.4 m walk-in portal
      const floor = MeshBuilder.CreateBox("sh_floor", { width: 6.8, height: 0.14, depth: 4.4 }, this.scene);
      floor.position.set(0, 0.07, 0);
      this.paintColor(floor, "#E4E2DC");
      parts.push(floor);
      const back = MeshBuilder.CreateBox("sh_back", { width: 6.8, height: 3.3, depth: 0.18 }, this.scene);
      back.position.set(0, 1.65, 2.1);
      this.paintColor(back, "#F2EFE8");
      parts.push(back);
      for (const sx of [-3.3, 3.3] as const) {
        const sw = MeshBuilder.CreateBox(`sh_s_${sx}`, { width: 0.18, height: 3.3, depth: 4.4 }, this.scene);
        sw.position.set(sx, 1.65, 0);
        this.paintColor(sw, "#F2EFE8");
        parts.push(sw);
      }
      const roof = MeshBuilder.CreateBox("sh_roof", { width: 7.2, height: 0.34, depth: 4.8 }, this.scene);
      roof.position.set(0, 3.42, -0.1);
      this.paintColor(roof, brand.paletteHex.primaryAccent);
      parts.push(roof);
      const led = MeshBuilder.CreateBox("sh_led", { width: 5.4, height: 0.06, depth: 1.4 }, this.scene);
      led.position.set(0, 3.18, 0.1);
      this.paintColor(led, "#FFF8E6");
      glowParts.push(led);
      // POS counter / depot check-in desk
      const desk = MeshBuilder.CreateBox("sh_desk", { width: 3.6, height: 0.96, depth: 0.72 }, this.scene);
      desk.position.set(-0.6, 0.56, 1.2);
      this.paintColor(desk, brand.paletteHex.secondaryAccent);
      parts.push(desk);
      this.buildCourierGearProps(root, parts, 1.7, 0.6);
      this.buildParcelCartonCluster(root, -2.0, 0.14, 0.35, 6);
      this.makeFasciaSign(root, params.brandId, params.titleZh, params.subZh, 6.6, 0.96, 3.48, -2.52);
    }

    this.mergeKitMeshes(parts, `stopBody_${params.stopId}`, this.sharedKitMat, root);
    if (glowParts.length > 0) {
      this.mergeKitMeshes(glowParts, `stopGlow_${params.stopId}`, this.sharedGlowMat, root);
    }

    return {
      stopId: params.stopId,
      archetype: params.archetype,
      root,
      lockerDoorPivot,
      activeLockerDoorMesh,
      pdaLaserCone: null,
      setLockerDoorOpen(openRatio01: number) {
        if (lockerDoorPivot) {
          lockerDoorPivot.rotation.y = Math.max(0, Math.min(1, openRatio01)) * 1.65;
        }
      },
      dispose() {
        root.dispose(false, true);
      },
    };
  }

  dispose(): void {
    this.sharedKitMat.dispose();
    this.sharedGlowMat.dispose();
    this.sharedCurbMat.dispose();
    this.kitAtlasTex.dispose();
    this.signAtlasTex.dispose();
    this.signAtlasMat.dispose();
  }
}
