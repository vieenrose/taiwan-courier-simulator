/**
 * East-Taiwan B2C Courier M2.1 Multi-Tier Fleet Visual Builders:
 * - Tier 0 125cc Commercial Scooter (`國民商用機車` — 東華郵務 / 網速配)
 * - Tier 2A 3.5t–5t Dry Box Truck (Hino 300 / Canter cab-over, <= 6.0 m)
 * - Tier 2B 5t Dual-Zone Reefer (nose-mount refrigeration pod, dual-temp LED badge)
 * - 3-Piece 4-State Hydraulic Tail-Lift (`STOWED -> UNFOLDED_LEVEL -> LOWERED_GROUND -> RAISED_BED`)
 * - Thin-Instanced Steel-Wire Roll Cages (`物流籠車`, <= 2 active exterior cages per apron)
 *
 * Strictly shares existing `CompactVanVisual` PBR materials (`trimMat`, `glassMat`, `lampMat`,
 * `blinkMat`, `brakeMat`, `cartonMat`) + `getContactBlobMaterial(scene)` + 1 shared
 * `fleetLiveryMat` (**<= +1 mat total** over M2.0's 71 mats, zero heavy COE rigs!).
 */

import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  type AbstractMesh,
} from "@babylonjs/core";
import { getContactBlobMaterial } from "../textures";
import { M3WorldAtlas } from "./m3WorldAtlas.ts";
import {
  M2_PARODY_BRANDS,
  type FleetVehicleTier,
  type HydraulicTailLiftStatus,
  type SafeParodyBrandId,
} from "./m2/index.ts";

export interface SharedFleetMaterials {
  readonly trimMat: StandardMaterial;
  readonly glassMat: StandardMaterial;
  readonly lampMat: StandardMaterial;
  readonly blinkMat: StandardMaterial;
  readonly brakeMat: StandardMaterial;
  readonly cartonMat: StandardMaterial;
}

export interface Tier0ScooterVisual {
  readonly root: TransformNode;
  readonly bodyBankNode: TransformNode;
  readonly steerPivot: TransformNode;
  readonly trunkLidPivot: TransformNode;
  readonly footboardParcel: Mesh;
  readonly wheelMeshes: readonly AbstractMesh[];
  readonly shadowCasters: readonly AbstractMesh[];
  readonly setBankAngle: (rad: number) => void;
  readonly setTrunkOpen: (openRatio01: number) => void;
  readonly setFootboardParcelVisible: (visible: boolean) => void;
  readonly setSteeringAndSpin: (steerRad: number, spinRad: number) => void;
  readonly dispose: () => void;
}

export interface Tier2TruckVisual {
  readonly tier: "TIER_2A_BOX_3T5" | "TIER_2B_REEFER_DUAL";
  readonly root: TransformNode;
  readonly rearLeftDoorPivot: TransformNode;
  readonly rearRightDoorPivot: TransformNode;
  readonly curbDoorPivot: TransformNode;
  readonly tailLiftArmPivot: TransformNode;
  readonly tailLiftPlatformPivot: TransformNode;
  readonly tailLiftVerticalNode: TransformNode;
  readonly wheelMeshes: readonly AbstractMesh[];
  readonly shadowCasters: readonly AbstractMesh[];
  readonly syncTailLift: (status: HydraulicTailLiftStatus) => void;
  readonly setRearDoorsOpen: (openRatio01: number) => void;
  readonly setCurbDoorOpen: (openRatio01: number) => void;
  readonly setDualTempText: (frozenC: number, chilledC: number) => void;
  readonly setSteeringAndSpin: (steerRad: number, spinRad: number) => void;
  readonly dispose: () => void;
}

export interface RollCageVisualSet {
  readonly root: TransformNode;
  readonly syncCages: (
    poses: readonly {
      x: number;
      y: number;
      z: number;
      yaw: number;
      brakeLatched: boolean;
      hasColdTotes: boolean;
    }[],
  ) => void;
  readonly dispose: () => void;
}

export const TIER_WHEEL_RADIUS_M: Readonly<Record<FleetVehicleTier, number>> = {
  TIER_0_SCOOTER_125: 0.22,
  TIER_1_COMPACT_VAN: 0.308,
  TIER_2A_BOX_3T5: 0.365,
  TIER_2B_REEFER_DUAL: 0.365,
};

function vtxColor(mesh: Mesh, hex: string): Mesh {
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

function merge(parts: Mesh[], name: string): Mesh {
  const m = Mesh.MergeMeshes(
    parts.filter((p) => p.getTotalVertices() > 0),
    true,
    true,
    undefined,
    false,
    false,
  );
  if (!m) throw new Error(`fleetVehicles: failed to merge ${name}`);
  m.name = name;
  m.receiveShadows = true;
  return m;
}

function paintBoxTruckLiveryAtlas(
  tex: DynamicTexture,
  brandId: SafeParodyBrandId,
  isReefer: boolean,
  frozenC = -18.0,
  chilledC = 3.5,
): void {
  const brand = M2_PARODY_BRANDS[brandId];
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const W = 1024, H = 512;
  ctx.fillStyle = isReefer ? "#F8FAFC" : brand.primaryHex;
  ctx.fillRect(0, 0, W, H);

  // Left half (u: 0..0.5): Side cargo box livery — inset emblem + wordmark cleanly away from front corner post!
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 512, H);
  ctx.clip();
  ctx.fillStyle = isReefer ? "#F4F8FB" : brand.primaryHex;
  ctx.fillRect(0, 0, 512, H);
  ctx.fillStyle = isReefer ? "#0369A1" : brand.accentHex;
  ctx.fillRect(0, 392, 512, 120);
  ctx.fillStyle = isReefer ? "#38BDF8" : "#F4C430";
  ctx.fillRect(0, 370, 512, 24);
  if (isReefer) {
    // Dual-zone frozen/chilled graphic wave + badge
    ctx.fillStyle = "#0EA5E9";
    ctx.fillRect(0, 0, 512, 34);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText(`❄ 雙溫冷鏈  冷凍 ${frozenC.toFixed(1)}°C ｜ 冷藏 +${chilledC.toFixed(1)}°C`, 38, 24);
  }
  // Inset emblem & wordmark cleanly toward center (safe margin from front/rear corner posts!)
  ctx.fillStyle = isReefer ? "#0C4A6E" : brand.accentHex;
  ctx.beginPath();
  ctx.arc(198, 212, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 32px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(brand.nameZhTw.slice(0, 1), 198, 214);
  ctx.textAlign = "left";
  ctx.fillStyle = "#1E293B";
  ctx.font = "bold 38px sans-serif";
  ctx.fillText(brand.nameZhTw, 244, 206);
  ctx.fillStyle = isReefer ? "#0284C7" : brand.accentHex;
  ctx.font = "bold 17px sans-serif";
  ctx.fillText(brand.nameEn.toUpperCase(), 246, 240);
  ctx.restore();

  // Right half (u: 0.5..1.0): Full Bright White Insulated FRP Rear Barn Doors
  ctx.save();
  ctx.translate(512, 0);
  ctx.fillStyle = isReefer ? "#F8FAFC" : brand.primaryHex;
  ctx.fillRect(0, 0, 512, H);
  // Subtle crisp white FRP panel border & vertical center gasket seam
  ctx.strokeStyle = "#CBD5E1";
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, H - 8);
  ctx.fillStyle = "#475569";
  ctx.fillRect(253, 0, 6, H);

  // Top cold-chain dual-temp LED header banner
  ctx.fillStyle = isReefer ? "#0369A1" : brand.accentHex;
  ctx.fillRect(0, 0, 512, 68);
  ctx.fillStyle = "#0F172A";
  ctx.fillRect(96, 12, 320, 44);
  ctx.fillStyle = "#38BDF8";
  ctx.font = "bold 26px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    isReefer ? `${frozenC.toFixed(1)}°C | +${chilledC.toFixed(1)}°C` : "5T 營業用小貨車",
    256,
    35,
  );

  // Centered emblem + upright brand wordmark
  ctx.fillStyle = isReefer ? "#0C4A6E" : brand.accentHex;
  ctx.beginPath();
  ctx.arc(256, 168, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 42px sans-serif";
  ctx.fillText(brand.nameZhTw.slice(0, 1), 256, 170);

  ctx.fillStyle = "#1E293B";
  ctx.font = "bold 48px sans-serif";
  ctx.fillText(brand.nameZhTw, 256, 266);
  ctx.fillStyle = isReefer ? "#0284C7" : brand.accentHex;
  ctx.font = "bold 20px sans-serif";
  ctx.fillText(brand.nameEn.toUpperCase(), 256, 304);

  // Bottom accent stripe + upright Taiwan plate `KLC-2088`
  ctx.fillStyle = isReefer ? "#38BDF8" : "#F4C430";
  ctx.fillRect(0, 356, 512, 18);
  ctx.fillStyle = isReefer ? "#0369A1" : brand.accentHex;
  ctx.fillRect(0, 374, 512, 138);

  // MOTC red/white reflective tape bar across bottom edge
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#DC2626" : "#F8FAFC";
    ctx.fillRect(16 + i * 60, 480, 60, 18);
  }

  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(162, 396, 188, 66);
  ctx.strokeStyle = "#1E293B";
  ctx.lineWidth = 4;
  ctx.strokeRect(162, 396, 188, 66);
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 30px monospace";
  ctx.fillText(isReefer ? "KLC-2088" : "KLC-2035", 256, 431);
  ctx.restore();

  tex.update(false);
}

