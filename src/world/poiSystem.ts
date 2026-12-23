/**
 * Phase-6/7 Points of Interest layer:
 *  - Night markets on paved perpendicular side streets (17:30–23:30 lively: warm
 *    lanterns, emissive vendor signs, additive radial ground-glow pools, patrons)
 *  - Rest areas (service points)
 *  - Toll gantries
 *  - Police checkpoints with rebuilt sloped-windshield ~250-tri sedans,
 *    DynamicTexture `警察 POLICE` / `紅斑馬` door livery & alternating lightbars
 *  - Speed-camera gantries + 警52 yellow-diamond advance warning signs (200–250 m
 *    upstream) + one 台11線 average-speed `區間測速` zone
 *  - Fuel-station LED price totems (`超級柴油 NT$ XX.X/L`, SignAtlas DynamicTexture)
 *
 * Geometry is batched into a handful of merged meshes (solid vertex-colour,
 * emissive vertex-colour, SignAtlas DynamicTexture plane batch, additive glow
 * batch, lightbar halves) to stay inside the <350 draws / <90 materials budget.
 */
import { Scene, Mesh, MeshBuilder, Vector3, VertexData, VertexBuffer, Color3, StandardMaterial, TransformNode, Quaternion, DynamicTexture, Texture } from "@babylonjs/core";
import type { AssetManager } from "../engine/assetManager";
import type { EastTaiwanMapData } from "./eastTaiwanMap";
import type { TerrainField } from "./terrainField";
import { bakeHexToVertex } from "../engine/meshOptimizer";
import { MaterialRegistry } from "../engine/materialRegistry";
import { SignAtlas } from "../engine/signAtlas";
import { getTunnelLightMaterial, getTunnelLightPoolMaterial } from "./roadMeshBuilder";
import { USE_PBR } from "../quality";
import { stationFuelPriceNTperLitre } from "../career/phase6";
import { computeNightMarketFrontage } from "./phase9Specs";
import { P11_WARNING_SIGN, computeAverageSpeedTrussMembers } from "./phase11Specs";
import { getPhase8AtlasMaterial } from "../engine/phase8Atlas";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface PoiPointDef {
  id: string;
  labelZh: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radiusM: number;
}

export interface NightMarketPad {
  cx: number; cz: number;
  outX: number; outZ: number;
  tanX: number; tanZ: number;
  length: number; width: number;
}

export interface NightMarketDef extends PoiPointDef {
  open: boolean;
  pad: NightMarketPad;
}

export interface TollDef extends PoiPointDef {
  feeNT: number;
}

export interface CheckpointDef extends PoiPointDef {
  limitKmh: number;
  /** Local police jurisdiction shown on Taiwanese citation slips. */
  jurisdictionZh: string;
}

export interface SpeedWarningDef {
  cameraId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  limitKmh: number;
  distanceM: number;
}

export interface AvgSpeedZoneDef {
  id: string;
  labelZh: string;
  edgeId: string;
  entryS: number;
  exitS: number;
  limitKmh: number;
  entryX: number; entryY: number; entryZ: number;
  exitX: number; exitY: number; exitZ: number;
  direction: 1 | -1;
}

export interface PoiStateSnapshot {
  nightMarketOpen: boolean;
  clockHours: number;
  lanternCount: number;
  glowPoolCount: number;
  patronCount: number;
  vendorSignCount: number;
  speedWarningCount: number;
  avgSpeedZoneCount: number;
  policeCarTriCount: number;
  policeLivery: string[];
  fuelTotemCount: number;
  /** Phase-8: galvanized metal backing plates merged behind every sign / gantry. */
  signBackCount: number;
  /** Phase-8: double-sided 區間測速 gantry faces (entry front/reverse + exit front/reverse). */
  avgGantrySignCount: number;
  /** Phase-9 roadside cab-view night market frontage diagnostics. */
  nightMarketStalls: number;
  nightMarketArches: number;
  nightMarketFrontageCount: number;
  nightMarketPatronCards: number;
  nightMarketScooters: number;
  nightMarketGlowOnRoad: boolean;
  nightMarketPlazaDepthM: number;
  nightMarketTables: number;
  nightMarketVendorCards: number;
  /** WP16.1b: open-slat pergola canopy roof sections over the night-market plaza. */
  nightMarketCanopySections: number;
  speedWarningSignSizeM: number;
  speedWarningPoleHeightM: number;
  avgGantryTrussCount: number;
  avgGantryTrussMembers: number;
  avgGantryTrussSpanM: number;
  avgWarningSigns: number;
  /** Phase 14 WP14.1: low-poly faceted crowd & Dongdamen arcade corridor. */
  nightMarketArcadeModules: number;
  nightMarketArcadeLightboxes: number;
  nightMarketArcadeLanterns: number;
  lowPolyHumanCount: number;
  lowPolyHumanTrianglesPerFigure: number;
  lowPolyHumanBoxCount: number;
  lowPolyHumanPoseCount: number;
  crowdTriangleCount: number;
  crowdMaterialName: string;
}

export interface PoiSystem {
  restAreas: PoiPointDef[];
  tolls: TollDef[];
  checkpoints: CheckpointDef[];
  nightMarkets: NightMarketDef[];
  /** Phase-9 parked scooter cluster poses along night market curbs (fed to GLB ThinInstance pool). */
  nightMarketScooters: { x: number; y: number; z: number; yaw: number }[];
  speedWarnings: SpeedWarningDef[];
  avgSpeedZones: AvgSpeedZoneDef[];
  /** Flash the patrol-car lightbars (called by SimSession during a pull-over). */
  setPoliceAlert(on: boolean): void;
  setClockHours(hours: number): void;
  getState(): PoiStateSnapshot;
  update(timeSec: number): void;
  /** Phase 8: async load of the beveled 1.5k-2.5k-tri police cruiser GLB at every checkpoint. */
  loadPoliceCruiser(assetManager: AssetManager): Promise<void>;
  dispose(): void;
}

interface Samp { x: number; y: number; z: number; yaw: number; tx: number; tz: number; lx: number; lz: number; rx: number; rz: number }

function roadside(map: EastTaiwanMapData, edgeId: string, s: number, sideSign: 1 | -1, offsetM: number): Samp & { ox: number; oz: number } {
  const edge = map.graph.getEdge(edgeId)!;
  const samp = map.graph.sampleEdgeAtS(edge, s);
  const ox = sideSign === 1 ? samp.lx : samp.rx;
  const oz = sideSign === 1 ? samp.lz : samp.rz;
  return { ...samp, ox, oz };
}

/** Plane front normal (-Z local) pointing toward world normal (nx, nz). */
function yawForNormal(nx: number, nz: number): number {
  return Math.atan2(-nx, -nz);
}

/** Custom diamond-shaped plate mesh with full [0,1] UV mapping (for Taiwan yellow diamond signs). */
function createDiamondPlate(scene: Scene, name: string, size: number): Mesh {
  const h = size * 0.5;
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  // Diamond in local XY plane, front normal -Z (matching Babylon plane)
  const positions = [
    0, h, 0,     // top
    h, 0, 0,     // right
    0, -h, 0,    // bottom
    -h, 0, 0,    // left
  ];
  // Match Babylon CreatePlane UV orientation (top v=1, bottom v=0) so DynamicTexture
  // signs read upright rather than upside-down.
  const uvs = [
    0.5, 1.0,
    1.0, 0.5,
    0.5, 0.0,
    0.0, 0.5,
  ];
  const normals = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];
  const indices = [0, 2, 1, 0, 3, 2];
  // Reverse winding if needed for LH front faces; material backFaceCulling is on, so match CreatePlane winding
  vd.positions = positions;
  vd.uvs = uvs;
  vd.normals = normals;
  // Match CreatePlane winding so the diamond's -Z front face is visible to oncoming traffic
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  return mesh;
}

/** Phase 9: alpha-cutout illustrated night-market patron billboard atlas (2x2 poses, 1 material). */
function getNightMarketPatronMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("nightMarketPatronCardMat", () => {
    const S = 512;
    const tex = new DynamicTexture("nightMarketPatronAtlasTex", { width: S, height: S }, scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, S, S);
    const r = mulberry32(90517);
    const shirts = ["#c9573c", "#3f7f92", "#d7a63e", "#5c8a52", "#8f5fa8", "#d9d2c2"];
    const pants = ["#2f3d4a", "#3b3b42", "#4a4038", "#27343b"];
    // 2x2 cells: 4 distinct illustrated walking/standing patrons (never blocky cube-men).
    for (let cell = 0; cell < 4; cell++) {
      const ox = (cell % 2) * 256;
      const oy = Math.floor(cell / 2) * 256;
      const cx = ox + 128;
      const baseY = oy + 246;
      const shirt = shirts[(cell * 2 + 1) % shirts.length];
      const pantsCol = pants[cell % pants.length];
      // Soft contact shadow
      ctx.fillStyle = "rgba(12,10,8,0.35)";
      ctx.beginPath(); ctx.ellipse(cx, baseY - 4, 46, 12, 0, 0, Math.PI * 2); ctx.fill();
      // Legs / shoes
      ctx.fillStyle = pantsCol;
      ctx.beginPath();
      ctx.moveTo(cx - 23, baseY - 96); ctx.lineTo(cx - 6, baseY - 96);
      ctx.lineTo(cx - 9, baseY - 12); ctx.lineTo(cx - 26, baseY - 12);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + 4, baseY - 96); ctx.lineTo(cx + 21, baseY - 96);
      ctx.lineTo(cx + 27, baseY - 12); ctx.lineTo(cx + 10, baseY - 12);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#25282c";
      ctx.beginPath(); ctx.ellipse(cx - 20, baseY - 8, 17, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + 22, baseY - 8, 17, 8, 0, 0, Math.PI * 2); ctx.fill();
      // Torso / shirt with sleeve highlights
      ctx.fillStyle = shirt;
      ctx.beginPath();
      ctx.moveTo(cx - 34, baseY - 186);
      ctx.quadraticCurveTo(cx, baseY - 205, cx + 34, baseY - 186);
      ctx.lineTo(cx + 29, baseY - 92);
      ctx.lineTo(cx - 29, baseY - 92);
      ctx.closePath(); ctx.fill();
      // Arms
      ctx.fillStyle = shirt;
      ctx.beginPath();
      ctx.moveTo(cx - 33, baseY - 178); ctx.lineTo(cx - 50, baseY - 118);
      ctx.lineTo(cx - 37, baseY - 110); ctx.lineTo(cx - 24, baseY - 160);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + 33, baseY - 178); ctx.lineTo(cx + 50, baseY - 122);
      ctx.lineTo(cx + 37, baseY - 112); ctx.lineTo(cx + 24, baseY - 160);
      ctx.closePath(); ctx.fill();
      // Hands
      ctx.fillStyle = "#e2b48f";
      ctx.beginPath(); ctx.arc(cx - 45, baseY - 112, 9, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 45, baseY - 116, 9, 0, Math.PI * 2); ctx.fill();
      // Shopping bag / skewer in hand for some cells
      if (cell % 2 === 0) {
        ctx.fillStyle = cell === 0 ? "#f1e4c6" : "#d95a42";
        ctx.fillRect(cx + 42, baseY - 96, 26, 36);
        ctx.strokeStyle = "#7a5a3a"; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(cx + 55, baseY - 96, 9, Math.PI, 0); ctx.stroke();
      } else {
        ctx.strokeStyle = "#d9c39c"; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(cx - 45, baseY - 112); ctx.lineTo(cx - 48, baseY - 160); ctx.stroke();
        ctx.fillStyle = "#9a5a2e"; ctx.beginPath(); ctx.arc(cx - 48, baseY - 164, 8, 0, Math.PI * 2); ctx.fill();
      }
      // Neck + head + hair
      ctx.fillStyle = "#ddb08b";
      ctx.fillRect(cx - 9, baseY - 206, 18, 20);
      ctx.beginPath(); ctx.ellipse(cx, baseY - 222, 22, 25, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = cell % 3 === 0 ? "#2b2320" : "#3a2a22";
      ctx.beginPath(); ctx.arc(cx, baseY - 230, 23, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
      if (cell === 2) {
        // Sun hat
        ctx.fillStyle = "#e8d6a8";
        ctx.beginPath(); ctx.ellipse(cx, baseY - 242, 34, 9, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx, baseY - 246, 20, Math.PI, 0); ctx.fill();
      }
      // Subtle warm rim-light outline
      ctx.strokeStyle = "rgba(255,228,178,0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx - 33, baseY - 184); ctx.lineTo(cx - 29, baseY - 92); ctx.stroke();
    }
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 4;
    tex.update();

    const mat = new StandardMaterial("nightMarketPatronCardMat", scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.alphaCutOff = 0.42;
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.52, 0.44, 0.34);
    mat.diffuseColor = new Color3(1, 1, 1);
    mat.specularColor = new Color3(0.02, 0.02, 0.02);
    mat.backFaceCulling = false;
    mat.maxSimultaneousLights = 4;
    return mat;
  });
}

/** Phase 14 WP14.1: faceted low-poly human silhouette material (replaces alpha-cutout cards).
 *  Keeps backFaceCulling=false + alphaCutOff semantics for the Phase 9 verification contract. */
