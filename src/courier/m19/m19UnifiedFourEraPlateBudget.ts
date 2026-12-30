// FILE: src/courier/m19/m19UnifiedFourEraPlateBudget.ts

export const M19_UNIFIED_MAX_RESIDENT_PLATES = 4;
export const M19_MAX_RESIDENT_PLATES = 2;
export const M19_TOTAL_PLATE_COUNT = 19;
export const M19_ALL_PLATES_MASK = 0x7ffff;
export const M19_CAREER_BASE_VRAM_MB = 341.2;
export const M19_CAREER_TARGET_VRAM_CAP_MB = 350.0;
export const M19_CAREER_HARD_VRAM_CAP_MB = 365.0;
export const M19_BASE_MAT_COUNT = 161;
export const M19_MAT_TARGET_CAP = 185;
export const M19_MAT_HARD_CAP = 200;

export type PlateEraTag = 'M16' | 'M17' | 'M18' | 'M19';

export const M19_ERA_CODE_M16 = 16;
export const M19_ERA_CODE_M17 = 17;
export const M19_ERA_CODE_M18 = 18;
export const M19_ERA_CODE_M19 = 19;

export const M19_M16_PLATES_MASK = 0x0001f; // bits 0..4 (5 plates)
export const M19_M17_PLATES_MASK = 0x007e0; // bits 5..10 (6 plates)
export const M19_M18_PLATES_MASK = 0x07800; // bits 11..14 (4 plates)
export const M19_M19_PLATES_MASK = 0x78000; // bits 15..18 (4 plates)

export interface FourEraPlateDescriptor {
  readonly index: number;
  readonly bit: number;
  readonly id: string;
  readonly era: PlateEraTag;
  readonly eraCode: number;
  readonly vramMb: number;
  readonly materialCount: number;
  readonly defaultPriority: number;
  readonly zoneName: string;
}

