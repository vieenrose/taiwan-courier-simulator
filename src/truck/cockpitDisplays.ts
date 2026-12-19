import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  DynamicTexture,
  StandardMaterial,
  Color3,
} from "@babylonjs/core";
import { clamp } from "../engine/coords";
import type { BlinkerState } from "../physics/vehiclePhysics";
import type { RoadGraph, RouteResult, RoadRouteCode } from "../world/roadGraph";
import type { NextTurnHint } from "../systems/simSession";

export interface CockpitGaugeData {
  speedKmh: number;
  rpm: number;
  gear: string;
  retarderStage: 0 | 1 | 2 | 3;
  cruiseEnabled: boolean;
  cruiseTargetKmh: number;
  fuelPct: number;
  airPressureBar: number;
  lowAirWarning: boolean;
  turboBar: number;
  handbrake: boolean;
  lightsOn: boolean;
  blinker: BlinkerState;
  blinkerFlashOn: boolean;
  coupled: boolean;
  wiperMode: "off" | "int" | "slow" | "fast";
  odometerKm: number;
}

export interface CockpitGpsData {
  truckX: number;
  truckZ: number;
  truckYaw: number;
  speedLimitKmh: number | null;
  routeCode: RoadRouteCode | null;
  activeRoute: RouteResult | null;
  nextTurn: NextTurnHint | null;
  destNameZh: string;
  remainingKm: number;
  graph: RoadGraph | null;
}

/**
 * Live 3D Cockpit Displays mounted inside `coe-cab-interior.glb` (`cabAirRideNode`):
 *  1. Backlit Instrument Cluster (`512x256` DynamicTexture, ~30 Hz in Cab View, 1 draw call):
 *     - Analog Speedometer (0–120 km/h) + Analog Tachometer (0–2,500 RPM with green eco arc)
 *     - Live rotating needles, central digital LCD (Gear, RET, CC, km/h, Fuel/Air/Turbo bars)
 *     - Lit telltale icons (◀/▶ blinkers, (P) handbrake, headlights, low-air warning)
 *  2. Embedded In-Dash GPS Satnav (`384x256` DynamicTexture, ~18 Hz in Cab View, 1 draw call):
 *     - Heading-up live East Taiwan RoadGraph map + glowing gold A* route
 *     - Taiwan highway route shield (台11線 / 台9線 / 台30線 / 台11甲), speed limit ring, next turn arrow
 */
export class CockpitDisplays {
  readonly clusterMesh: Mesh;
  readonly gpsMesh: Mesh;
  private readonly clusterTex: DynamicTexture;
  private readonly gpsTex: DynamicTexture;
  private readonly clusterCtx: CanvasRenderingContext2D;
  private readonly gpsCtx: CanvasRenderingContext2D;

  private clusterAccum = 1;
  private gpsAccum = 1;
  clusterUpdates = 0;
  gpsUpdates = 0;

