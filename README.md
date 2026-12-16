# Taiwan Truck Simulator — 臺灣貨運模擬器

An original, ETS2-*inspired* 3D truck-driving game set in East Taiwan,
built with **Babylon.js + TypeScript + Vite**. You haul freight between
eight depots on two real corridors — the 台11線 Pacific-coast highway and
the 台9線 Rift Valley highway, joined by mountain cross-links — for a
fictional carrier （榮聯貨運 RONGLIAN FREIGHT). All trucks are fictional
COE tractors (no real brands or logos); the world, trucks, audio and
textures are procedural or generated in-repo.

![Ta11 coast, Phase 5c still](docs/screenshots/p5c-world-01-ta11-coast.jpg)

## Run it

```sh
npm install
npm run dev -- --port 5174   # dev server → http://127.0.0.1:5174/
```

The committed `vite.config.ts` defaults to port 5173 (preview 4173); the
`--port 5174` flag above overrides it for a single run.

Production build, unit tests and verification:

```sh
npm run build        # tsc --noEmit + vite build → dist/ (Babylon triggers the usual >500 kB chunk warning)
npm test             # node:test suites under tests/ (tsx)
```

Headless browser verification (system Chrome via CDP; each harness starts
its own server on a free port, never 5173):

```sh
node scripts/verify-headless.mjs   # Phase 0+1 core loop, Low preset, port 4173 preview
node scripts/verify-phase0.mjs     # multi-preset budgets + rebuild stills
node scripts/verify-phase1.mjs     # road graph / terrain / traffic budgets + stills
node scripts/verify-phase2.mjs     # physics / drivetrain / coupling QA + stills
node scripts/verify-phase3.mjs     # GLB rig, cockpit, RTT mirrors, subpath check + stills
node scripts/verify-phase4.mjs     # career, docking, traffic, signals QA + stills
node scripts/verify-phase5.mjs     # lighting / day-night / rain QA + stills
node scripts/verify-phase6.mjs     # multi-leg career, bank, POI, saves QA
node scripts/playtest-phase6.mjs   # first-hour playtest: drives every depot, full job, remap, pad, quality cycle
```

**`/subpath/tts/` serving check:** phases 3–5 harnesses build with
`vite build --base ./` and serve `dist/` strictly under `/subpath/tts/`,
asserting zero HTTP 404s for every GLB, WAV, ENV, JS and WASM asset. To
check manually: build with `--base ./`, place `dist/` at
`<server-root>/subpath/tts/`, serve `<server-root>`, and open
`/subpath/tts/` — relative asset paths must resolve with no 404s.

Optional URL parameters:

| Parameter | Effect |
|---|---|
| `?quality=low\|medium\|high` | Graphics preset for this boot (overrides the persisted setting) |
| `?lowfx=1` | Legacy alias for `?quality=low` |
| `?start=1` | Skip the start screen |
| `?autopilot=1` | Start game with the debug autopilot driving the current job |
| `?cam=cab` | Start in a named camera (e.g. `cab`, `chase`, `leanout`) |
| `?depot=hualien` | Teleport to a depot (`hualien`, `fengbin`, `chenggong`, `taitung`, `fenglin`, `guangfu`, `yuli`, `chishang`) |

## Graphics presets & performance budgets

Presets resolve once at boot: `?quality=` → legacy `?lowfx=` → persisted
profile → **Medium** (`src/quality.ts`). Changing the preset in Settings
persists it and takes effect on reload (**Apply & Reload** button).

| | Low | Medium (default) | High |
|---|---|---|---|
| Materials | legacy non-PBR path | PBR + environment reflections | PBR + environment |
| Shadows | none | CSM, 2 cascades, 1024² | CSM, 3 cascades, 1536² |
| Post | none, 2.2× hardware scaling | ACES + bloom + 3D LUT + FXAA | + half-res SSAO2 |
| Scenery | sparse | dense (foliage, furniture, props) | dense |

Budgets enforced by the verify harnesses at checked poses: **< 350 draw
calls** and **< 90 materials**; hero tractor+trailer rig ≤ 25 draws;
at most one mirror RTT pass per frame. Final Phase-6 tree measurements:
80–86 materials across presets/poses, 209–275 draws at typical checked
Medium/High poses, High depot pose under 350. Headless/software-GPU FPS
is not representative of real hardware — use Low on weak GPUs.

