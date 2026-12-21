/**
 * Tier 1 Compact Van Visual Builder — M2.0 Town Ace / CMC J Space 1.5L Re-Sculpt.
 *
 * Strictly bound to `COMPACT_VAN_SPEC` (4.27 × 1.68 × 1.92 m, wheelbase 2.65 m,
 * track 1.46 m, tireRadius 0.308 m, LHD eye height 1.48 m) with:
 * - Zero heavy COE / semi-trailer assets (`heavyCoeRigCount === 0`)
 * - 40 cm sloped semi-bonnet nose, ~32° raked A-pillar & windshield, ~3.5° upper-body
 *   tumblehome taper, 7 cm rounded roof rails & soft crown (no rectangular milk-carton slab!)
 * - Clean 4-quadrant parody carrier livery atlas w/ door shutlines, beltline crease,
 *   sliding-door rail track graphic & crisp upright `REC-0852` Taiwan plate
 * - 4 instanced 14" 3D steel rims (`鐵圈`) + torus-profile tire sidewalls + recessed dark
 *   wheel-arch liners (`輪拱內襯`), seated strictly flush on asphalt (`minY === 0.000 m`)
 * - Translucent Fresnel glass over a merged dark cab interior shell (dash, bucket seats,
 *   headrests, steering wheel, B-pillar blackout trim, rear bulkhead, rear window)
 * - 1-sided upward rear tailgate: exterior `-Z` livery + rear window + 3rd brake light +
 *   plate lamp garnish; interior `+Z` stamped grey inner ribs/trim card + twin gas struts
 *   (**ZERO exterior decal bleed inside!**)
 * - Layered specular tail-light clusters, rubber dock bumpers & MOTC red/white reflective tape
 * - Wheeled folding hand trolley (4 casters, tubular rails, rubber grip, ribbed deck)
 * - Shared soft-alpha contact AO decal quad reusing `getContactBlobMaterial(scene)` (+0 mats!)
 */

import {
  Color3,
  DynamicTexture,
  FresnelParameters,
  Matrix,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  VertexData,
  type AbstractMesh,
} from "@babylonjs/core";
import { getContactBlobMaterial } from "../textures";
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
  const half = 512;

  ctx.fillStyle = brand.paletteHex.base;
  ctx.fillRect(0, 0, W, H);

  const isDarkBase = brand.id === "formosa_post" || brand.id === "tung_jung";
  const textColor = isDarkBase ? "#FFFFFF" : "#1D262B";
  const shortZh = brand.zhName.split(" / ")[0]!;

  // TL Quadrant: clean solid body paint
  ctx.fillStyle = brand.paletteHex.base;
  ctx.fillRect(0, 0, half, half);

  // TR Quadrant: horizontal Side Panel Livery + beltline crease + shutlines + sliding track
  ctx.save();
  ctx.translate(half, 0);
  ctx.beginPath();
  ctx.rect(0, 0, half, half);
  ctx.clip();

  ctx.fillStyle = brand.paletteHex.base;
  ctx.fillRect(0, 0, half, half);

  // Subtle recessed mid-panel beltline crease
  ctx.fillStyle = "rgba(0,0,0,0.06)";
  ctx.fillRect(0, 290, half, 5);
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.fillRect(0, 295, half, 3);

  // Lower accent bands
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.fillRect(0, 386, half, 126);
  ctx.fillStyle = brand.paletteHex.secondaryAccent;
  ctx.fillRect(0, 364, half, 24);
  if (brand.paletteHex.extraAccent) {
    ctx.fillStyle = brand.paletteHex.extraAccent;
    ctx.fillRect(0, 348, half, 16);
  }

  // Sliding door recessed horizontal rail track groove along lower-mid quarter
  ctx.fillStyle = "#2C343A";
  ctx.fillRect(6, 304, half - 12, 12);
  ctx.fillStyle = "#4A545C";
  ctx.fillRect(6, 304, half - 12, 3);

  // Subtle vertical panel shutlines
  ctx.strokeStyle = "rgba(20,28,32,0.18)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(42, 0);
  ctx.lineTo(42, half);
  ctx.moveTo(half - 8, 0);
  ctx.lineTo(half - 8, half);
  ctx.stroke();

  if (brand.id === "lynx_home") {
    ctx.fillStyle = brand.paletteHex.primaryAccent;
    ctx.beginPath();
    ctx.moveTo(410, 364);
    ctx.lineTo(476, 126);
    ctx.lineTo(504, 126);
    ctx.lineTo(438, 364);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = brand.paletteHex.secondaryAccent;
    ctx.beginPath();
    ctx.moveTo(438, 364);
    ctx.lineTo(504, 126);
    ctx.lineTo(516, 126);
    ctx.lineTo(450, 364);
    ctx.closePath();
    ctx.fill();
  }

  // Horizontal emblem + wordmark centered clearly on upper cream band
  ctx.save();
  ctx.translate(96, 198);
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.beginPath();
  ctx.arc(0, 0, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = brand.paletteHex.secondaryAccent;
  ctx.stroke();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 44px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(shortZh.slice(0, 1), 0, 2);
  ctx.restore();

  ctx.fillStyle = textColor;
  ctx.font = "bold 54px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(shortZh, 156, 196);
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.font = "bold 22px sans-serif";
  ctx.fillText(brand.enName.toUpperCase(), 158, 232);
  ctx.restore();

  // BL Quadrant: upright Rear Tailgate Panel (rear window header space + emblem + plate garnish + REC-0852)
  ctx.save();
  ctx.translate(0, half);
  ctx.beginPath();
  ctx.rect(0, 0, half, half);
  ctx.clip();

  ctx.fillStyle = brand.paletteHex.base;
  ctx.fillRect(0, 0, half, half);

  // Subtle upper header & lower accent band
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.fillRect(0, 0, half, 32);
  ctx.fillRect(0, 372, half, 140);
  ctx.fillStyle = brand.paletteHex.secondaryAccent;
  ctx.fillRect(0, 354, half, 20);

  // Centered emblem + upright brand wordmark (below rear window glass band!)
  ctx.save();
  ctx.translate(256, 206);
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.beginPath();
  ctx.arc(0, 0, 38, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = brand.paletteHex.secondaryAccent;
  ctx.stroke();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 38px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(shortZh.slice(0, 1), 0, 2);
  ctx.restore();

  ctx.fillStyle = textColor;
  ctx.font = "bold 50px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(shortZh, 256, 294);
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.font = "bold 20px sans-serif";
  ctx.fillText(brand.enName.toUpperCase(), 256, 328);

  // Recessed license-plate lamp garnish bar above plate
  ctx.fillStyle = "#2A3138";
  ctx.fillRect(142, 392, 228, 18);
  ctx.fillStyle = "#F7F3DF";
  ctx.fillRect(198, 404, 28, 6);
  ctx.fillRect(286, 404, 28, 6);

  // Crisp Taiwan small-truck plate `REC-0852`
  ctx.fillStyle = "#F5F7FA";
  ctx.fillRect(156, 416, 200, 70);
  ctx.strokeStyle = "#1E2528";
  ctx.lineWidth = 5;
  ctx.strokeRect(156, 416, 200, 70);
  ctx.fillStyle = "#111827";
  ctx.font = "bold 34px monospace";
  ctx.textAlign = "center";
  ctx.fillText("REC-0852", 256, 464);

  // Tailgate lower shutline
  ctx.strokeStyle = "rgba(0,0,0,0.22)";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, half - 8, half - 8);
  ctx.restore();

  // BR Quadrant: clean solid primary brand accent
  ctx.fillStyle = brand.paletteHex.primaryAccent;
  ctx.fillRect(half, half, half, half);

  tex.update(false);
}

