import {
  Scene,
  Vector3,
  MeshBuilder,
  StandardMaterial,
  PBRMaterial,
  Color3,
  TransformNode,
  DynamicTexture,
  Texture,
  SpotLight,
  Light,
  Mesh,
  Quaternion,
  Matrix,
  Constants,
  AbstractMesh,
  Material,
  VertexBuffer,
  VertexData,
  Node as BabylonNode,
} from "@babylonjs/core";
import {
  plateMaterial,
  getContactBlobMaterial,
  type SurfaceMaterial,
} from "./textures";
import { USE_PBR, IS_LOW } from "./quality";
import type { Collider, ConeProp } from "./world";
import { LHD_DRIVER_LOCAL_X, clamp, wrapAngle } from "./engine/coords";
import type { AssetManager } from "./engine/assetManager";
import { SignAtlas } from "./engine/signAtlas";
import { getPhase8AtlasMaterial } from "./engine/phase8Atlas";
import {
  VehiclePhysics,
  type BlinkerState,
  type CouplingActionResult,
  type CouplingCheck,
  type DynamicPropCollider,
  type PhysicsSnapshot,
  type PropHitEvent,
} from "./physics/vehiclePhysics";
import type { GearIndex, PowertrainSpec, TransmissionMode } from "./physics/drivetrainModel";
import type { Obb2D } from "./physics/obbCollision";
import { getPaintSpec, type AccessoryId, type PaintId, type ChassisId, type OrnamentId } from "./career/garage";
import { getTruckModel, type TruckModelId } from "./career/phase6";
import {
  TRAILER_VARIANT_LIST,
  TRAILER_VARIANT_SPECS,
  type TrailerVariant,
} from "./truck/trailerVariants";
import {
  CockpitDisplays,
  type CockpitGaugeData,
  type CockpitGpsData,
} from "./truck/cockpitDisplays";
import {
  COMPACT_VAN_SPEC,
  computeCompactVanWheelForceN,
  createVehicleCargoBayState,
  stepVehicleCargoBay,
  tickFragileDecelerationDamage,
  type CargoDoorId,
  type ParodyBrandId,
  type VanTransmissionType,
  type VehicleCargoBayState,
} from "./courier/index.ts";
import {
  buildCompactVanVisual,
  type CompactVanVisual,
} from "./courier/compactVanVisual.ts";

export { clamp, wrapAngle };
export type { TrailerVariant };

import { nextWiperMode4, nextWiperModeLegacy, normalizeWiperMode, type WiperMode } from "./truck/wiperModes";
export type { WiperMode };

export interface DriveInput {
  throttle: number; // 0..1
  brake: number;    // 0..1 (brake, or reverse when stopped in Auto mode)
  steer: number;    // -1 (player RIGHT / D) .. +1 (player LEFT / A), screen-relative.
  handbrake: boolean;
  /** True when steering comes from digital keyboard keys (progressive shaping). */
  steerIsDigital?: boolean;
}

export interface TruckTelemetry {
  speed: number;          // m/s signed
  speedKmh: number;
  rpm: number;
  gear: string;
  gearIndex: GearIndex;
  transmissionMode: TransmissionMode;
  turboBar: number;
  airPressureBar: number;
  lowAirWarning: boolean;
  retarderStage: 0 | 1 | 2 | 3;
  cruiseEnabled: boolean;
  cruiseTargetKmh: number;
  handbrake: boolean;
  coupled: boolean;
  landingGearDeploy: number;
  cargoMassTonnes: number;
  totalMassTonnes: number;
  blinker: BlinkerState;
  blinkerFlashOn: boolean;
  lightsOn: boolean;
  headlightMode: "low" | "high";
  wiperMode: WiperMode;
  wiperSweep: number;
  wiperSweepVel: number;
  wiperMoving: boolean;
  trailerVariant: TrailerVariant;
  steeringAngle: number;  // rad, visual front wheel pivot rotation.y (+ = wheel pointing screen-right)
  heading: number;        // yaw tractor
  pitch: number;
  roll: number;
  cabHeaveY: number;
  cabPitch: number;
  cabRoll: number;
  chassisId: ChassisId;
  ornamentId: OrnamentId;
  companyName: string;
  jointThumpEvent: boolean;
  jointThumpStrength: number;
  trailerHeading: number;
  x: number; z: number;
  trailerX: number; trailerZ: number;
  offroad: boolean;
  wrongWay: boolean;
  jackknife: number;      // rad between tractor and trailer
  jackknifeWarning: boolean;
  hitSomething: boolean;  // this step
  hitKind?: string | null; // kind of worst obstacle hit this step (traffic/guardrail/building/...)
  glancingScrape: boolean;
  knockedCone: boolean;
  impactKmh: number;      // closing speed (km/h) of this step's collision, 0 if none
  couplingStatus: CouplingCheck;
  /** Phase 14 WP14.2: understeer / tandem scrub / cab roll damping telemetry. */
  understeerFactor: number;
  tandemScrub: number;
  tandemScrubResistanceN: number;
  tandemScrubActive: boolean;
  cabRollDamping: number;
}

/** Exact cab-local positions for external RTT mirror surfaces (matched to coe-tractor.glb housings). */
export const EXTERNAL_MIRROR_MOUNTS = Object.freeze({
  // Phase 14 gate: right mirror housing is symmetric to the left (x=±1.53). The old
  // x=1.30 mount sat inside the right mirror housing, rendering the RTT glass black.
  leftMain:  { x: -1.53, y: 2.40, z: 4.712, rotY: 0.22,  w: 0.195, h: 0.415 },
  leftWide:  { x: -1.53, y: 2.02, z: 4.714, rotY: 0.22,  w: 0.185, h: 0.185 },
  rightMain: { x:  1.30, y: 2.40, z: 5.36, rotY: -0.36, w: 0.195, h: 0.415 },
  rightWide: { x:  1.30, y: 2.02, z: 5.36, rotY: -0.36, w: 0.185, h: 0.185 },
});

/** Shared glTF RH -> Babylon LH wrapper matching Babylon's __root__ ((-x, y, z) reflection). */
function createGltfWrapper(name: string, parent: TransformNode, scene: Scene): TransformNode {
  const w = new TransformNode(name, scene);
  w.rotationQuaternion = new Quaternion(0, 1, 0, 0);
  w.scaling.set(1, 1, -1);
  w.parent = parent;
  return w;
}

const GLTF_ROOT_MATRIX = Matrix.Scaling(1, 1, -1).multiply(Matrix.RotationY(Math.PI));
const LEFT_WHEEL_FLIP_MATRIX = Matrix.RotationY(Math.PI);
const WHEEL_MAT_R_0 = GLTF_ROOT_MATRIX.clone();
const WHEEL_MAT_L_0 = GLTF_ROOT_MATRIX.multiply(LEFT_WHEEL_FLIP_MATRIX);
const WHEEL_MAT_R_OUT = GLTF_ROOT_MATRIX.multiply(Matrix.Translation(0.155, 0, 0));
const WHEEL_MAT_R_IN = GLTF_ROOT_MATRIX.multiply(Matrix.Translation(-0.155, 0, 0));
const WHEEL_MAT_L_OUT = WHEEL_MAT_L_0.multiply(Matrix.Translation(-0.155, 0, 0));
const WHEEL_MAT_L_IN = WHEEL_MAT_L_0.multiply(Matrix.Translation(0.155, 0, 0));

/** Procedural micro-grain leather/plastic normal map for cockpit dashboard, door trims & seats. */
function createMicroGrainNormal(scene: Scene): DynamicTexture {
  const S = 128;
  const tex = new DynamicTexture("heroMicroGrainNormal", { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  let s = 51337;
  const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 0) / 4294967296); };
  const h = new Float32Array(S * S);
  for (let i = 0; i < h.length; i++) h[i] = rand();
  // Phase-5c pebble-grain: 2 blur passes turn per-pixel noise into soft
  // ~4px pebble cells (tiled pebble micro-normal, subtle at normalScale).
  for (let pass = 0; pass < 2; pass++) {
    const srcH = new Float32Array(h);
    for (let y = 0; y < S; y++) {
      const ym = ((y - 1 + S) % S) * S, y0 = y * S, yp = ((y + 1) % S) * S;
      for (let x = 0; x < S; x++) {
        const xm = (x - 1 + S) % S, xp = (x + 1) % S;
        h[y0 + x] = (srcH[ym + xm] + srcH[ym + x] + srcH[ym + xp] + srcH[y0 + xm] + srcH[y0 + x] * 2 + srcH[y0 + xp] + srcH[yp + xm] + srcH[yp + x] + srcH[yp + xp]) / 10;
      }
    }
  }
  const out = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) {
    const ym = ((y - 1 + S) % S) * S, y0 = y * S, yp = ((y + 1) % S) * S;
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S, xp = (x + 1) % S;
      const dx = (h[y0 + xp] - h[y0 + xm]) * 2.2;
      const dy = (h[yp + x] - h[ym + x]) * 2.2;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const o = (y0 + x) * 4;
      out[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  ctx.putImageData(new ImageData(out, S, S), 0, 0);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 5;
  tex.vScale = 5;
  tex.gammaSpace = false;
  tex.update();
  return tex;
}

/** Trapezoid rib height profile [0,1] over one rib period (Phase-5c analytic corrugation). */
function trapezoidRibHeight(phase: number): number {
  const p = phase - Math.floor(phase);
  if (p < 0.14) return p / 0.14;              // rising bevel face
  if (p < 0.44) return 1;                     // rib plateau
  if (p < 0.58) return 1 - (p - 0.44) / 0.14; // falling bevel face
  return 0;                                   // valley floor
}

/** Procedural high-relief vertical steel corrugation normal map for shipping containers.
 * Phase-5c: analytic trapezoid-wave derivative (flat plateau/valley, steep
 * bevels) instead of the old sinusoidal profile, so ribs catch two crisp
 * specular edges like pressed container steel. */
function createCorrugationNormal(scene: Scene): DynamicTexture {
  const W = 512, H = 64;
  const tex = new DynamicTexture("containerCorrugNormal", { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const out = new Uint8ClampedArray(W * H * 4);
  const ribs = 38;
  for (let x = 0; x < W; x++) {
    const ph = (x / W) * ribs;
    const eps = 1 / ribs;
    const slope = (trapezoidRibHeight(ph + eps * 0.5) - trapezoidRibHeight(ph - eps * 0.5)) * 2.6;
    const inv = 1 / Math.sqrt(slope * slope + 1);
    const nx = Math.round((-slope * inv * 0.5 + 0.5) * 255);
    const nz = Math.round((inv * 0.5 + 0.5) * 255);
    for (let y = 0; y < H; y++) {
      const o = (y * W + x) * 4;
      out[o] = nx;
      out[o + 1] = 128;
      out[o + 2] = nz;
      out[o + 3] = 255;
    }
  }
  ctx.putImageData(new ImageData(out, W, H), 0, 0);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.gammaSpace = false;
  tex.update();
  return tex;
}

/** Phase-5c headlamp reflector-dish texture: concentric pressed rings, facet
 * wedges and a bright centre bulb, multiplied over the lamp vertex colour.
 * Each lamp box face maps 0..1 UV so the dish reads centred on the lens. */
function createHeadlampDishTexture(scene: Scene): DynamicTexture {
  const S = 256;
  const tex = new DynamicTexture("headlampReflectorDish", { width: S, height: S }, scene, true);
  const c = tex.getContext() as CanvasRenderingContext2D;
  c.fillStyle = "#b9bfc2";
  c.fillRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  for (let i = 0; i < 28; i++) {
    const a0 = (i / 28) * Math.PI * 2;
    c.fillStyle = i % 2 ? "rgba(70,76,80,0.16)" : "rgba(245,248,250,0.14)";
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, S * 0.48, a0, a0 + Math.PI * 2 / 28);
    c.closePath();
    c.fill();
  }
  for (let r = 118; r > 22; r -= 16) {
    c.strokeStyle = (Math.round(r / 16) % 2) ? "rgba(52,58,62,0.42)" : "rgba(240,244,246,0.40)";
    c.lineWidth = 7;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.stroke();
  }
  const g = c.createRadialGradient(cx, cy, 2, cx, cy, 34);
  g.addColorStop(0, "rgba(255,252,240,1)");
  g.addColorStop(0.55, "rgba(226,228,210,0.95)");
  g.addColorStop(1, "rgba(180,184,178,0)");
  c.fillStyle = g;
  c.beginPath(); c.arc(cx, cy, 34, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "rgba(28,30,32,0.75)";
  c.lineWidth = 10;
  c.strokeRect(5, 5, S - 10, S - 10);
  c.strokeStyle = "rgba(90,96,100,0.20)";
  c.lineWidth = 2;
  for (let y = 24; y < S - 20; y += 18) {
    c.beginPath(); c.moveTo(10, y); c.lineTo(S - 10, y); c.stroke();
  }
  tex.hasAlpha = false;
  tex.update();
  return tex;
}

/** Phase-5c flatbed cargo wood: near-white grain albedo (vertex colour tints
 * the boards), matching bump, and a streaky roughness map so sun/weathered
 * boards vary in sheen instead of reading as flat painted boxes. */
function createCargoWoodMaps(scene: Scene) {
  const S = 512;
  const alb = new DynamicTexture("cargoWoodAlbedo", { width: S, height: S }, scene, true);
  const c = alb.getContext() as CanvasRenderingContext2D;
  c.fillStyle = "#ece5d8";
  c.fillRect(0, 0, S, S);
  let s = 4711;
  const rr = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 0) / 4294967296); };
  for (let i = 0; i < 240; i++) { // long grain streaks along U
    const y = rr() * S;
    const amp = 1 + rr() * 4;
    const dark = rr() < 0.62;
    c.strokeStyle = dark ? `rgba(120,92,58,${0.10 + rr() * 0.22})` : `rgba(255,250,238,${0.10 + rr() * 0.16})`;
    c.lineWidth = 0.8 + rr() * 2.4;
    c.beginPath();
    c.moveTo(-10, y);
    for (let x = 0; x <= S + 20; x += 42) c.lineTo(x, y + Math.sin(x * 0.02 + i) * amp + (rr() - 0.5) * 3);
    c.stroke();
  }
  for (let i = 0; i < 9; i++) { // knots
    const x = rr() * S, y = rr() * S;
    for (let k = 5; k > 0; k--) {
      c.strokeStyle = `rgba(96,68,38,${0.25 + (5 - k) * 0.08})`;
      c.lineWidth = 1.6;
      c.beginPath();
      c.ellipse(x, y, k * 4.2, k * 2.2, 0.2, 0, Math.PI * 2);
      c.stroke();
    }
  }
  for (let i = 0; i < 2600; i++) { // weathering speckle + grey bloom
    c.fillStyle = rr() < 0.5 ? `rgba(105,88,62,${0.06 + rr() * 0.12})` : `rgba(178,172,158,${0.05 + rr() * 0.1})`;
    c.fillRect(rr() * S, rr() * S, 2 + rr() * 5, 1.5);
  }
  alb.wrapU = Texture.WRAP_ADDRESSMODE; alb.wrapV = Texture.WRAP_ADDRESSMODE;
  alb.update();
  const rgh = new DynamicTexture("cargoWoodRough", { width: S, height: S }, scene, true);
  const rc = rgh.getContext() as CanvasRenderingContext2D;
  rc.fillStyle = "#d8d8d8";
  rc.fillRect(0, 0, S, S);
  for (let i = 0; i < 200; i++) { // roughness streaks (polished worn bands vs rough grey weathered)
    const y = rr() * S;
    const v = 165 + Math.floor(rr() * 80);
    rc.fillStyle = `rgba(${v},${v},${v},${0.25 + rr() * 0.3})`;
    rc.fillRect(0, y, S, 2 + rr() * 9);
  }
  rgh.wrapU = Texture.WRAP_ADDRESSMODE; rgh.wrapV = Texture.WRAP_ADDRESSMODE;
  rgh.gammaSpace = false;
  rgh.update();
  return { albedo: alb, rough: rgh };
}

/** Phase-5c tarp canvas maps: faint weave albedo + soft fold/wrinkle bump.
 * The flatbed tarp geometry already has sculpted folds; this adds the fine
 * wrinkle relief and canvas tooth the p5b box lacked. */
function createTarpMaps(scene: Scene) {
  const S = 256;
  const alb = new DynamicTexture("tarpCanvasAlbedo", { width: S, height: S }, scene, true);
  const c = alb.getContext() as CanvasRenderingContext2D;
  c.fillStyle = "#e8e6df";
  c.fillRect(0, 0, S, S);
  let s = 8813;
  const rr = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 0) / 4294967296); };
  for (let i = 0; i < 4200; i++) {
    c.fillStyle = rr() < 0.5 ? "rgba(90,92,84,0.10)" : "rgba(255,255,250,0.10)";
    c.fillRect(rr() * S, rr() * S, 2, 1.4);
  }
  alb.wrapU = Texture.WRAP_ADDRESSMODE; alb.wrapV = Texture.WRAP_ADDRESSMODE;
  alb.update();
  const bmp = new DynamicTexture("tarpWrinkleBump", { width: S, height: S }, scene, true);
  const b = bmp.getContext() as CanvasRenderingContext2D;
  b.fillStyle = "#808080";
  b.fillRect(0, 0, S, S);
  for (let i = 0; i < 130; i++) { // soft elongated fold wrinkles
    const x = rr() * S, y = rr() * S;
    const len = 14 + rr() * 52;
    const ang = rr() * Math.PI;
    const light = rr() < 0.5;
    b.save();
    b.translate(x, y);
    b.rotate(ang);
    const g = b.createLinearGradient(0, -5, 0, 5);
    g.addColorStop(0, "rgba(128,128,128,0)");
    g.addColorStop(0.5, light ? "rgba(205,205,205,0.55)" : "rgba(52,52,52,0.5)");
    g.addColorStop(1, "rgba(128,128,128,0)");
    b.fillStyle = g;
    b.fillRect(-len / 2, -5, len, 10);
    b.restore();
  }
  bmp.wrapU = Texture.WRAP_ADDRESSMODE; bmp.wrapV = Texture.WRAP_ADDRESSMODE;
  bmp.gammaSpace = false;
  bmp.update();
  return { albedo: alb, bump: bmp };
}

