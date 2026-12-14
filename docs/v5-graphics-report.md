# Taiwan Truck Simulator — v5 Graphics Report

Branch: `luigi/taiwan-truck-simulator` on top of `2fd23d8` (v4 steering
fix). Local commits only. Gameplay, physics, controls, the `__tts` hooks
and the 35-check verification suite are preserved.

## TL;DR

v5 is a graphics-only pass aimed at visual impact per unit of work:
a procedural PBR material pipeline on the major surfaces, ~3× denser
roadside scenery built with thin instances/merges, real shadow maps
(they had silently never rendered before — see “Shadows”), a procedural
sky + sun disc + cube environment, SSAO2 on High, water fresnel/foam and
PBR truck paint/glass/chrome/tyres. A persisted Graphics Quality setting
(Low / Medium / High, default Medium) gates the expensive effects; Low is
the old `?lowfx=1` path and the headless suite still runs there.

Same-angle comparisons: `docs/screenshots/v5-compare-{front,front34,side,rear34}.jpg`
(left v4, right v5). Scenery: `v5-05-coastal-road`, `v5-06-depot`,
`v5-07-village`, `v5-08-low-sun`. Truck angles: `v5-01..04`.
Reproduce with `npm run build && node scripts/capture-v5.mjs`.

## 1. Materials

A shared procedural pipeline in `src/textures.ts` now reads every major
surface's albedo canvas back as pixels and derives:

- a Sobel height field from luminance → tangent-space **normal map**,
- a glTF-style **ORM** map (R = AO, G = roughness from luminance + a
  hand-authored base/contrast, B = metallic where used),
- seamless UV/wrap/scale copies so the maps tile with the albedo.

On Medium/High the major surfaces are **PBRMaterial** (56 PBR materials at
runtime, up from 9 in v4): asphalt (aggregate, patches, cracks, normal +
roughness), shoulder/gravel, grass/terrain, sand, rock/cliff, concrete and
seawall, building facades, containers, roller doors, corrugated roofs,
trailer sides, ocean water, truck paint/clearcoat, glass, chrome,
aluminium/steel, tyres (tread + sidewall) and rim faces. Low keeps the old
StandardMaterial sets exactly (plus the legacy PBR containers/doors).

Delivered synthesized assets are integrated opportunistically with a
cached fetch probe, 512 px downscale, cross-faded tile seams and derived
normal/roughness. Missing or non-tiling files keep the procedural map.
The road uses `asphalt-seamless` / `asphalt-height` only for relief so the
painted lane markings from the procedural albedo are never lost.

### Carbon assets

| Asset | Status |
|---|---|
| `asphalt-seamless.jpg` | integrated (road normal + roughness, UV 4×) |
| `coastal-terrain-seamless.jpg` | integrated (grass/gravel shoulder albedo + derived maps) |
| `concrete-seawall-seamless.jpg` | integrated (seawall albedo + derived maps) |
| `container-{blue,green,ochre,rust}.jpg` | integrated (container albedo + derived maps) |
| `warehouse-roller-door.jpg` | integrated (roller doors albedo + derived maps) |
| `key-art-taiwan-coast.jpg` | integrated (start screen key art, unchanged) |
| New set: `rock-cliff`, `gravel-dirt`, `grass-field`, `concrete-wall`, `corrugated-metal`, `building-facade`, `rusty-steel`, `asphalt-height` | not on disk when this report was written; the pipeline probes these names under `public/textures/generated/` and integrates any that appear on a later boot. Any file flagged non-tiling is edge-blended; a still-visible repeat would fall back to the procedural tile. |
| `tree-foliage` | deliberately not used: it has no alpha channel (flat background). Canopies remain geometry + vertex colours; a colour-keyed cutout could be added if a clean alpha delivery exists. |

## 2. Scenery density & variety

All density is Medium/High; Low keeps the old scene. Repeated geometry is
thin-instanced (4,067 instances in 8 draw-call families), detail is merged
per material.

- **Vegetation**: three new species — broadleaf (multi-blob canopy), acacia
  (flat rain-tree crown) and betel palm (ringed trunk + drooping fronds) —
  ~360 trees, vertex-coloured per species, plus 3,200 green/dry grass and
  weed tufts (alpha-tested crossed cards).
- **Coastal/shoulder**: 170 displaced boulders on the beach and foothills,
  wet-sand band, three animated foam ribbons.
- **Road furniture**: ~55 white delineator posts with red reflectors,
  ~288 lane reflector studs, two bus shelters with glass/bench/bin/sign,
  a betel-nut stand with neon sign, vending machines, four produce stalls,
  km posts / warning signs / speed-camera signs (existing).