function mapBoxUvRegion(mesh: Mesh, u0: number, u1: number, v0: number, v1: number): Mesh {
  const uvs = mesh.getVerticesData("uv");
  if (!uvs) return mesh;
  const out = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) {
    out[i] = u0 + uvs[i]! * (u1 - u0);
    out[i + 1] = v0 + uvs[i + 1]! * (v1 - v0);
  }
  mesh.setVerticesData("uv", out);
  return mesh;
}

/**
 * Map side cargo box livery strictly onto the OUTER normal face (`outerNormalX`: -1 left, +1 right).
 * Interior walls, top, bottom & edges map to clean solid white insulated FRP (ZERO decal bleed!).
 */
function mapSideLiveryHalf(
  mesh: Mesh,
  zMin: number,
  zMax: number,
  yMin: number,
  yMax: number,
  cy = 0,
  cz = 0,
  outerNormalX: -1 | 1 = 1,
): Mesh {
  const pos = mesh.getVerticesData("position");
  const norm = mesh.getVerticesData("normal");
  const uvs = mesh.getVerticesData("uv");
  if (!pos || !norm || !uvs) return mesh;
  const out = new Float32Array(uvs.length);
  const zSpan = Math.max(0.01, zMax - zMin);
  const ySpan = Math.max(0.01, yMax - yMin);
  for (let i = 0; i < pos.length / 3; i++) {
    const nx = norm[i * 3]!;
    const py = pos[i * 3 + 1]! + cy;
    const pz = pos[i * 3 + 2]! + cz;
    const isOuter = outerNormalX > 0 ? nx > 0.7 : nx < -0.7;
    if (isOuter) {
      // Looking from outside truck:
      // -X left side: +Z (front) is screen-LEFT => u=0 at zMax, u=1 at zMin
      // +X right side: -Z (rear) is screen-LEFT => u=0 at zMin, u=1 at zMax
      const un = outerNormalX < 0 ? (zMax - pz) / zSpan : (pz - zMin) / zSpan;
      const vn = 1 - (py - yMin) / ySpan;
      out[i * 2] = 0.008 + Math.max(0, Math.min(1, un)) * 0.484;
      out[i * 2 + 1] = 0.01 + Math.max(0, Math.min(1, vn)) * 0.98;
    } else {
      // Clean solid white insulated FRP swatch on interior wall & edges (v=0.24 sits in pure #F8FAFC corner with tex.update(false))!
      out[i * 2] = 0.54;
      out[i * 2 + 1] = 0.24;
    }
  }
  mesh.setVerticesData("uv", out);
  return mesh;
}

function buildWheelTemplate(
  scene: Scene,
  name: string,
  radius: number,
  width: number,
  rimDiam: number,
  trimMat: StandardMaterial,
): Mesh {
  const tire = vtxColor(
    MeshBuilder.CreateCylinder(`${name}_tire`, { diameter: radius * 2, height: width, tessellation: 18 }, scene),
    "#1B1F23",
  );
  tire.rotation.z = Math.PI / 2;
  tire.bakeCurrentTransformIntoVertices();

  const shoulderL = vtxColor(
    MeshBuilder.CreateTorus(`${name}_sL`, { diameter: radius * 1.62, thickness: width * 0.46, tessellation: 18 }, scene),
    "#23282D",
  );
  shoulderL.rotation.z = Math.PI / 2;
  shoulderL.position.x = -width * 0.34;
  shoulderL.bakeCurrentTransformIntoVertices();

  const shoulderR = vtxColor(
    MeshBuilder.CreateTorus(`${name}_sR`, { diameter: radius * 1.62, thickness: width * 0.46, tessellation: 18 }, scene),
    "#23282D",
  );
  shoulderR.rotation.z = Math.PI / 2;
  shoulderR.position.x = width * 0.34;
  shoulderR.bakeCurrentTransformIntoVertices();

  const rim = vtxColor(
    MeshBuilder.CreateCylinder(`${name}_rim`, { diameter: rimDiam, height: width + 0.03, tessellation: 14 }, scene),
    "#EFF4F8",
  );
  rim.rotation.z = Math.PI / 2;
  rim.bakeCurrentTransformIntoVertices();

  const hub = vtxColor(
    MeshBuilder.CreateCylinder(`${name}_hub`, { diameter: rimDiam * 0.42, height: width + 0.05, tessellation: 10 }, scene),
    "#64748B",
  );
  hub.rotation.z = Math.PI / 2;
  hub.bakeCurrentTransformIntoVertices();

  const m = merge([tire, shoulderL, shoulderR, rim, hub], name);
  m.material = trimMat;
  m.setEnabled(false);
  return m;
}

export class FleetVisualManager {
  readonly scene: Scene;
  readonly sharedMats: SharedFleetMaterials;
  readonly fleetLiveryTex: DynamicTexture;
  readonly fleetLiveryMat: StandardMaterial;
  readonly scooter: Tier0ScooterVisual;
  readonly boxTruck2A: Tier2TruckVisual;
  readonly reeferTruck2B: Tier2TruckVisual;
  readonly rollCages: RollCageVisualSet;

  constructor(scene: Scene, parent: TransformNode, sharedMats: SharedFleetMaterials) {
    this.scene = scene;
    this.sharedMats = sharedMats;

    // Single shared fleet livery material (+1 mat total for ALL Tier 2A/2B trucks!)
    this.fleetLiveryTex = new DynamicTexture("fleetLiveryTex", { width: 1024, height: 512 }, scene, false);
    this.fleetLiveryTex.hasAlpha = false;
    paintBoxTruckLiveryAtlas(this.fleetLiveryTex, "lynx_home", true);

    this.fleetLiveryMat = new StandardMaterial("fleet_liveryMat", scene);
    this.fleetLiveryMat.diffuseTexture = this.fleetLiveryTex;
    this.fleetLiveryMat.emissiveTexture = this.fleetLiveryTex;
    this.fleetLiveryMat.emissiveColor = new Color3(0.24, 0.24, 0.24);
    this.fleetLiveryMat.specularColor = new Color3(0.68, 0.72, 0.78);
    this.fleetLiveryMat.specularPower = 88;

    this.scooter = this.buildTier0Scooter(parent);
    this.boxTruck2A = this.buildTier2Truck(parent, "TIER_2A_BOX_3T5", "wind_grid");
    this.reeferTruck2B = this.buildTier2Truck(parent, "TIER_2B_REEFER_DUAL", "lynx_home");
    this.rollCages = this.buildRollCagePool();

    this.scooter.root.setEnabled(false);
    this.boxTruck2A.root.setEnabled(false);
    this.reeferTruck2B.root.setEnabled(false);
  }

