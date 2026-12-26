import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_SPATIAL_AGENTS,
  SPATIAL_HASH_BUCKETS,
  SPATIAL_HASH_CELL_SIZE_M,
  createRngState,
  nextRngRange,
} from '../../src/courier/m15/m15LivingWorldContracts';
import {
  computeCorridorMinTtcSec,
  computeObbOverlap,
  computeSlotObbOverlap,
  createSpatialHashPool,
  hashGridCell2d,
  insertAgentObb,
  queryNeighborsInto,
  resetSpatialHash,
} from '../../src/courier/m15/m15SpatialHashPool';

describe('M15 SpatialHashPool — Zero-GC Intrusive 2D Grid & Swept Corridor TTC', () => {
  it('initializes with canonical default capacities and empty intrusive bucket lists', () => {
    const pool = createSpatialHashPool();
    assert.equal(pool.cellSizeM, SPATIAL_HASH_CELL_SIZE_M);
    assert.equal(pool.buckets, SPATIAL_HASH_BUCKETS);
    assert.equal(pool.maxAgents, MAX_SPATIAL_AGENTS);
    assert.equal(pool.toroidalSide, 16);
    assert.equal(pool.activeCount, 0);
    for (let b = 0; b < pool.buckets; b += 1) {
      assert.equal(pool.bucketHeads[b], -1);
    }
  });

  it('rejects invalid cell size, non-power-of-two bucket count, or out-of-range agent capacity', () => {
    assert.throws(() => createSpatialHashPool(0, 256, 96), RangeError);
    assert.throws(() => createSpatialHashPool(-4, 256, 96), RangeError);
    assert.throws(() => createSpatialHashPool(12, 100, 96), RangeError);
    assert.throws(() => createSpatialHashPool(12, 8, 96), RangeError);
    assert.throws(() => createSpatialHashPool(12, 256, 0), RangeError);
  });

  it('inserts, queries, and resets across multiple zero-allocation cycles without stale links', () => {
    const pool = createSpatialHashPool();
    const out = new Uint16Array(16);

    assert.equal(insertAgentObb(pool, 0, 10.0, 10.0, 1.0, 0.0, 2.2, 0.9, 5.0, 0.0), true);
    assert.equal(insertAgentObb(pool, 1, 13.5, 10.5, 1.0, 0.0, 0.9, 0.36, 4.0, 0.0), true);
    assert.equal(pool.activeCount, 2);

    const hits = queryNeighborsInto(pool, 11.0, 10.0, 4.0, out);
    assert.equal(hits, 2);

    resetSpatialHash(pool);
    assert.equal(pool.activeCount, 0);
    assert.equal(pool.maxAgentRadiusM, 0.0);
    assert.equal(queryNeighborsInto(pool, 11.0, 10.0, 25.0, out), 0);

    // Second cycle reuses identical typed arrays cleanly
    assert.equal(insertAgentObb(pool, 4, -24.0, 36.0, 0.0, 1.0, 3.0, 1.1, 0.0, 8.0), true);
    assert.equal(queryNeighborsInto(pool, -24.0, 36.0, 2.0, out), 1);
    assert.equal(out[0], 4);
  });

  it('rejects out-of-bounds slots and non-finite coordinates without corrupting pool state', () => {
    const pool = createSpatialHashPool();
    assert.equal(insertAgentObb(pool, -1, 0, 0, 1, 0, 1, 1, 0, 0), false);
    assert.equal(insertAgentObb(pool, MAX_SPATIAL_AGENTS, 0, 0, 1, 0, 1, 1, 0, 0), false);
    assert.equal(insertAgentObb(pool, 2, Number.NaN, 0, 1, 0, 1, 1, 0, 0), false);
    assert.equal(insertAgentObb(pool, 2, 0, 0, 1, 0, 1, 1, Number.POSITIVE_INFINITY, 0), false);
    assert.equal(pool.activeCount, 0);
  });

  it('handles negative-to-positive cell boundary crossings seamlessly around (0, 0)', () => {
    const pool = createSpatialHashPool();
    const out = new Uint16Array(8);

    // Cell (-1, -1) vs Cell (0, 0) vs Cell (-1, 0) vs Cell (0, -1)
    insertAgentObb(pool, 0, -0.35, -0.35, 1, 0, 0.9, 0.36, 0, 0);
    insertAgentObb(pool, 1, 0.35, 0.35, 1, 0, 0.9, 0.36, 0, 0);
    insertAgentObb(pool, 2, -0.35, 0.35, 1, 0, 0.9, 0.36, 0, 0);
    insertAgentObb(pool, 3, 0.35, -0.35, 1, 0, 0.9, 0.36, 0, 0);

    assert.notEqual(hashGridCell2d(pool, -1, -1), hashGridCell2d(pool, 0, 0));
    const count = queryNeighborsInto(pool, 0.0, 0.0, 1.0, out);
    assert.equal(count, 4);
  });

  it('deduplicates slots when query radius wraps the 16x16 toroidal bucket grid', () => {
    const pool = createSpatialHashPool();
    const out = new Uint16Array(MAX_SPATIAL_AGENTS);

    // Two agents separated by exact 16 * 12.0m = 192.0m share the same toroidal bucket
    insertAgentObb(pool, 10, 5.0, 5.0, 1, 0, 1.0, 0.5, 0, 0);
    insertAgentObb(pool, 20, 197.0, 5.0, 1, 0, 1.0, 0.5, 0, 0);
    assert.equal(pool.bucketSlots[10], pool.bucketSlots[20]);

    const count = queryNeighborsInto(pool, 100.0, 5.0, 300.0, out);
    assert.equal(count, 2);
    const unique = new Set<number>(out.subarray(0, count));
    assert.equal(unique.size, 2);
    assert.equal(unique.has(10), true);
    assert.equal(unique.has(20), true);
  });

  it('unlinks and relocates an already-active slot when re-inserted in place', () => {
    const pool = createSpatialHashPool();
    const out = new Uint16Array(8);

    insertAgentObb(pool, 7, 4.0, 4.0, 1, 0, 1.5, 0.8, 0, 0);
    assert.equal(pool.activeCount, 1);
    insertAgentObb(pool, 7, 140.0, -80.0, 0, 1, 1.5, 0.8, 0, 0);
    assert.equal(pool.activeCount, 1);

    assert.equal(queryNeighborsInto(pool, 4.0, 4.0, 5.0, out), 0);
    assert.equal(queryNeighborsInto(pool, 140.0, -80.0, 3.0, out), 1);
    assert.equal(out[0], 7);
  });

  it('respects caller output buffer capacity without overflowing small Uint16Array', () => {
    const pool = createSpatialHashPool();
    for (let i = 0; i < 10; i += 1) {
      insertAgentObb(pool, i, i * 0.5, 0.0, 1, 0, 0.8, 0.4, 0, 0);
    }
    const tinyOut = new Uint16Array(3);
    const written = queryNeighborsInto(pool, 1.0, 0.0, 10.0, tinyOut);
    assert.equal(written, 3);
  });

  it('detects OBB extent reach even when agent center lies outside query radius', () => {
    const pool = createSpatialHashPool();
    const out = new Uint16Array(4);
    // 3.5T truck centered at x=6.0 with halfLen=3.05 reaches x=2.95 (within 3.2m of origin)
    insertAgentObb(pool, 3, 6.0, 0.0, 1, 0, 3.05, 1.08, 0, 0);
    assert.equal(queryNeighborsInto(pool, 0.0, 0.0, 3.2, out), 1);
    assert.equal(queryNeighborsInto(pool, 0.0, 0.0, 2.7, out), 0);
  });

  it('computes exact 2D SAT OBB overlap for axis-aligned and rotated vehicles', () => {
    // Axis-aligned overlap vs exact bumper touch
    assert.equal(computeObbOverlap(0, 0, 1, 0, 2.25, 0.9, 3.8, 0, 1, 0, 2.25, 0.9), true);
    assert.equal(computeObbOverlap(0, 0, 1, 0, 2.25, 0.9, 4.5, 0, 1, 0, 2.25, 0.9), false);

    // 45-degree rotated corner intersection vs parallel angled separation
    const c45 = Math.SQRT1_2;
    const s45 = Math.SQRT1_2;
    assert.equal(computeObbOverlap(0, 0, c45, s45, 2.2, 0.8, 2.6, 0.0, 1, 0, 1.2, 0.8), true);
    assert.equal(computeObbOverlap(0, 0, c45, s45, 2.2, 0.8, 1.5, -1.5, c45, s45, 2.2, 0.8), false);
  });

  it('verifies slot-based OBB overlap helper and ignores inactive or self pairs', () => {
    const pool = createSpatialHashPool();
    insertAgentObb(pool, 1, 10.0, 20.0, 1, 0, 2.0, 0.9, 0, 0);
    insertAgentObb(pool, 2, 12.5, 20.4, 1, 0, 2.0, 0.9, 0, 0);
    insertAgentObb(pool, 3, 25.0, 20.0, 1, 0, 2.0, 0.9, 0, 0);

    assert.equal(computeSlotObbOverlap(pool, 1, 1), false);
    assert.equal(computeSlotObbOverlap(pool, 1, 9), false);
    assert.equal(computeSlotObbOverlap(pool, 1, 2), true);
    assert.equal(computeSlotObbOverlap(pool, 1, 3), false);
  });

  it('computes accurate forward same-lane TTC for closing slower traffic ahead', () => {
    const pool = createSpatialHashPool();
    // Observer at x=0 moving +15 m/s; slower lead car at x=34.5 moving +5 m/s (net gap = 30m, dv = 10 m/s -> TTC = 3.0s)
    insertAgentObb(pool, 0, 0.0, 0.0, 1, 0, 2.25, 0.9, 15.0, 0.0);
    insertAgentObb(pool, 1, 34.5, 0.0, 1, 0, 2.25, 0.9, 5.0, 0.0);

    const ttc = computeCorridorMinTtcSec(pool, 0, 120.0, 0.0);
    assert.ok(Math.abs(ttc - 3.0) < 1e-3, `Expected TTC ~3.0s, got ${ttc}`);
  });

  it('computes accurate opposing passing-lane TTC for coastal overtaking clearance', () => {
    const pool = createSpatialHashPool();
    // Observer in right lane (0, -1.6) moving +15 m/s; oncoming car in left lane (204.5, +1.6) moving -15 m/s
    // Lateral offset to passing lane = +3.2m; bumper-to-bumper distance = 204.5 - 4.5 = 200m; closing speed = 30 m/s -> TTC = 6.6667s
    insertAgentObb(pool, 0, 0.0, -1.6, 1, 0, 2.25, 0.9, 15.0, 0.0);
    insertAgentObb(pool, 1, 204.5, 1.6, -1, 0, 2.25, 0.9, -15.0, 0.0);

    const opposingTtc = computeCorridorMinTtcSec(pool, 0, 220.0, 3.2);
    assert.ok(Math.abs(opposingTtc - 200.0 / 30.0) < 1e-2);

    // Own lane has no obstacle ahead -> Infinity
    const ownLaneTtc = computeCorridorMinTtcSec(pool, 0, 220.0, 0.0);
    assert.equal(ownLaneTtc, Number.POSITIVE_INFINITY);
  });

  it('returns zero TTC when an obstacle already overlaps the queried corridor', () => {
    const pool = createSpatialHashPool();
    insertAgentObb(pool, 0, 0.0, 0.0, 1, 0, 3.0, 1.0, 10.0, 0.0);
    insertAgentObb(pool, 1, 2.5, 0.3, 1, 0, 1.0, 0.4, 10.0, 0.0);
    assert.equal(computeCorridorMinTtcSec(pool, 0, 50.0, 0.0), 0.0);
  });

  it('maintains deterministic 96-agent full-saturation query ordering across seeded runs', () => {
    const runSeededSaturation = (): number[] => {
      const pool = createSpatialHashPool();
      const rng = createRngState(20261226);
      for (let slot = 0; slot < MAX_SPATIAL_AGENTS; slot += 1) {
        const x = nextRngRange(rng, -90.0, 90.0);
        const z = nextRngRange(rng, -90.0, 90.0);
        const h = nextRngRange(rng, -Math.PI, Math.PI);
        assert.equal(
          insertAgentObb(pool, slot, x, z, Math.cos(h), Math.sin(h), 1.5, 0.7, 3.0, -1.0),
          true,
        );
      }
      assert.equal(pool.activeCount, MAX_SPATIAL_AGENTS);
      const out = new Uint16Array(MAX_SPATIAL_AGENTS);
      const n = queryNeighborsInto(pool, 12.0, -8.0, 48.0, out);
      return Array.from(out.subarray(0, n));
    };

    const first = runSeededSaturation();
    const second = runSeededSaturation();
    assert.ok(first.length > 8);
    assert.deepEqual(first, second);
  });
});