## What's in the game

### World — road graph & terrain

- A measured **29,987 m (22 nodes, 24 edges)** directed road graph
  (`src/world/roadGraph.ts`, `src/world/eastTaiwanMap.ts`) with an A*
  router: 台11線 coast (Pacific on your left heading south), 台9線 Rift
  Valley, north/south connectors, the 台11甲 Guangfeng mountain pass and
  台30線 Yuchang highway with the 620 m 玉長隧道. Per-edge speed limits
  (50–80 km/h), elevation grades, bridges and junction geometry included.
- **8 depots** — Hualien Port, Fengbin, Chenggong Harbour, Fugang/Taitung
  （花蓮港/豐濱/成功漁港/富岡・臺東） on 台11線 and Fenglin, Guangfu, Yuli,
  Chishang （鳳林/光復/玉里/池上） on 台9線 — plus 4 roadside fuel stations.
- Terrain is generated per **360 m chunk** (`chunkStreamer.ts`) from an
  analytic terrain field: splat terrain, paddies, rocky coast, procedural
  ocean and shoreline, tunnel cutouts, landmarks （三仙台 bridge,
  東河橋， 秀姑巒溪橋， Chishang rice valley, Shitiping terrace).
- **15 towns** with street-front shophouse rows (arcade awning,
  pilasters, sign band, plinth) along each town edge; scattered blocks
  keep ≥ 11 m road clearance. 3 night markets, 4 rest areas.
- Route Advisor (F3/Tab), GPS minimap and a world map (M) with
  explored-road tracking (`exploredEdges` in the profile).

### Truck — physics, drivetrain, GLB rig, cockpit

- **Fixed-120 Hz sprung vehicle physics** (`vehiclePhysics.ts`):
  suspension and cab air-ride, speed-sensitive steering, SAT-OBB
  collision, physical fifth-wheel coupling (**T** couples/uncouples —
  bobtail driving works), trailer articulation/off-tracking/jackknife.
  Havok (WASM, `@babylonjs/havok`) is genuinely loaded for world bodies
  and knockable props (cones, crates, barrels); the vehicle itself uses
  the documented custom constraint solver — see Limitations.
- **Drivetrain** (`drivetrainModel.ts`): baseline 13 L turbo-diesel,
  460 hp / 2,250 Nm, 625 RPM idle, 2,200 RPM redline, ~90 km/h governor;
  12-speed box (14.94 crawler → 0.78 overdrive, 2 reverse, 3.42 final
  drive), 3-stage retarder/exhaust brake, air-brake reservoir with
  low-pressure warning, parking brake, brake-hold latch (no creep),
  cruise control, auto / sequential transmission modes.
- **GLB hero rig** (`public/models/`, 8 GLBs, hero rig = 22 draws):
  `coe-tractor`, `coe-cab-interior`, four 40 ft trailers — reefer,
  container, flatbed, tipper (cargo-matched, overridable in Settings) —
  plus freight-container and kilometre-post props. The tractor is
  LHD (left-hand drive, Taiwan spec).
- **3D cockpit & mirrors:** full interior with working displays
  (gauges, GPS — `cockpitDisplays.ts`), ETS2 cameras **1–6**
  (cab / chase / parking / roof / hood / lean-out reverse cam) plus a
  **C** cycle, ±110° look-around (mouse drag / right stick, **R**
  re-centre), seat position + FOV adjustment (F4, persisted). Exterior
  mirrors are real **render-target (RTT)** textures (main + wide, both
  sides, staggered scheduler ≤ 1 pass/frame); **F2** toggles virtual HUD
  mirrors reusing the same textures. On Low, 3D RTT mirrors fall back to
  a reflective material unless F2 HUD mirrors are on.
- **Audio** (`AudioEngine`, 12 generated WAVs in `public/audio/`):
  layered sampled diesel loop bank (idle/low/mid/high/load by RPM and
  throttle), retarder growl, shift clunk, fifth-wheel clank, air-brake
  hiss, air horn, speed-scaled road hum, coastal ocean surf, tunnel
  low-pass/echo. Volume + mute (persisted) in Settings.

### Career — jobs, docking, garage, economy

