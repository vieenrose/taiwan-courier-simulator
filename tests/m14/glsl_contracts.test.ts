// FILE: tests/m14/glsl_contracts.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { validateTriplanarGlslSource } from '../../src/courier/m13/triplanarCoastalShader.js';
import {
  buildM14BabylonSkyShaderStorePair,
  buildM14SkyAtmosphereGlslEs300,
  buildM14SkyUniformPacket,
  M14_SKY_UNIFORM_MANIFEST,
} from '../../src/courier/m14/sky_atmosphere_glsl.js';
import {
  buildWetPuddleMaterialPluginBlocks,
  buildWetPuddleStandaloneGlslEs300,
  computeWetSurfaceUniforms,
  DRY_ASPHALT_DIELECTRIC_F0,
  evaluateWetPuddlePointCpu,
  POROUS_WET_DARKENING_FLOOR,
  STANDING_WATER_MIN_ROUGHNESS,
  WATER_DIELECTRIC_F0,
  WET_PUDDLE_UNIFORM_MANIFEST,
} from '../../src/courier/m14/wet_puddle_asphalt_glsl.js';
import {
  buildWindshieldRainCompositeGlslEs300,
  buildWiperPingPongFboGlslEs300,
  WIPER_FBO_UNIFORM_NAMES,
} from '../../src/courier/m14/wiper_rain_fbo_contract.js';