  private buildTier0Scooter(parent: TransformNode): Tier0ScooterVisual {
    const root = new TransformNode("tier0ScooterRoot", this.scene);
    root.parent = parent;
    const bodyBankNode = new TransformNode("sc_bankNode", this.scene);
    bodyBankNode.parent = root;

    const r = TIER_WHEEL_RADIUS_M.TIER_0_SCOOTER_125; // 0.22 m
    const trim = this.sharedMats.trimMat;
    const m3Atlas = M3WorldAtlas.forScene(this.scene);

    // M3.0 Re-sculpted Taiwanese 125cc utility scooter silhouette!
    // Body paint luma lifted +22% (jade `#34A474` / `#2A8E63`, zero #081812 black crush!)
    const paintMain = "#3EB883";
    const paintTrim = "#31A170";
    const paintCream = "#FDF5D8";
    const parts: Mesh[] = [];

    // Tapered helper for smooth organic fairing cross-sections
    const taperBox = (m: Mesh, topScaleX: number, topScaleZ = 1, bottomScaleX = 1) => {
      const p = m.getVerticesData("position");
      if (!p) return m;
      let minY = Infinity, maxY = -Infinity;
      for (let i = 1; i < p.length; i += 3) {
        if (p[i]! < minY) minY = p[i]!;
        if (p[i]! > maxY) maxY = p[i]!;
      }
      const span = Math.max(0.01, maxY - minY);
      for (let i = 0; i < p.length; i += 3) {
        const t = (p[i + 1]! - minY) / span;
        p[i] = p[i]! * (bottomScaleX + (topScaleX - bottomScaleX) * t);
        p[i + 2] = p[i + 2]! * (1 + (topScaleZ - 1) * t);
      }
      m.setVerticesData("position", p);
      m.createNormals(false);
      return m;
    };

    // Flat step-through footboard (`腳踏板載貨`) + rounded frame rails
    const board = vtxColor(MeshBuilder.CreateBox("sc0_board", { width: 0.44, height: 0.075, depth: 0.64 }, this.scene), "#2E363E");
    board.position.set(0, 0.255, 0.14);
    parts.push(board);
    // Curved lower belly fairing linking footboard to front & rear
    const belly = vtxColor(MeshBuilder.CreateBox("sc0_belly", { width: 0.40, height: 0.11, depth: 0.92 }, this.scene), paintTrim);
    belly.position.set(0, 0.22, -0.02);
    taperBox(belly, 1.04, 0.94, 0.80);
    parts.push(belly);

    // Tapered sculpted front leg-shield fairing (angled nose cone + swept knee wings!)
    const shieldLow = vtxColor(MeshBuilder.CreateBox("sc0_shieldLow", { width: 0.46, height: 0.36, depth: 0.26 }, this.scene), paintMain);
    shieldLow.position.set(0, 0.45, 0.50);
    shieldLow.rotation.x = -0.26;
    taperBox(shieldLow, 1.06, 0.78, 0.82);
    parts.push(shieldLow);

    const shieldUp = vtxColor(MeshBuilder.CreateBox("sc0_shieldUp", { width: 0.49, height: 0.36, depth: 0.22 }, this.scene), paintMain);
    shieldUp.position.set(0, 0.72, 0.45);
    shieldUp.rotation.x = -0.32;
    taperBox(shieldUp, 0.66, 0.72, 1.02);
    parts.push(shieldUp);

    // Nose garnish accent (V-trim cream stripe on front apron)
    const vTrim = vtxColor(MeshBuilder.CreateBox("sc0_vTrim", { width: 0.20, height: 0.32, depth: 0.06 }, this.scene), paintCream);
    vTrim.position.set(0, 0.62, 0.58);
    vTrim.rotation.x = -0.30;
    taperBox(vTrim, 0.55, 1.0, 0.22);
    parts.push(vTrim);

    // Swept aerodynamic front mudguard arching cleanly over the front tire!
    const mudguard = vtxColor(MeshBuilder.CreateCylinder("sc0_fender", { diameter: 0.50, height: 0.17, tessellation: 14, arc: 0.46 }, this.scene), paintMain);
    mudguard.rotation.z = Math.PI / 2;
    mudguard.rotation.x = -0.38;
    mudguard.position.set(0, 0.26, 0.62);
    parts.push(mudguard);

    // Tapered rear body & curved tail fairing (East-Taiwan 125cc profile!)
    const rearBody = vtxColor(MeshBuilder.CreateBox("sc0_body", { width: 0.46, height: 0.33, depth: 0.74 }, this.scene), paintMain);
    rearBody.position.set(0, 0.47, -0.28);
    taperBox(rearBody, 0.86, 0.90, 0.96);
    parts.push(rearBody);
    const tailSweep = vtxColor(MeshBuilder.CreateBox("sc0_tailSweep", { width: 0.34, height: 0.18, depth: 0.26 }, this.scene), paintTrim);
    tailSweep.position.set(0, 0.54, -0.66);
    tailSweep.rotation.x = 0.26;
    taperBox(tailSweep, 0.82, 0.82, 1.0);
    parts.push(tailSweep);

    // Sculpted dual-density dark grey saddle seat + passenger grab rail
    const seat = vtxColor(MeshBuilder.CreateBox("sc0_seat", { width: 0.36, height: 0.125, depth: 0.68 }, this.scene), "#2A3036");
    seat.position.set(0, 0.695, -0.22);
    taperBox(seat, 0.86, 0.94, 1.02);
    parts.push(seat);
    // Warm cream reflective accent stripe along flanks
    const stripe = vtxColor(MeshBuilder.CreateBox("sc0_stripe", { width: 0.45, height: 0.055, depth: 0.66 }, this.scene), paintCream);
    stripe.position.set(0, 0.47, -0.27);
    parts.push(stripe);
    // Rear mud flap + white license plate bracket
    const mudFlap = vtxColor(MeshBuilder.CreateBox("sc0_mudFlap", { width: 0.22, height: 0.24, depth: 0.035 }, this.scene), "#1F2429");
    mudFlap.position.set(0, 0.38, -0.78);
    mudFlap.rotation.x = -0.22;
    parts.push(mudFlap);
    // Chrome exhaust heat-shield pipe on right side (`排氣管`)
    const exhaust = vtxColor(MeshBuilder.CreateCylinder("sc0_exhaust", { diameter: 0.09, height: 0.66, tessellation: 10 }, this.scene), "#64748B");
    exhaust.rotation.x = Math.PI / 2 - 0.16;
    exhaust.position.set(0.24, 0.29, -0.44);
    parts.push(exhaust);
    const heatShield = vtxColor(MeshBuilder.CreateBox("sc0_exShield", { width: 0.03, height: 0.08, depth: 0.42 }, this.scene), "#CBD5E1");
    heatShield.position.set(0.285, 0.30, -0.44);
    heatShield.rotation.x = -0.16;
    parts.push(heatShield);

    // Solid tubular rear cargo rack + 6-slot rear FRP insulated trunk w/ 2 visible parcels!
    const tW = 0.48, tH = 0.35, tD = 0.46, tCy = 0.92, tCz = -0.78;
    const tBot = vtxColor(MeshBuilder.CreateBox("sc0_trBot", { width: tW, height: 0.04, depth: tD }, this.scene), paintTrim);
    tBot.position.set(0, tCy - tH * 0.5 + 0.02, tCz);
    parts.push(tBot);
    for (const sx of [-1, 1] as const) {
      const tw = vtxColor(MeshBuilder.CreateBox(`sc0_trS_${sx}`, { width: 0.035, height: tH, depth: tD }, this.scene), paintTrim);
      tw.position.set(sx * (tW * 0.5 - 0.018), tCy, tCz);
      parts.push(tw);
      // Solid carrier rack bracket anchoring trunk to seat frame
      const brace = vtxColor(MeshBuilder.CreateBox(`sc0_rkBr_${sx}`, { width: 0.04, height: 0.04, depth: 0.48 }, this.scene), "#94A3B8");
      brace.position.set(sx * 0.17, 0.72, -0.64);
      parts.push(brace);
    }
    const tFront = vtxColor(MeshBuilder.CreateBox("sc0_trF", { width: tW, height: tH, depth: 0.035 }, this.scene), paintTrim);
    tFront.position.set(0, tCy, tCz + tD * 0.5 - 0.018);
    parts.push(tFront);
    const tBack = vtxColor(MeshBuilder.CreateBox("sc0_trB", { width: tW, height: tH, depth: 0.035 }, this.scene), paintTrim);
    tBack.position.set(0, tCy, tCz - tD * 0.5 + 0.018);
    parts.push(tBack);
    const trP1 = vtxColor(MeshBuilder.CreateBox("sc0_trP1", { width: 0.19, height: 0.24, depth: 0.22 }, this.scene), "#C89B64");
    trP1.position.set(-0.09, tCy - 0.02, tCz + 0.02);
    parts.push(trP1);
    const trP2 = vtxColor(MeshBuilder.CreateBox("sc0_trP2", { width: 0.18, height: 0.18, depth: 0.22 }, this.scene), "#D9B382");
    trP2.position.set(0.10, tCy - 0.05, tCz - 0.03);
    parts.push(trP2);

    // Deployed center kickstand (`中柱`) firmly resting on ground (y = 0.00!) when parked!
    for (const sx of [-0.14, 0.14] as const) {
      const cLeg = vtxColor(MeshBuilder.CreateCylinder(`sc0_centerStand_${sx}`, { diameter: 0.026, height: 0.25, tessellation: 6 }, this.scene), "#64748B");
      cLeg.position.set(sx, 0.115, -0.10);
      cLeg.rotation.x = 0.16;
      parts.push(cLeg);
    }
    const cFootBar = vtxColor(MeshBuilder.CreateCylinder("sc0_centerStandBar", { diameter: 0.026, height: 0.30, tessellation: 6 }, this.scene), "#475569");
    cFootBar.rotation.z = Math.PI / 2;
    cFootBar.position.set(0, 0.018, -0.12);
    parts.push(cFootBar);

    const bodyMesh = merge(parts, "tier0Scooter_body");
    bodyMesh.material = trim;
    bodyMesh.parent = bodyBankNode;

    // Shared m3_world_atlas decals merged into ONE tiny draw (+0 extra mats!):
    // - Ribbed rubber footboard mat
    // - White Taiwan rear license plate `M3-819`
    // - Side safe parody livery logo (`東華郵務 速配`) on rear trunk sides
    const dParts: Mesh[] = [];
    const fbMat = MeshBuilder.CreateBox("sc0_fbMat", { width: 0.38, height: 0.014, depth: 0.44 }, this.scene);
    fbMat.position.set(0, 0.298, 0.16);
    m3Atlas.applyUv(fbMat, "scooter_mat");
    dParts.push(fbMat);

    const plate = MeshBuilder.CreateBox("sc0_plate", { width: 0.21, height: 0.11, depth: 0.018 }, this.scene);
    plate.position.set(0, 0.44, -0.805);
    plate.rotation.x = -0.22;
    m3Atlas.applyUvFrontZ(plate, "scooter_plate", 0.21, 0.11);
    dParts.push(plate);

    for (const sx of [-1, 1] as const) {
      const decal = MeshBuilder.CreatePlane(`sc0_logo_${sx}`, { width: 0.40, height: 0.14 }, this.scene);
      decal.position.set(sx * (tW * 0.5 + 0.004), tCy, tCz);
      decal.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      m3Atlas.applyUv(decal, "scooter_livery");
      dParts.push(decal);
    }
    const decalMesh = merge(dParts, "tier0Scooter_decals");
    decalMesh.material = m3Atlas.material;
    decalMesh.parent = bodyBankNode;

    // Hinged rear FRP trunk lid (animates upward for loading/unloading!)
    const trunkLidPivot = new TransformNode("sc0_trunkLidPivot", this.scene);
    trunkLidPivot.parent = bodyBankNode;
    trunkLidPivot.position.set(0, 1.10, -0.55);
    const lid = vtxColor(MeshBuilder.CreateBox("sc0_trunkLid", { width: 0.50, height: 0.055, depth: 0.48 }, this.scene), paintCream);
    lid.position.set(0, 0.028, -0.23);
    lid.material = trim;
    lid.parent = trunkLidPivot;

    // Tapered handlebar cowl + 2 crisp rear-view mirror stalks (`後照鏡`) + emissive headlamp!
    // Bake each sub-part's transform into vertices BEFORE merging into `tier0Scooter_handlebar`
    // (0 extra draw calls!) so stalks and mirror heads silhouette clearly above the cowl.
    const steerPivot = new TransformNode("sc0_steerPivot", this.scene);
    steerPivot.parent = bodyBankNode;
    steerPivot.position.set(0, 0.90, 0.44);
    const hParts: Mesh[] = [];
    const bar = vtxColor(MeshBuilder.CreateCylinder("sc0_bar", { diameter: 0.044, height: 0.70, tessellation: 8 }, this.scene), "#2A3036");
    bar.rotation.z = Math.PI / 2;
    bar.bakeCurrentTransformIntoVertices();
    hParts.push(bar);
    const cowl = vtxColor(MeshBuilder.CreateBox("sc0_cowl", { width: 0.34, height: 0.19, depth: 0.22 }, this.scene), paintMain);
    cowl.position.set(0, 0.02, 0.04);
    taperBox(cowl, 0.78, 0.80, 1.0);
    cowl.bakeCurrentTransformIntoVertices();
    hParts.push(cowl);
    const hMerged = merge(hParts, "tier0Scooter_handlebar");
    hMerged.material = trim;
    hMerged.parent = steerPivot;

    // Pair of clearly silhouetted rear-view mirror stalks + oval heads (`後照鏡`)
    // rising +0.28 m above the handlebar cowl: gunmetal/silver rim + bright sky-silver glass
    // so both mirrors stand out crisply against dark doorways & recipients behind them!
    // M4.0: Slimmer realistic rear-view mirror stalks (~37.5% slimmer: 0.032 -> 0.020)
    const mirParts: Mesh[] = [];
    for (const sx of [-0.28, 0.28] as const) {
      const stalk = vtxColor(
        MeshBuilder.CreateCylinder(`sc0_mirrorStalk_${sx}`, { diameter: 0.020, height: 0.34, tessellation: 8 }, this.scene),
        "#475569",
      );
      stalk.position.set(sx, 0.21, -0.02);
      stalk.rotation.z = sx > 0 ? -0.24 : 0.24;
      stalk.bakeCurrentTransformIntoVertices();
      mirParts.push(stalk);
      const mirRim = vtxColor(
        MeshBuilder.CreateBox(`sc0_mirrorHead_${sx}`, { width: 0.175, height: 0.105, depth: 0.038, sideOrientation: Mesh.DOUBLESIDE }, this.scene),
        "#CBD5E1",
      );
      mirRim.position.set(sx * 1.24, 0.38, -0.02);
      mirRim.bakeCurrentTransformIntoVertices();
      mirParts.push(mirRim);
      const mirInner = vtxColor(
        MeshBuilder.CreateBox(`sc0_mirrorInner_${sx}`, { width: 0.15, height: 0.082, depth: 0.014, sideOrientation: Mesh.DOUBLESIDE }, this.scene),
        "#1E293B",
      );
      mirInner.position.set(sx * 1.24, 0.38, -0.034);
      mirInner.bakeCurrentTransformIntoVertices();
      mirParts.push(mirInner);
      const mirGlass = vtxColor(
        MeshBuilder.CreateBox(`sc0_mirrorGlass_${sx}`, { width: 0.135, height: 0.068, depth: 0.014, sideOrientation: Mesh.DOUBLESIDE }, this.scene),
        "#E0F2FE",
      );
      mirGlass.position.set(sx * 1.24, 0.38, -0.041);
      mirGlass.bakeCurrentTransformIntoVertices();
      mirParts.push(mirGlass);
    }
    const mirMerged = merge(mirParts, "tier0Scooter_mirrors");
    mirMerged.material = trim;
    mirMerged.alwaysSelectAsActiveMesh = true;
    mirMerged.parent = steerPivot;

    const headLamp = MeshBuilder.CreateBox("sc0_hl", { width: 0.18, height: 0.10, depth: 0.05 }, this.scene);
    headLamp.position.set(0, 0.01, 0.145);
    headLamp.material = this.sharedMats.lampMat;
    headLamp.parent = steerPivot;

    const tailLamp = MeshBuilder.CreateBox("sc0_tl", { width: 0.22, height: 0.085, depth: 0.04 }, this.scene);
    tailLamp.position.set(0, 0.59, -0.78);
    tailLamp.material = this.sharedMats.brakeMat;
    tailLamp.parent = bodyBankNode;

    // Front footboard S90 parcel slot (`腳踏板載貨`)
    const footboardParcel = vtxColor(MeshBuilder.CreateBox("sc0_footParcel", { width: 0.34, height: 0.28, depth: 0.34 }, this.scene), "#C89B64");
    footboardParcel.position.set(0, 0.44, 0.16);
    footboardParcel.material = this.sharedMats.cartonMat;
    footboardParcel.parent = bodyBankNode;

    // 2 Rotating Wheels seated strictly flush at y = 0.000 m!
    const wTemplate = buildWheelTemplate(this.scene, "sc0_wheelTpl", r, 0.115, 0.24, trim);
    const frontWheel = wTemplate.createInstance("sc0_wheel_0");
    frontWheel.position.set(0, r, 0.62);
    frontWheel.parent = bodyBankNode;
    const rearWheel = wTemplate.createInstance("sc0_wheel_1");
    rearWheel.position.set(0, r, -0.58);
    rearWheel.parent = bodyBankNode;

    // Shared soft-alpha contact AO decal (+0 new mats!)
    const ao = MeshBuilder.CreateGround("contactShadow_scooter", { width: 0.85, height: 1.95 }, this.scene);
    ao.material = getContactBlobMaterial(this.scene);
    ao.position.set(0, 0.014, 0.02);
    ao.parent = root;
    ao.isPickable = false;

    root.metadata = {
      ...(root.metadata ?? {}),
      scooterMirrorAndStandSubmeshPresent: true,
      hasCenterStand: true,
      hasRearMirrors: true,
      licensePlate: "M3-819",
      paintHex: paintMain,
    };

    return {
      root,
      bodyBankNode,
      steerPivot,
      trunkLidPivot,
      footboardParcel,
      wheelMeshes: [frontWheel, rearWheel],
      shadowCasters: [bodyMesh, lid, hMerged, footboardParcel],
      setBankAngle(rad: number) {
        bodyBankNode.rotation.z = rad;
      },
      setTrunkOpen(openRatio01: number) {
        trunkLidPivot.rotation.x = Math.max(0, Math.min(1, openRatio01)) * 1.45;
      },
      setFootboardParcelVisible(visible: boolean) {
        footboardParcel.setEnabled(visible);
      },
      setSteeringAndSpin(steerRad: number, spinRad: number) {
        steerPivot.rotation.y = steerRad * 0.8;
        frontWheel.rotation.y = steerRad * 0.8;
        frontWheel.rotation.x = spinRad;
        rearWheel.rotation.x = spinRad;
      },
      dispose() {
        root.dispose(false, true);
        wTemplate.dispose();
      },
    };
  }

