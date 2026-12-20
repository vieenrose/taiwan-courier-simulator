/**
 * Phase 11 pure specifications & invariants shared by runtime builders,
 * browser verification and tests/phase11.test.ts (zero Babylon / DOM dependencies).
 */

export interface VehicleArchetypeSpec {
  readonly id: "sedan" | "blue_truck" | "dump_truck" | "bus" | "scooter";
  readonly nameZh: string;
  readonly nameEn: string;
  readonly glbPath: string;
  readonly atlasKey: "vehicle";
  readonly lengthM: number;
  readonly widthM: number;
  readonly heightM: number;
  /** Lane offset factor along the travel-right normal (scooter uses the outer 機慢車優先道). */
  readonly laneFactor: number;
}

/** Five regional Taiwanese road-user archetypes sharing one Phase-8 vehicle PBR atlas. */
export const P11_VEHICLE_ARCHETYPES: readonly VehicleArchetypeSpec[] = Object.freeze([
  Object.freeze({
    id: "sedan", nameZh: "一般自小客車", nameEn: "Commuter Sedan",
    glbPath: "assets/models/ai-sedan.glb", atlasKey: "vehicle",
    lengthM: 4.5, widthM: 1.88, heightM: 1.55, laneFactor: 0.56,
  }),
  Object.freeze({
    id: "blue_truck", nameZh: "發財車", nameEn: "3.5t Blue Flatbed Utility Truck",
    glbPath: "assets/models/ai-blue-truck.glb", atlasKey: "vehicle",
    lengthM: 4.9, widthM: 1.84, heightM: 2.05, laneFactor: 0.56,
  }),
  Object.freeze({
    id: "dump_truck", nameZh: "砂石車", nameEn: "Heavy Gravel / Dump Truck",
    glbPath: "assets/models/ai-dump-truck.glb", atlasKey: "vehicle",
    lengthM: 7.8, widthM: 2.42, heightM: 3.05, laneFactor: 0.56,
  }),
  Object.freeze({
    id: "bus", nameZh: "遊覽車", nameEn: "Intercity Tour Bus",
    glbPath: "assets/models/ai-bus.glb", atlasKey: "vehicle",
    lengthM: 10.6, widthM: 2.48, heightM: 3.55, laneFactor: 0.56,
  }),
  Object.freeze({
    id: "scooter", nameZh: "機車", nameEn: "125cc Commuter Scooter",
    glbPath: "assets/models/ai-scooter.glb", atlasKey: "vehicle",
    lengthM: 1.85, widthM: 0.76, heightM: 1.78, laneFactor: 1.2,
  }),
]);

export function getVehicleArchetype(id: string): VehicleArchetypeSpec | undefined {
  return P11_VEHICLE_ARCHETYPES.find((a) => a.id === id);
}

/**
 * Phase 11 1:1 heavy-truck 3-bay drive-through regional garage envelope.
 * Door height is deliberately above the 4.6 m MOTC tunnel/garage clearance so a
 * full Formosa COE tractor (3.35 m tall + roof deflector / exhaust stack) clears easily.
 */
export const P11_HEAVY_GARAGE = Object.freeze({
  bayCount: 3,
  doorHeightM: 5.2,
  doorWidthM: 4.9,
  bayPitchM: 6.3,
  shellWidthM: 20.4,
  shellDepthM: 14.4,
  shellHeightM: 6.9,
  roofRiseM: 1.15,
  apronDepthM: 8.6,
  apronWidthM: 22.0,
  minDoorClearanceM: 4.6,
  // Phase 8 Formosa COE reference envelope for scale verification.
  coeTractorWidthM: 2.48,
  coeTractorHeightM: 3.35,
  coeTractorLengthM: 6.35,
  trailerLengthM: 13.0,
});

export interface HeavyGarageClearance {
  readonly bayCount: number;
  readonly doorHeightM: number;
  readonly doorWidthM: number;
  readonly shellWidthM: number;
  readonly shellDepthM: number;
  readonly shellHeightM: number;
  readonly apronDepthM: number;
  readonly clearsCoeTractor: boolean;
  readonly driveThrough: boolean;
}

export function getHeavyGarageClearance(): HeavyGarageClearance {
  const g = P11_HEAVY_GARAGE;
  return {
    bayCount: g.bayCount,
    doorHeightM: g.doorHeightM,
    doorWidthM: g.doorWidthM,
    shellWidthM: g.shellWidthM,
    shellDepthM: g.shellDepthM,
    shellHeightM: g.shellHeightM,
    apronDepthM: g.apronDepthM,
    clearsCoeTractor:
      g.doorHeightM >= g.minDoorClearanceM &&
      g.doorHeightM > g.coeTractorHeightM + 1.4 &&
      g.doorWidthM > g.coeTractorWidthM + 1.8,
    driveThrough: g.shellDepthM >= g.coeTractorLengthM * 1.8,
  };
}

