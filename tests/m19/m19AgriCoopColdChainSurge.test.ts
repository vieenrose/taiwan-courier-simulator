// FILE: tests/m19/m19AgriCoopColdChainSurge.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGRI_THERMAL_CLASS_DAYLILY_4C,
  AGRI_THERMAL_CLASS_POMELO_12C,
  AGRI_THERMAL_CLASS_TEA_AMBIENT,
  M19_DAYLILY_WILT_MAX_C,
  M19_PALLET_POOL_CAP,
  M19_POMELO_CHILL_MIN_C,
  M19_RESTACK_FEE_NTD,
  M19_TEA_IMMUNE_MAX_C,
  computeAxleBalanceRatio,
  createAgriCoopDockPool,
  enqueueAgriPallet,
  evaluateRestackFeeNtd,
  releaseAgriPallet,
  scanAgriPalletBatch,
  stepAgriColdChainPool,
} from '../../src/courier/m19/m19AgriCoopColdChainSurge.ts';

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('m19AgriCoopColdChainSurge', () => {
  it('1. exports expected Rift Valley Farmers Association cold-chain constants', () => {
    assert.equal(AGRI_THERMAL_CLASS_DAYLILY_4C, 0);
    assert.equal(AGRI_THERMAL_CLASS_POMELO_12C, 1);
    assert.equal(AGRI_THERMAL_CLASS_TEA_AMBIENT, 2);
    assert.equal(M19_PALLET_POOL_CAP, 16);
    assert.equal(M19_RESTACK_FEE_NTD, 900);
  });

  it('2. creates a fixed 16-slot typed-array pool with zero active and zero leaked slots', () => {
    const pool = createAgriCoopDockPool();
    assert.equal(pool.capacity, 16);
    assert.equal(pool.slotClass.length, 16);
    assert.equal(pool.slotTempC.length, 16);
    assert.equal(pool.slotWeightKg.length, 16);
    assert.equal(pool.slotScanned.length, 16);
    assert.equal(pool.slotActive.length, 16);
    assert.equal(pool.activeCount, 0);
    assert.equal(pool.leakedPoolSlots, 0);
  });

  it('3. enqueues up to 16 pallets and returns -1 on overflow without corrupting activeCount', () => {
    const pool = createAgriCoopDockPool();
    for (let i = 0; i < M19_PALLET_POOL_CAP; i++) {
      const slot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 120, 1000 + i);
      assert.equal(slot, i);
    }
    assert.equal(pool.activeCount, M19_PALLET_POOL_CAP);
    assert.equal(pool.leakedPoolSlots, 0);

    const overflow = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 120, 2000);
    assert.equal(overflow, -1);
    assert.equal(pool.activeCount, M19_PALLET_POOL_CAP);
    assert.equal(pool.leakedPoolSlots, 0);
  });

  it('4. rejects invalid weight or non-positive batchId on enqueue', () => {
    const pool = createAgriCoopDockPool();
    assert.equal(enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 0, 1001), -1);
    assert.equal(enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, -50, 1001), -1);
    assert.equal(enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 80, 0), -1);
    assert.equal(pool.activeCount, 0);
    assert.equal(pool.leakedPoolSlots, 0);
  });

  it('5. conserves activeCount and reuses freed slot indices cleanly on release', () => {
    const pool = createAgriCoopDockPool();
    const s0 = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 100, 101);
    const s1 = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_POMELO_12C, 200, 102);
    const s2 = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_TEA_AMBIENT, 80, 103);
    assert.equal(s0, 0);
    assert.equal(s1, 1);
    assert.equal(s2, 2);
    assert.equal(pool.activeCount, 3);

    assert.equal(releaseAgriPallet(pool, s1), true);
    assert.equal(pool.activeCount, 2);
    assert.equal(pool.leakedPoolSlots, 0);
    assert.equal(releaseAgriPallet(pool, s1), false);

    const reused = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_POMELO_12C, 150, 104);
    assert.equal(reused, 1);
    assert.equal(pool.activeCount, 3);
    assert.equal(pool.leakedPoolSlots, 0);
  });

  it('6. verifies 產銷履歷 batch ID scanning and rejects mismatched or inactive slots', () => {
    const pool = createAgriCoopDockPool();
    const slot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 90, 912345);
    assert.equal(pool.slotScanned[slot], 0);
    assert.equal(scanAgriPalletBatch(pool, slot, 999999), false);
    assert.equal(pool.slotScanned[slot], 0);

    assert.equal(scanAgriPalletBatch(pool, slot, 912345), true);
    assert.equal(pool.slotScanned[slot], 1);
    assert.equal(scanAgriPalletBatch(pool, 15, 912345), false);
    assert.equal(scanAgriPalletBatch(pool, -1), false);
  });

  it('7. triggers daylily wilt when temperature drifts above 10°C', () => {
    const pool = createAgriCoopDockPool();
    const slot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 100, 2001, 4);

    let spoiled = 0;
    for (let i = 0; i < 40; i++) {
      spoiled = stepAgriColdChainPool(pool, 1, 4, true);
    }

    assert.ok(pool.slotTempC[slot] > M19_DAYLILY_WILT_MAX_C);
    assert.equal(spoiled, 1);
    assert.equal(pool.slotSpoiled[slot], 1);
  });

  it('8. keeps daylily fresh when reefer holds 4°C with door closed', () => {
    const pool = createAgriCoopDockPool();
    const slot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 100, 2002, 4);

    let spoiled = 0;
    for (let i = 0; i < 120; i++) {
      spoiled = stepAgriColdChainPool(pool, 1, 4, false);
    }

    assert.equal(spoiled, 0);
    assert.ok(pool.slotTempC[slot] <= M19_DAYLILY_WILT_MAX_C);
  });

  it('9. triggers pomelo chill injury when temperature drops below 5°C', () => {
    const pool = createAgriCoopDockPool();
    const slot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_POMELO_12C, 250, 3001, 12);

    let spoiled = 0;
    for (let i = 0; i < 60; i++) {
      spoiled = stepAgriColdChainPool(pool, 1, 2, false);
    }

    assert.ok(pool.slotTempC[slot] < M19_POMELO_CHILL_MIN_C);
    assert.equal(spoiled, 1);
    assert.equal(pool.slotSpoiled[slot], 1);
  });

  it('10. keeps pomelo uninjured at 12°C setpoint and during warm dock door-open intervals', () => {
    const pool = createAgriCoopDockPool();
    const slot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_POMELO_12C, 220, 3002, 12);

    let spoiled = 0;
    for (let i = 0; i < 30; i++) {
      spoiled = stepAgriColdChainPool(pool, 1, 12, true);
    }

    assert.equal(spoiled, 0);
    assert.ok(pool.slotTempC[slot] >= M19_POMELO_CHILL_MIN_C);
  });

  it('11. tea tins remain immune up to and including 35°C, and spoil only above 35°C', () => {
    const pool = createAgriCoopDockPool();
    const slot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_TEA_AMBIENT, 60, 4001, 25);

    for (let i = 0; i < 200; i++) {
      stepAgriColdChainPool(pool, 1, 35, false);
    }
    assert.ok(pool.slotTempC[slot] <= M19_TEA_IMMUNE_MAX_C);
    assert.equal(pool.spoiledCount, 0);

    const spoiledHot = stepAgriColdChainPool(pool, 50, 40, false);
    assert.ok(pool.slotTempC[slot] > M19_TEA_IMMUNE_MAX_C);
    assert.equal(spoiledHot, 1);
  });

  it('12. mixed-zone conflict: 4°C reefer protects daylily while chill-injuring pomelo, tea stays safe', () => {
    const pool = createAgriCoopDockPool();
    const daylilySlot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 110, 5001, 4);
    const pomeloSlot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_POMELO_12C, 240, 5002, 12);
    const teaSlot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_TEA_AMBIENT, 70, 5003, 24);

    let spoiled = 0;
    for (let i = 0; i < 120; i++) {
      spoiled = stepAgriColdChainPool(pool, 1, 4, false);
    }

    assert.equal(pool.slotSpoiled[daylilySlot], 0);
    assert.equal(pool.slotSpoiled[pomeloSlot], 1);
    assert.equal(pool.slotSpoiled[teaSlot], 0);
    assert.equal(spoiled, 1);
  });

  it('13. computes neutral 0.5 axle balance ratio when empty and exact weighted ratio when loaded', () => {
    const pool = createAgriCoopDockPool();
    assert.equal(computeAxleBalanceRatio(pool), 0.5);

    enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_POMELO_12C, 300, 6001, 12, 0.2);
    enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_POMELO_12C, 300, 6002, 12, 0.8);
    assert.ok(Math.abs(computeAxleBalanceRatio(pool) - 0.5) < 1e-6);
  });

  it('14. rear-heavy pallet stack raises axle balance ratio and incurs NT$900 restack fee', () => {
    const pool = createAgriCoopDockPool();
    enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_POMELO_12C, 100, 7001, 12, 0.1);
    enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_POMELO_12C, 500, 7002, 12, 0.9);

    const ratio = computeAxleBalanceRatio(pool);
    assert.ok(ratio > 0.75);
    assert.equal(evaluateRestackFeeNtd(ratio), M19_RESTACK_FEE_NTD);
    assert.equal(evaluateRestackFeeNtd(0.5), 0);
  });

  it('15. releasing a spoiled pallet decrements spoiledCount accurately', () => {
    const pool = createAgriCoopDockPool();
    const slot = enqueueAgriPallet(pool, AGRI_THERMAL_CLASS_DAYLILY_4C, 95, 8001, 15);
    const spoiled = stepAgriColdChainPool(pool, 0.5, 15, false);
    assert.equal(spoiled, 1);
    assert.equal(pool.spoiledCount, 1);

    assert.equal(releaseAgriPallet(pool, slot), true);
    assert.equal(pool.spoiledCount, 0);
    assert.equal(pool.activeCount, 0);
    assert.equal(pool.leakedPoolSlots, 0);
  });

  it('16. deterministic seeded churn preserves activeCount conservation and leakedPoolSlots === 0', () => {
    const runChurn = (
      seed: number,
    ): { active: number; spoiled: number; ratio: number } => {
      const rng = createSeededRng(seed);
      const pool = createAgriCoopDockPool();
      const classes = [
        AGRI_THERMAL_CLASS_DAYLILY_4C,
        AGRI_THERMAL_CLASS_POMELO_12C,
        AGRI_THERMAL_CLASS_TEA_AMBIENT,
      ] as const;

      let expectedActive = 0;
      for (let step = 0; step < 300; step++) {
        if (rng() < 0.55) {
          const cls = classes[Math.floor(rng() * classes.length)];
          const weight = 50 + Math.floor(rng() * 250);
          const pos = rng();
          const slot = enqueueAgriPallet(
            pool,
            cls,
            weight,
            10000 + step,
            undefined,
            pos,
          );
          if (slot !== -1) {
            expectedActive += 1;
            if (rng() < 0.7) {
              assert.equal(scanAgriPalletBatch(pool, slot, 10000 + step), true);
            }
          }
        } else {
          const candidate = Math.floor(rng() * M19_PALLET_POOL_CAP);
          if (releaseAgriPallet(pool, candidate)) {
            expectedActive -= 1;
          }
        }

        stepAgriColdChainPool(
          pool,
          0.5 + rng() * 2,
          4 + rng() * 14,
          rng() < 0.2 ? 1 : 0,
        );
        assert.equal(pool.activeCount, expectedActive);
        assert.equal(pool.leakedPoolSlots, 0);
      }

      return {
        active: pool.activeCount,
        spoiled: pool.spoiledCount,
        ratio: computeAxleBalanceRatio(pool),
      };
    };

    const a = runChurn(424242);
    const b = runChurn(424242);
    assert.deepEqual(a, b);
  });
});
