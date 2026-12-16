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
import { Scene, Mesh, MeshBuilder, Vector3, VertexData, VertexBuffer, Color3, StandardMaterial } from "@babylonjs/core";
import type { EastTaiwanMapData } from "./eastTaiwanMap";
import type { TerrainField } from "./terrainField";
import { bakeHexToVertex } from "../engine/meshOptimizer";
import { MaterialRegistry } from "../engine/materialRegistry";
import { SignAtlas } from "../engine/signAtlas";
import { getTunnelLightMaterial, getTunnelLightPoolMaterial } from "./roadMeshBuilder";
import { stationFuelPriceNTperLitre } from "../career/phase6";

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
}

export interface PoiSystem {
  restAreas: PoiPointDef[];
  tolls: TollDef[];
  checkpoints: CheckpointDef[];
  nightMarkets: NightMarketDef[];
  speedWarnings: SpeedWarningDef[];
  avgSpeedZones: AvgSpeedZoneDef[];
  /** Flash the patrol-car lightbars (called by SimSession during a pull-over). */
  setPoliceAlert(on: boolean): void;
  setClockHours(hours: number): void;
  getState(): PoiStateSnapshot;
  update(timeSec: number): void;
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

export function buildPoiSystem(scene: Scene, map: EastTaiwanMapData, field: TerrainField): PoiSystem {
  const solidParts: Mesh[] = [];
  const emissiveParts: Mesh[] = [];
  const nightLightParts: Mesh[] = [];
  const crowdParts: Mesh[] = [];
  const signPlanes: Mesh[] = [];
  const nightGlowParts: Mesh[] = [];
  const policeLightbarsBlue: Mesh[] = [];
  const policeLightbarsRed: Mesh[] = [];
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
  const nightMarkets: NightMarketDef[] = [];
  const marketSpecs = [
    { id: "nm_hualien", labelZh: "東大門夜市", edgeId: "e_ta11_hualien_yanliao", edgeS: 220, side: -1 as const },
    { id: "nm_taitung", labelZh: "鐵道藝術村夜市", edgeId: "e_ta11_dulan_fugang", edgeS: 300, side: -1 as const },
    { id: "nm_yuli", labelZh: "玉里夜市", edgeId: "e_ta9_yuli_chishang", edgeS: 180, side: 1 as const },
  ];
  const stallColors = ["#c2573b", "#2e7d6b", "#d9a441", "#7a4a8c", "#3b6ea5", "#b53a5e"];
  const vendorNames = ["東山鴨頭", "烤肉串", "珍珠奶茶", "臭豆腐", "鹽酥雞", "大腸包小腸", "地瓜球", "炒麵", "撈金魚", "射氣球"];
  const vendorBg = ["#b7312c", "#195d8c", "#2f7d55", "#d58a1c", "#7a3d8c"];
  for (let mi = 0; mi < marketSpecs.length; mi++) {
    const ms = marketSpecs[mi];
    const edge = map.graph.getEdge(ms.edgeId)!;
    const base = roadside(map, ms.edgeId, ms.edgeS, ms.side, 0);
    const ox = base.ox, oz = base.oz; // outward from highway
    const tx = base.tx, tz = base.tz; // along highway
    const sideStart = edge.asphaltHalfWidth + edge.shoulderWidth + 3.0;
    const L = 50;
    const W = 11;
    const centerOut = sideStart + L / 2;
    const padCx = base.x + ox * centerOut;
    const padCz = base.z + oz * centerOut;
    const padY = clampedY(padCx, padCz, base.y, 1.2);
    const yawSide = Math.atan2(ox, oz); // local +Z = outward from highway
    const rr = mulberry32(ms.id.length * 131 + 17 + mi * 53);

    // Paved perpendicular side street (asphalt) + concrete kerbs + centre dashes
    {
      const road = box(`${ms.id}_sideStreet`, W, 0.14, L, padCx, padY - 0.02, padCz, yawSide, "#444a4f", false);
      void road;
      // Asphalt approach tying smoothly to highway shoulder
      const approachLen = sideStart + 1.5;
      const apCx = base.x + ox * (approachLen * 0.5);
      const apCz = base.z + oz * (approachLen * 0.5);
      box(`${ms.id}_approach`, W * 0.86, 0.1, approachLen, apCx, base.y - 0.02, apCz, yawSide, "#41474c", false);
      for (const sgn of [-1, 1]) {
        const kx = padCx + tx * sgn * (W / 2 + 0.25);
        const kz = padCz + tz * sgn * (W / 2 + 0.25);
        box(`${ms.id}_kerb${sgn}`, 0.36, 0.22, L + 2, kx, padY + 0.10, kz, yawSide, "#c8c4b8", false);
        // Sidewalk apron strips beside the kerbs
        box(`${ms.id}_walk${sgn}`, 1.8, 0.12, L, padCx + tx * sgn * (W / 2 + 1.2), padY + 0.04, padCz + tz * sgn * (W / 2 + 1.2), yawSide, "#a9a69b", false);
      }
      for (let dz = -L / 2 + 4; dz <= L / 2 - 4; dz += 4.5) {
        box(`${ms.id}_dash${dz}`, 0.14, 0.02, 1.8, padCx + ox * dz, padY + 0.06, padCz + oz * dz, yawSide, "#dfe3e5", false);
      }
    }

    // Entrance arch with sign facing the highway
    {
      const archOut = sideStart + 2.4;
      const ax = base.x + ox * archOut;
      const az = base.z + oz * archOut;
      const ay = base.y + 0.05;
      for (const sgn of [-1, 1]) {
        box(`${ms.id}_archL${sgn}`, 0.38, 5.0, 0.38, ax + tx * sgn * 4.4, ay + 2.5, az + tz * sgn * 4.4, yawSide, "#a52f26");
        nightBox(`${ms.id}_archLantern${sgn}`, 0.34, 0.46, 0.34, ax + tx * sgn * 2.3, ay + 4.75, az + tz * sgn * 2.3, yawSide, "#ffb347");
        lanternCount++;
      }
      box(`${ms.id}_archTop`, 9.4, 0.54, 0.46, ax, ay + 5.05, az, yawSide, "#8f241e", false);
      signPlane(
        `${ms.id}_archSign`, 5.6, 1.2, ax - ox * 0.28, ay + 4.35, az - oz * 0.28, yawSide,
        `nmsign:${ms.labelZh}`,
        (ctx, w, h) => {
          ctx.fillStyle = "#1c1016"; ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "#ffcf5c"; ctx.lineWidth = 6; ctx.strokeRect(5, 5, w - 10, h - 10);
          ctx.fillStyle = "#ffe08a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          fitFont(ctx, ms.labelZh, w - 24, 40, 18, CJK_FONT);
          ctx.fillText(ms.labelZh, w / 2, h * 0.40);
          ctx.fillStyle = "#ffb347";
          fitFont(ctx, "NIGHT MARKET · 17:30–23:30", w - 24, 16, 10, "system-ui,sans-serif");
          ctx.fillText("NIGHT MARKET · 17:30–23:30", w / 2, h * 0.76);
        },
      );
    }

    // Stalls along both sides of the side street
    const stallsPerSide = 6;
    for (let sideI = 0; sideI < 2; sideI++) {
      const sgn = sideI === 0 ? -1 : 1;
      for (let i = 0; i < stallsPerSide; i++) {
        const along = 11 + i * 5.4;
        const cx = padCx + ox * (along - L / 2) + tx * sgn * (W / 2 - 1.9);
        const cz = padCz + oz * (along - L / 2) + tz * sgn * (W / 2 - 1.9);
        const cy = padY;
        box(`${ms.id}_stall${sideI}_${i}`, 2.4, 1.05, 2.9, cx, cy + 0.53, cz, yawSide, "#8a6a4a");
        box(`${ms.id}_stallTop${sideI}_${i}`, 3.0, 0.10, 3.5, cx, cy + 2.72, cz, yawSide, stallColors[(i + sideI + mi) % stallColors.length], false, 0.16);
        for (const pz of [-1.55, 1.55]) {
          nightBox(`${ms.id}_post${sideI}_${i}_${pz}`, 0.10, 2.7, 0.10, cx + ox * pz, cy + 1.35, cz + oz * pz, yawSide, "#66513a");
        }
        // Warm glowing valance board along the stall front under the awning
        const nxTmp = sideI === 0 ? tx : -tx;
        const nzTmp = sideI === 0 ? tz : -tz;
        nightBox(`${ms.id}_valance${sideI}_${i}`, 0.10, 0.26, 3.05, cx + (sideI === 0 ? tx : -tx) * 1.35, cy + 2.76, cz + (sideI === 0 ? tz : -tz) * 1.35, yawSide, "#ffd68f");
        // Glowing paper lanterns strung over each stall (night-only emissive mesh)
        for (let l = 0; l < 2; l++) {
          sphere(
            `${ms.id}_lant${sideI}_${i}_${l}`, 0.32,
            cx - sgn * tx * 0.55, cy + 2.42 - l * 0.12, cz - sgn * tz * 0.55,
            l === 0 ? "#ffb347" : "#ff6f4d", true,
          );
          lanternCount++;
        }
        // Vendor sign above stall facing the street centre
        const nx = -sgn * tx, nz = -sgn * tz;
        signPlane(
          `${ms.id}_vsign${sideI}_${i}`, 2.5, 0.58,
          cx + nx * 0.45, cy + 2.30, cz + nz * 0.45,
          yawForNormal(nx, nz),
          `vendor:${vendorNames[i % vendorNames.length]}`,
          (ctx, w, h) => {
            const bg = vendorBg[(i + sideI) % vendorBg.length];
            ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = "rgba(255,235,160,0.85)"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
            ctx.fillStyle = "#fff3c8"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.font = 'bold 46px "Noto Sans TC","Microsoft JhengHei",sans-serif';
            ctx.fillText(vendorNames[i % vendorNames.length], w / 2, h / 2 + 2);
          },
        );
        // Bright menu lightbox on the stall counter front (same vendor slot, shared atlas draw)
        signPlane(
          `${ms.id}_menu${sideI}_${i}`, 2.1, 0.62,
          cx + nx * 1.22, cy + 1.27, cz + nz * 1.22,
          yawForNormal(nx, nz),
          `vendor:${vendorNames[i % vendorNames.length]}`,
          (ctx, w, h) => {
            const bg = vendorBg[(i + sideI) % vendorBg.length];
            ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = "rgba(255,235,160,0.85)"; ctx.lineWidth = 5; ctx.strokeRect(4, 4, w - 8, h - 8);
            ctx.fillStyle = "#fff3c8"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.font = 'bold 46px "Noto Sans TC","Microsoft JhengHei",sans-serif';
            ctx.fillText(vendorNames[i % vendorNames.length], w / 2, h / 2 + 2);
          },
        );
        // Soft additive stove glow floating just behind the counter (same radial decal material)
        {
          const halo = MeshBuilder.CreatePlane(`${ms.id}_halo${sideI}_${i}`, { width: 2.7, height: 2.4 }, scene);
          halo.position.set(cx + nx * 0.85, cy + 1.65, cz + nz * 0.85);
          halo.rotation.y = yawForNormal(nx, nz);
          halo.material = getTunnelLightPoolMaterial(scene);
          halo.isPickable = false;
          halo.receiveShadows = false;
          nightGlowParts.push(halo);
        }
        vendorSignCount++;
      }
      // Overhead lantern string along the stall row
      for (let k = 0; k <= 7; k++) {
        const along = 6 + k * 6.4;
        const lx = padCx + ox * (along - L / 2) + tx * sgn * (W / 2 - 1.9);
        const lz = padCz + oz * (along - L / 2) + tz * sgn * (W / 2 - 1.9);
        nightBox(`${ms.id}_stringLamp${sideI}_${k}`, 0.22, 0.28, 0.22, lx, padY + 3.05, lz, yawSide, k % 2 ? "#ffd27a" : "#ff9d5c");
        lanternCount++;
      }
    }

    // Cross-street festoon light strings framing the market corridor (warm night glow)
    for (const along of [17, 27, 37]) {
      const rowX = padCx + ox * (along - L / 2);
      const rowZ = padCz + oz * (along - L / 2);
      box(`${ms.id}_crossWire${along}`, W - 2.2, 0.05, 0.05, rowX, padY + 3.55, rowZ, yawSide + Math.PI / 2, "#2a2622");
      for (let k = 0; k < 5; k++) {
        const lat = -4.0 + k * 2.0;
        nightBox(
          `${ms.id}_crossBulb${along}_${k}`, 0.24, 0.26, 0.24,
          rowX + tx * lat, padY + 3.36, rowZ + tz * lat, yawSide,
          k % 2 === 0 ? "#ffd98a" : "#ff9a55",
        );
        lanternCount++;
      }
    }

    // Additive radial ground-glow pools (single shared additive material, no dynamic lights!)
    const glowPositions = [
      [0, -18], [0, -14], [0, 0], [0, 14], [0, 21],
      [-4.2, -8], [4.2, -8], [-4.2, 7], [4.2, 7], [0, 20],
    ];
    for (let gi = 0; gi < glowPositions.length; gi++) {
      const [lat, out] = glowPositions[gi];
      const gx = padCx + tx * lat + ox * out;
      const gz = padCz + tz * lat + oz * out;
      const gq = MeshBuilder.CreateGround(`${ms.id}_glow${gi}`, { width: 8.4 + rr() * 2.6, height: 9.0 + rr() * 2.6 }, scene);
      gq.position.set(gx, padY + 0.065 + gi * 0.001, gz);
      gq.material = getTunnelLightPoolMaterial(scene);
      gq.isPickable = false;
      gq.receiveShadows = false;
      nightGlowParts.push(gq);
      glowPoolCount++;
    }

    // Pedestrians / patrons (night-only merged crowd)
    const patronN = 14;
    for (let pi = 0; pi < patronN; pi++) {
      const lat = (rr() - 0.5) * (W - 3.2);
      const out = (rr() - 0.5) * (L - 10);
      const px = padCx + tx * lat + ox * out;
      const pz = padCz + tz * lat + oz * out;
      const py = padY + 0.04;
      const scl = 0.88 + rr() * 0.22;
      const shirt = stallColors[(pi + mi) % stallColors.length];
      const legs = box(`${ms.id}_patLegs${pi}`, 0.34, 0.78 * scl, 0.26, px, py + 0.39 * scl, pz, rr() * Math.PI, "#2c3440");
      const torso = box(`${ms.id}_patTorso${pi}`, 0.44, 0.62 * scl, 0.30, px, py + 1.08 * scl, pz, rr() * Math.PI, shirt);
      const head = box(`${ms.id}_patHead${pi}`, 0.26, 0.27 * scl, 0.26, px, py + 1.55 * scl, pz, 0, "#e2b590");
      // Move parts out of solidParts into crowdParts (night-only)
      for (const m of [legs, torso, head]) {
        const i = solidParts.indexOf(m);
        if (i >= 0) solidParts.splice(i, 1);
        crowdParts.push(m);
      }
      patronCount++;
    }

    nightMarkets.push({
      id: ms.id,
      labelZh: ms.labelZh,
      x: padCx, y: padY, z: padCz,
      yaw: yawSide,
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
  // 4) POLICE CHECKPOINTS + rebuilt ~250-tri sedan + DynamicTexture livery
  // =========================================================================
  const checkpoints: CheckpointDef[] = [];
  const policeLivery: string[] = [];
  let policeCarTriCount = 0;
  const cpSpecs = [
    { id: "cp-fengbin", labelZh: "台11線 豐濱警察攔查點", edgeId: "e_ta11_fengbin_shitiping", edgeS: 300, limitKmh: 60, livery: "police" as const },
    { id: "cp-yuli", labelZh: "台9線 玉里警察攔查點", edgeId: "e_ta9_yuli_chishang", edgeS: 430, limitKmh: 60, livery: "police" as const },
    { id: "cp-tunnel", labelZh: "玉長隧道東口警查點", edgeId: "e_ta30_east_descent", edgeS: 200, limitKmh: 50, livery: "zebra" as const },
  ];
  for (const cs of cpSpecs) {
    const c = roadside(map, cs.edgeId, cs.edgeS, -1, 10);
    const px = c.x + c.ox * 8.4, pz = c.z + c.oz * 8.4;
    const y = clampedY(px, pz, c.y, 0.6);
    checkpoints.push({ id: cs.id, labelZh: cs.labelZh, x: c.x, y: c.y, z: c.z, yaw: c.yaw, radiusM: 45, limitKmh: cs.limitKmh });
    const carYaw = c.yaw;
    const fwdX = Math.sin(carYaw), fwdZ = Math.cos(carYaw);
    const rgtX = Math.cos(carYaw), rgtZ = -Math.sin(carYaw);
    const at = (lx: number, ly: number, lz: number) => new Vector3(
      px + rgtX * lx + fwdX * lz,
      y + ly,
      pz + rgtZ * lx + fwdZ * lz,
    );
    const carParts: Mesh[] = [];
    const carBox = (tag: string, w: number, h: number, d: number, lx: number, ly: number, lz: number, hex: string, rx = 0) => {
      const m = MeshBuilder.CreateBox(`${cs.id}_sedan_${tag}`, { width: w, height: h, depth: d }, scene);
      m.position.copyFrom(at(lx, ly, lz));
      m.rotation.y = carYaw;
      m.rotation.x = rx;
      bakeHexToVertex(m, hex, scene);
      carParts.push(m);
      return m;
    };
    // Sloped-windshield Taiwanese police sedan (~280 tris)
    carBox("body", 1.86, 0.52, 4.46, 0, 0.78, 0, "#eef1f3");
    carBox("hood", 1.78, 0.16, 1.34, 0, 1.07, 1.50, "#eef1f3", 0.08);
    carBox("trunk", 1.80, 0.18, 1.04, 0, 1.07, -1.70, "#eef1f3", -0.06);
    carBox("roof", 1.54, 0.12, 1.66, 0, 1.59, -0.15, "#f4f6f8");
    // Solid tinted greenhouse core + flush sloped windshield & rear glass (Babylon LH +rx slopes front down)
    carBox("cabinCore", 1.48, 0.50, 1.64, 0, 1.29, -0.15, "#1b2833");
    carBox("windshield", 1.48, 0.08, 0.72, 0, 1.33, 0.905, "#1c2c3a", 0.78);
    carBox("rearGlass", 1.48, 0.08, 0.68, 0, 1.34, -1.185, "#1c2c3a", -0.80);
    // Wheel arches / cutouts & wheels
    for (const sx of [-1, 1]) {
      for (const wz of [-1.48, 1.48]) {
        carBox(`arch${sx}_${wz}`, 0.14, 0.30, 1.02, sx * 0.94, 0.70, wz, "#20262c");
        const wheel = MeshBuilder.CreateCylinder(`${cs.id}_sedan_wheel${sx}_${wz}`, { diameter: 0.70, height: 0.24, tessellation: 5 }, scene);
        wheel.rotation.z = Math.PI * 0.5;
        wheel.position.copyFrom(at(sx * 0.90, 0.36, wz));
        bakeHexToVertex(wheel, "#171a1e", scene);
        carParts.push(wheel);
      }
    }
    // Bumpers, mirrors, headlamps & taillamps
    carBox("bumperF", 1.92, 0.30, 0.32, 0, 0.68, 2.26, "#2f353b");
    carBox("bumperR", 1.92, 0.30, 0.32, 0, 0.68, -2.26, "#2f353b");
    for (const sx of [-1, 1]) {
      carBox(`mirror${sx}`, 0.22, 0.14, 0.28, sx * 1.02, 1.24, 0.66, "#e4e8eb");
      carBox(`headlamp${sx}`, 0.34, 0.14, 0.08, sx * 0.62, 0.92, 2.30, "#f3f1d8");
      carBox(`taillamp${sx}`, 0.34, 0.13, 0.08, sx * 0.62, 0.92, -2.30, "#c82828");
    }
    const carTris = carParts.reduce((s, m) => s + Math.floor((m.getIndices()?.length ?? 0) / 3), 0);
    policeCarTriCount = Math.max(policeCarTriCount, carTris);
    // Merge sedan into the solid POI batch
    for (const m of carParts) {
      const i = solidParts.indexOf(m);
      if (i >= 0) solidParts.splice(i, 1);
      solidParts.push(m);
    }
    // Alternating roof lightbars seated cleanly on the roof (separate merged emissive meshes for flashing)
    const lbB = box(`${cs.id}_lightBlue`, 0.52, 0.16, 0.32, at(-0.28, 1.73, -0.14).x, at(0, 1.73, -0.14).y, at(-0.28, 1.73, -0.14).z, carYaw, "#2d6bff", true);
    const lbR = box(`${cs.id}_lightRed`, 0.52, 0.16, 0.32, at(0.28, 1.73, -0.14).x, at(0, 1.73, -0.14).y, at(0.28, 1.73, -0.14).z, carYaw, "#ff3b30", true);
    // Remove lightbars from static emissive batch so they can flash independently
    for (const m of [lbB, lbR]) {
      const i = emissiveParts.indexOf(m);
      if (i >= 0) emissiveParts.splice(i, 1);
    }
    policeLightbarsBlue.push(lbB);
    policeLightbarsRed.push(lbR);

    // DynamicTexture door livery planes (merged into SignAtlas batch)
    const liveryText = cs.livery === "zebra" ? "紅斑馬 HIGHWAY" : "警察 POLICE";
    policeLivery.push(liveryText);
    for (const sx of [-1, 1]) {
      const p = MeshBuilder.CreatePlane(`${cs.id}_livery${sx}`, { width: 1.72, height: 0.44 }, scene);
      p.position.copyFrom(at(sx * 0.955, 1.02, -0.10));
      // Outward-facing door decals: rotation +π/2 faces car-local -X (road side), -π/2 faces +X.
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
        ctx.font = 'bold 48px "Noto Sans TC","Microsoft JhengHei",sans-serif';
        ctx.fillStyle = cs.livery === "zebra" ? "#142c4c" : "#ffffff";
        ctx.fillText(cs.livery === "zebra" ? "紅斑馬" : "警察", w * (cs.livery === "zebra" ? 0.3 : 0.25), h / 2);
        ctx.font = "bold 30px system-ui,sans-serif";
        ctx.fillStyle = cs.livery === "zebra" ? "#142c4c" : "#164a9e";
        ctx.fillText(cs.livery === "zebra" ? "HIGHWAY" : "POLICE", w * 0.72, h / 2 + 2);
      });
      p.computeWorldMatrix(true);
      signPlanes.push(p);
    }

    // Booth + cones
    const bx = px + c.ox * 1.6 + c.tx * 7.5, bz = pz + c.oz * 1.6 + c.tz * 7.5;
    const by = clampedY(bx, bz, c.y, 0.6);
    box(`${cs.id}_booth`, 2.2, 2.8, 2.2, bx, by + 1.4, bz, c.yaw, "#dfe3e6");
    box(`${cs.id}_boothRoof`, 2.7, 0.22, 2.7, bx, by + 2.95, bz, c.yaw, "#1c4ed8");
    for (let i = 0; i < 4; i++) {
      const kx = c.x + c.tx * (i - 1.5) * 7 + c.ox * 7.4;
      const kz = c.z + c.tz * (i - 1.5) * 7 + c.oz * 7.4;
      const cone = MeshBuilder.CreateCylinder(`${cs.id}_cone${i}`, { diameterTop: 0.14, diameterBottom: 0.52, height: 0.75, tessellation: 8 }, scene);
      cone.position.set(kx, clampedY(kx, kz, c.y, 0.5) + 0.37, kz);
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
      const post = MeshBuilder.CreateCylinder(`${cam.id}_w52Post`, { diameter: 0.10, height: 3.1, tessellation: 6 }, scene);
      post.position.set(wx, wy + 1.55, wz);
      bakeHexToVertex(post, "#aab2b8", scene);
      solidParts.push(post);
      signPlane(
        `${cam.id}_w52Sign`, 1.82, 1.82,
        wx - wSamp.tx * 0.09, wy + 3.18, wz - wSamp.tz * 0.09,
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
  {
    const zEdge = map.graph.getEdge("e_ta11_fengbin_shitiping") ?? map.graph.edges[0];
    const entryS = Math.round(zEdge.length * 0.16);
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
      const lx = smp.x + smp.rx * (halfW + 1.4);
      const lz = smp.z + smp.rz * (halfW + 1.4);
      const rx = smp.x + smp.lx * (halfW + 1.4);
      const rz = smp.z + smp.lz * (halfW + 1.4);
      for (const sgn of [-1, 1]) {
        const px = sgn < 0 ? lx : rx, pz = sgn < 0 ? lz : rz;
        box(`${id}_${tag}Pole${sgn}`, 0.46, 7.4, 0.46, px, smp.y + 3.7, pz, smp.yaw, "#8d97a0");
      }
      box(`${id}_${tag}Beam`, halfW * 2 + 3.4, 0.52, 0.52, smp.x, smp.y + 7.2, smp.z, smp.yaw, "#76818a");
      // Camera housings aimed at oncoming traffic
      for (const lane of [-0.48, 0.48]) {
        const cx = smp.x + smp.lx * (halfW * lane);
        const cz = smp.z + smp.lz * (halfW * lane);
        box(`${id}_${tag}Cam${lane}`, 0.50, 0.34, 0.9, cx, smp.y + 6.65, cz, smp.yaw, "#e5eaee");
        box(`${id}_${tag}Lens${lane}`, 0.34, 0.22, 0.08, cx + smp.tx * 0.48, smp.y + 6.65, cz + smp.tz * 0.48, smp.yaw, "#151a20", true);
      }
      signPlane(
        `${id}_${tag}Sign`, 5.4, 1.25,
        smp.x, smp.y + 7.95, smp.z,
        yawForNormal(-smp.tx, -smp.tz),
        `avgzone:${tag}:${limitKmh}`,
        (ctx, w, h) => {
          ctx.fillStyle = "#f6c51b"; ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = "#15181b"; ctx.lineWidth = 7; ctx.strokeRect(5, 5, w - 10, h - 10);
          ctx.fillStyle = "#15181b"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const zh = isEntry ? `區間測速 起點 · 速限 ${limitKmh}` : `區間測速 終點 · 平均 ${limitKmh}`;
          fitFont(ctx, zh, w - 24, 26, 14, CJK_FONT);
          ctx.fillText(zh, w / 2, h * 0.38);
          const en = isEntry ? "AVERAGE SPEED CAMERA · ENTRY" : "AVERAGE SPEED CAMERA · EXIT";
          fitFont(ctx, en, w - 24, 14, 9, "system-ui,sans-serif");
          ctx.fillText(en, w / 2, h * 0.74);
        },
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
    box(`${fs.id}_totem`, 0.55, 5.0, 0.55, txp, ty + 2.5, tzp, roadYaw, "#14539a");
    box(`${fs.id}_totemBase`, 1.6, 0.5, 1.2, txp, ty + 0.25, tzp, roadYaw, "#9aa0a4");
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
  const nightLightsMerged = mergeList(nightLightParts, "poiNightMarketLights");
  if (nightLightsMerged) {
    // Reuse the warm sodium ceiling-light material already owned by 玉長隧道 so
    // paper lanterns & festoon bulbs bloom bright gold at night (no extra material).
    nightLightsMerged.material = getTunnelLightMaterial(scene);
  }
  const crowdMerged = mergeList(crowdParts, "poiNightMarketPatrons");
  if (crowdMerged) {
    // Night-only warm self-lit crowd material so patrons read clearly against the dark street.
    crowdMerged.material = MaterialRegistry.forScene(scene).getOrCreate("nightMarketCrowdMat", () => {
      const m = new StandardMaterial("nightMarketCrowdMat", scene);
      m.diffuseColor = Color3.White();
      m.emissiveColor = new Color3(0.24, 0.19, 0.14);
      m.specularColor = new Color3(0.04, 0.04, 0.04);
      return m;
    });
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
  });

  return {
    restAreas,
    tolls,
    checkpoints,
    nightMarkets,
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
    dispose() {
      for (const m of [
        solidMerged, emissiveMerged, signsMerged, nightLightsMerged, crowdMerged, glowMerged,
        blueMesh, redMesh,
      ]) m?.dispose();
    },
  };
}
