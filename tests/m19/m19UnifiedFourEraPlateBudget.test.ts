// FILE: tests/m19/m19UnifiedFourEraPlateBudget.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  M19_UNIFIED_MAX_RESIDENT_PLATES,
  M19_MAX_RESIDENT_PLATES,
  M19_TOTAL_PLATE_COUNT,
  M19_ALL_PLATES_MASK,
  M19_CAREER_BASE_VRAM_MB,
  M19_CAREER_TARGET_VRAM_CAP_MB,
  M19_CAREER_HARD_VRAM_CAP_MB,
  M19_BASE_MAT_COUNT,
  M19_MAT_TARGET_CAP,
  M19_MAT_HARD_CAP,
  M19_M16_PLATES_MASK,
  M19_M17_PLATES_MASK,
  M19_M18_PLATES_MASK,
  M19_M19_PLATES_MASK,
  FOUR_ERA_PLATE_CATALOG,
  createFourEraResidencyLedger,
  reconcileFourEraZoneResidency,
  computeFourEraVramMb,
  auditFourEraHeadroom,
} from '../../src/courier/m19/m19UnifiedFourEraPlateBudget.ts';

function popcount(mask: number): number {
  let m = mask >>> 0;
  let c = 0;
  while (m !== 0) {
    m &= m - 1;
    c += 1;
  }
  return c;
}

