// FILE: tests/m13/foliageWindShader.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildFoliageWindUniforms,
  buildFoliageWindVertexGlslEs300,
  computeNormalizedWindStrength,
  FOLIAGE_MAX_TYPHOON_WIND_MPS,
  FOLIAGE_WIND_UNIFORM_NAMES,
  getFoliagePbrVertexHooks,
  normalizeWindDirectionXZ,
  sampleWindDisplacementCpu,
  validateFoliageWindGlsl,
} from '../../src/courier/m13/foliageWindShader.js';

describe('foliageWindShader', () => {
  it('returns identically [0, 0, 0] displacement in calm air (0 m/s) across all vertex weights', () => {
    const calm = buildFoliageWindUniforms({
      timeSeconds: 17.4,
      windSpeedMps: 0,
      windDirectionXZ: [1, 0],
    });
    assert.equal(calm.uWindStrengthNorm, 0);

    const disp = sampleWindDisplacementCpu(
      [120, 14, -45],
      { rTipHeight: 1.0, gFrondEdgeFlex: 1.0, bPhaseOffset: 0.7 },
      calm,
    );
    assert.deepEqual(Array.from(disp), [0, 0, 0]);
  });

  it('clamps negative or NaN wind speeds safely to calm [0, 0, 0] displacement', () => {
    const neg = buildFoliageWindUniforms({
      timeSeconds: 5,
      windSpeedMps: -12,
      windDirectionXZ: [0, 1],
    });
    const nanU = buildFoliageWindUniforms({
      timeSeconds: Number.NaN,
      windSpeedMps: Number.NaN,
      windDirectionXZ: [Number.NaN, Number.NaN],
    });

    assert.equal(neg.uWindSpeedMps, 0);
    assert.equal(nanU.uWindSpeedMps, 0);
    assert.deepEqual(
      Array.from(
        sampleWindDisplacementCpu(
          [0, 0, 0],
          { rTipHeight: 1, gFrondEdgeFlex: 1, bPhaseOffset: 0 },
          neg,
        ),
      ),
      [0, 0, 0],
    );
  });

  it('keeps root vertices (color.r = 0, color.g = 0) anchored at [0, 0, 0] even in 45 m/s typhoon', () => {
    const typhoon = buildFoliageWindUniforms({
      timeSeconds: 9.2,
      windSpeedMps: 45,
      windDirectionXZ: [0.6, 0.8],
    });
    const rootDisp = sampleWindDisplacementCpu(
      [42, 3, 88],
      { rTipHeight: 0, gFrondEdgeFlex: 0, bPhaseOffset: 0.5 },
      typhoon,
    );
    assert.deepEqual(Array.from(rootDisp), [0, 0, 0]);
  });

  it('bounds typhoon (45 m/s) and super-typhoon (> 45 m/s) displacement smoothly without explosion', () => {
    const typhoon45 = buildFoliageWindUniforms({
      timeSeconds: 3.3,
      windSpeedMps: FOLIAGE_MAX_TYPHOON_WIND_MPS,
      windDirectionXZ: [1, 0],
    });
    const over80 = buildFoliageWindUniforms({
      timeSeconds: 3.3,
      windSpeedMps: 85,
      windDirectionXZ: [1, 0],
    });

    assert.equal(over80.uWindSpeedMps, 45);
    assert.equal(over80.uWindStrengthNorm, typhoon45.uWindStrengthNorm);

    for (let t = 0; t < 50; t++) {
      const u = buildFoliageWindUniforms({
        timeSeconds: t * 0.13,
        windSpeedMps: 45,
        windDirectionXZ: [0.7071, 0.7071],
      });
      const d = sampleWindDisplacementCpu(
        [t * 3.1, 2.0, -t * 1.7],
        { rTipHeight: 1.0, gFrondEdgeFlex: 1.0, bPhaseOffset: (t % 7) / 7 },
        u,
      );
      const mag = Math.hypot(d[0], d[1], d[2]);
      assert.ok(Number.isFinite(mag));
      assert.ok(mag > 0.05 && mag < 1.25, `Unexpected typhoon displacement mag=${mag} m`);
    }
  });

  it('scales normalized wind strength monotonically across 0 -> 5 -> 20 -> 45 m/s', () => {
    const s0 = computeNormalizedWindStrength(0);
    const s5 = computeNormalizedWindStrength(5);
    const s20 = computeNormalizedWindStrength(20);
    const s45 = computeNormalizedWindStrength(45);

    assert.equal(s0, 0);
    assert.ok(s5 > s0 && s20 > s5 && s45 > s20 && s45 <= 1.0);
  });

  it('leans tall trunks positively downwind along windDirectionXZ', () => {
    const dir: readonly [number, number] = normalizeWindDirectionXZ([0.8, 0.6]);
    const gale = buildFoliageWindUniforms({
      timeSeconds: 1.25,
      windSpeedMps: 24,
      windDirectionXZ: dir,
    });

    const d = sampleWindDisplacementCpu(
      [10, 0, 10],
      { rTipHeight: 1.0, gFrondEdgeFlex: 0.0, bPhaseOffset: 0.0 },
      gale,
    );
    const downwindProj = d[0] * dir[0] + d[2] * dir[1];
    assert.ok(downwindProj > 0.1, `Expected positive downwind trunk bend, got ${downwindProj}`);
  });

  it('applies downward vertical arc-length droop (dy < 0) under pure trunk horizontal lean', () => {
    const gale = buildFoliageWindUniforms({
      timeSeconds: 0.4,
      windSpeedMps: 30,
      windDirectionXZ: [1, 0],
    });
    const trunkOnly = sampleWindDisplacementCpu(
      [0, 0, 0],
      { rTipHeight: 1.0, gFrondEdgeFlex: 0.0, bPhaseOffset: 0.1 },
      gale,
    );
    assert.ok(trunkOnly[1] < -0.005, `Expected negative vertical droop, got ${trunkOnly[1]}`);
  });

  it('adds high-frequency frond/芒草 flutter when color.g > 0 compared to rigid stem (color.g = 0)', () => {
    const breeze = buildFoliageWindUniforms({
      timeSeconds: 2.17,
      windSpeedMps: 14,
      windDirectionXZ: [0, 1],
    });
    const rigid = sampleWindDisplacementCpu(
      [5, 1, 5],
      { rTipHeight: 0.8, gFrondEdgeFlex: 0.0, bPhaseOffset: 0.2 },
      breeze,
    );
    const flexible = sampleWindDisplacementCpu(
      [5, 1, 5],
      { rTipHeight: 0.8, gFrondEdgeFlex: 1.0, bPhaseOffset: 0.2 },
      breeze,
    );
    const diff = Math.hypot(
      flexible[0] - rigid[0],
      flexible[1] - rigid[1],
      flexible[2] - rigid[2],
    );
    assert.ok(diff > 0.01);
  });

  it('desynchronizes neighboring clumps across color.b phase offsets at identical world coords & time', () => {
    const u = buildFoliageWindUniforms({
      timeSeconds: 4.5,
      windSpeedMps: 18,
      windDirectionXZ: [1, 0],
    });
    const d0 = sampleWindDisplacementCpu(
      [20, 2, 20],
      { rTipHeight: 0.9, gFrondEdgeFlex: 0.8, bPhaseOffset: 0.0 },
      u,
    );
    const d1 = sampleWindDisplacementCpu(
      [20, 2, 20],
      { rTipHeight: 0.9, gFrondEdgeFlex: 0.8, bPhaseOffset: 0.35 },
      u,
    );
    const d2 = sampleWindDisplacementCpu(
      [20, 2, 20],
      { rTipHeight: 0.9, gFrondEdgeFlex: 0.8, bPhaseOffset: 0.72 },
      u,
    );

    assert.notDeepEqual(d0, d1);
    assert.notDeepEqual(d1, d2);
    assert.ok(Math.hypot(d0[0] - d1[0], d0[2] - d1[2]) > 0.02);
  });

  it('propagates traveling world-XZ gust wave across spatially separated foliage positions', () => {
    const u = buildFoliageWindUniforms({
      timeSeconds: 1.0,
      windSpeedMps: 20,
      windDirectionXZ: [1, 0],
    });
    const near = sampleWindDisplacementCpu(
      [0, 0, 0],
      { rTipHeight: 1.0, gFrondEdgeFlex: 0.0, bPhaseOffset: 0.0 },
      u,
    );
    const downwind = sampleWindDisplacementCpu(
      [11.5, 0, 0],
      { rTipHeight: 1.0, gFrondEdgeFlex: 0.0, bPhaseOffset: 0.0 },
      u,
    );
    assert.ok(Math.abs(near[0] - downwind[0]) > 0.01);
  });

  it('normalizes degenerate [0, 0] windDirectionXZ safely to fallback unit vector [1, 0]', () => {
    const norm = normalizeWindDirectionXZ([0, 0]);
    assert.deepEqual(Array.from(norm), [1, 0]);
  });

  it('generates valid GLSL ES 3.00 vertex wind shader passing validateFoliageWindGlsl', () => {
    const glsl = buildFoliageWindVertexGlslEs300();
    const res = validateFoliageWindGlsl(glsl);
    assert.equal(res.valid, true, `Foliage GLSL errors: ${res.errors.join('; ')}`);
    for (const uName of FOLIAGE_WIND_UNIFORM_NAMES) {
      assert.ok(res.declaredUniforms.includes(uName), `Missing wind uniform ${uName}`);
    }
  });

  it('provides PBRCustomMaterial vertex hooks updating positionUpdated via computeM13FoliageWindOffset', () => {
    const hooks = getFoliagePbrVertexHooks();
    assert.ok(hooks.vertexDefinitions.includes('computeM13FoliageWindOffset'));
    assert.ok(hooks.vertexUpdatePosition.includes('positionUpdated'));
    assert.ok(hooks.vertexUpdatePosition.includes('color.rgb'));
  });

  it('rejects broken foliage wind GLSL missing required uniforms or braces', () => {
    const broken = `#version 300 es\nprecision highp float;\nuniform float uWindTimeS;\nvoid main() { float t = uWindTimeS; `;
    const res = validateFoliageWindGlsl(broken);
    assert.equal(res.valid, false);
    assert.ok(res.errors.length >= 2);
  });
});
