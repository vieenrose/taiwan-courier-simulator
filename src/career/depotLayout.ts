/**
 * Phase 8: Four genuinely distinct East Taiwan depot footprints (one per
 * archetype, with sub-variants for the paired depots) plus true 90°
 * perpendicular reverse loading-dock bays derived from each dock face.
 *
 * Local coordinates are expressed in depot-local metres:
 *   f = along highway tangent (maps to `dep.tangent`)
 *   o = outward from highway into the yard (maps to `dep.outward`)
 * The highway centreline sits at o ≈ -23.5 m (shoulder edge ≈ -16 m).
 */

export type DepotArchetype = "port_containers" | "port_fishing" | "agri" | "industrial" | "logistics";
export type DockAxis = "f" | "o";

export interface DepotPadRect { f0: number; f1: number; o0: number; o1: number; }

export interface DepotLayoutSpec {
  readonly id: string;
  readonly archetype: DepotArchetype;
  readonly legacyArchetype: "port" | "agri" | "industrial" | "logistics";
  readonly padRects: readonly DepotPadRect[];
  readonly basin?: DepotPadRect;
  readonly gate: { readonly f: number; readonly halfWidth: number };
  readonly warehouse: {
    readonly f: number; readonly o: number;
    readonly wF: number; readonly wO: number;
    readonly height: number;
    readonly style: "containerCfs" | "fishHall" | "siloCoop" | "sugarMill" | "crossDock";
  };
  /** Loading dock face: open recessed doors + dock levelers + rubber bumpers. */
  readonly dockFace: {
    readonly axis: DockAxis;
    /** +1 = face normal along +f / +o, -1 = along -f / -o */
    readonly dir: 1 | -1;
    readonly pos: number;
    readonly spanMin: number;
    readonly spanMax: number;
    readonly doors: readonly number[];
    readonly doorW: number;
    readonly doorH: number;
  };
  readonly bays: {
    readonly pickup: { readonly f: number; readonly o: number; readonly yawOff: number };
    readonly easy: { readonly f: number; readonly o: number; readonly yawOff: number };
    readonly skilled: { readonly f: number; readonly o: number; readonly yawOff: number };
  };
  readonly garageLot?: { readonly f: number; readonly o: number; readonly yawOff: number };
  readonly staticBoxTrucks?: readonly { readonly f: number; readonly o: number; readonly yawOff: number; readonly tint: string; readonly stripe: string }[];
  readonly containerSlots?: readonly { readonly f: number; readonly o: number; readonly ly: number; readonly yawOff: number; readonly tint: string }[];
  readonly mooredBoats?: readonly { readonly f: number; readonly o: number; readonly yawOff: number; readonly len: number; readonly kind: "trawler" | "barge" }[];
  readonly paddyFields?: boolean;
}

const HALF_PI = Math.PI / 2;

/** Trailer rear face is 6.375 m behind the trailer centre; bay centre sits 6.375 m in front of dock face. */
export const TRAILER_REAR_OFFSET_M = 6.62;

function bayForDock(
  dock: DepotLayoutSpec["dockFace"],
  doorPos: number,
): { f: number; o: number; yawOff: number } {
  const d = TRAILER_REAR_OFFSET_M;
  if (dock.axis === "f") {
    // Wall faces +f (dir +1): trailer forward = +f (yawOff 0), rear at pos => center = pos + d
    // Wall faces -f (dir -1): trailer forward = -f (yawOff PI), rear at pos => center = pos - d
    return { f: dock.pos + dock.dir * d, o: doorPos, yawOff: dock.dir === 1 ? 0 : Math.PI };
  }
  // axis === "o": wall faces -o (dir -1): trailer forward = -o (yawOff -PI/2), center = pos - d
  return {
    f: doorPos,
    o: dock.pos + dock.dir * d,
    yawOff: dock.dir === -1 ? -HALF_PI : HALF_PI,
  };
}

