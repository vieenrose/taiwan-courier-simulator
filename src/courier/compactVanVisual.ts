/**
 * Tier 1 Compact Van Visual Builder (Toyota Town Ace / CMC J Space 1.5L Mini-Box Class).
 *
 * Strictly bound to `COMPACT_VAN_SPEC` (4.27 × 1.68 × 1.92 m, wheelbase 2.65 m,
 * track 1.46 m, tireRadius 0.308 m, LHD eye height 1.48 m) with:
 * - Zero heavy COE / semi-trailer assets (`heavyCoeRigCount === 0`)
 * - Single swappable Section 5 parody carrier livery atlas (1 material!)
 * - Animated dual curbside sliding doors + top-hinged rear tailgate driven by `openRatio01`
 * - Clean LHD cab interior (steering wheel, backlit dash gauges, wipers, right-side `照地鏡`)
 * - 24-slot LIFO cargo bay with thin-instanced `S60..S150` cartons + 6-slot eutectic cold box
 *   + collapsible 4-wheel hand trolley
 *
 * Budget: ~12 draws / 5 materials total across the entire playable vehicle.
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
  type AbstractMesh,
} from "@babylonjs/core";
import {
  COMPACT_VAN_SPEC,
  type VehicleCargoBayState,
} from "./compactVanSpec.ts";
import {
  getParodyBrandById,
  type ParodyBrandId,
  type ParcelItem,
  type SizeTier,
} from "./parcelSystem.ts";

export interface CompactVanVisual {
  readonly root: TransformNode;
  readonly cabInteriorRoot: TransformNode;
  readonly steeringWheelPivot: TransformNode;
  readonly wiperLeftPivot: TransformNode;
  readonly wiperRightPivot: TransformNode;
  readonly frontLeftSteerPivot: TransformNode;
  readonly frontRightSteerPivot: TransformNode;
  readonly wheelSpinners: readonly TransformNode[];
  readonly rightSlidingDoorPivot: TransformNode;
  readonly leftSlidingDoorPivot: TransformNode;
  readonly rearTailgatePivot: TransformNode;
  readonly coldBoxLidPivot: TransformNode;
  readonly trolleyRoot: TransformNode;
  readonly shadowCasters: readonly AbstractMesh[];
  readonly materials: readonly StandardMaterial[];
  readonly setLivery: (brandId: ParodyBrandId) => void;
  readonly syncFromCargoBay: (bay: VehicleCargoBayState) => void;
  readonly setLamps: (opts: {
    lightsOn: boolean;
    braking: boolean;
    reversing: boolean;
    leftBlink: boolean;
    rightBlink: boolean;
  }) => void;
  readonly setSteeringAndWheels: (steerRad: number, wheelSpinRad: number) => void;
  readonly setWiperAngle: (angleRad: number) => void;
  readonly setCabInteriorVisible: (visible: boolean) => void;
  readonly dispose: () => void;
}

const SIZE_TIER_DIMS: Readonly<Record<SizeTier, readonly [number, number, number]>> = {
  S60: [0.28, 0.22, 0.30],
  S90: [0.34, 0.26, 0.38],
  S120: [0.40, 0.32, 0.44],
  S150: [0.46, 0.38, 0.50],
};

function paintParodyLiveryAtlas(tex: DynamicTexture, brandId: ParodyBrandId): void {
  const brand = getParodyBrandById(brandId);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const W = 1024;
  const H = 1024;

  // Base body paint
  ctx.fillStyle = brand.paletteHex.base;
  ctx.fillRect(0, 0, W, H);

  // Upper trim subtle shading
  ctx.fillStyle = "rgba(0,0,0,0.035)";
  ctx.fillRect(0, 0, W, 110);

  // Lower body sill band
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.fillRect(0, 680, W, 220);
  ctx.fillStyle = brand.paletteHex.secondaryAccent;
  ctx.fillRect(0, 650, W, 38);
  if (brand.paletteHex.extraAccent) {
    ctx.fillStyle = brand.paletteHex.extraAccent;
    ctx.fillRect(0, 628, W, 22);
  }

  // Brand-specific diagonal chevron / wave / blocks motif
  ctx.save();
  if (brand.id === "lynx_home") {
    ctx.fillStyle = brand.paletteHex.primaryAccent;
    ctx.beginPath();
    ctx.moveTo(140, 650);
    ctx.lineTo(360, 220);
    ctx.lineTo(490, 220);
    ctx.lineTo(270, 650);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = brand.paletteHex.secondaryAccent;
    ctx.beginPath();
    ctx.moveTo(270, 650);
    ctx.lineTo(490, 220);
    ctx.lineTo(545, 220);
    ctx.lineTo(325, 650);
    ctx.closePath();
    ctx.fill();
  } else if (brand.id === "gull_way") {
    ctx.fillStyle = brand.paletteHex.primaryAccent;
    ctx.beginPath();
    ctx.moveTo(0, 560);
    ctx.bezierCurveTo(280, 420, 620, 660, W, 480);
    ctx.lineTo(W, 690);
    ctx.lineTo(0, 690);
    ctx.closePath();
    ctx.fill();
  } else if (brand.id === "wind_grid") {
    ctx.fillStyle = brand.paletteHex.primaryAccent;
    ctx.fillRect(90, 260, 140, 110);
    ctx.fillStyle = brand.paletteHex.secondaryAccent;
    ctx.fillRect(250, 260, 90, 110);
  } else if (brand.id === "jupi_mall") {
    ctx.fillStyle = brand.paletteHex.primaryAccent;
    ctx.fillRect(0, 180, 220, 520);
  } else {
    ctx.fillStyle = brand.paletteHex.primaryAccent;
    ctx.fillRect(60, 520, W - 120, 48);
  }
  ctx.restore();

  // Clean sand-ivory van base with crisp lower sill stripe + un-mirrored parody badge
  // (CreateBox side faces invert U on +X, so flip text horizontally once for crisp left-to-right readability!)
  ctx.save();
  ctx.translate(W, 0);
  ctx.scale(-1, 1);

  // Parody brand emblem circle (safe geometric badge)
  ctx.save();
  ctx.translate(384, 360);
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.beginPath();
  ctx.arc(0, 0, 74, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = brand.paletteHex.secondaryAccent;
  ctx.stroke();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 62px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(brand.zhName.slice(0, 1), 0, 4);
  ctx.restore();

  // Brand Chinese + English wordmark (clean high-contrast readability)
  const darkText =
    brand.id === "formosa_post" || brand.id === "tung_jung" ? "#FFFFFF" : "#1D262B";
  ctx.fillStyle = darkText;
  ctx.font = "bold 76px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(brand.zhName.split(" / ")[0]!, 512, 505);
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.font = "bold 34px sans-serif";
  ctx.fillText(brand.enName.toUpperCase(), 512, 560);
  ctx.restore();

  // Subtle horizontal panel seam lines
  ctx.strokeStyle = "rgba(0,0,0,0.16)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 680);
  ctx.lineTo(W, 680);
  ctx.stroke();

  // Bottom strip: Taiwan small-truck plate & reflector decals
  ctx.fillStyle = "#1E2528";
  ctx.fillRect(0, 900, W, 124);
  ctx.fillStyle = "#F5F7FA";
  ctx.fillRect(36, 922, 220, 78);
  ctx.strokeStyle = "#222";
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 922, 220, 78);
  ctx.fillStyle = "#111";
  ctx.font = "bold 38px monospace";
  ctx.textAlign = "center";
  ctx.fillText("REC-0852", 146, 974);

  // Yellow/red safety chevron strip
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#E63946" : "#F4D35E";
    ctx.fillRect(300 + i * 86, 944, 68, 34);
  }

  // Front grille slats on right corner
  ctx.fillStyle = "#171C20";
  ctx.fillRect(720, 12, 280, 90);
  ctx.fillStyle = "#343D45";
  for (let r = 0; r < 3; r++) {
    ctx.fillRect(740, 26 + r * 24, 240, 10);
  }

  tex.update(false);
}

function makeSolidVtxColor(mesh: Mesh, hex: string): void {
  const c = Color3.FromHexString(hex);
  const count = mesh.getTotalVertices();
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    colors[i * 4 + 0] = c.r;
    colors[i * 4 + 1] = c.g;
    colors[i * 4 + 2] = c.b;
    colors[i * 4 + 3] = 1;
  }
  mesh.setVerticesData("color", colors);
}

function mergeSafely(meshes: Mesh[], name: string, scene: Scene): Mesh {
  const valid = meshes.filter((m) => m.getTotalVertices() > 0);
  const merged = Mesh.MergeMeshes(valid, true, true, undefined, false, false);
  if (!merged) {
    throw new Error(`CompactVanVisual: failed to merge ${name}`);
  }
  merged.name = name;
  merged.receiveShadows = true;
  // Ensure scene reference used cleanly
  void scene;
  return merged;
}

export function buildCompactVanVisual(
  scene: Scene,
  parent: TransformNode,
  initialBrand: ParodyBrandId = "lynx_home",
): CompactVanVisual {
  const root = new TransformNode("compactVanRoot", scene);
  root.parent = parent;

  // Dimensions from COMPACT_VAN_SPEC (4.27 × 1.68 × 1.92 m)
  const L = COMPACT_VAN_SPEC.lengthM;      // 4.27
  const W = COMPACT_VAN_SPEC.widthM;       // 1.68
  const H = COMPACT_VAN_SPEC.heightM;      // 1.92
  const halfL = L * 0.5;                   // 2.135
  const halfW = W * 0.5;                   // 0.84
  const tireR = COMPACT_VAN_SPEC.tireRadiusM; // 0.308
  const halfWb = COMPACT_VAN_SPEC.wheelbaseM * 0.5; // 1.325
  const halfTrack = COMPACT_VAN_SPEC.trackWidthM * 0.5; // 0.73
  const floorY = 0.54;
  const roofY = H;

  // =========================================================================
  // Shared Materials (5 total for the entire playable vehicle!)
  // =========================================================================
  const liveryTex = new DynamicTexture("compactVan_liveryTex", { width: 1024, height: 1024 }, scene, false);
  liveryTex.hasAlpha = false;
  paintParodyLiveryAtlas(liveryTex, initialBrand);

  const liveryMat = new StandardMaterial("compactVan_liveryMat", scene);
  liveryMat.diffuseTexture = liveryTex;
  liveryMat.emissiveTexture = liveryTex;
  liveryMat.emissiveColor = new Color3(0.38, 0.38, 0.38);
  liveryMat.specularColor = new Color3(0.24, 0.24, 0.26);
  liveryMat.specularPower = 38;
  liveryMat.ambientColor = new Color3(0.55, 0.55, 0.55);

  const trimMat = new StandardMaterial("compactVan_trimMat", scene);
  trimMat.diffuseColor = Color3.White();
  trimMat.emissiveColor = new Color3(0.26, 0.26, 0.26);
  trimMat.specularColor = new Color3(0.16, 0.16, 0.18);
  trimMat.specularPower = 24;
  trimMat.ambientColor = new Color3(0.45, 0.45, 0.45);

  const glassMat = new StandardMaterial("compactVan_glassMat", scene);
  glassMat.diffuseColor = new Color3(0.14, 0.22, 0.26);
  glassMat.specularColor = new Color3(0.75, 0.82, 0.88);
  glassMat.specularPower = 96;
  glassMat.alpha = 0.34;
  glassMat.backFaceCulling = false;

  const lampMat = new StandardMaterial("compactVan_lampMat", scene);
  lampMat.diffuseColor = new Color3(0.95, 0.94, 0.85);
  lampMat.emissiveColor = new Color3(0.45, 0.42, 0.32);

  const blinkMat = new StandardMaterial("compactVan_blinkMat", scene);
  blinkMat.diffuseColor = new Color3(0.98, 0.56, 0.10);
  blinkMat.emissiveColor = new Color3(0.08, 0.04, 0.0);

  const brakeMat = new StandardMaterial("compactVan_brakeMat", scene);
  brakeMat.diffuseColor = new Color3(0.75, 0.12, 0.12);
  brakeMat.emissiveColor = new Color3(0.16, 0.02, 0.02);

  // Use a single box UV window across livery atlas body panels
  const bodyParts: Mesh[] = [];

  // Roof shell
  const roof = MeshBuilder.CreateBox("cv_roof", { width: W - 0.04, height: 0.09, depth: L - 0.14 }, scene);
  roof.position.set(0, roofY - 0.045, -0.05);
  bodyParts.push(roof);

  // Front nose hood & lower fascia
  const nose = MeshBuilder.CreateBox("cv_nose", { width: W, height: 0.62, depth: 0.72 }, scene);
  nose.position.set(0, floorY + 0.31, halfL - 0.36);
  bodyParts.push(nose);

  // Sloped front cab A-pillar header
  const header = MeshBuilder.CreateBox("cv_header", { width: W - 0.02, height: 0.14, depth: 0.32 }, scene);
  header.position.set(0, roofY - 0.12, halfL - 0.62);
  header.rotation.x = 0.25;
  bodyParts.push(header);

  // Left & Right front cab pillars + lower door skins
  for (const s of [-1, 1] as const) {
    const aPillar = MeshBuilder.CreateBox(`cv_aPillar_${s}`, { width: 0.08, height: 0.72, depth: 0.09 }, scene);
    aPillar.position.set(s * (halfW - 0.045), 1.48, halfL - 0.56);
    aPillar.rotation.x = -0.26;
    bodyParts.push(aPillar);

    const bPillar = MeshBuilder.CreateBox(`cv_bPillar_${s}`, { width: 0.08, height: 1.32, depth: 0.16 }, scene);
    bPillar.position.set(s * (halfW - 0.045), 1.22, 0.30);
    bodyParts.push(bPillar);

    const cabDoorLow = MeshBuilder.CreateBox(`cv_cabDoor_${s}`, { width: 0.07, height: 0.66, depth: 1.02 }, scene);
    cabDoorLow.position.set(s * (halfW - 0.035), floorY + 0.33, 0.85);
    bodyParts.push(cabDoorLow);

    // Rear fixed cargo quarter panel behind sliding door (-2.135 .. -0.54)
    const rearQuarter = MeshBuilder.CreateBox(`cv_rearQ_${s}`, { width: 0.07, height: 1.36, depth: 1.56 }, scene);
    rearQuarter.position.set(s * (halfW - 0.035), floorY + 0.68, -1.35);
    bodyParts.push(rearQuarter);

    // Rear D-pillar frame
    const dPillar = MeshBuilder.CreateBox(`cv_dPillar_${s}`, { width: 0.12, height: 1.38, depth: 0.12 }, scene);
    dPillar.position.set(s * (halfW - 0.06), floorY + 0.69, -halfL + 0.06);
    bodyParts.push(dPillar);
  }

  // Lower rocker sills below cargo openings
  const sillL = MeshBuilder.CreateBox("cv_sillL", { width: 0.10, height: 0.14, depth: L - 0.12 }, scene);
  sillL.position.set(-halfW + 0.05, floorY - 0.07, 0);
  bodyParts.push(sillL);
  const sillR = MeshBuilder.CreateBox("cv_sillR", { width: 0.10, height: 0.14, depth: L - 0.12 }, scene);
  sillR.position.set(halfW - 0.05, floorY - 0.07, 0);
  bodyParts.push(sillR);

  // Rear top header above tailgate
  const rearHeader = MeshBuilder.CreateBox("cv_rearHeader", { width: W, height: 0.10, depth: 0.14 }, scene);
  rearHeader.position.set(0, roofY - 0.09, -halfL + 0.07);
  bodyParts.push(rearHeader);

  // Cargo bulkhead partition behind cab seats (clean open peek-gap upper)
  const bulkhead = MeshBuilder.CreateBox("cv_bulkhead", { width: W - 0.14, height: 0.72, depth: 0.06 }, scene);
  bulkhead.position.set(0, floorY + 0.36, 0.28);
  bodyParts.push(bulkhead);

  const bodyMesh = mergeSafely(bodyParts, "compactVan_body", scene);
  bodyMesh.material = liveryMat;
  bodyMesh.parent = root;

  // =========================================================================
  // Animated Cargo Doors (driven by openRatio01)
  // =========================================================================
  // Right curbside sliding door (+X)
  const rightSlidingDoorPivot = new TransformNode("cv_rightSlidingPivot", scene);
  rightSlidingDoorPivot.parent = root;
  const rDoorSpec = COMPACT_VAN_SPEC.doors.curbside_right_sliding;
  rightSlidingDoorPivot.position.set(
    rDoorSpec.hingeOrTrackLocalOffset.x - 0.025,
    floorY + 0.68,
    rDoorSpec.hingeOrTrackLocalOffset.z,
  );
  const rDoorMesh = MeshBuilder.CreateBox(
    "cv_rightSlidingDoor",
    { width: 0.06, height: 1.28, depth: rDoorSpec.clearWidthM + 0.08 },
    scene,
  );
  rDoorMesh.material = liveryMat;
  rDoorMesh.parent = rightSlidingDoorPivot;

  // Left street-side sliding door (-X)
  const leftSlidingDoorPivot = new TransformNode("cv_leftSlidingPivot", scene);
  leftSlidingDoorPivot.parent = root;
  const lDoorSpec = COMPACT_VAN_SPEC.doors.street_left_sliding;
  leftSlidingDoorPivot.position.set(
    lDoorSpec.hingeOrTrackLocalOffset.x + 0.025,
    floorY + 0.68,
    lDoorSpec.hingeOrTrackLocalOffset.z,
  );
  const lDoorMesh = MeshBuilder.CreateBox(
    "cv_leftSlidingDoor",
    { width: 0.06, height: 1.28, depth: lDoorSpec.clearWidthM + 0.08 },
    scene,
  );
  lDoorMesh.material = liveryMat;
  lDoorMesh.parent = leftSlidingDoorPivot;

  // Top-hinged rear tailgate (rain canopy when open!)
  const rearTailgatePivot = new TransformNode("cv_rearTailgatePivot", scene);
  rearTailgatePivot.parent = root;
  const tgSpec = COMPACT_VAN_SPEC.doors.rear_tailgate;
  rearTailgatePivot.position.set(
    tgSpec.hingeOrTrackLocalOffset.x,
    tgSpec.hingeOrTrackLocalOffset.y,
    tgSpec.hingeOrTrackLocalOffset.z,
  );
  const tgDoorMesh = MeshBuilder.CreateBox(
    "cv_rearTailgate",
    { width: tgSpec.clearWidthM + 0.08, height: tgSpec.clearHeightM, depth: 0.06 },
    scene,
  );
  tgDoorMesh.position.set(0, -tgSpec.clearHeightM * 0.5, 0.01);
  tgDoorMesh.material = liveryMat;
  tgDoorMesh.parent = rearTailgatePivot;

  // =========================================================================
  // Trim / Underbody / Bumpers / Mirrors / Right Curb Mirror (照地鏡) / Cargo Floor
  // =========================================================================
  const trimParts: Mesh[] = [];

  const floor = MeshBuilder.CreateBox("cv_floor", { width: W - 0.14, height: 0.09, depth: L - 0.12 }, scene);
  floor.position.set(0, floorY - 0.02, 0);
  makeSolidVtxColor(floor, "#2B3136");
  trimParts.push(floor);

  const frontBumper = MeshBuilder.CreateBox("cv_frontBumper", { width: W + 0.03, height: 0.24, depth: 0.18 }, scene);
  frontBumper.position.set(0, 0.40, halfL - 0.03);
  makeSolidVtxColor(frontBumper, "#242A2F");
  trimParts.push(frontBumper);

  const rearBumper = MeshBuilder.CreateBox("cv_rearBumper", { width: W + 0.03, height: 0.22, depth: 0.18 }, scene);
  rearBumper.position.set(0, 0.40, -halfL + 0.03);
  makeSolidVtxColor(rearBumper, "#242A2F");
  trimParts.push(rearBumper);

  const grille = MeshBuilder.CreateBox("cv_grille", { width: 1.02, height: 0.22, depth: 0.06 }, scene);
  grille.position.set(0, 0.68, halfL + 0.005);
  makeSolidVtxColor(grille, "#181D21");
  trimParts.push(grille);

  // Side mirrors + iconic Taiwanese right-side curb mirror (右側車頭照地鏡)
  for (const s of [-1, 1] as const) {
    const arm = MeshBuilder.CreateBox(`cv_mArm_${s}`, { width: 0.14, height: 0.04, depth: 0.04 }, scene);
    arm.position.set(s * (halfW + 0.06), 1.32, 1.32);
    makeSolidVtxColor(arm, "#1C2125");
    trimParts.push(arm);
    const housing = MeshBuilder.CreateBox(`cv_mHsg_${s}`, { width: 0.11, height: 0.22, depth: 0.07 }, scene);
    housing.position.set(s * (halfW + 0.12), 1.32, 1.30);
    makeSolidVtxColor(housing, "#1C2125");
    trimParts.push(housing);
  }
  const cm = COMPACT_VAN_SPEC.rightCurbMirror.mountLocalOffset;
  const curbMirrorStalk = MeshBuilder.CreateBox("cv_curbMirrorStalk", { width: 0.04, height: 0.18, depth: 0.04 }, scene);
  curbMirrorStalk.position.set(cm.x - 0.02, cm.y - 0.08, cm.z);
  makeSolidVtxColor(curbMirrorStalk, "#22272B");
  trimParts.push(curbMirrorStalk);
  const curbMirrorDisc = MeshBuilder.CreateCylinder("cv_curbMirrorDisc", { diameter: 0.18, height: 0.05, tessellation: 12 }, scene);
  curbMirrorDisc.rotation.x = Math.PI * 0.35;
  curbMirrorDisc.rotation.z = -0.35;
  curbMirrorDisc.position.set(cm.x, cm.y, cm.z);
  makeSolidVtxColor(curbMirrorDisc, "#30363C");
  trimParts.push(curbMirrorDisc);

  // Eutectic Cold Box base inside forward-left cargo bay (6-slot insulated cooler)
  const coldBoxBody = MeshBuilder.CreateBox("cv_coldBoxBody", { width: 0.56, height: 0.58, depth: 0.88 }, scene);
  coldBoxBody.position.set(-0.46, floorY + 0.32, -0.18);
  makeSolidVtxColor(coldBoxBody, "#D7EEF2");
  trimParts.push(coldBoxBody);

  const trimMesh = mergeSafely(trimParts, "compactVan_trim", scene);
  trimMesh.material = trimMat;
  trimMesh.parent = root;

  // Cold box hinged lid
  const coldBoxLidPivot = new TransformNode("cv_coldBoxLidPivot", scene);
  coldBoxLidPivot.parent = root;
  coldBoxLidPivot.position.set(-0.74, floorY + 0.61, -0.18);
  const coldBoxLid = MeshBuilder.CreateBox("cv_coldBoxLid", { width: 0.58, height: 0.06, depth: 0.90 }, scene);
  coldBoxLid.position.set(0.28, 0.03, 0);
  makeSolidVtxColor(coldBoxLid, "#1C7C91");
  coldBoxLid.material = trimMat;
  coldBoxLid.parent = coldBoxLidPivot;

  // Collapsible 4-wheel hand trolley (rear bay <-> deployed behind tailgate)
  const trolleyRoot = new TransformNode("cv_trolleyRoot", scene);
  trolleyRoot.parent = root;
  trolleyRoot.position.set(0.32, floorY + 0.05, -1.65);
  const trDeck = MeshBuilder.CreateBox("cv_trDeck", { width: 0.44, height: 0.05, depth: 0.70 }, scene);
  makeSolidVtxColor(trDeck, "#2E71B0");
  const trHandle = MeshBuilder.CreateBox("cv_trHandle", { width: 0.42, height: 0.76, depth: 0.04 }, scene);
  trHandle.position.set(0, 0.40, -0.33);
  makeSolidVtxColor(trHandle, "#606B74");
  const trMerged = mergeSafely([trDeck, trHandle], "compactVan_trolley", scene);
  trMerged.material = trimMat;
  trMerged.parent = trolleyRoot;

  // =========================================================================
  // Glass (Windshield + Cab Door Windows)
  // =========================================================================
  const glassParts: Mesh[] = [];
  const windshield = MeshBuilder.CreateBox("cv_windshield", { width: W - 0.14, height: 0.66, depth: 0.04 }, scene);
  windshield.position.set(0, 1.46, halfL - 0.57);
  windshield.rotation.x = -0.26;
  glassParts.push(windshield);
  for (const s of [-1, 1] as const) {
    const sideWin = MeshBuilder.CreateBox(`cv_sideWin_${s}`, { width: 0.03, height: 0.54, depth: 0.88 }, scene);
    sideWin.position.set(s * (halfW - 0.04), 1.46, 0.84);
    glassParts.push(sideWin);
  }
  const glassMesh = mergeSafely(glassParts, "compactVan_glass", scene);
  glassMesh.material = glassMat;
  glassMesh.parent = root;

  // =========================================================================
  // Lamps (Headlights, Taillights/Brake, Left/Right Blinkers)
  // =========================================================================
  const hlParts: Mesh[] = [];
  for (const s of [-1, 1] as const) {
    const hl = MeshBuilder.CreateBox(`cv_hl_${s}`, { width: 0.28, height: 0.15, depth: 0.05 }, scene);
    hl.position.set(s * 0.62, 0.74, halfL + 0.01);
    hlParts.push(hl);
  }
  const hlMesh = mergeSafely(hlParts, "compactVan_headlights", scene);
  hlMesh.material = lampMat;
  hlMesh.parent = root;

  const tlParts: Mesh[] = [];
  for (const s of [-1, 1] as const) {
    const tl = MeshBuilder.CreateBox(`cv_tl_${s}`, { width: 0.18, height: 0.34, depth: 0.05 }, scene);
    tl.position.set(s * 0.72, 0.88, -halfL - 0.01);
    tlParts.push(tl);
  }
  const tlMesh = mergeSafely(tlParts, "compactVan_taillights", scene);
  tlMesh.material = brakeMat;
  tlMesh.parent = root;

  const blinkParts: Mesh[] = [];
  for (const s of [-1, 1] as const) {
    const blF = MeshBuilder.CreateBox(`cv_blF_${s}`, { width: 0.10, height: 0.12, depth: 0.06 }, scene);
    blF.position.set(s * 0.78, 0.72, halfL + 0.005);
    blinkParts.push(blF);
    const blR = MeshBuilder.CreateBox(`cv_blR_${s}`, { width: 0.14, height: 0.12, depth: 0.06 }, scene);
    blR.position.set(s * 0.72, 1.12, -halfL - 0.01);
    blinkParts.push(blR);
  }
  const blinkMesh = mergeSafely(blinkParts, "compactVan_blinkers", scene);
  blinkMesh.material = blinkMat;
  blinkMesh.parent = root;

  // =========================================================================
  // Clean LHD Cab Interior (1.48 m eye height, steering wheel, dash gauges, wipers)
  // =========================================================================
  const cabInteriorRoot = new TransformNode("cv_cabInterior", scene);
  cabInteriorRoot.parent = root;
  const intParts: Mesh[] = [];
  const dash = MeshBuilder.CreateBox("cv_dash", { width: W - 0.16, height: 0.34, depth: 0.44 }, scene);
  dash.position.set(0, 1.06, 1.24);
  makeSolidVtxColor(dash, "#232A30");
  intParts.push(dash);
  for (const sx of [-0.38, 0.38] as const) {
    const seatBase = MeshBuilder.CreateBox(`cv_seatB_${sx}`, { width: 0.46, height: 0.14, depth: 0.46 }, scene);
    seatBase.position.set(sx, 0.80, 0.64);
    makeSolidVtxColor(seatBase, "#36404A");
    intParts.push(seatBase);
    const seatBack = MeshBuilder.CreateBox(`cv_seatBack_${sx}`, { width: 0.44, height: 0.56, depth: 0.12 }, scene);
    seatBack.position.set(sx, 1.12, 0.42);
    seatBack.rotation.x = -0.15;
    makeSolidVtxColor(seatBack, "#36404A");
    intParts.push(seatBack);
  }
  // Instrument gauge cluster strip
  const cluster = MeshBuilder.CreateBox("cv_cluster", { width: 0.34, height: 0.12, depth: 0.04 }, scene);
  cluster.position.set(-0.38, 1.22, 1.16);
  makeSolidVtxColor(cluster, "#1C3F4D");
  intParts.push(cluster);
  const intMesh = mergeSafely(intParts, "compactVan_interior", scene);
  intMesh.material = trimMat;
  intMesh.parent = cabInteriorRoot;

  // Steering wheel pivot
  const steeringWheelPivot = new TransformNode("cv_steeringWheelPivot", scene);
  steeringWheelPivot.parent = cabInteriorRoot;
  steeringWheelPivot.position.set(-0.38, 1.17, 0.98);
  steeringWheelPivot.rotation.x = -0.58;
  const wheelRim = MeshBuilder.CreateTorus("cv_wheelRim", { diameter: 0.34, thickness: 0.036, tessellation: 18 }, scene);
  wheelRim.rotation.x = Math.PI / 2;
  makeSolidVtxColor(wheelRim, "#181C20");
  wheelRim.material = trimMat;
  wheelRim.parent = steeringWheelPivot;

  // Animated windshield wipers
  const wiperLeftPivot = new TransformNode("cv_wiperL", scene);
  wiperLeftPivot.parent = root;
  wiperLeftPivot.position.set(-0.42, 1.16, halfL - 0.65);
  const wlBlade = MeshBuilder.CreateBox("cv_wlBlade", { width: 0.46, height: 0.025, depth: 0.025 }, scene);
  wlBlade.position.set(0.22, 0.02, 0);
  makeSolidVtxColor(wlBlade, "#111418");
  wlBlade.material = trimMat;
  wlBlade.parent = wiperLeftPivot;

  const wiperRightPivot = new TransformNode("cv_wiperR", scene);
  wiperRightPivot.parent = root;
  wiperRightPivot.position.set(0.18, 1.16, halfL - 0.65);
  const wrBlade = MeshBuilder.CreateBox("cv_wrBlade", { width: 0.46, height: 0.025, depth: 0.025 }, scene);
  wrBlade.position.set(0.22, 0.02, 0);
  makeSolidVtxColor(wrBlade, "#111418");
  wrBlade.material = trimMat;
  wrBlade.parent = wiperRightPivot;

  // =========================================================================
  // 4 Rotating Wheels (thin-instanced via single master mesh or 4 lightweight nodes)
  // =========================================================================
  const frontLeftSteerPivot = new TransformNode("cv_flSteer", scene);
  frontLeftSteerPivot.parent = root;
  frontLeftSteerPivot.position.set(-halfTrack, tireR, halfWb);
  const frontRightSteerPivot = new TransformNode("cv_frSteer", scene);
  frontRightSteerPivot.parent = root;
  frontRightSteerPivot.position.set(halfTrack, tireR, halfWb);

  const rearLeftMount = new TransformNode("cv_rlMount", scene);
  rearLeftMount.parent = root;
  rearLeftMount.position.set(-halfTrack, tireR, -halfWb);
  const rearRightMount = new TransformNode("cv_rrMount", scene);
  rearRightMount.parent = root;
  rearRightMount.position.set(halfTrack, tireR, -halfWb);

  const wheelMounts = [frontLeftSteerPivot, frontRightSteerPivot, rearLeftMount, rearRightMount];
  const wheelSpinners: TransformNode[] = [];
  const wheelMaster = MeshBuilder.CreateCylinder(
    "cv_wheelMaster",
    { diameter: tireR * 2, height: 0.21, tessellation: 18 },
    scene,
  );
  wheelMaster.rotation.z = Math.PI / 2;
  wheelMaster.bakeCurrentTransformIntoVertices();
  makeSolidVtxColor(wheelMaster, "#202428");
  const hubCap = MeshBuilder.CreateCylinder(
    "cv_hubCap",
    { diameter: tireR * 1.12, height: 0.225, tessellation: 12 },
    scene,
  );
  hubCap.rotation.z = Math.PI / 2;
  hubCap.bakeCurrentTransformIntoVertices();
  makeSolidVtxColor(hubCap, "#C4CBD1");
  const wheelTemplate = mergeSafely([wheelMaster, hubCap], "compactVan_wheelTemplate", scene);
  wheelTemplate.material = trimMat;
  wheelTemplate.setEnabled(false);

  wheelMounts.forEach((m, i) => {
    const sp = new TransformNode(`cv_wSpin_${i}`, scene);
    sp.parent = m;
    const inst = wheelTemplate.createInstance(`cv_wheel_${i}`);
    inst.parent = sp;
    wheelSpinners.push(sp);
  });

  // =========================================================================
  // 24-Slot LIFO Cargo Bay Thin-Instanced Parcel Cartons (S60..S150) — 1 draw!
  // =========================================================================
  const MAX_CARGO_SLOTS = 30; // 24 dry + 6 cold box
  const cartonMaster = MeshBuilder.CreateBox("compactVan_cargoCartons", { size: 1 }, scene);
  cartonMaster.parent = root;
  const cartonMat = new StandardMaterial("compactVan_cartonMat", scene);
  cartonMat.diffuseColor = Color3.White();
  cartonMat.emissiveColor = new Color3(0.34, 0.30, 0.25);
  cartonMat.specularColor = new Color3(0.06, 0.06, 0.06);
  cartonMat.ambientColor = new Color3(0.45, 0.45, 0.45);
  cartonMaster.material = cartonMat;
  const cartonMatBuf = new Float32Array(MAX_CARGO_SLOTS * 16);
  const cartonColorBuf = new Float32Array(MAX_CARGO_SLOTS * 4);
  cartonMaster.thinInstanceSetBuffer("matrix", cartonMatBuf, 16, false);
  cartonMaster.thinInstanceSetBuffer("color", cartonColorBuf, 4, false);
  cartonMaster.thinInstanceCount = 0;

  const pushParcelInstance = (idx: number, p: ParcelItem, x: number, y: number, z: number): void => {
    if (idx >= MAX_CARGO_SLOTS) return;
    const [w, h, d] = SIZE_TIER_DIMS[p.sizeTier];
    const m = Matrix.Scaling(w, h, d);
    m.setTranslationFromFloats(x, y + h * 0.5, z);
    m.copyToArray(cartonMatBuf, idx * 16);

    const cHex =
      p.tempTier === "frozen"
        ? "#6EC1E4"
        : p.tempTier === "chilled"
          ? "#A7D9B8"
          : p.brandId === "jupi_mall"
            ? "#F2A679"
            : p.brandId === "bobo_mall"
              ? "#E6A0B8"
              : "#C99F6D";
    const c = Color3.FromHexString(cHex);
    cartonColorBuf[idx * 4 + 0] = c.r;
    cartonColorBuf[idx * 4 + 1] = c.g;
    cartonColorBuf[idx * 4 + 2] = c.b;
    cartonColorBuf[idx * 4 + 3] = 1;
  };

  const shadowCasters: AbstractMesh[] = [bodyMesh, rDoorMesh, lDoorMesh, tgDoorMesh, trimMesh];

  return {
    root,
    cabInteriorRoot,
    steeringWheelPivot,
    wiperLeftPivot,
    wiperRightPivot,
    frontLeftSteerPivot,
    frontRightSteerPivot,
    wheelSpinners,
    rightSlidingDoorPivot,
    leftSlidingDoorPivot,
    rearTailgatePivot,
    coldBoxLidPivot,
    trolleyRoot,
    shadowCasters,
    materials: [liveryMat, trimMat, glassMat, lampMat, blinkMat, brakeMat, cartonMat],
    setLivery(brandId: ParodyBrandId) {
      paintParodyLiveryAtlas(liveryTex, brandId);
    },
    syncFromCargoBay(bay: VehicleCargoBayState) {
      // Animate dual curbside sliding doors (slide rearward -Z and pop outward ±X)
      const rOpen = bay.doors.curbside_right_sliding.openRatio01;
      rightSlidingDoorPivot.position.set(
        rDoorSpec.hingeOrTrackLocalOffset.x - 0.025 + Math.min(1, rOpen * 4) * 0.075,
        floorY + 0.68,
        rDoorSpec.hingeOrTrackLocalOffset.z - rOpen * 0.72,
      );
      const lOpen = bay.doors.street_left_sliding.openRatio01;
      leftSlidingDoorPivot.position.set(
        lDoorSpec.hingeOrTrackLocalOffset.x + 0.025 - Math.min(1, lOpen * 4) * 0.075,
        floorY + 0.68,
        lDoorSpec.hingeOrTrackLocalOffset.z - lOpen * 0.72,
      );
      // Animate top-hinged rear tailgate (pivots up ~102° forming rain canopy)
      const tgOpen = bay.doors.rear_tailgate.openRatio01;
      rearTailgatePivot.rotation.x = tgOpen * 1.78;

      // Animate eutectic cold-box lid
      coldBoxLidPivot.rotation.z = bay.coldBox.lidOpen ? 1.45 : 0;

      // Animate collapsible hand trolley sliding out behind rear bumper
      const trProg = bay.trolley.transitionProgress01;
      trolleyRoot.position.set(
        0.32,
        floorY * (1 - trProg) + 0.06,
        -1.65 - trProg * 1.15,
      );

      // Update thin-instanced cartons inside 24-slot LIFO stacks + 6-slot cold box
      let count = 0;
      bay.curbsideLifoStack.forEach((p, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = 0.24 + (col % 2) * 0.34;
        const y = floorY + 0.03 + Math.floor(row / 2) * 0.28;
        const z = 0.02 - (row % 2) * 0.40;
        pushParcelInstance(count++, p, x, y, z);
      });
      bay.rearTailgateLifoStack.forEach((p, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = -0.52 + col * 0.40;
        const y = floorY + 0.03 + Math.floor(row / 2) * 0.30;
        const z = -0.95 - (row % 2) * 0.46;
        pushParcelInstance(count++, p, x, y, z);
      });
      bay.coldBox.parcels.forEach((p, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = -0.58 + col * 0.24;
        const y = floorY + 0.09 + row * 0.16;
        const z = -0.18;
        pushParcelInstance(count++, p, x, y, z);
      });

      cartonMaster.thinInstanceCount = count;
      cartonMaster.thinInstanceBufferUpdated("matrix");
      cartonMaster.thinInstanceBufferUpdated("color");
      cartonMaster.setEnabled(count > 0);
    },
    setLamps(opts) {
      lampMat.emissiveColor.set(
        opts.lightsOn ? 1.0 : 0.32,
        opts.lightsOn ? 0.96 : 0.30,
        opts.lightsOn ? 0.80 : 0.22,
      );
      brakeMat.emissiveColor.set(
        opts.braking ? 1.0 : opts.lightsOn ? 0.55 : 0.16,
        0.04,
        0.04,
      );
      const blinkOn = opts.leftBlink || opts.rightBlink;
      blinkMat.emissiveColor.set(
        blinkOn ? 1.0 : 0.08,
        blinkOn ? 0.56 : 0.04,
        0.0,
      );
      void opts.reversing;
    },
    setSteeringAndWheels(steerRad: number, wheelSpinRad: number) {
      frontLeftSteerPivot.rotation.y = steerRad;
      frontRightSteerPivot.rotation.y = steerRad;
      steeringWheelPivot.rotation.z = -steerRad * 6.5;
      for (const s of wheelSpinners) s.rotation.x = wheelSpinRad;
    },
    setWiperAngle(angleRad: number) {
      wiperLeftPivot.rotation.z = angleRad;
      wiperRightPivot.rotation.z = angleRad;
    },
    setCabInteriorVisible(visible: boolean) {
      cabInteriorRoot.setEnabled(visible);
    },
    dispose() {
      root.dispose(false, true);
      liveryTex.dispose();
      liveryMat.dispose();
      trimMat.dispose();
      glassMat.dispose();
      lampMat.dispose();
      blinkMat.dispose();
      brakeMat.dispose();
      cartonMat.dispose();
    },
  };
}