  private buildTier2Truck(
    parent: TransformNode,
    tier: "TIER_2A_BOX_3T5" | "TIER_2B_REEFER_DUAL",
    brandId: SafeParodyBrandId,
  ): Tier2TruckVisual {
    const isReefer = tier === "TIER_2B_REEFER_DUAL";
    const root = new TransformNode(`tier2Root_${tier}`, this.scene);
    root.parent = parent;

    const r = TIER_WHEEL_RADIUS_M[tier]; // 0.365 m
    const halfWb = 1.62;                 // 3.24 m wheelbase
    const halfTrack = 0.84;
    const W = 1.96;
    const boxL = 3.82;
    const boxH = 1.98;
    const deckY = 0.84;
    const halfW = W * 0.5;
    const trim = this.sharedMats.trimMat;

    // 1. Insulated Cargo Box & Cab-Over Shell (mapped to single `fleetLiveryMat`!)
    const liveryParts: Mesh[] = [];
    // Box shell — left, right, roof, front wall
    const boxLeft = MeshBuilder.CreateBox(`t2_bL_${tier}`, { width: 0.08, height: boxH, depth: boxL }, this.scene);
    boxLeft.position.set(-halfW + 0.04, deckY + boxH * 0.5, -0.98);
    mapSideLiveryHalf(boxLeft, -2.89, 0.93, deckY, deckY + boxH, deckY + boxH * 0.5, -0.98, -1);
    liveryParts.push(boxLeft);

    const boxRight = MeshBuilder.CreateBox(`t2_bR_${tier}`, { width: 0.08, height: boxH, depth: boxL }, this.scene);
    boxRight.position.set(halfW - 0.04, deckY + boxH * 0.5, -0.98);
    mapSideLiveryHalf(boxRight, -2.89, 0.93, deckY, deckY + boxH, deckY + boxH * 0.5, -0.98, 1);
    liveryParts.push(boxRight);

    const boxRoof = mapBoxUvRegion(
      MeshBuilder.CreateBox(`t2_bRoof_${tier}`, { width: W, height: 0.10, depth: boxL }, this.scene),
      0.52, 0.58, 0.20, 0.28,
    );
    boxRoof.position.set(0, deckY + boxH - 0.05, -0.98);
    liveryParts.push(boxRoof);

    const boxFront = mapBoxUvRegion(
      MeshBuilder.CreateBox(`t2_bFront_${tier}`, { width: W, height: boxH, depth: 0.09 }, this.scene),
      0.52, 0.58, 0.20, 0.28,
    );
    boxFront.position.set(0, deckY + boxH * 0.5, 0.90);
    liveryParts.push(boxFront);

    // Cab-over Hino 300 / Canter forward-tilt cab (clean solid white paint!)
    const cabBase = mapBoxUvRegion(
      MeshBuilder.CreateBox(`t2_cabLow_${tier}`, { width: 1.88, height: 0.96, depth: 1.56 }, this.scene),
      0.52, 0.58, 0.20, 0.28,
    );
    cabBase.position.set(0, 1.04, 1.98);
    liveryParts.push(cabBase);

    const cabRoof = mapBoxUvRegion(
      MeshBuilder.CreateBox(`t2_cabRoof_${tier}`, { width: 1.82, height: 0.14, depth: 1.38 }, this.scene),
      0.52, 0.58, 0.20, 0.28,
    );
    cabRoof.position.set(0, 2.26, 1.90);
    liveryParts.push(cabRoof);

    for (const s of [-1, 1] as const) {
      const aP = mapBoxUvRegion(
        MeshBuilder.CreateBox(`t2_aP_${s}_${tier}`, { width: 0.09, height: 0.78, depth: 0.11 }, this.scene),
        0.52, 0.58, 0.20, 0.28,
      );
      aP.position.set(s * 0.87, 1.88, 2.66);
      aP.rotation.x = -0.22;
      liveryParts.push(aP);

      const bP = mapBoxUvRegion(
        MeshBuilder.CreateBox(`t2_bP_${s}_${tier}`, { width: 0.09, height: 0.82, depth: 0.26 }, this.scene),
        0.52, 0.58, 0.20, 0.28,
      );
      bP.position.set(s * 0.87, 1.88, 1.34);
      liveryParts.push(bP);
    }

    const liveryMesh = merge(liveryParts, `tier2Body_${tier}`);
    liveryMesh.material = this.fleetLiveryMat;
    liveryMesh.parent = root;

    // 2. Chassis, Bumpers, Grille, Mirrors, Reefer Pod, Wheel Arches, MOTC Tape
    const tParts: Mesh[] = [];
    const deck = vtxColor(MeshBuilder.CreateBox(`t2_deck_${tier}`, { width: W - 0.1, height: 0.10, depth: boxL }, this.scene), "#2B3136");
    deck.position.set(0, deckY - 0.02, -0.98);
    tParts.push(deck);
    const frame = vtxColor(MeshBuilder.CreateBox(`t2_frame_${tier}`, { width: 0.92, height: 0.22, depth: 5.42 }, this.scene), "#1C2126");
    frame.position.set(0, 0.56, 0.0);
    tParts.push(frame);
    const frontBumper = vtxColor(MeshBuilder.CreateBox(`t2_fBmp_${tier}`, { width: 1.94, height: 0.28, depth: 0.22 }, this.scene), "#22282E");
    frontBumper.position.set(0, 0.52, 2.74);
    tParts.push(frontBumper);
    const rearBumper = vtxColor(MeshBuilder.CreateBox(`t2_rBmp_${tier}`, { width: W, height: 0.22, depth: 0.18 }, this.scene), "#22282E");
    rearBumper.position.set(0, 0.52, -2.84);
    tParts.push(rearBumper);
    const grille = vtxColor(MeshBuilder.CreateBox(`t2_grille_${tier}`, { width: 1.24, height: 0.28, depth: 0.07 }, this.scene), "#181D22");
    grille.position.set(0, 0.88, 2.76);
    tParts.push(grille);
    // Cab interior silhouette (dash + dual seats)
    const dash = vtxColor(MeshBuilder.CreateBox(`t2_dash_${tier}`, { width: 1.66, height: 0.36, depth: 0.42 }, this.scene), "#20262C");
    dash.position.set(0, 1.56, 2.34);
    tParts.push(dash);
    for (const sx of [-0.46, 0.46] as const) {
      const seat = vtxColor(MeshBuilder.CreateBox(`t2_seat_${sx}_${tier}`, { width: 0.48, height: 0.62, depth: 0.44 }, this.scene), "#303840");
      seat.position.set(sx, 1.52, 1.66);
      tParts.push(seat);
      // Side mirror assemblies
      const mArm = vtxColor(MeshBuilder.CreateBox(`t2_mArm_${sx}_${tier}`, { width: 0.22, height: 0.04, depth: 0.04 }, this.scene), "#181D22");
      mArm.position.set(sx * 2.15, 1.98, 2.48);
      tParts.push(mArm);
      const mHsg = vtxColor(MeshBuilder.CreateBox(`t2_mHsg_${sx}_${tier}`, { width: 0.11, height: 0.34, depth: 0.08 }, this.scene), "#181D22");
      mHsg.position.set(sx * 2.38, 1.94, 2.46);
      tParts.push(mHsg);
    }
    // MOTC red/white reflective perimeter tape along lower box skirt
    for (const s of [-1, 1] as const) {
      for (let i = 0; i < 10; i++) {
        const seg = vtxColor(
          MeshBuilder.CreateBox(`t2_motc_${s}_${i}_${tier}`, { width: 0.025, height: 0.055, depth: 0.32 }, this.scene),
          i % 2 === 0 ? "#D92A2A" : "#F5F7FA",
        );
        seg.position.set(s * (halfW + 0.005), deckY + 0.02, -2.65 + i * 0.36);
        tParts.push(seg);
      }
      // Recessed wheel arches tucked inboard
      for (const wz of [halfWb, -halfWb] as const) {
        const arch = vtxColor(
          MeshBuilder.CreateCylinder(`t2_arch_${s}_${wz}_${tier}`, { diameter: r * 2 + 0.14, height: 0.26, tessellation: 16 }, this.scene),
          "#14181B",
        );
        arch.rotation.z = Math.PI / 2;
        arch.position.set(s * (halfTrack - 0.18), r + 0.05, wz);
        tParts.push(arch);
      }
    }
    // Tier 2B nose-mounted refrigeration condenser pod!
    if (isReefer) {
      const pod = vtxColor(MeshBuilder.CreateBox("t2_reeferPod", { width: 1.48, height: 0.56, depth: 0.62 }, this.scene), "#EEF4F8");
      pod.position.set(0, 2.58, 1.24);
      tParts.push(pod);
      const podGrille = vtxColor(MeshBuilder.CreateBox("t2_reeferGrille", { width: 1.18, height: 0.34, depth: 0.06 }, this.scene), "#1E293B");
      podGrille.position.set(0, 2.58, 1.56);
      tParts.push(podGrille);
      const podLed = vtxColor(MeshBuilder.CreateBox("t2_reeferLed", { width: 0.42, height: 0.12, depth: 0.06 }, this.scene), "#0EA5E9");
      podLed.position.set(-0.62, 2.58, 1.57);
      tParts.push(podLed);
    }

    const trimMesh = merge(tParts, `tier2Trim_${tier}`);
    trimMesh.material = trim;
    trimMesh.parent = root;

    // 3. Translucent Fresnel Cab Glass + Transparent PVC Strip Curtain (`透明PVC塑膠門簾`)
    const gParts: Mesh[] = [];
    const ws = MeshBuilder.CreateBox(`t2_ws_${tier}`, { width: 1.72, height: 0.72, depth: 0.04 }, this.scene);
    ws.position.set(0, 1.88, 2.68);
    ws.rotation.x = -0.22;
    gParts.push(ws);
    for (const s of [-1, 1] as const) {
      const sw = MeshBuilder.CreateBox(`t2_sw_${s}_${tier}`, { width: 0.03, height: 0.58, depth: 1.08 }, this.scene);
      sw.position.set(s * 0.92, 1.88, 2.02);
      gParts.push(sw);
    }
    if (isReefer) {
      // Translucent PVC strip curtain inside rear frame to minimize ΔT/dt!
      for (let i = 0; i < 6; i++) {
        const strip = MeshBuilder.CreateBox(`t2_pvc_${i}`, { width: 0.28, height: boxH - 0.18, depth: 0.018 }, this.scene);
        strip.position.set(-0.75 + i * 0.30, deckY + boxH * 0.5 - 0.04, -2.78);
        gParts.push(strip);
      }
    }
    const glassMesh = merge(gParts, `tier2Glass_${tier}`);
    glassMesh.material = this.sharedMats.glassMat;
    glassMesh.parent = root;

    // Headlights / Tail-lights / Amber blinkers
    const hlL = MeshBuilder.CreateBox(`t2_hlL_${tier}`, { width: 0.32, height: 0.16, depth: 0.06 }, this.scene);
    hlL.position.set(-0.68, 0.78, 2.76);
    hlL.material = this.sharedMats.lampMat;
    hlL.parent = root;
    const hlR = hlL.clone(`t2_hlR_${tier}`);
    hlR.position.x = 0.68;

    const tlParts: Mesh[] = [];
    for (const sx of [-0.74, 0.74] as const) {
      const tl = MeshBuilder.CreateBox(`t2_tl_${sx}_${tier}`, { width: 0.24, height: 0.18, depth: 0.06 }, this.scene);
      tl.position.set(sx, 0.56, -2.93);
      tlParts.push(tl);
      // Upper red box clearance marker lamps (visible cleanly in 玉長隧道!)
      const mk = MeshBuilder.CreateBox(`t2_mk_${sx}_${tier}`, { width: 0.16, height: 0.08, depth: 0.06 }, this.scene);
      mk.position.set(sx, deckY + boxH - 0.10, -2.92);
      tlParts.push(mk);
    }
    const tlMerged = merge(tlParts, `t2_tailLamps_${tier}`);
    tlMerged.material = this.sharedMats.brakeMat;
    tlMerged.parent = root;

    // 4 Corner amber indicator hazard blinkers (`雙黃燈`!)
    const blParts: Mesh[] = [];
    for (const sx of [-0.88, 0.88] as const) {
      const bf = MeshBuilder.CreateBox(`t2_bf_${sx}_${tier}`, { width: 0.14, height: 0.12, depth: 0.07 }, this.scene);
      bf.position.set(sx, 0.78, 2.75);
      blParts.push(bf);
      const br = MeshBuilder.CreateBox(`t2_br_${sx}_${tier}`, { width: 0.16, height: 0.14, depth: 0.065 }, this.scene);
      br.position.set(sx, 0.56, -2.93);
      blParts.push(br);
    }
    const blMerged = merge(blParts, `t2_blinkers_${tier}`);
    blMerged.material = this.sharedMats.blinkMat;
    blMerged.parent = root;

    // 4. Twin Articulated Rear Barn Doors (FULL upright white FRP + stainless cam-lock rods!)
    const mapRearDoorUv = (door: Mesh, uStart: number, uEnd: number, dw: number, dh: number) => {
      const p = door.getVerticesData("position")!;
      const n = door.getVerticesData("normal")!;
      const u = door.getVerticesData("uv")!;
      const out = new Float32Array(u.length);
      for (let i = 0; i < p.length / 3; i++) {
        if (n[i * 3 + 2]! < -0.7) {
          out[i * 2] = uStart + Math.max(0, Math.min(1, (p[i * 3]! + dw * 0.5) / dw)) * (uEnd - uStart);
          // DynamicTexture row 0 (top header) -> v=0.01; row 512 (plate & MOTC tape) -> v=0.99
          out[i * 2 + 1] = 0.99 - Math.max(0, Math.min(1, (p[i * 3 + 1]! + dh * 0.5) / dh)) * 0.98;
        } else {
          // Clean solid white insulated FRP interior door face (ZERO decal bleed!)
          out[i * 2] = 0.54;
          out[i * 2 + 1] = 0.24;
        }
      }
      door.setVerticesData("uv", out);
    };

    const dw = halfW - 0.08, dh = boxH - 0.10;
    const rearLeftDoorPivot = new TransformNode(`t2_rlDoorPiv_${tier}`, this.scene);
    rearLeftDoorPivot.parent = root;
    rearLeftDoorPivot.position.set(-halfW + 0.06, deckY + boxH * 0.5, -2.89);
    const rlDoor = MeshBuilder.CreateBox(`t2_rlDoor_${tier}`, { width: dw, height: dh, depth: 0.05 }, this.scene);
    mapRearDoorUv(rlDoor, 0.502, 0.750, dw, dh);
    rlDoor.position.set(dw * 0.5, 0, 0);
    rlDoor.material = this.fleetLiveryMat;
    rlDoor.parent = rearLeftDoorPivot;
    const rlRod = vtxColor(MeshBuilder.CreateCylinder(`t2_rlRod_${tier}`, { diameter: 0.032, height: dh - 0.14, tessellation: 8 }, this.scene), "#CBD5E1");
    rlRod.position.set(dw - 0.16, 0, -0.038);
    rlRod.material = trim;
    rlRod.parent = rearLeftDoorPivot;

    const rearRightDoorPivot = new TransformNode(`t2_rrDoorPiv_${tier}`, this.scene);
    rearRightDoorPivot.parent = root;
    rearRightDoorPivot.position.set(halfW - 0.06, deckY + boxH * 0.5, -2.89);
    const rrDoor = MeshBuilder.CreateBox(`t2_rrDoor_${tier}`, { width: dw, height: dh, depth: 0.05 }, this.scene);
    mapRearDoorUv(rrDoor, 0.750, 0.998, dw, dh);
    rrDoor.position.set(-dw * 0.5, 0, 0);
    rrDoor.material = this.fleetLiveryMat;
    rrDoor.parent = rearRightDoorPivot;
    const rrRod = vtxColor(MeshBuilder.CreateCylinder(`t2_rrRod_${tier}`, { diameter: 0.032, height: dh - 0.14, tessellation: 8 }, this.scene), "#CBD5E1");
    rrRod.position.set(-(dw - 0.16), 0, -0.038);
    rrRod.material = trim;
    rrRod.parent = rearRightDoorPivot;

    const curbDoorPivot = new TransformNode(`t2_curbDoorPiv_${tier}`, this.scene);
    curbDoorPivot.parent = root;
    curbDoorPivot.position.set(halfW - 0.01, deckY + boxH * 0.45, -0.35);
    const cDoor = vtxColor(MeshBuilder.CreateBox(`t2_curbDoor_${tier}`, { width: 0.05, height: 1.56, depth: 0.86 }, this.scene), "#CBD5E1");
    cDoor.position.set(0, 0, -0.43);
    cDoor.material = trim;
    cDoor.parent = curbDoorPivot;

    // 5. 3-Piece 4-State Animated Hydraulic Tail-Lift (`tailLiftAndRollCage.ts`)
    const tailLiftVerticalNode = new TransformNode(`t2_tlVert_${tier}`, this.scene);
    tailLiftVerticalNode.parent = root;
    tailLiftVerticalNode.position.set(0, deckY, -2.93);

    const tailLiftArmPivot = new TransformNode(`t2_tlArm_${tier}`, this.scene);
    tailLiftArmPivot.parent = root;
    // Anchor at rear underrun beam (`y=0.52, z=-2.84`) so 2 parallel dark-steel hydraulic
    // lift arms connect the lowered tail-lift platform back to the chassis with 0 extra draws!
    tailLiftArmPivot.position.set(0, 0.52, -2.84);
    const armParts: Mesh[] = [];
    for (const sx of [-0.72, 0.72] as const) {
      // Main parallel hydraulic arm beam
      const arm = vtxColor(MeshBuilder.CreateBox(`t2_arm_${sx}_${tier}`, { width: 0.095, height: 0.10, depth: 0.72 }, this.scene), "#1F2937");
      arm.position.set(sx, 0, -0.36);
      armParts.push(arm);
      // Secondary hydraulic piston cylinder strut right alongside arm
      const cyl = vtxColor(MeshBuilder.CreateCylinder(`t2_cyl_${sx}_${tier}`, { diameter: 0.065, height: 0.58, tessellation: 8 }, this.scene), "#475569");
      cyl.rotation.x = Math.PI / 2;
      cyl.position.set(sx + (sx > 0 ? -0.10 : 0.10), 0.08, -0.29);
      armParts.push(cyl);
    }
    const armsMesh = merge(armParts, `t2_tlArms_${tier}`);
    armsMesh.material = trim;
    armsMesh.parent = tailLiftArmPivot;

    const tailLiftPlatformPivot = new TransformNode(`t2_tlPlatPiv_${tier}`, this.scene);
    tailLiftPlatformPivot.parent = tailLiftVerticalNode;
    tailLiftPlatformPivot.position.set(0, -0.02, -0.08);
    const platParts: Mesh[] = [];
    const platDeck = vtxColor(MeshBuilder.CreateBox(`t2_platDeck_${tier}`, { width: 1.88, height: 0.065, depth: 1.38 }, this.scene), "#475569");
    platDeck.position.set(0, 0, -0.69);
    platParts.push(platDeck);
    for (const sx of [-0.91, 0.91] as const) {
      const flag = vtxColor(MeshBuilder.CreateBox(`t2_flag_${sx}_${tier}`, { width: 0.05, height: 0.08, depth: 1.38 }, this.scene), "#F4C430");
      flag.position.set(sx, 0.02, -0.69);
      platParts.push(flag);
    }
    const platMerged = merge(platParts, `t2_tlPlat_${tier}`);
    platMerged.material = trim;
    platMerged.parent = tailLiftPlatformPivot;
    // Start stowed vertically!
    tailLiftPlatformPivot.rotation.x = Math.PI * 0.5;

    // 6. 4 Instanced 16" 3D Steel Rims + Tires seated flush at y = 0.000 m!
    const wTpl = buildWheelTemplate(this.scene, `t2_wTpl_${tier}`, r, 0.24, 0.44, trim);
    const wCoords: readonly [number, number][] = [
      [-halfTrack, halfWb],
      [halfTrack, halfWb],
      [-halfTrack, -halfWb],
      [halfTrack, -halfWb],
    ];
    const wheelMeshes = wCoords.map(([wx, wz], i) => {
      const inst = wTpl.createInstance(`t2_wheel_${tier}_${i}`);
      inst.position.set(wx, r, wz);
      inst.parent = root;
      return inst;
    });

    // Shared soft-alpha contact AO decal (+0 new mats!)
    const ao = MeshBuilder.CreateGround(`contactShadow_${tier}`, { width: W + 0.4, height: 5.9 }, this.scene);
    ao.material = getContactBlobMaterial(this.scene);
    ao.position.set(0, 0.014, -0.05);
    ao.parent = root;
    ao.isPickable = false;

    const texRef = this.fleetLiveryTex;
    return {
      tier,
      root,
      rearLeftDoorPivot,
      rearRightDoorPivot,
      curbDoorPivot,
      tailLiftArmPivot,
      tailLiftPlatformPivot,
      tailLiftVerticalNode,
      wheelMeshes,
      shadowCasters: [liveryMesh, trimMesh, platMerged, rlDoor, rrDoor],
      syncTailLift(status: HydraulicTailLiftStatus) {
        const from = status.transition?.fromState ?? status.state;
        const to = status.transition?.toState ?? status.state;
        const p = status.transition?.progress01 ?? 1;

        const stateToPose = (st: HydraulicTailLiftStatus["state"]): [number, number] => {
          // [verticalY, foldAngleX] — STOWED tucks under rear bumper so full barn doors shine!
          if (st === "STOWED") return [deckY - 0.28, 0.0];
          if (st === "UNFOLDED_LEVEL") return [deckY, 0.0];
          if (st === "LOWERED_GROUND") return [0.05, 0.0];
          return [deckY, 0.0]; // RAISED_BED
        };
        const [y0, a0] = stateToPose(from);
        const [y1, a1] = stateToPose(to);
        const curY = y0 + (y1 - y0) * p;
        tailLiftVerticalNode.position.y = curY;
        tailLiftPlatformPivot.rotation.x = a0 + (a1 - a0) * p;
        // Tuck-under stow hides vertical gate behind doors cleanly when fully stowed
        const isStowed = status.state === "STOWED" && status.transition === null;
        tailLiftPlatformPivot.setEnabled(!isStowed);
        tailLiftArmPivot.setEnabled(!isStowed);
        // Pitch parallel dark-steel hydraulic lift arms from underrun beam (y=0.52) to platform edge (curY)
        if (!isStowed) {
          const dy = curY - 0.52;
          tailLiftArmPivot.rotation.x = Math.atan2(dy, 0.48);
        }
      },
      setRearDoorsOpen(openRatio01: number) {
        // Positive Y rotation on left hinge swings +X door OUTWARD backward (-Z);
        // negative Y rotation on right hinge swings -X door OUTWARD backward (-Z)!
        const rOpen = Math.max(0, Math.min(1, openRatio01));
        rearLeftDoorPivot.rotation.y = rOpen * 1.95;
        rearRightDoorPivot.rotation.y = -rOpen * 1.95;
      },
      setCurbDoorOpen(openRatio01: number) {
        curbDoorPivot.rotation.y = Math.max(0, Math.min(1, openRatio01)) * 1.65;
      },
      setDualTempText(frozenC: number, chilledC: number) {
        if (isReefer) {
          paintBoxTruckLiveryAtlas(texRef, brandId, true, frozenC, chilledC);
        }
      },
      setSteeringAndSpin(steerRad: number, spinRad: number) {
        wheelMeshes[0]!.rotation.y = steerRad;
        wheelMeshes[1]!.rotation.y = steerRad;
        for (const wm of wheelMeshes) wm.rotation.x = spinRad;
      },
      dispose() {
        root.dispose(false, true);
        wTpl.dispose();
      },
    };
  }