- **Town facades**: ~60 buildings get real window recesses (dark glass set
  behind the wall + white reveal strips), AC units, awnings in five shop
  colours and extra rooftop water tanks; existing shop signs retained.
- **Harbour props**: concrete quays, two moored boats per harbour, fish
  crates, drying-net frames, buoys and tyres at 成功 (Chenggong) and a
  富岡 fishing-port cluster at the 0.75 mark.
- **Temple**: stone lions, offering table with fruit, lantern row, banner
  poles/flags, gold ridge beam and the existing detailing.

Utility poles with sagging catenary wires, guardrails, streetlights and
traffic remain as before; the v5 pass adds the missing small-scale clutter.

## 3. Lighting, sky, water, post

- **Sky**: equirectangular canvas (warm horizon haze → blue zenith),
  seam-blended for a seamless wrap, procedural cirrus; separate additive
  **sun disc billboard** at the DirectionalLight direction. No flat sky.
- **Environment**: a 64 px procedural cube (sky/sun/warm ground) is the
  `scene.environmentTexture`, so glass, chrome, paint and water pick up
  reflections without an HDR download.
- **Lights**: golden-hour DirectionalLight (2.7) + hemispheric ambient
  (0.64) + two shadowless fill directions so backlit cabs/facades stay
  readable; ACES tonemapping retained with exposure 1.12 / contrast 1.10 /
  vignette.
- **Shadows**: actually enabled for the first time. v1–v4 created a
  `ShadowGenerator` but never imported Babylon's
  `ShadowGeneratorSceneComponent`, so the shadow-map render target was
  never rendered. v5 imports it, keeps the light's tight ±78 m ortho box
  (auto-extends had grown it to 1.2 km), uses PCF at 2048 (Medium) / 4096
  (High) and follows the truck. High also sets a soft 32-tap kernel-style
  quality; `darkness` tuned so contact shadows remain dark.
- **SSAO2** (High only): radius 2.6, totalStrength 1.05, 16 samples,
  half-resolution SSAO buffer, maxZ 260.
- **Water**: PBR low-roughness water with environment fresnel on
  Medium/High, plus animated foam ribbons and a dark wet-sand band; Low
  keeps the Standard water.

## 4. Truck detail

- Closed the cab front: the v4 loft's front quads were inward-wound, so
  the whole face below the windshield was an open hole (masked in v4 by
  the hidden interior). A body-colour backing panel now closes it.
- PBR clearcoat paint (metallic 0.06, roughness 0.34, clearcoat 0.08) with
  a normal map from the canvas paint grain; green band, steel/chrome/alu
  are PBR metals.
- Semi-transparent PBR glass with environment reflection; the hint canvas
  gained a stronger sky reflection streak and the real cabin interior
  (dash/seats/wheel) now stays enabled in chase view, visible through the
  windshield.
- Transparent shut-line / rub-rail / lower-grime decal on each cab side;
  stronger grime gradient on the trailer livery; soft contact-shadow
  decals under tractor/trailer and behind the steer tyres.
- High-contrast 512 px licence plates front/rear/trailer, brake-light glow
  driven by the brake input, indicator blink while steering hard, PBR
  tread/sidewall/rim-face tyres and rims.

## 5. Quality presets

| Preset | What it enables |
|---|---|
| **Low** | Old lowfx path: no shadow map, no post pipeline, no PBR materials, no environment, no SSAO, sky dome hidden, 2.2× hardware scaling. `?lowfx=1` is an alias. |
| **Medium** (default) | PBR + derived maps, environment reflections, 2048 PCF shadows, improved sky/sun, water foam/fresnel, dense scenery, truck detail. |
| **High** | Everything in Medium + SSAO2 and 4096 PCF shadows. |

Persisted in `tts-profile-v1` under `settings.quality`; select in the
Settings panel (applies on reload; the panel notes a pending change).
`?quality=low|medium|high` and the legacy `?lowfx=0|1` override one boot.
Old profiles migrate: `lowfx: true` → Low, otherwise Medium.

## 6. Counts and performance

Steady-state 6 s samples at 1280×720, headless Chrome on this machine's
Intel Arc iGPU (ANGLE/GL), same deterministic pose (straightest road
segment, HUD/gameplay markers hidden). Draws are per-frame after render
and include the shadow-map pass on Medium/High.