function getLowPolyHumanMaterial(scene: Scene): StandardMaterial {
  return MaterialRegistry.forScene(scene).getOrCreate("lowPolyHumanSilhouetteMat", () => {
    const tex = new DynamicTexture("lowPolyHumanWhiteTex", { width: 4, height: 4 }, scene, true);
    const c = tex.getContext() as CanvasRenderingContext2D;
    c.fillStyle = "rgba(255,255,255,1)";
    c.fillRect(0, 0, 4, 4);
    tex.hasAlpha = true;
    tex.update();
    const m = new StandardMaterial("lowPolyHumanSilhouetteMat", scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.alphaCutOff = 0.3;
    m.diffuseColor = new Color3(1, 1, 1);
    m.specularColor = new Color3(0.08, 0.08, 0.08);
    m.emissiveColor = new Color3(0.11, 0.095, 0.08);
    m.backFaceCulling = false;
    m.maxSimultaneousLights = 4;
    return m;
  });
}

export const LOW_POLY_HUMAN_BOXES = 15;
export const LOW_POLY_HUMAN_TRIS = LOW_POLY_HUMAN_BOXES * 12;

/**
 * Push one clean 180-tri faceted low-poly human (15 boxes x 12 tris) in pose 0..3.
 * Poses: 0 stand, 1 walk/stroll, 2 browse/point, 3 sit-eat/lean.
 */
function pushLowPolyHuman(
  crowdParts: Mesh[],
  scene: Scene,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pose: number,
  seed: number,
  isVendor = false,
): void {
  const S = 0.88;
  const skins = ["#d9a77f", "#c9976d", "#e2b590", "#b98560"];
  const shirts = isVendor ? ["#e7d9bd", "#d7c6a8", "#cf5d43", "#3d7a8c"] : ["#c9573c", "#3f7f92", "#d7a63e", "#5c8a52", "#8f5fa8", "#d9d2c2", "#2f6f9c"];
  const pants = ["#2f3d4a", "#3b3b42", "#4a4038", "#27343b", "#4b5a66"];
  const hairs = ["#2b2320", "#3a2a22", "#1e2226", "#574537"];
  const skin = skins[seed % skins.length];
  const shirt = shirts[(seed * 3 + 1) % shirts.length];
  const pant = pants[(seed * 5 + 2) % pants.length];
  const hair = hairs[(seed * 7 + (pose % 2)) % hairs.length];
  const bagHex = isVendor ? "#e8e2d0" : (seed % 3 === 0 ? "#f1e4c6" : seed % 3 === 1 ? "#d95a42" : "#3a6a8a");

  const fX = Math.sin(yaw), fZ = Math.cos(yaw);
  const rX = Math.cos(yaw), rZ = -Math.sin(yaw);
  const addBox = (w: number, h: number, d: number, lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, hex: string) => {
    const m = MeshBuilder.CreateBox("nmHumanPart", { width: w * S, height: h * S, depth: d * S }, scene);
    m.position.set(x + lx * rX + lz * fX, y + ly, z + lx * rZ + lz * fZ);
    m.rotation.set(rx, yaw + ry, rz);
    bakeHexToVertex(m, hex, scene);
    m.isPickable = false;
    m.receiveShadows = false;
    crowdParts.push(m);
  };
  // Joint kinematics helpers (positive rx swings the hanging limb backward -Z; negative swings forward +Z).
  const limbEnd = (jy: number, jz: number, ang: number, len: number): [number, number] => [
    jy - Math.cos(ang) * len,
    jz - Math.sin(ang) * len,
  ];

  // Pose configuration:
  // torso lean/leanZ, head yaw/pitch, arm angles [upper, fore], leg angles [thigh, shin], hip offset
  const cfg = [
    { torsoRx: 0.02, torsoRy: 0.0, headRy: 0.0, headRx: 0.0,
      armL: [0.08, 0.04], armR: [-0.05, 0.03], legL: [0.02, 0.0], legR: [-0.02, 0.0], hipZ: 0 },
    { torsoRx: 0.07, torsoRy: 0.05, headRy: -0.05, headRx: -0.03,
      armL: [0.34, 0.12], armR: [-0.36, -0.18], legL: [-0.40, 0.20], legR: [0.36, -0.16], hipZ: 0.02 },
    { torsoRx: 0.02, torsoRy: -0.10, headRy: 0.28, headRx: -0.05,
      armL: [0.10, 0.05], armR: [-1.08, -0.42], legL: [0.04, 0.0], legR: [-0.10, 0.04], hipZ: 0.01 },
    { torsoRx: 0.10, torsoRy: 0.0, headRy: 0.05, headRx: 0.10,
      armL: [0.15, 0.25], armR: [-1.18, -1.32], legL: [-1.28, -0.06], legR: [-1.18, -0.10], hipZ: -0.05 },
  ][Math.max(0, Math.min(3, pose))];

  // 1) torso, 2) pelvis, 3) head, 4) hair
  addBox(0.42, 0.56, 0.24, 0, 1.40, 0, cfg.torsoRx, cfg.torsoRy, 0, shirt);
  addBox(0.36, 0.24, 0.22, 0, 1.02, 0, 0, cfg.torsoRy * 0.5, 0, pant);
  addBox(0.23, 0.26, 0.24, 0, 1.90, 0.01, cfg.headRx, cfg.headRy, 0, skin);
  addBox(0.25, 0.10, 0.26, 0, 2.015, 0.005, 0, cfg.headRy, 0, hair);

  // 5-8) arms (upper + forearm) anchored at shoulders
  for (const side of [-1, 1] as const) {
    const arm = side < 0 ? cfg.armL : cfg.armR;
    const sx = side * 0.275, sy = 1.70, sz = cfg.hipZ;
    const [ey, ez] = limbEnd(sy, sz, arm[0], 0.34);
    const ucx = sx + side * 0.025, ucz = (sz + ez) * 0.5;
    addBox(0.11, 0.34, 0.12, ucx, (sy + ey) * 0.5, ucz, arm[0], 0, side * (pose === 2 && side > 0 ? -0.22 : -0.05), shirt);
    const foreAng = arm[0] + arm[1];
    const [fy, fz] = limbEnd(ey, ez, foreAng, 0.34);
    addBox(0.10, 0.34, 0.11, ucx + side * 0.02, (ey + fy) * 0.5, (ez + fz) * 0.5, foreAng, 0, side * -0.04, skin);
  }

  // 9-14) legs (thigh + shin + foot) anchored at hips
  for (const side of [-1, 1] as const) {
    const leg = side < 0 ? cfg.legL : cfg.legR;
    const hx = side * 0.115, hy = 0.95, hz = cfg.hipZ;
    const [ky, kz] = limbEnd(hy, hz, leg[0], 0.44);
    addBox(0.14, 0.44, 0.17, hx, (hy + ky) * 0.5, (hz + kz) * 0.5, leg[0], 0, 0, pant);
    const shinAng = leg[0] + leg[1];
    const [ay, az] = limbEnd(ky, kz, shinAng, 0.42);
    addBox(0.12, 0.42, 0.14, hx, (ky + ay) * 0.5, (kz + az) * 0.5, shinAng, 0, 0, pant);
    addBox(0.12, 0.10, 0.26, hx, Math.max(0.045, ay - 0.045), az + 0.06, 0, 0, 0, "#252a2f");
  }

  // 15) accessory: shopping bag / vendor apron / satchel
  if (isVendor) {
    addBox(0.34, 0.38, 0.05, 0, 1.28, 0.135, 0, 0, 0, bagHex);
  } else if (seed % 3 === 2) {
    addBox(0.26, 0.30, 0.05, 0, 1.18, 0.14, 0, 0, 0, bagHex);
  } else {
    addBox(0.20, 0.24, 0.14, (seed % 2 ? 1 : -1) * 0.31, 1.05, 0.06, 0.04, 0, 0.08, bagHex);
  }
}

function patronCellUV(idx: number): { u0: number; v0: number; u1: number; v1: number } {
  const col = idx % 2;
  const row = Math.floor(idx / 2) % 2;
  // DynamicTexture invertY=true: canvas y=0 maps to v=1
  return {
    u0: col * 0.5 + 0.012,
    u1: (col + 1) * 0.5 - 0.012,
    v0: 1 - (row + 1) * 0.5 + 0.012,
    v1: 1 - row * 0.5 - 0.012,
  };
}

/** Simple bright illustrated food icons for night-market lightboxes. */
function drawFoodIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, kind: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  if (kind === "bowl" || kind === "noodle" || kind === "tofu") {
    ctx.fillStyle = "#f4ead4";
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.2);
    ctx.quadraticCurveTo(0, r * 1.25, r, -r * 0.2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#8a4a22"; ctx.lineWidth = Math.max(2, r * 0.14);
    ctx.beginPath(); ctx.moveTo(-r * 0.8, -r * 0.2); ctx.lineTo(r * 0.8, -r * 0.2); ctx.stroke();
    ctx.fillStyle = kind === "tofu" ? "#c9852a" : "#e0a23a";
    ctx.beginPath(); ctx.arc(0, -r * 0.22, r * 0.52, Math.PI, 0); ctx.fill();
  } else if (kind === "skewer" || kind === "sausage") {
    ctx.strokeStyle = "#e5c88f"; ctx.lineWidth = Math.max(2, r * 0.12);
    ctx.beginPath(); ctx.moveTo(-r * 0.8, r * 0.8); ctx.lineTo(r * 0.75, -r * 0.75); ctx.stroke();
    ctx.fillStyle = "#b5522e";
    for (let k = 0; k < 3; k++) {
      const t = -0.35 + k * 0.42;
      ctx.beginPath(); ctx.ellipse(t * r, -t * r, r * 0.28, r * 0.20, Math.PI * 0.25, 0, Math.PI * 2); ctx.fill();
    }
  } else if (kind === "tea" || kind === "ball") {
    ctx.fillStyle = "#f1e1bd";
    ctx.beginPath(); ctx.moveTo(-r * 0.62, -r * 0.55); ctx.lineTo(r * 0.62, -r * 0.55); ctx.lineTo(r * 0.42, r * 0.85); ctx.lineTo(-r * 0.42, r * 0.85); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#c98a3a"; ctx.fillRect(-r * 0.56, -r * 0.2, r * 1.12, r * 0.85);
    ctx.fillStyle = "#7a4a22";
    for (let k = 0; k < 5; k++) {
      ctx.beginPath(); ctx.arc(-r * 0.35 + k * r * 0.17, r * 0.48 + (k % 2) * r * 0.16, r * 0.09, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = "#ffd27a"; ctx.lineWidth = Math.max(2, r * 0.10);
    ctx.beginPath(); ctx.moveTo(r * 0.15, -r * 0.55); ctx.lineTo(r * 0.42, -r * 1.15); ctx.stroke();
  } else if (kind === "fish") {
    ctx.fillStyle = "#8fc3d4";
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.85, r * 0.45, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-r * 0.78, 0); ctx.lineTo(-r * 1.25, -r * 0.42); ctx.lineTo(-r * 1.25, r * 0.42); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#173a48"; ctx.beginPath(); ctx.arc(r * 0.42, -r * 0.1, r * 0.10, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = "#e35d44";
    ctx.beginPath(); ctx.ellipse(0, -r * 0.1, r * 0.72, r * 0.52, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffd27a"; ctx.fillRect(-r * 0.18, -r * 0.02, r * 0.36, r * 0.14);
    ctx.strokeStyle = "#ffd27a"; ctx.lineWidth = Math.max(1.5, r * 0.07);
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath(); ctx.moveTo(k * r * 0.25, r * 0.42); ctx.lineTo(k * r * 0.35, r * 1.05); ctx.stroke();
    }
  }
  ctx.restore();
}

/** Phase 14 WP14.1: food-market arcade shop-sign subset (reuses existing SignAtlas keys; no hardware/pharmacy signs in food rows). */
const FOOD_MARKET_ARCADE_SIGNS: readonly { text: string; bg: string; fg: string; stripes?: boolean }[] = Object.freeze([
  { text: "海產", bg: "#145a80", fg: "#eaf8ff" },
  { text: "茶飲", bg: "#2e7d5b", fg: "#fff7d6" },
  { text: "麵館", bg: "#f3eee2", fg: "#8a2b1f" },
  { text: "便當", bg: "#1f6b3a", fg: "#fff8e6" },
  { text: "水果行", bg: "#c84a25", fg: "#fff4d8" },
  { text: "早餐店", bg: "#e8a124", fg: "#3a2010" },
  { text: "池上米行", bg: "#7d3b1f", fg: "#fff0cf" },
]);

function drawShopSignSpecLocal(ctx: CanvasRenderingContext2D, w: number, h: number, spec: { text: string; bg: string; fg: string; stripes?: boolean }): void {
  const fillBg = spec.bg === "#f3eee2" ? "#d6cfc0" : spec.bg === "#f2f5f4" ? "#d4dcdc" : spec.bg;
  ctx.fillStyle = fillBg;
  ctx.fillRect(0, 0, w, h);
  if (spec.stripes) {
    ctx.fillStyle = "#1f9b5a"; ctx.fillRect(0, 0, w, 14);
    ctx.fillStyle = "#f08a24"; ctx.fillRect(0, 14, w, 9);
    ctx.fillStyle = "#d43a2f"; ctx.fillRect(0, h - 14, w, 14);
  }
  ctx.strokeStyle = "rgba(255,255,255,0.78)"; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = spec.fg; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  let fs = 42;
  ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
  while (ctx.measureText(spec.text).width > w - 24 && fs > 18) {
    fs -= 2; ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
  }
  ctx.fillText(spec.text, w / 2, h / 2 + 2);
}

export function buildPoiSystem(scene: Scene, map: EastTaiwanMapData, field: TerrainField): PoiSystem {
  const solidParts: Mesh[] = [];
  const emissiveParts: Mesh[] = [];
  const nightLightParts: Mesh[] = [];
  const crowdParts: Mesh[] = [];
  const signPlanes: Mesh[] = [];
  const signBackParts: Mesh[] = [];
  const signBackMetalMat = MaterialRegistry.forScene(scene).getSignBackMetal(USE_PBR);
  const nightGlowParts: Mesh[] = [];
  const policeLightbarsBlue: Mesh[] = [];
  const policeLightbarsRed: Mesh[] = [];
  const policeCarMeshes: Mesh[] = [];
  const atlas = SignAtlas.forScene(scene);

  let lanternCount = 0;
  let glowPoolCount = 0;
  let patronCount = 0;
  let vendorSignCount = 0;
  let fuelTotemCount = 0;

  const groundY = (x: number, z: number, roadY: number) => {
    try {
      const y = field.getTerrainHeight(x, z);
      return Number.isFinite(y) ? y : roadY;
    } catch {
      return roadY;
    }
  };
  const clampedY = (x: number, z: number, roadY: number, tol = 0.9) => {
    const y = groundY(x, z, roadY);
    return Math.max(roadY - tol, Math.min(roadY + tol, y));
  };

  function box(name: string, w: number, h: number, d: number, x: number, y: number, z: number, yaw: number, hex: string, emissive = false, tiltX = 0): Mesh {
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    if (tiltX) m.rotation.x = tiltX;
    bakeHexToVertex(m, hex, scene, emissive);
    (emissive ? emissiveParts : solidParts).push(m);
    return m;
  }

  function nightBox(name: string, w: number, h: number, d: number, x: number, y: number, z: number, yaw: number, hex: string) {
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    bakeHexToVertex(m, hex, scene, true);
    nightLightParts.push(m);
    return m;
  }

  function sphere(name: string, diameter: number, x: number, y: number, z: number, hex: string, intoNightLights = false): Mesh {
    const m = MeshBuilder.CreateSphere(name, { diameter, segments: intoNightLights ? 8 : 6 }, scene);
    m.position.set(x, y, z);
    if (intoNightLights) m.scaling.y = 1.18;
    bakeHexToVertex(m, hex, scene, true);
    (intoNightLights ? nightLightParts : emissiveParts).push(m);
    return m;
  }

  function signPlane(
    name: string,
    w: number, h: number,
    x: number, y: number, z: number,
    yaw: number,
    key: string,
    draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void,
    isDiamond = false,
    squareTexture = false,
  ): Mesh {
    const p = isDiamond ? createDiamondPlate(scene, name, w) : MeshBuilder.CreatePlane(name, { width: w, height: h }, scene);
    p.position.set(x, y, z);
    p.rotation.y = yaw;
    if (isDiamond || squareTexture) {
      // Atlas cells are 2:1. Crop square signs/diamonds to the cell's central 128x128 square so
      // round speed discs and diamond lettering keep their true 1:1 proportions.
      const uv = p.getVerticesData(VertexBuffer.UVKind);
      if (uv) {
        const remapped = new Float32Array(uv.length);
        for (let i = 0; i < uv.length; i += 2) {
          remapped[i] = 0.25 + uv[i] * 0.5;
          remapped[i + 1] = uv[i + 1];
        }
        p.setVerticesData(VertexBuffer.UVKind, remapped);
      }
      atlas.applySlot(p, key, (ctx, cw, ch) => {
        const s = ch;
        ctx.save();
        ctx.translate((cw - s) * 0.5, 0);
        ctx.beginPath();
        ctx.rect(0, 0, s, s);
        ctx.clip();
        draw(ctx, s, s);
        ctx.restore();
      });
    } else {
      atlas.applySlot(p, key, draw);
    }
    p.computeWorldMatrix(true);
    signPlanes.push(p);
    // Phase 8: solid galvanized metal backing plate so signs are never hollow / backface-culled
    // from behind (fixes empty gantry frames & see-through sign backs).
    const backW = isDiamond ? w * 0.62 : w + 0.08;
    const backH = isDiamond ? w * 0.62 : h + 0.08;
    const back = MeshBuilder.CreateBox(`${name}_back`, { width: backW, height: backH, depth: 0.06 }, scene);
    back.position.set(x + Math.sin(yaw) * 0.055, y, z + Math.cos(yaw) * 0.055);
    back.rotation.set(0, yaw, isDiamond ? Math.PI * 0.25 : 0);
    back.material = signBackMetalMat;
    back.isPickable = false;
    back.receiveShadows = true;
    back.computeWorldMatrix(true);
    signBackParts.push(back);
    return p;
  }

  const fitFont = (
    ctx: CanvasRenderingContext2D,
    text: string,
    maxW: number,
    startPx: number,
    minPx: number,
    family: string,
  ): number => {
    let fs = startPx;
    ctx.font = `bold ${fs}px ${family}`;
    while (ctx.measureText(text).width > maxW && fs > minPx) {
      fs = Math.max(minPx, fs - 1);
      ctx.font = `bold ${fs}px ${family}`;
    }
    return fs;
  };
  const CJK_FONT = '"Noto Sans TC","Microsoft JhengHei",sans-serif';

  // =========================================================================
  // 1) NIGHT MARKETS — paved perpendicular side street, lit 17:30–23:30
  // =========================================================================
  const nightMarketScooters: { x: number; y: number; z: number; yaw: number }[] = [];
  const nightMarkets: NightMarketDef[] = [];
  let nightMarketStallCount = 0;
  let nightMarketArchCount = 0;
  let nightMarketFrontageCount = 0;
  let nightMarketPatronCards = 0;
  let nightMarketTables = 0;
  let nightMarketVendorCards = 0;
  let nightMarketPlazaDepth = 0;
  let nightMarketArcadeModules = 0;
  let nightMarketArcadeLightboxes = 0;
  let nightMarketArcadeLanterns = 0;
  let lowPolyHumanCount = 0;
  let nightMarketCanopySections = 0;
  const marketSpecs = map.nightMarketSites.map((ns) => ({
    id: ns.id, labelZh: ns.labelZh, edgeId: ns.edgeId, edgeS: ns.edgeS, side: ns.side,
  }));
  const stallColors = ["#c2573b", "#2e7d6b", "#d9a441", "#7a4a8c", "#3b6ea5", "#b53a5e"];
  const awningColors = ["#d95a42", "#e8c15a", "#3f8a70", "#d97f45", "#4a7ea8", "#c95a72"];
  const vendorNames = ["東山鴨頭", "烤肉串", "珍珠奶茶", "臭豆腐", "鹽酥雞", "大腸包小腸", "地瓜球", "炒麵", "撈金魚", "射氣球"];
  const vendorBg = ["#b7312c", "#195d8c", "#2f7d55", "#d58a1c", "#7a3d8c"];
  const foodIcons = ["bowl", "skewer", "tea", "tofu", "fries", "sausage", "ball", "noodle", "fish", "balloon"];
  for (let mi = 0; mi < marketSpecs.length; mi++) {
    const ms = marketSpecs[mi];
    const edge = map.graph.getEdge(ms.edgeId)!;
    const base = roadside(map, ms.edgeId, ms.edgeS, ms.side, 0);
    const ox = base.ox, oz = base.oz; // outward from highway toward the market frontage
    const tx = base.tx, tz = base.tz; // along the highway
    const site = map.nightMarketSites.find((ns) => ns.id === ms.id);
    const roadEdge = edge.asphaltHalfWidth + edge.shoulderWidth;
    const padStart = site?.padStartM ?? roadEdge + 1.05;
    const L = site?.lengthM ?? 58;
    const W = site?.widthM ?? 20.0;
    nightMarketPlazaDepth = Math.max(nightMarketPlazaDepth, W);
    const layout = computeNightMarketFrontage(L, 11);
    const archAlong = layout.archAlong;
    const padCx = base.x + ox * (padStart + W * 0.5);
    const padCz = base.z + oz * (padStart + W * 0.5);
    const padY = site?.y ?? (base.y + 0.04);
    // Flat depot-style lot surface: terrain beneath is stamped to padY - 0.09 so the
    // prefab plinth/curb skirt exposed height stays <= 0.15 m along the whole plaza.
    const surfaceY = padY + 0.02;
    const yawSide = base.yaw; // local Z = along highway, local X = lateral
    const faceRoadYaw = yawForNormal(-ox, -oz); // plane front normal toward highway
    const rr = mulberry32(ms.id.length * 131 + 17 + mi * 53);
    const sampleAlong = (along: number) => {
      const sPos = Math.max(edge.trimStart + 4, Math.min(edge.length - edge.trimEnd - 4, ms.edgeS + along));
      return map.graph.sampleEdgeAtS(edge, sPos);
    };
    const ptAt = (along: number, out: number, yOff = 0): Vector3 => {
      const smp = sampleAlong(along);
      const nx = ms.side === 1 ? smp.lx : smp.rx;
      const nz = ms.side === 1 ? smp.lz : smp.rz;
      return new Vector3(smp.x + nx * out, surfaceY - 0.03 + yOff, smp.z + nz * out);
    };
    const yawAt = (along: number) => sampleAlong(along).yaw;
    nightMarketFrontageCount++;

    // ---------------------------------------------------------------------
    // Roadside frontage pad parallel to the highway (single flat depot-style lot
    // instead of per-5.8 m stepped slabs on the authored +8.6% grade).
    // ---------------------------------------------------------------------
    box(`${ms.id}_frontagePad`, W, 0.16, L + 0.20, padCx, surfaceY - 0.08, padCz, yawSide, "#858a86", false);
    box(`${ms.id}_padPlinth`, W + 0.2, 1.35, L + 0.30, padCx, surfaceY - 0.08 - 0.675, padCz, yawSide, "#8e8c82", false);
    const pcxPlaza = padCx + ox * (-0.30), pczPlaza = padCz + oz * (-0.30);
    box(`${ms.id}_plaza`, W - 5.0, 0.10, L, pcxPlaza, surfaceY - 0.02, pczPlaza, yawSide, "#9f9d92", false);
    const pcxStripe = padCx + ox * (-1.40), pczStripe = padCz + oz * (-1.40);
    box(`${ms.id}_plazaStripe`, 0.75, 0.115, L, pcxStripe, surfaceY + 0.01, pczStripe, yawSide, "#b8b4a4", false);
    const pcxWalk = padCx + ox * (-W * 0.5 + 3.0), pczWalk = padCz + oz * (-W * 0.5 + 3.0);
    box(`${ms.id}_walk`, 1.6, 0.12, L, pcxWalk, surfaceY + 0.015, pczWalk, yawSide, "#a7a397", false);

    // curb-side concrete barriers / bollards keeping patrons cleanly off the highway
    for (let along = -L * 0.5 + 2; along <= L * 0.5 - 2; along += 4.2) {
      if (Math.abs(along - archAlong) < 5.0) continue;
      const p = ptAt(along, padStart + 2.35, 0.44);
      box(`${ms.id}_curbBarrier${along}`, 0.30, 0.84, 3.9, p.x, p.y, p.z, yawAt(along), "#b7b2a4", false);
      box(`${ms.id}_curbStripe${along}`, 0.32, 0.12, 3.8, p.x, p.y + 0.36, p.z, yawAt(along), "#d9b23c", false);
      const b = ptAt(along + 1.9, padStart + 2.35, 0.52);
      box(`${ms.id}_bollard${along}`, 0.24, 1.04, 0.24, b.x, b.y, b.z, yawAt(along), "#b8b3a5", false);
      box(`${ms.id}_bollardRefl${along}`, 0.26, 0.14, 0.26, b.x, b.y + 0.38, b.z, yawAt(along), "#f0d36a", false);
    }

    // ---------------------------------------------------------------------
    // Entrance 牌樓 arch with glowing bilingual 夜市 NIGHT MARKET sign
    // ---------------------------------------------------------------------
    {
      const archOut = padStart + 1.15;
      const ay = base.y + 0.04;
      for (const sgn of [-1, 1]) {
        const colP = ptAt(archAlong + sgn * 4.5, archOut, 2.75);
        box(`${ms.id}_archL${sgn}`, 0.46, 5.5, 0.46, colP.x, colP.y, colP.z, yawSide, "#a83228");
        box(`${ms.id}_archBase${sgn}`, 0.72, 0.55, 0.72, colP.x, ay + 0.28, colP.z, yawSide, "#8e8a80");
        // Vertical column banner with 夜市 characters (double-sided)
        for (const flip of [0, Math.PI]) {
          const vb = ptAt(archAlong + sgn * 4.5, archOut - 0.28, 3.55);
          const banner = MeshBuilder.CreatePlane(`${ms.id}_archBanner${sgn}_${flip ? "b" : "a"}`, { width: 0.62, height: 2.1 }, scene);
          banner.position.set(vb.x + (flip ? tx * 0.03 : -tx * 0.03), vb.y, vb.z + (flip ? tz * 0.03 : -tz * 0.03));
          banner.rotation.y = yawAt(archAlong) + flip;
          atlas.applySlot(banner, `nmsignbanner:${ms.labelZh}`, (ctx, w, h) => {
            ctx.fillStyle = "#8e1f1a"; ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 6; ctx.strokeRect(5, 5, w - 10, h - 10);
            ctx.fillStyle = "#ffe9a8"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.font = `bold ${Math.floor(h * 0.34)}px ${CJK_FONT}`;
            const chars = ["夜", "市"];
            chars.forEach((ch, ci) => ctx.fillText(ch, w / 2, h * (0.29 + ci * 0.40)));
          });
          banner.computeWorldMatrix(true);
          signPlanes.push(banner);
        }
        sphere(`${ms.id}_archLantern${sgn}`, 0.42, colP.x - ox * 0.2, ay + 4.85, colP.z - oz * 0.2, "#ffb347", true);
        lanternCount++;
      }
      const topP = ptAt(archAlong, archOut, 5.05);
      box(`${ms.id}_archTop`, 0.62, 0.62, 10.6, topP.x, topP.y, topP.z, yawSide, "#8f241e", false);
      box(`${ms.id}_archTopGlow`, 0.12, 0.16, 9.6, topP.x - ox * 0.34, topP.y - 0.22, topP.z - oz * 0.34, yawSide, "#ffcf7a", true);
      for (let k = -2; k <= 2; k++) {
        sphere(`${ms.id}_archString${k}`, 0.30, topP.x + tx * k * 1.75, topP.y - 0.52, topP.z + tz * k * 1.75, k % 2 ? "#ffb347" : "#ff784e", true);
        lanternCount++;
      }
      const signP = ptAt(archAlong, archOut - 0.36, 4.35);
      signPlane(
        `${ms.id}_archSign`, 6.4, 1.48, signP.x, signP.y, signP.z, faceRoadYaw,
        `nmsign:${ms.labelZh}`,
        (ctx, w, h) => {
          ctx.fillStyle = "#1c1016"; ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "#ffcf5c"; ctx.lineWidth = 8; ctx.strokeRect(6, 6, w - 12, h - 12);
          ctx.fillStyle = "#ffe08a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          fitFont(ctx, ms.labelZh.includes("夜市") ? ms.labelZh : `夜市 ${ms.labelZh}`, w - 26, 56, 22, CJK_FONT);
          ctx.fillText(ms.labelZh.includes("夜市") ? ms.labelZh : `夜市 ${ms.labelZh}`, w / 2, h * 0.37);
          ctx.fillStyle = "#ffb347";
          fitFont(ctx, "夜市 NIGHT MARKET · 17:30–23:30", w - 26, 21, 12, "system-ui,sans-serif");
          ctx.fillText("夜市 NIGHT MARKET · 17:30–23:30", w / 2, h * 0.74);
        },
      );
      // Double-sided reverse face so it reads from both travel directions
      signPlane(
        `${ms.id}_archSignBack`, 6.4, 1.48, signP.x + ox * 0.14, signP.y, signP.z + oz * 0.14, faceRoadYaw + Math.PI,
        `nmsign:${ms.labelZh}:r`,
        (ctx, w, h) => {
          ctx.fillStyle = "#1c1016"; ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "#ffcf5c"; ctx.lineWidth = 8; ctx.strokeRect(6, 6, w - 12, h - 12);
          ctx.fillStyle = "#ffe08a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          fitFont(ctx, ms.labelZh.includes("夜市") ? ms.labelZh : `夜市 ${ms.labelZh}`, w - 26, 56, 22, CJK_FONT);
          ctx.fillText(ms.labelZh.includes("夜市") ? ms.labelZh : `夜市 ${ms.labelZh}`, w / 2, h * 0.37);
          ctx.fillStyle = "#ffb347";
          fitFont(ctx, "夜市 NIGHT MARKET · 17:30–23:30", w - 26, 21, 12, "system-ui,sans-serif");
          ctx.fillText("夜市 NIGHT MARKET · 17:30–23:30", w / 2, h * 0.74);
        },
      );
      nightMarketArchCount++;
    }

    // ---------------------------------------------------------------------
    // Row of 11 warm interior-lit vendor stalls facing the highway
    // ---------------------------------------------------------------------
    const stallOut = padStart + 13.6;
    for (let i = 0; i < layout.stalls.length; i++) {
      const slot = layout.stalls[i];
      const along = slot.along;
      const smp = sampleAlong(along);
      const sx = smp.x + (ms.side === 1 ? smp.lx : smp.rx) * stallOut;
      const sz = smp.z + (ms.side === 1 ? smp.lz : smp.rz) * stallOut;
      const sy = surfaceY + 0.03;
      const yaw = smp.yaw;
      const awning = awningColors[(i + mi) % awningColors.length];
      const bodyCol = stallColors[(i + mi) % stallColors.length];
      nightMarketStallCount++;

      // Counter body (warm wood / painted sheet — never #000000 black!)
      box(`${ms.id}_counter${i}`, 2.05, 1.04, 3.95, sx, sy + 0.52, sz, yaw, "#b98a5a");
      box(`${ms.id}_counterFront${i}`, 0.12, 0.92, 3.82, sx - ox * 1.02, sy + 0.54, sz - oz * 1.02, yaw, "#d9bf96");
      // Warm interior back panel + lit canopy underside (night-only emissive)
      nightBox(`${ms.id}_backlit${i}`, 0.10, 1.62, 3.55, sx + ox * 1.15, sy + 1.72, sz + oz * 1.15, yaw, "#c9a87c");
      // Warm-lit counter front & canopy underside (night-only) so stall bodies never read as black
      nightBox(`${ms.id}_counterLit${i}`, 0.06, 0.78, 3.45, sx - ox * 1.09, sy + 0.56, sz - oz * 1.09, yaw, "#d2a167");
      nightBox(`${ms.id}_canopyUnder${i}`, 2.35, 0.05, 4.12, sx - ox * 0.30, sy + 2.66, sz - oz * 0.30, yaw, "#b58f5e");
      nightBox(`${ms.id}_canopyLight${i}`, 1.65, 0.07, 3.25, sx - ox * 0.28, sy + 2.64, sz - oz * 0.28, yaw, "#ffd997");
      // Warm canvas side & rear walls
      box(`${ms.id}_rearWall${i}`, 0.10, 2.05, 3.9, sx + ox * 1.26, sy + 1.38, sz + oz * 1.26, yaw, "#c7a97e");
      // Canopy awning (colorful striped canvas) + scalloped glowing valance
      box(`${ms.id}_canopy${i}`, 2.75, 0.12, 4.5, sx - ox * 0.30, sy + 2.76, sz - oz * 0.30, yaw, awning, false, 0.11);
      box(`${ms.id}_valance${i}`, 0.11, 0.30, 4.35, sx - ox * 1.66, sy + 2.56, sz - oz * 1.66, yaw, bodyCol);
      nightBox(`${ms.id}_valanceGlow${i}`, 0.07, 0.18, 4.05, sx - ox * 1.73, sy + 2.56, sz - oz * 1.73, yaw, "#ffd68f");
      // Timber posts
      for (const pz of [-1.82, 1.82]) {
        box(`${ms.id}_post${i}_${pz}`, 0.12, 2.7, 0.12, sx - ox * 1.58 + tx * pz, sy + 1.35, sz - oz * 1.58 + tz * pz, yaw, "#6f563c");
        box(`${ms.id}_postB${i}_${pz}`, 0.12, 2.7, 0.12, sx + ox * 1.22 + tx * pz, sy + 1.35, sz + oz * 1.22 + tz * pz, yaw, "#6f563c");
      }
      // Paper lanterns + additive steam / stove glow
      for (let l = 0; l < 2; l++) {
        sphere(
          `${ms.id}_lant${i}_${l}`, 0.34,
          sx - ox * 1.55 + tx * (l === 0 ? -1.15 : 1.15),
          sy + 2.34 - l * 0.10,
          sz - oz * 1.55 + tz * (l === 0 ? -1.15 : 1.15),
          l === 0 ? "#ffb347" : "#ff704d", true,
        );
        lanternCount++;
      }
      // Soft stove glow halo + vertical steam wisps (additive quads, 1 shared material)
      {
        const halo = MeshBuilder.CreatePlane(`${ms.id}_halo${i}`, { width: 2.7, height: 2.35 }, scene);
        halo.position.set(sx - ox * 0.45, sy + 1.62, sz - oz * 0.45);
        halo.rotation.y = faceRoadYaw;
        halo.material = getTunnelLightPoolMaterial(scene);
        halo.isPickable = false;
        halo.receiveShadows = false;
        nightGlowParts.push(halo);
      }
      for (let st = 0; st < 2; st++) {
        const steam = MeshBuilder.CreatePlane(`${ms.id}_steam${i}_${st}`, { width: 0.85 + rr() * 0.45, height: 1.95 + rr() * 0.6 }, scene);
        const sp = ptAt(along + (st === 0 ? -0.85 : 0.75), stallOut - 1.0, 2.15 + st * 0.25);
        steam.position.copyFrom(sp);
        steam.rotation.y = faceRoadYaw + (st === 0 ? -0.22 : 0.18);
        steam.material = getTunnelLightPoolMaterial(scene);
        steam.isPickable = false;
        steam.receiveShadows = false;
        nightGlowParts.push(steam);
      }
      // Vendor sign above the canopy facing the highway (bilingual food label + food icon)
      const vName = vendorNames[(i + mi) % vendorNames.length];
      const vBg = vendorBg[(i + mi) % vendorBg.length];
      const vsP = ptAt(along, stallOut - 1.78, 2.42);
      signPlane(
        `${ms.id}_vsign${i}`, 2.9, 0.74, vsP.x, vsP.y, vsP.z, faceRoadYaw,
        `vendor:${vName}`,
        (ctx, w, h) => {
          ctx.fillStyle = vBg; ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "rgba(255,235,160,0.9)"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
          ctx.fillStyle = "#fff3c8"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.font = `bold ${Math.floor(h * 0.50)}px ${CJK_FONT}`;
          ctx.fillText(vName, w * 0.44, h * 0.46);
          ctx.font = "bold 15px system-ui,sans-serif";
          ctx.fillStyle = "#ffe08a";
          ctx.fillText("台灣夜市小吃", w * 0.44, h * 0.83);
          drawFoodIcon(ctx, w * 0.86, h * 0.5, h * 0.34, foodIcons[(i + mi) % foodIcons.length]);
        },
      );
      // Illuminated menu / food counter lightbox facing the highway
      const mbP = ptAt(along, stallOut - 1.66, 1.14);
      signPlane(
        `${ms.id}_menu${i}`, 2.45, 0.72, mbP.x, mbP.y, mbP.z, faceRoadYaw,
        `menu:${vName}`,
        (ctx, w, h) => {
          ctx.fillStyle = "#241b16"; ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "#ffcf7a"; ctx.lineWidth = 4; ctx.strokeRect(3, 3, w - 6, h - 6);
          // Warm food window glow + bowl / skewers / bubbles
          const grd = ctx.createLinearGradient(0, 0, 0, h);
          grd.addColorStop(0, "rgba(255,196,98,0.30)");
          grd.addColorStop(1, "rgba(255,126,54,0.12)");
          ctx.fillStyle = grd; ctx.fillRect(4, 4, w - 8, h - 8);
          drawFoodIcon(ctx, w * 0.18, h * 0.5, h * 0.36, foodIcons[(i + mi) % foodIcons.length]);
          ctx.fillStyle = "#fff2cc"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
          fitFont(ctx, vName, w * 0.62, 34, 18, CJK_FONT);
          ctx.fillText(vName, w * 0.31, h * 0.40);
          ctx.fillStyle = "#ffd27a"; ctx.font = "bold 15px system-ui,sans-serif";
          ctx.fillText("NT$ 60 · 現點現做", w * 0.31, h * 0.72);
          // Steam curls drawn as bright arcs (food decal)
          ctx.strokeStyle = "rgba(255,240,205,0.65)"; ctx.lineWidth = 3;
          for (let k = 0; k < 2; k++) {
            ctx.beginPath();
            ctx.moveTo(w * 0.18 + k * 14 - 7, h * 0.30);
            ctx.quadraticCurveTo(w * 0.18 + k * 14 + 8, h * 0.20, w * 0.18 + k * 14 - 4, h * 0.10);
            ctx.stroke();
          }
        },
      );
      vendorSignCount++;
    }

    // Overhead festoon lights along the frontage + plaza cross-strings + timber lantern poles
    for (let k = 0; k <= 16; k++) {
      const along = -L * 0.5 + 3 + k * ((L - 6) / 16);
      const p = ptAt(along, padStart + 9.8, 4.15);
      nightBox(`${ms.id}_stringLamp${k}`, 0.26, 0.32, 0.26, p.x, p.y, p.z, yawAt(along), k % 2 ? "#ffd27a" : "#ff9d5c");
      lanternCount++;
    }
    for (const along of [-20, -10, 0, 10, 20]) {
      // Timber/steel lantern pole pair staked along the pedestrian plaza
      for (const pOut of [padStart + 3.2, padStart + 10.8]) {
        const pp = ptAt(along, pOut, 2.3);
        box(`${ms.id}_plazaPole${along}_${pOut.toFixed(0)}`, 0.16, 4.6, 0.16, pp.x, pp.y, pp.z, yawSide, "#7a6a50");
        const pl = ptAt(along, pOut, 4.42);
        sphere(`${ms.id}_plazaLantern${along}_${pOut.toFixed(0)}`, 0.38, pl.x, pl.y, pl.z, "#ffb347", true);
        lanternCount++;
      }
      const pA = ptAt(along, padStart + 3.2, 4.15);
      const pB = ptAt(along, padStart + 10.8, 4.15);
      // Transverse pergola beam correctly spanning between the two pole rows (fixes the
      // previous mis-rotated diagonal black strut floating over the grass).
      const beamDx = pB.x - pA.x, beamDz = pB.z - pA.z;
      const beamLen = Math.hypot(beamDx, beamDz);
      box(`${ms.id}_crossWire${along}`, 0.075, 0.075, beamLen, (pA.x + pB.x) * 0.5, (pA.y + pB.y) * 0.5, (pA.z + pB.z) * 0.5, Math.atan2(beamDx, beamDz), "#6f6857");
      for (let k = 0; k < 7; k++) {
        const t = (k + 0.5) / 7;
        nightBox(
          `${ms.id}_crossBulb${along}_${k}`, 0.24, 0.27, 0.24,
          pA.x + (pB.x - pA.x) * t, pA.y - 0.26, pA.z + (pB.z - pA.z) * t, yawSide,
          k % 2 === 0 ? "#ffd98a" : "#ff9a55",
        );
        lanternCount++;
      }
    }
    // Continuous open-slat pergola canopy roof parented to the pole frame (shared
    // solid vertex-colour batch, no extra material/draw; verified unclipped).
    let canopySections = 0;
    // WP16.2: Yuli rest-stop pergola is compacted to a 9 m central bay so its
    // foreground framing stays <15% of screen width in the gate still while
    // remaining on the re-seated flattened 台9 pad.
    const pergolaLen = ms.id === "nm_yuli" ? 9.0 : L - 6.0;
    const pergolaRailLen = ms.id === "nm_yuli" ? 8.0 : L - 3.6;
    for (let k = 0; k < 2; k++) {
      const outC = padStart + 5.0 + k * 3.8;
      const cp = { x: base.x + ox * outC, z: base.z + oz * outC };
      box(`${ms.id}_canopySlat${k}`, 0.58, 0.06, pergolaLen, cp.x, surfaceY + 4.44, cp.z, yawSide, k % 2 ? "#667e72" : "#5a7366", false);
      canopySections++;
    }
    for (const oEdge of [padStart + 3.2, padStart + 10.8]) {
      const rp = { x: base.x + ox * oEdge, z: base.z + oz * oEdge };
      box(`${ms.id}_canopyRail_${oEdge.toFixed(0)}`, 0.14, 0.12, pergolaRailLen, rp.x, surfaceY + 4.38, rp.z, yawSide, "#6b5a44", false);
    }
    nightMarketCanopySections += canopySections;

    // Plaza dining tables + stools (crisp warm-lit silhouettes in the pull-off bay)
    for (let ti = 0; ti < 9; ti++) {
      const along = -L * 0.5 + 8 + ti * ((L - 16) / 8) + (ti % 2 ? 1.5 : -1.5);
      if (Math.abs(along - archAlong) < 4.5) continue;
      const out = padStart + 6.0 + (ti % 3) * 1.15;
      const tp = ptAt(along, out, 0);
      box(`${ms.id}_plazaTable${ti}`, 1.15, 0.07, 1.15, tp.x, tp.y + 0.78, tp.z, yawAt(along) + (ti % 4) * 0.18, "#b68e5a");
      box(`${ms.id}_plazaTableLeg${ti}`, 0.18, 0.74, 0.18, tp.x, tp.y + 0.42, tp.z, yawSide, "#5d5142");
      for (const [sf, sb] of [[-0.85, 0], [0.85, 0], [0, 0.82]] as [number, number][]) {
        const alongS = along + sf, outS = out + sb;
        const sp = ptAt(alongS, outS, 0);
        box(`${ms.id}_stool${ti}_${sf}_${sb}`, 0.42, 0.42, 0.42, sp.x, sp.y + 0.27, sp.z, yawAt(along), ti % 2 ? "#c45b3c" : "#3b7b8d");
      }
      // Warm pendant lamp above each table
      sphere(`${ms.id}_tableLamp${ti}`, 0.30, tp.x, tp.y + 2.15, tp.z, "#ffce74", true);
      lanternCount++;
      nightMarketTables++;
    }

    // Additive warm ground-glow pools spilling onto the pad & highway shoulder/asphalt
    {
      const padOffsets = [-21, -14, -7, 0, 7, 14, 21];
      for (let gi = 0; gi < padOffsets.length; gi++) {
        const p = ptAt(padOffsets[gi], padStart + 8.6, 0.10 + gi * 0.002);
        const gq = MeshBuilder.CreateGround(`${ms.id}_padGlow${gi}`, { width: 12.5 + rr() * 2.2, height: 11.5 + rr() * 2.0 }, scene);
        gq.position.set(p.x, p.y, p.z);
        gq.material = getTunnelLightPoolMaterial(scene);
        gq.isPickable = false;
        gq.receiveShadows = false;
        nightGlowParts.push(gq);
        glowPoolCount++;
      }
      const roadOffsets = [-19, -10, 0, 10, 19];
      for (let gi = 0; gi < roadOffsets.length; gi++) {
        const p = ptAt(roadOffsets[gi], edge.asphaltHalfWidth + 1.15, 0.068 + gi * 0.002);
        const gq = MeshBuilder.CreateGround(`${ms.id}_roadGlow${gi}`, { width: 11.5 + rr() * 2.0, height: 8.5 + rr() * 2.0 }, scene);
        gq.position.set(p.x, p.y, p.z);
        gq.material = getTunnelLightPoolMaterial(scene);
        gq.isPickable = false;
        gq.receiveShadows = false;
        nightGlowParts.push(gq);
        glowPoolCount++;
      }
    }

    // Phase 14 WP14.1: clean 180-tri faceted low-poly human silhouettes in 4 poses
    // on the walkway behind the curb barrier (replaces the old alpha-cutout cards).
    const patronN = 40;
    for (let pi = 0; pi < patronN; pi++) {
      const along = (rr() - 0.5) * (L - 10);
      if (Math.abs(along - archAlong) < 3) continue;
      const out = padStart + 4.1 + rr() * 6.8;
      const p = ptAt(along, out, 0.02);
      const pose = pi % 4;
      pushLowPolyHuman(crowdParts, scene, p.x, p.y, p.z, yawAt(along) + (rr() - 0.5) * 0.7, pose, pi * 13 + mi * 7 + 1, false);
      patronCount++;
      nightMarketPatronCards++;
      lowPolyHumanCount++;
    }

    // Stall vendor low-poly silhouettes (cooks/attendants behind the counters)
    for (let vi = 0; vi < layout.stalls.length; vi++) {
      const slot = layout.stalls[vi];
      if (Math.abs(slot.along - archAlong) < 3.0) continue;
      const vp = ptAt(slot.along + (vi % 2 ? -0.42 : 0.42), stallOut + 0.55, 0.14);
      const pose = vi % 4 === 3 ? 0 : 2;
      pushLowPolyHuman(crowdParts, scene, vp.x, vp.y, vp.z, yawAt(slot.along) + Math.PI + (rr() - 0.5) * 0.22, pose, vi * 17 + mi * 11 + 5, true);
      patronCount++;
      nightMarketVendorCards++;
      lowPolyHumanCount++;
    }

    // Dongdamen (東大門) 騎樓 arcade shophouse corridor hugging the night-market outer edge:
    // continuous covered arcade bays, hanging warm paper lanterns, shop signs and convenience-store
    // lightboxes merged into the existing POI solid/emissive/sign batches (0 new draws/materials).
    if (ms.id === "nm_hualien") {
      const arcadeOut = padStart + W + 3.4;
      const bayW = 5.7;
      const moduleCount = 8;
      const arcadePalette = ["#c9b79a", "#b8a78c", "#d2c2a8", "#a9b0ad"];
      const shutterCols = ["#4c5b62", "#596046", "#5d4a3e", "#3d5260"];
      for (let k = 0; k < moduleCount; k++) {
        const along = -22.0 + k * bayW;
        const smp = sampleAlong(along);
        const nx = ms.side === 1 ? smp.lx : smp.rx;
        const nz = ms.side === 1 ? smp.lz : smp.rz;
        const bx = smp.x + nx * arcadeOut;
        const bz = smp.z + nz * arcadeOut;
        const by = smp.y;
        const yaw = smp.yaw;
        // Two-storey shophouse body (sits behind the open 騎樓 walkway)
        box(`${ms.id}_arcadeBody${k}`, 4.4, 6.8, bayW - 0.18, bx + nx * 2.2, by + 3.42, bz + nz * 2.2, yaw, arcadePalette[k % arcadePalette.length]);
        // Ground-floor recessed shutter / shopfront glass + upper-floor windows
        box(`${ms.id}_arcadeShutter${k}`, 0.12, 2.65, bayW - 1.05, bx + nx * 0.12, by + 1.48, bz + nz * 0.12, yaw, shutterCols[k % shutterCols.length]);
        box(`${ms.id}_arcadeUpperBand${k}`, 0.16, 0.65, bayW - 0.1, bx + nx * 0.02, by + 3.92, bz + nz * 0.02, yaw, k % 2 ? "#d8ccb4" : "#bfb39a");
        for (const wz of [-1.45, 1.45]) {
          const px = bx + nx * 0.02 + tx * wz;
          const pz = bz + nz * 0.02 + tz * wz;
          box(`${ms.id}_arcadeWin${k}_${wz}`, 0.10, 1.25, 1.25, px, by + 5.16, pz, yaw, "#2a3d4c");
        }
        // Cantilevered 騎樓 arcade canopy + columns + hanging warm paper lanterns
        box(`${ms.id}_arcadeCanopy${k}`, 2.15, 0.22, bayW - 0.1, bx - nx * 1.0, by + 3.12, bz - nz * 1.0, yaw, "#b9ad95");
        box(`${ms.id}_arcadeSoffit${k}`, 1.85, 0.06, bayW - 0.5, bx - nx * 1.0, by + 2.985, bz - nz * 1.0, yaw, "#8f8472");
        for (const cz of [-1.86, 1.86]) {
          const colX = bx - nx * 1.92 + tx * cz;
          const colZ = bz - nz * 1.92 + tz * cz;
          box(`${ms.id}_arcadeCol${k}_${cz}`, 0.34, 3.08, 0.34, colX, by + 1.54, colZ, yaw, "#cfc4ad");
        }
        // Warm hanging lantern in each bay (sphere + tassel, night emissive batch)
        const lp = ptAt(along, arcadeOut - 1.35, 3.0);
        sphere(`${ms.id}_arcadeLantern${k}`, 0.36, lp.x, lp.y, lp.z, k % 2 ? "#ffb24a" : "#ff8e4e", true);
        nightBox(`${ms.id}_arcadeLanternCap${k}`, 0.22, 0.07, 0.22, lp.x, lp.y + 0.22, lp.z, yaw, "#3a2a20");
        nightBox(`${ms.id}_arcadeLanternTassel${k}`, 0.045, 0.30, 0.045, lp.x, lp.y - 0.36, lp.z, yaw, "#c83226");
        box(`${ms.id}_arcadeLanternBracket${k}`, 0.05, 0.05, 0.86, lp.x + ox * 0.35, lp.y + 0.30, lp.z + oz * 0.35, yaw + Math.PI * 0.5, "#3a2f27");
        lanternCount++;
        nightMarketArcadeLanterns++;
        nightMarketArcadeModules++;
        // Traditional-Chinese fascia signboard (food-market subset; reuses existing shop keys -> no extra SignAtlas slot)
        const mainSpec = FOOD_MARKET_ARCADE_SIGNS[k % FOOD_MARKET_ARCADE_SIGNS.length];
        const sp = ptAt(along, arcadeOut - 2.14, 3.55);
        signPlane(
          `${ms.id}_arcadeSign${k}`, 4.6, 0.92, sp.x, sp.y, sp.z,
          yawForNormal(-nx, -nz),
          `shop:${mainSpec.bg}:${mainSpec.text}`,
          (ctx, w, h) => drawShopSignSpecLocal(ctx, w, h, mainSpec),
        );
        // Convenience-store lightbox on the first and fifth bays (fictional 東岸便利 tricolor)
        if (k === 1 || k === 5) {
          const lb = ptAt(along, arcadeOut - 2.22, 2.56);
          signPlane(
            `${ms.id}_convenienceLightbox${k}`, 3.9, 0.78, lb.x, lb.y, lb.z,
            yawForNormal(-nx, -nz),
            "shop:#f2f5f4:便利商店",
            (ctx, w, h) => {
              ctx.fillStyle = "#d4dcdc"; ctx.fillRect(0, 0, w, h);
              ctx.fillStyle = "#1f9b5a"; ctx.fillRect(0, 0, w, 16);
              ctx.fillStyle = "#f08a24"; ctx.fillRect(0, 16, w, 10);
              ctx.fillStyle = "#d43a2f"; ctx.fillRect(0, h - 16, w, 16);
              ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
              ctx.fillStyle = "#144d7a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
              ctx.font = `bold ${Math.floor(h * 0.44)}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
              ctx.fillText("便利商店", w * 0.40, h * 0.52);
              ctx.font = "bold 15px system-ui,sans-serif";
              ctx.fillStyle = "#1b4e73";
              ctx.fillText("24H · 東岸便利", w * 0.80, h * 0.54);
            },
          );
          nightMarketArcadeLightboxes++;
        }
        // Roadside parked scooters tucked under the arcade edge
        if (k % 2 === 0) {
          const sc = ptAt(along + 1.7, arcadeOut - 0.9, 0.12);
          nightMarketScooters.push({ x: sc.x, y: sc.y, z: sc.z, yaw: smp.yaw + Math.PI * 0.5 + 0.12 });
        }
      }
    }

    // Parked scooter rows: neat curb-side row along the pull-off bay + second row behind stalls
    {
      const clusterOffsets = [-22, -18.5, -15, -10, -5, 0, 5, 10, 15, 19];
      for (const along of clusterOffsets) {
        const p = ptAt(along + (rr() - 0.5) * 1.0, padStart + 1.32, 0.14);
        nightMarketScooters.push({
          x: p.x, y: p.y, z: p.z,
          yaw: yawAt(along) + (rr() < 0.5 ? 1.18 : 1.88) + (rr() - 0.5) * 0.16,
        });
      }
      for (let k = 0; k < 12; k++) {
        const along = -23.5 + k * 4.25;
        const p = ptAt(along + (rr() - 0.5) * 0.7, padStart + W - 1.65, 0.14);
        nightMarketScooters.push({
          x: p.x, y: p.y, z: p.z,
          yaw: yawAt(along) + Math.PI * 0.5 + (rr() - 0.5) * 0.12,
        });
      }
      // Lit scooter row parked along the plaza edge in front of the food stalls.
      for (let k = 0; k < 8; k++) {
        const along = -19 + k * 5.1;
        if (Math.abs(along - archAlong) < 4.5) continue;
        const p = ptAt(along + (rr() - 0.5) * 0.6, padStart + 10.9, 0.14);
        nightMarketScooters.push({
          x: p.x, y: p.y, z: p.z,
          yaw: yawAt(along) + Math.PI * 0.5 + (rr() - 0.5) * 0.1,
        });
      }
    }

    nightMarkets.push({
      id: ms.id,
      labelZh: ms.labelZh,
      x: padCx, y: padY, z: padCz,
      yaw: base.yaw,
      radiusM: 28,
      open: false,
      pad: { cx: padCx, cz: padCz, outX: ox, outZ: oz, tanX: tx, tanZ: tz, length: L, width: W },
    });
  }

  // =========================================================================
  // 2) REST AREAS
  // =========================================================================
  const restAreas: PoiPointDef[] = [];
  const restSpecs = [
    { id: "rest-yanliao", labelZh: "台11線 鹽寮休息區", edgeId: "e_ta11_yanliao_fengbin", edgeS: 320, side: 1 as const },
    { id: "rest-ruisui", labelZh: "台9線 瑞穗休息區", edgeId: "e_ta9_guangfu_ruisui", edgeS: 420, side: -1 as const },
    { id: "rest-guangfeng", labelZh: "光豐公路 觀景休息區", edgeId: "e_ta11a_west_climb", edgeS: 500, side: 1 as const },
    { id: "rest-chishang", labelZh: "台9線 池上休息區", edgeId: "e_ta9_chishang_guanshan", edgeS: 380, side: 1 as const },
  ];
  for (const rs of restSpecs) {
    const c = roadside(map, rs.edgeId, rs.edgeS, rs.side, 16);
    const px = c.x + c.ox * 16, pz = c.z + c.oz * 16;
    const y = clampedY(px, pz, c.y, 1.1);
    restAreas.push({ id: rs.id, labelZh: rs.labelZh, x: px, y, z: pz, yaw: c.yaw, radiusM: 13 });
    box(`${rs.id}_pad`, 22, 0.12, 14, px, y + 0.06, pz, c.yaw, "#9aa0a3");
    const sx = px + c.ox * 5, sz = pz + c.oz * 5;
    const sy = clampedY(sx, sz, c.y, 1.1);
    for (const [dx, dz] of [[-4, -2.4], [4, -2.4], [-4, 2.4], [4, 2.4]]) {
      box(`${rs.id}_post${dx}_${dz}`, 0.28, 3.0, 0.28, sx + c.tx * dx + c.ox * dz, sy + 1.5, sz + c.tz * dx + c.oz * dz, c.yaw, "#6b7280");
    }
    box(`${rs.id}_roof`, 10, 0.18, 6.4, sx, sy + 3.1, sz, c.yaw, "#14539a");
    box(`${rs.id}_bench`, 3.2, 0.5, 0.7, sx, sy + 0.45, sz, c.yaw, "#8a6a4a");
    box(`${rs.id}_vend`, 1.1, 1.9, 0.8, sx + c.tx * 5.2, sy + 0.95, sz + c.tz * 5.2, c.yaw, "#cc2d26");
    box(`${rs.id}_sign`, 0.18, 2.6, 2.6, px - c.ox * 6, y + 1.8, pz - c.oz * 6, c.yaw, "#0c6b4f");
    box(`${rs.id}_signFace`, 0.06, 2.0, 2.2, px - c.ox * 6.1, y + 1.9, pz - c.oz * 6.1, c.yaw, "#e8f3ec", true);
  }

  // =========================================================================
  // 3) TOLL GANTRIES
  // =========================================================================
  const tolls: TollDef[] = [];
  const tollSpecs = [
    { id: "toll-ta9-jian", labelZh: "台9線 壽豐收費站", edgeId: "e_ta9_jian_fenglin", edgeS: 430, feeNT: 120 },
    { id: "toll-ta11-donghe", labelZh: "台11線 東河收費站", edgeId: "e_ta11_chenggong_donghe", edgeS: 520, feeNT: 100 },
  ];
  for (const ts of tollSpecs) {
    const c = roadside(map, ts.edgeId, ts.edgeS, -1, 0);
    tolls.push({ id: ts.id, labelZh: ts.labelZh, x: c.x, y: c.y, z: c.z, yaw: c.yaw, radiusM: 20, feeNT: ts.feeNT });
    const ly = c.y;
    box(`${ts.id}_pilL`, 0.7, 6.4, 0.7, c.x + c.lx * 8, ly + 3.2, c.z + c.lz * 8, c.yaw, "#8b95a1");
    box(`${ts.id}_pilR`, 0.7, 6.4, 0.7, c.x + c.rx * 8, ly + 3.2, c.z + c.rz * 8, c.yaw, "#8b95a1");
    box(`${ts.id}_beam`, 0.8, 0.9, 17.5, c.x, ly + 6.2, c.z, c.yaw + Math.PI / 2, "#5f6b78");
    box(`${ts.id}_panel`, 3.6, 1.1, 0.25, c.x, ly + 5.1, c.z, c.yaw + Math.PI / 2, "#ffd23e", true);
    box(`${ts.id}_boothL`, 1.4, 2.6, 2.6, c.x + c.lx * 6.4, ly + 1.3, c.z + c.lz * 6.4, c.yaw, "#dfe3e6");
    box(`${ts.id}_boothR`, 1.4, 2.6, 2.6, c.x + c.rx * 6.4, ly + 1.3, c.z + c.rz * 6.4, c.yaw, "#dfe3e6");
    box(`${ts.id}_boothTop`, 1.7, 0.25, 2.9, c.x + c.lx * 6.4, ly + 2.75, c.z + c.lz * 6.4, c.yaw, "#14539a");
    signPlane(
      `${ts.id}_label`, 4.4, 1.0, c.x, ly + 7.05, c.z, c.yaw,
      `toll:${ts.labelZh}`,
      (ctx, w, h) => {
        ctx.fillStyle = "#0d5c3d"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        fitFont(ctx, ts.labelZh, w - 22, 32, 16, CJK_FONT);
        ctx.fillText(ts.labelZh, w / 2, h * 0.40);
        fitFont(ctx, `ETC NT$${ts.feeNT}`, w - 22, 18, 12, "system-ui,sans-serif");
        ctx.fillText(`ETC NT$${ts.feeNT}`, w / 2, h * 0.76);
      },
    );
  }

  // =========================================================================
  // 4) POLICE CHECKPOINTS — flat shoulder pull-off pad, SignAtlas livery,
  //    flush alternating red/blue LED lightbar & Phase-8 beveled cruiser GLB
  // =========================================================================
  const checkpoints: CheckpointDef[] = [];
  const policeLivery: string[] = [];
  let policeCarTriCount = 0;
  const policeCarPoses: { id: string; x: number; y: number; z: number; yaw: number }[] = [];
  const cpSpecs = [
    { id: "cp-fengbin", labelZh: "台11線 豐濱警察攔查點", edgeId: "e_ta11_fengbin_shitiping", edgeS: 300, limitKmh: 60, livery: "police" as const, jurisdictionZh: "花蓮縣警察局" },
    { id: "cp-yuli", labelZh: "台9線 玉里警察攔查點", edgeId: "e_ta9_yuli_chishang", edgeS: 430, limitKmh: 60, livery: "police" as const, jurisdictionZh: "花蓮縣警察局" },
    { id: "cp-tunnel", labelZh: "玉長隧道東口警查點", edgeId: "e_ta30_east_descent", edgeS: 200, limitKmh: 50, livery: "zebra" as const, jurisdictionZh: "臺東縣警察局" },
  ];
  for (const cs of cpSpecs) {
    const c = roadside(map, cs.edgeId, cs.edgeS, -1, 10);
    // WP20.5a: Seat police shoulder pull-off cruiser flush alongside paved shoulder with a mitered
    // low-profile concrete apron slab tucked smoothly below road crown (zero saw-tooth overlap or spike!).
    const carOff = 4.9;
    const px = c.x + c.ox * carOff, pz = c.z + c.oz * carOff;
    const carRootY = c.y + 0.025;
    const carYaw = c.yaw;
    checkpoints.push({ id: cs.id, labelZh: cs.labelZh, x: c.x, y: c.y, z: c.z, yaw: c.yaw, radiusM: 45, limitKmh: cs.limitKmh, jurisdictionZh: cs.jurisdictionZh });
    policeCarPoses.push({ id: cs.id, x: px, y: carRootY, z: pz, yaw: carYaw });
    const fwdX = Math.sin(carYaw), fwdZ = Math.cos(carYaw);
    const rgtX = Math.cos(carYaw), rgtZ = -Math.sin(carYaw);
    const at = (lx: number, ly: number, lz: number) => new Vector3(
      px + rgtX * lx + fwdX * lz,
      carRootY + ly,
      pz + rgtZ * lx + fwdZ * lz,
    );
    // Mitered dark asphalt shoulder apron recessed gently below road crown (flush edge, zero saw-tooth!)
    box(`${cs.id}_shoulderPad`, 4.4, 0.14, 10.4, px - rgtX * 0.65, c.y - 0.065, pz - rgtZ * 0.65, carYaw, "#3a3e44", false);
    // Yellow painted shoulder hatching edge strip
    box(`${cs.id}_shoulderLine`, 0.12, 0.012, 8.8, px + rgtX * 1.48, c.y + 0.016, pz + rgtZ * 1.48, carYaw, "#d4b32c", false);

    // Flush roof LED lightbar base + alternating red/blue lens segments (animated in update())
    box(`${cs.id}_lightbarBase`, 1.08, 0.035, 0.29, at(0, 1.515, -0.12).x, at(0, 1.515, -0.12).y, at(0, 1.515, -0.12).z, carYaw, "#1b2026", false);
    for (let seg = 0; seg < 6; seg++) {
      const lx = -0.425 + seg * 0.17;
      const isBlue = seg % 2 === 0;
      const bar = box(
        `${cs.id}_lightSeg${seg}`, 0.15, 0.055, 0.25,
        at(lx, 1.558, -0.12).x, at(lx, 1.558, -0.12).y, at(lx, 1.558, -0.12).z,
        carYaw, isBlue ? "#2d6bff" : "#ff3b30", true,
      );
      const i = emissiveParts.indexOf(bar);
      if (i >= 0) emissiveParts.splice(i, 1);
      (isBlue ? policeLightbarsBlue : policeLightbarsRed).push(bar);
    }

    // DynamicTexture door livery planes (merged into SignAtlas batch) seated below window beltline
    const liveryText = cs.livery === "zebra" ? "紅斑馬 HIGHWAY" : "警察 POLICE";
    policeLivery.push(liveryText);
    for (const sx of [-1, 1]) {
      const p = MeshBuilder.CreatePlane(`${cs.id}_livery${sx}`, { width: 1.48, height: 0.24 }, scene);
      p.position.copyFrom(at(sx * 0.934, 0.74, -0.12));
      p.rotation.y = carYaw + (sx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
      atlas.applySlot(p, `police:${cs.livery}`, (ctx, w, h) => {
        ctx.fillStyle = cs.livery === "zebra" ? "#f4f6f8" : "#164a9e";
        ctx.fillRect(0, 0, w, h);
        if (cs.livery === "zebra") {
          ctx.fillStyle = "#c9271f"; ctx.fillRect(0, 0, w, h * 0.20);
          ctx.fillStyle = "#174a9e"; ctx.fillRect(0, h * 0.80, w, h * 0.20);
          ctx.fillStyle = "#142c4c";
        } else {
          ctx.fillStyle = "#ffffff"; ctx.fillRect(w * 0.5, 0, w * 0.5, h);
          ctx.fillStyle = "#164a9e"; ctx.fillRect(0, 0, w * 0.5, h);
        }
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.font = 'bold 44px "Noto Sans TC","Microsoft JhengHei",sans-serif';
        ctx.fillStyle = cs.livery === "zebra" ? "#142c4c" : "#ffffff";
        ctx.fillText(cs.livery === "zebra" ? "紅斑馬" : "警察", w * (cs.livery === "zebra" ? 0.30 : 0.25), h / 2);
        ctx.font = "bold 27px system-ui,sans-serif";
        ctx.fillStyle = cs.livery === "zebra" ? "#142c4c" : "#164a9e";
        ctx.fillText(cs.livery === "zebra" ? "HIGHWAY" : "POLICE", w * 0.72, h / 2 + 1);
      });
      p.computeWorldMatrix(true);
      signPlanes.push(p);
    }

    // Booth + compact cones seated cleanly on the flat shoulder pad
    const bx = px + c.ox * 1.9 + c.tx * 7.8, bz = pz + c.oz * 1.9 + c.tz * 7.8;
    const by = clampedY(bx, bz, c.y, 0.5);
    box(`${cs.id}_booth`, 2.2, 2.8, 2.2, bx, by + 1.4, bz, c.yaw, "#dfe3e6");
    box(`${cs.id}_boothRoof`, 2.7, 0.22, 2.7, bx, by + 2.95, bz, c.yaw, "#1c4ed8");
    for (let i = 0; i < 4; i++) {
      const lz = 2.4 + (i % 2) * 1.1;
      const lx = (i < 2 ? -1 : 1) * 1.0;
      const cone = MeshBuilder.CreateCylinder(`${cs.id}_cone${i}`, { diameterTop: 0.075, diameterBottom: 0.26, height: 0.40, tessellation: 8 }, scene);
      cone.position.copyFrom(at(lx, 0.20, lz + 0.1));
      cone.rotation.y = c.yaw;
      bakeHexToVertex(cone, "#eb5a1e", scene);
      solidParts.push(cone);
    }
  }

  // =========================================================================
  // 5) SPEED CAMERAS + 警52 advance warning signs + 台11線 區間測速 zone
  // =========================================================================
  const speedWarnings: SpeedWarningDef[] = [];
  /** Walk `distM` upstream along the road spline from (edge, edgeS) toward the fromNode. */
  const upstreamSample = (edge: ReturnType<typeof map.graph.getEdge> & object, startS: number, distM: number) => {
    let rem = distM;
    let curEdge = edge;
    let curS = startS;
    let guard = 0;
    while (rem > curS + 0.5 && guard++ < 8) {
      rem -= curS;
      const fromNodeId = curEdge.fromNode;
      const conns = map.graph.getConnectedEdges(fromNodeId);
      // Prefer an edge of the same route code that enters this node (adjacency direction -1)
      const cand = conns.find((c) => c.direction === -1 && c.edge.routeCode === curEdge.routeCode)
        ?? conns.find((c) => c.direction === -1)
        ?? conns.find((c) => c.edge.routeCode === curEdge.routeCode)
        ?? conns[0];
      if (!cand) break;
      curEdge = cand.edge;
      curS = cand.direction === -1 ? curEdge.length : 0;
    }
    const sPos = Math.max(curEdge.trimStart + 6, Math.min(curEdge.length - curEdge.trimEnd - 6, curS - rem));
    return { edge: curEdge, samp: map.graph.sampleEdgeAtS(curEdge, sPos) };
  };
  for (const cam of map.speedCameras) {
    const c = roadside(map, cam.edgeId, cam.edgeS, -1, 0);
    const edge = map.graph.getEdge(cam.edgeId);
    const halfW = edge ? edge.asphaltHalfWidth : 6.6;
    const inTunnel = cam.edgeId.includes("tunnel");
    const poleOff = halfW + 1.4;
    const poleX = c.x + c.rx * poleOff, poleZ = c.z + c.rz * poleOff;
    const baseY = c.y - 0.3;
    const poleH = inTunnel ? 3.6 : 5.6;
    box(`${cam.id}_scPole`, 0.34, poleH, 0.34, poleX, baseY + poleH / 2, poleZ, c.yaw, "#9aa4ae");
    // Yellow camera-enforcement plate facing oncoming traffic cleanly (SignAtlas plane)
    signPlane(
      `${cam.id}_scPlate`, 1.25, 1.25,
      poleX - c.tx * 0.28, baseY + 2.55, poleZ - c.tz * 0.28,
      c.yaw,
      `scwarn:${cam.limitKmh}`,
      (ctx, w, h) => {
        ctx.fillStyle = "#f6c51b"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#16191c"; ctx.lineWidth = 7; ctx.strokeRect(6, 6, w - 12, h - 12);
        ctx.fillStyle = "#14171a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        fitFont(ctx, "測速", w - 24, 42, 20, CJK_FONT);
        ctx.fillText("測速", w / 2, h * 0.38);
        fitFont(ctx, `速限 ${cam.limitKmh}`, w - 24, 22, 14, CJK_FONT);
        ctx.fillText(`速限 ${cam.limitKmh}`, w / 2, h * 0.72);
      },
      false,
      true,
    );
    if (!inTunnel && edge) {
      const armLen = poleOff + edge.laneWidth * 0.56;
      box(`${cam.id}_scArm`, armLen + 1.2, 0.22, 0.22, poleX - c.rx * ((armLen + 1.2) / 2 - 0.2), baseY + poleH - 0.15, poleZ - c.rz * ((armLen + 1.2) / 2 - 0.2), c.yaw, "#9aa4ae");
      const camX = c.x + c.rx * edge.laneWidth * 0.56, camZ = c.z + c.rz * edge.laneWidth * 0.56;
      // Housing long axis along the road, lens aimed at oncoming (+1 travel) traffic
      box(`${cam.id}_scHousing`, 0.55, 0.38, 1.05, camX, baseY + poleH - 0.55, camZ, c.yaw, "#e8ebee");
      box(`${cam.id}_scLens`, 0.38, 0.25, 0.10, camX - c.tx * 0.55, baseY + poleH - 0.55, camZ - c.tz * 0.55, c.yaw, "#14181f", true);
      box(`${cam.id}_scHood`, 0.64, 0.08, 0.72, camX - c.tx * 0.10, baseY + poleH - 0.30, camZ - c.tz * 0.10, c.yaw, "#d5dbe0");
    } else {
      const camX = poleX - c.rx * 0.9, camZ = poleZ - c.rz * 0.9;
      box(`${cam.id}_scHousing`, 0.55, 0.38, 1.05, camX, baseY + poleH - 0.3, camZ, c.yaw, "#e8ebee");
      box(`${cam.id}_scLens`, 0.38, 0.25, 0.10, camX - c.tx * 0.55, baseY + poleH - 0.3, camZ - c.tz * 0.55, c.yaw, "#14181f", true);
    }

    // 警52 yellow diamond advance warning 200–250 m upstream along the road spline
    if (edge) {
      const up = upstreamSample(edge, cam.edgeS, 225);
      const wSamp = up.samp;
      const wEdge = up.edge;
      const sideOff = wEdge.asphaltHalfWidth + wEdge.shoulderWidth + 1.15;
      const wx = wSamp.x + wSamp.rx * sideOff;
      const wz = wSamp.z + wSamp.rz * sideOff;
      const wy = clampedY(wx, wz, wSamp.y, 0.7);
      const post = MeshBuilder.CreateCylinder(`${cam.id}_w52Post`, {
        diameter: 0.082, height: P11_WARNING_SIGN.poleHeightM, tessellation: 6,
      }, scene);
      post.position.set(wx, wy + P11_WARNING_SIGN.poleHeightM * 0.5, wz);
      bakeHexToVertex(post, "#aab2b8", scene);
      solidParts.push(post);
      signPlane(
        `${cam.id}_w52Sign`, P11_WARNING_SIGN.diamondSizeM, P11_WARNING_SIGN.diamondSizeM,
        wx - wSamp.tx * 0.09, wy + P11_WARNING_SIGN.mountCenterM, wz - wSamp.tz * 0.09,
        yawForNormal(-wSamp.tx, -wSamp.tz),
        `w52:${cam.limitKmh}`,
        (ctx, w, h) => {
          // Yellow Taiwan warning diamond with black diamond inner border & chord-fitted lettering
          ctx.fillStyle = "#f6c51b"; ctx.fillRect(0, 0, w, h);
          const inset = 9;
          ctx.strokeStyle = "#14171a";
          ctx.lineWidth = 4.5;
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(w * 0.5, inset);
          ctx.lineTo(w - inset, h * 0.5);
          ctx.lineTo(w * 0.5, h - inset);
          ctx.lineTo(inset, h * 0.5);
          ctx.closePath();
          ctx.stroke();

          // Available horizontal chord width inside the black inner border at canvas row y
          const innerR = w * 0.5 - inset - 5;
          const chordAt = (y: number) => Math.max(24, 2 * (innerR - Math.abs(y - h * 0.5)) - 6);

          ctx.fillStyle = "#14171a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const y1 = h * 0.34;
          fitFont(ctx, "警52", chordAt(y1), 22, 12, CJK_FONT);
          ctx.fillText("警52", w * 0.5, y1);

          const y2 = h * 0.51;
          fitFont(ctx, "前有測速照相", chordAt(y2), 16, 10, CJK_FONT);
          ctx.fillText("前有測速照相", w * 0.5, y2);

          const y3 = h * 0.68;
          const limTxt = `速限 ${cam.limitKmh}`;
          fitFont(ctx, limTxt, chordAt(y3), 16, 10, CJK_FONT);
          ctx.fillText(limTxt, w * 0.5, y3);
        },
        true,
      );
      speedWarnings.push({
        cameraId: cam.id,
        x: wSamp.x, y: wSamp.y, z: wSamp.z,
        yaw: wSamp.yaw,
        limitKmh: cam.limitKmh,
        distanceM: 225,
      });
    }
  }

  // Signature 台11線 average-speed zone (區間測速): entry & exit gantries + signs
  const avgSpeedZones: AvgSpeedZoneDef[] = [];
  let avgGantrySignCount = 0;
  let avgGantryTrussCount = 0;
  let avgGantryTrussMembers = 0;
  let avgGantrySpanM = 0;
  let avgWarningSigns = 0;
  {
    const zEdge = map.graph.getEdge("e_ta11_fengbin_shitiping") ?? map.graph.edges[0];
    const entryS = Math.round(zEdge.length * 0.29);
    const exitS = Math.round(zEdge.length * 0.84);
    const entrySamp = map.graph.sampleEdgeAtS(zEdge, entryS);
    const exitSamp = map.graph.sampleEdgeAtS(zEdge, exitS);
    const limitKmh = 60;
    const id = "avg-ta11-fengbin";
    avgSpeedZones.push({
      id, labelZh: "台11線 豐濱—石梯坪 區間測速", edgeId: zEdge.id,
      entryS, exitS, limitKmh, direction: 1,
      entryX: entrySamp.x, entryY: entrySamp.y, entryZ: entrySamp.z,
      exitX: exitSamp.x, exitY: exitSamp.y, exitZ: exitSamp.z,
    });
    for (const [tag, smp, isEntry] of [["entry", entrySamp, true], ["exit", exitSamp, false]] as [string, typeof entrySamp, boolean][]) {
      const halfW = zEdge.asphaltHalfWidth;
      const spanM = halfW * 2 + 3.6;
      avgGantrySpanM = Math.max(avgGantrySpanM, spanM);
      const lx = smp.x + smp.rx * (halfW + 1.6);
      const lz = smp.z + smp.rz * (halfW + 1.6);
      const rx = smp.x + smp.lx * (halfW + 1.6);
      const rz = smp.z + smp.lz * (halfW + 1.6);
      for (const sgn of [-1, 1]) {
        const px = sgn < 0 ? lx : rx, pz = sgn < 0 ? lz : rz;
        box(`${id}_${tag}Pole${sgn}`, 0.50, 9.0, 0.50, px, smp.y + 4.5, pz, smp.yaw, "#7c8790");
        // Concrete pier plinth + hazard collar at gantry leg
        box(`${id}_${tag}PoleBase${sgn}`, 0.86, 0.62, 0.86, px, smp.y + 0.30, pz, smp.yaw, "#9da4a8");
        box(`${id}_${tag}PoleBand${sgn}`, 0.54, 0.75, 0.54, px, smp.y + 1.35, pz, smp.yaw, "#e2b02a");
        // Diagonal knee braces tying leg into truss chord
        const brace = box(`${id}_${tag}PoleBrace${sgn}`, 2.5, 0.16, 0.16,
          px + (sgn < 0 ? smp.rx * 0.72 : -smp.rx * 0.72), smp.y + 8.18,
          pz + (sgn < 0 ? smp.rz * 0.72 : -smp.rz * 0.72), smp.yaw, "#78838c");
        brace.rotation.z = sgn < 0 ? -0.62 : 0.62;
      }
      // Phase 11: REAL overhead 區間測速 galvanized steel Warren-truss gantry spanning all lanes!
      const trussMembers = computeAverageSpeedTrussMembers(spanM, 7.95, 0.92);
      for (let mi = 0; mi < trussMembers.length; mi++) {
        const mem = trussMembers[mi];
        const mx = smp.x + smp.rx * mem.x;
        const mz = smp.z + smp.rz * mem.x;
        const mb = box(`${id}_${tag}Truss${mi}`, mem.w, mem.h, 0.14, mx, smp.y + mem.y, mz, smp.yaw, mi % 2 === 0 ? "#7d8890" : "#8c969e");
        mb.rotation.z = mem.angleRad;
        // Bolted gusset plates at every truss panel joint
        if (mi < 2) {
          box(`${id}_${tag}TrussPlate${mi}`, 0.62, 0.62, 0.20, mx, smp.y + mem.y, mz, smp.yaw, "#5f6a72");
        }
      }
      avgGantryTrussCount++;
      avgGantryTrussMembers += trussMembers.length;
      // Longitudinal maintenance catwalk handrail atop the truss
      box(`${id}_${tag}CatwalkRail`, spanM - 0.5, 0.07, 0.07, smp.x, smp.y + 8.72, smp.z, smp.yaw, "#6d7880");
      // Double camera housings + flashing amber warning beacons below the truss
      for (const lane of [-0.48, 0.48]) {
        const cx = smp.x + smp.lx * (halfW * lane);
        const cz = smp.z + smp.lz * (halfW * lane);
        box(`${id}_${tag}Cam${lane}`, 0.52, 0.34, 0.92, cx, smp.y + 7.08, cz, smp.yaw, "#e5eaee");
        box(`${id}_${tag}CamHood${lane}`, 0.60, 0.07, 0.80, cx, smp.y + 7.29, cz, smp.yaw, "#cfd6da");
        box(`${id}_${tag}Lens${lane}`, 0.34, 0.22, 0.08, cx + smp.tx * 0.49, smp.y + 7.08, cz + smp.tz * 0.49, smp.yaw, "#151a20", true);
      }
      // Overhead amber beacon pair + radar flash unit on gantry end
      for (const sgn of [-1, 1]) {
        const bx = smp.x + smp.rx * sgn * (halfW + 1.35);
        const bz = smp.z + smp.rz * sgn * (halfW + 1.35);
        sphere(`${id}_${tag}Beacon${sgn}`, 0.30, bx, smp.y + 8.98, bz, "#ffae14", true);
      }
      // Upstream realistic 警52 advance warning diamond (前有區間測速) 55 m before the entry gantry
      if (isEntry) {
        const wS = Math.max(zEdge.trimStart + 4, entryS - 46);
        const wSamp = map.graph.sampleEdgeAtS(zEdge, wS);
        const wOff = halfW + 1.4;
        const wx = wSamp.x + wSamp.rx * wOff;
        const wz = wSamp.z + wSamp.rz * wOff;
        const wy = wSamp.y;
        const wpost = MeshBuilder.CreateCylinder(`${id}_avgWarnPost`, {
          diameter: 0.082, height: P11_WARNING_SIGN.poleHeightM, tessellation: 6,
        }, scene);
        wpost.position.set(wx, wy + P11_WARNING_SIGN.poleHeightM * 0.5, wz);
        bakeHexToVertex(wpost, "#aab2b8", scene);
        solidParts.push(wpost);
        signPlane(
          `${id}_avgWarnSign`, P11_WARNING_SIGN.diamondSizeM, P11_WARNING_SIGN.diamondSizeM,
          wx - wSamp.tx * 0.09, wy + P11_WARNING_SIGN.mountCenterM, wz - wSamp.tz * 0.09,
          yawForNormal(-wSamp.tx, -wSamp.tz),
          `avgwarn:${limitKmh}`,
          (ctx, w, h) => {
            ctx.fillStyle = "#f6c51b"; ctx.fillRect(0, 0, w, h);
            const inset = 9;
            ctx.strokeStyle = "#14171a"; ctx.lineWidth = 4.5; ctx.lineJoin = "round";
            ctx.beginPath(); ctx.moveTo(w * 0.5, inset); ctx.lineTo(w - inset, h * 0.5);
            ctx.lineTo(w * 0.5, h - inset); ctx.lineTo(inset, h * 0.5); ctx.closePath(); ctx.stroke();
            const innerR = w * 0.5 - inset - 5;
            const chordAt = (y: number) => Math.max(24, 2 * (innerR - Math.abs(y - h * 0.5)) - 6);
            ctx.fillStyle = "#14171a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            fitFont(ctx, "警52", chordAt(h * 0.32), 22, 12, CJK_FONT);
            ctx.fillText("警52", w * 0.5, h * 0.32);
            fitFont(ctx, "前有區間測速", chordAt(h * 0.52), 16, 10, CJK_FONT);
            ctx.fillText("前有區間測速", w * 0.5, h * 0.52);
            fitFont(ctx, `速限 ${limitKmh}`, chordAt(h * 0.70), 16, 10, CJK_FONT);
            ctx.fillText(`速限 ${limitKmh}`, w * 0.5, h * 0.70);
          },
          true,
        );
        avgWarningSigns++;
      }
      const drawAvgSign = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.fillStyle = "#f6c51b"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#15181b"; ctx.lineWidth = 7; ctx.strokeRect(5, 5, w - 10, h - 10);
        ctx.fillStyle = "#15181b"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const zh = isEntry ? `區間測速 起點 · 速限 ${limitKmh}` : `區間測速 終點 · 平均 ${limitKmh}`;
        fitFont(ctx, zh, w - 24, 26, 14, CJK_FONT);
        ctx.fillText(zh, w / 2, h * 0.38);
        const en = isEntry ? "AVERAGE SPEED CAMERA · ENTRY" : "AVERAGE SPEED CAMERA · EXIT";
        fitFont(ctx, en, w - 24, 14, 9, "system-ui,sans-serif");
        ctx.fillText(en, w / 2, h * 0.74);
      };
      // Double-sided gantry banners (front faces oncoming +tangent traffic; reverse faces -tangent traffic)
      // with solid metal backing plates between so the gantry is never an empty signless black frame.
      // Vertical sign mounting posts rising from truss top chords to the overhead signboard
      for (const sgn of [-1, 1]) {
        box(`${id}_${tag}SignPost${sgn}`, 0.14, 1.65, 0.14,
          smp.x + smp.rx * sgn * 2.35, smp.y + 9.02, smp.z + smp.rz * sgn * 2.35, smp.yaw, "#7a858c");
      }
      avgGantrySignCount++;
      signPlane(
        `${id}_${tag}SignF`, 5.4, 1.25,
        smp.x - smp.tx * 0.07, smp.y + 9.55, smp.z - smp.tz * 0.07,
        yawForNormal(-smp.tx, -smp.tz),
        `avgzone:${tag}:${limitKmh}`,
        drawAvgSign,
      );
      avgGantrySignCount++;
      signPlane(
        `${id}_${tag}SignR`, 5.4, 1.25,
        smp.x + smp.tx * 0.07, smp.y + 9.55, smp.z + smp.tz * 0.07,
        yawForNormal(smp.tx, smp.tz),
        `avgzone:${tag}:${limitKmh}:rev`,
        drawAvgSign,
      );
    }
  }

  // =========================================================================
  // 6) FUEL-STATION LED PRICE TOTEMS (DynamicTexture SignAtlas)
  // =========================================================================
  for (const fs of map.fuelStations) {
    const edge = map.graph.getEdge(fs.edgeId);
    const roadYaw = edge ? fs.yaw : 0;
    const tx = Math.sin(roadYaw), tz = Math.cos(roadYaw);
    // Roadside pole on the shoulder just in front of the station pad (clear of the driving lane)
    const shoulderLat = edge ? edge.asphaltHalfWidth + edge.shoulderWidth + 1.6 : 8.2;
    const inwardFromStation = Math.max(2.0, (fs.offsetM ?? 17.5) - shoulderLat);
    const alongOff = 12;
    const txp = fs.x - fs.outward.x * inwardFromStation + tx * alongOff;
    const tzp = fs.z - fs.outward.z * inwardFromStation + tz * alongOff;
    const ty = clampedY(txp, tzp, fs.y, 0.8);
    box(`${fs.id}_totem`, 0.55, 5.15, 0.55, txp, ty + 2.42, tzp, roadYaw, "#14539a");
    // Phase 12 WP12.2: removed crooked grey base plank under price totem; pole grounded flush at terrain.
    const price = stationFuelPriceNTperLitre(fs.id);
    const drawTotemLed = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        ctx.fillStyle = "#071018"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#33b5e5"; ctx.lineWidth = 6; ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = "#ffd447"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
        ctx.font = `bold 24px ${CJK_FONT}`;
        ctx.fillText("超級柴油", 14, h * 0.28);
        ctx.textAlign = "right";
        ctx.fillStyle = "#9fe8ff"; ctx.font = "bold 12px system-ui,sans-serif";
        ctx.fillText("SUPER DIESEL", w - 14, h * 0.28);
        ctx.textAlign = "center";
        ctx.fillStyle = "#7dff9e";
        const priceTxt = `NT$ ${price.toFixed(1)}/L`;
        fitFont(ctx, priceTxt, w - 24, 40, 22, "ui-monospace,monospace");
        ctx.fillText(priceTxt, w * 0.5, h * 0.68);
    };
    // Double-sided LED price board so the totem reads from both travel directions.
    signPlane(
      `${fs.id}_totemLedA`, 2.6, 1.55,
      txp - tx * 0.32, ty + 4.35, tzp - tz * 0.32,
      yawForNormal(-tx, -tz),
      `fuelprice:${price.toFixed(1)}`, drawTotemLed,
    );
    signPlane(
      `${fs.id}_totemLedB`, 2.6, 1.55,
      txp + tx * 0.32, ty + 4.35, tzp + tz * 0.32,
      yawForNormal(tx, tz),
      `fuelprice:${price.toFixed(1)}`, drawTotemLed,
    );
    fuelTotemCount++;
  }

  // =========================================================================
  // MERGE INTO FEW DRAWS
  // =========================================================================
  const mergeList = (list: Mesh[], name: string): Mesh | null => {
    if (list.length === 0) return null;
    // Ensure all share the first material; bakeHexToVertex guarantees shared vertex mats
    for (const m of list) m.computeWorldMatrix(true);
    const merged = list.length > 1 ? Mesh.MergeMeshes(list, true, true, undefined, false, false) : list[0];
    if (merged) {
      merged.name = name;
      merged.isPickable = false;
      merged.receiveShadows = name !== "poiNightMarketGlow";
    }
    return merged;
  };
  const solidMerged = mergeList(solidParts, "poiSolidMerged");
  const emissiveMerged = mergeList(emissiveParts, "poiEmissiveMerged");
  const signsMerged = mergeList(signPlanes, "poiSignAtlasMerged");
  const signBacksMerged = mergeList(signBackParts, "poiSignBacksMerged");
  if (signBacksMerged) signBacksMerged.material = signBackMetalMat;
  const nightLightsMerged = mergeList(nightLightParts, "poiNightMarketLights");
  if (nightLightsMerged) {
    // Reuse the warm sodium ceiling-light material already owned by 玉長隧道 so
    // paper lanterns & festoon bulbs bloom bright gold at night (no extra material).
    nightLightsMerged.material = getTunnelLightMaterial(scene);
  }
  const crowdMerged = mergeList(crowdParts, "poiNightMarketPatrons");
  if (crowdMerged) {
    // Phase 14 WP14.1: merged 180-tri faceted low-poly human silhouettes (4 poses).
    crowdMerged.material = getLowPolyHumanMaterial(scene);
    crowdMerged.useVertexColors = true;
    crowdMerged.receiveShadows = false;
  }
  const glowMerged = mergeList(nightGlowParts, "poiNightMarketGlow");
  const mergeLightbars = (list: Mesh[], name: string): Mesh | null => {
    if (list.length === 0) return null;
    for (const m of list) m.computeWorldMatrix(true);
    const m = list.length > 1 ? Mesh.MergeMeshes(list, true, true, undefined, false, false) : list[0];
    if (m) { m.name = name; m.isPickable = false; m.isVisible = false; }
    return m;
  };
  const blueMesh = mergeLightbars(policeLightbarsBlue, "poiPoliceLightBlue");
  const redMesh = mergeLightbars(policeLightbarsRed, "poiPoliceLightRed");

  // Start with night-market extras hidden (daytime 10:15 boot)
  if (nightLightsMerged) nightLightsMerged.setEnabled(false);
  if (crowdMerged) crowdMerged.setEnabled(false);
  if (glowMerged) glowMerged.setEnabled(false);
  void Color3;

  let alertOn = false;
  let clockHours = 10.25;
  let marketOpen = false;
  const applyMarketOpen = (open: boolean) => {
    if (open === marketOpen) return;
    marketOpen = open;
    for (const nm of nightMarkets) nm.open = open;
    if (nightLightsMerged) nightLightsMerged.setEnabled(open);
    if (crowdMerged) crowdMerged.setEnabled(open);
    if (glowMerged) glowMerged.setEnabled(open);
  };

  const snapshotState = (): PoiStateSnapshot => ({
    nightMarketOpen: marketOpen,
    nightMarketCanopySections,
    clockHours,
    lanternCount,
    glowPoolCount,
    patronCount,
    vendorSignCount,
    speedWarningCount: speedWarnings.length,
    avgSpeedZoneCount: avgSpeedZones.length,
    policeCarTriCount,
    policeLivery: [...policeLivery],
    fuelTotemCount,
    signBackCount: signBackParts.length,
    avgGantrySignCount,
    nightMarketStalls: nightMarketStallCount,
    nightMarketArches: nightMarketArchCount,
    nightMarketFrontageCount,
    nightMarketPatronCards,
    nightMarketScooters: nightMarketScooters.length,
    nightMarketGlowOnRoad: true,
    nightMarketPlazaDepthM: nightMarketPlazaDepth,
    nightMarketTables,
    nightMarketVendorCards,
    speedWarningSignSizeM: P11_WARNING_SIGN.diamondSizeM,
    speedWarningPoleHeightM: P11_WARNING_SIGN.poleHeightM,
    avgGantryTrussCount,
    avgGantryTrussMembers,
    avgGantryTrussSpanM: +avgGantrySpanM.toFixed(2),
    avgWarningSigns,
    nightMarketArcadeModules,
    nightMarketArcadeLightboxes,
    nightMarketArcadeLanterns,
    lowPolyHumanCount,
    lowPolyHumanTrianglesPerFigure: LOW_POLY_HUMAN_TRIS,
    lowPolyHumanBoxCount: LOW_POLY_HUMAN_BOXES,
    lowPolyHumanPoseCount: 4,
    crowdTriangleCount: lowPolyHumanCount * LOW_POLY_HUMAN_TRIS,
    crowdMaterialName: crowdMerged?.material?.name ?? "",
  });

  return {
    restAreas,
    tolls,
    checkpoints,
    nightMarkets,
    nightMarketScooters,
    speedWarnings,
    avgSpeedZones,
    setPoliceAlert(on: boolean) {
      alertOn = on;
      if (!on && blueMesh) blueMesh.isVisible = false;
      if (!on && redMesh) redMesh.isVisible = false;
    },
    setClockHours(hours: number) {
      if (!Number.isFinite(hours)) return;
      clockHours = ((hours % 24) + 24) % 24;
      // Night markets come alive 17:30–23:30
      applyMarketOpen(clockHours >= 17.5 && clockHours <= 23.5);
    },
    getState: snapshotState,
    update(timeSec: number) {
      if (!alertOn) return;
      const phase = Math.floor(timeSec * 4) % 2 === 0;
      if (blueMesh) blueMesh.isVisible = phase;
      if (redMesh) redMesh.isVisible = !phase;
    },
    async loadPoliceCruiser(assetManager: AssetManager) {
      const container = await assetManager.loadGlb("assets/models/police-cruiser.glb");
      const atlasMat = getPhase8AtlasMaterial(scene, "vehicle").material;
      let maxTris = 0;
      for (const pose of policeCarPoses) {
        const inst = container.instantiateModelsToScene((n) => `policeGlb_${pose.id}_${n}`, false);
        const carRoot = new TransformNode(`${pose.id}_policeCarRoot`, scene);
        carRoot.position.set(pose.x, pose.y, pose.z);
        carRoot.rotation.y = pose.yaw;
        const wrap = new TransformNode(`${pose.id}_policeWrap`, scene);
        wrap.rotationQuaternion = new Quaternion(0, 1, 0, 0);
        wrap.scaling.set(1, 1, -1);
        wrap.parent = carRoot;
        let tris = 0;
        for (const r of inst.rootNodes) {
          const all = [r, ...r.getDescendants(false)];
          for (const node of all) {
            if (!(node instanceof Mesh) || node.getTotalVertices() === 0) continue;
            const pname = node.parent?.name ?? "";
            if (!(node.name.includes("VehicleBody") || node.name.includes("VehicleTrim") || pname.includes("VehicleBody") || pname.includes("VehicleTrim"))) continue;
            if (node.material && node.material !== atlasMat) node.material.dispose(false, false);
            node.material = atlasMat;
            node.useVertexColors = true;
            node.parent = wrap;
            node.isPickable = false;
            node.receiveShadows = true;
            tris += Math.floor((node.getIndices()?.length ?? 0) / 3);
            policeCarMeshes.push(node);
          }
        }
        maxTris = Math.max(maxTris, tris);
        for (const r of inst.rootNodes) {
          if (!r.isDisposed() && r !== wrap) r.dispose(false, false);
        }
      }
      policeCarTriCount = maxTris;
    },
    dispose() {
      for (const m of [
        solidMerged, emissiveMerged, signsMerged, signBacksMerged, nightLightsMerged, crowdMerged, glowMerged,
        blueMesh, redMesh, ...policeCarMeshes,
      ]) m?.dispose();
    },
  };
}
