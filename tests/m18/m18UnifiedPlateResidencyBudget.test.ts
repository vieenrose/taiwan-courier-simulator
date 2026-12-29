// FILE: tests/m18/m18UnifiedPlateResidencyBudget.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALL_PLATES_MASK,
  ERA_M16,
  ERA_M17,
  ERA_M18,
  M16_PLATE_COUNT,
  M17_PLATE_COUNT,
  M18_CAREER_BASE_VRAM_MB,
  M18_CAREER_HARD_VRAM_CAP_MB,
  M18_CAREER_TARGET_VRAM_CAP_MB,
  M18_MAT_HARD_CAP,
  M18_MAT_TARGET_CAP,
  M18_MAX_RESIDENT_PLATES,
  M18_PLATE_COUNT,
  TOTAL_PLATE_COUNT,
  UNIFIED_MAX_RESIDENT_PLATES,
  auditMaterialHeadroom,
  computeUnifiedVramMb,
  countEraResidentPlates,
  countResidentPlates,
  createResidencyLedger,
  isPlateResident,
  reconcileZoneResidency,
} from '../../src/courier/m18/m18UnifiedPlateResidencyBudget.ts';

function maskOf(...indices: number[]): number {
  let m = 0;
  for (const idx of indices) {
    m |= 1 << idx;
  }
  return m;
}

test('1. exported budget constants match WP18.1 unified residency specification', () => {
  assert.equal(UNIFIED_MAX_RESIDENT_PLATES, 4);
  assert.equal(M18_MAX_RESIDENT_PLATES, 2);
  assert.equal(M18_CAREER_BASE_VRAM_MB, 341.2);
  assert.equal(M18_CAREER_TARGET_VRAM_CAP_MB, 350.0);
  assert.equal(M18_CAREER_HARD_VRAM_CAP_MB, 365.0);
  assert.equal(M18_MAT_TARGET_CAP, 185);
  assert.equal(M18_MAT_HARD_CAP, 200);
  assert.equal(M16_PLATE_COUNT + M17_PLATE_COUNT + M18_PLATE_COUNT, TOTAL_PLATE_COUNT);
  assert.equal(TOTAL_PLATE_COUNT, 15);
});

test('2. createResidencyLedger allocates typed arrays for 15 plates with clean initial state', () => {
  const ledger = createResidencyLedger();
  assert.ok(ledger.activeMask instanceof Uint32Array);
  assert.ok(ledger.plateVramMb instanceof Float32Array);
  assert.ok(ledger.lastUsedFrame instanceof Int32Array);
  assert.equal(ledger.activeMask.length, 1);
  assert.equal(ledger.plateVramMb.length, 15);
  assert.equal(ledger.lastUsedFrame.length, 15);
  assert.equal(countResidentPlates(ledger), 0);
  assert.equal(computeUnifiedVramMb(ledger), M18_CAREER_BASE_VRAM_MB);
});

test('3. single-zone admission marks plates resident and records frame timestamps', () => {
  const ledger = createResidencyLedger();
  const count = reconcileZoneResidency(ledger, maskOf(0, 5, 11), 10);

  assert.equal(count, 3);
  assert.equal(isPlateResident(ledger, 0), true);
  assert.equal(isPlateResident(ledger, 5), true);
  assert.equal(isPlateResident(ledger, 11), true);
  assert.equal(ledger.lastUsedFrame[0], 10);
  assert.equal(ledger.lastUsedFrame[5], 10);
  assert.equal(ledger.lastUsedFrame[11], 10);
  assert.equal(ledger.lastUsedFrame[1], -1);
});

test('4. enforces <= 4 total resident plates when requesting 6 plates simultaneously', () => {
  const ledger = createResidencyLedger();
  const count = reconcileZoneResidency(ledger, maskOf(0, 1, 2, 5, 6, 7), 1);

  assert.equal(count, UNIFIED_MAX_RESIDENT_PLATES);
  assert.equal(countResidentPlates(ledger), 4);
  assert.ok(computeUnifiedVramMb(ledger) <= M18_CAREER_TARGET_VRAM_CAP_MB);
});

test('5. enforces <= 2 M18 resident plates when all 4 M18 plates are requested', () => {
  const ledger = createResidencyLedger();
  const count = reconcileZoneResidency(ledger, maskOf(11, 12, 13, 14), 5);

  assert.equal(count, M18_MAX_RESIDENT_PLATES);
  assert.equal(countEraResidentPlates(ledger, ERA_M18), 2);
  // Plates 13 and 14 have higher priority (5) than 11 and 12 (4)
  assert.equal(isPlateResident(ledger, 13), true);
  assert.equal(isPlateResident(ledger, 14), true);
  assert.equal(isPlateResident(ledger, 11), false);
  assert.equal(isPlateResident(ledger, 12), false);
});

