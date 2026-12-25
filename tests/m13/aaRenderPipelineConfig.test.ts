// FILE: tests/m13/aaRenderPipelineConfig.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  AA_RENDER_PIPELINE_PRESETS,
  buildPacificAerialFogUniforms,
  getAaRenderPipelinePreset,
  selectActiveMirrorTargets,
} from '../../src/courier/m13/aaRenderPipelineConfig.js';

describe('aaRenderPipelineConfig', () => {
  it('exposes frozen desktop_aa_1440p, handheld_low_1080p, and headless_angle_ci presets', () => {
    for (const id of ['desktop_aa_1440p', 'handheld_low_1080p', 'headless_angle_ci'] as const) {
      const preset = getAaRenderPipelinePreset(id);
      assert.equal(preset.presetId, id);
      assert.equal(Object.isFrozen(preset), true);
      assert.equal(Object.isFrozen(preset.pipeline), true);
      assert.equal(Object.isFrozen(preset.csm), true);
    }
  });

  it('configures HDR DefaultRenderingPipeline MSAA samples (4 desktop / 2 handheld / 1 CI)', () => {
    assert.equal(AA_RENDER_PIPELINE_PRESETS.desktop_aa_1440p.pipeline.hdr, true);
    assert.equal(AA_RENDER_PIPELINE_PRESETS.desktop_aa_1440p.pipeline.samples, 4);
    assert.equal(AA_RENDER_PIPELINE_PRESETS.handheld_low_1080p.pipeline.samples, 2);
    assert.equal(AA_RENDER_PIPELINE_PRESETS.headless_angle_ci.pipeline.samples, 1);
  });

  it('configures FXAA and sharpenEdgeAmount === 0.22 across presets', () => {
    assert.equal(AA_RENDER_PIPELINE_PRESETS.desktop_aa_1440p.pipeline.fxaaEnabled, true);
    assert.equal(AA_RENDER_PIPELINE_PRESETS.handheld_low_1080p.pipeline.fxaaEnabled, true);
    assert.equal(AA_RENDER_PIPELINE_PRESETS.headless_angle_ci.pipeline.fxaaEnabled, false);

    for (const id of ['desktop_aa_1440p', 'handheld_low_1080p', 'headless_angle_ci'] as const) {
      assert.equal(AA_RENDER_PIPELINE_PRESETS[id].pipeline.sharpenEdgeAmount, 0.22);
    }
  });

  it('configures selective HDR Bloom (threshold 1.15, weight 0.35, kernel 64) and ACES + coastal LUT', () => {
    const desktop = AA_RENDER_PIPELINE_PRESETS.desktop_aa_1440p.pipeline;
    assert.equal(desktop.bloom.enabled, true);
    assert.equal(desktop.bloom.threshold, 1.15);
    assert.equal(desktop.bloom.weight, 0.35);
    assert.equal(desktop.bloom.kernel, 64);

    assert.equal(desktop.colorGrading.toneMappingEnabled, true);
    assert.equal(desktop.colorGrading.operator, 'ACES');
    assert.equal(desktop.colorGrading.eastTaiwanCoastalLutEnabled, true);
    assert.ok(
      desktop.colorGrading.eastTaiwanCoastalLutWeight > 0 &&
        desktop.colorGrading.eastTaiwanCoastalLutWeight <= 1,
    );
  });

  it('enforces 3-cascade 2048px PCF CSM splits (0..18m, 18..75m, 75..260m) with strict monotonicity', () => {
    const csm = AA_RENDER_PIPELINE_PRESETS.desktop_aa_1440p.csm;
    assert.equal(csm.numCascades, 3);
    assert.equal(csm.shadowMapSizePx, 2048);
    assert.equal(csm.shadowMaxZ, 260);

    const [c0, c1, c2] = csm.splits;
    assert.equal(c0.minDistanceM, 0);
    assert.equal(c0.maxDistanceM, 18);
    assert.equal(c1.minDistanceM, 18);
    assert.equal(c1.maxDistanceM, 75);
    assert.equal(c2.minDistanceM, 75);
    assert.equal(c2.maxDistanceM, 260);
    assert.ok(c0.texelWorldSizeApproxM < c1.texelWorldSizeApproxM);
    assert.ok(c1.texelWorldSizeApproxM < c2.texelWorldSizeApproxM);
  });

  it('enforces 512x384 Dual L+R + curb convex RTT mirror specs with <= 24 draws per mirror', () => {
    const mirrors = AA_RENDER_PIPELINE_PRESETS.desktop_aa_1440p.mirrors;
    assert.equal(mirrors.widthPx, 512);
    assert.equal(mirrors.heightPx, 384);
    assert.equal(mirrors.maxDrawsPerMirror, 24);
    assert.deepEqual(Array.from(mirrors.targets), ['mirror_L', 'mirror_R', 'mirror_curb_convex']);
  });

  it('alternates mirror_L (even) and mirror_R (odd) deterministically during normal forward cruise', () => {
    const even = selectActiveMirrorTargets(100, 72, 'off', 'D');
    const odd = selectActiveMirrorTargets(101, 72, 'off', 'D');

    assert.deepEqual(Array.from(even.activeTargets), ['mirror_L']);
    assert.equal(even.frameParity, 0);
    assert.equal(even.totalMirrorDrawsCap, 24);
    assert.equal(even.reason, 'cruise_alternating_parity');

    assert.deepEqual(Array.from(odd.activeTargets), ['mirror_R']);
    assert.equal(odd.frameParity, 1);
    assert.equal(odd.totalMirrorDrawsCap, 24);
  });

  it('interleaves mirror_curb_convex on every 4th frame at low maneuvering speeds (<= 35 km/h)', () => {
    const f0 = selectActiveMirrorTargets(0, 20, 'off', '2');
    const f1 = selectActiveMirrorTargets(1, 20, 'off', '2');
    const f2 = selectActiveMirrorTargets(2, 20, 'off', '2');
    const f3 = selectActiveMirrorTargets(3, 20, 'off', '2');

    assert.deepEqual(Array.from(f0.activeTargets), ['mirror_L']);
    assert.deepEqual(Array.from(f1.activeTargets), ['mirror_R']);
    assert.deepEqual(Array.from(f2.activeTargets), ['mirror_L']);
    assert.deepEqual(Array.from(f3.activeTargets), ['mirror_curb_convex']);
    assert.equal(f3.reason, 'low_speed_curb_interleave');
  });

  it('overrides mirror schedule in Reverse gear to keep mirror_curb_convex live every frame', () => {
    const revEven = selectActiveMirrorTargets(10, 8, 'off', 'R');
    const revOdd = selectActiveMirrorTargets(11, 8, 'off', 'R');

    assert.ok(revEven.activeTargets.includes('mirror_curb_convex'));
    assert.ok(revEven.activeTargets.includes('mirror_L'));
    assert.ok(revOdd.activeTargets.includes('mirror_curb_convex'));
    assert.ok(revOdd.activeTargets.includes('mirror_R'));
    assert.equal(revEven.reason, 'reverse_curb_override');
    assert.ok(revEven.totalMirrorDrawsCap <= 48);
  });

  it('prioritizes passenger mirror_R and curb convex during right turn signal across scooter lane', () => {
    const rightEven = selectActiveMirrorTargets(8, 40, 'right', 'D');
    const rightOdd = selectActiveMirrorTargets(9, 40, 'right', 'D');

    assert.deepEqual(Array.from(rightEven.activeTargets), ['mirror_R', 'mirror_curb_convex']);
    assert.ok(rightOdd.activeTargets.includes('mirror_R'));
    assert.equal(rightEven.reason, 'turn_signal_right_curb_override');
  });

  it('locks driver mirror_L active every frame during left turn signal overtake', () => {
    const leftEven = selectActiveMirrorTargets(14, 65, 'left', 'D');
    const leftOdd = selectActiveMirrorTargets(15, 65, 'left', 'D');

    assert.ok(leftEven.activeTargets.includes('mirror_L'));
    assert.ok(leftOdd.activeTargets.includes('mirror_L'));
    assert.equal(leftEven.reason, 'turn_signal_left_override');
  });

  it('cycles driver mirror_L and right+curb pair when hazard lights are active', () => {
    const hazEven = selectActiveMirrorTargets(4, 0, 'hazard', 'N');
    const hazOdd = selectActiveMirrorTargets(5, 0, 'hazard', 'N');

    assert.deepEqual(Array.from(hazEven.activeTargets), ['mirror_L']);
    assert.deepEqual(Array.from(hazOdd.activeTargets), ['mirror_R', 'mirror_curb_convex']);
    assert.equal(hazOdd.reason, 'hazard_curbside_cycle');
  });

  it('interpolates Pacific height-fog density and falloff monotonically with marine humidity', () => {
    const dry = buildPacificAerialFogUniforms({
      solarAzimuthDeg: 110,
      solarElevationDeg: 45,
      marineHumidity: 0.1,
    });
    const humid = buildPacificAerialFogUniforms({
      solarAzimuthDeg: 110,
      solarElevationDeg: 45,
      marineHumidity: 0.92,
    });

    assert.ok(humid.uFogBaseDensity > dry.uFogBaseDensity);
    assert.ok(humid.uFogHeightFalloffPerM < dry.uFogHeightFalloffPerM);
    assert.ok(humid.uFogAerialStartM < dry.uFogAerialStartM);
    assert.ok(humid.uFogMaxOpacity > dry.uFogMaxOpacity);
  });

  it('warms Pacific fog in-scattering on East-Coast sunrise (~90 deg azimuth) and sanitizes NaNs', () => {
    const eastSunrise = buildPacificAerialFogUniforms({
      solarAzimuthDeg: 90,
      solarElevationDeg: 8,
      marineHumidity: 0.65,
    });
    const westSunset = buildPacificAerialFogUniforms({
      solarAzimuthDeg: 270,
      solarElevationDeg: 8,
      marineHumidity: 0.65,
    });
    const night = buildPacificAerialFogUniforms({
      solarAzimuthDeg: 0,
      solarElevationDeg: -18,
      marineHumidity: 0.65,
    });

    assert.ok(eastSunrise.uFogInscatterColor[0] > westSunset.uFogInscatterColor[0]);
    assert.ok(eastSunrise.uFogSunGlareWeight > westSunset.uFogSunGlareWeight);
    assert.ok(eastSunrise.uFogInscatterColor[0] > night.uFogInscatterColor[0]);

    const nanFog = buildPacificAerialFogUniforms({
      solarAzimuthDeg: Number.NaN,
      solarElevationDeg: Number.POSITIVE_INFINITY,
      marineHumidity: Number.NaN,
    });
    assert.ok(nanFog.uFogInscatterColor.every((c) => Number.isFinite(c) && c >= 0 && c <= 1));
    assert.ok(Number.isFinite(nanFog.uFogBaseDensity));
  });
});