  constructor(scene: Scene, cabAirRideParent: TransformNode) {
    // 1. Live Backlit Instrument Cluster inside hooded binnacle ahead of LHD wheel (-0.62)
    this.clusterTex = new DynamicTexture("cockpitClusterTex", { width: 512, height: 256 }, scene, true);
    this.clusterCtx = this.clusterTex.getContext() as CanvasRenderingContext2D;
    const clusterMat = new StandardMaterial("cockpitClusterMat", scene);
    clusterMat.emissiveTexture = this.clusterTex;
    clusterMat.diffuseTexture = this.clusterTex;
    // Phase-5b: properly lit backlit screen (emissive + diffuse paths) so the
    // recessed cluster reads at a glance in day and night cab lighting.
    clusterMat.emissiveColor = new Color3(0.92, 0.98, 1.05);
    clusterMat.diffuseColor = new Color3(0.5, 0.53, 0.56);
    clusterMat.specularColor = new Color3(0, 0, 0);
    clusterMat.disableLighting = true;

    const clusterPlane = MeshBuilder.CreatePlane("cockpitClusterScreen", { width: 0.66, height: 0.25 }, scene);
    clusterPlane.material = clusterMat;
    // Recessed inside the bevelled binnacle hood, raised clear of the dash
    // tier top surface so the full dial pair stays visible from the eye point.
    clusterPlane.position.set(-0.62, 2.17, 4.45);
    clusterPlane.rotation.set(0.28, 0, 0);
    clusterPlane.parent = cabAirRideParent;
    clusterPlane.isPickable = false;
    this.clusterMesh = clusterPlane;

    // 2. Live Embedded In-Dash GPS Satnav recessed cleanly in front of angled center console bezel
    this.gpsTex = new DynamicTexture("cockpitGpsTex", { width: 384, height: 256 }, scene, true);
    this.gpsCtx = this.gpsTex.getContext() as CanvasRenderingContext2D;
    const gpsMat = new StandardMaterial("cockpitGpsMat", scene);
    gpsMat.emissiveTexture = this.gpsTex;
    gpsMat.diffuseTexture = this.gpsTex;
    gpsMat.emissiveColor = new Color3(0.95, 1.0, 1.05);
    gpsMat.diffuseColor = new Color3(0.5, 0.53, 0.56);
    gpsMat.specularColor = new Color3(0, 0, 0);
    gpsMat.disableLighting = true;

    const gpsPlane = MeshBuilder.CreatePlane("cockpitGpsScreen", { width: 0.40, height: 0.245 }, scene);
    gpsPlane.material = gpsMat;
    // Phase 8: seated just proud of the rotated center-console housing front face
    // (front face center ≈ (0.012, 2.205, 4.284)) so the live satnav screen is
    // never hidden behind the new beveled cockpit GLB bezel.
    gpsPlane.position.set(0.012, 2.205, 4.272);
    gpsPlane.rotation.set(0.05, -0.32, 0);
    gpsPlane.parent = cabAirRideParent;
    gpsPlane.isPickable = false;
    this.gpsMesh = gpsPlane;

    // Draw initial crisp frames immediately so first rendered frame is never blank!
    this.drawCluster({
      speedKmh: 0, rpm: 625, gear: "N", retarderStage: 0,
      cruiseEnabled: false, cruiseTargetKmh: 60, fuelPct: 100,
      airPressureBar: 9.2, lowAirWarning: false, turboBar: 0,
      handbrake: false, lightsOn: false, blinker: "off", blinkerFlashOn: false,
      coupled: true, wiperMode: "off", odometerKm: 12840,
    });
    this.drawGps({
      truckX: 0, truckZ: 0, truckYaw: 0, speedLimitKmh: 60,
      routeCode: "台11線", activeRoute: null, nextTurn: null,
      destNameZh: "花蓮港", remainingKm: 0, graph: null,
    });
  }

  /** Step displays at throttled cadence (~30 Hz gauges, ~18 Hz GPS in Cab View; low standby outside). */
  update(dt: number, inCabView: boolean, gauges: CockpitGaugeData, gps: CockpitGpsData): void {
    const clusterPeriod = inCabView ? 1 / 30 : 0.45;
    const gpsPeriod = inCabView ? 1 / 18 : 0.75;

    this.clusterAccum += dt;
    if (this.clusterAccum >= clusterPeriod) {
      this.clusterAccum = 0;
      this.drawCluster(gauges);
      this.clusterUpdates++;
    }

    this.gpsAccum += dt;
    if (this.gpsAccum >= gpsPeriod) {
      this.gpsAccum = 0;
      this.drawGps(gps);
      this.gpsUpdates++;
    }
  }

  /** Force an immediate redraw of both cockpit displays (used after teleports / camera swaps). */
  forceRedraw(gauges: CockpitGaugeData, gps: CockpitGpsData): void {
    this.drawCluster(gauges);
    this.clusterUpdates++;
    this.drawGps(gps);
    this.gpsUpdates++;
    this.clusterAccum = 0;
    this.gpsAccum = 0;
  }