- **Freight Market (J):** browse/filter contracts (freight vs quick-job
  boards vary by depot) from a 20-cargo East-Taiwan catalog, with
  modifiers (cold-chain, fragile, urgent, heavy, high-value, oversize),
  masses, distances and pay estimates. **Multi-leg contracts** chain
  2–4 legs through successive depots with per-leg deadlines — express
  legs pay a bonus for beating the deadline, late legs are penalised,
  and cargo damage is settled as an insurance-style claim on top of the
  legacy pay penalty. Cargo classes are **level-gated** (fragile/heavy
  L2, cold-chain L3, oversize L6). XP, driver level and a 5-tree skill
  system (long-distance, high-value, fragile, urgent, eco-driving).
- **Docking:** at delivery choose ① skilled reverse-bay (physical
  alignment tolerances, perfect-dock bonus), ② easy pull-through, or
  ③ auto-skip; Esc dismisses the choice. Loading/unloading requires
  being stopped in the correct depot zone — driving through never counts.
- **Garage (F5):** engine upgrades (380 eco / 460 stock / 540 / 620 hp,
  up to 3,050 Nm), optional 16-speed splitter gearbox, 5 cab paints,
  3 accessories (roof lightbar, bullbar, sun visor); torque/fuel effects
  are applied live. Whole-truck models (key **7**, Career modal):
  Formosa 460 (stock), Valley Runner 380, Alishan 540, Pacific King 620
  with trade-in (65% of list, age-adjusted). All models share the same
  COE cab mesh — they differ in specs only.
- **Bank & monthly economy (7):** loans up to NT$2,000,000 at
  1.5%/month; every 30 driving-days a month-end bill lands — insurance
  NT$4,500/truck, depot fees NT$3,000/owned garage, loan interest, hired
  driver wages. Hire up to 4 drivers (a monthly income/wage simulation
  stub — hired drivers do not appear on the road). 14 achievements.
- **Sim consequences** (`src/sim.ts`, all tunables in `SIM_CONFIG`):
  350 L tank (base NT$30/L, ±12% deterministic per-station price),
  hold-to-refuel/repair/rest at service zones (incl. rest areas),
  tow NT$1,500 with 60 L when empty, truck/cargo damage from impacts,
  fatigue (100% per 20 min; −10% pay at 100% until rested). Delivery
  summaries itemise gross − damage claim − fines − fatigue = NET.

### Traffic, police, enforcement

- **Living two-way traffic** (`trafficSystem.ts`, IDM car-following):
  40 (Low) / 48 (Medium) / 54 (High) vehicles — sedans, blue trucks,
  buses, dump trucks and helmeted scooters in the slow lane — with brake
  lights and turn signals. **6 signalised junctions**
  (`trafficLights.ts`); running a red light costs NT$1,800.
- **Speed cameras (6)** with visible gantries (wall-mounted inside the
  tunnel): limits 80/80/50 （都蘭）/80/80/60 （玉長隧道）. Exceeding a limit
  by >10 km/h sustained >2 s inside the 58 m zone draws one fine per
  pass: NT$1,200 + NT$60 per km/h over, capped at NT$2,500.
- **Police checkpoints (3)** — Fengbin & Yuli (60 km/h), Yuchang east
  portal (50 km/h) — sustained speeding through triggers a pull-over
  with flashing lightbars. Two drive-through **toll** gantries charge
  NT$120 （壽豐） / NT$100 （東河） on entry. POI structures are merged
  vertex-colour draws to protect the budgets. HUD shows the speed-limit
  badge; there are no physical limit-disc sign meshes (see Limitations).

### Day/night & weather

- 24-hour sky with moving sun/moon, star dome and dusk colours
  (`src/sky.ts`); cycle presets Day/Dusk/Night/Dawn (hard-coded **N**).
  Headlamps (**L**) are real spotlights. **Rain (F6)** adds a falling
  rain curtain, windshield droplets swept by the working wipers (**U**
  cycles off/intermittent/low/high), dimmed light, and wet grip down to
  0.80× at heavy rain; rain is suppressed inside the tunnel.

### Save profiles

- **Profile v3** in `localStorage`: `tts-profile-v3` (mirrored to the v2/v1
  keys for legacy tooling), slot index `tts-profiles-index-v3`, slots at
  `tts-profile-slot-<id>`. v1/v2 saves migrate into the default slot;
  corrupt data sanitises field-by-field and can never brick the game.