export const FOUR_ERA_PLATE_CATALOG: readonly FourEraPlateDescriptor[] = Object.freeze([
  // 5 M16 plates @ 1.75 MiB / 5 mats (bits 0..4)
  Object.freeze({ index: 0, bit: 1 << 0, id: 'm16_plate_0_night_market_arcade', era: 'M16', eraCode: M19_ERA_CODE_M16, vramMb: 1.75, materialCount: 5, defaultPriority: 2, zoneName: 'NIGHT_MARKET_ARCADE' }),
  Object.freeze({ index: 1, bit: 1 << 1, id: 'm16_plate_1_harbor_reefer_dock', era: 'M16', eraCode: M19_ERA_CODE_M16, vramMb: 1.75, materialCount: 5, defaultPriority: 2, zoneName: 'HARBOR_REEFER_DOCK' }),
  Object.freeze({ index: 2, bit: 1 << 2, id: 'm16_plate_2_science_park_gate', era: 'M16', eraCode: M19_ERA_CODE_M16, vramMb: 1.75, materialCount: 5, defaultPriority: 2, zoneName: 'SCIENCE_PARK_GATE' }),
  Object.freeze({ index: 3, bit: 1 << 3, id: 'm16_plate_3_old_street_lantern', era: 'M16', eraCode: M19_ERA_CODE_M16, vramMb: 1.75, materialCount: 5, defaultPriority: 1, zoneName: 'OLD_STREET_LANTERN' }),
  Object.freeze({ index: 4, bit: 1 << 4, id: 'm16_plate_4_expressway_service', era: 'M16', eraCode: M19_ERA_CODE_M16, vramMb: 1.75, materialCount: 5, defaultPriority: 1, zoneName: 'EXPRESSWAY_SERVICE' }),

  // 6 M17 plates @ 2.0 MiB / 6 mats (bits 5..10)
  Object.freeze({ index: 5, bit: 1 << 5, id: 'm17_plate_0_alishan_fog_bend', era: 'M17', eraCode: M19_ERA_CODE_M17, vramMb: 2.0, materialCount: 6, defaultPriority: 3, zoneName: 'ALISHAN_FOG_BEND' }),
  Object.freeze({ index: 6, bit: 1 << 6, id: 'm17_plate_1_tea_terrace_shed', era: 'M17', eraCode: M19_ERA_CODE_M17, vramMb: 2.0, materialCount: 6, defaultPriority: 3, zoneName: 'TEA_TERRACE_SHED' }),
  Object.freeze({ index: 7, bit: 1 << 7, id: 'm17_plate_2_suhua_rockfall_gallery', era: 'M17', eraCode: M19_ERA_CODE_M17, vramMb: 2.0, materialCount: 6, defaultPriority: 3, zoneName: 'SUHUA_ROCKFALL_GALLERY' }),
  Object.freeze({ index: 8, bit: 1 << 8, id: 'm17_plate_3_kaohsiung_container_apron', era: 'M17', eraCode: M19_ERA_CODE_M17, vramMb: 2.0, materialCount: 6, defaultPriority: 2, zoneName: 'KAOHSIUNG_CONTAINER_APRON' }),
  Object.freeze({ index: 9, bit: 1 << 9, id: 'm17_plate_4_taichung_wholesale_bay', era: 'M17', eraCode: M19_ERA_CODE_M17, vramMb: 2.0, materialCount: 6, defaultPriority: 2, zoneName: 'TAICHUNG_WHOLESALE_BAY' }),
  Object.freeze({ index: 10, bit: 1 << 10, id: 'm17_plate_5_tainan_temple_plaza', era: 'M17', eraCode: M19_ERA_CODE_M17, vramMb: 2.0, materialCount: 6, defaultPriority: 2, zoneName: 'TAINAN_TEMPLE_PLAZA' }),

  // 4 M18 plates @ 2.125 MiB / 6 mats (bits 11..14)
  Object.freeze({ index: 11, bit: 1 << 11, id: 'm18_plate_0_pingtung_cold_dock', era: 'M18', eraCode: M19_ERA_CODE_M18, vramMb: 2.125, materialCount: 6, defaultPriority: 3, zoneName: 'PINGTUNG_COLD_DOCK' }),
  Object.freeze({ index: 12, bit: 1 << 12, id: 'm18_plate_1_south_link_viaduct', era: 'M18', eraCode: M19_ERA_CODE_M18, vramMb: 2.125, materialCount: 6, defaultPriority: 3, zoneName: 'SOUTH_LINK_VIADUCT' }),
  Object.freeze({ index: 13, bit: 1 << 13, id: 'm18_plate_2_kenting_crosswind_strip', era: 'M18', eraCode: M19_ERA_CODE_M18, vramMb: 2.125, materialCount: 6, defaultPriority: 3, zoneName: 'KENTING_CROSSWIND_STRIP' }),
  Object.freeze({ index: 14, bit: 1 << 14, id: 'm18_plate_3_donggang_fish_auction', era: 'M18', eraCode: M19_ERA_CODE_M18, vramMb: 2.125, materialCount: 6, defaultPriority: 3, zoneName: 'DONGGANG_FISH_AUCTION' }),

  // 4 M19 plates @ 2.125 MiB / 5 mats (bits 15..18)
  Object.freeze({ index: 15, bit: 1 << 15, id: 'm19_plate_0_daylily_ridge_switchback', era: 'M19', eraCode: M19_ERA_CODE_M19, vramMb: 2.125, materialCount: 5, defaultPriority: 4, zoneName: 'DAYLILY_RIDGE_SWITCHBACK' }),
  Object.freeze({ index: 16, bit: 1 << 16, id: 'm19_plate_1_agri_coop_coldchain', era: 'M19', eraCode: M19_ERA_CODE_M19, vramMb: 2.125, materialCount: 5, defaultPriority: 4, zoneName: 'AGRI_COOP_COLDCHAIN' }),
  Object.freeze({ index: 17, bit: 1 << 17, id: 'm19_plate_2_morning_market_alley', era: 'M19', eraCode: M19_ERA_CODE_M19, vramMb: 2.125, materialCount: 5, defaultPriority: 4, zoneName: 'MORNING_MARKET_ALLEY' }),
  Object.freeze({ index: 18, bit: 1 << 18, id: 'm19_plate_3_county193_orchard_lane', era: 'M19', eraCode: M19_ERA_CODE_M19, vramMb: 2.125, materialCount: 5, defaultPriority: 4, zoneName: 'COUNTY193_ORCHARD_LANE' }),
]);

export interface FourEraResidencyLedger {
  readonly plateCount: number;
  readonly lastUsedFrame: Int32Array;
  readonly priority: Uint8Array;
  readonly vramMbByPlate: Float32Array;
  readonly matCountByPlate: Uint8Array;
  readonly eraCodeByPlate: Uint8Array;
  readonly evictHistory: Uint8Array;
  evictHistoryLen: number;

  residentMask: number;
  residentPlates: number;
  m19ResidentPlates: number;
  vramMb: number;
  totalMaterials: number;
  totalEvictions: number;
  totalLoads: number;
  lastFrameIdx: number;
}