  private buildRollCagePool(): RollCageVisualSet {
    const root = new TransformNode("rollCagePoolRoot", this.scene);
    const MAX_CAGES = 2; // Strictly <= 2 active exterior cages per apron!
    const trim = this.sharedMats.trimMat;

    const cages: {
      node: TransformNode;
      brakeBar: Mesh;
      coldLoad: Mesh;
    }[] = [];

    for (let i = 0; i < MAX_CAGES; i++) {
      const node = new TransformNode(`rollCage_${i}`, this.scene);
      node.parent = root;
      const parts: Mesh[] = [];
      // Steel base deck + 4 casters
      const base = vtxColor(MeshBuilder.CreateBox(`rc_base_${i}`, { width: 0.80, height: 0.06, depth: 1.05 }, this.scene), "#2E71B0");
      base.position.set(0, 0.14, 0);
      parts.push(base);
      for (const sx of [-0.36, 0.36] as const) {
        for (const sz of [-0.46, 0.46] as const) {
          const cw = vtxColor(MeshBuilder.CreateCylinder(`rc_w_${i}_${sx}_${sz}`, { diameter: 0.12, height: 0.045, tessellation: 10 }, this.scene), "#1F2429");
          cw.rotation.z = Math.PI / 2;
          cw.position.set(sx, 0.06, sz);
          parts.push(cw);
          const post = vtxColor(MeshBuilder.CreateCylinder(`rc_p_${i}_${sx}_${sz}`, { diameter: 0.032, height: 1.48, tessellation: 6 }, this.scene), "#94A3B8");
          post.position.set(sx, 0.88, sz);
          parts.push(post);
        }
        // Horizontal wire bars on sides
        for (const hy of [0.46, 0.82, 1.18, 1.54] as const) {
          const bar = vtxColor(MeshBuilder.CreateBox(`rc_hb_${i}_${sx}_${hy}`, { width: 0.022, height: 0.022, depth: 0.94 }, this.scene), "#CBD5E1");
          bar.position.set(sx, hy, 0);
          parts.push(bar);
        }
      }
      // Back wire bars
      for (const hy of [0.46, 0.82, 1.18, 1.54] as const) {
        const bbar = vtxColor(MeshBuilder.CreateBox(`rc_bb_${i}_${hy}`, { width: 0.74, height: 0.022, depth: 0.022 }, this.scene), "#CBD5E1");
        bbar.position.set(0, hy, 0.46);
        parts.push(bbar);
      }
      const frame = merge(parts, `rollCageFrame_${i}`);
      frame.material = trim;
      frame.parent = node;

      // Loaded cargo totes inside cage
      const cParts: Mesh[] = [];
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 2; c++) {
          const tote = vtxColor(
            MeshBuilder.CreateBox(`rc_tote_${i}_${r}_${c}`, { width: 0.34, height: 0.30, depth: 0.42 }, this.scene),
            i === 0 ? "#78C2E4" : "#C89B64",
          );
          tote.position.set(-0.18 + c * 0.36, 0.32 + r * 0.32, 0.0);
          cParts.push(tote);
        }
      }
      const coldLoad = merge(cParts, `rollCageLoad_${i}`);
      coldLoad.material = this.sharedMats.cartonMat;
      coldLoad.parent = node;