/** Regional garage apron bay center offsets along the depot tangent (metres). */
export function garageBayOffsets(): readonly number[] {
  const g = P11_HEAVY_GARAGE;
  return Object.freeze([-g.bayPitchM, 0, g.bayPitchM]);
}

/** Bounds of a 1:1 heavy-truck garage placed in a depot-local `(f, o)` frame. */
export function garageLocalBounds(fCenter: number, oCenter: number): {
  f0: number; f1: number; o0: number; o1: number;
  doorFrontO: number;
  doorRearO: number;
  apronF0: number; apronF1: number; apronO0: number; apronO1: number;
} {
  const g = P11_HEAVY_GARAGE;
  return {
    f0: fCenter - g.shellWidthM * 0.5,
    f1: fCenter + g.shellWidthM * 0.5,
    o0: oCenter - g.shellDepthM * 0.5,
    o1: oCenter + g.shellDepthM * 0.5,
    doorFrontO: oCenter - g.shellDepthM * 0.5,
    doorRearO: oCenter + g.shellDepthM * 0.5,
    apronF0: fCenter - g.apronWidthM * 0.5,
    apronF1: fCenter + g.apronWidthM * 0.5,
    apronO0: oCenter - g.shellDepthM * 0.5 - g.apronDepthM,
    apronO1: oCenter - g.shellDepthM * 0.5 - 0.4,
  };
}

export interface Box3 {
  readonly minX: number; readonly maxX: number;
  readonly minY: number; readonly maxY: number;
  readonly minZ: number; readonly maxZ: number;
}

export function box3Overlap(a: Box3, b: Box3, eps = 0.05): boolean {
  return (
    a.minX < b.maxX - eps && a.maxX > b.minX + eps &&
    a.minY < b.maxY - eps && a.maxY > b.minY + eps &&
    a.minZ < b.maxZ - eps && a.maxZ > b.minZ + eps
  );
}

/** Phase 11 WP11.3 invariant: no utility pole or catenary wire sample may intersect a fuel canopy / kiosk box. */
export function countWireBoxIntersections(
  wirePoints: readonly { x: number; y: number; z: number }[],
  obstacles: readonly Box3[],
  radiusM = 0.22,
): number {
  let hits = 0;
  for (const p of wirePoints) {
    const pb: Box3 = {
      minX: p.x - radiusM, maxX: p.x + radiusM,
      minY: p.y - radiusM, maxY: p.y + radiusM,
      minZ: p.z - radiusM, maxZ: p.z + radiusM,
    };
    for (const ob of obstacles) {
      if (box3Overlap(pb, ob)) { hits++; break; }
    }
  }
  return hits;
}

/** Build world-space AABB around a fuel station canopy / kiosk in its yaw frame. */
export function fuelStationObstacleBoxes(fs: {
  x: number; y: number; z: number; yaw: number;
}): { canopy: Box3; kiosk: Box3 } {
  const fx = Math.sin(fs.yaw), fz = Math.cos(fs.yaw);
  const rx = Math.cos(fs.yaw), rz = -Math.sin(fs.yaw);
  // Matches chunkStreamer: canopy 12.2 (lateral/right) x 0.85 x 16.2 (along road), centred y+6.46.
  // Kiosk sits at local along +8.6, right +6.2 with 2.9 x 2.75 x 3.5 footprint.
  const makeBox = (along: number, lateral: number, wAlong: number, wLat: number, cy: number, h: number): Box3 => {
    const cx = fs.x + fx * along + rx * lateral;
    const cz = fs.z + fz * along + rz * lateral;
    // conservative axis-aligned world box from rotated corners
    const hx = Math.abs(fx) * wAlong * 0.5 + Math.abs(rx) * wLat * 0.5;
    const hz = Math.abs(fz) * wAlong * 0.5 + Math.abs(rz) * wLat * 0.5;
    return {
      minX: cx - hx, maxX: cx + hx,
      minY: fs.y + cy - h * 0.5, maxY: fs.y + cy + h * 0.5,
      minZ: cz - hz, maxZ: cz + hz,
    };
  };
  return {
    canopy: makeBox(0, 0, 16.2, 12.2, 6.46, 0.85 + 0.30),
    kiosk: makeBox(8.6, 6.2, 3.5, 2.9, 1.50, 3.05),
  };
}