export interface FourEraHeadroomAudit {
  readonly residentPlates: number;
  readonly m19ResidentPlates: number;
  readonly vramMb: number;
  readonly targetVramHeadroomMb: number;
  readonly hardVramHeadroomMb: number;
  readonly totalMaterials: number;
  readonly targetMatHeadroom: number;
  readonly hardMatHeadroom: number;
  readonly withinTargetCaps: boolean;
  readonly withinHardCaps: boolean;
}

function roundVram(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function createFourEraResidencyLedger(): FourEraResidencyLedger {
  const lastUsedFrame = new Int32Array(M19_TOTAL_PLATE_COUNT);
  const priority = new Uint8Array(M19_TOTAL_PLATE_COUNT);
  const vramMbByPlate = new Float32Array(M19_TOTAL_PLATE_COUNT);
  const matCountByPlate = new Uint8Array(M19_TOTAL_PLATE_COUNT);
  const eraCodeByPlate = new Uint8Array(M19_TOTAL_PLATE_COUNT);
  const evictHistory = new Uint8Array(M19_TOTAL_PLATE_COUNT);

  for (let i = 0; i < M19_TOTAL_PLATE_COUNT; i++) {
    const desc = FOUR_ERA_PLATE_CATALOG[i];
    lastUsedFrame[i] = -1;
    priority[i] = desc.defaultPriority;
    vramMbByPlate[i] = desc.vramMb;
    matCountByPlate[i] = desc.materialCount;
    eraCodeByPlate[i] = desc.eraCode;
  }

  return {
    plateCount: M19_TOTAL_PLATE_COUNT,
    lastUsedFrame,
    priority,
    vramMbByPlate,
    matCountByPlate,
    eraCodeByPlate,
    evictHistory,
    evictHistoryLen: 0,
    residentMask: 0,
    residentPlates: 0,
    m19ResidentPlates: 0,
    vramMb: M19_CAREER_BASE_VRAM_MB,
    totalMaterials: M19_BASE_MAT_COUNT,
    totalEvictions: 0,
    totalLoads: 0,
    lastFrameIdx: -1,
  };
}

export function computeFourEraVramMb(residentMask: number): number {
  const masked = (residentMask >>> 0) & M19_ALL_PLATES_MASK;
  let total = M19_CAREER_BASE_VRAM_MB;
  for (let i = 0; i < M19_TOTAL_PLATE_COUNT; i++) {
    if ((masked & (1 << i)) !== 0) {
      total += FOUR_ERA_PLATE_CATALOG[i].vramMb;
    }
  }
  return roundVram(total);
}

function recomputeLedgerTotals(ledger: FourEraResidencyLedger): void {
  let count = 0;
  let m19Count = 0;
  let vram = M19_CAREER_BASE_VRAM_MB;
  let mats = M19_BASE_MAT_COUNT;
  const mask = ledger.residentMask;

  for (let i = 0; i < M19_TOTAL_PLATE_COUNT; i++) {
    if ((mask & (1 << i)) !== 0) {
      count += 1;
      if (ledger.eraCodeByPlate[i] === M19_ERA_CODE_M19) {
        m19Count += 1;
      }
      vram += ledger.vramMbByPlate[i];
      mats += ledger.matCountByPlate[i];
    }
  }

  ledger.residentPlates = count;
  ledger.m19ResidentPlates = m19Count;
  ledger.vramMb = roundVram(vram);
  ledger.totalMaterials = mats;
}

function pickEvictionVictim(
  ledger: FourEraResidencyLedger,
  activeZoneMask: number,
  onlyM19: boolean,
): number {
  let victim = -1;
  let victimActive = 2;
  let victimPrio = 256;
  let victimFrame = 0x7fffffff;

  const mask = ledger.residentMask;
  for (let i = 0; i < M19_TOTAL_PLATE_COUNT; i++) {
    const bit = 1 << i;
    if ((mask & bit) === 0) {
      continue;
    }
    if (onlyM19 && ledger.eraCodeByPlate[i] !== M19_ERA_CODE_M19) {
      continue;
    }

    const isActive = (activeZoneMask & bit) !== 0 ? 1 : 0;
    const prio = ledger.priority[i];
    const frame = ledger.lastUsedFrame[i];

    // Eviction order: non-active zone -> lowest priority -> oldest lastUsedFrame -> lowest plate index
    if (
      victim === -1 ||
      isActive < victimActive ||
      (isActive === victimActive && prio < victimPrio) ||
      (isActive === victimActive && prio === victimPrio && frame < victimFrame)
    ) {
      victim = i;
      victimActive = isActive;
      victimPrio = prio;
      victimFrame = frame;
    }
  }

  return victim;
}

export function reconcileFourEraZoneResidency(
  ledger: FourEraResidencyLedger,
  activeZoneMask: number,
  frameIdx: number,
): number {
  const safeMask = (activeZoneMask >>> 0) & M19_ALL_PLATES_MASK;
  const safeFrame = Number.isFinite(frameIdx) ? frameIdx | 0 : ledger.lastFrameIdx + 1;
  ledger.lastFrameIdx = safeFrame;
  ledger.evictHistoryLen = 0;

  // 1. Touch and admit requested active-zone plates
  for (let i = 0; i < M19_TOTAL_PLATE_COUNT; i++) {
    const bit = 1 << i;
    if ((safeMask & bit) !== 0) {
      if ((ledger.residentMask & bit) === 0) {
        ledger.residentMask |= bit;
        ledger.totalLoads += 1;
      }
      ledger.lastUsedFrame[i] = safeFrame;
    }
  }

  recomputeLedgerTotals(ledger);

  let evictedThisStep = 0;

  // 2. Enforce M19-specific residency cap (<= 2 M19 plates)
  while (ledger.m19ResidentPlates > M19_MAX_RESIDENT_PLATES) {
    const victim = pickEvictionVictim(ledger, safeMask, true);
    if (victim === -1) {
      break;
    }
    ledger.residentMask &= ~(1 << victim);
    if (ledger.evictHistoryLen < M19_TOTAL_PLATE_COUNT) {
      ledger.evictHistory[ledger.evictHistoryLen] = victim;
      ledger.evictHistoryLen += 1;
    }
    evictedThisStep += 1;
    ledger.totalEvictions += 1;
    recomputeLedgerTotals(ledger);
  }

  // 3. Enforce unified residency (<= 4), VRAM target (<= 350.0 MB), and material target (<= 185)
  while (
    ledger.residentPlates > M19_UNIFIED_MAX_RESIDENT_PLATES ||
    ledger.vramMb > M19_CAREER_TARGET_VRAM_CAP_MB ||
    ledger.totalMaterials > M19_MAT_TARGET_CAP
  ) {
    const victim = pickEvictionVictim(ledger, safeMask, false);
    if (victim === -1) {
      break;
    }
    ledger.residentMask &= ~(1 << victim);
    if (ledger.evictHistoryLen < M19_TOTAL_PLATE_COUNT) {
      ledger.evictHistory[ledger.evictHistoryLen] = victim;
      ledger.evictHistoryLen += 1;
    }
    evictedThisStep += 1;
    ledger.totalEvictions += 1;
    recomputeLedgerTotals(ledger);
  }

  return evictedThisStep;
}

export function auditFourEraHeadroom(ledger: FourEraResidencyLedger): FourEraHeadroomAudit {
  const vramMb = computeFourEraVramMb(ledger.residentMask);
  const targetVramHeadroomMb = roundVram(M19_CAREER_TARGET_VRAM_CAP_MB - vramMb);
  const hardVramHeadroomMb = roundVram(M19_CAREER_HARD_VRAM_CAP_MB - vramMb);
  const targetMatHeadroom = M19_MAT_TARGET_CAP - ledger.totalMaterials;
  const hardMatHeadroom = M19_MAT_HARD_CAP - ledger.totalMaterials;

  const withinTargetCaps =
    ledger.residentPlates <= M19_UNIFIED_MAX_RESIDENT_PLATES &&
    ledger.m19ResidentPlates <= M19_MAX_RESIDENT_PLATES &&
    vramMb <= M19_CAREER_TARGET_VRAM_CAP_MB &&
    ledger.totalMaterials <= M19_MAT_TARGET_CAP;

  const withinHardCaps =
    ledger.residentPlates <= M19_UNIFIED_MAX_RESIDENT_PLATES &&
    ledger.m19ResidentPlates <= M19_MAX_RESIDENT_PLATES &&
    vramMb <= M19_CAREER_HARD_VRAM_CAP_MB &&
    ledger.totalMaterials <= M19_MAT_HARD_CAP;

  return {
    residentPlates: ledger.residentPlates,
    m19ResidentPlates: ledger.m19ResidentPlates,
    vramMb,
    targetVramHeadroomMb,
    hardVramHeadroomMb,
    totalMaterials: ledger.totalMaterials,
    targetMatHeadroom,
    hardMatHeadroom,
    withinTargetCaps,
    withinHardCaps,
  };
}
