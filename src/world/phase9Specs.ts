/**
 * Phase 9 pure layout & specification helpers shared by runtime builders
 * and tests/phase9.test.ts (zero Babylon / DOM dependencies).
 */

export const P9_ROCK_SLOPE_DEG = 38;

/** Taiwanese 透天厝 shophouse frontage & floor envelope (narrow urban street rows). */
export const P9_SHOPHOUSE = Object.freeze({
  widthMinM: 4.5,
  widthMaxM: 5.5,
  depthMinM: 8.4,
  depthMaxM: 11.6,
  floorsMin: 3,
  floorsMax: 4,
  groundFloorHM: 3.15,
  floorHM: 3.05,
  arcadeDepthM: 1.85,
});

/** Required Traditional-Chinese shop sign categories visible on every town block. */
export const P9_REQUIRED_TOWN_SIGNS: readonly string[] = Object.freeze([
  "便利商店", "便當", "輪胎行", "海產", "茶飲", "五金", "機車行", "藥局",
]);

export interface CrosswalkBar {
  /** Lateral offset from road centreline (m, positive = right side of road). */
  readonly lat: number;
  /** Bar width across the carriageway (m). */
  readonly width: number;
  /** Bar length along the traffic direction (m). */
  readonly length: number;
}

export interface StopBarSpec {
  /** Longitudinal offset from crosswalk centre along the traffic axis (m). */
  readonly along: number;
  /** Lateral offset across the road (m). */
  readonly lat: number;
  readonly width: number;
  readonly depth: number;
}

export interface MoTcCrosswalkLayout {
  readonly bars: CrosswalkBar[];
  readonly stopBars: StopBarSpec[];
  /** White 機慢車道 separator offset from road centreline (m). */
  readonly slowLaneOffset: number;
  readonly crossingDepthM: number;
}

/**
 * Taiwan MOTC 枕木紋行人穿越道 (longitudinal zebra bars parallel to traffic flow):
 * bold 0.45 m bars x 4.2 m long spaced 0.90 m centre-to-centre across the road,
 * paired with thick 0.45 m white 停止線 stop bars for both approaches.
 */
export function computeMoTcCrosswalk(
  asphaltHalfWidth: number,
  laneWidth: number,
  opts: { barWidth?: number; barLength?: number; pitch?: number } = {},
): MoTcCrosswalkLayout {
  const barWidth = opts.barWidth ?? 0.45;
  const barLength = opts.barLength ?? 4.2;
  const pitch = opts.pitch ?? 0.90;
  const usableHalf = Math.max(1.0, asphaltHalfWidth - 0.55);
  const span = usableHalf * 2;
  const n = Math.max(3, Math.floor((span + (pitch - barWidth)) / pitch));
  const total = (n - 1) * pitch;
  const bars: CrosswalkBar[] = [];
  for (let i = 0; i < n; i++) {
    const lat = -total * 0.5 + i * pitch;
    bars.push({ lat, width: barWidth, length: barLength });
  }
  const stopAlong = barLength * 0.5 + 1.35;
  const stopBars: StopBarSpec[] = [
    { along: stopAlong, lat: laneWidth * 0.52, width: laneWidth * 0.94, depth: 0.46 },
    { along: -stopAlong, lat: -laneWidth * 0.52, width: laneWidth * 0.94, depth: 0.46 },
  ];
  return {
    bars,
    stopBars,
    slowLaneOffset: laneWidth * 0.48,
    crossingDepthM: barLength,
  };
}

/** True when a docking-phase job should cleanly abort back to transit after teleport/exit. */
export function shouldAbortDocking(
  phase: string,
  x: number,
  z: number,
  targetDepot: { zoneCenter: { x: number; z: number }; radiusM?: number } | null,
  activeBay: { centerX: number; centerZ: number } | null,
): boolean {
  if (phase !== "docking") return false;
  if (targetDepot) {
    const r = (targetDepot.radiusM ?? 46) + 18;
    const d2 = (x - targetDepot.zoneCenter.x) ** 2 + (z - targetDepot.zoneCenter.z) ** 2;
    if (d2 > r * r) return true;
  }
  if (activeBay) {
    const dBay = Math.hypot(x - activeBay.centerX, z - activeBay.centerZ);
    if (dBay > 72) return true;
  }
  return false;
}

export interface FrontageStallSlot {
  /** Along-highway offset from market centre (m). */
  readonly along: number;
  /** Outward offset from highway shoulder edge (m). */
  readonly out: number;
  /** Side (-1/+1) along the row. */
  readonly variant: number;
}

/**
 * Roadside cab-view night market frontage: a single lively row of stalls
 * parallel to the highway behind a curb barrier (visible directly from the cab).
 */
export function computeNightMarketFrontage(lengthM: number, stallCount = 11): {
  stalls: FrontageStallSlot[];
  archAlong: number;
  curbBarrierOut: number;
  padWidthM: number;
} {
  const count = Math.max(6, stallCount);
  const spacing = Math.min(5.1, (lengthM - 9) / count);
  const start = -((count - 1) * spacing) * 0.5;
  const stalls: FrontageStallSlot[] = [];
  for (let i = 0; i < count; i++) {
    stalls.push({ along: start + i * spacing, out: 6.1 + (i % 2) * 0.22, variant: i % 4 });
  }
  return {
    stalls,
    archAlong: start - spacing * 0.9,
    curbBarrierOut: 3.2,
    padWidthM: 12.6,
  };
}

/** Roof/facade sub-region choice index helper (deterministic per building). */
export function pickShopWallRegion(roll: number): "tileWarm" | "tileCool" | "tileTerracotta" | "pebbleWash" | "pebbleDark" | "concrete" {
  if (roll < 0.34) return "tileWarm";
  if (roll < 0.52) return "tileCool";
  if (roll < 0.68) return "tileTerracotta";
  if (roll < 0.80) return "pebbleWash";
  if (roll < 0.90) return "pebbleDark";
  return "concrete";
}

/** Required Phase 9 foliage alpha-card triangle budgets (LOD0 betel-nut & tropical palm). */
export const P9_FOLIAGE_TEMPLATE_SPECS = Object.freeze({
  betelPalmLod0: { minTris: 100, maxTris: 160 },
  palmLod0: { minTris: 100, maxTris: 160 },
});

/** Pure 4-channel terrain splat channel ordering contract (R/G/B/A). */
export const P9_TERRAIN_CHANNELS = Object.freeze(["grass", "rock", "paddy", "road"] as const);

/** Shared Phase 9 PBR terrain texture families under public/assets/pbr/. */
export const P9_TERRAIN_TEXTURE_FAMILIES = Object.freeze([
  "terrain-rock", "terrain-paddy", "terrain-grass", "terrain-road",
] as const);

export const P9_FACADE_ATLAS_NAME = "facade-atlas";