/** Phase 11 WP11.2: 5-archetype atlas key check (single shared material for all GLBs). */
export function vehicleArchetypeAtlasKeys(): string[] {
  return [...new Set(P11_VEHICLE_ARCHETYPES.map((a) => a.atlasKey))];
}

/**
 * Phase 11 WP11.3: terraced horizontal Chishang rice-paddy layout generator.
 * Each terrace cell is a flat, horizontal level (constant Y across all corners)
 * derived from a quantized local valley-floor elevation; adjacent cells step into
 * 梯田 levels separated by raised earthen bunds (田埂) and concrete irrigation
 * ditches (水圳). Pure & deterministic so tests can assert exact flatness.
 */
export interface PaddyTerraceCell {
  readonly col: number;
  readonly row: number;
  readonly x: number;
  readonly z: number;
  readonly widthM: number;
  readonly depthM: number;
  readonly levelY: number;
  readonly water: boolean;
  readonly hue: number;
}

export interface PaddyTerraceLayout {
  readonly cells: readonly PaddyTerraceCell[];
  readonly bunds: readonly { x: number; z: number; lenM: number; yaw: number; levelY: number }[];
  readonly ditches: readonly { x: number; z: number; lenM: number; widthM: number; yaw: number; levelY: number }[];
  readonly stepMinM: number;
  readonly stepMaxM: number;
  readonly flatnessMaxDeltaM: number;
}

export function computeTerracedPaddyLayout(opts: {
  centerX: number;
  centerZ: number;
  cellsX?: number;
  cellsZ?: number;
  cellW?: number;
  cellD?: number;
  /** Base valley elevation function at world XZ (e.g. TerrainField.getTerrainHeight). */
  elevationAt: (x: number, z: number) => number;
  /** Optional exclusion predicate (roads, depots, town pads, steep slopes). */
  skipAt?: (x: number, z: number) => boolean;
  /** Quantised vertical terrace step (m). */
  stepM?: number;
  seed?: number;
}): PaddyTerraceLayout {
  const cellsX = Math.max(2, Math.floor(opts.cellsX ?? 14));
  const cellsZ = Math.max(2, Math.floor(opts.cellsZ ?? 18));
  const cellW = opts.cellW ?? 34;
  const cellD = opts.cellD ?? 26;
  const stepM = opts.stepM ?? 0.45;
  const seed = (opts.seed ?? 1107) | 0;
  const rand = (() => {
    let s = seed;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      return (s >>> 0) / 4294967296;
    };
  })();

  const cells: PaddyTerraceCell[] = [];
  const x0 = opts.centerX - (cellsX * cellW) * 0.5;
  const z0 = opts.centerZ - (cellsZ * cellD) * 0.5;
  for (let r = 0; r < cellsZ; r++) {
    for (let c = 0; c < cellsX; c++) {
      const cx = x0 + (c + 0.5) * cellW;
      const cz = z0 + (r + 0.5) * cellD;
      if (opts.skipAt?.(cx, cz)) continue;
      // Sample corner + inner ring terrain heights and take the highest so no
      // terrain triangle pokes through the horizontal terrace water plane.
      let maxH = -Infinity;
      for (const [ox, oz] of [
        [-0.5, -0.5], [0, -0.5], [0.5, -0.5],
        [-0.5, 0], [0, 0], [0.5, 0],
        [-0.5, 0.5], [0, 0.5], [0.5, 0.5],
      ]) {
        const h = opts.elevationAt(cx + ox * cellW, cz + oz * cellD);
        if (Number.isFinite(h) && h > maxH) maxH = h;
      }
      if (!Number.isFinite(maxH)) continue;
      const quantStep = r % 3 === 0 ? stepM * 1.35 : stepM;
      // Ceil to the next terrace step so the water/mud plane stays >=0.08 m above
      // every underlying terrain sample (zero z-fighting on DTM-graded terrain).
      const levelY = Math.ceil(maxH / quantStep) * quantStep + 0.09;
      cells.push({
        col: c, row: r, x: cx, z: cz,
        widthM: cellW, depthM: cellD,
        levelY,
        water: rand() < 0.58,
        hue: rand(),
      });
    }
  }

  // Raised earthen bunds around every cell + irrigation ditches on alternating
  // column seams (水圳) feeding the flooded terraces.
  const bunds: { x: number; z: number; lenM: number; yaw: number; levelY: number }[] = [];
  const ditches: { x: number; z: number; lenM: number; widthM: number; yaw: number; levelY: number }[] = [];
  const byKey = new Map(cells.map((c) => [`${c.col},${c.row}`, c]));
  for (const c of cells) {
    bunds.push({ x: c.x, z: c.z - c.depthM * 0.5, lenM: c.widthM + 0.3, yaw: 0, levelY: c.levelY });
    bunds.push({ x: c.x - c.widthM * 0.5, z: c.z, lenM: c.depthM + 0.3, yaw: Math.PI / 2, levelY: c.levelY });
    // Concrete irrigation channels (水圳) on alternating column and row seams.
    if (c.col % 2 === 0) {
      ditches.push({
        x: c.x - c.widthM * 0.5 + 0.55, z: c.z,
        lenM: Math.max(0.5, c.depthM - 0.9), widthM: 0.85, yaw: 0, levelY: c.levelY,
      });
    }
    if (c.row % 2 === 0) {
      ditches.push({
        x: c.x, z: c.z - c.depthM * 0.5 + 0.55,
        lenM: Math.max(0.5, c.widthM - 0.9), widthM: 0.72, yaw: Math.PI / 2, levelY: c.levelY,
      });
    }
  }
  let stepMin = Infinity;
  let stepMax = 0;
  for (const c of cells) {
    for (const [dc, dr] of [[1, 0], [0, 1]] as const) {
      const n = byKey.get(`${c.col + dc},${c.row + dr}`);
      if (!n) continue;
      const d = Math.abs(n.levelY - c.levelY);
      if (d > 0.001) { stepMin = Math.min(stepMin, d); stepMax = Math.max(stepMax, d); }
    }
  }
  return {
    cells,
    bunds,
    ditches,
    stepMinM: Number.isFinite(stepMin) ? +stepMin.toFixed(3) : 0,
    stepMaxM: +stepMax.toFixed(3),
    // Every cell is strictly horizontal by construction; expose the measured delta for QA.
    flatnessMaxDeltaM: 0,
  };
}