- Multiple named career slots, created/switched/deleted from the Career
  modal's **Saves** tab; switching, creating or importing a slot persists
  and auto-reloads. **JSON export/import** (download + paste) lives there too.
- Auto-saves at every delivery and every multi-leg stop, on rest
  completion, at month-end, and on settings/vehicle changes — not per frame.
- Stored: money (new career NT$5,000), lifetime stats, XP/level/skills,
  garage, explored roads, vehicle state, settings, keybinds, and Phase-6
  bank/trucks/hired-drivers/achievements/tutorial progress.

## Controls

Defaults below are the shipped `DEFAULT_KEYBINDS` (`src/profile.ts`);
**arrow keys always work** for throttle/brake/steering regardless of
rebinding. Keyboard and gamepad inputs merge each frame.

| Action | Keyboard (default) | Gamepad (W3C standard) |
|---|---|---|
| Steer | `A`/`D` or `←`/`→` | Left stick ←/→, D-Pad ←/→ |
| Throttle | `W` / `↑` | RT/R2 (7, analog) |
| Brake / reverse | `S` / `↓` (hold at standstill = reverse) | LT/L2 (6, analog) |
| Handbrake | `Space` | B/Circle (1, hold) |
| Couple / uncouple trailer | `T` | — |
| Retarder stage +/− | `B` / `V` | X/Square (2, cycle) |
| Cruise control (toggle / +5 / −5) | `K` / `=` / `-` (`PgUp`/`PgDn` too) | D-Pad ↑/↓ (12/13) |
| Transmission auto/seq · shift up/down | `G` · `LShift`/`L-Ctrl` (`RShift`/`R-Ctrl` too) | D-Pad ↑/↓ in sequential mode |
| Signals L/R · hazards | `[` / `]` · `X` | LB/L1 (4) / RB/R1 (5) |
| Lights · wipers | `L` · `U` | — |
| Cameras 1–6 · cycle · look centre | `1`–`6` · `C` · `R` (mouse-drag / right-stick look) | Y/Triangle (3) · R3 (11) |
| HUD mirrors · seat/FOV · photo | `F2` · `F4` · `F` | — |
| Time-of-day preset · rain on/off | `N` · `F6` (hard-coded) | — |
| Freight Market · Garage · Career/Bank | `J` · `F5` · `7` | — |
| Route Advisor mode/tab · world map | `F3` / `Tab` · `M` | — |
| Interact (load/unload, hold = fuel/repair/rest) · start/confirm | `E`/`Enter` (hold) | A/Cross (0, tap or hold) |
| Horn (hold) · mute | `H` · `N` (rebindable) | L3 (10, hold) |
| Reset truck to road · pause/settings | `Backspace` · `P`/`Esc` | Back/Share (8) · Start/Menu (9) |

Note the two shipped overlaps: `N` is both the default mute bind and the
hard-coded time-of-day cycle, and `H` is horn (held) yet also toggles the
simplified cab HUD on key-down (restore button appears on screen). Both
are rebindable/recoverable in Settings.

**Remap:** pause (`P`/`Esc`) → Settings → click any binding → press a key
(`Esc` cancels; `KeyboardEvent.code` stored). The gamepad mapping is a
fixed W3C-standard layout (shown as a table with live pad status in
Settings) and is **not** remappable; pad deadzone (0.06–0.25, default
0.12) and steering-curve sliders are the tuning surface. Touch controls
appear automatically on touch devices.

## Screenshot gallery

Phase 5c final stills (same-pose set, `scripts/capture-phase5c.mjs`):

![Coastal Ta11](docs/screenshots/p5c-world-01-ta11-coast.jpg)
![Ta9 valley](docs/screenshots/p5c-world-02-ta9-valley.jpg)
![Mountain pass](docs/screenshots/p5c-world-04-mountain-pass.jpg)
![Tunnel](docs/screenshots/p5c-world-05-tunnel.jpg)
![Bridge](docs/screenshots/p5c-world-06-bridge.jpg)
![Depot](docs/screenshots/p5c-world-07-depot.jpg)
![Cab interior & mirrors](docs/screenshots/p5c-view-01-cab-interior-mirrors.jpg)
![Tractor front 3/4](docs/screenshots/p5c-view-02-tractor-front34.jpg)
![Container trailer](docs/screenshots/p5c-view-05-trailer-container.jpg)
![Flatbed trailer](docs/screenshots/p5c-view-06-trailer-flatbed.jpg)
![Ocean shore](docs/screenshots/p5c-extra-ocean-shore.jpg)
![Tunnel interior](docs/screenshots/p5c-extra-tunnel-interior.jpg)