  private drawCluster(g: CockpitGaugeData): void {
    const c = this.clusterCtx;
    const W = 512, H = 256;

    // Backlit instrument housing background
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#0b1118");
    bg.addColorStop(1, "#06090e");
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    // Subtle metallic trim border
    c.strokeStyle = "#263646";
    c.lineWidth = 3;
    c.strokeRect(4, 4, W - 8, H - 8);

    // ---- Top Telltale Icon Bar ----
    const leftOn = g.blinkerFlashOn && (g.blinker === "left" || g.blinker === "hazard");
    const rightOn = g.blinkerFlashOn && (g.blinker === "right" || g.blinker === "hazard");

    c.font = "900 22px system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = leftOn ? "#2ef06a" : "#1a2822";
    c.fillText("◀", 152, 24);
    c.fillStyle = rightOn ? "#2ef06a" : "#1a2822";
    c.fillText("▶", 360, 24);

    // (P) Handbrake telltale
    c.font = "800 15px ui-monospace, monospace";
    c.fillStyle = g.handbrake ? "#ff3b30" : "#24191b";
    c.fillText("(P)", 202, 24);
    // Lights telltale
    c.fillStyle = g.lightsOn ? "#4cf28e" : "#1a2822";
    c.fillText("LIGHTS", 256, 24);
    // Low-Air warning telltale
    c.fillStyle = g.lowAirWarning ? "#ff3b30" : "#24191b";
    c.fillText("AIR!", 310, 24);

    // ---- Left Analog Speedometer Dial (0..120 km/h) ----
    this.drawDial(c, {
      cx: 96, cy: 142, r: 80,
      minVal: 0, maxVal: 120, step: 20, majorDiv: 10,
      value: Math.abs(g.speedKmh),
      label: "km/h",
      redFrom: 90,
      needleColor: "#ff6b35",
    });

    // ---- Right Analog Tachometer Dial (0..25 x100 RPM) ----
    this.drawDial(c, {
      cx: 416, cy: 142, r: 80,
      minVal: 0, maxVal: 25, step: 5, majorDiv: 1,
      value: g.rpm / 100,
      label: "x100 RPM",
      greenBand: [10, 15],
      redFrom: 21,
      needleColor: "#ff5a36",
    });

    // ---- Center Digital Multifunction LCD ----
    c.fillStyle = "#0e1b28";
    c.strokeStyle = "#2b4d68";
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(184, 44, 144, 198, 10);
    c.fill();
    c.stroke();

    // Gear & numeric km/h
    c.textAlign = "center";
    c.fillStyle = "#56e39f";
    c.font = "900 34px ui-monospace, monospace";
    c.fillText(g.gear || "N", 224, 78);

    c.fillStyle = "#f2f8ff";
    c.font = "900 30px ui-monospace, monospace";
    c.fillText(String(Math.round(Math.abs(g.speedKmh))).padStart(2, "0"), 288, 78);
    c.fillStyle = "#7ba2bc";
    c.font = "700 10px system-ui, sans-serif";
    c.fillText("KM/H", 288, 99);

    // Retarder & Cruise badges
    c.font = "800 12px ui-monospace, monospace";
    c.fillStyle = g.retarderStage > 0 ? "#ffb347" : "#2c4050";
    c.fillText(`RET ${g.retarderStage}`, 222, 120);
    c.fillStyle = g.cruiseEnabled ? "#4cf28e" : "#2c4050";
    c.fillText(g.cruiseEnabled ? `CC ${Math.round(g.cruiseTargetKmh)}` : "CC --", 288, 120);

    // Fuel / Air Pressure / Turbo Boost bar strips inside LCD
    this.drawMiniBar(c, 196, 138, 120, 12, g.fuelPct / 100, g.fuelPct < 18 ? "#ff4d42" : "#34d399", `FUEL ${Math.round(g.fuelPct)}%`);
    this.drawMiniBar(c, 196, 166, 120, 12, g.airPressureBar / 10, g.lowAirWarning ? "#ff3b30" : "#5bc0f8", `AIR ${g.airPressureBar.toFixed(1)}b`);
    this.drawMiniBar(c, 196, 194, 120, 12, g.turboBar / 2.4, "#fbbf24", `TURBO ${g.turboBar.toFixed(1)}b`);

    // Bottom odometer & wiper/coupling status
    c.fillStyle = "#8aa7be";
    c.font = "700 10px ui-monospace, monospace";
    c.textAlign = "left";
    c.fillText(`${Math.round(g.odometerKm)} km`, 196, 228);
    c.textAlign = "right";
    c.fillStyle = g.wiperMode !== "off" ? "#60d5ff" : (g.coupled ? "#7dd3a8" : "#f59e0b");
    const wiperLabel = g.wiperMode === "slow" ? "LOW" : g.wiperMode === "fast" ? "HIGH" : g.wiperMode === "int" ? "INT" : "";
    c.fillText(wiperLabel ? `WIPER ${wiperLabel}` : (g.coupled ? "COUPLED" : "BOBTAIL"), 316, 228);

    this.clusterTex.update();
  }