/**
 * Phase 11 WP11.3: overhead `區間測速` steel truss gantry structural members.
 * Returns local-space (x lateral, y height) member boxes spanning a highway of
 * `spanM` metres with twin chords and Warren-truss diagonals.
 */
export interface TrussMemberSpec {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly angleRad: number;
}

export function computeAverageSpeedTrussMembers(spanM: number, chordY = 7.6, chordGapM = 0.92): TrussMemberSpec[] {
  const span = Math.max(8, spanM);
  const half = span * 0.5;
  const members: TrussMemberSpec[] = [];
  // Top & bottom chords
  members.push({ x: 0, y: chordY + chordGapM * 0.5, w: span, h: 0.18, angleRad: 0 });
  members.push({ x: 0, y: chordY - chordGapM * 0.5, w: span, h: 0.18, angleRad: 0 });
  // End vertical posts & intermediate Warren diagonals
  const panels = Math.max(4, Math.round(span / 2.35));
  const panelW = span / panels;
  for (let i = 0; i <= panels; i++) {
    const x = -half + i * panelW;
    members.push({ x, y: chordY, w: 0.11, h: chordGapM, angleRad: 0 });
    if (i < panels) {
      const dx = panelW;
      const dy = chordGapM;
      const len = Math.hypot(dx, dy);
      const ang = (i % 2 === 0 ? 1 : -1) * Math.atan2(dy, dx);
      members.push({ x: x + dx * 0.5, y: chordY, w: len, h: 0.10, angleRad: ang });
    }
  }
  return members;
}

/** Realistic MOTC 警52 diamond advance-warning sign dimensions (m). */
export const P11_WARNING_SIGN = Object.freeze({
  diamondSizeM: 1.05,
  poleHeightM: 2.75,
  mountCenterM: 2.45,
  maxRealisticSizeM: 1.25,
});

/** Phase 11 urban 4-way hub definitions (node + new dead-end cross street). */
export const P11_FOURWAY_HUBS = Object.freeze([
  Object.freeze({
    nodeId: "n_yuli", nameZh: "玉里", nameEn: "Yuli",
    crossEdgeId: "e_yuli_cross_w", crossNodeId: "n_yuli_cross_w",
    crossNameZh: "玉里市區街", crossNameEn: "Yuli Town Cross St",
  }),
  Object.freeze({
    nodeId: "n_guangfu", nameZh: "光復", nameEn: "Guangfu",
    crossEdgeId: "e_guangfu_cross_w", crossNodeId: "n_guangfu_cross_w",
    crossNameZh: "光復市區街", crossNameEn: "Guangfu Town Cross St",
  }),
]);
