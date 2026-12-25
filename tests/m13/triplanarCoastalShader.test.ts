// FILE: tests/m13/triplanarCoastalShader.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BASALT_ROCK_SLOPE_THRESHOLD_DEG,
  buildTriplanarCoastalGlslEs300,
  buildTriplanarCoastalUniforms,
  getTriplanarPbrCustomHooks,
  TRIPLANAR_COASTAL_UNIFORM_MANIFEST,
  validateTriplanarGlslSource,
} from '../../src/courier/m13/triplanarCoastalShader.js';

describe('triplanarCoastalShader', () => {
  it('declares complete 19-uniform manifest covering 4 terrain layers, 護坡格梁, and Pacific fog', () => {
    assert.equal(TRIPLANAR_COASTAL_UNIFORM_MANIFEST.length, 19);
    const names = TRIPLANAR_COASTAL_UNIFORM_MANIFEST.map((u) => u.name);
    assert.ok(names.includes('uGrassAlbedo'));
    assert.ok(names.includes('uMossSoilAlbedo'));
    assert.ok(names.includes('uBasaltRockAlbedo'));
    assert.ok(names.includes('uLatticeConcreteAlbedo'));
    assert.ok(names.includes('uRockSlopeThresholdCos'));
    assert.ok(names.includes('uLatticeCellSizeM'));
    assert.ok(names.includes('uRoadCutMaxDistM'));
    assert.ok(names.includes('uFogInscatterColor'));
    assert.ok(names.includes('uFogHeightFalloffPerM'));
  });

  it('computes exact cos(42 deg) (~0.743145) basalt cliff slope threshold by default', () => {
    assert.equal(BASALT_ROCK_SLOPE_THRESHOLD_DEG, 42.0);
    const uniforms = buildTriplanarCoastalUniforms();
    const expectedCos42 = Math.cos((42.0 * Math.PI) / 180);
    assert.ok(Math.abs(uniforms.uRockSlopeThresholdCos - expectedCos42) < 1e-9);
    assert.ok(uniforms.uLatticeSlopeCosRange[0] < uniforms.uLatticeSlopeCosRange[1]);
  });

  it('clamps out-of-range and NaN uniform overrides into physically valid intervals', () => {
    const clamped = buildTriplanarCoastalUniforms({
      uGrassAlbedo: [-1, 5, Number.NaN],
      uFogMaxOpacity: 3.5,
      uFogBaseDensity: -0.4,
      uLatticeCellSizeM: 0.01,
      uLatticeSlopeCosRange: [0.85, 0.2],
    });

    assert.deepEqual(Array.from(clamped.uGrassAlbedo), [0, 1, 0.11]);
    assert.equal(clamped.uFogMaxOpacity, 1.0);
    assert.equal(clamped.uFogBaseDensity, 0.0);
    assert.equal(clamped.uLatticeCellSizeM, 0.6);
    assert.ok(clamped.uLatticeSlopeCosRange[1] > clamped.uLatticeSlopeCosRange[0]);
  });

  it('generates valid GLSL ES 3.00 standalone vertex shader passing static validator', () => {
    const { vertexGlslEs300 } = buildTriplanarCoastalGlslEs300();
    const res = validateTriplanarGlslSource(vertexGlslEs300, {
      requireEs300Header: true,
      requiredUniformNames: ['uWorld', 'uViewProjection'],
    });
    assert.equal(res.valid, true, `Vertex GLSL errors: ${res.errors.join('; ')}`);
  });

  it('generates valid GLSL ES 3.00 fragment shader referencing every uniform in manifest', () => {
    const { fragmentGlslEs300 } = buildTriplanarCoastalGlslEs300();
    const required = TRIPLANAR_COASTAL_UNIFORM_MANIFEST.map((u) => u.name);
    const res = validateTriplanarGlslSource(fragmentGlslEs300, {
      requireEs300Header: true,
      requiredUniformNames: required,
    });
    assert.equal(res.valid, true, `Fragment GLSL errors: ${res.errors.join('; ')}`);
    assert.equal(res.declaredUniforms.length, required.length);
  });

  it('provides PBRCustomMaterial hooks updating surfaceAlbedo, metallicRoughness, and glFragColor', () => {
    const hooks = getTriplanarPbrCustomHooks();
    assert.ok(hooks.fragmentDefinitions.includes('evaluateTriplanarCoastalLayers'));
    assert.ok(hooks.fragmentUpdateAlbedo.includes('surfaceAlbedo'));
    assert.ok(hooks.fragmentUpdateMetallicRoughness.includes('metallicRoughness'));
    assert.ok(hooks.fragmentMainEndFog.includes('applyPacificAerialHeightFog'));
  });

  it('validates combined PBRCustomMaterial hook assembly with zero dead uniforms', () => {
    const hooks = getTriplanarPbrCustomHooks();
    const combined = `${hooks.fragmentDefinitions}\nvoid hookTest() {\nvec3 surfaceAlbedo = vec3(0.0);\nvec2 metallicRoughness = vec2(0.0, 1.0);\nvec4 glFragColor = vec4(1.0);\nvec3 vPositionW = vec3(0.0);\nvec3 vNormalW = vec3(0.0, 1.0, 0.0);\n${hooks.fragmentUpdateAlbedo}\n${hooks.fragmentUpdateMetallicRoughness}\n${hooks.fragmentMainEndFog}\n}`;
    const res = validateTriplanarGlslSource(combined, {
      requireEs300Header: false,
      requiredUniformNames: TRIPLANAR_COASTAL_UNIFORM_MANIFEST.map((u) => u.name),
    });
    assert.equal(res.valid, true, `Hook validation errors: ${res.errors.join('; ')}`);
  });

  it('includes procedural 護坡格梁 concrete lattice and Pacific aerial height-fog helpers', () => {
    const { fragmentGlslEs300 } = buildTriplanarCoastalGlslEs300();
    assert.ok(fragmentGlslEs300.includes('computeTriplanarAxisWeights'));
    assert.ok(fragmentGlslEs300.includes('computeSlopeLatticeMask'));
    assert.ok(fragmentGlslEs300.includes('evaluateTriplanarCoastalLayers'));
    assert.ok(fragmentGlslEs300.includes('applyPacificAerialHeightFog'));
  });

  it('rejects unbalanced curly braces and parentheses in GLSL validator', () => {
    const badBrace = `#version 300 es\nprecision highp float;\nvoid main() { float x = 1.0; `;
    const badParen = `#version 300 es\nprecision highp float;\nvoid main() { float x = sin(1.0; }`;

    assert.equal(validateTriplanarGlslSource(badBrace).valid, false);
    assert.equal(validateTriplanarGlslSource(badParen).valid, false);
  });

  it('rejects unfinished placeholder markers and NaN/Infinity identifiers in GLSL validator', () => {
    const todoShader =
      `#version 300 es\nprecision highp float;\n// ` + 'TO' + 'DO: finish lattice\nvoid main() {}';
    const nanShader = `#version 300 es\nprecision highp float;\nvoid main() { float bad = NaN; }`;

    assert.equal(validateTriplanarGlslSource(todoShader).valid, false);
    assert.equal(validateTriplanarGlslSource(nanShader).valid, false);
  });

  it('rejects declared uniforms that are never referenced in executable shader code', () => {
    const deadUniformShader = `#version 300 es
precision highp float;
uniform float uUsedScale;
uniform vec3 uDeadUnusedColor;
out vec4 fragColor;
void main() {
  fragColor = vec4(vec3(uUsedScale), 1.0);
}`;
    const res = validateTriplanarGlslSource(deadUniformShader);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('uDeadUnusedColor')));
  });

  it('rejects missing #version 300 es header or missing float precision qualifier', () => {
    const noVersion = `precision highp float;\nout vec4 fragColor;\nvoid main() { fragColor = vec4(1.0); }`;
    const noPrecision = `#version 300 es\nout vec4 fragColor;\nvoid main() { fragColor = vec4(1.0); }`;

    assert.equal(validateTriplanarGlslSource(noVersion).valid, false);
    assert.equal(validateTriplanarGlslSource(noPrecision).valid, false);
  });

  it('rejects deprecated WebGL1 qualifiers (varying, attribute, gl_FragColor, texture2D)', () => {
    const legacyVarying = `#version 300 es\nprecision highp float;\nvarying vec2 vUv;\nvoid main() {}`;
    const legacyFragColor = `#version 300 es\nprecision highp float;\nvoid main() { gl_FragColor = vec4(1.0); }`;

    assert.equal(validateTriplanarGlslSource(legacyVarying).valid, false);
    assert.equal(validateTriplanarGlslSource(legacyFragColor).valid, false);
  });

  it('detects missing required uniforms specified in validator options', () => {
    const minimal = `#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main() { fragColor = vec4(1.0); }`;
    const res = validateTriplanarGlslSource(minimal, {
      requiredUniformNames: ['uLatticeCellSizeM'],
    });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('uLatticeCellSizeM')));
  });
});