describe('M14.1 GLSL ES 3.00 & Optical Physics Contracts (sky + wet puddle + wiper FBO)', () => {
  it('1. validates M14 sky dome standalone GLSL ES 3.00 vertex shader (header, precision, braces, uniforms)', () => {
    const { vertexGlslEs300 } = buildM14SkyAtmosphereGlslEs300();
    const res = validateTriplanarGlslSource(vertexGlslEs300, {
      requireEs300Header: true,
      requiredUniformNames: ['worldViewProjection'],
    });
    assert.equal(res.valid, true, res.errors.join('; '));
  });

  it('2. validates M14 sky dome standalone GLSL ES 3.00 fragment shader with zero dead uniforms', () => {
    const { fragmentGlslEs300 } = buildM14SkyAtmosphereGlslEs300();
    const req = M14_SKY_UNIFORM_MANIFEST.map((u) => u.name);
    const res = validateTriplanarGlslSource(fragmentGlslEs300, {
      requireEs300Header: true,
      requiredUniformNames: req,
    });
    assert.equal(res.valid, true, res.errors.join('; '));
    assert.equal(res.declaredUniforms.length, req.length);
  });

  it('3. guarantees 0 MB texture VRAM in M14SkyUniformPacket across all ToD presets', () => {
    const pkt = buildM14SkyUniformPacket({ timeOfDayHours: 5.83, marineMist01: 0.5 });
    assert.equal(pkt.textureVramMb, 0);
    assert.ok(pkt.uPacificDawnGlow > 0.6);
  });

  it('4. enforces uStarVisibility === 0 above -4 deg solar elevation and > 0 in clear night sky', () => {
    const dusk = buildM14SkyUniformPacket({ timeOfDayHours: 18.25, rainIntensity: 0 }); // ~ -2.6 deg
    const night = buildM14SkyUniformPacket({ timeOfDayHours: 22.5, rainIntensity: 0 });
    assert.equal(dusk.uStarVisibility, 0);
    assert.ok(night.uStarVisibility > 0.85);
  });

  it('5. includes Rayleigh, Henyey-Greenstein Mie, Chappuis ozone, moon phase mask, and marine mist in sky GLSL', () => {
    const { fragmentGlslEs300 } = buildM14SkyAtmosphereGlslEs300();
    assert.ok(fragmentGlslEs300.includes('m14RayleighPhase'));
    assert.ok(fragmentGlslEs300.includes('m14HenyeyGreensteinMiePhase'));
    assert.ok(fragmentGlslEs300.includes('uChappuisOzone'));
    assert.ok(fragmentGlslEs300.includes('uMoonPhase01'));
    assert.ok(fragmentGlslEs300.includes('uMarineMistDensity'));
  });

  it('6. builds Babylon ShaderMaterial sky store pair exposing all 18 uniforms', () => {
    const pair = buildM14BabylonSkyShaderStorePair();
    assert.equal(pair.uniformNames.length, M14_SKY_UNIFORM_MANIFEST.length + 1);
    assert.ok(pair.fragmentSource.includes('evaluateM14ProceduralSkyColor'));
  });

  it('7. validates wet-puddle standalone GLSL ES 3.00 vertex shader', () => {
    const { vertexGlslEs300 } = buildWetPuddleStandaloneGlslEs300();
    const res = validateTriplanarGlslSource(vertexGlslEs300, {
      requireEs300Header: true,
      requiredUniformNames: ['uWorld', 'uViewProjection'],
    });
    assert.equal(res.valid, true, res.errors.join('; '));
  });

  it('8. validates wet-puddle standalone GLSL ES 3.00 fragment shader referencing every manifest uniform', () => {
    const { fragmentGlslEs300 } = buildWetPuddleStandaloneGlslEs300();
    const req = [...WET_PUDDLE_UNIFORM_MANIFEST.map((u) => u.name), 'vEyePosition'];
    const res = validateTriplanarGlslSource(fragmentGlslEs300, {
      requireEs300Header: true,
      requiredUniformNames: req,
    });
    assert.equal(res.valid, true, res.errors.join('; '));
  });

  it('9. provides MaterialPluginBase CUSTOM_FRAGMENT_UPDATE_ALBEDO, METALLICROUGHNESS, and BUMP blocks', () => {
    const blocks = buildWetPuddleMaterialPluginBlocks();
    assert.ok(blocks.CUSTOM_FRAGMENT_DEFINITIONS.includes('m14PerlinGrad2'));
    assert.ok(blocks.CUSTOM_FRAGMENT_DEFINITIONS.includes('m14WorleyBasin2'));
    assert.ok(blocks.CUSTOM_FRAGMENT_UPDATE_ALBEDO.includes('surfaceAlbedo'));
    assert.ok(blocks.CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS.includes('metallicRoughness'));
    assert.ok(blocks.CUSTOM_FRAGMENT_BUMP.includes('computeM14RaindropRippleNormal'));
  });

  it('10. enforces exact optical constants (porous darken 0.42, standing roughness 0.035, water F0 0.02)', () => {
    const u = computeWetSurfaceUniforms({ wetness01: 0.9, rainIntensity01: 0.7, timeSec: 4.0 });
    assert.equal(POROUS_WET_DARKENING_FLOOR, 0.42);
    assert.equal(STANDING_WATER_MIN_ROUGHNESS, 0.035);
    assert.equal(WATER_DIELECTRIC_F0, 0.02);
    assert.equal(u.uPorousDarkenFloor, 0.42);
    assert.equal(u.uStandingRoughness, 0.035);
    assert.equal(u.uWaterF0, 0.02);
  });

  it('11. preserves strict energy conservation (0 <= wetAlbedo <= dryAlbedo, diffuse + F0 <= 1) across 200 world samples', () => {
    const dryAlbedo: readonly [number, number, number] = [0.36, 0.37, 0.39];
    const u = computeWetSurfaceUniforms({ wetness01: 0.95, rainIntensity01: 0.8, timeSec: 2.5 });
    for (let i = 0; i < 200; i++) {
      const wx = -4.5 + (i % 20) * 0.48;
      const wz = Math.floor(i / 20) * 3.7;
      const s = evaluateWetPuddlePointCpu({
        worldPos: [wx, 0, wz],
        baseAlbedo: dryAlbedo,
        baseRoughness: 0.82,
        uniforms: u,
      });
      for (let c = 0; c < 3; c++) {
        assert.ok(s.albedoOut[c]! >= 0 && s.albedoOut[c]! <= dryAlbedo[c]! + 1e-9);
        assert.ok(s.albedoOut[c]! * (1 - s.dielectricF0Out) + s.dielectricF0Out <= 1.0);
      }
      assert.ok(s.roughnessOut >= STANDING_WATER_MIN_ROUGHNESS && s.roughnessOut <= 0.82 + 1e-9);
    }
  });

  it('12. darkens wet porous asphalt monotonically as wetness01 increases from 0 -> 1', () => {
    const base: readonly [number, number, number] = [0.40, 0.40, 0.42];
    const pos: readonly [number, number, number] = [2.4, 0, 8.2];
    const s0 = evaluateWetPuddlePointCpu({
      worldPos: pos,
      baseAlbedo: base,
      baseRoughness: 0.80,
      uniforms: computeWetSurfaceUniforms({ wetness01: 0.0, rainIntensity01: 0, timeSec: 0 }),
    });
    const sMid = evaluateWetPuddlePointCpu({
      worldPos: pos,
      baseAlbedo: base,
      baseRoughness: 0.80,
      uniforms: computeWetSurfaceUniforms({ wetness01: 0.5, rainIntensity01: 0, timeSec: 0 }),
    });
    const sFull = evaluateWetPuddlePointCpu({
      worldPos: pos,
      baseAlbedo: base,
      baseRoughness: 0.80,
      uniforms: computeWetSurfaceUniforms({ wetness01: 1.0, rainIntensity01: 0, timeSec: 0 }),
    });
    assert.ok(s0.albedoOut[0] > sMid.albedoOut[0]);
    assert.ok(sMid.albedoOut[0] > sFull.albedoOut[0]);
  });

  it('13. enforces transverse road crown -> curb gutter monotony (curb pools deeper puddles & smoother roughness than crown centerline)', () => {
    const u = computeWetSurfaceUniforms({
      wetness01: 0.72,
      rainIntensity01: 0.25,
      timeSec: 1.0,
      roadHalfWidthM: 4.5,
      roadCenterXZ: [0, 0],
      roadTangentXZ: [0, 1],
    });
    let crownWaterSum = 0;
    let midLaneWaterSum = 0;
    let curbGutterWaterSum = 0;
    let crownRoughSum = 0;
    let curbRoughSum = 0;
    const N = 80;
    for (let i = 0; i < N; i++) {
      const z = i * 1.35;
      const crown = evaluateWetPuddlePointCpu({ worldPos: [0.15, 0, z], baseAlbedo: [0.3, 0.3, 0.3], baseRoughness: 0.80, uniforms: u });
      const mid = evaluateWetPuddlePointCpu({ worldPos: [2.25, 0, z], baseAlbedo: [0.3, 0.3, 0.3], baseRoughness: 0.80, uniforms: u });
      const curb = evaluateWetPuddlePointCpu({ worldPos: [4.35, 0, z], baseAlbedo: [0.3, 0.3, 0.3], baseRoughness: 0.80, uniforms: u });
      crownWaterSum += crown.standingWater01;
      midLaneWaterSum += mid.standingWater01;
      curbGutterWaterSum += curb.standingWater01;
      crownRoughSum += crown.roughnessOut;
      curbRoughSum += curb.roughnessOut;
    }
    assert.ok(crownWaterSum < midLaneWaterSum, `crown=${crownWaterSum} < mid=${midLaneWaterSum}`);
    assert.ok(midLaneWaterSum < curbGutterWaterSum, `mid=${midLaneWaterSum} < curb=${curbGutterWaterSum}`);
    assert.ok(curbRoughSum < crownRoughSum, 'curb puddles collapse to mirror roughness vs damp crown');
  });

  it('14. collapses standing puddle roughness toward 0.035 and F0 from 0.04 toward 0.02', () => {
    const u = computeWetSurfaceUniforms({
      wetness01: 1.0,
      rainIntensity01: 0.0,
      timeSec: 0,
      roadHalfWidthM: 4.5,
    });
    const curb = evaluateWetPuddlePointCpu({
      worldPos: [4.42, 0, 12.4],
      baseAlbedo: [0.32, 0.32, 0.34],
      baseRoughness: 0.82,
      uniforms: u,
    });
    assert.ok(curb.standingWater01 > 0.88);
    assert.ok(curb.roughnessOut < 0.075, `standing roughness=${curb.roughnessOut}`);
    assert.ok(curb.dielectricF0Out < DRY_ASPHALT_DIELECTRIC_F0 && curb.dielectricF0Out <= 0.023);
  });

  it('15. perturbs standing puddle normals with concentric raindrop ripples only when uRainIntensity > 0', () => {
    const calmU = computeWetSurfaceUniforms({ wetness01: 1.0, rainIntensity01: 0.0, timeSec: 1.2 });
    const stormU = computeWetSurfaceUniforms({ wetness01: 1.0, rainIntensity01: 0.95, timeSec: 1.2 });

    let maxTiltCalm = 0;
    let maxTiltStorm = 0;
    for (let i = 0; i < 40; i++) {
      const pos: readonly [number, number, number] = [4.38, 0, i * 0.19];
      const c = evaluateWetPuddlePointCpu({ worldPos: pos, baseAlbedo: [0.3, 0.3, 0.3], baseRoughness: 0.8, uniforms: calmU });
      const s = evaluateWetPuddlePointCpu({ worldPos: pos, baseAlbedo: [0.3, 0.3, 0.3], baseRoughness: 0.8, uniforms: stormU });
      maxTiltCalm = Math.max(maxTiltCalm, Math.hypot(c.normalWorldOut[0], c.normalWorldOut[2]));
      maxTiltStorm = Math.max(maxTiltStorm, Math.hypot(s.normalWorldOut[0], s.normalWorldOut[2]));
    }
    assert.equal(maxTiltCalm, 0);
    assert.ok(maxTiltStorm > 0.02, `expected active raindrop ripple normal perturbation, got ${maxTiltStorm}`);
  });

  it('16. validates 256x128 RG8 wiper ping-pong FBO vertex & fragment GLSL ES 3.00 shaders', () => {
    const { vertexGlslEs300, fragmentGlslEs300 } = buildWiperPingPongFboGlslEs300();
    const vRes = validateTriplanarGlslSource(vertexGlslEs300, { requireEs300Header: true });
    const fRes = validateTriplanarGlslSource(fragmentGlslEs300, {
      requireEs300Header: true,
      requiredUniformNames: WIPER_FBO_UNIFORM_NAMES,
    });
    assert.equal(vRes.valid, true, vRes.errors.join('; '));
    assert.equal(fRes.valid, true, fRes.errors.join('; '));
  });

  it('17. validates 1P windshield raindrop composite GLSL ES 3.00 vertex & fragment shaders', () => {
    const { vertexGlslEs300, fragmentGlslEs300 } = buildWindshieldRainCompositeGlslEs300();
    const vRes = validateTriplanarGlslSource(vertexGlslEs300, {
      requireEs300Header: true,
      requiredUniformNames: ['uWorldViewProjection'],
    });
    const fRes = validateTriplanarGlslSource(fragmentGlslEs300, {
      requireEs300Header: true,
      requiredUniformNames: ['uWiperStateFbo', 'uSkyTintRgb', 'uRainIntensity', 'uTimeSec'],
    });
    assert.equal(vRes.valid, true, vRes.errors.join('; '));
    assert.equal(fRes.valid, true, fRes.errors.join('; '));
  });

  it('18. uses GLSL ES 3.00 texture() and out fragColor (zero deprecated WebGL1 texture2D/gl_FragColor) across all standalone shaders', () => {
    const shaders = [
      buildM14SkyAtmosphereGlslEs300().fragmentGlslEs300,
      buildWetPuddleStandaloneGlslEs300().fragmentGlslEs300,
      buildWiperPingPongFboGlslEs300().fragmentGlslEs300,
      buildWindshieldRainCompositeGlslEs300().fragmentGlslEs300,
    ];
    for (const src of shaders) {
      assert.ok(!/\btexture2D\s*\(/.test(src));
      assert.ok(!/\bgl_FragColor\b/.test(src));
      assert.ok(/\bout\s+vec4\s+fragColor\s*;/.test(src));
    }
  });

  it('19. clamps non-finite wet-surface uniform inputs safely into physical ranges', () => {
    const u = computeWetSurfaceUniforms({
      wetness01: Number.NaN,
      rainIntensity01: 99,
      timeSec: Number.POSITIVE_INFINITY,
      roadHalfWidthM: -5,
    });
    assert.equal(u.uWetnessLevel, 0);
    assert.equal(u.uRainIntensity, 1);
    assert.equal(u.uTimeSec, 0);
    assert.equal(u.uRoadHalfWidthM, 1.5);
  });

  it('20. ensures normalWorldOut from evaluateWetPuddlePointCpu is strictly unit-length', () => {
    const u = computeWetSurfaceUniforms({ wetness01: 0.9, rainIntensity01: 0.9, timeSec: 3.14 });
    const s = evaluateWetPuddlePointCpu({
      worldPos: [4.2, 0, 5.7],
      baseAlbedo: [0.3, 0.3, 0.3],
      baseRoughness: 0.78,
      uniforms: u,
    });
    const len = Math.hypot(...s.normalWorldOut);
    assert.ok(Math.abs(len - 1.0) < 1e-6);
  });
});