function mapSolidQuadrantUv(mesh: Mesh, quad: "TL" | "BR"): Mesh {
  const u0 = quad === "TL" ? 0.08 : 0.58;
  const u1 = quad === "TL" ? 0.42 : 0.92;
  const v0 = quad === "TL" ? 0.08 : 0.58;
  const v1 = quad === "TL" ? 0.42 : 0.92;
  const uvs = mesh.getVerticesData("uv");
  if (uvs) {
    const out = new Float32Array(uvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      out[i] = u0 + uvs[i]! * (u1 - u0);
      out[i + 1] = v0 + uvs[i + 1]! * (v1 - v0);
    }
    mesh.setVerticesData("uv", out);
  }
  return mesh;
}

function mapSidePanelLiveryUv(
  mesh: Mesh,
  zMin: number,
  zMax: number,
  yMin: number,
  yMax: number,
  worldPosY = 0,
  worldPosZ = 0,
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
    const py = pos[i * 3 + 1]! + worldPosY;
    const pz = pos[i * 3 + 2]! + worldPosZ;
    if (Math.abs(nx) > 0.65) {
      const uNorm = nx > 0 ? (pz - zMin) / zSpan : (zMax - pz) / zSpan;
      const vTopDown = 1 - (py - yMin) / ySpan;
      out[i * 2] = 0.505 + Math.max(0, Math.min(1, uNorm)) * 0.49;
      out[i * 2 + 1] = 0.005 + Math.max(0, Math.min(1, vTopDown)) * 0.49;
    } else {
      out[i * 2] = 0.25;
      out[i * 2 + 1] = 0.25;
    }
  }
  mesh.setVerticesData("uv", out);
  return mesh;
}

/** Apply ~3.5° upper-body tumblehome taper to vertices of a box mesh based on height. */
function applyTumblehomeTaper(mesh: Mesh, yBottom: number, yTop: number, topInsetX: number): Mesh {
  const pos = mesh.getVerticesData("position");
  if (!pos) return mesh;
  const span = Math.max(0.01, yTop - yBottom);
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i]!;
    const y = pos[i + 1]!;
    const z = pos[i + 2]!;
    const t = Math.max(0, Math.min(1, (y - yBottom) / span));
    const signX = x === 0 ? 0 : x > 0 ? 1 : -1;
    out[i] = x - signX * topInsetX * t;
    out[i + 1] = y;
    out[i + 2] = z;
  }
  mesh.setVerticesData("position", out);
  mesh.createNormals(false);
  return mesh;
}

/** Build a single 1-sided quad facing -Z (rear outer face) for ZERO interior decal bleed! */
function createOuterTailgateSkin(name: string, w: number, h: number, scene: Scene): Mesh {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const m = new Mesh(name, scene);
  const vd = new VertexData();
  // Viewed from behind van (-Z looking +Z): screen-left = -X, screen-right = +X
  vd.positions = [
    -hw, -hh, 0,
     hw, -hh, 0,
     hw,  hh, 0,
    -hw,  hh, 0,
  ];
  vd.normals = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];
  // DynamicTexture BL quadrant: u:[0.005..0.495], v:[0.505..0.995], row 0 top -> v=0.505
  vd.uvs = [
    0.005, 0.995,
    0.495, 0.995,
    0.495, 0.505,
    0.005, 0.505,
  ];
  // Winding facing -Z in Babylon LH coords (visible from rear chase camera!)
  vd.indices = [0, 1, 2, 0, 2, 3];
  vd.applyToMesh(m, false);
  return m;
}

function makeSolidVtxColor(mesh: Mesh, hex: string): Mesh {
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
  return mesh;
}

function mergeSafely(meshes: Mesh[], name: string, _scene: Scene): Mesh {
  const valid = meshes.filter((m) => m.getTotalVertices() > 0);
  const merged = Mesh.MergeMeshes(valid, true, true, undefined, false, false);
  if (!merged) throw new Error(`CompactVanVisual: failed to merge ${name}`);
  merged.name = name;
  merged.receiveShadows = true;
  return merged;
}