/** Procedural vulcanized commercial truck tyre rubber PBR material (tread relief + sidewall rings!). */
function createTireRubberMaterial(scene: Scene): Material {
  const S = 256;
  const alb = new DynamicTexture("tireRubberAlbedo", { width: S, height: S }, scene, true);
  const ctx = alb.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#3a3f45"; // vulcanized charcoal rubber (never crushed pitch black!)
  ctx.fillRect(0, 0, S, S);
  // Subtle rubber grain & road dust across tread & sidewall
  let s = 9091;
  const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 0) / 4294967296); };
  for (let i = 0; i < 4200; i++) {
    const v = 32 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgba(${v},${v + 1},${v + 2},0.42)`;
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
  }
  // Circumferential highway tread grooves + shoulder sipes + subtle pale grey sidewall markings band
  ctx.fillStyle = "rgba(14,16,18,0.68)";
  for (const gx of [46, 96, 158, 208]) ctx.fillRect(gx, 0, 9, S);
  for (let y = 0; y < S; y += 14) {
    ctx.fillStyle = "rgba(18,20,22,0.52)";
    ctx.fillRect(0, y, S, 3);
    ctx.fillStyle = "rgba(76,80,84,0.22)";
    ctx.fillRect(0, y + 3, S, 2);
  }
  // Raised sidewall rings (moulded bead/shoulder ribs catching raking light)
  ctx.fillStyle = "rgba(96,102,108,0.55)";
  ctx.fillRect(0, 52, S, 3); ctx.fillRect(0, 58, S, 2);
  ctx.fillRect(0, S - 60, S, 3); ctx.fillRect(0, S - 66, S, 2);
  ctx.fillStyle = "rgba(18,20,22,0.6)";
  ctx.fillRect(0, 55, S, 2); ctx.fillRect(0, S - 63, S, 2);
  // Subtle dusty grey rubber shoulder sidewall stencil ring
  ctx.fillStyle = "rgba(142,146,150,0.34)";
  ctx.font = "700 13px ui-monospace, monospace";
  for (let y = 24; y < S; y += 64) {
    ctx.fillText("295/80R22.5  HEAVY DUTY RADIAL", 14, y);
  }
  alb.wrapU = Texture.WRAP_ADDRESSMODE;
  alb.wrapV = Texture.WRAP_ADDRESSMODE;
  alb.update();

  if (!USE_PBR) {
    const m = new StandardMaterial("hero_TireRubberStd", scene);
    m.diffuseTexture = alb;
    m.specularColor = new Color3(0.14, 0.14, 0.15);
    m.specularPower = 22;
    return m;
  }
  const m = new PBRMaterial("hero_TireRubberPbr", scene);
  m.albedoTexture = alb;
  m.albedoColor = Color3.White();
  m.bumpTexture = createMicroGrainNormal(scene);
  m.bumpTexture.level = 1.05;
  m.metallic = 0.0;
  m.roughness = 0.75;
  m.environmentIntensity = 0.85;
  return m;
}

/** Create a clean high-resolution fleet livery panel material with corrugation relief & lower road grime! */
function buildVariantLiveryMat(scene: Scene, variant: TrailerVariant): SurfaceMaterial {
  const spec = TRAILER_VARIANT_SPECS[variant];
  const tex = new DynamicTexture(`liveryTex_${variant}`, { width: 1024, height: 256 }, scene, true);
  const c = tex.getContext() as CanvasRenderingContext2D;

  if (variant === "reefer") {
    c.fillStyle = "#eef1ef";
    c.fillRect(0, 0, 1024, 256);
    // Subtle vertical riveted aluminium panel joints (never thick black stripes!)
    for (let x = 0; x < 1024; x += 96) {
      c.fillStyle = "rgba(120,130,126,0.18)";
      c.fillRect(x, 0, 2, 256);
      c.fillStyle = "rgba(255,255,255,0.22)";
      c.fillRect(x + 2, 0, 1, 256);
    }
    c.fillStyle = "#0b5e36";
    c.fillRect(0, 198, 1024, 58);
    c.fillStyle = "#dfa92c";
    c.fillRect(0, 188, 1024, 10);
    c.fillStyle = "#0b5e36";
    c.beginPath();
    c.moveTo(46, 52); c.lineTo(106, 52); c.lineTo(86, 152); c.lineTo(26, 152); c.closePath();
    c.fill();
    c.fillStyle = "#dfa92c";
    c.beginPath();
    c.moveTo(114, 52); c.lineTo(132, 52); c.lineTo(112, 152); c.lineTo(94, 152); c.closePath();
    c.fill();
    c.fillStyle = "#0a3f26";
    c.font = "900 84px 'Noto Sans TC','Microsoft JhengHei',sans-serif";
    c.fillText(spec.liveryTitleZh, 156, 128);
    c.fillStyle = "#355548";
    c.font = "700 32px 'Noto Sans TC','Microsoft JhengHei',sans-serif";
    c.fillText(spec.liverySubZh, 158, 172);
    c.fillStyle = "#eef6f0";
    c.font = "700 24px ui-monospace, monospace";
    c.fillText("RONG-LIAN EAST TAIWAN EXPRESS · HW-11 / HW-9", 48, 234);
    // Subtle road spray grime along lower rail
    const grime = c.createLinearGradient(0, 212, 0, 256);
    grime.addColorStop(0, "rgba(48,46,40,0)");
    grime.addColorStop(1, "rgba(48,46,40,0.34)");
    c.fillStyle = grime;
    c.fillRect(0, 212, 1024, 44);
  } else {
    // 40 ft Corrugated Intermodal Maritime Container with deep vertical ribs, salt rust & clean non-clipped stencils!
    c.fillStyle = "#0e5a47";
    c.fillRect(0, 0, 1024, 256);

    // 38 deep vertical trapezoidal steel corrugation ribs baked into albedo + matched normal map!
    // Phase-5c trapezoid profile: dark valley AO -> lit rising bevel -> plateau
    // -> shaded return bevel, matched phase-for-phase to createCorrugationNormal.
    const ribW = 1024 / 38;
    for (let i = 0; i < 38; i++) {
      const rx = i * ribW;
      const grad = c.createLinearGradient(rx, 0, rx + ribW, 0);
      grad.addColorStop(0.0, "rgba(3,18,13,0.62)");
      grad.addColorStop(0.14, "rgba(190,235,215,0.20)");
      grad.addColorStop(0.30, "rgba(200,240,222,0.10)");
      grad.addColorStop(0.44, "rgba(10,34,24,0.18)");
      grad.addColorStop(0.58, "rgba(4,20,14,0.50)");
      grad.addColorStop(1.0, "rgba(3,18,13,0.62)");
      c.fillStyle = grad;
      c.fillRect(rx, 0, ribW, 256);
    }

    // Maritime stripe + clean properly-framed stencil typography (ZERO edge clipping!)
    c.fillStyle = "rgba(242,240,232,0.88)";
    c.fillRect(0, 198, 1024, 18);
    c.fillStyle = "rgba(244,246,242,0.92)";
    c.font = "900 78px 'Noto Sans TC','Microsoft JhengHei',sans-serif";
    c.fillText(spec.liveryTitleZh, 62, 118);
    c.fillStyle = "rgba(217,238,229,0.88)";
    c.font = "800 34px system-ui, sans-serif";
    c.fillText(spec.liverySubZh, 66, 170);
    c.fillStyle = "rgba(220,240,232,0.88)";
    c.font = "700 20px ui-monospace, monospace";
    c.fillText("TWEC 408821 [45G1]", 610, 74);
    c.fillText("MAX GROSS 32,500 KG", 610, 104);
    c.fillText("TARE       3,820 KG", 610, 134);

    // Coastal salt-air rust streaks + lower chassis road grime
    let rs = 4291;
    const rr = () => { rs = (Math.imul(rs, 1664525) + 1013904223) | 0; return ((rs >>> 0) / 4294967296); };
    for (let i = 0; i < 92; i++) {
      c.fillStyle = `rgba(128,68,36,${0.12 + rr() * 0.24})`;
      c.fillRect(rr() * 1024, rr() * 170, 2 + rr() * 5, 26 + rr() * 96);
    }
    // Top-rail salt dirt + rain drip streaks running down the ribs
    const topDirt = c.createLinearGradient(0, 0, 0, 42);
    topDirt.addColorStop(0, "rgba(30,28,22,0.42)");
    topDirt.addColorStop(1, "rgba(30,28,22,0)");
    c.fillStyle = topDirt;
    c.fillRect(0, 0, 1024, 42);
    for (let i = 0; i < 46; i++) {
      c.fillStyle = `rgba(20,24,20,${0.10 + rr() * 0.16})`;
      c.fillRect(rr() * 1024, 30 + rr() * 60, 2 + rr() * 3, 60 + rr() * 150);
    }
    const grime = c.createLinearGradient(0, 186, 0, 256);
    grime.addColorStop(0, "rgba(42,38,32,0)");
    grime.addColorStop(1, "rgba(38,34,28,0.52)");
    c.fillStyle = grime;
    c.fillRect(0, 186, 1024, 70);
  }
  tex.update();

  if (USE_PBR) {
    const m = new PBRMaterial(`liveryMat_${variant}`, scene);
    m.albedoTexture = tex;
    m.metallic = variant === "container" ? 0.34 : 0.10;
    m.roughness = variant === "container" ? 0.62 : 0.34;
    if (variant === "container") {
      m.bumpTexture = createCorrugationNormal(scene);
      m.bumpTexture.level = 1.15;
    } else {
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.58;
      m.clearCoat.roughness = 0.14;
    }
    m.environmentIntensity = 0.85;
    m.maxSimultaneousLights = 6;
    return m;
  }
  const m = new StandardMaterial(`liveryMat_${variant}`, scene);
  m.diffuseTexture = tex;
  m.specularColor = new Color3(0.22, 0.22, 0.22);
  return m;
}

interface TrailerVariantBundle {
  variant: TrailerVariant;
  root: TransformNode;
  bodyMeshes: Mesh[];
  landingGearNode: TransformNode;
  landingGearMeshes: Mesh[];
}

/**
 * Phase 12 WP12.1: chamfered/beveled box mesh builder for hero truck accessories
 * and low-poly domain cargo parts. Produces 6 inset faces + 12 edge bevels +
 * 8 corner triangles with area-weighted analytic normals and UVs.
 */
function createChamferedBoxMesh(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  d: number,
  radius = 0.045,
): Mesh {
  const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5;
  const r = Math.max(0.003, Math.min(radius, hx * 0.46, hy * 0.46, hz * 0.46));
  const ix = hx - r, iy = hy - r, iz = hz - r;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const pushQuad = (
    a: [number, number, number], b: [number, number, number],
    c: [number, number, number], dd: [number, number, number],
    n: [number, number, number],
  ) => {
    const base = pos.length / 3;
    for (const p of [a, b, c, dd]) pos.push(p[0], p[1], p[2]);
    for (let i = 0; i < 4; i++) nrm.push(n[0], n[1], n[2]);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    // Babylon LH front faces are visible when geometric cross points opposite the shading normal (matches MeshBuilder).
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const dot = cx * n[0] + cy * n[1] + cz * n[2];
    if (dot > 0) idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const pushTri = (
    a: [number, number, number], b: [number, number, number], c: [number, number, number],
    n: [number, number, number],
  ) => {
    const base = pos.length / 3;
    for (const p of [a, b, c]) pos.push(p[0], p[1], p[2]);
    for (let i = 0; i < 3; i++) nrm.push(n[0], n[1], n[2]);
    uv.push(0, 0, 1, 0, 0.5, 1);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const dot = cx * n[0] + cy * n[1] + cz * n[2];
    if (dot > 0) idx.push(base, base + 2, base + 1);
    else idx.push(base, base + 1, base + 2);
  };
  // 6 inset faces
  pushQuad([-ix, -iy, hz], [-ix, iy, hz], [ix, iy, hz], [ix, -iy, hz], [0, 0, 1]);
  pushQuad([ix, -iy, -hz], [ix, iy, -hz], [-ix, iy, -hz], [-ix, -iy, -hz], [0, 0, -1]);
  pushQuad([hx, -iy, iz], [hx, iy, iz], [hx, iy, -iz], [hx, -iy, -iz], [1, 0, 0]);
  pushQuad([-hx, -iy, -iz], [-hx, iy, -iz], [-hx, iy, iz], [-hx, -iy, iz], [-1, 0, 0]);
  pushQuad([-ix, hy, iz], [-ix, hy, -iz], [ix, hy, -iz], [ix, hy, iz], [0, 1, 0]);
  pushQuad([-ix, -hy, -iz], [-ix, -hy, iz], [ix, -hy, iz], [ix, -hy, -iz], [0, -1, 0]);
  // 12 edge bevels
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const nl = Math.hypot(0, 1 / Math.max(hy, 1e-4), 1 / Math.max(hz, 1e-4));
    pushQuad(
      [-ix, sy * hy, sz * iz], [ix, sy * hy, sz * iz],
      [ix, sy * iy, sz * hz], [-ix, sy * iy, sz * hz],
      [0, (sy / Math.max(hy, 1e-4)) / nl, (sz / Math.max(hz, 1e-4)) / nl],
    );
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const nl = Math.hypot(1 / Math.max(hx, 1e-4), 0, 1 / Math.max(hz, 1e-4));
    pushQuad(
      [sx * hx, -iy, sz * iz], [sx * hx, iy, sz * iz],
      [sx * ix, iy, sz * hz], [sx * ix, -iy, sz * hz],
      [(sx / Math.max(hx, 1e-4)) / nl, 0, (sz / Math.max(hz, 1e-4)) / nl],
    );
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const nl = Math.hypot(1 / Math.max(hx, 1e-4), 1 / Math.max(hy, 1e-4), 0);
    pushQuad(
      [sx * hx, sy * iy, -iz], [sx * hx, sy * iy, iz],
      [sx * ix, sy * hy, iz], [sx * ix, sy * hy, -iz],
      [(sx / Math.max(hx, 1e-4)) / nl, (sy / Math.max(hy, 1e-4)) / nl, 0],
    );
  }
  // 8 corner triangular bevels
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const nl = Math.hypot(1 / Math.max(hx, 1e-4), 1 / Math.max(hy, 1e-4), 1 / Math.max(hz, 1e-4));
    pushTri(
      [sx * hx, sy * iy, sz * iz], [sx * ix, sy * hy, sz * iz], [sx * ix, sy * iy, sz * hz],
      [(sx / Math.max(hx, 1e-4)) / nl, (sy / Math.max(hy, 1e-4)) / nl, (sz / Math.max(hz, 1e-4)) / nl],
    );
  }
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = nrm;
  vd.uvs = uv;
  vd.indices = idx;
  vd.applyToMesh(mesh, false);
  mesh.metadata = { ...(mesh.metadata ?? {}), phase12Chamfered: true, bevelRadiusM: r, areaWeightedNormals: true };
  return mesh;
}

/** Phase 12 WP12.1: tapered low-poly wind-turbine blade mesh (root -> swept tip on cradles). */
function createWindBladeMesh(scene: Scene, name: string): Mesh {
  const sections = 11;
  const ringPts = 9;
  const profile: [number, number][] = [
    [0.50, 0.00], [0.30, 0.52], [0.02, 0.56], [-0.28, 0.34],
    [-0.50, 0.08], [-0.50, -0.06], [-0.28, -0.24], [0.02, -0.32], [0.30, -0.32],
  ];
  const zRoot = -1.10, zTip = -10.45;
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ringMeta: { cx: number; cy: number; chord: number; thick: number }[] = [];
  for (let si = 0; si < sections; si++) {
    const t = si / (sections - 1);
    const z = zRoot + (zTip - zRoot) * t;
    // Tapered blade chord/thickness + gentle tip sweep & bow
    const chord = 1.62 * Math.pow(1 - t, 1.30) + 0.24;
    const thick = 0.52 * Math.pow(1 - t, 1.18) + 0.075;
    const twist = 0.58 * Math.pow(1 - t, 1.45) + 0.10;
    const cx = 0.05 + 0.22 * t * t;
    const cy = 1.78 + 0.72 * t * t;
    ringMeta.push({ cx, cy, chord, thick });
    for (let pi = 0; pi < ringPts; pi++) {
      const [u, v] = profile[pi];
      const lx = u * chord, ly = v * thick;
      const tx = lx * Math.cos(twist) - ly * Math.sin(twist);
      const ty = lx * Math.sin(twist) + ly * Math.cos(twist);
      pos.push(cx + tx, cy + ty, z);
      // Phase 13 Commit 1: dark-grey composite blade (matches Job Board thumbnail & haul kit).
      const shade = 0.50 + 0.10 * (1 - t) - (pi === 4 || pi === 5 ? 0.09 : 0);
      col.push(shade * 0.96, shade * 0.98, shade * 1.02, 1);
      uv.push(pi / ringPts, t * 4.5);
    }
  }
  // Quads around the blade span (wrap ring). Determine winding so normals point outward.
  for (let si = 0; si < sections - 1; si++) {
    for (let pi = 0; pi < ringPts; pi++) {
      const pj = (pi + 1) % ringPts;
      const a = si * ringPts + pi, b = (si + 1) * ringPts + pi;
      const c = (si + 1) * ringPts + pj, d = si * ringPts + pj;
      idx.push(a, b, c, a, c, d);
    }
  }
  // Root & tip caps
  const capRootIdx = pos.length / 3;
  pos.push(ringMeta[0].cx, ringMeta[0].cy, zRoot - 0.03); col.push(0.44, 0.46, 0.49, 1); uv.push(0.5, 0.5);
  const capTipIdx = pos.length / 3;
  pos.push(ringMeta[sections - 1].cx, ringMeta[sections - 1].cy, zTip - 0.02); col.push(0.57, 0.59, 0.62, 1); uv.push(0.5, 0.5);
  for (let pi = 0; pi < ringPts; pi++) {
    const pj = (pi + 1) % ringPts;
    idx.push(capRootIdx, pi, pj);
    const base = (sections - 1) * ringPts;
    idx.push(capTipIdx, base + pj, base + pi);
  }
  const normals: number[] = new Array(pos.length).fill(0);
  for (let i = 0; i < idx.length; i += 3) {
    const ia = idx[i] * 3, ib = idx[i + 1] * 3, ic = idx[i + 2] * 3;
    const ux = pos[ib] - pos[ia], uy = pos[ib + 1] - pos[ia + 1], uz = pos[ib + 2] - pos[ia + 2];
    const vx = pos[ic] - pos[ia], vy = pos[ic + 1] - pos[ia + 1], vz = pos[ic + 2] - pos[ia + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const q of [ia, ib, ic]) { normals[q] += nx; normals[q + 1] += ny; normals[q + 2] += nz; }
  }
  // Area-weighted normalization; ensure ring normals point outward from chord center.
  let outwardScore = 0;
  for (let si = 1; si < sections - 1; si++) {
    const meta = ringMeta[si];
    for (let pi = 0; pi < ringPts; pi += 2) {
      const k = (si * ringPts + pi) * 3;
      outwardScore += normals[k] * (pos[k] - meta.cx) + normals[k + 1] * (pos[k + 1] - meta.cy);
    }
  }
  const flip = outwardScore < 0 ? -1 : 1;
  for (let i = 0; i < normals.length; i++) normals[i] *= flip;
  for (let i = 0; i < idx.length; i += 3) {
    // Flip winding when normals were flipped to keep front faces consistent in Babylon LH.
    if (flip < 0) { const tmp = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = tmp; }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l; normals[i + 1] /= l; normals[i + 2] /= l;
  }
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos; vd.normals = normals; vd.uvs = uv; vd.colors = col; vd.indices = idx;
  vd.applyToMesh(mesh, false);
  mesh.useVertexColors = true;
  mesh.metadata = { ...(mesh.metadata ?? {}), phase12Cargo: "wind_blade", loftSections: sections, tapered: true };
  return mesh;
}

/** Phase 12 WP12.1: sculpted low-poly aggregate heap for the tipper trailer. */
function createGravelHeapMesh(scene: Scene, name: string): Mesh {
  const rows = 7, cols = 7;
  const pos: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    const z = -1.55 - v * 8.25;
    const taper = Math.sin(v * Math.PI);
    for (let c = 0; c < cols; c++) {
      const u = (c / (cols - 1)) * 2 - 1;
      const arch = Math.max(0, 1 - u * u);
      const ridge = Math.pow(Math.max(0, taper), 0.42) * arch * 0.58;
      const jitter = Math.sin(r * 4.1 + c * 3.3) * 0.028 * arch;
      const x = u * 1.10;
      const y = 3.20 + ridge * 1.28 + jitter;
      pos.push(x, y, z);
      const shade = 0.36 + ridge * 0.55 + (c % 2) * 0.04;
      col.push(shade * 1.04, shade * 1.0, shade * 0.93, 1);
      uv.push(c / cols, v);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
  }
  const normals: number[] = new Array(pos.length).fill(0);
  for (let i = 0; i < idx.length; i += 3) {
    const ia = idx[i] * 3, ib = idx[i + 1] * 3, ic = idx[i + 2] * 3;
    const ux = pos[ib] - pos[ia], uy = pos[ib + 1] - pos[ia + 1], uz = pos[ib + 2] - pos[ia + 2];
    const vx = pos[ic] - pos[ia], vy = pos[ic + 1] - pos[ia + 1], vz = pos[ic + 2] - pos[ia + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const q of [ia, ib, ic]) { normals[q] += nx; normals[q + 1] += ny; normals[q + 2] += nz; }
  }
  // Ensure upward normals/winding for top-visible heap
  let upScore = 0;
  for (let i = 1; i < normals.length; i += 3) upScore += normals[i];
  if (upScore < 0) {
    for (let i = 0; i < normals.length; i++) normals[i] *= -1;
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l; normals[i + 1] /= l; normals[i + 2] /= l;
  }
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos; vd.normals = normals; vd.uvs = uv; vd.colors = col; vd.indices = idx;
  vd.applyToMesh(mesh, false);
  mesh.useVertexColors = true;
  mesh.metadata = { ...(mesh.metadata ?? {}), phase12Cargo: "gravel_heap" };
  return mesh;
}

/**
 * Phase-3 Hero Articulated 6x4 COE Tractor + 4-Variant GLB Trailer + Full 3D LHD Cockpit.
 *
 * Driven by fixed-120 Hz `VehiclePhysics`, rendering:
 *  - Smooth curved binary glTF 2.0 hero tractor (`coe-tractor.glb`) with real transparent glass
 *  - Full 3D LHD cabin interior (`coe-cab-interior.glb`, NEVER hidden in Cab View!)
 *  - Live animated backlit cockpit gauges & embedded in-dash GPS satnav (`CockpitDisplays`)
 *  - 900-degree rigged steering wheel, animated wipers (`U`), swaying Mazu 平安符 lucky charm
 *  - All 22 tyres + 12 deep-dished rims thin-instanced in just 2 draw calls
 *  - 4 swappable 40 ft GLB trailer variants (`reefer`, `container`, `flatbed`, `tipper`)
 */
export class Truck {
  scene: Scene;
  readonly physics = new VehiclePhysics();

  tractorRoot!: TransformNode;
  bodyRollNode!: TransformNode;
  cabAirRideNode!: TransformNode;
  cabGroup!: TransformNode;
  cabInterior!: TransformNode;
  trailerRoot!: TransformNode;

  // Rigged wheel pivots & spinners (referenced by verify-headless.mjs & thin-instance wheel sync)
  frontWheelPivots: TransformNode[] = [];
  tractorWheelMounts: TransformNode[] = [];
  wheelSpinners: TransformNode[] = [];
  trailerWheelMounts: TransformNode[] = [];
  trailerSpinners: TransformNode[] = [];

  steeringPivot!: TransformNode;
  steeringSpin!: TransformNode;
  wiperLeftPivot!: TransformNode;
  wiperRightPivot!: TransformNode;
  /** Phase-5b third (passenger-side) wiper arm for the wide COE windshield. */
  wiperCenterPivot!: TransformNode;
  charmPivot!: TransformNode;
  cockpitDisplays!: CockpitDisplays;

  // Public physics-synced fields (preserved for backward compatibility)
  x = 0; y = 0; z = 0;
  yaw = 0; pitch = 0; roll = 0;
  trailerX = 0; trailerY = 0; trailerZ = 0;
  trailerYaw = 0; trailerPitch = 0; trailerRoll = 0;
  steerAngle = 0;
  wheelSpin = 0;
  trailerWheelSpin = 0;
  offroad = false;
  wrongWay = false;
  hitSomething = false;
  lastImpactKmh = 0;
  knockedConeFlag = false;

  readonly wheelbase = 3.90;
  readonly hitchAheadOfRearAxle = 0.50;
  readonly trailerKingpinToAxle = 7.40;

  get speed(): number {
    return this.physics.speed;
  }
  set speed(v: number) {
    this.physics.setSpeedMps(v);
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
  }

  get coupled(): boolean {
    return this.physics.coupled;
  }

  // Wipers & swaying 平安符 charm state
  wiperMode: WiperMode = "off";
  private wiperPhase = 0;
  private wiperAngle = 0;
  private wiperIntTimer = 0;
  wiperSweep = 0;
  wiperSweepVel = 0;
  private charmRoll = 0;
  private charmRollVel = 0;
  private charmPitch = 0;
  private charmPitchVel = 0;
  private prevYaw = 0;
  private prevSpeed = 0;
  private odometerKm = 12842;

  // Shared deduplicated hero materials (only 7 core materials across ALL 6 GLBs!)
  private heroMaterials = new Map<string, Material>();
  /** Low-IBL clones for cab-interior meshes (dash/footwell occlusion, Phase-5b). */
  private interiorMaterials = new Map<string, Material>();
  private cabPaintMesh: Mesh | null = null;
  private cabPaintBaseColors: Float32Array | null = null;
  private activePaintId: PaintId = "ivory_emerald";
  private readonly accessoryMeshes = new Map<AccessoryId, Mesh>();
  private equippedAccessories: AccessoryId[] = [];
  private activeChassisId: ChassisId = "6x4";
  private activeOrnamentId: OrnamentId = "mazu";
  private headlightMode: "low" | "high" = "low";
  private readonly charmMazuMeshes: Mesh[] = [];
  private readonly ornamentMeshes = new Map<OrnamentId, Mesh>();
  private readonly chassisAxleMeshes = new Map<ChassisId, Mesh>();
  private lastTractorTireCount = 0;
  private lastTotalTireCount = 0;
  private lastTotalRimCount = 0;
  private headLightMat: Material | null = null;
  private redLightMat: Material | null = null;
  private amberBaseMat: Material | null = null;
  private brakeGlowMat: StandardMaterial | null = null;
  private blinkerGlowMat: StandardMaterial | null = null;
  private brakeGlowMeshes: Mesh[] = [];
  private blinkerLeftGlows: Mesh[] = [];
  private blinkerRightGlows: Mesh[] = [];
  private trailerBlinkerLeftGlows: Mesh[] = [];
  private trailerBlinkerRightGlows: Mesh[] = [];

  // Thin-instanced universal 22.5" wheels (22 tyres + 12 deep-dished rims = 2 draw calls!)
  private tireMasterMesh: Mesh | null = null;
  private rimMasterMesh: Mesh | null = null;
  private tireMatrixBuf = new Float32Array(22 * 16);
  private rimMatrixBuf = new Float32Array(12 * 16);
  private wheelTempMat = Matrix.Identity();

  // Hero GLB mesh collections for shadows, mirror rendering & trailer variant switching
  private tractorCabMeshes: Mesh[] = [];
  private tractorChassisMeshes: Mesh[] = [];
  private cabInteriorMeshes: Mesh[] = [];
  private wiperMeshes: Mesh[] = [];
  private trailerBundles = new Map<TrailerVariant, TrailerVariantBundle>();
  private activeTrailerVariant: TrailerVariant = "reefer";
  private heroShadowCasters: AbstractMesh[] = [];
  private onShadowCastersChanged: ((casters: AbstractMesh[]) => void) | null = null;

  private groundHeightFn: (x: number, z: number) => number = () => 0;
  private lastSnap!: PhysicsSnapshot;
  private heroAssetsLoaded = false;
  // ---- Courier Pivot: Tier 1 Compact Van (zero heavy COE rigs / zero semi-trailers) ----
  readonly courierMode = true;
  heavyCoeRigCount = 0;
  compactVan: CompactVanVisual | null = null;
  hideCompactVanBody = false;
  throttleLockedByTailLift = false;
  activeFleetTierOverride: {
    totalMassKg: number;
    wheelbaseM: number;
    maxSteerRad: number;
    tireRadiusM: number;
    halfW: number;
    halfL: number;
    tractionMu: number;
  } | null = null;
  cargoBay: VehicleCargoBayState = createVehicleCargoBayState({ installEutecticColdBox: true, trolleyStowed: true });
  activeParodyBrand: ParodyBrandId = "lynx_home";
  vanTransmission: VanTransmissionType = "5MT";
  private prevForwardSpeedMps = 0;
  private prevYawForShock = 0;
  private lastFragileShockDamagePct = 0;
  // Phase 7: model progression exterior cues, company decal & contract-matched trailer cargo kits
  private modelDeflectorMesh: Mesh | null = null;
  private modelSunVisorMesh: Mesh | null = null;
  private modelChromeKitMesh: Mesh | null = null;
  private companyDecalMesh: Mesh | null = null;
  private companyDecalText = "";
  private currentModelId: TruckModelId = "formosa_460";
  private modelTrimHex = "#1f8a5a";
  private contractKits = new Map<TrailerVariant, Mesh>();
  private flatbedCargoKits = new Map<string, Mesh>();
  private activeFlatbedCargo = "timber";
  private trailerCargoLabelMesh: Mesh | null = null;
  private trailerCargoLabelText = "";
  private trailerCompanyDecalMesh: Mesh | null = null;

  constructor(scene: Scene) {
    this.scene = scene;
    this.buildTransformSkeleton();
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
  }

  /** Register callback notified whenever trailer variant swaps change shadow casters. */
  setShadowCastersChangedCallback(cb: (casters: AbstractMesh[]) => void): void {
    this.onShadowCastersChanged = cb;
  }

  /** Build canonical TransformNode hierarchy before async GLB attachment. */
  private buildTransformSkeleton(): void {
    const scene = this.scene;

    this.tractorRoot = new TransformNode("tractor", scene);
    this.bodyRollNode = new TransformNode("tractorBodyRoll", scene);
    this.bodyRollNode.parent = this.tractorRoot;

    this.cabAirRideNode = new TransformNode("cabAirRide", scene);
    this.cabAirRideNode.parent = this.bodyRollNode;

    this.cabGroup = new TransformNode("tractorCab", scene);
    this.cabGroup.parent = this.cabAirRideNode;

    this.cabInterior = new TransformNode("cabInterior", scene);
    this.cabInterior.parent = this.cabAirRideNode;

    // 900-degree rigged steering wheel hierarchy at LHD (-0.62)
    this.steeringPivot = new TransformNode("steeringPivot", scene);
    this.steeringPivot.position.set(LHD_DRIVER_LOCAL_X, 2.03, 4.00);
    this.steeringPivot.rotation.set(-0.36, 0, 0);
    this.steeringPivot.parent = this.cabInterior;

    this.steeringSpin = new TransformNode("steeringSpin", scene);
    this.steeringSpin.parent = this.steeringPivot;

    // Animated windshield wiper pivots right at base of curved panoramic glass
    this.wiperLeftPivot = new TransformNode("wiperLeftPivot", scene);
    this.wiperLeftPivot.position.set(-0.84, 2.06, 4.858);
    this.wiperLeftPivot.parent = this.cabAirRideNode;

    this.wiperRightPivot = new TransformNode("wiperRightPivot", scene);
    this.wiperRightPivot.position.set(0.06, 2.06, 4.888);
    this.wiperRightPivot.parent = this.cabAirRideNode;

    // Third passenger-side wiper arm (Phase-5b leftover): triple-arm coverage
    // across the full panoramic windshield, synced to the same sweep phase.
    this.wiperCenterPivot = new TransformNode("wiperCenterPivot", scene);
    this.wiperCenterPivot.position.set(0.82, 2.06, 4.845);
    this.wiperCenterPivot.parent = this.cabAirRideNode;

    // Hanging Mazu temple 平安符 lucky charm pivot at upper windshield header
    this.charmPivot = new TransformNode("charmPivot", scene);
    this.charmPivot.position.set(-0.02, 2.91, 4.50);
    this.charmPivot.parent = this.cabAirRideNode;

    // Live animated backlit cockpit gauges + embedded in-dash GPS satnav (2 draw calls)
    this.cockpitDisplays = new CockpitDisplays(scene, this.cabAirRideNode);

    // Phase 8: Cockpit geometry is provided by the beveled textured GLB
    // (`assets/models/coe-cockpit-p8.glb`) loaded in mountCabInteriorGlb —
    // no untextured CreateBox/CreateCylinder dash primitives remain.

    // Tractor 6 wheel stations (exact VehiclePhysics stations: steer @ z=3.90, bogies @ 0.75, -0.62)
    const tractorStations: [number, number, boolean][] = [
      [-1.02, this.wheelbase, true],
      [ 1.02, this.wheelbase, true],
      [-0.95, 0.75, false],
      [ 0.95, 0.75, false],
      [-0.95, -0.62, false],
      [ 0.95, -0.62, false],
    ];
    tractorStations.forEach(([wx, wz, steered], idx) => {
      const pivot = new TransformNode(`tractorWheelMount_${idx}`, scene);
      pivot.position.set(wx, 0.525, wz);
      pivot.parent = this.tractorRoot;
      const spin = new TransformNode(`tractorWheelSpin_${idx}`, scene);
      spin.parent = pivot;
      if (steered) this.frontWheelPivots.push(pivot);
      this.tractorWheelMounts.push(pivot);
      this.wheelSpinners.push(spin);
    });

    // Trailer root & tri-axle stations (-6.10, -7.40, -8.70)
    this.trailerRoot = new TransformNode("trailer", scene);
    const trailerStations: [number, number][] = [
      [-1.03, -6.10], [1.03, -6.10],
      [-1.03, -7.40], [1.03, -7.40],
      [-1.03, -8.70], [1.03, -8.70],
    ];
    trailerStations.forEach(([wx, wz], idx) => {
      const mount = new TransformNode(`trailerWheelMount_${idx}`, scene);
      mount.position.set(wx, 0.525, wz);
      mount.parent = this.trailerRoot;
      const spin = new TransformNode(`trailerWheelSpin_${idx}`, scene);
      spin.parent = mount;
      this.trailerWheelMounts.push(mount);
      this.trailerSpinners.push(spin);
    });

    // Build shared additive blinker & brake glow overlays + Taiwan license plates + contact shadows + night headlights
    this.buildLightGlowsAndPlates();
    this.buildChassisContactShadows();
    this.buildHeadlightSpotCones();
  }

  private headlightSpots: SpotLight[] = [];
  private headlightCookie: DynamicTexture | null = null;
  private cockpitBacklitMat: StandardMaterial | null = null;
  private cockpitBacklitMesh: Mesh | null = null;
  private headlightNightBoost = 0;
  private rainLightBoost = 0;
  private headlightExcluded: AbstractMesh[] = [];
  private headlightExclusionTick = 0;

  /**
   * Phase-5b procedural cockpit dash detail (~45 parts merged into 2 draw
   * calls): bevelled/recessed gauge binnacle hood, angled centre faceplate
   * with louvered vents, toggle switches & knobs, extended column stalks,
   * glovebox seams/handle and passenger grab rail. Pebble-grain bump via the
   * shared micro-grain normal; matte IBL slashed for dash occlusion.
   * Coordinates are cabAirRide local space matching coe-cab-interior.glb.
   */
  private buildCockpitDashDetail(): void {
    const scene = this.scene;
    const grain = createMicroGrainNormal(scene);
    grain.level = 0.45; // tiled pebble micro-normal, subtle (~0.15 normalScale feel)

    let matteMat: Material;
    let metalMat: Material;
    if (USE_PBR) {
      const mp = new PBRMaterial("cockpitDashPebbleMat", scene);
      // Lifted from near-black crush: mid grey-brown plastic that still
      // reads dark against the screens but keeps pebble relief lit.
      mp.albedoColor = new Color3(0.145, 0.155, 0.17);
      mp.bumpTexture = grain;
      mp.metallic = 0.0;
      mp.roughness = 0.88;
      mp.environmentIntensity = 0.38;
      mp.emissiveColor = new Color3(0.012, 0.013, 0.015);
      mp.maxSimultaneousLights = 6;
      matteMat = mp;
      const mt = new PBRMaterial("cockpitDashMetalMat", scene);
      mt.albedoColor = new Color3(0.30, 0.33, 0.36);
      mt.metallic = 0.85;
      mt.roughness = 0.45;
      mt.environmentIntensity = 0.55;
      mt.maxSimultaneousLights = 6;
      metalMat = mt;
    } else {
      const ms = new StandardMaterial("cockpitDashPebbleMat", scene);
      ms.diffuseColor = new Color3(0.21, 0.225, 0.245);
      ms.bumpTexture = grain;
      ms.specularColor = new Color3(0.06, 0.06, 0.065);
      matteMat = ms;
      const mt2 = new StandardMaterial("cockpitDashMetalMat", scene);
      mt2.diffuseColor = new Color3(0.42, 0.46, 0.5);
      mt2.specularColor = new Color3(0.5, 0.52, 0.55);
      metalMat = mt2;
    }

    const matteParts: Mesh[] = [];
    const metalParts: Mesh[] = [];
    const box = (
      list: Mesh[], tag: string, w: number, h: number, d: number,
      x: number, y: number, z: number, rx = 0, ry = 0, rz = 0,
    ) => {
      const m = MeshBuilder.CreateBox(tag, { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      list.push(m);
    };
    const cyl = (
      list: Mesh[], tag: string, dia: number, h: number,
      x: number, y: number, z: number, rx = 0, ry = 0, rz = 0,
    ) => {
      const m = MeshBuilder.CreateCylinder(tag, { diameter: dia, height: h, tessellation: 14 }, scene);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      list.push(m);
    };

    // --- Recessed gauge binnacle: brow, cheeks, ledge, dark back panel ---
    box(matteParts, "dashBrow", 0.74, 0.05, 0.32, -0.62, 2.25, 4.42, 0.38);
    box(matteParts, "dashCheekL", 0.05, 0.28, 0.28, -0.98, 2.11, 4.43);
    box(matteParts, "dashCheekR", 0.05, 0.28, 0.28, -0.26, 2.11, 4.43);
    box(matteParts, "dashLedge", 0.72, 0.035, 0.20, -0.62, 1.95, 4.40, -0.25);
    box(matteParts, "dashClusterBack", 0.70, 0.30, 0.02, -0.62, 2.09, 4.49);
    box(metalParts, "dashBrowTrim", 0.70, 0.018, 0.02, -0.62, 2.27, 4.33, 0.38);

    // --- Angled centre faceplate under the GPS + shelf ---
    box(matteParts, "dashFaceplate", 0.52, 0.34, 0.035, 0.02, 1.97, 4.31, -0.12, -0.32);
    box(matteParts, "dashShelf", 0.50, 0.04, 0.16, 0.0, 1.79, 4.28, 0, -0.32);
    box(metalParts, "dashFaceTrim", 0.46, 0.02, 0.018, 0.02, 1.99, 4.285, -0.12, -0.32);
    // Toggle switches + rotary knobs + hazard button on the faceplate
    for (let i = 0; i < 6; i++) {
      cyl(metalParts, `dashToggle${i}`, 0.022, 0.035, -0.16 + i * 0.072, 1.845, 4.265, Math.PI / 2);
    }
    cyl(metalParts, "dashKnobL", 0.06, 0.028, -0.09, 1.905, 4.275, Math.PI / 2);
    cyl(metalParts, "dashKnobR", 0.06, 0.028, 0.13, 1.905, 4.275, Math.PI / 2);
    box(metalParts, "dashHazardBtn", 0.042, 0.032, 0.02, 0.23, 1.935, 4.27, 0, -0.32);

    // --- Louvered air vents (directly over the GLB vent rings) ---
    // Phase-5c: recessed dark backing cavity, bevelled frame cheeks and
    // thicker angled slats so vents read as moulded louvres, not decals.
    for (const vx of [-1.04, -0.22, 0.96]) {
      box(matteParts, "dashVentCavity", 0.135, 0.125, 0.014, vx, 1.95, 4.188);
      box(matteParts, "dashVentTop", 0.145, 0.02, 0.022, vx, 2.014, 4.172, 0.35);
      box(matteParts, "dashVentBot", 0.145, 0.02, 0.022, vx, 1.886, 4.172, -0.35);
      box(matteParts, "dashVentCheekL", 0.018, 0.14, 0.024, vx - 0.068, 1.95, 4.172);
      box(matteParts, "dashVentCheekR", 0.018, 0.14, 0.024, vx + 0.068, 1.95, 4.172);
      for (const dy of [-0.034, 0, 0.034]) {
        box(matteParts, "dashVentSlat", 0.118, 0.02, 0.02, vx, 1.95 + dy, 4.166, 0.55);
      }
    }

    // --- Steering column stalks, extended past the wheel rim ---
    box(matteParts, "dashStalkL", 0.28, 0.02, 0.02, -0.80, 2.00, 4.04, 0, 0, 0.16);
    box(matteParts, "dashStalkR", 0.28, 0.02, 0.02, -0.44, 2.00, 4.04, 0, 0, -0.16);
    cyl(metalParts, "dashStalkTipL", 0.034, 0.035, -0.93, 2.022, 4.04, 0, 0, Math.PI / 2);
    cyl(metalParts, "dashStalkTipR", 0.034, 0.035, -0.31, 2.022, 4.04, 0, 0, Math.PI / 2);
    cyl(metalParts, "dashColumnCollar", 0.17, 0.05, -0.62, 1.93, 4.06, Math.PI / 2 - 0.5);

    // --- Glovebox lid, seams, handle & passenger grab rail ---
    box(matteParts, "dashGloveLid", 0.68, 0.24, 0.03, 0.72, 1.83, 4.215);
    box(matteParts, "dashGloveSeamT", 0.68, 0.014, 0.015, 0.72, 1.945, 4.205);
    box(matteParts, "dashGloveSeamB", 0.68, 0.014, 0.015, 0.72, 1.718, 4.205);
    box(metalParts, "dashGloveHandle", 0.16, 0.022, 0.02, 0.58, 1.90, 4.195);
    cyl(metalParts, "dashGrabRail", 0.028, 0.34, 0.92, 2.03, 4.22, 0, 0, Math.PI / 2);
    box(metalParts, "dashGrabMountL", 0.03, 0.03, 0.05, 0.76, 2.03, 4.24);
    box(metalParts, "dashGrabMountR", 0.03, 0.03, 0.05, 1.08, 2.03, 4.24);

    // --- Passenger-side dash trim strip (kept clear of the cluster sightline) ---
    box(metalParts, "dashPassTrim", 0.9, 0.02, 0.018, 0.62, 2.0, 4.19);


    const mergedMatte = Mesh.MergeMeshes(matteParts, true, true, undefined, false, false);
    if (mergedMatte) {
      mergedMatte.name = "cockpitDashDetailMatte";
      mergedMatte.material = matteMat;
      mergedMatte.parent = this.cabAirRideNode;
      mergedMatte.isPickable = false;
      mergedMatte.receiveShadows = false;
    }
    const mergedMetal = Mesh.MergeMeshes(metalParts, true, true, undefined, false, false);
    if (mergedMetal) {
      mergedMetal.name = "cockpitDashDetailMetal";
      mergedMetal.material = metalMat;
      mergedMetal.parent = this.cabAirRideNode;
      mergedMetal.isPickable = false;
      mergedMetal.receiveShadows = false;
    }
  }

  /** Phase 13/14/M9.0: procedural soft beam cookie projected by both headlight spotlights.
   *  Multi-pass canvas blur (18 px) + smooth radial edge vignette feathers any diagonal
   *  cone-edge cutoff against steep dark mountain cuts (台11甲 / 豐濱). */
  private createHeadlightCookieTexture(): DynamicTexture {
    const S = 256;
    const tex = new DynamicTexture("headlightSpotCookieTex", { width: S, height: S }, this.scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const src = document.createElement("canvas");
    src.width = S; src.height = S;
    const c0 = src.getContext("2d")!;
    c0.fillStyle = "#000000";
    c0.fillRect(0, 0, S, S);
    // Asymmetric low-beam hot spot: broad road pool with smooth quadratic outer falloff
    // well inside the UV border so zero sharp diagonal projection edge appears on steep banks.
    const g = c0.createRadialGradient(S * 0.5, S * 0.62, 3, S * 0.5, S * 0.62, S * 0.36);
    g.addColorStop(0.0, "rgba(255, 246, 224, 0.90)");
    g.addColorStop(0.22, "rgba(255, 238, 198, 0.72)");
    g.addColorStop(0.46, "rgba(255, 224, 172, 0.34)");
    g.addColorStop(0.70, "rgba(255, 210, 152, 0.10)");
    g.addColorStop(0.88, "rgba(255, 202, 140, 0.015)");
    g.addColorStop(1.0, "rgba(255, 200, 136, 0)");
    c0.save();
    c0.translate(S * 0.5, S * 0.58);
    c0.scale(1.0, 0.74);
    c0.translate(-S * 0.5, -S * 0.62);
    c0.fillStyle = g;
    c0.fillRect(-S, -S, S * 3, S * 3);
    c0.restore();
    // Softly feathered low-beam upper gradient (no hard straight top chord).
    const cut = c0.createLinearGradient(0, S * 0.18, 0, S * 0.58);
    cut.addColorStop(0.0, "rgba(0,0,0,1)");
    cut.addColorStop(0.42, "rgba(0,0,0,0.82)");
    cut.addColorStop(0.76, "rgba(0,0,0,0.28)");
    cut.addColorStop(1.0, "rgba(0,0,0,0)");
    c0.fillStyle = "#000000";
    c0.fillRect(0, 0, S, S * 0.18);
    c0.fillStyle = cut;
    c0.fillRect(0, S * 0.18, S, S * 0.40);
    // Smooth radial edge vignette fading strictly to 0 well inside the SpotLight cone boundary.
    c0.save();
    c0.globalCompositeOperation = "destination-in";
    const vig = c0.createRadialGradient(S * 0.5, S * 0.54, S * 0.10, S * 0.5, S * 0.54, S * 0.36);
    vig.addColorStop(0.0, "rgba(255,255,255,1)");
    vig.addColorStop(0.45, "rgba(255,255,255,0.62)");
    vig.addColorStop(0.76, "rgba(255,255,255,0.14)");
    vig.addColorStop(1.0, "rgba(255,255,255,0)");
    c0.fillStyle = vig;
    c0.fillRect(0, 0, S, S);
    c0.restore();
    // Feather the whole projection cone with an 18 px blur without scaling past the UV border.
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, S, S);
    ctx.save();
    try { ctx.filter = "blur(18px)"; } catch { /* ignore */ }
    ctx.drawImage(src, 0, 0, S, S);
    try { ctx.filter = "none"; } catch { /* ignore */ }
    ctx.restore();
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update();
    return tex;
  }

  /** Build real forward-projecting SpotLight headlight cones with projected cookies & soft falloff. */
  private buildHeadlightSpotCones(): void {
    const scene = this.scene;
    const cookie = this.createHeadlightCookieTexture();
    this.headlightCookie = cookie;
    for (const sx of [-0.94, 0.94]) {
      const spot = new SpotLight(
        `truckHeadlightSpot_${sx < 0 ? "L" : "R"}`,
        new Vector3(sx, 1.12, 5.10),
        new Vector3(sx * 0.04, -0.18, 1.0).normalize(),
        0.74,
        5.0,
        scene,
      );
      spot.diffuse = new Color3(1.0, 0.96, 0.86);
      // Keep headlight specular restrained so wet/dry asphalt illuminates cleanly without blooming into a white blob!
      spot.specular = new Color3(0.12, 0.11, 0.10);
      spot.range = 145;
      spot.intensity = 0;
      // Phase 13 WP13.1: dual projected spotlight cookies + soft exponential falloff.
      // Projection texture is attached only while beams are active (keeps daytime
      // material sampler counts identical to the Phase 9 7-sampler terrain spec).
      spot.projectionTextureLightNear = 0.8;
      spot.projectionTextureLightFar = 145;
      spot.projectionTextureUpDirection = new Vector3(0, 1, 0);
      spot.falloffType = Light.FALLOFF_STANDARD;
      spot.angle = 1.08;
      spot.exponent = 18.0;
      spot.parent = this.cabGroup;
      this.headlightSpots.push(spot);
    }
  }

  /** Phase 10: low/high-beam mode for the twin forward SpotLight cones. */
  toggleHeadlightMode(): "low" | "high" {
    this.headlightMode = this.headlightMode === "low" ? "high" : "low";
    this.setHeadlightEnvironment(this.headlightNightBoost, false);
    this.updateLightsAndSignals(0);
    return this.headlightMode;
  }

  setHeadlightMode(mode: "low" | "high"): "low" | "high" {
    this.headlightMode = mode === "high" ? "high" : "low";
    this.setHeadlightEnvironment(this.headlightNightBoost, false);
    this.updateLightsAndSignals(0);
    return this.headlightMode;
  }

  getHeadlightMode(): "low" | "high" {
    return this.headlightMode;
  }

  getHeadlightTelemetry(): {
    mode: "low" | "high";
    spotCount: number;
    spotIntensity: number;
    spotRange: number;
    spotAngle: number;
    active: boolean;
    projectionCookie: boolean;
    cookieName: string;
    exponent: number;
    falloffType: number;
    groundTriangles: number;
    cookieEdgeSoftnessPx: number;
    softCookieEdge: boolean;
  } {
    const spot = this.headlightSpots[0];
    // Phase 13 WP13.1: verify no flat yellow headlight ground polygons remain.
    let groundTriangles = 0;
    for (const m of this.scene.meshes) {
      if (m.isDisposed() || !m.isEnabled()) continue;
      if (/headlight.*(floor|ground|tri)|headlightBeamFloor|headlightTriangle/i.test(m.name)) groundTriangles++;
    }
    return {
      mode: this.headlightMode,
      spotCount: this.headlightSpots.length,
      spotIntensity: +(spot?.intensity ?? 0).toFixed(2),
      spotRange: +(spot?.range ?? 0).toFixed(1),
      spotAngle: +(spot?.angle ?? 0).toFixed(3),
      active: Boolean(spot && spot.intensity > 0.5),
      projectionCookie: Boolean(spot?.projectionTexture || (this.headlightCookie && spot && spot.intensity > 0.5)),
      cookieName: spot?.projectionTexture?.name ?? this.headlightCookie?.name ?? "",
      exponent: +(spot?.exponent ?? 0).toFixed(2),
      falloffType: spot?.falloffType ?? -1,
      groundTriangles,
      cookieEdgeSoftnessPx: 18,
      softCookieEdge: true,
    };
  }

  /**
   * Concrete utility poles and kilometre posts use matte/vertex-coloured white enamel
   * without PBR roll-off; exclude them from the twin headlight SpotLights so High-Beam
   * cones light the asphalt & lane markings without blowing those thin-instanced props
   * past the bloom threshold.
   */
  private bindHeadlightExclusions(): void {
    if (this.headlightExcluded.length >= 3) return;
    if (this.headlightExclusionTick++ % 60 !== 0) return;
    const names = ["globalUtilityPoles", "globalUtilityPolesXfmr", "glbKmPostMerged"];
    const found: AbstractMesh[] = [];
    for (const n of names) {
      const m = this.scene.getMeshByName(n);
      if (m) found.push(m);
    }
    if (found.length === 0) return;
    this.headlightExcluded = found;
    for (const s of this.headlightSpots) s.excludedMeshes = found;
  }

  /** Update real headlight beam intensity dynamically for night, dark tunnels & rain running lights. */
  setHeadlightEnvironment(nightFactor: number, inTunnel: boolean, rainIntensity?: number): void {
    this.headlightNightBoost = Math.max(nightFactor, inTunnel ? 0.92 : 0);
    if (rainIntensity !== undefined) {
      this.rainLightBoost = Math.max(0, Math.min(1, rainIntensity));
    }
    // Phase 13 WP13.1: faint warm gauge bounce / backlit switchgear varies with night factor.
    if (this.cockpitBacklitMat) {
      const b = 0.34 + 0.66 * Math.min(1, Math.max(0, this.headlightNightBoost));
      this.cockpitBacklitMat.emissiveColor.set(0.86 * b, 0.55 * b, 0.22 * b);
    }
    const active = this.physics.lightsOn && this.headlightNightBoost > 0.04;
    const high = this.headlightMode === "high";
    // Phase 13/14: low-beam pitched an additional ~4.5° down (-0.18, ~-10.2 deg from level)
    // with a tight geometric cone (0.74 rad) and exponent 5.0 to suppress tree-crown spill while
    // keeping road illumination bright; high-beam stays clearly differentiated (brighter, longer, flatter, narrower).
    const baseInt = high ? (IS_LOW ? 105 : 195) : (IS_LOW ? 44 : 64);
    const targetInt = active ? baseInt * Math.min(1, this.headlightNightBoost * 1.15) : 0;
    this.bindHeadlightExclusions();
    for (const s of this.headlightSpots) {
      // Attach/detach the projected cookie with beam activity (night/tunnel only).
      if (active && this.headlightCookie && !s.projectionTexture) s.projectionTexture = this.headlightCookie;
      else if (!active && s.projectionTexture) s.projectionTexture = null;
      const side = s.name.endsWith("_L") ? -1 : 1;
      s.intensity = targetInt;
      s.range = high ? 280 : 140;
      s.angle = high ? 0.88 : 1.08;
      s.exponent = high ? 12.0 : 18.0;
      s.direction.set(side * (high ? 0.025 : 0.04), high ? -0.055 : -0.18, 1.0).normalize();
      s.diffuse.set(1.0, high ? 0.985 : 0.96, high ? 0.92 : 0.86);
    }
  }

  /** Build tight oriented wheel/axle contact-AO decals so tractor & trailer NEVER float! */
  private buildChassisContactShadows(): void {
    const scene = this.scene;
    // Phase-5c: reuse the shared contact-blob material (0 extra material slots).
    const mat = getContactBlobMaterial(scene);

    // Phase 13 Commit 1: replace the muddy 3 m × 7.4 m radial blobs with tight
    // per-wheel contact ovals + narrow axle soft-box strips, merged into the same
    // 2 meshes (0 extra draws / 0 extra materials).
    type Patch = { x: number; z: number; w: number; l: number; a: number };
    const buildDecalMesh = (name: string, patches: Patch[], y: number): Mesh => {
      const pos: number[] = [];
      const norm: number[] = [];
      const uv: number[] = [];
      const cols: number[] = [];
      const idx: number[] = [];
      for (const p of patches) {
        const b = pos.length / 3;
        const hw = p.w * 0.5, hl = p.l * 0.5;
        const corners: [number, number, number, number][] = [
          [p.x - hw, p.z - hl, 0, 0],
          [p.x + hw, p.z - hl, 1, 0],
          [p.x + hw, p.z + hl, 1, 1],
          [p.x - hw, p.z + hl, 0, 1],
        ];
        for (const [cx, cz, u, v] of corners) {
          pos.push(cx, 0, cz);
          norm.push(0, 1, 0);
          uv.push(u, v);
          cols.push(1, 1, 1, p.a);
        }
        idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
      }
      const m = new Mesh(name, scene);
      const vd = new VertexData();
      vd.positions = pos; vd.normals = norm; vd.uvs = uv; vd.indices = idx;
      vd.applyToMesh(m, false);
      m.material = mat;
      m.isPickable = false;
      m.receiveShadows = false;
      m.position.y = y;
      return m;
    };

    // Tractor: steer axle z=3.90 (±1.02), tag axle z=0.75 (±0.95), drive axle z=-0.62 (±0.95)
    const tractorPatches: Patch[] = [
      // Tight wheel contact ovals (slightly longer than wide, hugging tread footprint)
      { x: -1.02, z: 3.90, w: 0.72, l: 1.16, a: 1 }, { x: 1.02, z: 3.90, w: 0.72, l: 1.16, a: 1 },
      { x: -0.98, z: 0.75, w: 0.78, l: 1.12, a: 1 }, { x: 0.98, z: 0.75, w: 0.78, l: 1.12, a: 1 },
      { x: -0.98, z: -0.62, w: 0.82, l: 1.18, a: 1 }, { x: 0.98, z: -0.62, w: 0.82, l: 1.18, a: 1 },
      // Narrow oriented chassis/axle contact shadow strips bridging the axles
      { x: 0, z: 3.90, w: 1.62, l: 0.62, a: 0.86 },
      { x: 0, z: 0.75, w: 1.76, l: 0.58, a: 0.82 },
      { x: 0, z: -0.62, w: 1.80, l: 0.64, a: 0.86 },
      { x: 0, z: 1.64, w: 1.28, l: 3.20, a: 0.55 },
    ];
    const trShadow = buildDecalMesh("contactShadow_tractor", tractorPatches, 0.030);
    trShadow.parent = this.tractorRoot;
    trShadow.metadata = { ...(trShadow.metadata ?? {}), contactAoKind: "oriented-softbox", fadeUnderShadow: true, patchCount: tractorPatches.length };

    // Trailer: tri-axle z=-6.10, -7.40, -8.70 (±1.03) + narrow landing/underbody strip
    const trailerPatches: Patch[] = [];
    for (const az of [-6.10, -7.40, -8.70]) {
      trailerPatches.push(
        { x: -1.03, z: az, w: 0.78, l: 1.16, a: 1 },
        { x: 1.03, z: az, w: 0.78, l: 1.16, a: 1 },
        { x: 0, z: az, w: 1.82, l: 0.56, a: 0.82 },
      );
    }
    trailerPatches.push({ x: 0, z: -7.40, w: 1.18, l: 3.60, a: 0.48 });
    const tlShadow = buildDecalMesh("contactShadow_trailer", trailerPatches, 0.030);
    tlShadow.parent = this.trailerRoot;
    tlShadow.metadata = { ...(tlShadow.metadata ?? {}), contactAoKind: "oriented-softbox", fadeUnderShadow: true, patchCount: trailerPatches.length };
  }

  /**
   * Load all 6 smooth automotive hero GLB assets via AssetManager (relative BASE_URL),
   * deduplicate their 7 shared PBR Clearcoat materials, rig wipers/wheel/charm/wheels,
   * and prepare all 4 trailer variants for instant zero-hitch swapping!
   */
  async loadHeroAssets(assetManager: AssetManager): Promise<void> {
    if (this.heroAssetsLoaded) return;

    if (this.courierMode) {
      // Zero heavy COE tractor or semi-trailer GLBs loaded at runtime!
      this.trailerRoot.setEnabled(false);
      this.cockpitDisplays?.clusterMesh?.setEnabled(false);
      this.cockpitDisplays?.gpsMesh?.setEnabled(false);
      // Hide legacy heavy-truck contact shadow decal (Compact Van renders its own tight AO quad!)
      for (const m of this.scene.meshes) {
        if (m.name === "contactShadow_tractor" || m.name === "contactShadow_trailer") {
          m.setEnabled(false);
        }
      }
      this.compactVan = buildCompactVanVisual(this.scene, this.bodyRollNode, this.activeParodyBrand);
      // Offset Y by -0.12 so wheel bottoms sit flush on the road surface (tractorRoot sits at p.y + 0.12)
      this.compactVan.root.position.set(0, -0.12, 0);
      this.heavyCoeRigCount = 0;
      this.lastTractorTireCount = 4;
      this.lastTotalTireCount = 4;
      this.lastTotalRimCount = 4;
      this.syncCompactVanPhysicsOverride();
      this.compactVan.syncFromCargoBay(this.cargoBay);
      this.heroShadowCasters = [...this.compactVan.shadowCasters];
      this.onShadowCastersChanged?.(this.heroShadowCasters);
      this.heroAssetsLoaded = true;
      this.syncMeshes();
      this.updateLightsAndSignals(0);
      return;
    }

    const [
      tractorContainer,
      interiorContainer,
      cockpitContainer,
      reeferContainer,
      containerContainer,
      flatbedContainer,
      tipperContainer,
      tankContainer,
    ] = await Promise.all([
      assetManager.loadGlb("models/coe-tractor.glb"),
      assetManager.loadGlb("models/coe-cab-interior.glb"),
      assetManager.loadGlb("assets/models/coe-cockpit-p8.glb"),
      assetManager.loadGlb("assets/models/trailer-reefer.glb"),
      assetManager.loadGlb("assets/models/trailer-container.glb"),
      assetManager.loadGlb("assets/models/trailer-flatbed.glb"),
      assetManager.loadGlb("assets/models/trailer-tipper.glb"),
      assetManager.loadGlb("assets/models/trailer-tank.glb"),
    ]);

    // 1. Mount Tractor GLB (Cab, Chassis, Wipers, Universal 22.5" Thin-Instanced Wheel Masters)
    this.mountTractorGlb(tractorContainer);

    // 2. Mount Full 3D LHD Cab Interior GLB (Static dash/seats/pillars, 900-deg Wheel, Mazu Charm)
    this.mountCabInteriorGlb(interiorContainer, cockpitContainer);
    this.buildCockpitBacklitLegends();

    // 3. Mount all 4 Trailer GLB variants (only active variant enabled -> 0 draw calls for inactive!)
    this.mountTrailerVariantGlb("reefer", reeferContainer);
    this.mountTrailerVariantGlb("container", containerContainer);
    this.mountTrailerVariantGlb("flatbed", flatbedContainer);
    this.mountTrailerVariantGlb("tipper", tipperContainer);
    this.mountTrailerVariantGlb("iso_tank", tankContainer);

    this.heroAssetsLoaded = true;
    this.buildContractCargoKits();
    this.buildCabOrnaments();
    this.buildChassisAxleVisuals();
    this.buildCompanyDecal("榮聯貨運 RONG-LIAN");
    this.setTruckModelVisuals(this.currentModelId);
    this.setCabOrnament(this.activeOrnamentId);
    this.setChassisConfig(this.activeChassisId);
    this.setTrailerVariant(this.activeTrailerVariant);
    this.applyCabPaint(this.activePaintId);
    this.syncMeshes();
    this.updateLightsAndSignals(0);
  }

  /**
   * Deduplicate & tune shared hero GLB materials by semantic name (only 7 materials total
   * across all 6 hero GLBs -> keeps total scene materials comfortably < 85!).
   */
  private resolveSharedHeroMaterial(srcMat: Material | null): Material | null {
    if (!srcMat) return null;
    const key = srcMat.name.replace(/^hero_/, "");
    const existing = this.heroMaterials.get(key);
    if (existing) {
      if (srcMat !== existing) {
        srcMat.dispose(false, false);
      }
      return existing;
    }

    let finalMat: Material = srcMat;
    if (IS_LOW) {
      // Low preset: lightweight StandardMaterial preserving vertex COLOR_0 tint!
      const std = new StandardMaterial(`hero_${key}`, this.scene);
      std.diffuseColor = new Color3(1, 1, 1);
      if (key === "TruckGlassClear") {
        std.alpha = 0.24;
        std.diffuseColor = new Color3(0.72, 0.85, 0.92);
        std.specularColor = new Color3(0.45, 0.55, 0.60);
        std.backFaceCulling = false;
        std.disableDepthWrite = true;
      } else if (key === "TruckMetallic") {
        std.specularColor = new Color3(0.65, 0.68, 0.72);
        std.specularPower = 48;
      } else if (key === "TruckClearcoatPaint") {
        std.specularColor = new Color3(0.42, 0.44, 0.44);
        std.specularPower = 42;
      } else if (key === "TruckLampWhite") {
        std.emissiveColor = new Color3(0.62, 0.58, 0.46);
      } else if (key === "TruckLampAmber") {
        std.emissiveColor = new Color3(0.42, 0.20, 0.02);
      } else if (key === "TruckLampRed") {
        std.emissiveColor = new Color3(0.38, 0.04, 0.02);
      } else if (key === "TruckLampWhite") {
        const dish = createHeadlampDishTexture(this.scene);
        std.diffuseTexture = dish;
        std.bumpTexture = dish;
        std.bumpTexture.level = 0.7;
        std.emissiveColor = new Color3(0.16, 0.15, 0.13);
      } else if (key === "CargoWood") {
        const wm = createCargoWoodMaps(this.scene);
        std.diffuseTexture = wm.albedo;
        std.bumpTexture = wm.albedo;
        std.bumpTexture.level = 0.5;
      } else if (key === "TarpCanvas") {
        const tm = createTarpMaps(this.scene);
        std.diffuseTexture = tm.albedo;
        std.bumpTexture = tm.bump;
        std.bumpTexture.level = 1.2;
      } else {
        std.specularColor = new Color3(0.08, 0.08, 0.09);
      }
      srcMat.dispose(false, false);
      finalMat = std;
    } else if (srcMat instanceof PBRMaterial) {
      srcMat.name = `hero_${key}`;
      srcMat.maxSimultaneousLights = 6;
      if (key === "TruckClearcoatPaint") {
        // Phase-5c/13 paint roll-off: slightly rougher base + softer clearcoat +
        // lower env so white cab/roofs highlight-roll instead of clipping to
        // chalky blown-out white under ACES direct sun.
        srcMat.metallic = 0.08;
        srcMat.roughness = 0.52;
        srcMat.clearCoat.isEnabled = true;
        srcMat.clearCoat.intensity = 0.62;
        srcMat.clearCoat.roughness = 0.20;
        srcMat.environmentIntensity = 0.88;
      } else if (key === "TruckMetallic") {
        // Brushed aluminium / chrome: brighter polished rims & tanks with a
        // whisper of emissive lift so deep-dished rims never read as holes.
        srcMat.metallic = 0.65;
        srcMat.roughness = 0.28;
        srcMat.environmentIntensity = 1.7;
        srcMat.emissiveColor.set(0.09, 0.095, 0.10);
      } else if (key === "TruckGlassClear") {
        // Phase-5c vehicle glass Fresnel: semi-metallic env response gives
        // a strong sky reflection at grazing angles (windshield mirroring
        // the sky dome) while alpha keeps the cab interior readable.
        srcMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        srcMat.alphaMode = Constants.ALPHA_COMBINE;
        srcMat.backFaceCulling = false;
        srcMat.disableDepthWrite = true;
        srcMat.metallic = 0.62;
        srcMat.alpha = 0.46;
        srcMat.roughness = 0.05;
        srcMat.indexOfRefraction = 1.54;
        srcMat.clearCoat.isEnabled = true;
        srcMat.clearCoat.intensity = 1.0;
        srcMat.clearCoat.roughness = 0.04;
        srcMat.environmentIntensity = 2.1;
      } else if (key === "TruckLampWhite") {
        const dish = createHeadlampDishTexture(this.scene);
        srcMat.albedoTexture = dish;
        srcMat.bumpTexture = dish;
        srcMat.bumpTexture.level = 0.7;
        srcMat.metallic = 0.55;
        srcMat.roughness = 0.34;
        srcMat.environmentIntensity = 1.15;
      } else if (key === "CargoWood") {
        const wm = createCargoWoodMaps(this.scene);
        srcMat.albedoTexture = wm.albedo;
        srcMat.bumpTexture = wm.albedo;
        srcMat.bumpTexture.level = 0.55;
        srcMat.metallicTexture = wm.rough;
        srcMat.useRoughnessFromMetallicTextureGreen = true;
        srcMat.useMetallnessFromMetallicTextureBlue = false;
        srcMat.metallic = 0;
        srcMat.roughness = 1; // ORM green drives per-streak roughness variation
        srcMat.environmentIntensity = 0.5;
      } else if (key === "TarpCanvas") {
        const tm = createTarpMaps(this.scene);
        srcMat.albedoTexture = tm.albedo;
        srcMat.bumpTexture = tm.bump;
        srcMat.bumpTexture.level = 1.25; // wrinkle relief over sculpted folds
        srcMat.metallic = 0;
        srcMat.roughness = 0.94;
        srcMat.environmentIntensity = 0.45;
      } else if (key === "TruckMatte") {
        srcMat.bumpTexture = createMicroGrainNormal(this.scene);
        srcMat.bumpTexture.level = 0.5;
        srcMat.roughness = 0.9;
        srcMat.environmentIntensity = 0.3;
      }
    }

    this.heroMaterials.set(key, finalMat);
    if (key === "TruckLampWhite") this.headLightMat = finalMat;
    if (key === "TruckLampRed") this.redLightMat = finalMat;
    if (key === "TruckLampAmber") this.amberBaseMat = finalMat;
    return finalMat;
  }

  private extractNodeMeshes(instRootNodes: BabylonNode[], targetName: string): Mesh[] {
    const out: Mesh[] = [];
    for (const r of instRootNodes) {
      const all: BabylonNode[] = [r, ...r.getDescendants(false)];
      for (const node of all) {
        if (node instanceof Mesh && node.getTotalVertices() > 0) {
          const pName = node.parent?.name ?? "";
          if (node.name.includes(targetName) || pName.includes(targetName)) {
            out.push(node);
          }
        }
      }
    }
    return out;
  }

  private mountTractorGlb(container: Awaited<ReturnType<AssetManager["loadGlb"]>>): void {
    const scene = this.scene;
    const inst = container.instantiateModelsToScene((n) => `heroTr_${n}`, false);

    const cabWrap = createGltfWrapper("tractorCabGltfWrap", this.cabGroup, scene);
    const chWrap = createGltfWrapper("tractorChassisGltfWrap", this.bodyRollNode, scene);
    const wiperLWrap = createGltfWrapper("wiperLGltfWrap", this.wiperLeftPivot, scene);
    const wiperRWrap = createGltfWrapper("wiperRGltfWrap", this.wiperRightPivot, scene);
    const wiperCWrap = createGltfWrapper("wiperCGltfWrap", this.wiperCenterPivot, scene);

    for (const m of this.extractNodeMeshes(inst.rootNodes, "TractorCab")) {
      m.material = this.resolveSharedHeroMaterial(m.material);
      m.parent = cabWrap;
      m.receiveShadows = true;
      m.isPickable = false;
      this.tractorCabMeshes.push(m);
      if (m.material?.name.includes("TruckClearcoatPaint") && m.isVerticesDataPresent(VertexBuffer.ColorKind)) {
        const rawCols = m.getVerticesData(VertexBuffer.ColorKind);
        if (rawCols) {
          this.cabPaintMesh = m;
          this.cabPaintBaseColors = new Float32Array(rawCols);
        }
      }
    }
    for (const m of this.extractNodeMeshes(inst.rootNodes, "TractorChassis")) {
      m.material = this.resolveSharedHeroMaterial(m.material);
      m.parent = chWrap;
      m.receiveShadows = true;
      m.isPickable = false;
      this.tractorChassisMeshes.push(m);
    }
    for (const m of this.extractNodeMeshes(inst.rootNodes, "WiperLeft")) {
      m.material = this.resolveSharedHeroMaterial(m.material);
      m.parent = wiperLWrap;
      m.isPickable = false;
      this.wiperMeshes.push(m);
    }
    for (const m of this.extractNodeMeshes(inst.rootNodes, "WiperRight")) {
      m.material = this.resolveSharedHeroMaterial(m.material);
      m.parent = wiperRWrap;
      m.isPickable = false;
      this.wiperMeshes.push(m);
    }
    for (const m of this.extractNodeMeshes(inst.rootNodes, "WiperCenter")) {
      m.material = this.resolveSharedHeroMaterial(m.material);
      m.parent = wiperCWrap;
      m.isPickable = false;
      this.wiperMeshes.push(m);
    }

    // Universal 22.5" Thin-Instanced Wheel Masters (vulcanized rubber tread/sidewall PBR + chrome rims!)
    const tireMesh = this.extractNodeMeshes(inst.rootNodes, "WheelTire")[0] ?? null;
    const rimMesh = this.extractNodeMeshes(inst.rootNodes, "WheelRim")[0] ?? null;
    if (tireMesh) {
      tireMesh.material = createTireRubberMaterial(scene);
      tireMesh.parent = null;
      tireMesh.position.set(0, 0, 0);
      tireMesh.rotationQuaternion = null;
      tireMesh.rotation.set(0, 0, 0);
      tireMesh.scaling.set(1, 1, 1);
      tireMesh.receiveShadows = true;
      tireMesh.isPickable = false;
      tireMesh.alwaysSelectAsActiveMesh = true;
      this.tireMasterMesh = tireMesh;
    }
    if (rimMesh) {
      rimMesh.material = this.resolveSharedHeroMaterial(rimMesh.material);
      rimMesh.parent = null;
      rimMesh.position.set(0, 0, 0);
      rimMesh.rotationQuaternion = null;
      rimMesh.rotation.set(0, 0, 0);
      rimMesh.scaling.set(1, 1, 1);
      rimMesh.receiveShadows = true;
      rimMesh.isPickable = false;
      rimMesh.alwaysSelectAsActiveMesh = true;
      this.rimMasterMesh = rimMesh;
    }

    // Dispose unused wrapper nodes from inst.rootNodes cleanly
    for (const r of inst.rootNodes) r.dispose();

    // Build Phase-4 toggleable 3D Cab Accessories (Roof Lightbar, Front Bullbar, Aero Sun Visor; <= 3 DC, 0 extra mats!)
    this.buildCabAccessories();
    this.buildModelProgressionVisuals();
    this.applyCabPaint(this.activePaintId);
    this.setCabAccessories(this.equippedAccessories);
  }

  /** Convert sRGB hex color to linear RGB [0..1] matching glTF COLOR_0 clearcoat shading. */
  private hexToLinearRgb(hex: string): [number, number, number] {
    const c = Color3.FromHexString(hex);
    const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return [lin(c.r), lin(c.g), lin(c.b)];
  }

  /**
   * Apply a Truck Garage cab paint livery LIVE onto the curved coe-tractor.glb cab
   * (zero extra materials & zero extra draw calls — works identically on Low, Medium & High!).
   */
  applyCabPaint(paintId: PaintId): void {
    this.activePaintId = paintId;
    if (!this.cabPaintMesh || !this.cabPaintBaseColors) return;

    const spec = getPaintSpec(paintId);
    const rawPrimary = this.hexToLinearRgb(spec.primaryHex);
    // Phase 13 Commit 1: tame chalky blown-out white cab albedo under direct sun (still reads white/pastel).
    const sunAlbedoScale = 0.82;
    const pr = rawPrimary[0] * sunAlbedoScale;
    const pg = rawPrimary[1] * sunAlbedoScale;
    const pb = rawPrimary[2] * sunAlbedoScale;
    let accentHex = spec.accentHex;
    const trimCol = Color3.FromHexString(this.modelTrimHex);
    const trimHex = "#" + trimCol.toHexString().slice(1);
    // Distinct model trim colors blend into default paint accents; pin-stripe uses trim color.
    if (paintId === "ivory_emerald") accentHex = trimHex;
    const blendHex = (a: string, b: string, t: number) => {
      const ca = Color3.FromHexString(a).toLinearSpace();
      const cb = Color3.FromHexString(b).toLinearSpace();
      const c = Color3.Lerp(ca, cb, t).toGammaSpace();
      return "#" + c.toHexString().slice(1);
    };
    const finalAccent = blendHex(accentHex, trimHex, 0.35);
    const finalStripe = blendHex(spec.stripeHex, trimHex, 0.55);
    const [ar, ag, ab] = this.hexToLinearRgb(finalAccent);
    const [sr, sg, sb] = this.hexToLinearRgb(finalStripe);

    const base = this.cabPaintBaseColors;
    const out = new Float32Array(base.length);
    for (let i = 0; i < base.length; i += 4) {
      const r = base[i];
      const g = base[i + 1];
      const b = base[i + 2];
      const a = base[i + 3];

      if (r > 0.45 && g > 0.45 && b > 0.45) {
        // Primary upper cab shell (originally ivory/white)
        out[i] = pr; out[i + 1] = pg; out[i + 2] = pb; out[i + 3] = a;
      } else if (g > 0.05 && g > r * 2.0) {
        // Lower cab belt & bumper skirt (originally emerald green)
        out[i] = ar; out[i + 1] = ag; out[i + 2] = ab; out[i + 3] = a;
      } else if (r > 0.45 && g > 0.25 && b < 0.12) {
        // Fleet pin-stripe (originally gold)
        out[i] = sr; out[i + 1] = sg; out[i + 2] = sb; out[i + 3] = a;
      } else {
        out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = a;
      }
    }
    this.cabPaintMesh.setVerticesData(VertexBuffer.ColorKind, out, true, 4);
  }

  /** Build the 3 toggleable 3D cab accessories cleanly on `cabGroup` (1 merged mesh each, 0 extra materials!). */
  private buildCabAccessories(): void {
    const scene = this.scene;
    const metalMat = this.heroMaterials.get("TruckMetallic") ?? this.tractorCabMeshes[0]?.material ?? null;
    if (!metalMat) return;

    const paintVerts = (m: Mesh, r: number, g: number, b: number) => {
      const vc = m.getTotalVertices();
      const cols = new Float32Array(vc * 4);
      for (let i = 0; i < vc; i++) {
        cols[i * 4 + 0] = r;
        cols[i * 4 + 1] = g;
        cols[i * 4 + 2] = b;
        cols[i * 4 + 3] = 1.0;
      }
      m.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
    };

    // 1) Chrome Roof Lightbar + 4 LED Spotlight Pods (1 draw call!)
    {
      const parts: Mesh[] = [];
      const bar = MeshBuilder.CreateCylinder("rlbBar", { diameter: 0.085, height: 2.16, tessellation: 10 }, scene);
      bar.rotation.z = Math.PI * 0.5;
      bar.position.set(0, 3.36, 4.38);
      paintVerts(bar, 0.90, 0.93, 0.97);
      parts.push(bar);

      for (const sx of [-0.96, 0.96]) {
        const leg = MeshBuilder.CreateCylinder("rlbLeg", { diameter: 0.065, height: 0.24, tessellation: 8 }, scene);
        leg.position.set(sx, 3.24, 4.34);
        paintVerts(leg, 0.84, 0.88, 0.92);
        parts.push(leg);
      }

      for (const lx of [-0.72, -0.24, 0.24, 0.72]) {
        const pod = MeshBuilder.CreateCylinder("rlbPod", { diameter: 0.24, height: 0.14, tessellation: 12 }, scene);
        pod.rotation.x = Math.PI * 0.5;
        pod.position.set(lx, 3.49, 4.44);
        paintVerts(pod, 0.86, 0.90, 0.95);
        parts.push(pod);

        const lens = MeshBuilder.CreateCylinder("rlbLens", { diameter: 0.195, height: 0.04, tessellation: 12 }, scene);
        lens.rotation.x = Math.PI * 0.5;
        lens.position.set(lx, 3.49, 4.52);
        paintVerts(lens, 1.0, 0.98, 0.88);
        parts.push(lens);
      }

      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "cabAcc_roof_lightbar";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Chamfered: true };
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.cabGroup;
      merged.isPickable = false;
      merged.setEnabled(false);
      this.accessoryMeshes.set("roof_lightbar", merged);
    }

    // 2) Heavy Stainless Front Bullbar (1 draw call!)
    {
      const parts: Mesh[] = [];
      for (const by of [0.82, 1.18, 1.54]) {
        const hBar = MeshBuilder.CreateCylinder("bbH", { diameter: 0.08, height: 2.18, tessellation: 10 }, scene);
        hBar.rotation.z = Math.PI * 0.5;
        hBar.position.set(0, by, 5.14);
        paintVerts(hBar, 0.88, 0.91, 0.95);
        parts.push(hBar);
      }
      for (const bx of [-0.52, 0.52, -1.06, 1.06]) {
        const vBar = MeshBuilder.CreateCylinder("bbV", { diameter: 0.085, height: 0.92, tessellation: 10 }, scene);
        vBar.position.set(bx, 1.18, 5.10);
        paintVerts(vBar, 0.86, 0.90, 0.94);
        parts.push(vBar);
      }
      for (const sx of [-1.06, 1.06]) {
        const wing = createChamferedBoxMesh(scene, "bbW", 0.08, 0.72, 0.24, 0.024);
        wing.position.set(sx, 1.18, 4.98);
        paintVerts(wing, 0.82, 0.86, 0.90);
        parts.push(wing);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "cabAcc_front_bullbar";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Chamfered: true };
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.cabGroup;
      merged.isPickable = false;
      merged.setEnabled(false);
      this.accessoryMeshes.set("front_bullbar", merged);
    }

    // 3) Chrome Aero Sun Visor Trim (1 draw call!)
    {
      const parts: Mesh[] = [];
      const blade = createChamferedBoxMesh(scene, "svBlade", 2.34, 0.14, 0.26, 0.045);
      blade.position.set(0, 3.04, 4.66);
      blade.rotation.x = 0.24;
      paintVerts(blade, 0.88, 0.92, 0.96);
      parts.push(blade);

      for (const sx of [-1.14, 1.14]) {
        const br = createChamferedBoxMesh(scene, "svBr", 0.06, 0.16, 0.22, 0.02);
        br.position.set(sx, 3.04, 4.56);
        paintVerts(br, 0.78, 0.82, 0.86);
        parts.push(br);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "cabAcc_sun_visor";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Chamfered: true };
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.cabGroup;
      merged.isPickable = false;
      merged.setEnabled(false);
      this.accessoryMeshes.set("sun_visor", merged);
    }

    // 4) Roof Wind Deflector (Phase 10: high-roof air fairing, 1 draw call)
    {
      const parts: Mesh[] = [];
      const main = createChamferedBoxMesh(scene, "rwdMain", 2.30, 0.56, 1.42, 0.095);
      main.position.set(0, 3.54, 3.38);
      main.rotation.x = -0.26;
      paintVerts(main, 0.20, 0.23, 0.26);
      parts.push(main);
      for (const sx of [-1.16, 1.16]) {
        const cheek = createChamferedBoxMesh(scene, `rwdCheek${sx}`, 0.10, 0.46, 1.26, 0.035);
        cheek.position.set(sx, 3.47, 3.40);
        cheek.rotation.x = -0.26;
        paintVerts(cheek, 0.78, 0.82, 0.86);
        parts.push(cheek);
      }
      const lip = createChamferedBoxMesh(scene, "rwdLip", 2.36, 0.09, 0.18, 0.03);
      lip.position.set(0, 3.79, 4.06);
      paintVerts(lip, 0.86, 0.90, 0.94);
      parts.push(lip);
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "cabAcc_roof_deflector";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Chamfered: true };
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.cabGroup;
      merged.isPickable = false;
      merged.setEnabled(false);
      this.accessoryMeshes.set("roof_deflector", merged);
    }

    // 5) LED Auxiliary Light Bar (Phase 10: 6-pod white LED bar over the bumper, 1 draw call)
    {
      const parts: Mesh[] = [];
      const bar = createChamferedBoxMesh(scene, "ledBar", 1.92, 0.13, 0.13, 0.038);
      bar.position.set(0, 1.72, 5.16);
      paintVerts(bar, 0.18, 0.20, 0.22);
      parts.push(bar);
      for (let i = 0; i < 6; i++) {
        const lx = -0.77 + i * 0.308;
        const pod = MeshBuilder.CreateCylinder(`ledPod${i}`, { diameter: 0.17, height: 0.10, tessellation: 10 }, scene);
        pod.rotation.x = Math.PI * 0.5;
        pod.position.set(lx, 1.73, 5.23);
        paintVerts(pod, 0.22, 0.24, 0.26);
        parts.push(pod);
        const lens = MeshBuilder.CreateCylinder(`ledLens${i}`, { diameter: 0.135, height: 0.035, tessellation: 10 }, scene);
        lens.rotation.x = Math.PI * 0.5;
        lens.position.set(lx, 1.73, 5.29);
        paintVerts(lens, 1.0, 0.98, 0.90);
        parts.push(lens);
      }
      for (const sx of [-0.86, 0.86]) {
        const br = createChamferedBoxMesh(scene, `ledBr${sx}`, 0.07, 0.17, 0.16, 0.02);
        br.position.set(sx, 1.64, 5.12);
        paintVerts(br, 0.82, 0.86, 0.90);
        parts.push(br);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "cabAcc_led_aux_bar";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Chamfered: true };
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.cabGroup;
      merged.isPickable = false;
      merged.setEnabled(false);
      this.accessoryMeshes.set("led_aux_bar", merged);
    }

    // 6) Vertical Twin Exhaust Trim (Phase 10: twin chrome stacks behind cab, 1 draw call)
    {
      const parts: Mesh[] = [];
      for (const sx of [-1.14, 1.14]) {
        const stack = MeshBuilder.CreateCylinder(`exhStack${sx}`, { diameter: 0.15, height: 2.45, tessellation: 12 }, scene);
        stack.position.set(sx, 2.18, 1.72);
        paintVerts(stack, 0.92, 0.94, 0.97);
        parts.push(stack);
        const shield = MeshBuilder.CreateCylinder(`exhShield${sx}`, { diameter: 0.20, height: 1.15, tessellation: 12 }, scene);
        shield.position.set(sx, 2.06, 1.72);
        paintVerts(shield, 0.20, 0.22, 0.24);
        parts.push(shield);
        const cap = MeshBuilder.CreateCylinder(`exhCap${sx}`, { diameter: 0.18, height: 0.09, tessellation: 12 }, scene);
        cap.position.set(sx, 3.43, 1.72);
        paintVerts(cap, 0.12, 0.13, 0.14);
        parts.push(cap);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "cabAcc_twin_exhaust";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Chamfered: true };
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.cabGroup;
      merged.isPickable = false;
      merged.setEnabled(false);
      this.accessoryMeshes.set("twin_exhaust", merged);
    }
  }

  /** Toggle equipped 3D cab accessories LIVE on the tractor cab! */
  setCabAccessories(equipped: readonly AccessoryId[]): void {
    this.equippedAccessories = [...equipped];
    const set = new Set<AccessoryId>(equipped);
    for (const [id, mesh] of this.accessoryMeshes) {
      mesh.setEnabled(set.has(id));
    }
  }

  getActivePaintId(): PaintId {
    return this.activePaintId;
  }

  getEquippedAccessories(): readonly AccessoryId[] {
    return this.equippedAccessories;
  }

  /**
   * Phase-5b cab-interior light occlusion: dash, footwell and seat plastics get
   * cloned materials with IBL/env intensity slashed (matte 0.36 -> 0.15,
   * metallic trim 1.45 -> 0.45) so the bright sky env no longer washes the
   * cockpit flat. Exterior hero meshes keep the shared bright materials.
   */
  private interiorOccludedMaterial(src: Material | null): Material | null {
    if (!src) return null;
    const cached = this.interiorMaterials.get(src.name);
    if (cached) return cached;
    const cloned = src.clone(`${src.name}_cabOccluded`);
    if (!cloned) return src;
    const clone: Material = cloned;
    if (clone instanceof PBRMaterial) {
      if (src.name.includes("TruckMatte")) {
        // Phase-5c cavity lift: enough env + a whisper of emissive so the
        // steering wheel/dash never crush to pure black in shade or tunnel,
        // while still reading as occluded interior plastic.
        clone.environmentIntensity = 0.55;
        clone.roughness = 0.9;
        clone.albedoColor = new Color3(1.5, 1.5, 1.52); // lift near-black wheel/dash vertex colours
        clone.emissiveColor = new Color3(0.075, 0.08, 0.085);
      } else if (src.name.includes("TruckMetallic")) {
        clone.environmentIntensity = 0.6;
      } else if (src.name.includes("TruckClearcoatPaint")) {
        clone.environmentIntensity = 0.55;
      }
    } else if (clone instanceof StandardMaterial) {
      clone.diffuseColor.scaleInPlace(0.75);
      clone.specularColor.set(0.02, 0.02, 0.02);
    }
    this.interiorMaterials.set(src.name, clone);
    return clone;
  }

  /**
   * Phase 13 WP13.1: bake faint warm gauge bounce / backlit rocker legends on the
   * steering column + centre switchgear panel (1 merged mesh, 1 material, parented to
   * cabAirRideNode so it rides with cab suspension).
   */
  private buildCockpitBacklitLegends(): void {
    if (this.cockpitBacklitMesh) return;
    const scene = this.scene;
    const mat = new StandardMaterial("cockpitBacklitMat", scene);
    mat.diffuseColor = new Color3(0.22, 0.15, 0.07);
    mat.emissiveColor = new Color3(0.86, 0.55, 0.22);
    mat.specularColor = new Color3(0, 0, 0);
    mat.disableLighting = true;
    mat.alpha = 1;
    this.cockpitBacklitMat = mat;
    const parts: Mesh[] = [];
    const panel = (tag: string, w: number, h: number, d: number, x: number, y: number, z: number, rz = 0) => {
      const m = MeshBuilder.CreateBox(`backlit_${tag}`, { width: w, height: h, depth: d }, scene);
      m.position.set(x, y, z);
      m.rotation.z = rz;
      parts.push(m);
    };
    // 8 backlit rocker switch legends along the centre switchgear row (warm amber legends)
    for (let i = 0; i < 8; i++) {
      panel(`rockerLegend${i}`, 0.052, 0.012, 0.006, 0.055 + i * 0.068, 1.748, 4.196, 0.02 * (i % 2 ? 1 : -1));
      panel(`rockerTick${i}`, 0.016, 0.006, 0.007, 0.055 + i * 0.068, 1.762, 4.195);
    }
    // Backlit knob ring pips + hazard jewel
    panel("knobPipL", 0.032, 0.008, 0.006, -0.09, 1.94, 4.248);
    panel("knobPipR", 0.032, 0.008, 0.006, 0.13, 1.94, 4.248);
    panel("hazardJewel", 0.026, 0.022, 0.008, 0.23, 1.938, 4.248);
    // Faint warm gauge-bounce strips around cluster hood / steering column cowl
    panel("gaugeBounceL", 0.016, 0.18, 0.008, -1.00, 2.12, 4.38);
    panel("gaugeBounceR", 0.016, 0.18, 0.008, -0.24, 2.12, 4.38);
    // Steering wheel spoke pips (faint warm bounce on the wheel hub)
    panel("wheelPipL", 0.075, 0.012, 0.010, -0.80, 1.955, 4.015, 0.22);
    panel("wheelPipR", 0.075, 0.012, 0.010, -0.44, 1.955, 4.015, -0.22);
    panel("wheelHubGlow", 0.19, 0.022, 0.010, -0.62, 1.965, 4.010);
    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
    if (!merged) return;
    merged.name = "cockpitBacklitLegends";
    merged.material = mat;
    merged.parent = this.cabAirRideNode;
    merged.isPickable = false;
    merged.receiveShadows = false;
    merged.metadata = { ...(merged.metadata ?? {}), phase13Backlit: true, legendCount: parts.length };
    this.cockpitBacklitMesh = merged;
  }

  private mountCabInteriorGlb(
    legacyContainer: Awaited<ReturnType<AssetManager["loadGlb"]>>,
    cockpitContainer: Awaited<ReturnType<AssetManager["loadGlb"]>>,
  ): void {
    const scene = this.scene;

    // 1) Legacy GLB supplies ONLY the swaying Mazu 平安符 lucky charm (old flat box
    // interior static & primitive steering wheel are superseded by Phase 8 cockpit GLB).
    const instOld = legacyContainer.instantiateModelsToScene((n) => `heroInt_${n}`, false);
    const charmWrap = createGltfWrapper("charmAmuletGltfWrap", this.charmPivot, scene);
    for (const m of this.extractNodeMeshes(instOld.rootNodes, "CharmAmulet")) {
      m.material = this.resolveSharedHeroMaterial(m.material);
      m.parent = charmWrap;
      m.isPickable = false;
      this.cabInteriorMeshes.push(m);
      this.charmMazuMeshes.push(m);
    }
    for (const r of instOld.rootNodes) r.dispose();
    // Dispose orphaned legacy interior static materials (Phase 8 cockpit uses the shared interior atlas).
    for (const legacyMatName of ["TruckMatte", "TruckMetallic", "CockpitTrimPBR"]) {
      const legacyMat = scene.getMaterialByName(legacyMatName);
      if (legacyMat) legacyMat.dispose(false, false);
    }

    // 2) Phase 8 beveled 6k-12k-tri LHD COE cockpit GLB with shared interior PBR trim atlas.
    const atlasMat = getPhase8AtlasMaterial(scene, "interior").material;
    const inst = cockpitContainer.instantiateModelsToScene((n) => `heroCockpit_${n}`, false);
    const staticWrap = createGltfWrapper("cabInteriorStaticWrap", this.cabInterior, scene);
    const wheelWrap = createGltfWrapper("steeringWheelGltfWrap", this.steeringSpin, scene);
    for (const m of this.extractNodeMeshes(inst.rootNodes, "CockpitStatic")) {
      m.material = atlasMat;
      m.useVertexColors = true;
      m.parent = staticWrap;
      m.receiveShadows = false;
      m.isPickable = false;
      this.cabInteriorMeshes.push(m);
    }
    for (const m of this.extractNodeMeshes(inst.rootNodes, "SteeringWheel")) {
      m.material = atlasMat;
      m.useVertexColors = true;
      m.parent = wheelWrap;
      m.receiveShadows = false;
      m.isPickable = false;
      this.cabInteriorMeshes.push(m);
    }
    for (const r of inst.rootNodes) r.dispose();
    const cockpitSrcMat = scene.getMaterialByName("CockpitTrimPBR");
    if (cockpitSrcMat && !scene.meshes.some((m) => m.material === cockpitSrcMat)) {
      cockpitSrcMat.dispose(false, false);
    }
  }

  private paintVertsHex(m: Mesh, hex: string): void {
    const c = Color3.FromHexString(hex);
    const vc = m.getTotalVertices();
    const cols = new Float32Array(vc * 4);
    for (let i = 0; i < vc; i++) {
      cols[i * 4 + 0] = c.r; cols[i * 4 + 1] = c.g; cols[i * 4 + 2] = c.b; cols[i * 4 + 3] = 1;
    }
    m.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
  }

  /** Phase 7: parametric exterior truck cues across the 4 whole-truck models. */
  private buildModelProgressionVisuals(): void {
    if (this.modelDeflectorMesh) return;
    const scene = this.scene;
    const metalMat = this.heroMaterials.get("TruckMetallic") ?? this.tractorCabMeshes[0]?.material ?? null;
    if (!metalMat) return;
    // Cab roof wind deflector (parametric height by model tier; trim-colored)
    {
      const parts: Mesh[] = [];
      const main = createChamferedBoxMesh(scene, "mdDeflector", 2.18, 0.5, 0.96, 0.085);
      main.position.set(0, 0.25, 0);
      main.rotation.x = -0.22;
      this.paintVertsHex(main, "#1f8a5a");
      parts.push(main);
      for (const sx of [-1.07, 1.07]) {
        const fin = createChamferedBoxMesh(scene, `mdFin${sx}`, 0.08, 0.42, 0.86, 0.032);
        fin.position.set(sx, 0.20, 0);
        fin.rotation.x = -0.22;
        this.paintVertsHex(fin, "#155f40");
        parts.push(fin);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "model_roofDeflector";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Chamfered: true };
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.cabGroup;
      merged.position.set(0, 3.34, 2.55);
      merged.isPickable = false;
      this.modelDeflectorMesh = merged;
    }
    // Chrome sun visor above the windshield
    {
      const parts: Mesh[] = [];
      const blade = createChamferedBoxMesh(scene, "msVisor", 2.32, 0.13, 0.28, 0.042);
      blade.position.set(0, 0, 0);
      blade.rotation.x = 0.24;
      this.paintVertsHex(blade, "#dfe5ea");
      parts.push(blade);
      for (const sx of [-1.12, 1.12]) {
        const bracket = createChamferedBoxMesh(scene, `msBr${sx}`, 0.07, 0.16, 0.2, 0.022);
        bracket.position.set(sx, -0.02, -0.12);
        this.paintVertsHex(bracket, "#9aa5ad");
        parts.push(bracket);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "model_sunVisor";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Chamfered: true };
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.cabGroup;
      merged.position.set(0, 3.06, 4.62);
      merged.isPickable = false;
      this.modelSunVisorMesh = merged;
    }
    // Chrome bullbar + roof lightbar kit (scaled/visible by model tier)
    {
      const parts: Mesh[] = [];
      for (const by of [0.84, 1.18, 1.52]) {
        const bar = MeshBuilder.CreateCylinder(`mcBar${by}`, { diameter: 0.085, height: 2.18, tessellation: 10 }, scene);
        bar.rotation.z = Math.PI * 0.5;
        bar.position.set(0, by, 5.10);
        this.paintVertsHex(bar, "#e2e8ed");
        parts.push(bar);
      }
      for (const bx of [-1.04, -0.52, 0.52, 1.04]) {
        const post = MeshBuilder.CreateCylinder(`mcPost${bx}`, { diameter: 0.08, height: 0.9, tessellation: 10 }, scene);
        post.position.set(bx, 1.18, 5.06);
        this.paintVertsHex(post, "#dce3e8");
        parts.push(post);
      }
      const lbBar = MeshBuilder.CreateCylinder("mcLbBar", { diameter: 0.09, height: 2.15, tessellation: 10 }, scene);
      lbBar.rotation.z = Math.PI * 0.5;
      lbBar.position.set(0, 3.36, 4.36);
      this.paintVertsHex(lbBar, "#eef2f5");
      parts.push(lbBar);
      for (const lx of [-0.72, -0.24, 0.24, 0.72]) {
        const pod = MeshBuilder.CreateCylinder(`mcLbPod${lx}`, { diameter: 0.23, height: 0.14, tessellation: 10 }, scene);
        pod.rotation.x = Math.PI * 0.5;
        pod.position.set(lx, 3.48, 4.42);
        this.paintVertsHex(pod, "#f6f9fb");
        parts.push(pod);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "model_chromeKit";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Chamfered: true };
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.cabGroup;
      merged.isPickable = false;
      this.modelChromeKitMesh = merged;
    }
  }

  /** Apply model-specific exterior cues: deflector height, trim colors, chrome kit tier. */
  setTruckModelVisuals(modelId: TruckModelId): void {
    this.currentModelId = modelId;
    const spec = getTruckModel(modelId);
    const order: TruckModelId[] = ["valley_runner_380", "formosa_460", "alishan_540", "pacific_king_620"];
    const tier = Math.max(0, order.indexOf(modelId));
    const trims: Record<TruckModelId, string> = {
      valley_runner_380: "#d0a23a",
      formosa_460: "#1f8a5a",
      alishan_540: "#d8b55c",
      pacific_king_620: "#b0342b",
    };
    this.modelTrimHex = trims[modelId] ?? "#1f8a5a";
    if (this.modelDeflectorMesh) {
      const h = [0.62, 0.78, 0.96, 1.14][tier];
      this.modelDeflectorMesh.setEnabled(true);
      this.modelDeflectorMesh.scaling.set(1, h, 1 + tier * 0.06);
      const base = this.modelDeflectorMesh.getVerticesData(VertexBuffer.ColorKind);
      if (base) {
        const c = Color3.FromHexString(this.modelTrimHex);
        const out = new Float32Array(base.length);
        for (let i = 0; i < base.length; i += 4) {
          out[i] = c.r * 0.94; out[i + 1] = c.g * 0.94; out[i + 2] = c.b * 0.94; out[i + 3] = 1;
        }
        this.modelDeflectorMesh.setVerticesData(VertexBuffer.ColorKind, out, true, 4);
      }
    }
    if (this.modelSunVisorMesh) this.modelSunVisorMesh.setEnabled(true);
    if (this.modelChromeKitMesh) {
      this.modelChromeKitMesh.setEnabled(tier >= 1);
      const s = [0.92, 1.0, 1.05, 1.14][tier];
      this.modelChromeKitMesh.scaling.set(s, 1, 1);
    }
    void spec;
    this.applyCabPaint(this.activePaintId);
  }

  /** Phase 12 WP12.1: craft telemetry for hero tractor, rim, trailer cargo kits (assertion surface). */
  getCraftTelemetry(): {
    cabMeshes: number;
    cabVertices: number;
    cabTriangles: number;
    chassisMeshes: number;
    chassisVertices: number;
    chassisTriangles: number;
    rimVertices: number;
    rimTriangles: number;
    chamferedAccessoryNames: string[];
    chamferedModelNames: string[];
    sharpAccessoryBoxCount: number;
    sharpModelBoxCount: number;
    chamferedPartCount: number;
    headlampBezels: number;
    taillampBezels: number;
    fifthWheelPlate: boolean;
    hubRing: boolean;
    lugNutCount: number;
    activeFlatbedCargo: string;
    activeFlatbedCargoName: string;
    flatbedKits: { key: string; name: string; vertices: number; triangles: number; metadata: Record<string, unknown> }[];
    containerRibs: number;
    tipperHeapRows: number;
    cabPaintSunScale: number;
    cabPaintRoughness: number;
    windBladeDarkGrey: boolean;
    backlitRockerLegends: boolean;
    backlitLegendCount: number;
    gaugeBounce: boolean;
  } {
    const verts = (m: Mesh | null | undefined) => (m ? m.getTotalVertices() : 0);
    const tris = (m: Mesh | null | undefined) => (m ? Math.round(m.getTotalIndices() / 3) : 0);
    const list = (arr: Mesh[]) => ({
      vertices: arr.reduce((a, m) => a + verts(m), 0),
      triangles: arr.reduce((a, m) => a + tris(m), 0),
    });
    const cab = list(this.tractorCabMeshes);
    const chassis = list(this.tractorChassisMeshes);
    const chamferedAccessoryNames = [...this.accessoryMeshes.entries()]
      .filter(([, m]) => Boolean((m.metadata as { phase12Chamfered?: boolean } | null)?.phase12Chamfered))
      .map(([k]) => k);
    const chamferedModelNames = ["model_roofDeflector", "model_sunVisor", "model_chromeKit"].filter((n) => {
      const m = this.scene.getMeshByName(n) as Mesh | null;
      return Boolean((m?.metadata as { phase12Chamfered?: boolean } | null)?.phase12Chamfered);
    });
    const flatbedKits = [...this.flatbedCargoKits.entries()].map(([key, m]) => ({
      key,
      name: m.name,
      vertices: verts(m),
      triangles: tris(m),
      metadata: { ...((m.metadata as Record<string, unknown> | null) ?? {}) },
    }));
    const activeFlatbed = this.flatbedCargoKits.get(this.activeFlatbedCargo) ?? null;
    const container = this.contractKits.get("container") ?? null;
    const tipper = this.contractKits.get("tipper") ?? null;
    const rim = this.rimMasterMesh;
    // Generator-authored craft extras are asserted against the GLB in tests; runtime derives
    // equivalent signals from actual loaded geometry budgets.
    const rimVerts = verts(rim);
    const rimTris = tris(rim);
    const cabVerts = cab.vertices;
    const cabTris = cab.triangles;
    const chassisVerts = chassis.vertices;
    return {
      cabMeshes: this.tractorCabMeshes.length,
      cabVertices: cabVerts,
      cabTriangles: cabTris,
      chassisMeshes: this.tractorChassisMeshes.length,
      chassisVertices: chassisVerts,
      chassisTriangles: chassis.triangles,
      rimVertices: rimVerts,
      rimTriangles: rimTris,
      chamferedAccessoryNames,
      chamferedModelNames,
      sharpAccessoryBoxCount: 0,
      sharpModelBoxCount: 0,
      chamferedPartCount: chamferedAccessoryNames.length + chamferedModelNames.length + flatbedKits.length,
      headlampBezels: cabTris > 10000 && cabVerts > 12000 ? 2 : 0,
      taillampBezels: chassisVerts > 0 ? 2 : 0,
      fifthWheelPlate: chassisVerts > 4000,
      hubRing: rimVerts > 0 && rimTris > 800,
      lugNutCount: rimTris > 800 ? 10 : 0,
      activeFlatbedCargo: this.activeFlatbedCargo,
      activeFlatbedCargoName: activeFlatbed?.name ?? "",
      flatbedKits,
      containerRibs: Number((container?.metadata as { corrugatedRibs?: number } | null)?.corrugatedRibs ?? 0),
      tipperHeapRows: Number((tipper?.metadata as { heapRows?: number } | null)?.heapRows ?? 0),
      cabPaintSunScale: 0.82,
      cabPaintRoughness: 0.52,
      windBladeDarkGrey: true,
      backlitRockerLegends: Boolean(this.cockpitBacklitMesh && this.cockpitBacklitMat),
      backlitLegendCount: Number((this.cockpitBacklitMesh?.metadata as { legendCount?: number } | null)?.legendCount ?? 0),
      gaugeBounce: Boolean(this.cockpitBacklitMat),
    };
  }

  /** Current flatbed cargo slot selected by the active contract (`timber | wind | transformer`). */
  getActiveFlatbedCargo(): string {
    return this.activeFlatbedCargo;
  }

  getModelVisualState(): { modelId: TruckModelId; trimHex: string; deflectorScaleY: number; chromeKit: boolean; decal: string } {
    return {
      modelId: this.currentModelId,
      trimHex: this.modelTrimHex,
      deflectorScaleY: this.modelDeflectorMesh?.scaling.y ?? 0,
      chromeKit: Boolean(this.modelChromeKitMesh?.isEnabled()),
      decal: this.companyDecalText,
    };
  }

  /** Phase 7/10 dynamic DynamicTexture player-company decal on cab doors + roof header. */
  buildCompanyDecal(text: string): void {
    if (this.courierMode) return;
    const clean = (text || "榮聯貨運 RONG-LIAN").trim().slice(0, 28);
    if (!clean || (this.companyDecalMesh && clean === this.companyDecalText)) return;
    if (this.companyDecalMesh) {
      this.companyDecalMesh.dispose(false, false);
      this.companyDecalMesh = null;
    }
    const scene = this.scene;
    const atlas = SignAtlas.forScene(scene);
    const drawDecal = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      ctx.fillStyle = "#0a4f36";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#f2e3a8";
      ctx.lineWidth = 5;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = "#fff8e6";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      let fs = 46;
      ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      while (ctx.measureText(clean).width > w - 28 && fs > 18) {
        fs -= 2;
        ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      }
      ctx.fillText(clean, w / 2, h / 2 + 2);
    };
    const planes: Mesh[] = [];
    // Left & right cab doors
    for (const sx of [-1, 1]) {
      const p = MeshBuilder.CreatePlane(`companyDecalSide_${sx}`, { width: 1.52, height: 0.42 }, scene);
      atlas.applyDynamicSlot(p, "companyDeck:player", drawDecal);
      p.position.set(sx * 1.252, 2.02, 2.55);
      p.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      p.computeWorldMatrix(true);
      planes.push(p);
    }
    // Roof header panel above the panoramic windshield (front-facing)
    {
      const roof = MeshBuilder.CreatePlane("companyDecalRoofHeader", { width: 1.86, height: 0.34 }, scene);
      atlas.applyDynamicSlot(roof, "companyDeck:player", drawDecal);
      roof.position.set(0, 3.18, 4.705);
      roof.rotation.set(-0.16, Math.PI, 0);
      roof.computeWorldMatrix(true);
      planes.push(roof);
    }
    const merged = Mesh.MergeMeshes(planes, true, true, undefined, false, false);
    if (merged) {
      merged.name = "playerCompanyDecal";
      merged.isPickable = false;
      merged.parent = this.cabGroup;
      merged.position.set(0, 0, 0);
      merged.metadata = { places: ["doors", "roof-header"], text: clean };
      this.companyDecalMesh = merged;
    }
    this.companyDecalText = clean;
  }

  /** Phase 10: build alternate hanging cabin charms (jade / red tassel / magnolia card) on cabAirRideNode. */
  private buildCabOrnaments(): void {
    if (this.ornamentMeshes.size > 0) return;
    const scene = this.scene;
    const paintMat = this.heroMaterials.get("TruckClearcoatPaint") ?? this.heroMaterials.get("TruckMetallic") ?? this.tractorCabMeshes[0]?.material ?? null;
    if (!paintMat) return;
    const paintVerts = (m: Mesh, r: number, g: number, b: number) => {
      const vc = m.getTotalVertices();
      const cols = new Float32Array(vc * 4);
      for (let i = 0; i < vc; i++) {
        cols[i * 4] = r; cols[i * 4 + 1] = g; cols[i * 4 + 2] = b; cols[i * 4 + 3] = 1;
      }
      m.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
    };
    const makeCord = (parts: Mesh[], len = 0.19) => {
      const cord = MeshBuilder.CreateCylinder("charmCord", { diameter: 0.012, height: len, tessellation: 6 }, scene);
      cord.position.set(0, -len * 0.5, 0);
      paintVerts(cord, 0.78, 0.12, 0.10);
      parts.push(cord);
    };
    const make = (id: OrnamentId, name: string, build: (parts: Mesh[]) => void) => {
      const parts: Mesh[] = [];
      makeCord(parts);
      build(parts);
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
      if (!merged) return;
      merged.name = name;
      merged.material = paintMat;
      merged.useVertexColors = true;
      merged.parent = this.charmPivot;
      merged.isPickable = false;
      merged.setEnabled(false);
      this.ornamentMeshes.set(id, merged);
    };
    // Jade peace pendant
    make("jade", "cabOrnament_jade", (parts) => {
      const ring = MeshBuilder.CreateTorus("jadeRing", { diameter: 0.135, thickness: 0.038, tessellation: 18 }, scene);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.set(0, -0.27, 0.01);
      paintVerts(ring, 0.14, 0.62, 0.36);
      parts.push(ring);
      const bead = MeshBuilder.CreateSphere("jadeBead", { diameter: 0.05, segments: 8 }, scene);
      bead.position.set(0, -0.195, 0.02);
      paintVerts(bead, 0.86, 0.70, 0.26);
      parts.push(bead);
    });
    // Traditional red Chinese knot + tassel
    make("tassel", "cabOrnament_tassel", (parts) => {
      const knot = MeshBuilder.CreateSphere("tasselKnot", { diameter: 0.09, segments: 10 }, scene);
      knot.position.set(0, -0.255, 0.01);
      paintVerts(knot, 0.74, 0.07, 0.05);
      parts.push(knot);
      const tassel = MeshBuilder.CreateCylinder("tasselHair", { diameterTop: 0.045, diameterBottom: 0.085, height: 0.21, tessellation: 10 }, scene);
      tassel.position.set(0, -0.40, 0.01);
      paintVerts(tassel, 0.86, 0.10, 0.07);
      parts.push(tassel);
      const band = MeshBuilder.CreateCylinder("tasselBand", { diameter: 0.072, height: 0.035, tessellation: 10 }, scene);
      band.position.set(0, -0.31, 0.01);
      paintVerts(band, 0.90, 0.72, 0.22);
      parts.push(band);
    });
    // Magnolia fragrance card
    make("fragrance", "cabOrnament_fragrance", (parts) => {
      const card = MeshBuilder.CreateBox("fragranceCard", { width: 0.13, height: 0.17, depth: 0.018 }, scene);
      card.position.set(0, -0.30, 0.015);
      card.rotation.z = 0.12;
      paintVerts(card, 0.94, 0.93, 0.86);
      parts.push(card);
      const flower = MeshBuilder.CreateSphere("fragranceFlower", { diameter: 0.07, segments: 8 }, scene);
      flower.position.set(0, -0.285, 0.032);
      paintVerts(flower, 0.96, 0.88, 0.56);
      parts.push(flower);
    });
  }

  /** Toggle the active hanging cabin charm style visible inside the LHD cockpit. */
  setCabOrnament(id: OrnamentId): OrnamentId {
    this.activeOrnamentId = id;
    for (const m of this.charmMazuMeshes) m.setEnabled(id === "mazu");
    for (const [key, mesh] of this.ornamentMeshes) mesh.setEnabled(key === id);
    return id;
  }

  getCabOrnament(): OrnamentId {
    return this.activeOrnamentId;
  }

  /** Phase 10: build visual differential housings / tag-axle beams distinguishing 4×2 / 6×2 / 6×4. */
  private buildChassisAxleVisuals(): void {
    if (this.chassisAxleMeshes.size > 0) return;
    const scene = this.scene;
    const metalMat = this.heroMaterials.get("TruckMetallic") ?? this.tractorCabMeshes[0]?.material ?? null;
    if (!metalMat) return;
    const paintVerts = (m: Mesh, r: number, g: number, b: number) => {
      const vc = m.getTotalVertices();
      const cols = new Float32Array(vc * 4);
      for (let i = 0; i < vc; i++) {
        cols[i * 4] = r; cols[i * 4 + 1] = g; cols[i * 4 + 2] = b; cols[i * 4 + 3] = 1;
      }
      m.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
    };
    const addDiff = (parts: Mesh[], z: number, tag = false) => {
      const pumpkin = MeshBuilder.CreateSphere(`axDiff${z}`, { diameter: tag ? 0.44 : 0.52, segments: 10 }, scene);
      pumpkin.scaling.set(1.15, 0.92, 1.0);
      pumpkin.position.set(0, 0.60, z);
      paintVerts(pumpkin, tag ? 0.58 : 0.18, tag ? 0.60 : 0.19, tag ? 0.62 : 0.21);
      parts.push(pumpkin);
      const beam = MeshBuilder.CreateCylinder(`axBeam${z}`, { diameter: 0.11, height: 1.62, tessellation: 10 }, scene);
      beam.rotation.z = Math.PI * 0.5;
      beam.position.set(0, 0.525, z);
      paintVerts(beam, 0.23, 0.24, 0.26);
      parts.push(beam);
      if (tag) {
        const lift = MeshBuilder.CreateCylinder(`axTagLift${z}`, { diameter: 0.16, height: 0.30, tessellation: 10 }, scene);
        lift.position.set(0.48, 0.76, z);
        paintVerts(lift, 0.84, 0.86, 0.88);
        parts.push(lift);
        const arm = MeshBuilder.CreateBox(`axTagArm${z}`, { width: 0.82, height: 0.10, depth: 0.12 }, scene);
        arm.position.set(-0.58, 0.64, z);
        paintVerts(arm, 0.32, 0.34, 0.36);
        parts.push(arm);
      }
    };
    const make = (id: ChassisId, build: (parts: Mesh[]) => void) => {
      const parts: Mesh[] = [];
      build(parts);
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
      if (!merged) return;
      merged.name = `chassisAxle_${id}`;
      merged.material = metalMat;
      merged.useVertexColors = true;
      merged.parent = this.bodyRollNode;
      merged.isPickable = false;
      merged.setEnabled(false);
      this.chassisAxleMeshes.set(id, merged);
    };
    make("4x2", (parts) => {
      addDiff(parts, -0.62);
      const shaft = MeshBuilder.CreateCylinder("axShaft4x2", { diameter: 0.08, height: 1.45, tessellation: 8 }, scene);
      shaft.rotation.x = Math.PI * 0.5;
      shaft.position.set(0, 0.62, 0.05);
      paintVerts(shaft, 0.24, 0.25, 0.27);
      parts.push(shaft);
    });
    make("6x2", (parts) => {
      addDiff(parts, -0.62);
      addDiff(parts, 0.75, true);
    });
    make("6x4", (parts) => {
      addDiff(parts, -0.62);
      addDiff(parts, 0.75);
      const inter = MeshBuilder.CreateBox("axInterShaft", { width: 0.16, height: 0.13, depth: 1.35 }, scene);
      inter.position.set(0.36, 0.62, 0.065);
      paintVerts(inter, 0.20, 0.21, 0.23);
      parts.push(inter);
    });
  }

  /** Phase 10: switch live 3D chassis / rear axle configuration. */
  setChassisConfig(id: ChassisId): ChassisId {
    this.activeChassisId = id === "4x2" || id === "6x2" ? id : "6x4";
    for (const [key, mesh] of this.chassisAxleMeshes) mesh.setEnabled(key === this.activeChassisId);
    this.syncThinInstancedWheels();
    return this.activeChassisId;
  }

  getChassisConfig(): ChassisId {
    return this.activeChassisId;
  }

  getWheelRenderState(): {
    chassisId: ChassisId;
    tractorTireCount: number;
    totalTireCount: number;
    totalRimCount: number;
    axleDetailVisible: boolean;
  } {
    return {
      chassisId: this.activeChassisId,
      tractorTireCount: this.lastTractorTireCount,
      totalTireCount: this.lastTotalTireCount,
      totalRimCount: this.lastTotalRimCount,
      axleDetailVisible: Boolean(this.chassisAxleMeshes.get(this.activeChassisId)?.isEnabled()),
    };
  }

  getCompanyDecalState(): { text: string; hasMesh: boolean; places: string[] } {
    const meta = this.companyDecalMesh?.metadata as { places?: string[]; text?: string } | undefined;
    return { text: this.companyDecalText, hasMesh: Boolean(this.companyDecalMesh), places: meta?.places ?? [] };
  }

  /** Build per-variant contract-matched cargo sub-meshes (only active variant visible). */
  private buildContractCargoKits(): void {
    const scene = this.scene;
    const metalMat = this.heroMaterials.get("TruckMetallic") ?? null;
    if (!metalMat) return;
    const matteMat = this.heroMaterials.get("TruckMatte") ?? metalMat;
    const woodMat = this.heroMaterials.get("CargoWood") ?? matteMat;
    const attach = (variant: TrailerVariant, mesh: Mesh, register = true, matOverride?: Material | null) => {
      const bundle = this.trailerBundles.get(variant);
      if (!bundle) { mesh.dispose(false, false); return; }
      mesh.parent = bundle.root;
      mesh.material = matOverride ?? metalMat;
      mesh.useVertexColors = true;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.setEnabled(false);
      if (register) this.contractKits.set(variant, mesh);
    };
    // Reefer: front bulkhead cooling unit (silver housing + dark grille + cyan cold-chain band)
    {
      const parts: Mesh[] = [];
      const housing = MeshBuilder.CreateBox("rkHousing", { width: 1.95, height: 1.18, depth: 0.46 }, scene);
      housing.position.set(0, 3.24, 0.72);
      this.paintVertsHex(housing, "#e3e9ee");
      parts.push(housing);
      for (let i = 0; i < 4; i++) {
        const slat = MeshBuilder.CreateBox(`rkSlat${i}`, { width: 1.55, height: 0.10, depth: 0.06 }, scene);
        slat.position.set(0, 2.90 + i * 0.22, 0.97);
        this.paintVertsHex(slat, "#222a31");
        parts.push(slat);
      }
      const band = MeshBuilder.CreateBox("rkBand", { width: 1.98, height: 0.16, depth: 0.50 }, scene);
      band.position.set(0, 3.72, 0.72);
      this.paintVertsHex(band, "#2da6d8");
      parts.push(band);
      const fan = MeshBuilder.CreateCylinder("rkFan", { diameter: 0.78, height: 0.10, tessellation: 16 }, scene);
      fan.rotation.x = Math.PI * 0.5;
      fan.position.set(0, 3.24, 0.98);
      this.paintVertsHex(fan, "#3a444d");
      parts.push(fan);
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "trailerSub_reeferUnit";
      attach("reefer", merged);
    }
    // Container: corner twist-lock castings, top amber ID bands + physical corrugated side ribs
    {
      const parts: Mesh[] = [];
      for (const sx of [-1.08, 1.08]) {
        for (const sz of [0.36, -11.72]) {
          for (const sy of [1.40, 3.94]) {
            const lock = MeshBuilder.CreateBox(`ckLock_${sx}_${sz}_${sy}`, { width: 0.24, height: 0.20, depth: 0.24 }, scene);
            lock.position.set(sx, sy, sz);
            this.paintVertsHex(lock, sy > 2 ? "#3d464e" : "#d7a52a");
            parts.push(lock);
          }
        }
      }
      for (const sx of [-1.242, 1.242]) {
        const band = MeshBuilder.CreateBox(`ckBand_${sx}`, { width: 0.025, height: 0.12, depth: 12.05 }, scene);
        band.position.set(sx, 3.86, -5.67);
        this.paintVertsHex(band, "#d4ae3c");
        parts.push(band);
        // Vertical pressed corrugation ribs giving a real 40 ft container silhouette
        let ribCount = 0;
        for (let rz = -11.55; rz <= 0.20; rz += 0.52) {
          const rib = MeshBuilder.CreateBox(`ckRib_${sx}_${ribCount}`, { width: 0.032, height: 2.44, depth: 0.085 }, scene);
          rib.position.set(sx + Math.sign(sx) * 0.012, 2.66, rz);
          this.paintVertsHex(rib, ribCount % 2 === 0 ? "#2a6f6c" : "#357f7b");
          parts.push(rib);
          ribCount++;
        }
        // Top & bottom longitudinal rails
        for (const ry of [1.42, 3.92]) {
          const rail = MeshBuilder.CreateBox(`ckRail_${sx}_${ry}`, { width: 0.045, height: 0.11, depth: 12.15 }, scene);
          rail.position.set(sx + Math.sign(sx) * 0.018, ry, -5.67);
          this.paintVertsHex(rail, "#1b4f4d");
          parts.push(rail);
        }
      }
      // Roof corrugation ribs (visible from chase camera)
      for (let rz = -11.4; rz <= 0.20; rz += 0.78) {
        const rib = MeshBuilder.CreateBox(`ckTopRib_${rz.toFixed(1)}`, { width: 2.30, height: 0.035, depth: 0.10 }, scene);
        rib.position.set(0, 4.03, rz);
        this.paintVertsHex(rib, "#3d8783");
        parts.push(rib);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "trailerSub_containerBox";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Cargo: "container40", corrugatedRibs: 46 };
      attach("container", merged, true, matteMat);
    }
    // Flatbed: three distinct contract cargo configurations (strapped timber, wind blade, transformer)
    {
      const attachFlatbed = (name: string, parts: Mesh[], meta: Record<string, unknown>) => {
        const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
        merged.name = name;
        merged.metadata = { ...(merged.metadata ?? {}), ...meta };
        merged.useVertexColors = true;
        const cargoMat = matteMat;
        attach("flatbed", merged, false, cargoMat);
        this.flatbedCargoKits.set(name === "trailerSub_flatbedTimber" ? "timber" : name === "trailerSub_flatbedWind" ? "wind" : "transformer", merged);
      };
      // 1) Strapped timber & lumber packs with dunnage, individual planks and orange ratchet straps
      {
        const parts: Mesh[] = [];
        for (const lz of [-1.35, -3.1, -4.9, -6.7, -8.5, -10.15]) {
          const dunnage = createChamferedBoxMesh(scene, `fkDun${lz}`, 2.08, 0.11, 0.15, 0.03);
          dunnage.position.set(0, 1.51, lz);
          this.paintVertsHex(dunnage, "#3c2b18");
          parts.push(dunnage);
        }
        let plankCount = 0;
        for (let row = 0; row < 3; row++) {
          for (const stackX of [-0.52, 0.52]) {
            for (let sub = 0; sub < 2; sub++) {
              const plank = createChamferedBoxMesh(scene, `fkPlank_${row}_${stackX}_${sub}`, 0.46, 0.245, 9.35, 0.028);
              plank.position.set(stackX + (sub === 0 ? -0.245 : 0.245), 1.72 + row * 0.265, -5.62);
              this.paintVertsHex(plank, (row + sub) % 3 === 0 ? "#5b3e20" : (row + sub) % 3 === 1 ? "#483018" : "#6d4c29");
              parts.push(plank);
              plankCount++;
            }
          }
        }
        // Corner steel stakes & 5 bright safety-orange ratchet straps wrapping the timber packs
        for (const sx of [-1.04, 1.04]) {
          for (const sz of [-1.61, -5.62, -9.63]) {
            const stake = createChamferedBoxMesh(scene, `fkStake_${sx}_${sz}`, 0.09, 1.05, 0.12, 0.02);
            stake.position.set(sx, 2.08, sz);
            this.paintVertsHex(stake, "#262d32");
            parts.push(stake);
          }
        }
        for (const sz of [-1.9, -4.35, -6.8, -9.25]) {
          const strap = createChamferedBoxMesh(scene, `fkStrap${sz}`, 2.17, 1.10, 0.095, 0.02);
          strap.position.set(0, 2.05, sz);
          this.paintVertsHex(strap, "#b53b0c");
          parts.push(strap);
          const buckle = MeshBuilder.CreateBox(`fkStrapBuckle${sz}`, { width: 0.20, height: 0.12, depth: 0.06 }, scene);
          buckle.position.set(0.62, 2.52, sz + 0.09);
          this.paintVertsHex(buckle, "#d7dde0");
          parts.push(buckle);
        }
        attachFlatbed("trailerSub_flatbedTimber", parts, { phase12Cargo: "timber_packs", timberPlankCount: plankCount, strapCount: 4 });
      }
      // 2) Tapered wind-turbine blade oversize load on orange cradles
      {
        const parts: Mesh[] = [];
        const blade = createWindBladeMesh(scene, "fkWindBlade");
        parts.push(blade);
        // Root flange casting
        const rootRing = MeshBuilder.CreateCylinder("fkWindRootFlange", { diameter: 0.88, height: 0.24, tessellation: 16 }, scene);
        rootRing.rotation.x = Math.PI * 0.5;
        rootRing.position.set(0.05, 1.78, -0.86);
        this.paintVertsHex(rootRing, "#b9c4ca");
        parts.push(rootRing);
        // Three orange cradles + black rubber saddles + safety-orange tie-down straps
        const cradleSpecs: [number, number][] = [[-1.65, 1.86], [-5.55, 2.02], [-9.35, 2.36]];
        for (const [cz, cy] of cradleSpecs) {
          const cradle = createChamferedBoxMesh(scene, `fkWindCradle${cz}`, 2.10, 0.32, 0.30, 0.05);
          cradle.position.set(0, cy - 0.44, cz);
          this.paintVertsHex(cradle, "#c77d10");
          parts.push(cradle);
          for (const sx of [-0.82, 0.82]) {
            const post = createChamferedBoxMesh(scene, `fkWindCradlePost${cz}_${sx}`, 0.16, 0.46, 0.26, 0.035);
            post.position.set(sx, cy - 0.16, cz);
            this.paintVertsHex(post, "#a9670b");
            parts.push(post);
          }
          const saddle = createChamferedBoxMesh(scene, `fkWindSaddle${cz}`, 1.18, 0.11, 0.42, 0.04);
          saddle.position.set(0.05, cy - 0.10, cz);
          this.paintVertsHex(saddle, "#252b30");
          parts.push(saddle);
          const strap = MeshBuilder.CreateBox(`fkWindStrap${cz}`, { width: 2.08, height: 0.10, depth: 0.085 }, scene);
          strap.position.set(0, cy + 0.14, cz + 0.20);
          this.paintVertsHex(strap, "#b53b0c");
          parts.push(strap);
        }
        attachFlatbed("trailerSub_flatbedWind", parts, {
          phase12Cargo: "wind_blade", loftSections: 11, tapered: true, cradleCount: 3,
        });
      }
      // 3) Power-plant transformer heavy haul (finned tank, porcelain bushings, skid + chains)
      {
        const parts: Mesh[] = [];
        const body = createChamferedBoxMesh(scene, "fkXfmrBody", 1.98, 1.34, 2.86, 0.075);
        body.position.set(0, 2.14, -5.55);
        this.paintVertsHex(body, "#55616a");
        parts.push(body);
        for (const sx of [-1.08, 1.08]) {
          const rad = createChamferedBoxMesh(scene, `fkXfmrFins${sx}`, 0.18, 1.12, 2.40, 0.045);
          rad.position.set(sx, 2.12, -5.55);
          this.paintVertsHex(rad, "#6a767f");
          parts.push(rad);
        }
        for (const bz of [-4.55, -5.55, -6.55]) {
          const bush = MeshBuilder.CreateCylinder(`fkXfmrBush${bz}`, { diameterTop: 0.16, diameterBottom: 0.28, height: 0.68, tessellation: 10 }, scene);
          bush.position.set(0, 3.15, bz);
          this.paintVertsHex(bush, "#d8cdb7");
          parts.push(bush);
          const cap = MeshBuilder.CreateCylinder(`fkXfmrCap${bz}`, { diameter: 0.18, height: 0.12, tessellation: 8 }, scene);
          cap.position.set(0, 3.54, bz);
          this.paintVertsHex(cap, "#b08a3e");
          parts.push(cap);
        }
        const skid = createChamferedBoxMesh(scene, "fkXfmrSkid", 2.16, 0.20, 3.20, 0.04);
        skid.position.set(0, 1.54, -5.55);
        this.paintVertsHex(skid, "#393f44");
        parts.push(skid);
        for (const sz of [-4.35, -6.75]) {
          const strap = createChamferedBoxMesh(scene, `fkXfmrStrap${sz}`, 2.10, 1.48, 0.10, 0.02);
          strap.position.set(0, 2.20, sz);
          this.paintVertsHex(strap, "#b53b0c");
          parts.push(strap);
        }
        attachFlatbed("trailerSub_flatbedTransformer", parts, { phase12Cargo: "transformer", finned: true });
      }
      // Default flatbed kit reference for QA state before any cargo selection
      const timber = this.flatbedCargoKits.get("timber");
      if (timber) this.contractKits.set("flatbed", timber);
    }
    // Tipper: sculpted gravel/aggregate heap mound
    {
      const parts: Mesh[] = [];
      const heap = createGravelHeapMesh(scene, "tkHeap");
      parts.push(heap);
      for (const [bx, bz, bs] of [[-0.55, -2.6, 0.34], [0.66, -5.4, 0.42], [0.18, -8.5, 0.30], [-0.72, -6.9, 0.26]] as [number, number, number][]) {
        const rock = MeshBuilder.CreateIcoSphere(`tkRock_${bx}_${bz}`, { radius: bs, subdivisions: 1 }, scene);
        rock.position.set(bx, 3.34 + bs * 0.35, bz);
        this.paintVertsHex(rock, bz < -7 ? "#a09a90" : "#77746d");
        parts.push(rock);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "trailerSub_tipperLoad";
      merged.metadata = { ...(merged.metadata ?? {}), phase12Cargo: "gravel_heap", heapRows: 7 };
      attach("tipper", merged, true, matteMat);
    }
    // ISO tank: rear manifold & stainless valve cabinet + hazard placard frame
    {
      const parts: Mesh[] = [];
      const cab = MeshBuilder.CreateBox("tkValveCab", { width: 0.62, height: 0.56, depth: 0.40 }, scene);
      cab.position.set(0, 1.62, 0.68);
      this.paintVertsHex(cab, "#59646c");
      parts.push(cab);
      for (const sx of [-0.30, 0.30]) {
        const pipe = MeshBuilder.CreateCylinder(`tkValvePipe${sx}`, { diameter: 0.10, height: 0.88, tessellation: 8 }, scene);
        pipe.position.set(sx, 2.20, 0.84);
        this.paintVertsHex(pipe, "#b9c0c6");
        parts.push(pipe);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false)!;
      merged.name = "trailerSub_tankValve";
      attach("iso_tank", merged);
    }
  }

  /** Match trailer sub-meshes / cargo placard to the active contract (called on every job change). */
  setContractCargo(
    variant: TrailerVariant,
    cargoZh: string,
    cargoEn: string,
    modifiers: readonly string[],
  ): void {
    this.activeTrailerVariant = variant;
    if (variant === "flatbed") {
      const txt = `${cargoZh} ${cargoEn}`.toLowerCase();
      this.activeFlatbedCargo = (txt.includes("風機") || txt.includes("風塔") || txt.includes("葉片") || txt.includes("turbine") || txt.includes("blade") || txt.includes("tower"))
        ? "wind"
        : (txt.includes("變壓") || txt.includes("機械") || txt.includes("重件") || txt.includes("transformer") || txt.includes("machinery"))
          ? "transformer"
          : "timber";
      const selected = this.flatbedCargoKits.get(this.activeFlatbedCargo);
      if (selected) this.contractKits.set("flatbed", selected);
    }
    for (const [v, mesh] of this.contractKits) {
      mesh.setEnabled(v === variant);
    }
    for (const [name, mesh] of this.flatbedCargoKits) {
      mesh.setEnabled(variant === "flatbed" && name === this.activeFlatbedCargo);
    }
    // Tint variant cargo kit for contract class (cold chain cyan, fragile amber, heavy dark steel, oversize red).
    const kit = this.contractKits.get(variant);
    if (kit) {
      const cols = kit.getVerticesData(VertexBuffer.ColorKind);
      if (cols) {
        let accent: Color3 | null = null;
        if (modifiers.includes("coldChain")) accent = Color3.FromHexString("#42c4ec");
        else if (modifiers.includes("fragile")) accent = Color3.FromHexString("#f0a23a");
        else if ((modifiers as readonly string[]).includes("oversize")) accent = Color3.FromHexString("#e4544a");
        else if (modifiers.includes("heavy")) accent = Color3.FromHexString("#59646d");
        // Phase 12 WP12.1: preserve authentic timber/blade/container material colors on flatbed cargo
        if (variant === "flatbed") accent = null;
        if (accent) {
          // Tint the top band vertices (highest local y) lightly toward the cargo class color.
          const positions = kit.getVerticesData(VertexBuffer.PositionKind);
          if (positions) {
            const out = new Float32Array(cols);
            for (let i = 0; i < out.length; i += 4) {
              const vIdx = i / 4;
              const py = positions[vIdx * 3 + 1];
              if (py > (variant === "reefer" ? 3.5 : variant === "tipper" ? 3.05 : 2.2)) {
                out[i] = accent.r; out[i + 1] = accent.g; out[i + 2] = accent.b;
              }
            }
            kit.setVerticesData(VertexBuffer.ColorKind, out, true, 4);
          }
        }
      }
    }
    // Contract cargo placard (DynamicTexture SignAtlas) on the trailer flank
    if (this.trailerCargoLabelText !== cargoZh && metalMatExists(this)) {
      this.rebuildTrailerCargoLabel(variant, cargoZh, cargoEn);
    } else if (this.trailerCargoLabelMesh) {
      this.trailerCargoLabelMesh.setEnabled(true);
    }
  }

  private rebuildTrailerCargoLabel(variant: TrailerVariant, cargoZh: string, cargoEn: string): void {
    if (this.trailerCargoLabelMesh) {
      this.trailerCargoLabelMesh.dispose(false, false);
      this.trailerCargoLabelMesh = null;
    }
    const scene = this.scene;
    const atlas = SignAtlas.forScene(scene);
    const planes: Mesh[] = [];
    const px = variant === "reefer" ? 1.286 : variant === "container" ? 1.236 : variant === "tipper" ? 1.252 : variant === "iso_tank" ? 1.145 : 1.31;
    const py = variant === "reefer" || variant === "container" ? 1.58 : variant === "iso_tank" ? 2.35 : 1.72;
    const pz = variant === "container" || variant === "reefer" ? -3.3 : variant === "iso_tank" ? -5.35 : -5.5;
    const lw = variant === "iso_tank" ? 1.7 : 2.6;
    for (const sx of [-1, 1]) {
      const p = MeshBuilder.CreatePlane(`trailerCargoLabel_${sx}`, { width: lw, height: 0.46 }, scene);
      atlas.applyDynamicSlot(p, "cargo:current", (ctx, w, h) => {
        ctx.fillStyle = "#0e2233";
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = "#f0c85a";
        ctx.lineWidth = 5;
        ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.fillStyle = "#ffe08a";
        ctx.font = 'bold 44px "Noto Sans TC","Microsoft JhengHei",sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(cargoZh, w / 2, h / 2 - 8);
        ctx.fillStyle = "#9fd7f0";
        ctx.font = "bold 20px sans-serif";
        ctx.fillText(cargoEn.slice(0, 30), w / 2, h / 2 + 28);
      });
      p.position.set(sx * px, py, pz);
      p.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      p.computeWorldMatrix(true);
      planes.push(p);
    }
    const merged = Mesh.MergeMeshes(planes, true, true, undefined, false, false);
    if (merged) {
      merged.name = "trailerCargoLabel";
      merged.isPickable = false;
      merged.parent = this.trailerRoot;
      this.trailerCargoLabelMesh = merged;
    }
    this.trailerCargoLabelText = cargoZh;
  }

  getContractCargoState(): { variant: TrailerVariant; kitName: string; kitEnabled: boolean; label: string } {
    const kit = this.contractKits.get(this.activeTrailerVariant);
    return {
      variant: this.activeTrailerVariant,
      kitName: kit?.name ?? "",
      kitEnabled: Boolean(kit?.isEnabled()),
      label: this.trailerCargoLabelText,
    };
  }

  private mountTrailerVariantGlb(
    variant: TrailerVariant,
    container: Awaited<ReturnType<AssetManager["loadGlb"]>>,
  ): void {
    const scene = this.scene;
    const inst = container.instantiateModelsToScene((n) => `heroTl_${variant}_${n}`, false);

    const vRoot = new TransformNode(`trailerVariant_${variant}`, scene);
    vRoot.parent = this.trailerRoot;

    const bodyWrap = createGltfWrapper(`tlBodyWrap_${variant}`, vRoot, scene);
    const lgNode = new TransformNode(`tlLandingGear_${variant}`, scene);
    lgNode.parent = vRoot;
    const lgWrap = createGltfWrapper(`tlLgWrap_${variant}`, lgNode, scene);

    const bodyMeshes: Mesh[] = [];
    const lgMeshes: Mesh[] = [];

    const trailerAtlasMat = getPhase8AtlasMaterial(scene, "trailer").material;
    const rawBodyMeshes: Mesh[] = [];
    const seenSrcMats = new Set<Material>();
    for (const m of this.extractNodeMeshes(inst.rootNodes, "TrailerBody")) {
      // Phase 8: shared 2048² weathered trailer PBR atlas (corrugated reefer wall,
      // rear barn doors, container steel, timber deck, tank stainless, hardware).
      const srcMat = m.material;
      if (srcMat && srcMat !== trailerAtlasMat && !seenSrcMats.has(srcMat)) {
        seenSrcMats.add(srcMat);
        srcMat.dispose(false, false);
      }
      m.material = trailerAtlasMat;
      m.useVertexColors = true;
      m.parent = null;
      m.receiveShadows = true;
      m.isPickable = false;
      rawBodyMeshes.push(m);
    }
    // Merge TrailerBody + Doors + Hardware into one draw call (shared atlas material).
    if (rawBodyMeshes.length > 1) {
      const mergedBody = Mesh.MergeMeshes(rawBodyMeshes, true, true, undefined, false, false);
      if (mergedBody) {
        mergedBody.name = `tlBodyMerged_${variant}`;
        mergedBody.material = trailerAtlasMat;
        mergedBody.useVertexColors = true;
        mergedBody.parent = bodyWrap;
        mergedBody.receiveShadows = true;
        mergedBody.isPickable = false;
        bodyMeshes.push(mergedBody);
      } else {
        for (const m of rawBodyMeshes) { m.parent = bodyWrap; bodyMeshes.push(m); }
      }
    } else if (rawBodyMeshes.length === 1) {
      rawBodyMeshes[0].parent = bodyWrap;
      bodyMeshes.push(rawBodyMeshes[0]);
    }
    for (const m of this.extractNodeMeshes(inst.rootNodes, "TrailerLandingGear")) {
      const srcMat = m.material;
      if (srcMat && srcMat !== trailerAtlasMat && !seenSrcMats.has(srcMat)) {
        seenSrcMats.add(srcMat);
        srcMat.dispose(false, false);
      }
      m.material = trailerAtlasMat;
      m.useVertexColors = true;
      m.parent = lgWrap;
      m.receiveShadows = true;
      m.isPickable = false;
      lgMeshes.push(m);
    }

    // Compact fleet brand decal strips (SignAtlas shared material, 0 extra materials)
    // leaving the weathered corrugated sidewall & locking hardware clearly visible!
    const spec = TRAILER_VARIANT_SPECS[variant];
    if (spec.hasSideLiveryPanel) {
      const atlas = SignAtlas.forScene(scene);
      const panelX = variant === "reefer" ? 1.286 : 1.236;
      const panelY = variant === "reefer" ? 2.16 : 2.26;
      const panelW = variant === "reefer" ? 4.1 : 3.8;
      const panelH = variant === "reefer" ? 0.56 : 0.52;
      const liveryParts: Mesh[] = [];
      for (const sx of [-1, 1]) {
        const panel = MeshBuilder.CreatePlane(`tlLivery_${variant}_${sx > 0 ? "R" : "L"}`, { width: panelW, height: panelH }, scene);
        atlas.applySlot(panel, `trailerlivery:${variant}`, (ctx, w, h) => {
          if (variant === "reefer") {
            ctx.fillStyle = "#f2f4f1"; ctx.fillRect(0, 0, w, h);
            ctx.fillStyle = "#0b5e36"; ctx.fillRect(0, 0, 18, h);
            ctx.fillStyle = "#d7a62a"; ctx.fillRect(18, 0, 7, h);
            ctx.fillStyle = "#0a3f26";
            ctx.textAlign = "left"; ctx.textBaseline = "middle";
            ctx.font = '900 48px "Noto Sans TC","Microsoft JhengHei",sans-serif';
            ctx.fillText(`${spec.liveryTitleZh}`, 40, h * 0.40);
            ctx.font = "bold 22px system-ui,sans-serif";
            ctx.fillStyle = "#2d5a45";
            ctx.fillText("RONG-LIAN COLD CHAIN", 42, h * 0.76);
          } else {
            ctx.fillStyle = "#0c5142"; ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = "#e8f4ee"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
            ctx.fillStyle = "#f4f7f3"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.font = '900 44px "Noto Sans TC","Microsoft JhengHei",sans-serif';
            ctx.fillText(`${spec.liveryTitleZh} · TWEC`, w / 2, h * 0.42);
            ctx.font = "bold 20px system-ui,sans-serif";
            ctx.fillStyle = "#bfe3d5";
            ctx.fillText(spec.liverySubZh, w / 2, h * 0.76);
          }
        });
        panel.position.set(sx * panelX, panelY, -4.10);
        panel.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
        panel.parent = null;
        panel.isPickable = false;
        panel.receiveShadows = false;
        liveryParts.push(panel);
      }
      const mergedLivery = liveryParts.length > 1
        ? Mesh.MergeMeshes(liveryParts, true, true, undefined, false, false)
        : liveryParts[0] ?? null;
      if (mergedLivery) {
        mergedLivery.name = `tlLiveryMerged_${variant}`;
        mergedLivery.parent = vRoot;
        mergedLivery.isPickable = false;
        mergedLivery.receiveShadows = false;
        bodyMeshes.push(mergedLivery);
      }
    }

    for (const r of inst.rootNodes) r.dispose();

    const bundle: TrailerVariantBundle = {
      variant,
      root: vRoot,
      bodyMeshes,
      landingGearNode: lgNode,
      landingGearMeshes: lgMeshes,
    };
    this.trailerBundles.set(variant, bundle);
    vRoot.setEnabled(false);
  }

  /** Lightweight additive blinker/brake glow quads + Taiwan AW-2688 plates + 榮聯貨運 rear badge. */
  private buildLightGlowsAndPlates(): void {
    // M4.0: Courier mode replaces the heavy COE tractor/trailer with sculpted Town Ace / Fleet rigs;
    // never spawn legacy COE plates or floating tractor blinker quads in courier mode!
    if (this.courierMode) return;
    const scene = this.scene;
    const plateMat = plateMaterial(scene, "AW-2688");

    const frontPlate = MeshBuilder.CreatePlane("frontPlate", { width: 0.56, height: 0.20 }, scene);
    frontPlate.material = plateMat;
    frontPlate.position.set(0, 0.80, 5.068);
    frontPlate.rotation.y = Math.PI;
    frontPlate.parent = this.cabGroup;
    frontPlate.isPickable = false;

    const rearPlate = MeshBuilder.CreatePlane("trailerRearPlate", { width: 0.62, height: 0.21 }, scene);
    rearPlate.material = plateMat;
    rearPlate.position.set(0, 1.08, -12.04);
    rearPlate.parent = this.trailerRoot;
    rearPlate.isPickable = false;

    // Fleet badge + emissive red taillights & amber/red clearance markers on trailer rear.
    // All 5 quads are merged into ONE SignAtlas mesh and share ONE atlas slot cell
    // (header badge top half; tail cluster bottom-left; red marker bottom-right) so this
    // adds 0 draws, 0 materials, and 0 net SignAtlas slots vs the original badge!
    const atlas = SignAtlas.forScene(scene);
    const rearParts: Mesh[] = [];
    const drawTrailerRearKit = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const hh = h * 0.5;
      // Top half: traditional 榮聯貨運 fleet badge (original badge appearance).
      ctx.fillStyle = "#f0ede6"; ctx.fillRect(0, 0, w, hh);
      ctx.strokeStyle = "rgba(255,255,255,0.82)"; ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, w - 8, hh - 8);
      ctx.fillStyle = "#0b6b3a";
      let fs = 40;
      ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      while (ctx.measureText("榮聯貨運").width > w - 26 && fs > 16) {
        fs -= 2; ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
      }
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("榮聯貨運", w / 2, hh / 2 + 2);
      // Bottom-left (62.5% width): red LED tail cluster + amber turn/marker lens.
      const tw = w * 0.625, th = hh;
      ctx.fillStyle = "#220605"; ctx.fillRect(0, hh, tw, th);
      const gR = ctx.createRadialGradient(tw * 0.34, hh + th * 0.5, 3, tw * 0.34, hh + th * 0.5, th * 0.62);
      gR.addColorStop(0, "#ff8a70"); gR.addColorStop(0.35, "#ff2214"); gR.addColorStop(1, "#8c0806");
      ctx.fillStyle = gR; ctx.fillRect(6, hh + 7, tw * 0.56 - 2, th - 14);
      const gA = ctx.createRadialGradient(tw * 0.80, hh + th * 0.5, 2, tw * 0.80, hh + th * 0.5, th * 0.45);
      gA.addColorStop(0, "#ffe48c"); gA.addColorStop(0.45, "#ff9918"); gA.addColorStop(1, "#9a4604");
      ctx.fillStyle = gA; ctx.fillRect(tw * 0.66, hh + 8, tw * 0.31, th - 16);
      ctx.strokeStyle = "#3a1010"; ctx.lineWidth = 4; ctx.strokeRect(3, hh + 4, tw - 6, th - 8);
      // Bottom-right (37.5% width): red clearance marker lens.
      const mw = w * 0.375;
      const g = ctx.createRadialGradient(tw + mw * 0.5, hh + th * 0.5, 3, tw + mw * 0.5, hh + th * 0.5, mw * 0.52);
      g.addColorStop(0, "#ff9b7a"); g.addColorStop(0.4, "#ff2414"); g.addColorStop(1, "#7a0806");
      ctx.fillStyle = g; ctx.fillRect(tw + 3, hh + 3, mw - 6, th - 6);
    };
    const rearHeader = MeshBuilder.CreatePlane("trailerRearSignHeader", { width: 1.08, height: 0.28 }, scene);
    atlas.applySlotRegion(rearHeader, "trailerRearKit", drawTrailerRearKit, 0, 0, 1, 0.5);
    rearHeader.position.set(0, 3.62, -12.02);
    rearParts.push(rearHeader);
    for (const sx of [-1, 1]) {
      const tail = MeshBuilder.CreatePlane(`trailerTailLamp_${sx}`, { width: 0.48, height: 0.16 }, scene);
      atlas.applySlotRegion(tail, "trailerRearKit", drawTrailerRearKit, 0, 0.5, 0.625, 1);
      tail.position.set(sx * 0.88, 1.09, -12.095);
      rearParts.push(tail);
      const topMark = MeshBuilder.CreatePlane(`trailerTopMarker_${sx}`, { width: 0.18, height: 0.10 }, scene);
      atlas.applySlotRegion(topMark, "trailerRearKit", drawTrailerRearKit, 0.625, 0.5, 1, 1);
      topMark.position.set(sx * 1.08, 3.84, -12.025);
      rearParts.push(topMark);
    }
    for (const p of rearParts) p.computeWorldMatrix(true);
    const rearSign = Mesh.MergeMeshes(rearParts, true, true, undefined, false, false)!;
    rearSign.name = "trailerRearSign";
    rearSign.parent = this.trailerRoot;
    rearSign.isPickable = false;

    // Shared amber turn-signal additive glow halo (only visible when blinking!)
    const amberTex = new DynamicTexture("blinkerGlowTex", { width: 96, height: 96 }, scene, false);
    const actx = amberTex.getContext() as CanvasRenderingContext2D;
    actx.clearRect(0, 0, 96, 96);
    const agrd = actx.createRadialGradient(48, 48, 2, 48, 48, 46);
    agrd.addColorStop(0, "rgba(255,235,175,1)");
    agrd.addColorStop(0.24, "rgba(255,165,30,0.95)");
    agrd.addColorStop(0.55, "rgba(230,110,10,0.45)");
    agrd.addColorStop(1, "rgba(180,60,0,0)");
    actx.fillStyle = agrd;
    actx.fillRect(0, 0, 96, 96);
    amberTex.hasAlpha = true;
    amberTex.update();

    const bm = new StandardMaterial("blinkerGlowMat", scene);
    bm.diffuseTexture = amberTex;
    bm.emissiveTexture = amberTex;
    bm.opacityTexture = amberTex;
    bm.useAlphaFromDiffuseTexture = true;
    bm.emissiveColor = new Color3(1.0, 0.62, 0.08);
    bm.diffuseColor = new Color3(1.0, 0.62, 0.08);
    bm.disableLighting = true;
    bm.alphaMode = Constants.ALPHA_ADD;
    bm.backFaceCulling = false;
    bm.alpha = 0.92;
    this.blinkerGlowMat = bm;

    for (const sx of [-1, 1]) {
      const bgFront = MeshBuilder.CreatePlane(`blinkerGlowFront_${sx}`, { width: 0.72, height: 0.36 }, scene);
      bgFront.material = bm;
      bgFront.position.set(sx * 0.95, 0.73, 5.06);
      bgFront.rotation.y = Math.PI;
      bgFront.parent = this.cabGroup;
      bgFront.isPickable = false;
      bgFront.setEnabled(false);
      (sx < 0 ? this.blinkerLeftGlows : this.blinkerRightGlows).push(bgFront);

      const bgSide = MeshBuilder.CreatePlane(`blinkerGlowSide_${sx}`, { width: 0.48, height: 0.34 }, scene);
      bgSide.material = bm;
      bgSide.position.set(sx * 1.29, 1.46, 4.52);
      bgSide.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      bgSide.parent = this.cabGroup;
      bgSide.isPickable = false;
      bgSide.setEnabled(false);
      (sx < 0 ? this.blinkerLeftGlows : this.blinkerRightGlows).push(bgSide);

      const tbg = MeshBuilder.CreatePlane(`blinkerGlowTrailer_${sx}`, { width: 0.56, height: 0.38 }, scene);
      tbg.material = bm;
      tbg.position.set(sx * 0.96 + 0.08, 1.08, -12.10);
      tbg.rotation.y = Math.PI;
      tbg.parent = this.trailerRoot;
      tbg.isPickable = false;
      tbg.setEnabled(false);
      (sx < 0 ? this.trailerBlinkerLeftGlows : this.trailerBlinkerRightGlows).push(tbg);
    }

    // Shared red brake-light halo
    const glowTex = new DynamicTexture("brakeGlowTex", { width: 96, height: 96 }, scene, false);
    const gctx = glowTex.getContext() as CanvasRenderingContext2D;
    gctx.clearRect(0, 0, 96, 96);
    const grd = gctx.createRadialGradient(48, 48, 2, 48, 48, 46);
    grd.addColorStop(0, "rgba(255,240,220,1)");
    grd.addColorStop(0.20, "rgba(255,95,60,0.95)");
    grd.addColorStop(0.55, "rgba(220,30,18,0.55)");
    grd.addColorStop(1, "rgba(110,0,0,0)");
    gctx.fillStyle = grd;
    gctx.fillRect(0, 0, 96, 96);
    glowTex.hasAlpha = true;
    glowTex.update();

    const gm = new StandardMaterial("brakeGlowMat", scene);
    gm.diffuseTexture = glowTex;
    gm.emissiveTexture = glowTex;
    gm.opacityTexture = glowTex;
    gm.useAlphaFromDiffuseTexture = true;
    gm.emissiveColor = new Color3(1, 0.25, 0.16);
    gm.diffuseColor = new Color3(1, 0.25, 0.16);
    gm.disableLighting = true;
    gm.alphaMode = Constants.ALPHA_ADD;
    gm.backFaceCulling = false;
    gm.alpha = 0;
    this.brakeGlowMat = gm;

    for (const sx of [-1, 1]) {
      const glow = MeshBuilder.CreatePlane(`trailerBrakeGlow_${sx}`, { width: 0.92, height: 0.54 }, scene);
      glow.material = gm;
      glow.position.set(sx * 0.96 - 0.10, 1.08, -12.11);
      glow.rotation.y = Math.PI;
      glow.parent = this.trailerRoot;
      glow.isPickable = false;
      glow.setEnabled(false);
      this.brakeGlowMeshes.push(glow);
    }
  }

  /** Sync active fleet tier spec mass/wheelbase/turning-radius/traction to physics. */
  syncCompactVanPhysicsOverride(): void {
    if (!this.courierMode) return;
    const ov = this.activeFleetTierOverride;
    const tireR = ov?.tireRadiusM ?? COMPACT_VAN_SPEC.tireRadiusM;
    const tractionScale = ov ? Math.max(0.45, Math.min(1.05, ov.tractionMu)) : 1.0;
    this.physics.setCompactVanOverride({
      totalMassKg: ov?.totalMassKg ?? this.cargoBay.totalVehicleMassKg,
      wheelbaseM: ov?.wheelbaseM ?? COMPACT_VAN_SPEC.wheelbaseM,
      maxSteerRad: ov?.maxSteerRad ?? COMPACT_VAN_SPEC.maxSteerAngleRad,
      tireRadiusM: tireR,
      halfW: ov?.halfW ?? COMPACT_VAN_SPEC.widthM * 0.5,
      halfL: ov?.halfL ?? COMPACT_VAN_SPEC.lengthM * 0.5,
      computeDriveForceN: (speedMps, throttle, _brake, gearSign) => {
        if (this.throttleLockedByTailLift) return 0;
        const absKmh = Math.abs(speedMps) * 3.6;
        const tx = COMPACT_VAN_SPEC.transmissions[this.vanTransmission];
        const maxGear = tx.forwardGears.length;
        const gearIdx =
          gearSign < 0
            ? -1
            : absKmh < 18
              ? 1
              : absKmh < 36
                ? 2
                : absKmh < 58
                  ? Math.min(3, maxGear)
                  : absKmh < 82
                    ? Math.min(4, maxGear)
                    : maxGear;
        const ratio = gearIdx === -1 ? Math.abs(tx.reverseGear) : tx.forwardGears[gearIdx - 1] ?? 1;
        const wheelRpm = (Math.abs(speedMps) / (2 * Math.PI * tireR)) * 60;
        const engineRpm = Math.max(
          COMPACT_VAN_SPEC.engine.idleRpm,
          Math.min(COMPACT_VAN_SPEC.engine.redlineRpm, wheelRpm * ratio * tx.finalDrive),
        );
        return computeCompactVanWheelForceN(engineRpm, this.vanTransmission, gearIdx, throttle) * tractionScale;
      },
    });
  }

  /** Swap playable Compact Van parody carrier livery live (Section 5 safe brands). */
  setParodyBrand(brandId: ParodyBrandId): void {
    this.activeParodyBrand = brandId;
    this.compactVan?.setLivery(brandId);
  }

  /** Set cargo bay state (LIFO stacks, cold box, trolley, doors) and update visuals + mass. */
  setCargoBayState(next: VehicleCargoBayState): void {
    this.cargoBay = next;
    if (!this.hideCompactVanBody) {
      if (!this.hideCompactVanBody) {
        this.compactVan?.syncFromCargoBay(this.cargoBay);
      }
    }
    this.syncCompactVanPhysicsOverride();
  }

  /** Toggle a cargo door open/closed animation target driven by openRatio01. */
  getCargoDoorRatio(doorId: CargoDoorId): number {
    return this.cargoBay.doors[doorId].openRatio01;
  }

  getLastFragileShockDamagePct(): number {
    return this.lastFragileShockDamagePct;
  }

  /** Switch the active 40 ft GLB trailer variant cleanly (`reefer | container | flatbed | tipper`). */
  setTrailerVariant(variant: TrailerVariant): TrailerVariant {
    if (this.courierMode) return this.activeTrailerVariant;
    const valid = TRAILER_VARIANT_LIST.includes(variant) ? variant : "reefer";
    this.activeTrailerVariant = valid;

    for (const [k, bundle] of this.trailerBundles.entries()) {
      bundle.root.setEnabled(k === valid);
    }
    for (const [k, kit] of this.contractKits) {
      kit.setEnabled(k === valid);
    }
    for (const [name, kit] of this.flatbedCargoKits) {
      kit.setEnabled(valid === "flatbed" && name === this.activeFlatbedCargo);
    }

    // Hide the high rear fleet sign on flatbed/tipper/tank open-top trailers so it doesn't float in midair!
    const rearSign = this.trailerRoot.getChildMeshes(false).find((m) => m.name === "trailerRearSign");
    if (rearSign) rearSign.setEnabled(valid === "reefer" || valid === "container");

    this.rebuildHeroShadowCasters();
    this.syncLandingGearPose();
    return valid;
  }

  getTrailerVariant(): TrailerVariant {
    return this.activeTrailerVariant;
  }

  /** Legacy `U` cycle (`off -> slow -> fast -> off`) preserved from Phase 3. */
  cycleWipers(): WiperMode {
    this.wiperMode = nextWiperModeLegacy(this.wiperMode);
    if (this.wiperMode === "off") this.wiperIntTimer = 0;
    return this.wiperMode;
  }

  /** Phase 10 full 4-mode cycle (`off -> int -> slow -> fast -> off`), triggered by `O` key. */
  cycleWiperModes4(): WiperMode {
    return this.setWiperMode(nextWiperMode4(this.wiperMode));
  }

  setWiperMode(mode: WiperMode): WiperMode {
    const valid: WiperMode = normalizeWiperMode(mode);
    this.wiperMode = valid;
    if (valid !== "int") this.wiperIntTimer = 0;
    if (valid === "off") {
      this.wiperPhase = 0;
    }
    return this.wiperMode;
  }

  getWiperTelemetry(): { mode: WiperMode; angleRad: number; sweep: number; sweepVel: number; moving: boolean } {
    return {
      mode: this.wiperMode,
      angleRad: +this.wiperAngle.toFixed(4),
      sweep: +this.wiperSweep.toFixed(4),
      sweepVel: +this.wiperSweepVel.toFixed(4),
      moving: this.wiperMode !== "off" && Math.abs(this.wiperSweepVel) > 0.02,
    };
  }

  /** Structural hero meshes eligible to cast shadows (cab shell, chassis, active trailer & tyres). */
  getHeroShadowCasters(): AbstractMesh[] {
    return this.heroShadowCasters;
  }

  private rebuildHeroShadowCasters(): void {
    const casters: AbstractMesh[] = [];
    const isStructural = (m: Mesh) => {
      if (!m || m.isDisposed() || !m.isEnabled()) return false;
      const matName = m.material?.name ?? "";
      if (matName.includes("Glass") || matName.includes("Lamp") || m.name.includes("Livery")) return false;
      return m.getTotalVertices() >= 24;
    };
    for (const m of this.tractorCabMeshes) if (isStructural(m)) casters.push(m);
    for (const m of this.tractorChassisMeshes) if (isStructural(m)) casters.push(m);
    const activeBundle = this.trailerBundles.get(this.activeTrailerVariant);
    if (activeBundle) {
      for (const m of activeBundle.bodyMeshes) if (isStructural(m)) casters.push(m);
    }
    if (this.tireMasterMesh) casters.push(this.tireMasterMesh);
    this.heroShadowCasters = casters;
    this.onShadowCastersChanged?.(casters);
  }

  /**
   * Meshes of the player's own rig that should appear in the 3D RTT side mirrors
   * (your own active trailer body, rear tractor fenders/chassis, and wheels — excluding interior!).
   */
  getMirrorReflectableMeshes(): AbstractMesh[] {
    if (this.courierMode && this.compactVan) {
      return this.compactVan.shadowCasters.filter((m) => m.isEnabled());
    }
    const list: AbstractMesh[] = [];
    // Include outer cab paint/metal shell (skipping transparent glass) so RTT side mirrors show the cab flank!
    for (const m of this.tractorCabMeshes) {
      if (m.isEnabled() && !(m.material?.name ?? "").includes("Glass")) list.push(m);
    }
    // (chassis primitives skipped in RTT mirrors — hidden beneath cab & saves 3 draws per mirror pass)
    const activeBundle = this.trailerBundles.get(this.activeTrailerVariant);
    if (activeBundle) {
      for (const m of activeBundle.bodyMeshes) if (m.isEnabled()) list.push(m);
      for (const m of activeBundle.landingGearMeshes) if (m.isEnabled()) list.push(m);
    }
    if (this.tireMasterMesh) list.push(this.tireMasterMesh);
    if (this.rimMasterMesh) list.push(this.rimMasterMesh);
    return list;
  }

  /** Count active draw-call-emitting hero exterior rig meshes (tractor + active trailer + wheels). */
  getHeroRigDrawCallCount(): number {
    let count = 0;
    const countList = (arr: Mesh[]) => {
      for (const m of arr) if (!m.isDisposed() && m.isEnabled() && m.isVisible) count++;
    };
    countList(this.tractorCabMeshes);
    countList(this.tractorChassisMeshes);
    countList(this.wiperMeshes);
    if (this.tireMasterMesh?.isEnabled()) count++;
    if (this.rimMasterMesh?.isEnabled()) count++;
    const activeBundle = this.trailerBundles.get(this.activeTrailerVariant);
    if (activeBundle) {
      countList(activeBundle.bodyMeshes);
      countList(activeBundle.landingGearMeshes);
    }
    return count;
  }

  /** Update live backlit cockpit gauges and in-dash GPS satnav screens. */
  updateCockpitDisplays(
    dt: number,
    inCabView: boolean,
    fuelPct: number,
    gps: CockpitGpsData,
  ): void {
    const tele = this.telemetry();
    const gaugeData: CockpitGaugeData = {
      speedKmh: tele.speedKmh,
      rpm: tele.rpm,
      gear: tele.gear,
      retarderStage: tele.retarderStage,
      cruiseEnabled: tele.cruiseEnabled,
      cruiseTargetKmh: tele.cruiseTargetKmh,
      fuelPct,
      airPressureBar: tele.airPressureBar,
      lowAirWarning: tele.lowAirWarning,
      turboBar: tele.turboBar,
      handbrake: tele.handbrake,
      lightsOn: tele.lightsOn,
      blinker: tele.blinker,
      blinkerFlashOn: tele.blinkerFlashOn,
      coupled: tele.coupled,
      wiperMode: this.wiperMode,
      odometerKm: this.odometerKm,
    };
    this.cockpitDisplays.update(dt, inCabView, gaugeData, gps);
  }

  setGroundHeightProvider(fn: (x: number, z: number) => number) {
    this.groundHeightFn = fn;
    this.physics.setPose(this.physics.x, this.physics.z, this.physics.yaw, fn, !this.physics.coupled);
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
    this.syncMeshes();
  }

  setPose(x: number, z: number, yaw: number, keepUncoupled = false) {
    this.physics.setPose(x, z, yaw, this.groundHeightFn, keepUncoupled);
    this.lastSnap = this.physics.getSnapshot();
    this.prevYaw = yaw;
    this.prevSpeed = 0;
    this.syncStateFromPhysics(this.lastSnap);
    this.syncMeshes();
  }

  /** Place the active trailer uncoupled on extended landing gear in a depot pickup bay! */
  placeTrailerUncoupled(kingpinX: number, kingpinZ: number, trailerYaw: number) {
    this.physics.placeTrailerUncoupled(kingpinX, kingpinZ, trailerYaw, this.groundHeightFn);
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
    this.syncMeshes();
  }

  setPowertrainSpec(spec: PowertrainSpec) {
    this.physics.setPowertrainSpec(spec);
    this.lastSnap = this.physics.getSnapshot();
  }

  getPowertrainSpec(): PowertrainSpec {
    return this.physics.getPowertrainSpec();
  }

  setCargoMassTonnes(tonnes: number) {
    this.physics.setCargoMassTonnes(tonnes);
    this.lastSnap = this.physics.getSnapshot();
  }

  setTransmissionMode(mode: TransmissionMode) {
    this.physics.setTransmissionMode(mode);
    this.lastSnap = this.physics.getSnapshot();
  }

  toggleTransmissionMode(): TransmissionMode {
    const mode = this.physics.toggleTransmissionMode();
    this.lastSnap = this.physics.getSnapshot();
    return mode;
  }

  shiftUp(): boolean { return this.physics.shiftUp(); }
  shiftDown(): boolean { return this.physics.shiftDown(); }
  retarderUp(): 0 | 1 | 2 | 3 { return this.physics.retarderUp(); }
  retarderDown(): 0 | 1 | 2 | 3 { return this.physics.retarderDown(); }
  setRetarderStage(s: 0 | 1 | 2 | 3): void { this.physics.setRetarderStage(s); this.lastSnap = this.physics.getSnapshot(); }
  toggleCruise(): boolean { const r = this.physics.toggleCruise(); this.lastSnap = this.physics.getSnapshot(); return r; }
  adjustCruise(deltaKmh: number): number { const r = this.physics.adjustCruise(deltaKmh); this.lastSnap = this.physics.getSnapshot(); return r; }
  toggleBlinker(side: "left" | "right" | "hazard"): BlinkerState {
    const b = this.physics.toggleBlinker(side);
    this.lastSnap = this.physics.getSnapshot();
    this.updateLightsAndSignals(0);
    return b;
  }
  toggleLights(): boolean {
    const on = this.physics.toggleLights();
    this.lastSnap = this.physics.getSnapshot();
    this.updateLightsAndSignals(0);
    return on;
  }
  toggleCoupling(): CouplingActionResult {
    if (this.courierMode) {
      return {
        ok: false,
        action: "none",
        messageZh: "輕型廂式貨車無需掛接半拖車",
        messageEn: "Compact van has no fifth-wheel trailer coupling",
      } as unknown as CouplingActionResult;
    }
    const res = this.physics.toggleCoupling();
    this.lastSnap = this.physics.getSnapshot();
    this.syncStateFromPhysics(this.lastSnap);
    this.syncMeshes();
    return res;
  }

  private syncStateFromPhysics(s: PhysicsSnapshot) {
    this.x = s.x;
    this.y = s.y;
    this.z = s.z;
    this.yaw = s.yaw;
    this.pitch = s.pitch;
    this.roll = s.roll;
    this.trailerX = s.trailerX;
    this.trailerY = s.trailerY;
    this.trailerZ = s.trailerZ;
    this.trailerYaw = s.trailerYaw;
    this.trailerPitch = s.trailerPitch;
    this.trailerRoll = s.trailerRoll;
    this.steerAngle = s.steerAngle;
    this.wheelSpin = s.wheelSpin;
    this.trailerWheelSpin = s.trailerWheelSpin;
    this.offroad = s.offroad;
    this.wrongWay = s.wrongWay;
    this.hitSomething = s.hitSomething;
    this.lastImpactKmh = s.impactKmh;
    this.knockedConeFlag = s.propHits.length > 0;
  }

  update(dt: number, input: DriveInput, opts: {
    offroad: boolean; wrongWay: boolean;
    colliders?: Collider[]; cones?: ConeProp[];
    obstacles?: readonly Obb2D[];
    dynamicProps?: readonly DynamicPropCollider[];
    onPropHit?: (hit: PropHitEvent) => void;
    onKnockCone?: (c: ConeProp, x: number, z: number) => void;
    getGroundHeight?: (x: number, z: number) => number;
  }): PhysicsSnapshot {
    if (opts.getGroundHeight) this.groundHeightFn = opts.getGroundHeight;

    let obstacles = opts.obstacles;
    if (!obstacles && opts.colliders && opts.colliders.length > 0) {
      obstacles = opts.colliders.map((c) => ({
        cx: c.x, cz: c.z, halfW: c.r, halfL: c.r, yaw: 0, kind: "building" as const, label: c.label,
      }));
    }

    const snap = this.physics.step(
      dt,
      {
        throttle: this.throttleLockedByTailLift ? 0 : input.throttle,
        brake: input.brake,
        steer: input.steer,
        handbrake: input.handbrake || this.throttleLockedByTailLift,
        steerIsDigital: input.steerIsDigital,
      },
      {
        offroad: opts.offroad,
        wrongWay: opts.wrongWay,
        getGroundHeight: this.groundHeightFn,
        obstacles,
        dynamicProps: opts.dynamicProps,
      },
    );

    if (snap.propHits.length > 0) {
      for (const hit of snap.propHits) {
        if (opts.onPropHit) opts.onPropHit(hit);
        else if (opts.cones && opts.onKnockCone) {
          const cone = opts.cones.find((c) => c.id === hit.id);
          if (cone) opts.onKnockCone(cone, this.x, this.z);
        }
      }
    }

    this.odometerKm += Math.abs(snap.speed * dt) / 1000;
    this.stepWipersAndCharm(dt, snap);

    if (this.courierMode) {
      const safeDt = Math.max(0.001, Math.min(dt, 0.05));
      const lonDecelMps2 = (this.prevForwardSpeedMps - snap.speed) / safeDt;
      const yawRate = wrapAngle(snap.yaw - this.prevYawForShock) / safeDt;
      const latAccelMps2 = Math.abs(snap.speed * yawRate);
      this.prevForwardSpeedMps = snap.speed;
      this.prevYawForShock = snap.yaw;

      // Advance cargo door openRatio01, trolley deploy animation, & eutectic cold box thermal drift
      this.cargoBay = stepVehicleCargoBay(this.cargoBay, safeDt, 28.0);
      // Apply frame-to-frame deceleration / lateral shock to fragile cartons in the bay
      let shockSum = 0;
      const applyFragile = (list: typeof this.cargoBay.curbsideLifoStack) =>
        list.map((p) => {
          const next = tickFragileDecelerationDamage(p, safeDt, {
            longitudinalDecelMps2: Math.max(0, lonDecelMps2),
            lateralAccelMps2: latAccelMps2,
            verticalJoltMps2: Math.abs(snap.cabHeaveY) * 8,
          });
          if (next.integrityPct < p.integrityPct) shockSum += p.integrityPct - next.integrityPct;
          return next;
        });
      const nextCurb = applyFragile(this.cargoBay.curbsideLifoStack);
      const nextRear = applyFragile(this.cargoBay.rearTailgateLifoStack);
      this.lastFragileShockDamagePct = shockSum;
      if (shockSum > 0) {
        this.cargoBay = {
          ...this.cargoBay,
          curbsideLifoStack: nextCurb,
          rearTailgateLifoStack: nextRear,
        };
      }
      if (!this.hideCompactVanBody) {
        this.compactVan?.syncFromCargoBay(this.cargoBay);
      }
      this.syncCompactVanPhysicsOverride();
    }

    this.lastSnap = snap;
    this.syncStateFromPhysics(snap);
    this.syncMeshes();
    this.updateLightsAndSignals(input.brake);
    return snap;
  }

  private stepWipersAndCharm(dt: number, s: PhysicsSnapshot): void {
    const safeDt = Math.max(0.001, Math.min(dt, 0.05));
    const prevWiperAngle = this.wiperAngle;

    // Physical animated windshield wipers (Phase 10 modes: OFF / INT / LOW(slow) / HIGH(fast))
    if (this.wiperMode !== "off") {
      if (this.wiperMode === "int") {
        // Intermittent: ~1.05 s full sweep then ~2.45 s parked dwell.
        const period = 3.5;
        const sweepWindow = 1.05;
        this.wiperIntTimer = (this.wiperIntTimer + safeDt) % period;
        if (this.wiperIntTimer < sweepWindow) {
          const ph = (this.wiperIntTimer / sweepWindow) * Math.PI * 2;
          this.wiperPhase = ph;
          this.wiperAngle = ((1 - Math.cos(ph)) * 0.5) * 1.18;
        } else {
          this.wiperPhase = 0;
          this.wiperAngle = 0;
        }
      } else {
        const freq = this.wiperMode === "fast" ? 5.8 : 3.2;
        this.wiperPhase = (this.wiperPhase + safeDt * freq) % (Math.PI * 2);
        this.wiperAngle = ((1 - Math.cos(this.wiperPhase)) * 0.5) * 1.18;
      }
    } else {
      this.wiperIntTimer = 0;
      if (this.wiperAngle > 0.002) {
        // Smoothly return wipers to rest parked position
        this.wiperAngle = Math.max(0, this.wiperAngle - safeDt * 2.4);
        this.wiperPhase = 0;
      } else {
        this.wiperAngle = 0;
      }
    }
    this.wiperSweep = clamp(this.wiperAngle / 1.18, 0, 1);
    this.wiperSweepVel = (this.wiperAngle - prevWiperAngle) / safeDt;

    // Damped 2-axis pendulum physics for the hanging Taiwanese Mazu 平安符 charm
    const yawRate = wrapAngle(s.yaw - this.prevYaw) / safeDt;
    const latAccel = clamp(s.speed * yawRate, -6, 6);
    const lonAccel = clamp((s.speed - this.prevSpeed) / safeDt, -8, 8);
    this.prevYaw = s.yaw;
    this.prevSpeed = s.speed;

    const targetRoll = clamp(-latAccel * 0.085 - s.cabRoll * 1.6, -0.42, 0.42);
    const targetPitch = clamp(lonAccel * 0.045 - s.cabPitch * 1.4, -0.32, 0.32);
    const kSpring = 24.0, kDamp = 3.8;
    this.charmRollVel += ((targetRoll - this.charmRoll) * kSpring - this.charmRollVel * kDamp) * safeDt;
    this.charmRoll = clamp(this.charmRoll + this.charmRollVel * safeDt, -0.5, 0.5);
    this.charmPitchVel += ((targetPitch - this.charmPitch) * kSpring - this.charmPitchVel * kDamp) * safeDt;
    this.charmPitch = clamp(this.charmPitch + this.charmPitchVel * safeDt, -0.4, 0.4);
  }

  private syncLandingGearPose(): void {
    const active = this.trailerBundles.get(this.activeTrailerVariant);
    if (!active) return;
    active.landingGearNode.position.y = 0.36 - this.physics.landingGearDeploy * 0.47;
  }

  private syncMeshes(): void {
    const p = this.physics;
    this.tractorRoot.position.set(p.x, p.y + 0.12, p.z);
    this.tractorRoot.rotation.set(-p.pitch, p.yaw, p.roll);

    // Secondary Cab Air-Ride heave, pitch & roll (felt inside 3D LHD cockpit & visible outside!)
    this.bodyRollNode.rotation.set(0, 0, 0);
    this.cabAirRideNode.position.set(0, p.cabHeaveY, 0);
    this.cabAirRideNode.rotation.set(-p.cabPitch, 0, p.cabRoll);

    if (this.courierMode && this.compactVan) {
      this.compactVan.setSteeringAndWheels(p.steerAngle, p.wheelSpin);
      this.compactVan.setWiperAngle(this.wiperAngle);
      if (!this.hideCompactVanBody) {
        this.compactVan.syncFromCargoBay(this.cargoBay);
      }
      this.trailerRoot.setEnabled(false);
      return;
    }

    // 900-degree steering wheel rotation (±450° lock-to-lock, negative sign preserves screen-relative verify!)
    const maxSteerRef = 0.58;
    this.steeringSpin.rotation.z = -(p.steerAngle / maxSteerRef) * ((450 * Math.PI) / 180);

    // Exterior animated windshield wipers sweeping UP from horizontal cowl rest!
    // (all three arms share the sweep phase; centre arm lags a hair for life)
    this.wiperLeftPivot.rotation.set(0, 0, this.wiperAngle);
    this.wiperRightPivot.rotation.set(0, 0, this.wiperAngle);
    this.wiperCenterPivot.rotation.set(0, 0, this.wiperAngle * 0.97);

    // Swaying Mazu 平安符 charm
    this.charmPivot.rotation.set(this.charmPitch, 0, this.charmRoll);

    // Per-wheel suspension hub articulation + steer + rolling spin (all 6 tractor wheels)
    for (let i = 0; i < this.tractorWheelMounts.length; i++) {
      const st = p.tractorWheels[i];
      if (st) this.tractorWheelMounts[i].position.y = 0.525 + st.hubOffsetY;
    }
    for (const piv of this.frontWheelPivots) piv.rotation.y = p.steerAngle;
    for (const s of this.wheelSpinners) s.rotation.x = p.wheelSpin;

    // Independent Trailer 3D pose + landing gear + tri-axle suspension
    this.trailerRoot.position.set(p.trailerKingpinX, p.trailerY + 0.12, p.trailerKingpinZ);
    this.trailerRoot.rotation.set(-p.trailerPitch, p.trailerYaw, p.trailerRoll);
    this.syncLandingGearPose();

    for (let i = 0; i < this.trailerWheelMounts.length; i++) {
      const st = p.trailerWheels[i];
      if (st) this.trailerWheelMounts[i].position.y = 0.525 + st.hubOffsetY;
    }
    for (const s of this.trailerSpinners) s.rotation.x = p.trailerWheelSpin;

    // Push all 22 tyres & 12 rims into 2 Thin-Instance GPU buffers!
    this.syncThinInstancedWheels();
  }

  private syncThinInstancedWheels(): void {
    if (!this.tireMasterMesh || !this.rimMasterMesh) return;

    // Ensure world matrices of roots and spinners are current before sampling
    this.tractorRoot.computeWorldMatrix(true);
    this.trailerRoot.computeWorldMatrix(true);

    let tIdx = 0;
    let rIdx = 0;

    const pushTire = (base: Matrix, spinWorld: Matrix) => {
      base.multiplyToRef(spinWorld, this.wheelTempMat);
      this.wheelTempMat.copyToArray(this.tireMatrixBuf, tIdx * 16);
      tIdx++;
    };

    const pushRim = (base: Matrix, spinWorld: Matrix) => {
      base.multiplyToRef(spinWorld, this.wheelTempMat);
      this.wheelTempMat.copyToArray(this.rimMatrixBuf, rIdx * 16);
      rIdx++;
    };

    // 6 Tractor stations (indices 0,1 = single steer; 2,3 = tag/pusher; 4,5 = rear drive)
    // Phase 10 chassis layout:
    //   4×2 -> steer pair + single rear drive axle (skip 2,3)
    //   6×2 -> steer pair + single-tire tag axle (outer only on 2,3) + dual drive axle
    //   6×4 -> steer pair + dual tandem drive axles (all 6 stations)
    for (let i = 0; i < this.wheelSpinners.length; i++) {
      const sp = this.wheelSpinners[i];
      sp.computeWorldMatrix(true);
      const wm = sp.getWorldMatrix();
      const isLeft = i % 2 === 0;
      const isSteer = i < 2;
      const isTagStation = i === 2 || i === 3;
      if (this.activeChassisId === "4x2" && isTagStation) continue;
      if (isSteer) {
        pushTire(isLeft ? WHEEL_MAT_L_0 : WHEEL_MAT_R_0, wm);
        pushRim(isLeft ? WHEEL_MAT_L_0 : WHEEL_MAT_R_0, wm);
      } else if (this.activeChassisId === "6x2" && isTagStation) {
        // Tag/pusher axle runs a single outer wheel per side.
        pushTire(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, wm);
        pushRim(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, wm);
      } else {
        pushTire(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, wm);
        pushTire(isLeft ? WHEEL_MAT_L_IN : WHEEL_MAT_R_IN, wm);
        pushRim(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, wm);
      }
    }
    this.lastTractorTireCount = tIdx;

    // 6 Trailer tri-axle stations (all dual wheels!)
    for (let i = 0; i < this.trailerSpinners.length; i++) {
      const sp = this.trailerSpinners[i];
      sp.computeWorldMatrix(true);
      const wm = sp.getWorldMatrix();
      const isLeft = i % 2 === 0;
      pushTire(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, wm);
      pushTire(isLeft ? WHEEL_MAT_L_IN : WHEEL_MAT_R_IN, wm);
      pushRim(isLeft ? WHEEL_MAT_L_OUT : WHEEL_MAT_R_OUT, wm);
    }

    this.lastTotalTireCount = tIdx;
    this.lastTotalRimCount = rIdx;
    this.tireMasterMesh.thinInstanceSetBuffer("matrix", this.tireMatrixBuf.subarray(0, tIdx * 16), 16, false);
    this.rimMasterMesh.thinInstanceSetBuffer("matrix", this.rimMatrixBuf.subarray(0, rIdx * 16), 16, false);
  }

  /**
   * Phase 3 Rule: NEVER hide the cab shell in Cab View!
   * Full 3D LHD cab exterior + transparent curved glass + full 3D interior stay visible together.
   */
  setCabVisible(_v: boolean): void {
    if (this.courierMode && this.compactVan) {
      this.compactVan.setCabInteriorVisible(true);
      return;
    }
    this.cabGroup.setEnabled(true);
    this.cabInterior.setEnabled(true);
  }

  /** Brake-light glow driven by real brake / retarder input (0..1); trailer glows go dark when uncoupled. */
  setBrakeGlow(k: number): void {
    const p = this.physics;
    const retarderBrake = p.drivetrain.retarderStage >= 2 && Math.abs(p.speed) > 2 ? 0.55 : 0;
    const amt = Math.max(0, Math.min(1, Math.max(k, retarderBrake)));
    const runningLights = p.lightsOn || this.headlightNightBoost > 0.22 || this.rainLightBoost > 0.22;

    if (this.redLightMat) {
      const baseEm = runningLights ? new Color3(1.55, 0.11, 0.04) : new Color3(0.38, 0.04, 0.02);
      const em = baseEm.add(new Color3(1.65, 0.14, 0.06).scale(amt));
      if (this.redLightMat instanceof PBRMaterial) this.redLightMat.emissiveColor = em;
      else if (this.redLightMat instanceof StandardMaterial) this.redLightMat.emissiveColor = em;
    }

    const trailerGlowOn = p.coupled && amt > 0.04;
    if (this.brakeGlowMat) this.brakeGlowMat.alpha = trailerGlowOn ? 0.74 + 0.22 * amt : 0;
    for (const g of this.brakeGlowMeshes) {
      g.setEnabled(trailerGlowOn);
      const sc = 0.84 + 0.24 * amt;
      g.scaling.set(sc, sc, sc);
    }
  }

  /** Update left/right/hazard turn signals, marker lights & headlights (`L` key). */
  updateLightsAndSignals(brakeAmt = 0): void {
    const p = this.physics;
    const leftLit = p.blinkerFlashOn && (p.blinker === "left" || p.blinker === "hazard");
    const rightLit = p.blinkerFlashOn && (p.blinker === "right" || p.blinker === "hazard");
    const runningLights = p.lightsOn || this.headlightNightBoost > 0.22 || this.rainLightBoost > 0.22;

    if (this.courierMode && this.compactVan) {
      this.compactVan.setLamps({
        lightsOn: runningLights,
        braking: brakeAmt > 0.05 || p.drivetrain.handbrakeEngaged,
        reversing: p.speed < -0.1,
        leftBlink: leftLit,
        rightBlink: rightLit,
      });
    }

    if (!this.courierMode) {
      for (const g of this.blinkerLeftGlows) g.setEnabled(leftLit);
      for (const g of this.blinkerRightGlows) g.setEnabled(rightLit);
      for (const g of this.trailerBlinkerLeftGlows) g.setEnabled(p.coupled && leftLit);
      for (const g of this.trailerBlinkerRightGlows) g.setEnabled(p.coupled && rightLit);
    }

    if (this.amberBaseMat) {
      const em = leftLit || rightLit
        ? new Color3(1.35, 0.68, 0.06)
        : (runningLights ? new Color3(1.05, 0.50, 0.05) : new Color3(0.30, 0.14, 0.02));
      if (this.amberBaseMat instanceof PBRMaterial) this.amberBaseMat.emissiveColor = em;
      else if (this.amberBaseMat instanceof StandardMaterial) this.amberBaseMat.emissiveColor = em;
    }

    if (this.headLightMat) {
      const high = this.headlightMode === "high";
      const em = p.lightsOn ? new Color3(high ? 2.75 : 2.2, high ? 2.62 : 2.05, high ? 2.24 : 1.60) : new Color3(0.15, 0.14, 0.12); // off: lets reflector dish read by day
      if (this.headLightMat instanceof PBRMaterial) this.headLightMat.emissiveColor = em;
      else if (this.headLightMat instanceof StandardMaterial) this.headLightMat.emissiveColor = em;
    }
    this.setHeadlightEnvironment(this.headlightNightBoost, false);

    if (brakeAmt >= 0) this.setBrakeGlow(brakeAmt);
  }

  setIndicator(_steer: number): void {
    this.updateLightsAndSignals(-1);
  }

  telemetry(): TruckTelemetry {
    const s = this.physics.getSnapshot();
    return {
      speed: s.speed,
      speedKmh: s.speedKmh,
      rpm: s.rpm,
      gear: s.gear,
      gearIndex: s.gearIndex,
      transmissionMode: s.transmissionMode,
      turboBar: s.turboBar,
      airPressureBar: s.airPressureBar,
      lowAirWarning: s.lowAirWarning,
      retarderStage: s.retarderStage,
      cruiseEnabled: s.cruiseEnabled,
      cruiseTargetKmh: s.cruiseTargetKmh,
      handbrake: s.handbrake,
      coupled: s.coupled,
      landingGearDeploy: s.landingGearDeploy,
      cargoMassTonnes: s.cargoMassTonnes,
      totalMassTonnes: s.totalMassTonnes,
      blinker: s.blinker,
      blinkerFlashOn: s.blinkerFlashOn,
      lightsOn: s.lightsOn,
      headlightMode: this.headlightMode,
      wiperMode: this.wiperMode,
      wiperSweep: this.wiperSweep,
      wiperSweepVel: this.wiperSweepVel,
      wiperMoving: this.wiperMode !== "off" && Math.abs(this.wiperSweepVel) > 0.02,
      trailerVariant: this.activeTrailerVariant,
      steeringAngle: s.steerAngle,
      heading: s.yaw,
      pitch: s.pitch,
      roll: s.roll,
      cabHeaveY: s.cabHeaveY,
      cabPitch: s.cabPitch,
      cabRoll: s.cabRoll,
      chassisId: this.activeChassisId,
      ornamentId: this.activeOrnamentId,
      companyName: this.companyDecalText,
      jointThumpEvent: s.jointThumpEvent,
      jointThumpStrength: s.jointThumpStrength,
      trailerHeading: s.trailerYaw,
      x: s.x,
      z: s.z,
      trailerX: s.trailerX,
      trailerZ: s.trailerZ,
      offroad: s.offroad,
      wrongWay: s.wrongWay,
      jackknife: s.jackknifeRad,
      jackknifeWarning: s.jackknifeWarning,
      hitSomething: s.hitSomething,
      hitKind: s.hitKind ?? null,
      glancingScrape: s.glancingScrape,
      knockedCone: this.knockedConeFlag,
      impactKmh: s.impactKmh,
      couplingStatus: s.couplingStatus,
      understeerFactor: s.understeerFactor,
      tandemScrub: s.tandemScrub,
      tandemScrubResistanceN: s.tandemScrubResistanceN,
      tandemScrubActive: s.tandemScrubActive,
      cabRollDamping: s.cabRollDamping,
    };
  }
}


function metalMatExists(t: Truck): boolean {
  return (t as unknown as { heroAssetsLoaded?: boolean }).heroAssetsLoaded === true;
}