test('6. eviction order #1: non-active zone plates are evicted before active zone plates', () => {
  const ledger = createResidencyLedger({
    platePriority: [1, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  });

  // Load 4 plates: plate 0 (lowest priority 1) + plates 1, 2, 3 (priority 5)
  reconcileZoneResidency(ledger, maskOf(0, 1, 2, 3), 10);
  assert.equal(countResidentPlates(ledger), 4);

  // Next zone keeps plate 0 active and requests plate 5 (plates 1, 2, 3 are non-active)
  reconcileZoneResidency(ledger, maskOf(0, 5), 20);
  assert.equal(countResidentPlates(ledger), 4);
  assert.equal(isPlateResident(ledger, 0), true); // Active low-priority plate retained
  assert.equal(isPlateResident(ledger, 5), true); // Newly requested plate admitted
  assert.equal(isPlateResident(ledger, 1), false); // Non-active plate evicted first
});

test('7. eviction order #2: among non-active plates, lowest priority is evicted before higher priority', () => {
  const ledger = createResidencyLedger({
    platePriority: [3, 1, 4, 2, 1, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  });

  // Load plates 0 (prio 3) and 2 (prio 4) at frame 5, then plates 1 (prio 1) and 3 (prio 2) at frame 10
  reconcileZoneResidency(ledger, maskOf(0, 2), 5);
  reconcileZoneResidency(ledger, maskOf(1, 3), 10);
  assert.equal(countResidentPlates(ledger), 4);

  // Request plate 5; all 4 existing plates are non-active. Plate 1 has lowest priority (1) despite newer frame.
  reconcileZoneResidency(ledger, maskOf(5), 20);
  assert.equal(isPlateResident(ledger, 1), false);
  assert.equal(isPlateResident(ledger, 0), true);
  assert.equal(isPlateResident(ledger, 2), true);
  assert.equal(isPlateResident(ledger, 3), true);
  assert.equal(isPlateResident(ledger, 5), true);
});

test('8. eviction order #3: among equal-priority non-active plates, LRU (oldest frame) is evicted first', () => {
  const ledger = createResidencyLedger({
    platePriority: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  });

  reconcileZoneResidency(ledger, maskOf(0), 10);
  reconcileZoneResidency(ledger, maskOf(1), 20);
  reconcileZoneResidency(ledger, maskOf(2), 30);
  reconcileZoneResidency(ledger, maskOf(3), 40);
  assert.equal(countResidentPlates(ledger), 4);

  // Request plate 5; plate 0 is oldest (frame 10)
  reconcileZoneResidency(ledger, maskOf(5), 50);
  assert.equal(isPlateResident(ledger, 0), false);
  assert.equal(isPlateResident(ledger, 1), true);
  assert.equal(isPlateResident(ledger, 2), true);
  assert.equal(isPlateResident(ledger, 3), true);
  assert.equal(isPlateResident(ledger, 5), true);
});

test('9. eviction order #4: deterministic tie-breaker evicts lowest plate index when active, priority, and frame match', () => {
  const ledger = createResidencyLedger({
    platePriority: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  });

  reconcileZoneResidency(ledger, maskOf(2, 3, 4, 5), 100);
  assert.equal(countResidentPlates(ledger), 4);

  // Request plate 6; all 4 resident plates are non-active, prio 2, frame 100 -> lowest index (2) evicted
  reconcileZoneResidency(ledger, maskOf(6), 101);
  assert.equal(isPlateResident(ledger, 2), false);
  assert.equal(isPlateResident(ledger, 3), true);
  assert.equal(isPlateResident(ledger, 4), true);
  assert.equal(isPlateResident(ledger, 5), true);
  assert.equal(isPlateResident(ledger, 6), true);
});

test('10. touching a resident plate in a subsequent frame refreshes its LRU timestamp', () => {
  const ledger = createResidencyLedger({
    platePriority: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  });

  reconcileZoneResidency(ledger, maskOf(0), 10);
  reconcileZoneResidency(ledger, maskOf(1), 20);
  reconcileZoneResidency(ledger, maskOf(2), 30);
  reconcileZoneResidency(ledger, maskOf(3), 40);

  // Refresh plate 0 at frame 45 so plate 1 becomes the LRU victim
  reconcileZoneResidency(ledger, maskOf(0), 45);
  assert.equal(ledger.lastUsedFrame[0], 45);

  reconcileZoneResidency(ledger, maskOf(5), 50);
  assert.equal(isPlateResident(ledger, 0), true);
  assert.equal(isPlateResident(ledger, 1), false);
});

test('11. computeUnifiedVramMb stays <= 350.0 MB for worst-case default mixed-era occupancy (2 M18 + 2 M17)', () => {
  const ledger = createResidencyLedger();
  reconcileZoneResidency(ledger, maskOf(9, 10, 13, 14), 1);

  assert.equal(countResidentPlates(ledger), 4);
  assert.equal(countEraResidentPlates(ledger, ERA_M17), 2);
  assert.equal(countEraResidentPlates(ledger, ERA_M18), 2);

  const vram = computeUnifiedVramMb(ledger);
  assert.equal(vram, 349.45);
  assert.ok(vram <= M18_CAREER_TARGET_VRAM_CAP_MB);
});

test('12. heavy-plate VRAM enforcement evicts extra plates so projectedCareerVramMb <= 350.0 MB strictly holds', () => {
  // 3.5 MiB per plate -> only 2 plates (7.0 MiB) fit inside 8.8 MiB headroom (341.2 + 7.0 = 348.2 <= 350.0)
  const heavyVram = new Float32Array(TOTAL_PLATE_COUNT).fill(3.5);
  const ledger = createResidencyLedger({ plateVramMb: heavyVram });

  const count = reconcileZoneResidency(ledger, maskOf(0, 1, 5, 6), 10);
  assert.equal(count, 2);
  assert.equal(computeUnifiedVramMb(ledger), 348.2);
  assert.ok(computeUnifiedVramMb(ledger) <= M18_CAREER_TARGET_VRAM_CAP_MB);
});

test('13. oversized plate exceeding entire VRAM headroom (> 8.8 MiB) is never admitted', () => {
  const customVram = new Float32Array(TOTAL_PLATE_COUNT).fill(1.75);
  customVram[11] = 10.0; // 341.2 + 10.0 = 351.2 > 350.0
  const ledger = createResidencyLedger({ plateVramMb: customVram });

  const count = reconcileZoneResidency(ledger, maskOf(0, 11), 1);
  assert.equal(count, 1);
  assert.equal(isPlateResident(ledger, 0), true);
  assert.equal(isPlateResident(ledger, 11), false);
  assert.ok(computeUnifiedVramMb(ledger) <= M18_CAREER_TARGET_VRAM_CAP_MB);
});

test('14. auditMaterialHeadroom reports exact material and VRAM target/hard headroom', () => {
  const ledger = createResidencyLedger();
  reconcileZoneResidency(ledger, maskOf(9, 10, 13, 14), 1);

  const audit = auditMaterialHeadroom(ledger);
  assert.equal(audit.residentPlates, 4);
  assert.equal(audit.m18ResidentPlates, 2);
  assert.equal(audit.totalMaterials, 185);
  assert.equal(audit.targetHeadroom, 0);
  assert.equal(audit.hardHeadroom, 15);
  assert.equal(audit.withinTarget, true);
  assert.equal(audit.withinHard, true);
  assert.equal(audit.vramMb, 349.45);
  assert.equal(audit.vramTargetHeadroomMb, 0.55);
  assert.equal(audit.vramHardHeadroomMb, 15.55);
  assert.equal(audit.vramWithinTarget, true);
  assert.equal(audit.vramWithinHard, true);
});

test('15. post-enforcement safety pass trims externally over-populated mask back within all invariants', () => {
  const ledger = createResidencyLedger();
  // Simulate corrupted/over-budget mask with all 15 plates active
  ledger.activeMask[0] = ALL_PLATES_MASK;

  const count = reconcileZoneResidency(ledger, 0, 99);
  assert.ok(count <= UNIFIED_MAX_RESIDENT_PLATES);
  assert.ok(countEraResidentPlates(ledger, ERA_M18) <= M18_MAX_RESIDENT_PLATES);
  assert.ok(computeUnifiedVramMb(ledger) <= M18_CAREER_TARGET_VRAM_CAP_MB);
  assert.ok(ledger.lastEvictedCount >= 11);
});

test('16. seeded 200-step multi-era zone-transition stress test preserves all invariants and typed-array identities', () => {
  const ledger = createResidencyLedger();
  const maskRef = ledger.activeMask;
  const vramRef = ledger.plateVramMb;
  const lruRef = ledger.lastUsedFrame;

  // Deterministic LCG for reproducible zone masks across M16 + M17 + M18
  let rng = 0x18a5c3f1;
  for (let frame = 1; frame <= 200; frame++) {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    const zoneMask = (rng >>> 17) & ALL_PLATES_MASK;

    const resident = reconcileZoneResidency(ledger, zoneMask, frame);
    const vramMb = computeUnifiedVramMb(ledger);
    const audit = auditMaterialHeadroom(ledger);

    assert.ok(resident <= UNIFIED_MAX_RESIDENT_PLATES);
    assert.ok(countEraResidentPlates(ledger, ERA_M18) <= M18_MAX_RESIDENT_PLATES);
    assert.ok(countEraResidentPlates(ledger, ERA_M16) <= UNIFIED_MAX_RESIDENT_PLATES);
    assert.ok(vramMb <= M18_CAREER_TARGET_VRAM_CAP_MB);
    assert.ok(audit.withinTarget);
    assert.ok(audit.withinHard);
    assert.ok(audit.vramWithinTarget);
    assert.ok(audit.vramWithinHard);
  }

  assert.equal(ledger.activeMask, maskRef);
  assert.equal(ledger.plateVramMb, vramRef);
  assert.equal(ledger.lastUsedFrame, lruRef);
  assert.ok(ledger.evictionCount > 0);
});