export function buildCompactVanVisual(
  scene: Scene,
  parent: TransformNode,
  initialBrand: ParodyBrandId = "lynx_home",
): CompactVanVisual {
  const root = new TransformNode("compactVanRoot", scene);
  root.parent = parent;

  const L = COMPACT_VAN_SPEC.lengthM;      // 4.27
  const W = COMPACT_VAN_SPEC.widthM;       // 1.68
  const H = COMPACT_VAN_SPEC.heightM;      // 1.92
  const halfL = L * 0.5;                   // 2.135
  const halfW = W * 0.5;                   // 0.84
  const tireR = COMPACT_VAN_SPEC.tireRadiusM; // 0.308
  const halfWb = COMPACT_VAN_SPEC.wheelbaseM * 0.5; // 1.325
  const halfTrack = COMPACT_VAN_SPEC.trackWidthM * 0.5; // 0.73
  const floorY = 0.50;
  const roofY = H;
  const topInset = 0.055; // ~3.5° upper-body tumblehome taper per side

  const liveryTex = new DynamicTexture("compactVan_liveryTex", { width: 1024, height: 1024 }, scene, false);
  liveryTex.hasAlpha = false;
  paintParodyLiveryAtlas(liveryTex, initialBrand);

  const liveryMat = new StandardMaterial("compactVan_liveryMat", scene);
  liveryMat.diffuseTexture = liveryTex;
  liveryMat.emissiveTexture = liveryTex;
  liveryMat.emissiveColor = new Color3(0.40, 0.40, 0.40);
  liveryMat.specularColor = new Color3(0.32, 0.32, 0.35);
  liveryMat.specularPower = 48;
  liveryMat.ambientColor = new Color3(0.55, 0.55, 0.55);
  liveryMat.backFaceCulling = true;

  const trimMat = new StandardMaterial("compactVan_trimMat", scene);
  trimMat.diffuseColor = Color3.White();
  trimMat.emissiveColor = new Color3(0.20, 0.20, 0.20);
  trimMat.specularColor = new Color3(0.26, 0.26, 0.28);
  trimMat.specularPower = 36;
  trimMat.ambientColor = new Color3(0.45, 0.45, 0.45);

  // Translucent Fresnel glass showing dark cab interior + crisp sky-tint reflection!
  const glassMat = new StandardMaterial("compactVan_glassMat", scene);
  glassMat.diffuseColor = new Color3(0.14, 0.22, 0.30);
  glassMat.specularColor = new Color3(0.98, 0.99, 1.0);
  glassMat.specularPower = 128;
  glassMat.alpha = 0.46;
  glassMat.emissiveColor = new Color3(0.12, 0.19, 0.28);
  glassMat.emissiveFresnelParameters = new FresnelParameters();
  glassMat.emissiveFresnelParameters.bias = 0.28;
  glassMat.emissiveFresnelParameters.power = 2.2;
  glassMat.emissiveFresnelParameters.leftColor = new Color3(0.58, 0.74, 0.90);
  glassMat.emissiveFresnelParameters.rightColor = new Color3(0.06, 0.10, 0.16);
  glassMat.backFaceCulling = false;

  const lampMat = new StandardMaterial("compactVan_lampMat", scene);
  lampMat.diffuseColor = new Color3(0.96, 0.95, 0.88);
  lampMat.emissiveColor = new Color3(0.55, 0.50, 0.36);

  const blinkMat = new StandardMaterial("compactVan_blinkMat", scene);
  blinkMat.diffuseColor = new Color3(0.99, 0.58, 0.10);
  blinkMat.emissiveColor = new Color3(0.14, 0.08, 0.0);

  const brakeMat = new StandardMaterial("compactVan_brakeMat", scene);
  brakeMat.diffuseColor = new Color3(0.86, 0.10, 0.10);
  brakeMat.emissiveColor = new Color3(0.32, 0.03, 0.03);
  brakeMat.specularColor = new Color3(0.85, 0.55, 0.55);
  brakeMat.specularPower = 64;

  // =========================================================================
  // Sculpted Town Ace / CMC J Space Semi-Bonnet Body Shell (TL solid base + TR side livery)
  // =========================================================================
  const bodyParts: Mesh[] = [];

  // Rounded crowned roof (no flat overhanging plank!) with twin 7 cm side roof rails
  const roofCenter = mapSolidQuadrantUv(
    MeshBuilder.CreateBox("cv_roofCenter", { width: W - topInset * 2 - 0.14, height: 0.085, depth: L - 0.86 }, scene),
    "TL",
  );
  roofCenter.position.set(0, roofY - 0.032, -0.34);
  bodyParts.push(roofCenter);
  for (const s of [-1, 1] as const) {
    const rail = mapSolidQuadrantUv(
      MeshBuilder.CreateCylinder(`cv_roofRail_${s}`, { diameter: 0.13, height: L - 0.84, tessellation: 10 }, scene),
      "TL",
    );
    rail.rotation.x = Math.PI / 2;
    rail.position.set(s * (halfW - topInset - 0.065), roofY - 0.075, -0.35);
    bodyParts.push(rail);
  }
  const rearRoofCap = mapSolidQuadrantUv(
    MeshBuilder.CreateCylinder("cv_rearRoofCap", { diameter: 0.13, height: W - topInset * 2 - 0.12, tessellation: 10 }, scene),
    "TL",
  );
  rearRoofCap.rotation.z = Math.PI / 2;
  rearRoofCap.position.set(0, roofY - 0.075, -halfL + 0.08);
  bodyParts.push(rearRoofCap);

  // Sloped 40 cm Town Ace semi-bonnet nose + sculpted front bumper cheeks
  const noseLower = mapSolidQuadrantUv(
    MeshBuilder.CreateBox("cv_noseLower", { width: W - 0.02, height: 0.42, depth: 0.46 }, scene),
    "TL",
  );
  noseLower.position.set(0, floorY + 0.21, halfL - 0.23);
  bodyParts.push(noseLower);
  const hoodSlope = mapSolidQuadrantUv(
    MeshBuilder.CreateBox("cv_hoodSlope", { width: W - 0.05, height: 0.18, depth: 0.48 }, scene),
    "TL",
  );
  hoodSlope.position.set(0, floorY + 0.48, halfL - 0.26);
  hoodSlope.rotation.x = 0.42; // crisp sloped semi-bonnet!
  bodyParts.push(hoodSlope);
  const cowl = mapSolidQuadrantUv(
    MeshBuilder.CreateBox("cv_cowl", { width: W - 0.03, height: 0.22, depth: 0.42 }, scene),
    "TL",
  );
  cowl.position.set(0, floorY + 0.56, halfL - 0.58);
  bodyParts.push(cowl);

  // Windshield header flush with raked ~32° A-pillars (no protruding sun-visor overhang!)
  const header = mapSolidQuadrantUv(
    MeshBuilder.CreateBox("cv_header", { width: W - topInset * 2 - 0.06, height: 0.10, depth: 0.22 }, scene),
    "TL",
  );
  header.position.set(0, roofY - 0.09, halfL - 0.88);
  header.rotation.x = 0.50;
  bodyParts.push(header);

  for (const s of [-1, 1] as const) {
    // Raked ~32° A-pillars
    const aPillar = mapSolidQuadrantUv(
      MeshBuilder.CreateBox(`cv_aPillar_${s}`, { width: 0.075, height: 0.78, depth: 0.08 }, scene),
      "TL",
    );
    aPillar.position.set(s * (halfW - 0.065), 1.46, halfL - 0.74);
    aPillar.rotation.x = -0.55; // ~31.5° rake
    aPillar.rotation.z = s * 0.06;
    bodyParts.push(aPillar);

    // Tapered B-pillars with clean blackout trim overlay
    const bPillar = mapSolidQuadrantUv(
      MeshBuilder.CreateBox(`cv_bPillar_${s}`, { width: 0.07, height: 1.32, depth: 0.14 }, scene),
      "TL",
    );
    bPillar.position.set(s * (halfW - 0.055), 1.18, 0.34);
    applyTumblehomeTaper(bPillar, -0.66, 0.66, topInset * 0.8 * s);
    bodyParts.push(bPillar);

    // Sculpted cab lower door skin + front fender cheek (closes dark wheel-arch gap!)
    const cabDoorLow = mapSolidQuadrantUv(
      MeshBuilder.CreateBox(`cv_cabDoor_${s}`, { width: 0.07, height: 0.64, depth: 1.06 }, scene),
      "TL",
    );
    cabDoorLow.position.set(s * (halfW - 0.035), floorY + 0.32, 0.90);
    bodyParts.push(cabDoorLow);

    const frontFender = mapSolidQuadrantUv(
      MeshBuilder.CreateBox(`cv_frontFender_${s}`, { width: 0.07, height: 0.52, depth: 0.32 }, scene),
      "TL",
    );
    frontFender.position.set(s * (halfW - 0.035), floorY + 0.26, 1.56);
    bodyParts.push(frontFender);

    // Rear fixed cargo quarter panel — tumblehome tapered & mapped to TR horizontal livery!
    const rq = MeshBuilder.CreateBox(`cv_rearQ_${s}`, { width: 0.07, height: 1.34, depth: 1.56 }, scene);
    rq.position.set(s * (halfW - 0.035), floorY + 0.67, -1.35);
    mapSidePanelLiveryUv(rq, -2.13, -0.57, floorY, floorY + 1.34, rq.position.y, rq.position.z);
    // Apply tumblehome taper inward at top edge
    const rPos = rq.getVerticesData("position");
    if (rPos) {
      for (let i = 0; i < rPos.length; i += 3) {
        const yNorm = Math.max(0, Math.min(1, (rPos[i + 1]! + 0.67) / 1.34));
        rPos[i] = rPos[i]! - s * topInset * yNorm;
      }
      rq.setVerticesData("position", rPos);
      rq.createNormals(false);
    }
    bodyParts.push(rq);

    // Tapered D-pillars
    const dPillar = mapSolidQuadrantUv(
      MeshBuilder.CreateBox(`cv_dPillar_${s}`, { width: 0.11, height: 1.36, depth: 0.11 }, scene),
      "TL",
    );
    dPillar.position.set(s * (halfW - 0.055), floorY + 0.68, -halfL + 0.06);
    const dPos = dPillar.getVerticesData("position");
    if (dPos) {
      for (let i = 0; i < dPos.length; i += 3) {
        const yNorm = Math.max(0, Math.min(1, (dPos[i + 1]! + 0.68) / 1.36));
        dPos[i] = dPos[i]! - s * topInset * yNorm;
      }
      dPillar.setVerticesData("position", dPos);
      dPillar.createNormals(false);
    }
    bodyParts.push(dPillar);

    // Lower rocker sill accent stripe
    const sill = mapSolidQuadrantUv(
      MeshBuilder.CreateBox(`cv_sill_${s}`, { width: 0.09, height: 0.13, depth: L - 0.24 }, scene),
      "BR",
    );
    sill.position.set(s * (halfW - 0.045), floorY - 0.055, -0.02);
    bodyParts.push(sill);
  }

  const rearHeader = mapSolidQuadrantUv(
    MeshBuilder.CreateBox("cv_rearHeader", { width: W - topInset * 2, height: 0.09, depth: 0.13 }, scene),
    "BR",
  );
  rearHeader.position.set(0, roofY - 0.11, -halfL + 0.07);
  bodyParts.push(rearHeader);

  const bulkhead = mapSolidQuadrantUv(
    MeshBuilder.CreateBox("cv_bulkhead", { width: W - 0.14, height: 0.72, depth: 0.06 }, scene),
    "TL",
  );
  bulkhead.position.set(0, floorY + 0.36, 0.30);
  bodyParts.push(bulkhead);

  const bodyMesh = mergeSafely(bodyParts, "compactVan_body", scene);
  bodyMesh.material = liveryMat;
  bodyMesh.parent = root;

  // =========================================================================
  // Animated Cargo Doors (sliding doors w/ pull handles + 1-sided rear tailgate!)
  // =========================================================================
  const makeSlidingDoor = (
    name: string,
    spec: typeof COMPACT_VAN_SPEC.doors.curbside_right_sliding,
    sideSign: 1 | -1,
  ) => {
    const pivot = new TransformNode(`${name}_pivot`, scene);
    pivot.parent = root;
    pivot.position.set(
      spec.hingeOrTrackLocalOffset.x - sideSign * 0.025,
      floorY + 0.65,
      spec.hingeOrTrackLocalOffset.z,
    );
    const doorW = spec.clearWidthM + 0.08;
    const doorMesh = mapSolidQuadrantUv(
      MeshBuilder.CreateBox(name, { width: 0.055, height: 1.26, depth: doorW }, scene),
      "TL",
    );
    const dPos = doorMesh.getVerticesData("position");
    if (dPos) {
      for (let i = 0; i < dPos.length; i += 3) {
        const yNorm = Math.max(0, Math.min(1, (dPos[i + 1]! + 0.63) / 1.26));
        dPos[i] = dPos[i]! - sideSign * topInset * yNorm;
      }
      doorMesh.setVerticesData("position", dPos);
      doorMesh.createNormals(false);
    }
    doorMesh.material = liveryMat;
    doorMesh.parent = pivot;

    const stripe = mapSolidQuadrantUv(
      MeshBuilder.CreateBox(`${name}_stripe`, { width: 0.06, height: 0.22, depth: doorW }, scene),
      "BR",
    );
    stripe.position.set(0, -0.51, 0);
    stripe.material = liveryMat;
    stripe.parent = pivot;

    const handle = makeSolidVtxColor(
      MeshBuilder.CreateBox(`${name}_handle`, { width: 0.03, height: 0.16, depth: 0.045 }, scene),
      "#1E2429",
    );
    handle.position.set(sideSign * 0.036, -0.02, doorW * 0.34);
    handle.material = trimMat;
    handle.parent = pivot;

    return { pivot, doorMesh };
  };

  const rDoor = makeSlidingDoor("cv_rightSlidingDoor", COMPACT_VAN_SPEC.doors.curbside_right_sliding, 1);
  const lDoor = makeSlidingDoor("cv_leftSlidingDoor", COMPACT_VAN_SPEC.doors.street_left_sliding, -1);
  const rightSlidingDoorPivot = rDoor.pivot;
  const leftSlidingDoorPivot = lDoor.pivot;
  const rDoorSpec = COMPACT_VAN_SPEC.doors.curbside_right_sliding;
  const lDoorSpec = COMPACT_VAN_SPEC.doors.street_left_sliding;

  // 1-Sided Upward Rear Tailgate (ZERO exterior decal bleed inside!)
  const rearTailgatePivot = new TransformNode("cv_rearTailgatePivot", scene);
  rearTailgatePivot.parent = root;
  const tgSpec = COMPACT_VAN_SPEC.doors.rear_tailgate;
  rearTailgatePivot.position.set(
    tgSpec.hingeOrTrackLocalOffset.x,
    tgSpec.hingeOrTrackLocalOffset.y,
    tgSpec.hingeOrTrackLocalOffset.z,
  );
  const tgW = tgSpec.clearWidthM + 0.06;
  const tgH = tgSpec.clearHeightM;

  // Outer -Z skin: strictly 1-sided BL livery quad (backFaceCulling = true!)
  const tgOuterSkin = createOuterTailgateSkin("cv_rearTailgateOuter", tgW, tgH, scene);
  tgOuterSkin.position.set(0, -tgH * 0.5, -0.029);
  tgOuterSkin.material = liveryMat;
  tgOuterSkin.parent = rearTailgatePivot;

  // Inner stamped sheet-metal door panel + warm-grey trim card + structural ribs + twin gas struts
  const tgInnerParts: Mesh[] = [];
  const tgShell = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_tgInnerShell", { width: tgW, height: tgH, depth: 0.048 }, scene),
    "#C8CDD2",
  );
  tgShell.position.set(0, -tgH * 0.5, 0.0);
  tgInnerParts.push(tgShell);

  const tgTrimCard = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_tgTrimCard", { width: tgW - 0.14, height: tgH * 0.50, depth: 0.024 }, scene),
    "#7E8790",
  );
  tgTrimCard.position.set(0, -tgH * 0.71, 0.026);
  tgInnerParts.push(tgTrimCard);

  for (const rx of [-0.46, 0, 0.46] as const) {
    const rib = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_tgRib_${rx}`, { width: 0.065, height: tgH * 0.42, depth: 0.022 }, scene),
      "#9FA8B0",
    );
    rib.position.set(rx, -tgH * 0.71, 0.036);
    tgInnerParts.push(rib);
  }
  const tgPullStrap = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_tgPullStrap", { width: 0.18, height: 0.045, depth: 0.035 }, scene),
    "#20252A",
  );
  tgPullStrap.position.set(0.0, -tgH + 0.08, 0.04);
  tgInnerParts.push(tgPullStrap);

  // Twin gas struts (`氣壓頂桿`) mounted inside tailgate edges
  for (const s of [-1, 1] as const) {
    const strut = makeSolidVtxColor(
      MeshBuilder.CreateCylinder(`cv_tgStrut_${s}`, { diameter: 0.026, height: 0.62, tessellation: 8 }, scene),
      "#23282D",
    );
    strut.position.set(s * (tgW * 0.5 - 0.06), -0.32, 0.16);
    strut.rotation.x = 0.56;
    tgInnerParts.push(strut);
  }
  const tgInnerMerged = mergeSafely(tgInnerParts, "cv_rearTailgateInner", scene);
  tgInnerMerged.material = trimMat;
  tgInnerMerged.parent = rearTailgatePivot;

  // Rear tailgate tinted window + high-mount 3rd brake light (`第三煞車燈`)
  const rearWin = MeshBuilder.CreateBox("cv_rearWindow", { width: tgW - 0.24, height: 0.36, depth: 0.056 }, scene);
  rearWin.position.set(0, -0.26, -0.004);
  rearWin.material = glassMat;
  rearWin.parent = rearTailgatePivot;

  const thirdBrake = MeshBuilder.CreateBox("cv_thirdBrake", { width: 0.38, height: 0.055, depth: 0.04 }, scene);
  thirdBrake.position.set(0, -0.04, -0.036);
  thirdBrake.material = brakeMat;
  thirdBrake.parent = rearTailgatePivot;

  // =========================================================================
  // Trim / Bumpers / Wheel Arches / Mirrors / MOTC Reflective Tape / Cold Box
  // =========================================================================
  const trimParts: Mesh[] = [];
  const floor = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_floor", { width: W - 0.14, height: 0.08, depth: L - 0.12 }, scene),
    "#2A3036",
  );
  floor.position.set(0, floorY - 0.02, 0);
  trimParts.push(floor);

  const frontBumper = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_frontBumper", { width: W + 0.03, height: 0.24, depth: 0.22 }, scene),
    "#22282D",
  );
  frontBumper.position.set(0, 0.37, halfL - 0.04);
  trimParts.push(frontBumper);

  const rearBumper = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_rearBumper", { width: W + 0.03, height: 0.22, depth: 0.20 }, scene),
    "#22282D",
  );
  rearBumper.position.set(0, 0.38, -halfL + 0.03);
  trimParts.push(rearBumper);

  // Rubber dock bumper blocks flanking rear bumper
  for (const s of [-1, 1] as const) {
    const dock = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_dockBump_${s}`, { width: 0.12, height: 0.16, depth: 0.08 }, scene),
      "#15181C",
    );
    dock.position.set(s * 0.62, 0.38, -halfL - 0.06);
    trimParts.push(dock);
  }

  // MOTC-mandated red/white reflective perimeter tape (`反光標識`) on lower rear & sides
  for (let i = 0; i < 6; i++) {
    const hex = i % 2 === 0 ? "#D92A2A" : "#F5F7FA";
    const segR = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_motcR_${i}`, { width: 0.22, height: 0.045, depth: 0.025 }, scene),
      hex,
    );
    segR.position.set(-0.55 + i * 0.22, 0.49, -halfL - 0.022);
    trimParts.push(segR);
  }
  for (const s of [-1, 1] as const) {
    for (let i = 0; i < 8; i++) {
      const hex = i % 2 === 0 ? "#D92A2A" : "#F5F7FA";
      const segS = makeSolidVtxColor(
        MeshBuilder.CreateBox(`cv_motcS_${s}_${i}`, { width: 0.02, height: 0.042, depth: 0.24 }, scene),
        hex,
      );
      segS.position.set(s * (halfW - 0.002), 0.49, -1.78 + i * 0.24);
      trimParts.push(segS);
    }
  }

  // Recessed dark wheel-arch liners (`輪拱內襯`) tucked cleanly INBOARD of tires so 14" rims shine!
  for (const s of [-1, 1] as const) {
    for (const wz of [halfWb, -halfWb] as const) {
      const liner = makeSolidVtxColor(
        MeshBuilder.CreateCylinder(`cv_archLiner_${s}_${wz}`, { diameter: tireR * 2 + 0.14, height: 0.22, tessellation: 16 }, scene),
        "#14181B",
      );
      liner.rotation.z = Math.PI / 2;
      liner.position.set(s * (halfTrack - 0.16), tireR + 0.04, wz);
      trimParts.push(liner);
    }
  }

  const grille = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_grille", { width: 1.06, height: 0.20, depth: 0.06 }, scene),
    "#181D21",
  );
  grille.position.set(0, 0.63, halfL + 0.005);
  trimParts.push(grille);

  // Sculpted side mirrors (twin brackets + chamfered fairing) + rounded curb under-mirror
  for (const s of [-1, 1] as const) {
    const arm = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_mArm_${s}`, { width: 0.14, height: 0.04, depth: 0.045 }, scene),
      "#1C2125",
    );
    arm.position.set(s * (halfW + 0.06), 1.30, 1.32);
    trimParts.push(arm);
    const housing = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_mHsg_${s}`, { width: 0.11, height: 0.24, depth: 0.08 }, scene),
      "#1C2125",
    );
    housing.position.set(s * (halfW + 0.13), 1.31, 1.29);
    housing.rotation.y = s * -0.14;
    trimParts.push(housing);

    // Cab door pull handle + B-pillar blackout trim
    const cabHandle = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_cabHandle_${s}`, { width: 0.03, height: 0.05, depth: 0.14 }, scene),
      "#181D21",
    );
    cabHandle.position.set(s * (halfW + 0.006), 1.06, 0.62);
    trimParts.push(cabHandle);

    const bBlackout = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_bBlackout_${s}`, { width: 0.025, height: 0.56, depth: 0.11 }, scene),
      "#181D21",
    );
    bBlackout.position.set(s * (halfW - 0.038), 1.44, 0.36);
    bBlackout.rotation.z = s * 0.06;
    trimParts.push(bBlackout);

    // Dark tail-light cluster bezel housing
    const tlBezel = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_tlBezel_${s}`, { width: 0.18, height: 0.54, depth: 0.045 }, scene),
      "#1C2126",
    );
    tlBezel.position.set(s * 0.72, 0.94, -halfL - 0.005);
    trimParts.push(tlBezel);
  }

  const cm = COMPACT_VAN_SPEC.rightCurbMirror.mountLocalOffset;
  const curbMirrorStalk = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_curbMirrorStalk", { width: 0.035, height: 0.18, depth: 0.035 }, scene),
    "#22272B",
  );
  curbMirrorStalk.position.set(cm.x - 0.02, cm.y - 0.08, cm.z);
  trimParts.push(curbMirrorStalk);
  const curbMirrorDisc = makeSolidVtxColor(
    MeshBuilder.CreateCylinder("cv_curbMirrorDisc", { diameter: 0.19, height: 0.055, tessellation: 14 }, scene),
    "#2B3136",
  );
  curbMirrorDisc.rotation.x = Math.PI * 0.35;
  curbMirrorDisc.rotation.z = -0.35;
  curbMirrorDisc.position.set(cm.x, cm.y, cm.z);
  trimParts.push(curbMirrorDisc);

  const coldBoxBody = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_coldBoxBody", { width: 0.56, height: 0.58, depth: 0.88 }, scene),
    "#D7EEF2",
  );
  coldBoxBody.position.set(-0.46, floorY + 0.32, -0.18);
  trimParts.push(coldBoxBody);

  const trimMesh = mergeSafely(trimParts, "compactVan_trim", scene);
  trimMesh.material = trimMat;
  trimMesh.parent = root;

  const coldBoxLidPivot = new TransformNode("cv_coldBoxLidPivot", scene);
  coldBoxLidPivot.parent = root;
  coldBoxLidPivot.position.set(-0.74, floorY + 0.61, -0.18);
  const coldBoxLid = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_coldBoxLid", { width: 0.58, height: 0.06, depth: 0.90 }, scene),
    "#1C7C91",
  );
  coldBoxLid.position.set(0.28, 0.03, 0);
  coldBoxLid.material = trimMat;
  coldBoxLid.parent = coldBoxLidPivot;

  // Real Wheeled Folding Hand Trolley (4 casters, tubular rails, rubber grip, ribbed deck!)
  const trolleyRoot = new TransformNode("cv_trolleyRoot", scene);
  trolleyRoot.parent = root;
  trolleyRoot.position.set(0.32, floorY + 0.05, -1.65);
  const trParts: Mesh[] = [];
  const trDeck = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_trDeck", { width: 0.46, height: 0.045, depth: 0.72 }, scene),
    "#2E71B0",
  );
  trDeck.position.set(0, 0.11, 0);
  trParts.push(trDeck);
  for (const sx of [-0.19, 0.19] as const) {
    const rail = makeSolidVtxColor(
      MeshBuilder.CreateCylinder(`cv_trRail_${sx}`, { diameter: 0.032, height: 0.78, tessellation: 8 }, scene),
      "#94A3B8",
    );
    rail.position.set(sx, 0.50, -0.33);
    trParts.push(rail);
    for (const sz of [-0.26, 0.26] as const) {
      const cw = makeSolidVtxColor(
        MeshBuilder.CreateCylinder(`cv_trWheel_${sx}_${sz}`, { diameter: 0.095, height: 0.036, tessellation: 10 }, scene),
        "#202428",
      );
      cw.rotation.z = Math.PI / 2;
      cw.position.set(sx, 0.048, sz);
      trParts.push(cw);
    }
  }
  const trGrip = makeSolidVtxColor(
    MeshBuilder.CreateCylinder("cv_trGrip", { diameter: 0.038, height: 0.42, tessellation: 8 }, scene),
    "#1A1F24",
  );
  trGrip.rotation.z = Math.PI / 2;
  trGrip.position.set(0, 0.89, -0.33);
  trParts.push(trGrip);
  const trMerged = mergeSafely(trParts, "compactVan_trolley", scene);
  trMerged.material = trimMat;
  trMerged.parent = trolleyRoot;

  // =========================================================================
  // Translucent Fresnel Windshield & Cab Windows
  // =========================================================================
  const glassParts: Mesh[] = [];
  const windshield = MeshBuilder.CreateBox("cv_windshield", { width: W - 0.18, height: 0.72, depth: 0.035 }, scene);
  windshield.position.set(0, 1.46, halfL - 0.73);
  windshield.rotation.x = -0.55;
  glassParts.push(windshield);
  for (const s of [-1, 1] as const) {
    const sideWin = MeshBuilder.CreateBox(`cv_sideWin_${s}`, { width: 0.03, height: 0.54, depth: 0.88 }, scene);
    sideWin.position.set(s * (halfW - 0.055), 1.44, 0.88);
    sideWin.rotation.z = s * 0.06;
    glassParts.push(sideWin);
  }
  const glassMesh = mergeSafely(glassParts, "compactVan_glass", scene);
  glassMesh.material = glassMat;
  glassMesh.parent = root;

  // =========================================================================
  // Lamps (Headlights, Layered Tail-Light Clusters, Amber Blinkers)
  // =========================================================================
  const hlParts: Mesh[] = [];
  for (const s of [-1, 1] as const) {
    const hl = MeshBuilder.CreateBox(`cv_hl_${s}`, { width: 0.28, height: 0.14, depth: 0.055 }, scene);
    hl.position.set(s * 0.62, 0.70, halfL + 0.01);
    hlParts.push(hl);
    // Reverse lamp strip inside rear bezel
    const rev = MeshBuilder.CreateBox(`cv_rev_${s}`, { width: 0.14, height: 0.065, depth: 0.055 }, scene);
    rev.position.set(s * 0.72, 0.99, -halfL - 0.012);
    hlParts.push(rev);
  }
  const hlMesh = mergeSafely(hlParts, "compactVan_headlights", scene);
  hlMesh.material = lampMat;
  hlMesh.parent = root;

  const tlParts: Mesh[] = [];
  for (const s of [-1, 1] as const) {
    const tl = MeshBuilder.CreateBox(`cv_tl_${s}`, { width: 0.15, height: 0.26, depth: 0.058 }, scene);
    tl.position.set(s * 0.72, 0.82, -halfL - 0.014);
    tlParts.push(tl);
  }
  const tlMesh = mergeSafely(tlParts, "compactVan_taillights", scene);
  tlMesh.material = brakeMat;
  tlMesh.parent = root;

  const blinkParts: Mesh[] = [];
  for (const s of [-1, 1] as const) {
    const blF = MeshBuilder.CreateBox(`cv_blF_${s}`, { width: 0.11, height: 0.12, depth: 0.062 }, scene);
    blF.position.set(s * 0.75, 0.68, halfL + 0.012);
    blinkParts.push(blF);
    const blR = MeshBuilder.CreateBox(`cv_blR_${s}`, { width: 0.15, height: 0.13, depth: 0.06 }, scene);
    blR.position.set(s * 0.72, 1.12, -halfL - 0.014);
    blinkParts.push(blR);
  }
  const blinkMesh = mergeSafely(blinkParts, "compactVan_blinkers", scene);
  blinkMesh.material = blinkMat;
  blinkMesh.parent = root;

  // =========================================================================
  // Dark LHD Cab Interior Shell (seats, headrests, dash, instrument cluster)
  // =========================================================================
  const cabInteriorRoot = new TransformNode("cv_cabInterior", scene);
  cabInteriorRoot.parent = root;
  const intParts: Mesh[] = [];
  const dash = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_dash", { width: W - 0.18, height: 0.34, depth: 0.42 }, scene),
    "#20262C",
  );
  dash.position.set(0, 1.04, 1.24);
  intParts.push(dash);
  for (const sx of [-0.38, 0.38] as const) {
    const seatBase = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_seatB_${sx}`, { width: 0.44, height: 0.14, depth: 0.46 }, scene),
      "#303840",
    );
    seatBase.position.set(sx, 0.78, 0.66);
    intParts.push(seatBase);
    const seatBack = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_seatBack_${sx}`, { width: 0.42, height: 0.54, depth: 0.12 }, scene),
      "#303840",
    );
    seatBack.position.set(sx, 1.09, 0.44);
    seatBack.rotation.x = -0.16;
    intParts.push(seatBack);
    const headrest = makeSolidVtxColor(
      MeshBuilder.CreateBox(`cv_headrest_${sx}`, { width: 0.22, height: 0.18, depth: 0.09 }, scene),
      "#242B31",
    );
    headrest.position.set(sx, 1.44, 0.39);
    intParts.push(headrest);
  }
  const cluster = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_cluster", { width: 0.34, height: 0.12, depth: 0.04 }, scene),
    "#1B4555",
  );
  cluster.position.set(-0.38, 1.20, 1.16);
  intParts.push(cluster);
  const intMesh = mergeSafely(intParts, "compactVan_interior", scene);
  intMesh.material = trimMat;
  intMesh.parent = cabInteriorRoot;

  const steeringWheelPivot = new TransformNode("cv_steeringWheelPivot", scene);
  steeringWheelPivot.parent = cabInteriorRoot;
  steeringWheelPivot.position.set(-0.38, 1.15, 0.98);
  steeringWheelPivot.rotation.x = -0.58;
  const wheelRim = makeSolidVtxColor(
    MeshBuilder.CreateTorus("cv_wheelRim", { diameter: 0.34, thickness: 0.036, tessellation: 18 }, scene),
    "#181C20",
  );
  wheelRim.rotation.x = Math.PI / 2;
  wheelRim.material = trimMat;
  wheelRim.parent = steeringWheelPivot;

  const wiperLeftPivot = new TransformNode("cv_wiperL", scene);
  wiperLeftPivot.parent = root;
  wiperLeftPivot.position.set(-0.42, 1.14, halfL - 0.65);
  const wlBlade = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_wlBlade", { width: 0.46, height: 0.024, depth: 0.024 }, scene),
    "#111418",
  );
  wlBlade.position.set(0.22, 0.02, 0);
  wlBlade.material = trimMat;
  wlBlade.parent = wiperLeftPivot;

  const wiperRightPivot = new TransformNode("cv_wiperR", scene);
  wiperRightPivot.parent = root;
  wiperRightPivot.position.set(0.18, 1.14, halfL - 0.65);
  const wrBlade = makeSolidVtxColor(
    MeshBuilder.CreateBox("cv_wrBlade", { width: 0.46, height: 0.024, depth: 0.024 }, scene),
    "#111418",
  );
  wrBlade.position.set(0.22, 0.02, 0);
  wrBlade.material = trimMat;
  wrBlade.parent = wiperRightPivot;

  // =========================================================================
  // 4 Instanced 14" 3D Steel Rims (`鐵圈`) + Rounded Tire Sidewalls (flush y = 0.000!)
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

  const tireTread = makeSolidVtxColor(
    MeshBuilder.CreateCylinder("cv_tireTread", { diameter: tireR * 2, height: 0.195, tessellation: 20 }, scene),
    "#1B1F23",
  );
  tireTread.rotation.z = Math.PI / 2;
  tireTread.bakeCurrentTransformIntoVertices();

  // Rounded tire shoulder torus profiles on both sides
  const tireShoulderL = makeSolidVtxColor(
    MeshBuilder.CreateTorus("cv_tShL", { diameter: tireR * 1.62, thickness: 0.095, tessellation: 20 }, scene),
    "#23282D",
  );
  tireShoulderL.rotation.z = Math.PI / 2;
  tireShoulderL.position.x = -0.068;
  tireShoulderL.bakeCurrentTransformIntoVertices();
  const tireShoulderR = makeSolidVtxColor(
    MeshBuilder.CreateTorus("cv_tShR", { diameter: tireR * 1.62, thickness: 0.095, tessellation: 20 }, scene),
    "#23282D",
  );
  tireShoulderR.rotation.z = Math.PI / 2;
  tireShoulderR.position.x = 0.068;
  tireShoulderR.bakeCurrentTransformIntoVertices();

  // 14" bright silver stamped-steel rim (`鐵圈`) + lug-nut hub center (proud of tire tread!)
  const steelRim = makeSolidVtxColor(
    MeshBuilder.CreateCylinder("cv_steelRim", { diameter: 0.37, height: 0.228, tessellation: 16 }, scene),
    "#F1F5F9",
  );
  steelRim.rotation.z = Math.PI / 2;
  steelRim.bakeCurrentTransformIntoVertices();

  const rimDish = makeSolidVtxColor(
    MeshBuilder.CreateCylinder("cv_rimDish", { diameter: 0.23, height: 0.240, tessellation: 12 }, scene),
    "#CBD5E1",
  );
  rimDish.rotation.z = Math.PI / 2;
  rimDish.bakeCurrentTransformIntoVertices();

  const hubCap = makeSolidVtxColor(
    MeshBuilder.CreateCylinder("cv_hubCap", { diameter: 0.10, height: 0.252, tessellation: 10 }, scene),
    "#475569",
  );
  hubCap.rotation.z = Math.PI / 2;
  hubCap.bakeCurrentTransformIntoVertices();

  const wheelTemplate = mergeSafely(
    [tireTread, tireShoulderL, tireShoulderR, steelRim, rimDish, hubCap],
    "compactVan_wheelTemplate",
    scene,
  );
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
  // Shared Soft-Alpha Contact AO Decal Quad (+0 new mats, +1 draw!)
  // =========================================================================
  const aoQuad = MeshBuilder.CreateGround("contactShadow_compactVan", { width: 1, height: 1 }, scene);
  aoQuad.material = getContactBlobMaterial(scene);
  aoQuad.parent = root;
  aoQuad.position.y = 0.014;
  aoQuad.isPickable = false;
  aoQuad.receiveShadows = false;
  aoQuad.metadata = { contactAoKind: "oriented-softbox", fadeUnderShadow: true, patchCount: 5 };
  const aoBuf = new Float32Array(5 * 16);
  const aoPatches: readonly [number, number, number, number][] = [
    [-halfTrack, halfWb, 0.48, 0.88],
    [halfTrack, halfWb, 0.48, 0.88],
    [-halfTrack, -halfWb, 0.48, 0.88],
    [halfTrack, -halfWb, 0.48, 0.88],
    [0, -0.05, W + 0.22, L + 0.16],
  ];
  aoPatches.forEach(([x, z, w, l], idx) => {
    const mat = Matrix.Scaling(w, 1, l);
    mat.setTranslationFromFloats(x, 0, z);
    mat.copyToArray(aoBuf, idx * 16);
  });
  aoQuad.thinInstanceSetBuffer("matrix", aoBuf, 16, false);
  aoQuad.thinInstanceCount = 5;

  // =========================================================================
  // 24-Slot LIFO Cargo Bay Thin-Instanced Cartons
  // =========================================================================
  const MAX_CARGO_SLOTS = 30;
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

    const cHex = p.tempTier === "frozen" ? "#78C2E4" : p.tempTier === "chilled" ? "#B8DEC4" : "#C89B64";
    const c = Color3.FromHexString(cHex);
    cartonColorBuf[idx * 4 + 0] = c.r;
    cartonColorBuf[idx * 4 + 1] = c.g;
    cartonColorBuf[idx * 4 + 2] = c.b;
    cartonColorBuf[idx * 4 + 3] = 1;
  };

  const shadowCasters: AbstractMesh[] = [bodyMesh, rDoor.doorMesh, lDoor.doorMesh, tgInnerMerged, trimMesh];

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
      const rOpen = bay.doors.curbside_right_sliding.openRatio01;
      rightSlidingDoorPivot.position.set(
        rDoorSpec.hingeOrTrackLocalOffset.x - 0.025 + Math.min(1, rOpen * 4) * 0.075,
        floorY + 0.65,
        rDoorSpec.hingeOrTrackLocalOffset.z - rOpen * 0.72,
      );
      const lOpen = bay.doors.street_left_sliding.openRatio01;
      leftSlidingDoorPivot.position.set(
        lDoorSpec.hingeOrTrackLocalOffset.x + 0.025 - Math.min(1, lOpen * 4) * 0.075,
        floorY + 0.65,
        lDoorSpec.hingeOrTrackLocalOffset.z - lOpen * 0.72,
      );
      const tgOpen = bay.doors.rear_tailgate.openRatio01;
      rearTailgatePivot.rotation.x = tgOpen * 1.78;
      coldBoxLidPivot.rotation.z = bay.coldBox.lidOpen ? 1.45 : 0;

      const trProg = bay.trolley.transitionProgress01;
      trolleyRoot.position.set(0.32, floorY * (1 - trProg) + 0.0, -1.65 - trProg * 1.15);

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
        opts.lightsOn ? 1.0 : 0.40,
        opts.lightsOn ? 0.96 : 0.36,
        opts.lightsOn ? 0.80 : 0.28,
      );
      brakeMat.emissiveColor.set(
        opts.braking ? 1.0 : opts.lightsOn ? 0.92 : 0.32,
        opts.lightsOn ? 0.06 : 0.04,
        opts.lightsOn ? 0.06 : 0.04,
      );
      const blinkOn = opts.leftBlink || opts.rightBlink;
      blinkMat.emissiveColor.set(
        blinkOn ? 1.0 : 0.14,
        blinkOn ? 0.55 : 0.08,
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