      // Brake-latch indicator bar (green = latched, red = unlatched hazard!)
      const brakeBar = vtxColor(MeshBuilder.CreateBox(`rc_brk_${i}`, { width: 0.38, height: 0.06, depth: 0.06 }, this.scene), "#22C55E");
      brakeBar.position.set(0, 0.16, -0.53);
      brakeBar.material = trim;
      brakeBar.parent = node;

      // Contact AO quad directly under cage casters (+0 new mats!)
      const ao = MeshBuilder.CreateGround(`contactShadow_rollCage_${i}`, { width: 1.05, height: 1.32 }, this.scene);
      ao.material = getContactBlobMaterial(this.scene);
      ao.position.set(0, 0.014, 0);
      ao.parent = node;
      ao.isPickable = false;

      node.setEnabled(false);
      cages.push({ node, brakeBar, coldLoad });
    }

    return {
      root,
      syncCages(poses) {
        cages.forEach((c, idx) => {
          const p = poses[idx];
          if (!p) {
            c.node.setEnabled(false);
            return;
          }
          c.node.setEnabled(true);
          c.node.position.set(p.x, p.y, p.z);
          c.node.rotation.y = p.yaw;
          vtxColor(c.brakeBar, p.brakeLatched ? "#22C55E" : "#EF4444");
          c.coldLoad.setEnabled(true);
        });
      },
      dispose() {
        root.dispose(false, true);
      },
    };
  }

  setFleetLivery(brandId: SafeParodyBrandId, isReefer: boolean, frozenC = -18.0, chilledC = 3.5): void {
    paintBoxTruckLiveryAtlas(this.fleetLiveryTex, brandId, isReefer, frozenC, chilledC);
  }

  dispose(): void {
    this.scooter.dispose();
    this.boxTruck2A.dispose();
    this.reeferTruck2B.dispose();
    this.rollCages.dispose();
    this.fleetLiveryTex.dispose();
    this.fleetLiveryMat.dispose();
  }
}