Phase 6 (`scripts/capture-phase6.mjs`, `scripts/playtest-phase6.mjs`):

![Menu](docs/screenshots/p6-menu.jpg)
![Tutorial](docs/screenshots/p6-tutorial.jpg)
![Multi-leg job board](docs/screenshots/p6-job-board-multi-leg.jpg)
![Gas station](docs/screenshots/p6-gas-station.jpg)
![Shophouse town street](docs/screenshots/p6-playtest-shophouses.jpg)
![Night market](docs/screenshots/p6-night-market.jpg)
![Speed camera gantry](docs/screenshots/p6-speed-camera.jpg)
![Police stop](docs/screenshots/p6-police-stop.jpg)
![Save screen](docs/screenshots/p6-save-screen.jpg)

Earlier phases have their own still sets in `docs/screenshots/`
(`p1-`…`p4-`, `p5-`/`p5b-`, v2–v7 graphics sets).

## Project structure

```
index.html                  canvas + page shell
vite.config.ts              dev 5173 / preview 4173 (build target es2020)
src/main.ts                 engine/scene boot, pipeline, Havok, GLB load, key handling, __tts hooks
src/systems/simSession.ts   gameplay session: input merge, autopilot, sim, POI/economy wiring
src/systems/interfaces.ts   subsystem interfaces
src/world.ts                world assembly/glue (terrain, ocean, roadside kit)
src/world/                  roadGraph, eastTaiwanMap, chunkStreamer (360 m), terrainField/System,
                            roadMeshBuilder, foliageSystem, oceanSystem, trafficSystem,
                            trafficLights, poiSystem
src/truck.ts                COE tractor + articulated trailer meshes, coupling, wipers/lights
src/truck/                  mirrorSystem (RTT + F2 HUD), cockpitDisplays, trailerVariants
src/physics/                vehiclePhysics (120 Hz sprung model), drivetrainModel, obbCollision,
                            steeringCurve
src/career/                 economy, freightMarket, garage, dockingController, phase6 (bank/trucks/…)
src/ui/                     freightMarketModal, garageModal, careerModal, dockingModal, routeAdvisor
src/jobs.ts                 job state machine incl. multi-leg contracts & settlement
src/hud.ts                  DOM HUD, settings/keybind UI, minimap, world map, touch controls
src/gamepad.ts              W3C standard-mapping gamepad reader (+ simulated-pad hook)
src/audio/audioEngine.ts    layered diesel/ambience sample mixer
src/engine/                 assetManager (GLB), cameraRig (1–6 + C), renderPipeline (CSM/ACES/SSAO),
                            materialRegistry, meshOptimizer, signAtlas, weatherSystem, coords, drivetrain
src/sky.ts, src/textures.ts, src/sim.ts, src/quality.ts, src/profile.ts, src/havok.ts
public/models/              8 GLBs (tractor, cab interior, 4 trailers, container, km-post)
public/audio/               12 generated WAV loops/effects   public/env/  .env IBL + LUT
public/textures/generated/  Carbon texture set (+ procedural fallbacks in src/textures.ts)
scripts/                    verify-headless, verify-phase0…6, capture-phase5b/5c/6, playtest-phase6,
                            probe-wedge/probe-p6, generate-{audio-bank,env-assets,hero-glbs,p0-glb}
tests/                      coords, roadGraph, physics, drivetrain, materialRegistry, phase3…6
docs/screenshots/           all verification stills        docs/*.md  realism research + graphics reports
```

## Verification (final Phase-6 tree, HEAD `a3653b3`)