| Build / preset | Meshes | Active | Materials | PBR mats | Thin instances | Draws/frame | FPS |
|---|---:|---:|---:|---:|---:|---:|---:|
| v4 Low (before) | 1,872 | 975 | 411 | 9 | 0 | 978 | 59.7 |
| v4 full (before) | 1,872 | 996 | 411 | 9 | 0 | 2,755 | 35.5 |
| **v5 Low** | 1,877 | 981 | 416 | 9 | 0 | 978 | 59.2 |
| **v5 Medium** | 1,967 | 1,019 | 499 | 56 | 4,067 (8 meshes) | 2,884 | 30.7 |
| **v5 High** | 1,967 | 1,020 | 499 | 56 | 4,067 (8 meshes) | 2,890 | 25.8 |

**Headless SwiftShader caveat**: the same poses measure ≈4 fps (Low),
≈1 fps (Medium) and <1 fps (High) at 1280×720 in software WebGL. These
numbers are not representative of a real GPU; the automated suite runs
Low for exactly this reason. The v5 jump costs ≈14% of the real-GPU
Medium frame rate versus v4 full while adding 95 meshes, 88 materials,
4k instances, PBR and real shadows; High adds SSAO2 and a 4k shadow map.

## 7. Visual compromises made for performance

- SSAO2 is High-only and half-resolution; Medium skips it.
- PBR is off on Low; Low also keeps the old scenery density and sky path.
- Shadow frustum is a truck-following ±78 m box (distant shadows are not
  rendered); PCF rather than contact-hardening/ray-traced shadows.
- Environment is a 64 px procedural cube (no prefiltered HDR/IBL diffuse);
  reflections are approximate and mostly specular.
- Water is a flat PBR plane with animated foam, not tessellated waves or
  refraction.
- Tree species are limited to three silhouettes; grass is alpha-tested
  cards; harbour/facade props are merged boxes/planes.
- Contact/arch shadows are alpha decals rather than high-res AO.
- Delivered Carbon tiles are downscaled to 512 px and edge-blended; if a
  file still repeats visibly, the procedural tile wins.
- `tree-foliage` is not used (no alpha); canopies remain procedural.

## 8. Verification (final)

Command: `npm run build && node scripts/verify-headless.mjs` (system
Chrome via CDP, SwiftShader, preview on a free port 4173).

- Build: **passes** (`tsc --noEmit` + Vite).
- Suite: **35/35 PASS** (all 35 checks), 0 failures, **0 page errors**. Final state at Low: 1,877 meshes, 5 fps in SwiftShader (not representative). Re-run once more on the final committed tree (`d6f637f`) after the last High-only edits: same 35/35 PASS, 0 page errors.
- Preset under test: **Low** (`?lowfx=1`), which is the old lowfx path
  (no shadow map, no post pipeline, no PBR, 2.2× scaling). Low still
  reproduces the old lowfx behaviour; v5 scene counts at Low are
  1,877 meshes / 416 materials (v4: 1,872 / 411) and real-GPU FPS is
  unchanged (59.2 vs 59.7).
- Preserved: steering screen-direction cases, autopilot NET == gross,
  lane metric, profile persistence/keybinds, fuel/repair/rest, fines,
  cargo/fatigue itemisation, cab camera, `__tts` hooks.
- The suite also regenerates `p0-settings.jpg`, the `p1-*` shots and the
  `fix-steer-*` frames; those are committed with the v5 screenshots.

Headless SwiftShader FPS is not representative (see §6); do not read the
suite’s FPS counter as a real-GPU budget.

## 9. Files changed

- `src/quality.ts` (new): preset resolution, URL/profile override, flags.
- `src/sky.ts` (new): sky canvas, sun disc, procedural cube environment.
- `src/scenery.ts` (new): dense vegetation/grass/rocks/furniture/facades/
  harbour/temple detailing (thin instances + merges).
- `src/textures.ts`: PBR normal/ORM pipeline, generated-asset integration,
  PBR builders, window glass, foam, plate, metal/grass-tuft materials,
  seeder/fallback discipline.
- `src/main.ts`: quality gating, shadows + missing scene-component import,
  SSAO2, environment, fill lights, sky, brake/indicator wiring, state
  counters.
- `src/truck.ts`: PBR paint/glass/chrome/tyres, closed cab front, decals,
  contact/arch shadows, plates, brake/indicator glow, interior.
- `src/world.ts`: PBR/water/foam integration, scenery call, metal
  guardrail, ocean texture animation.
- `src/profile.ts`, `src/hud.ts`: persisted quality setting + Settings UI.
- `scripts/capture-v5.mjs` (new): real-GPU same-angle/scenery screenshots.
- `docs/screenshots/v5-*`: 8 shots + 4 v4/v5 comparison pairs.
- `README.md`: v5 section, quality docs, counts, performance caveat.