describe('WP19.1 m19UnifiedFourEraPlateBudget', () => {
  it('1. exports canonical four-era VRAM, material, and plate-cap constants', () => {
    assert.equal(M19_UNIFIED_MAX_RESIDENT_PLATES, 4);
    assert.equal(M19_MAX_RESIDENT_PLATES, 2);
    assert.equal(M19_TOTAL_PLATE_COUNT, 19);
    assert.equal(M19_ALL_PLATES_MASK, 0x7ffff);
    assert.equal(M19_CAREER_BASE_VRAM_MB, 341.2);
    assert.equal(M19_CAREER_TARGET_VRAM_CAP_MB, 350.0);
    assert.equal(M19_CAREER_HARD_VRAM_CAP_MB, 365.0);
    assert.equal(M19_BASE_MAT_COUNT, 161);
    assert.equal(M19_MAT_TARGET_CAP, 185);
    assert.equal(M19_MAT_HARD_CAP, 200);
  });

  it('2. catalog defines exactly 19 plates across M16 (5), M17 (6), M18 (4), M19 (4) with exact specs', () => {
    assert.equal(FOUR_ERA_PLATE_CATALOG.length, 19);
    assert.equal(
      M19_M16_PLATES_MASK | M19_M17_PLATES_MASK | M19_M18_PLATES_MASK | M19_M19_PLATES_MASK,
      M19_ALL_PLATES_MASK,
    );

    const m16 = FOUR_ERA_PLATE_CATALOG.filter((p) => p.era === 'M16');
    const m17 = FOUR_ERA_PLATE_CATALOG.filter((p) => p.era === 'M17');
    const m18 = FOUR_ERA_PLATE_CATALOG.filter((p) => p.era === 'M18');
    const m19 = FOUR_ERA_PLATE_CATALOG.filter((p) => p.era === 'M19');

    assert.equal(m16.length, 5);
    assert.equal(m17.length, 6);
    assert.equal(m18.length, 4);
    assert.equal(m19.length, 4);

    for (const p of m16) {
      assert.equal(p.vramMb, 1.75);
      assert.equal(p.materialCount, 5);
    }
    for (const p of m17) {
      assert.equal(p.vramMb, 2.0);
      assert.equal(p.materialCount, 6);
    }
    for (const p of m18) {
      assert.equal(p.vramMb, 2.125);
      assert.equal(p.materialCount, 6);
    }
    for (const p of m19) {
      assert.equal(p.vramMb, 2.125);
      assert.equal(p.materialCount, 5);
    }
  });

  it('3. initializes empty residency ledger with base VRAM, base materials, and typed-array pools', () => {
    const ledger = createFourEraResidencyLedger();
    assert.equal(ledger.residentMask, 0);
    assert.equal(ledger.residentPlates, 0);
    assert.equal(ledger.m19ResidentPlates, 0);
    assert.equal(ledger.vramMb, M19_CAREER_BASE_VRAM_MB);
    assert.equal(ledger.totalMaterials, M19_BASE_MAT_COUNT);
    assert.ok(ledger.lastUsedFrame instanceof Int32Array);
    assert.ok(ledger.priority instanceof Uint8Array);
    assert.ok(ledger.vramMbByPlate instanceof Float32Array);
    assert.ok(ledger.matCountByPlate instanceof Uint8Array);
  });

  it('4. truck stills budget: 2 M19 + 1 M16 computes exact 347.20 MB and 176 materials', () => {
    const ledger = createFourEraResidencyLedger();
    const truckMask = (1 << 15) | (1 << 16) | (1 << 0);
    const evicted = reconcileFourEraZoneResidency(ledger, truckMask, 1);

    assert.equal(evicted, 0);
    assert.equal(ledger.residentPlates, 3);
    assert.equal(ledger.m19ResidentPlates, 2);
    assert.equal(ledger.vramMb, 347.2);
    assert.equal(computeFourEraVramMb(ledger.residentMask), 347.2);
    assert.equal(ledger.totalMaterials, 176);
  });

  it('5. scooter stills budget: 2 M19 + 2 M16 computes exact 348.95 MB and 181 materials', () => {
    const ledger = createFourEraResidencyLedger();
    const scooterMask = (1 << 15) | (1 << 16) | (1 << 0) | (1 << 1);
    const evicted = reconcileFourEraZoneResidency(ledger, scooterMask, 1);

    assert.equal(evicted, 0);
    assert.equal(ledger.residentPlates, 4);
    assert.equal(ledger.m19ResidentPlates, 2);
    assert.equal(ledger.vramMb, 348.95);
    assert.equal(computeFourEraVramMb(ledger.residentMask), 348.95);
    assert.equal(ledger.totalMaterials, 181);
  });

  it('6. enforces M19 cap (m19ResidentPlates <= 2) when all 4 M19 plates are requested simultaneously', () => {
    const ledger = createFourEraResidencyLedger();
    const evicted = reconcileFourEraZoneResidency(ledger, M19_M19_PLATES_MASK, 10);

    assert.equal(evicted, 2);
    assert.equal(ledger.m19ResidentPlates, 2);
    assert.equal(ledger.residentPlates, 2);
    assert.ok(ledger.vramMb <= M19_CAREER_TARGET_VRAM_CAP_MB);
    // Equal active/priority/frame -> lowest indices (15, 16) evicted first, keeping 17 & 18
    assert.equal(ledger.residentMask, (1 << 17) | (1 << 18));
  });

  it('7. enforces unified cap (residentPlates <= 4) when all 19 plates are requested at once', () => {
    const ledger = createFourEraResidencyLedger();
    const evicted = reconcileFourEraZoneResidency(ledger, M19_ALL_PLATES_MASK, 20);

    assert.equal(evicted, 15);
    assert.equal(ledger.residentPlates, 4);
    assert.ok(ledger.m19ResidentPlates <= 2);
    assert.ok(ledger.vramMb <= M19_CAREER_TARGET_VRAM_CAP_MB);
    assert.ok(ledger.totalMaterials <= M19_MAT_TARGET_CAP);
  });

  it('8. deterministic eviction tier 1: evicts non-active zone plates before active zone plates', () => {
    const ledger = createFourEraResidencyLedger();
    // Load 4 plates at frame 1 (M19 high priority 15, 16 + M18 11, 12)
    reconcileFourEraZoneResidency(ledger, (1 << 15) | (1 << 16) | (1 << 11) | (1 << 12), 1);
    assert.equal(ledger.residentPlates, 4);

    // At frame 2, activate low-priority M16 plate 4 while keeping 15, 16, 11 active (12 becomes non-active)
    const evicted = reconcileFourEraZoneResidency(ledger, (1 << 15) | (1 << 16) | (1 << 11) | (1 << 4), 2);
    assert.equal(evicted, 1);
    assert.equal((ledger.residentMask & (1 << 12)) === 0, true);
    assert.equal((ledger.residentMask & (1 << 4)) !== 0, true);
  });

  it('9. deterministic eviction tier 2: among non-active plates, evicts lowest priority first', () => {
    const ledger = createFourEraResidencyLedger();
    // Frame 1: load M16 plate 3 (prio 1), M16 plate 0 (prio 2), M17 plate 5 (prio 3), M18 plate 11 (prio 3)
    reconcileFourEraZoneResidency(ledger, (1 << 3) | (1 << 0) | (1 << 5) | (1 << 11), 1);

    // Frame 2: activate M19 plate 15 (prio 4); all 4 previous are non-active with same frame 1
    const evicted = reconcileFourEraZoneResidency(ledger, 1 << 15, 2);
    assert.equal(evicted, 1);
    assert.equal(ledger.evictHistory[0], 3); // lowest priority (1) evicted first
    assert.equal((ledger.residentMask & (1 << 3)) === 0, true);
  });

  it('10. deterministic eviction tier 3: on equal active & priority, evicts oldest lastUsedFrame first', () => {
    const ledger = createFourEraResidencyLedger();
    // Load M16 plates 0, 1, 2 (all prio 2) at different frames
    reconcileFourEraZoneResidency(ledger, 1 << 2, 1); // oldest (frame 1)
    reconcileFourEraZoneResidency(ledger, 1 << 0, 2); // frame 2
    reconcileFourEraZoneResidency(ledger, 1 << 1, 3); // frame 3
    reconcileFourEraZoneResidency(ledger, 1 << 8, 4); // M17 prio 2, frame 4

    // Frame 5: activate M19 plate 15 -> non-active prio 2 plates are {2@f1, 0@f2, 1@f3, 8@f4}
    const evicted = reconcileFourEraZoneResidency(ledger, 1 << 15, 5);
    assert.equal(evicted, 1);
    assert.equal(ledger.evictHistory[0], 2); // oldest lastUsedFrame wins over lower index 0
  });

  it('11. deterministic eviction tier 4: on equal active, priority, and frame, evicts lowest plate index', () => {
    const ledger = createFourEraResidencyLedger();
    // Load 4 M18 plates (indices 11, 12, 13, 14 — all prio 3) on the exact same frame 5
    reconcileFourEraZoneResidency(ledger, M19_M18_PLATES_MASK, 5);

    // Frame 6: activate M19 plate 15 -> all 4 M18 plates are non-active, prio 3, frame 5
    const evicted = reconcileFourEraZoneResidency(ledger, 1 << 15, 6);
    assert.equal(evicted, 1);
    assert.equal(ledger.evictHistory[0], 11); // lowest plate index
  });

  it('12. masks out bits above bit 18 cleanly without corrupting residency or VRAM', () => {
    const ledger = createFourEraResidencyLedger();
    const dirtyMask = 0xfff80000 | (1 << 0) | (1 << 15);
    reconcileFourEraZoneResidency(ledger, dirtyMask, 1);

    assert.equal(ledger.residentMask, (1 << 0) | (1 << 15));
    assert.equal(ledger.residentPlates, 2);
    assert.equal(computeFourEraVramMb(dirtyMask), computeFourEraVramMb((1 << 0) | (1 << 15)));
  });

  it('13. auditFourEraHeadroom reports exact headroom and cap compliance for truck and scooter stills', () => {
    const ledger = createFourEraResidencyLedger();
    reconcileFourEraZoneResidency(ledger, (1 << 15) | (1 << 16) | (1 << 0) | (1 << 1), 1);

    const audit = auditFourEraHeadroom(ledger);
    assert.equal(audit.residentPlates, 4);
    assert.equal(audit.m19ResidentPlates, 2);
    assert.equal(audit.vramMb, 348.95);
    assert.equal(audit.targetVramHeadroomMb, 1.05);
    assert.equal(audit.hardVramHeadroomMb, 16.05);
    assert.equal(audit.totalMaterials, 181);
    assert.equal(audit.targetMatHeadroom, 4);
    assert.equal(audit.hardMatHeadroom, 19);
    assert.equal(audit.withinTargetCaps, true);
    assert.equal(audit.withinHardCaps, true);
  });

  it('14. worst-case 4-plate material combination (4 M18 plates @ 6 mats) stays <= 185 mats and <= 350.0 MB', () => {
    const ledger = createFourEraResidencyLedger();
    reconcileFourEraZoneResidency(ledger, M19_M18_PLATES_MASK, 1);

    assert.equal(ledger.residentPlates, 4);
    assert.equal(ledger.totalMaterials, 185);
    assert.equal(ledger.vramMb, 349.7);
    const audit = auditFourEraHeadroom(ledger);
    assert.equal(audit.withinTargetCaps, true);
  });

  it('15. enforces VRAM target cap even if a plate weight is elevated dynamically', () => {
    const ledger = createFourEraResidencyLedger();
    // Simulate a heavy override on plate 11 (4.5 MiB) so 4 plates would exceed 350.0 MB
    ledger.vramMbByPlate[11] = 4.5;
    reconcileFourEraZoneResidency(ledger, (1 << 11) | (1 << 12) | (1 << 15) | (1 << 16), 1);

    assert.ok(ledger.vramMb <= M19_CAREER_TARGET_VRAM_CAP_MB);
    assert.ok(ledger.residentPlates < 4);
  });

  it('16. deterministic seeded 500-frame stress test guarantees all 4 invariants and zero pool reallocation', () => {
    const ledger = createFourEraResidencyLedger();
    const refFrames = ledger.lastUsedFrame;
    const refPrio = ledger.priority;
    const refEvict = ledger.evictHistory;

    let rng = 0x19a3c5d7;
    for (let frame = 0; frame < 500; frame++) {
      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      const requestedMask = (rng >>> 0) & M19_ALL_PLATES_MASK;
      reconcileFourEraZoneResidency(ledger, requestedMask, frame);

      assert.equal(popcount(ledger.residentMask), ledger.residentPlates);
      assert.ok(ledger.residentPlates <= M19_UNIFIED_MAX_RESIDENT_PLATES);
      assert.ok(ledger.m19ResidentPlates <= M19_MAX_RESIDENT_PLATES);
      assert.ok(ledger.vramMb <= M19_CAREER_TARGET_VRAM_CAP_MB);
      assert.ok(ledger.totalMaterials <= M19_MAT_TARGET_CAP);
    }

    assert.equal(ledger.lastUsedFrame, refFrames);
    assert.equal(ledger.priority, refPrio);
    assert.equal(ledger.evictHistory, refEvict);
    assert.ok(ledger.totalEvictions > 0);
  });
});