  private drawDial(
    c: CanvasRenderingContext2D,
    cfg: {
      cx: number; cy: number; r: number;
      minVal: number; maxVal: number; step: number; majorDiv: number;
      value: number; label: string;
      greenBand?: [number, number]; redFrom?: number; needleColor: string;
    },
  ): void {
    const startA = Math.PI * 0.78;
    const sweep = Math.PI * 1.44;
    const valToA = (v: number) => startA + clamp((v - cfg.minVal) / (cfg.maxVal - cfg.minVal), 0, 1) * sweep;

    // Dial ring face
    c.save();
    c.beginPath();
    c.arc(cfg.cx, cfg.cy, cfg.r, 0, Math.PI * 2);
    c.fillStyle = "#0e1722";
    c.fill();
    c.strokeStyle = "#3a536b";
    c.lineWidth = 3;
    c.stroke();

    // Optional green eco-RPM arc
    if (cfg.greenBand) {
      c.beginPath();
      c.arc(cfg.cx, cfg.cy, cfg.r - 8, valToA(cfg.greenBand[0]), valToA(cfg.greenBand[1]));
      c.strokeStyle = "#22c55e";
      c.lineWidth = 7;
      c.stroke();
    }
    // Redline arc
    if (cfg.redFrom !== undefined) {
      c.beginPath();
      c.arc(cfg.cx, cfg.cy, cfg.r - 8, valToA(cfg.redFrom), valToA(cfg.maxVal));
      c.strokeStyle = "#ef4444";
      c.lineWidth = 7;
      c.stroke();
    }

    // Tick marks & numbers
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (let v = cfg.minVal; v <= cfg.maxVal + 1e-4; v += cfg.majorDiv) {
      const a = valToA(v);
      const isMajor = Math.abs(v % cfg.step) < 0.01;
      const rOuter = cfg.r - 5;
      const rInner = isMajor ? cfg.r - 17 : cfg.r - 11;
      c.strokeStyle = cfg.redFrom !== undefined && v >= cfg.redFrom ? "#f87171" : (isMajor ? "#e2effa" : "#648199");
      c.lineWidth = isMajor ? 2.4 : 1.2;
      c.beginPath();
      c.moveTo(cfg.cx + Math.cos(a) * rInner, cfg.cy + Math.sin(a) * rInner);
      c.lineTo(cfg.cx + Math.cos(a) * rOuter, cfg.cy + Math.sin(a) * rOuter);
      c.stroke();

      if (isMajor) {
        const rTxt = cfg.r - 28;
        c.fillStyle = "#d8e9f8";
        c.font = "700 12px ui-monospace, monospace";
        c.fillText(String(Math.round(v)), cfg.cx + Math.cos(a) * rTxt, cfg.cy + Math.sin(a) * rTxt);
      }
    }

    c.fillStyle = "#7da2bf";
    c.font = "700 11px system-ui, sans-serif";
    c.fillText(cfg.label, cfg.cx, cfg.cy + 36);

    // Live rotating needle
    const na = valToA(cfg.value);
    c.strokeStyle = cfg.needleColor;
    c.lineWidth = 3.5;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(cfg.cx - Math.cos(na) * 14, cfg.cy - Math.sin(na) * 14);
    c.lineTo(cfg.cx + Math.cos(na) * (cfg.r - 14), cfg.cy + Math.sin(na) * (cfg.r - 14));
    c.stroke();

    // Center hub cap
    c.beginPath();
    c.arc(cfg.cx, cfg.cy, 8, 0, Math.PI * 2);
    c.fillStyle = "#cfd8e3";
    c.fill();
    c.restore();
  }