Unit tests: **64/64** (`npm test`, 25 suites). Browser harnesses on the
final tree: verify-headless 41/41 · verify-phase1 61/61 · verify-phase2
28/28 · verify-phase3 24/24 (incl. `/subpath/tts/` zero-404) ·
verify-phase4 26/26 · verify-phase5 17/17 · verify-phase6 33/33 ·
playtest-phase6 27/27 — 0 page errors throughout. `verify-phase0.mjs`
ships with the harness set but was not part of the Phase-6 sign-off run.
Debug/test hooks live at `window.__tts` (`state()`, `start()`,
`setAutopilot`, `teleportToDepot/Service/SpeedCamera/Poi`,
`debugSetSim`, `simulatePad`, `sampleMirrors`, `snapshot`, …).

## Known limitations

- **Physics split:** Havok powers world bodies and props; the truck uses
  the custom fixed-step constraint/spring-damper solver (a full Havok
  wheel-raycast articulated-trailer vehicle was not stable enough).
  Collisions are OBB/circle approximations — no deformation.
- **Shared cab mesh:** all four buyable truck models and all garage
  engines share the one COE cab GLB; differences are specs (hp, torque,
  fuel, price), not bodywork.
- **Fixed gamepad layout** (W3C standard, not remappable); graphics
  presets apply at boot/reload (Apply & Reload button guides this).
- **Stubs by design:** insurance is a monthly premium line (no separate
  policy purchase); hired drivers are a monthly income/wage simulation,
  not road AI; autopilot is a debug/QA aid with no player-facing button,
  and a wrong-way U-turn start is still slow (mitigated, not solved).
- **No physical speed-limit discs** — limits are shown by the HUD badge
  and road signs; cameras themselves have visible gantries.
- Freight/quick board availability varies by depot (depot-index parity),
  so not every depot lists quick jobs.
- Distances are compressed: the graph is 29,987 world metres presented
  on a shown-km scale. Foliage cards read flat at close range.
- Two default-key overlaps (`N`, `H`) — see Controls.

## Phase history

Earlier v2–v7 graphics passes (`b221ddb`…`d9da525`) predate the phased
rebuild below and were superseded in places by Phases 3/5.

| Phase | What landed | Commits |
|---|---|---|
| 0 | Profiles/settings/rebind/photo (`355eef8`), then rebuild: LH coords + LHD cab (`5c91092`), GLB/PBR pipeline (`8e84170`), ACES/CSM pipeline (`21eeabc`), modular decomposition (`62e2792`), sign atlas + batching (`ed3c092`) | `355eef8`, `5c91092`–`ed3c092` |
| 1 | Fuel/damage/fines/fatigue sim (`a7049d0`); East-Taiwan RoadGraph + A* + tunnel/bridges (`924c302`), 360 m chunk streaming, 8 depots, GPS/world map (`0710d8f`), terrain polish + QA (`aed145e`) | `a7049d0`, `924c302`–`aed145e` |
| 2 | 120 Hz sprung physics + 12-speed drivetrain + SAT OBB (`3090e0a`), coupling/retarder/Havok props (`327bc73`), QA (`a92ace0`) | `3090e0a`–`a92ace0` |
| 3 | Hero GLBs + audio bank (`875fb4d`), 3D cockpit + RTT/F2 mirrors + ETS2 cams (`67f6657`), QA + subpath harness (`afc901c`) | `875fb4d`–`afc901c` |
| 4 | Freight Market, docking, garage, profile v2 (`853fc48`), IDM traffic + signals + Route Advisor (`80e3670`), QA (`0d6fd86`) | `853fc48`–`0d6fd86` |
| 5 | 24 h sky + CSM/ACES/SSAO (`e605ea2`), foliage/terrain/roads kit (`16dfc8d`), truck/weather remodel (`71bff35`), QA (`76a76d3`); 5b polish (`59d0979`–`810020d`); 5c polish incl. re-shot stills (`d486fc5`–`386eede`) | `e605ea2`–`386eede` |
| 6 | Core logic (`b525b52`), profile v3 + multi-slot saves (`a398c09`), multi-leg jobs (`23b9120`), POI world (`51287b4`), career/bank UI + police/tolls (`3969fff`), tests/harness (`6c796a4`, `4de3ebb`), POI/speedcam/shophouse fixes (`64868d9`–`9d9eac4`), playtest (`b3384b6`), final stills (`a3653b3`) | `b525b52`–`a3653b3` |

## Tech stack

Babylon.js core/loaders 7.x + `@babylonjs/havok` 1.3, TypeScript 5.5,
Vite 5 (`package.json`). No runtime assets beyond `public/`; fonts and
textures are system/procedural.