const SPECS: Record<string, DepotLayoutSpec> = {
  // =====================================================================
  // (A1) 花蓮港 — Commercial container port: L-shaped quay + jetty + basin
  // =====================================================================
  hualien: {
    id: "hualien",
    archetype: "port_containers",
    legacyArchetype: "port",
    padRects: [
      { f0: -30, f1: 30, o0: -10.5, o1: 22 },
      { f0: 23, f1: 31, o0: 22, o1: 46 }, // L-shaped jetty pier arm
      { f0: -55, f1: -29, o0: -10.5, o1: 16 }, // Phase 11: 1:1 heavy-truck 3-bay garage apron
    ],
    basin: { f0: -46, f1: 58, o0: 22, o1: 96 },
    gate: { f: 19, halfWidth: 7.5 },
    warehouse: { f: -11, o: 9, wF: 14, wO: 14, height: 7.4, style: "containerCfs" },
    dockFace: { axis: "f", dir: 1, pos: -4.0, spanMin: 3.5, spanMax: 15, doors: [6.8, 11.6], doorW: 4.3, doorH: 4.4 },
    bays: {
      pickup: { f: -20, o: -4, yawOff: 0 },
      easy: { f: 17, o: -2, yawOff: 0 },
      skilled: bayForDock({ axis: "f", dir: 1, pos: -4.0, spanMin: 3.5, spanMax: 15, doors: [6.8, 11.6], doorW: 4.3, doorH: 4.4 }, 6.8),
    },
    garageLot: { f: -42.5, o: 5.5, yawOff: 0 },
    containerSlots: [
      { f: -25, o: 16, ly: 0, yawOff: HALF_PI, tint: "#24606f" },
      { f: -25, o: 19.2, ly: 0, yawOff: HALF_PI, tint: "#8a4634" },
      { f: -21, o: 16, ly: 0, yawOff: HALF_PI, tint: "#3b6b50" },
      { f: -21, o: 16, ly: 2.62, yawOff: HALF_PI, tint: "#9c7a3a" },
      { f: 20, o: 17, ly: 0, yawOff: 0, tint: "#2b5d8a" },
      { f: 20, o: 17, ly: 2.62, yawOff: 0, tint: "#7a3b34" },
      { f: 25, o: 15.5, ly: 0, yawOff: HALF_PI, tint: "#4c6b74" },
    ],
    mooredBoats: [
      { f: 8, o: 32, yawOff: HALF_PI, len: 22, kind: "barge" },
      { f: 34, o: 34, yawOff: HALF_PI, len: 14, kind: "trawler" },
    ],
  },

  // =====================================================================
  // (A2) 成功漁港 — Taiwanese fishing harbor: opposite L pier, trawlers,
  //      ice-house chutes, fish crates & boat-shaped fisheries hall
  // =====================================================================
  chenggong: {
    id: "chenggong",
    archetype: "port_fishing",
    legacyArchetype: "port",
    padRects: [
      { f0: -28, f1: 28, o0: -10.5, o1: 21 },
      { f0: -27, f1: -18, o0: 21, o1: 42 }, // L-shaped fishing pier on south flank
    ],
    basin: { f0: -42, f1: 50, o0: 21, o1: 92 },
    gate: { f: -18, halfWidth: 6.5 },
    warehouse: { f: 16, o: 10, wF: 14, wO: 12, height: 6.8, style: "fishHall" },
    dockFace: { axis: "f", dir: -1, pos: 9.0, spanMin: 5.0, spanMax: 15.0, doors: [6.6, 11.8], doorW: 4.2, doorH: 4.2 },
    bays: {
      pickup: { f: -16, o: -4, yawOff: 0 },
      easy: { f: -12, o: 4, yawOff: 0 },
      skilled: bayForDock({ axis: "f", dir: -1, pos: 9.0, spanMin: 5.0, spanMax: 15.0, doors: [6.6, 11.8], doorW: 4.2, doorH: 4.2 }, 6.6),
    },
    mooredBoats: [
      { f: -12, o: 30, yawOff: HALF_PI, len: 10.5, kind: "trawler" },
      { f: 2, o: 28, yawOff: HALF_PI, len: 12.0, kind: "trawler" },
      { f: 16, o: 31, yawOff: HALF_PI, len: 9.5, kind: "trawler" },
      { f: -22, o: 36, yawOff: 0, len: 8.0, kind: "trawler" },
    ],
  },

  // =====================================================================
  // (B1) 池上 — Rift Valley rice co-op: drive-through grain shed + silos
  // =====================================================================
  chishang: {
    id: "chishang",
    archetype: "agri",
    legacyArchetype: "agri",
    padRects: [{ f0: -30, f1: 30, o0: -10.5, o1: 21 }],
    gate: { f: 18, halfWidth: 6.5 },
    warehouse: { f: 22, o: 12, wF: 14, wO: 14, height: 6.6, style: "siloCoop" },
    dockFace: { axis: "f", dir: -1, pos: 15.0, spanMin: 6.0, spanMax: 18.5, doors: [8.0, 13.4], doorW: 4.5, doorH: 4.3 },
    bays: {
      pickup: { f: -22, o: -4, yawOff: 0 },
      easy: { f: 0, o: 0, yawOff: 0 },
      skilled: bayForDock({ axis: "f", dir: -1, pos: 15.0, spanMin: 6.0, spanMax: 18.5, doors: [8.0, 13.4], doorW: 4.5, doorH: 4.3 }, 8.0),
    },
    paddyFields: true,
  },

  // =====================================================================
  // (B2) 鳳林 — Farmers' co-op: mirrored silo yard + open rice shed
  // =====================================================================
  fenglin: {
    id: "fenglin",
    archetype: "agri",
    legacyArchetype: "agri",
    padRects: [{ f0: -30, f1: 30, o0: -10.5, o1: 21 }],
    gate: { f: -8, halfWidth: 6.5 },
    warehouse: { f: -22, o: 10, wF: 14, wO: 12, height: 6.4, style: "siloCoop" },
    dockFace: { axis: "f", dir: 1, pos: -15.0, spanMin: 4.5, spanMax: 15.5, doors: [7.2, 12.4], doorW: 4.4, doorH: 4.2 },
    bays: {
      pickup: { f: 16, o: -4, yawOff: 0 },
      easy: { f: 2, o: 0, yawOff: 0 },
      skilled: bayForDock({ axis: "f", dir: 1, pos: -15.0, spanMin: 4.5, spanMax: 15.5, doors: [7.2, 12.4], doorW: 4.4, doorH: 4.2 }, 7.2),
    },
    paddyFields: true,
  },

  // =====================================================================
  // (C1) 光復 — Sugar refinery: brick mill along east flank, recessed L court
  // =====================================================================
  guangfu: {
    id: "guangfu",
    archetype: "industrial",
    legacyArchetype: "industrial",
    padRects: [{ f0: -30, f1: 30, o0: -10.5, o1: 21 }],
    gate: { f: -22, halfWidth: 7 },
    warehouse: { f: 8, o: 15, wF: 24, wO: 12, height: 8.0, style: "sugarMill" },
    dockFace: { axis: "o", dir: -1, pos: 9.0, spanMin: -3.5, spanMax: 19.5, doors: [3.5, 13.0], doorW: 4.4, doorH: 4.5 },
    bays: {
      pickup: { f: -22, o: -4, yawOff: 0 },
      easy: { f: -12, o: -2, yawOff: 0 },
      skilled: bayForDock({ axis: "o", dir: -1, pos: 9.0, spanMin: -3.5, spanMax: 19.5, doors: [3.5, 13.0], doorW: 4.4, doorH: 4.5 }, 13.0),
    },
  },

  // =====================================================================
  // (C2) 玉里 — Sugar refinery: west mill wing, boiler court + garage lot
  // =====================================================================
  yuli: {
    id: "yuli",
    archetype: "industrial",
    legacyArchetype: "industrial",
    padRects: [
      { f0: -30, f1: 30, o0: -10.5, o1: 21 },
      { f0: 24, f1: 47, o0: -10.5, o1: 16 }, // Phase 11: 1:1 heavy-truck 3-bay garage apron
    ],
    gate: { f: 18, halfWidth: 7 },
    warehouse: { f: -19, o: 9, wF: 18, wO: 12, height: 7.6, style: "sugarMill" },
    dockFace: { axis: "f", dir: 1, pos: -10.0, spanMin: 3.0, spanMax: 15.0, doors: [6.8, 12.2], doorW: 4.5, doorH: 4.4 },
    bays: {
      pickup: { f: 18, o: -4, yawOff: 0 },
      easy: { f: 8, o: -2, yawOff: 0 },
      skilled: bayForDock({ axis: "f", dir: 1, pos: -10.0, spanMin: 3.0, spanMax: 15.0, doors: [6.8, 12.2], doorW: 4.5, doorH: 4.4 }, 6.8),
    },
    garageLot: { f: 35.5, o: 5.5, yawOff: 0 },
  },

  // =====================================================================
  // (D1) 豐濱 — Coastal logistics hub: 4-bay cross-dock + parked box trucks
  // =====================================================================
  fengbin: {
    id: "fengbin",
    archetype: "logistics",
    legacyArchetype: "logistics",
    padRects: [{ f0: -30, f1: 30, o0: -10.5, o1: 21 }],
    gate: { f: 16, halfWidth: 7 },
    warehouse: { f: 0, o: 14, wF: 32, wO: 12, height: 7.6, style: "crossDock" },
    dockFace: { axis: "o", dir: -1, pos: 8.0, spanMin: -14.5, spanMax: 14.5, doors: [-12.0, -4.0, 4.0, 12.0], doorW: 4.2, doorH: 4.3 },
    bays: {
      pickup: { f: -20, o: -4, yawOff: 0 },
      easy: { f: 20, o: -2, yawOff: 0 },
      skilled: bayForDock({ axis: "o", dir: -1, pos: 8.0, spanMin: -14.5, spanMax: 14.5, doors: [-12.0, -4.0, 4.0, 12.0], doorW: 4.2, doorH: 4.3 }, 4.0),
    },
    staticBoxTrucks: [
      { f: -24, o: 12, yawOff: HALF_PI, tint: "#e8ecef", stripe: "#1c5b9c" },
      { f: 24, o: 12, yawOff: HALF_PI, tint: "#eef0ea", stripe: "#2e7d55" },
    ],
  },

  // =====================================================================
  // (D2) 富岡・臺東 — Urban cross-dock courtyard, multiple bays + trucks
  // =====================================================================
  taitung: {
    id: "taitung",
    archetype: "logistics",
    legacyArchetype: "logistics",
    padRects: [
      { f0: -30, f1: 30, o0: -10.5, o1: 21 },
      { f0: -47, f1: -24, o0: -10.5, o1: 16 }, // Phase 11: 1:1 heavy-truck 3-bay garage apron
    ],
    gate: { f: -18, halfWidth: 7 },
    warehouse: { f: 16, o: 10, wF: 24, wO: 12, height: 7.4, style: "crossDock" },
    dockFace: { axis: "f", dir: -1, pos: 4.0, spanMin: 5.5, spanMax: 15.0, doors: [6.8, 12.4], doorW: 4.3, doorH: 4.3 },
    bays: {
      pickup: { f: -16, o: -4, yawOff: 0 },
      easy: { f: 4, o: -3, yawOff: 0 },
      skilled: bayForDock({ axis: "f", dir: -1, pos: 4.0, spanMin: 5.5, spanMax: 15.0, doors: [6.8, 12.4], doorW: 4.3, doorH: 4.3 }, 6.8),
    },
    garageLot: { f: -35.5, o: 5.5, yawOff: 0 },
    staticBoxTrucks: [
      { f: 16, o: -4, yawOff: HALF_PI, tint: "#e9edf0", stripe: "#1c5b9c" },
      { f: 24, o: -4, yawOff: HALF_PI, tint: "#f0f1ec", stripe: "#2e7d55" },
    ],
  },
};

export function getDepotLayoutSpec(id: string): DepotLayoutSpec {
  return SPECS[id] ?? SPECS.hualien;
}

export function getAllDepotLayoutSpecs(): readonly DepotLayoutSpec[] {
  return Object.values(SPECS);
}

/** Positions of stacked cargo containers spawned as thin instances (local depot coords). */
export function getDepotContainerSlots(id: string): readonly { f: number; o: number; ly: number; yawOff: number; tint: string }[] {
  return SPECS[id]?.containerSlots ?? [];
}