  private drawMiniBar(
    c: CanvasRenderingContext2D,
    x: number, y: number, w: number, h: number,
    frac: number, color: string, label: string,
  ): void {
    const f = clamp(frac, 0, 1);
    c.fillStyle = "#9ec0d8";
    c.font = "700 10px ui-monospace, monospace";
    c.textAlign = "left";
    c.fillText(label, x, y - 3);
    c.fillStyle = "#192a38";
    c.fillRect(x, y + 3, w, h - 4);
    c.fillStyle = color;
    c.fillRect(x, y + 3, Math.round(w * f), h - 4);
  }

  private drawGps(d: CockpitGpsData): void {
    const c = this.gpsCtx;
    const W = 384, H = 256;

    // Dark ETS2 Route Advisor canvas background
    c.fillStyle = "#0a1c28";
    c.fillRect(0, 0, W, H);

    // Heading-up world -> screen transform centered on truck at (W/2, H*0.64)
    const cx = W * 0.5;
    const cy = H * 0.65;
    const scale = 0.24; // 1 px ≈ 4.1 m (~950 m view radius around truck)
    // Heading-up: truck forward (sin yaw, cos yaw) points UP (-Y on canvas), truck right (cos yaw, -sin yaw) points RIGHT (+X)
    const fwdX = Math.sin(d.truckYaw), fwdZ = Math.cos(d.truckYaw);
    const rightX = Math.cos(d.truckYaw), rightZ = -Math.sin(d.truckYaw);
    const toScreen = (wx: number, wz: number): [number, number] => {
      const dx = wx - d.truckX;
      const dz = wz - d.truckZ;
      const localRight = dx * rightX + dz * rightZ;
      const localFwd = dx * fwdX + dz * fwdZ;
      return [cx + localRight * scale, cy - localFwd * scale];
    };

    // Subtle map grid lines
    c.strokeStyle = "rgba(80, 140, 175, 0.14)";
    c.lineWidth = 1;
    for (let gx = 32; gx < W; gx += 48) { c.beginPath(); c.moveTo(gx, 38); c.lineTo(gx, H - 30); c.stroke(); }
    for (let gy = 48; gy < H - 30; gy += 48) { c.beginPath(); c.moveTo(0, gy); c.lineTo(W, gy); c.stroke(); }

    // Draw nearby East Taiwan RoadGraph corridors
    if (d.graph) {
      c.lineCap = "round";
      c.lineJoin = "round";
      for (const edge of d.graph.edges) {
        c.strokeStyle = edge.routeCode === "台11線" ? "#2e6d88" : edge.routeCode === "台9線" ? "#3b765b" : "#5c6d7a";
        c.lineWidth = 6;
        c.beginPath();
        let started = false;
        const step = Math.max(1, Math.floor(edge.samples.length / 40));
        for (let i = 0; i < edge.samples.length; i += step) {
          const s = edge.samples[i];
          const [sx, sy] = toScreen(s.x, s.z);
          if (!started) { c.moveTo(sx, sy); started = true; } else c.lineTo(sx, sy);
        }
        const last = edge.samples[edge.samples.length - 1];
        if (last) { const [lx, ly] = toScreen(last.x, last.z); c.lineTo(lx, ly); }
        c.stroke();
      }
    }

    // Highlight active A* navigation route in crisp glowing gold!
    if (d.activeRoute && d.activeRoute.polyline.length > 1) {
      c.strokeStyle = "#facc15";
      c.lineWidth = 7;
      c.lineCap = "round";
      c.lineJoin = "round";
      c.beginPath();
      const poly = d.activeRoute.polyline;
      const step = Math.max(1, Math.floor(poly.length / 90));
      for (let i = 0; i < poly.length; i += step) {
        const [sx, sy] = toScreen(poly[i].x, poly[i].z);
        if (i === 0) c.moveTo(sx, sy); else c.lineTo(sx, sy);
      }
      const lp = poly[poly.length - 1];
      const [lx, ly] = toScreen(lp.x, lp.z);
      c.lineTo(lx, ly);
      c.stroke();
    }

    // Player truck directional chevron arrow (always pointing UP in heading-up satnav!)
    c.save();
    c.translate(cx, cy);
    c.fillStyle = "#38bdf8";
    c.strokeStyle = "#ffffff";
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(0, -14);
    c.lineTo(10, 10);
    c.lineTo(0, 5);
    c.lineTo(-10, 10);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();

    // ---- Top Satnav Bar: Highway Shield + Turn Arrow + Speed Limit Circle ----
    c.fillStyle = "rgba(7, 17, 26, 0.92)";
    c.fillRect(0, 0, W, 44);
    c.strokeStyle = "#2b5a78";
    c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(0, 44); c.lineTo(W, 44); c.stroke();

    // Taiwan Provincial Highway Blue Route Shield
    const shieldTxt = d.routeCode ?? "台11線";
    c.fillStyle = "#0e5a9e";
    c.strokeStyle = "#ffffff";
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(10, 7, 74, 30, 8);
    c.fill();
    c.stroke();
    c.fillStyle = "#ffffff";
    c.font = "900 15px system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(shieldTxt, 47, 22);

    // Upcoming Turn Instruction
    const turnArrow = d.nextTurn
      ? (d.nextTurn.rerouting ? "⟳" : d.nextTurn.uTurn ? "↺" : d.nextTurn.action === "left" ? "↰" : d.nextTurn.action === "right" ? "↱" : "↑")
      : "↑";
    const turnDist = d.nextTurn
      ? (d.nextTurn.rerouting ? "重新規劃路線 REROUTING" : d.nextTurn.uTurn ? "請迴轉 U-TURN" : `${Math.round(d.nextTurn.distM)}m ${d.nextTurn.nextRouteCode}`)
      : "直行 FOLLOW ROUTE";
    c.fillStyle = "#fde047";
    c.font = "900 22px system-ui, sans-serif";
    c.textAlign = "left";
    c.fillText(turnArrow, 98, 22);
    c.fillStyle = "#e6f4ff";
    c.font = "700 14px system-ui, sans-serif";
    c.fillText(turnDist, 124, 22);

    // Taiwan Red-Ring Speed Limit Badge
    const lim = d.speedLimitKmh ?? 60;
    c.beginPath();
    c.arc(W - 26, 22, 16, 0, Math.PI * 2);
    c.fillStyle = "#ffffff";
    c.fill();
    c.strokeStyle = "#dc2626";
    c.lineWidth = 4;
    c.stroke();
    c.fillStyle = "#111827";
    c.font = "900 14px ui-monospace, monospace";
    c.textAlign = "center";
    c.fillText(String(lim), W - 26, 23);

    // ---- Bottom Destination Strip ----
    c.fillStyle = "rgba(7, 17, 26, 0.92)";
    c.fillRect(0, H - 30, W, 30);
    c.fillStyle = "#86efac";
    c.font = "800 13px system-ui, sans-serif";
    c.textAlign = "left";
    c.fillText(`→ ${d.destNameZh || "東台灣貨運站"}`, 12, H - 15);
    c.fillStyle = "#fde68a";
    c.font = "800 13px ui-monospace, monospace";
    c.textAlign = "right";
    c.fillText(`${d.remainingKm.toFixed(1)} km`, W - 12, H - 15);

    this.gpsTex.update();
  }

  dispose(): void {
    this.clusterMesh.dispose(false, true);
    this.gpsMesh.dispose(false, true);
  }
}
