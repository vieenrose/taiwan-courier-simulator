# Taiwan Truck Simulator — 臺灣貨運模擬器

An original, ETS2-*style* 3D truck-driving game set on a Taiwan-inspired
east-coast highway (台11線 style: 花蓮 → 豐濱 → 成功 → 臺東), built with
**Babylon.js + TypeScript + Vite**. All content is procedural (meshes and
canvas textures generated in code) plus a small synthesized Carbon texture
set under `public/textures/generated/` — no external art assets, no real
truck brands, no real logistics-company logos, no ETS2 assets. Invented livery:
**榮聯貨運 RONGLIAN FREIGHT · 東海岸冷鏈運輸**.

![Start screen](docs/screenshots/01-start-screen.jpg)

## How to run

```sh
npm install
npm run dev        # development server
```

Then open **http://127.0.0.1:5173/** in your browser (Vite prints the URL;
the port is pinned to 5173 in `vite.config.ts`).

Production build (also used for headless verification):

```sh
npm run build      # type-check (tsc --noEmit) + vite build -> dist/
npm run preview    # serves dist/ at http://127.0.0.1:4173/
```

Optional URL parameters:

| Parameter | Effect |
|---|---|
| `?quality=low / medium / high` | Graphics preset for this boot (overrides the persisted setting). Medium is the default: PBR materials + environment + 2048 shadows. High adds SSAO2 + 4096 shadows. |
| `?lowfx=1` | Legacy alias for `?quality=low` (the old lowfx path: no shadows/post/PBR, 2.2× render scale). The headless suite runs at this preset. |
| `?autopilot=1` | Starts the game and enables the debug autopilot (drives the current job). |
| `?cam=cab` | Start in cab camera. |
| `?start=1` | Skip the start screen. |
| `?depot=taitung` | Teleport the truck to a depot zone (`hualien`, `fengbin`, `chenggong`, `taitung`). |

## Controls

Keyboard and gamepad can be used **at the same time**; inputs are merged
each frame (stronger pedal demand / keyboard steering wins).

| Action | Keyboard | Xbox controller | PlayStation (PS4/PS5) |
|---|---|---|---|
| Steer | `A`/`D` or `←`/`→` | Left stick ←/→, or D-Pad ←/→ | Left stick ←/→, or D-Pad ←/→ |
| Throttle | `W` / `↑` | **RT** (button 7, analog) | **R2** (button 7, analog) |
| Brake / reverse | `S` / `↓` | **LT** (button 6, analog) | **L2** (button 6, analog) |
| Handbrake | `Space` | **B** (button 1, hold) | **Circle** (button 1, hold) |
| Interact (start game, confirm load/unload, next job) | `Enter` / `E` | **A** (button 0, tap) | **Cross** (button 0, tap) |
| Camera chase/cab toggle | `C` | **Y** (button 3, tap) | **Triangle** (button 3, tap) |
| Pause | `P` / `Esc` | **Menu** (button 9, tap) | **Options** (button 9, tap) |
| Reset truck to road | `R` | **Back** (button 8, tap) | **Share/Create** (button 8, tap) |
| Horn | `H` | **L3** (button 10, hold) | **L3** (button 10, hold) |
| Engine sound on/off | `M` | — | — |
| Photo mode (clean HUD + snapshot in pause menu) | `F` | — | — |
| Hold to refuel / repair / rest at a service zone | hold `E` / `Enter` | hold **A** / Cross | hold **Cross** |

**Steering direction is screen-relative.** `DriveInput.steer` is `+1` for
player LEFT (A / ← / stick left / D-Pad left) and `-1` for player RIGHT,
and `Truck.update` negates it into the front-wheel pivot angle: the front
wheel pivots use Babylon `rotation.y`, where positive points the wheels
screen-**right** in the chase view (Babylon is left-handed, so increasing
yaw rotates the nose toward camera-right); the steering-wheel rim applies
`-steerAngle` to `rotation.z`, so the rim turns the same way as the road
wheels. So a left key gives a **negative** `steerAngle` and a
**decreasing** yaw. Reverse is not a special case: the wheel angle still
follows the input, so backing up with left steer swings the nose right —
that is real-vehicle behaviour, not the playtest inversion (fixed
2026-12-14; see Verification).

Gamepad details (W3C *standard* mapping, `navigator.getGamepads()` —
Xbox controllers and DualShock 4 / DualSense all report this mapping):

- Steering stick has a ~0.18 radial deadzone, smoothing, and auto-centre;
  D-Pad ←/→ also steers. Steering angle is speed-sensitive (less lock at
  highway speed), like a real truck.
- Triggers are **analog** (progressive pedals), not on/off. Holding
  LT/L2 brakes progressively; **holding LT/L2 while stopped (or at very
  low speed) drives in reverse** — you will not get stuck.
- `gamepadconnected` / `gamepaddisconnected` show a short HUD notice with
  the pad id. If several pads are connected, the first one producing
  input is used.
- Rumble is attempted (guarded `try/catch`, silently skipped where
  unsupported) on collisions and on delivery success — works on Xbox and
  DualSense in Chrome.
- Touch controls (on-screen ◀ ▶ ▲ ▼ + handbrake) appear automatically on
  touch devices.

## Settings, save profile & photo mode (Phase 0)

Press `P`/`Esc` to pause — the pause panel is now a full **Settings**
panel. Everything below is stored in `localStorage` under the versioned
key **`tts-profile-v1`** (loaded defensively at boot: corrupt/partial data
falls back to per-field defaults, so a bad save can never brick the game)
and saved on delivery, purchases/repairs/refuels (Phase 1), settings
changes, and when the tab is hidden/closed — not every frame.

Profile contents:

- **Money (NT$)** — deliveries credit NET pay (Phase 1 itemises this);
  a fresh profile starts with NT$ 5,000. Reloading the page keeps your
  balance. Fuel, repairs and tow fees are deducted at the point of use.
- **Lifetime stats** — deliveries completed, total earnings, total
  distance (km, shown-scale) — summarised at the top of the Settings panel.
- **Settings** — volume slider + mute, default camera (chase/cab, applied
  next boot and immediately), **Graphics quality Low / Medium / High**
  (persisted; applies on reload, and the panel notes when it differs from
  the running preset). The legacy Low FX checkbox is kept and maps onto
  the same preset (Low = the old lowfx path); `?quality=` / `?lowfx=1`
  override the persisted value for one boot. Default is **Medium**.
  FPS counter on/off (small top-centre current/avg readout).
- **Keybinds** — click any binding in Settings, press a key to set it
  (`Esc` cancels; `KeyboardEvent.code` values are stored). Defaults are
  the original WASD layout, and the **arrow keys always work** for
  throttle/brake/steering regardless of rebinding. Actions: throttle,
  brake/reverse, steer left/right, handbrake, interact, camera, pause,
  reset-to-road, horn, mute, photo mode. Gamepad mapping stays the fixed
  standard mapping; the `__tts` test hooks are unaffected.
- **Vehicle state** — fuel litres, truck damage %, fatigue % (Phase 1).
- **Reset profile** — two-click confirm in Settings; restores all of the
  above to defaults.

**Photo mode:** press `F` (rebindable) or the Settings button to hide the
HUD/minimap/prompts for a clean shot; the on-screen bar offers a
**Snapshot PNG** download (canvas capture), `F`/`Esc` exits.

### Owner real-GPU baseline (Phase-0 acceptance input — please fill in)

Headless/SwiftShader FPS numbers cannot represent your machine. After
playing a few minutes, enable the FPS counter in Settings and record:

| Field | Your value |
|---|---|
| Device / CPU | |
| GPU | |
| Browser (+ version) | |
| Window resolution | |
| Low FX on/off | |
| FPS in town (depot area) | |
| FPS on open highway | |
| Gamepad model (if any) | |

## The job loop (ETS2 core)

1. You spawn parked in the pickup depot zone (花蓮貨運站). Stay stopped in
   the green zone for ~1.4 s (or press `E`/`Enter`/pad **A**) to load.
2. A destination depot is marked with a green beacon pillar, a minimap
   marker, a distance readout and a navigation arrow. Drive there.
3. Stop inside the destination's green zone for ~1.4 s (or confirm with
   Interact) to unload. **Wrong-depot zones and moving through a zone
   never complete a delivery** — you must be stopped in the right zone.
4. A delivery summary shows the cargo, route, payment in **NT$** (base +
   distance rate, plus a 準時獎金 on-time bonus if you are fast).
   Press `Enter`/`E` (or pad **A**) to accept the next job; the loop
   repeats with a new cargo （冷凍漁獲， 水泥， 砂石建材， 稻米， 冷鏈民生箱貨…),
   a new pickup depot and a new destination.

HUD: speed (km/h), gear + RPM, current job （phase, cargo, route,
distance), NT$ earned, minimap with depots/truck/target, directional
arrow to the target, off-road / wrong-way / collision warnings, and a
loading progress bar. Press `Esc`/`P` to pause, `C` (or pad **Y**) to
switch between chase camera and cab camera (cab camera hides the cab).

## Simulation consequences (Phase 1)

All tunables live in one block, `SIM_CONFIG` in `src/sim.ts` (also exposed
at `window.__tts.state().simConfig`):

| System | Tuning | Rules |
|---|---|---|
| Fuel | 350 L tank · NT$30/L · refuel 25 L/s | Consumption ≈28–38 L/100 km (shown-scale) at cruise, rising with RPM/throttle and heavier loaded. HUD shows litres + bar by the speed cluster; warning under 15%. Refuel by stopping in a marked service zone (every depot, plus the roadside 加油站） and **holding** Interact （`E`/Enter/pad A) — charged immediately. Empty tank: no acceleration; when stopped you are towed to the nearest depot for **NT$1,500** with 60 L. |
| Damage | NT$30 per truck-% · repair 25%/s | Collision closing speed → damage ( <5 km/h ≈0, hard hits up to 12%/hit, 1 s anti-scrape cooldown). Cargo damage accumulates (75% of truck damage) only while loaded. Repair by holding Interact at a depot service point, charged immediately, damage → 0. HUD shows 🔧 truck % + cargo % when >0. Cargo damage cuts that job's pay by that % (max 50%). |
| Fines | NT$600 + NT$80 per km/h over the limit | Signed 測速照相 + 速限 zones: town/depot approaches **40 km/h**, open highway **80 km/h**. Exceeding by >10 km/h sustained >2 s = one ticket per camera per pass (20 s cooldown, re-arms on exit), accrued to the current job. No police chase. |
| Fatigue | 100% per 20 min driving · rest 4 s | Driving accumulates fatigue % (thin bar under the speed cluster; LOWFX test boots run 2×). Rest at a depot service point by holding Interact 4 s → 0. ≥80%: subtle pulsing screen-edge vignette. At 100%: −10% on the next delivery until rested. |

**Itemised delivery summary:** gross pay (base + distance + any on-time
bonus) − cargo-damage penalty − fatigue penalty − speeding fines =
**NET credited to your profile money**. Fuel/repair/tow are already paid
at point of use, so nothing is double-counted. A clean run shows all
penalty lines as NT$0 with NET = gross.

Test-only debug hook (not gameplay):
`window.__tts.debugSetSim({fuel, dmg, cargoDmg, fatigue, money, speedKmh})`
sets sim values directly; `__tts.state()` reports `fuelLitres`,
`truckDamagePct`, `cargoDamagePct`, `fatiguePct`, `jobFinesNT`,
`accruedPenaltyNT`, `speedLimitKmh`, the service points and cameras.
`__tts.teleportToService(id)` / `__tts.teleportToSpeedCamera(id)` place
the truck at those points for testing.

Phase 0+1 screenshots (headless SwiftShader, `?lowfx=1` — not a real GPU):

![Settings panel with profile summary and keybindings](docs/screenshots/p0-settings.jpg)
![HUD fuel and fatigue bars, damage line, service prompt](docs/screenshots/p1-hud-fuel-fatigue.jpg)
![Roadside fuel station zone with hold-to-refuel prompt](docs/screenshots/p1-fuel-station.jpg)
![Itemised delivery summary: gross, cargo/fine/fatigue penalties, NET](docs/screenshots/p1-summary-itemised.jpg)
![Photo mode: clean HUD](docs/screenshots/p1-photo-mode.jpg)

Headless verification harness: `scripts/verify-headless.mjs` (system
Chrome via CDP against a 4173 preview; see Verification below).

## v6 graphics follow-up (current)

Neon judged the v5 stills "KEEP IMPROVING" and flagged: invisible cast
shadows, guardrail across the depot driveway, flat printed facades,
lollipop trees, oval cloud meshes, no readable shoreline, and several
props that were claimed but never photographed. v6 fixes those in
priority order; every claim below points at a committed screenshot.

**Shadows (the contradicted v5 claim).** The shadow map, caster
registration (1,887 meshes including thin-instanced trees) and receivers
were actually correct — a top-down experiment showed clear directional
shadows. They were invisible because the ambient stack (hemispheric +
environment + two fills) was as bright on horizontal surfaces as the sun,
and `shadowGen.darkness` was only 0.16. v6 makes the sun dominant
(intensity 4.0, hemi 0.30, environment 0.22, fills 0.18/0.10, darkness
0.07 High / 0.11 Medium; the 156 m truck-following ortho box in main.ts is
unchanged and was verified correct). Evidence: container, palm, bin and
truck shadows on the Fengbin apron in `v6-06-depot.jpg` (and at Medium in
`v6-15-medium-depot.jpg`), pole/yard shadows raking across the road in
`v6-08-low-sun.jpg`. SSAO2 is **kept and visible**: compare
`v6-13-ssao-on.jpg` vs `v6-13-ssao-off.jpg` — the container/deck contact
and the crate stack corners darken only with SSAO on (High only).

**Vegetation & terrain.** Sphere/disc/wedge canopies and box palm fronds
are gone at Medium/High: thin-instanced species now use alpha-tested
canvas foliage cards (leaf clusters with sky holes, two-sided lighting)
on tapered trunks with branch cylinders; the palm crown radiates nine
frond cards from a collar. Grass tufts, shrubs and boulders now respect
exclusion zones (road centreline lateral ≥ 8.6–10 m, depot pads, building
footprints, harbour quays, street-prop footprints), so nothing grows on
asphalt or aprons or through signs. The three delivered Carbon textures
are integrated (see Verification for seam notes).

**Buildings & placement.** Window modules are proud boxes with dark
reveal frames and separate sills (no coplanar planes); printed windows
are suppressed on the dense presets so facades are not flat prints;
shop signs snap to their building's local facade axis (the v5 sign sat
around the corner and was clipped) and window rows skip the sign band.
The guardrail now breaks at every depot driveway (`v6-06-depot.jpg`).
The green "riceCoast" boxes on the beach are deleted; inland paddies use
a planted-row paddy texture with earth bunds.

**Sky & shoreline.** The oval cloud meshes are deleted (cirrus is baked
into the sky texture). The shoreline now has a dark alpha-gradient
wet-sand band and thin alpha-blended foam ribbons at the waterline
(`v6-05-coastal-road.jpg`). Note: v6 found that `StandardMaterial.clone()`
cloned the foam DynamicTexture into an empty canvas, which is why the
v5 foam was invisible; the bands now share the source texture.

**Truck finish.** Cab-corner bevel strips and steer-fender lips, a
brighter emissive cabin (dash/seats/dome light behind the glass), and
additive brake-light halos. The windshield itself needed a real fix:
as a PBRMaterial the painted interior-hint panel rendered pure black in
backlit angles on every preset despite a light texture and emissive map
(measured in-page); it is now an unlit StandardMaterial sampling the same
canvas, so the seats/wheel/dash hint reads in `v6-01-cabfront.jpg`.
Brake lamps glow under held brakes in `v6-12-brake.jpg`.

**Props integrity.** Bus shelter （公車站 sign), betel-nut stand （檳榔
sign), both vending machines (lit faces), produce stalls, harbour
quay/boats/fish crates/nets/buoys and temple lions/lanterns/burner are
staged where the capture script actually photographs them:
`v6-10-street-props.jpg`, `v6-14-street-props-close.jpg`,
`v6-09-harbour.jpg`, `v6-11-temple.jpg`.

Same-angle comparisons (left: v4, right: v6 — v4 camera offsets and
locations reproduced, including the 五金 shop and the Fengbin rear 3/4):

![v4 vs v6 cab front](docs/screenshots/v6-compare-front.jpg)
![v4 vs v6 front 3/4](docs/screenshots/v6-compare-front34.jpg)
![v4 vs v6 side profile](docs/screenshots/v6-compare-side.jpg)
![v4 vs v6 rear 3/4](docs/screenshots/v6-compare-rear34.jpg)

v6 scenery (High unless noted, real-GPU headless Chrome, HUD/traffic
hidden; capture script `scripts/capture-v6.mjs`):

![Coastal road, wet sand and foam](docs/screenshots/v6-05-coastal-road.jpg)
![Fengbin depot: shadows, open driveway](docs/screenshots/v6-06-depot.jpg)
![Village 五金 facade: sign unclipped, recessed windows](docs/screenshots/v6-07-village.jpg)
![Low-sun street shadows](docs/screenshots/v6-08-low-sun.jpg)
![Harbour quay, boats, crates, nets](docs/screenshots/v6-09-harbour.jpg)
![Street props](docs/screenshots/v6-10-street-props.jpg)
![Temple props](docs/screenshots/v6-11-temple.jpg)
![Brake lights held](docs/screenshots/v6-12-brake.jpg)
![SSAO on (High)](docs/screenshots/v6-13-ssao-on.jpg)
![SSAO off (High)](docs/screenshots/v6-13-ssao-off.jpg)
![Depot at Medium](docs/screenshots/v6-15-medium-depot.jpg)

Truck beauty angles: `docs/screenshots/v6-01-cabfront.jpg`,
`v6-02-front34.jpg`, `v6-03-side.jpg`, `v6-04-rear34.jpg`. The capture
script is `scripts/capture-v6.mjs` (real-GPU headless Chrome on port
4185/9388, HUD hidden, traffic and gameplay zone beacons disabled). It is
documentation only and does not affect gameplay.

## v5 graphics pass (superseded by v6)


The v5 pass targets a visible quality jump at the same camera angles while
keeping the Low preset identical to the old lowfx path (the headless suite
still runs there). Highlights: a procedural PBR pipeline (Sobel luminance →
normal map, luminance/mask → ORM roughness) on the major surfaces, generated
Carbon albedos integrated with downsizing/seam blending and procedural
fallbacks, ~3× denser roadside scenery via thin instances, real shadow maps
(the missing Babylon `ShadowGeneratorSceneComponent` import was the reason
v1–v4 rendered none), a procedural sky + sun disc + cube environment, SSAO2
on High, and PBR truck paint/glass/chrome/tyres with a closed cab front,
shut-line/grime decals and a visible cabin interior. See the Verification
section for counts, FPS and the 35-check suite result.

Same-angle comparisons (left: v4, right: v5):

![v4 vs v5 cab front](docs/screenshots/v5-compare-front.jpg)
![v4 vs v5 front 3/4](docs/screenshots/v5-compare-front34.jpg)
![v4 vs v5 side profile](docs/screenshots/v5-compare-side.jpg)
![v4 vs v5 rear 3/4](docs/screenshots/v5-compare-rear34.jpg)

v5 scenery (High, real-GPU headless Chrome, HUD/traffic hidden):

![Coastal road with density, guardrails and sea](docs/screenshots/v5-05-coastal-road.jpg)
![Chenggong depot with facade detail and yard](docs/screenshots/v5-06-depot.jpg)
![Village storefront: window recesses, awnings, shop sign](docs/screenshots/v5-07-village.jpg)
![Low-sun mood: sun disc, water reflection and shore](docs/screenshots/v5-08-low-sun.jpg)

Truck beauty angles: `docs/screenshots/v5-01-cabfront.jpg`,
`v5-02-front34.jpg`, `v5-03-side.jpg`, `v5-04-rear34.jpg`. The capture
script is `scripts/capture-v5.mjs` (real-GPU headless Chrome on port
4185/9388, HUD hidden, traffic and gameplay zone beacons disabled). It is
documentation only and does not affect gameplay.

## The world

A closed-loop circuit based on the 台11線 east-coast highway sequence
southbound （花蓮/吉安 → 鹽寮 → 磯崎 → 豐濱 → 石梯 → 長濱 → 三仙台 → 成功 →
東河 → 都蘭 → 富岡/臺東； distances/scenery compressed, order and names
kept, Traditional Chinese + pinyin on signs, 台11線 route badging and
里程牌 km posts). Right-hand traffic: heading south the Pacific is on
your left (east) and the coastal mountains on your right (west).

Procedural scenery includes: curved asphalt road with edge lines and a
dashed centre line, W-beam guardrail on the ocean-side shoulder, utility
poles, warning signs （落石注意 / 測速照相 / 彎路注意）, ocean and sand shore,
rice paddies, green coastal mountains, trees and coastal rocks, town
buildings with Traditional-Chinese shop signs （麵店， 書店， 雜貨， 藥局…),
a convenience store （便利商店， generic), a red-and-gold temple （媽祖廟）
with lanterns, a generic fuel stop （加油站）, and a 三仙台-style multi-arch
bridge landmark over the water. The v5 pass adds thin-instanced broadleaf /
acacia / betel-palm species, roadside grass and dry-weed tufts, coastal
boulders, white delineator posts with red reflectors, lane reflector studs,
two bus shelters, a betel-nut stand, vending machines, produce stalls,
harbour quays/boats/crates/nets/buoys near 成功 and 富岡, and window
recesses/AC units/awnings/water tanks on the town facades. Four freight depots （花蓮 / 豐濱 / 成功 /
臺東貨運站） each have a warehouse with roller door and name sign, concrete
apron, weighbridge （地磅）, loading zone, pallets, crates, barrels,
containers, and (at the fishing depots) a forklift.

Traffic: four cars/vans drive the loop in the opposite lane and slow
behind you; parked cars and scooters sit in towns; a taper of traffic
cones narrows one lane on the route (cones can be knocked over).

![台11線磯崎 sign](docs/screenshots/02-road-sign.jpg)
![Trailer livery](docs/screenshots/03-trailer-livery.jpg)
![Fengbin depot](docs/screenshots/04-depot.jpg)
![Temple](docs/screenshots/05-temple.jpg)
![Delivery summary](docs/screenshots/06-delivered.png)

## The truck

A fictional Japanese cab-over （平頭/COE) tractor in the proportions of
the Hino 700 / FUSO Super Great / UD Quon class — flat tall cab, big
windshield, mirrors, sun visor, roof air deflector, sleeper pod, roof
marker lights, **no badges or brand names anywhere** — pulling a
semi-trailer （聯結車） with fictional 榮聯貨運 livery. Front wheels steer
visually and all wheels spin; the trailer articulates naturally (it
off-tracks in corners and can jackknife if you reverse carelessly).

### Physics: Havok + documented vehicle fallback

- **Havok is genuinely loaded and used**: the WASM is loaded from the
  `@babylonjs/havok` npm package (`src/havok.ts`, fetched via Vite's
  `?url` handling of the package's `.wasm` export; it is emitted to
  `dist/assets/HavokPhysics-*.wasm` by the build) and Babylon Physics V2
  is enabled for the scene. Havok powers the static ground body and
  dynamic props (depot crates, barrels and the road-work cones, which
  can be knocked over and tumble).
- The **vehicle itself uses a documented custom arcade constraint**
  (`src/truck.ts`): a kinematic bicycle model for the tractor
  (speed-sensitive steering, heavy-truck engine/brake/drag curves,
  trailer-friendly top speed) plus an articulated-trailer constraint
  (trailer axle held a fixed kingpin distance from the fifth wheel,
  rolling along its own heading). A full Havok joining/wheel-raycast
  vehicle with an articulated trailer proved impractical to make
  stable and drivable for this MVP, so Havok handles the world/props
  and the truck uses the constraint model. If Havok fails to load, the
  game logs a warning and continues with the custom vehicle physics
  (props then fall back to simple animation).

## Project layout

```
index.html          canvas + page shell
src/main.ts         engine/scene/camera/lights, main loop, input merge, autopilot, debug hooks
src/world.ts        台11線 loop road, terrain/ocean, depots, towns, temple, signs, traffic, cones, bridge
src/truck.ts        COE tractor + articulated semi-trailer meshes and vehicle model
src/jobs.ts         job loop state machine (pickup -> deliver -> summary), payments, wrong-zone guards
src/hud.ts          DOM HUD: start screen, job panel, dashboard, minimap, summary, touch controls
src/gamepad.ts      Gamepad API reader (standard mapping, deadzone, edge actions, rumble, sim hook)
src/havok.ts        Havok WASM loading + Physics V2 enablement (with fallback)
src/textures.ts     procedural canvas textures (asphalt, grass, buildings, signs, trailer livery)
docs/taiwan-realism-research.md   Taiwan realism research brief used for the route/culture details
docs/screenshots/   verification screenshots
```

## Verification (actually run)

- `npm install` ✅, `npm run build` ✅ (type-checks clean; note the
  expected "chunk larger than 500 kB" Vite warning from Babylon.js).
- Browser-tested in headless Chrome (SwiftShader WebGL2) against the
  production preview build:
  - **Full job loop driven end-to-end by the debug autopilot**
    (pure-pursuit lane following in the normal input path — not a
    teleport): spawned at 華蓮， loaded, drove the loop to 豐濱 staying
    in lane (lateral ≈ −2 to −4 m), stopped in the delivery zone,
    earned **NT$ 2,430**, summary shown, `Enter` accepted the next job.
  - Manual keyboard driving （起動/accelerate/stop/reverse), cab camera
    toggle, pause — all work. Wrong-depot stops do **not** complete a
    delivery (asserted in the pad test below).
  - **Gamepad**: no physical Xbox/PlayStation pad was available in the
    test environment, so the mapping is verified in code plus with the
    built-in **simulated-pad hook** (`window.__tts.simulatePad(...)`,
    documented below): pad A/Cross starts the game and accepts the next
    job, analog RT drives (0.65 → accelerating), left stick steers,
    LT/L2 at a standstill reverses, B/Circle handbrake flag, Y/Triangle
    toggles camera, Menu/Options pauses, Back/Share resets the truck to
    the road, L3 horn flag — all passed headlessly with keyboard input
    working simultaneously. Connect/disconnect notices were tested by
    dispatching `gamepadconnected`/`gamepaddisconnected` events; the
    notices work, though my deliberately incomplete fake pad object also
    tripped two errors inside Babylon's own internal device-input
    listener (real pads always send complete spec objects) — a
    test-harness artifact, not a game bug. **Please test with real
    Xbox / DualShock 4 / DualSense hardware** — polling uses the raw
    Gamepad API standard indices, which those pads report in
    Chrome/Firefox.
  - Console: no game errors in normal play (only benign WebGL
    performance warnings from SwiftShader, and the synthetic-event
    artifact noted above). The v2 functional re-run (wrong-depot,
    keyboard, simulatePad RT + steering, autopilot delivery
    NT$ 2,430) reported **zero** page errors, so the two Babylon
    synthetic-pad errors from v1 did not reproduce.
  - **Steering direction (screen-relative) — regression suite**, added
    with the 2026-12-14 bugfix (owner playtest: A turned the truck
    right, D left; the pre-fix headless check only compared raw yaw
    deltas, which have the opposite sign convention in Babylon's
    left-handed space, so it passed while the player saw reversed
    steering). The harness now places the truck on the straightest road
    segment, chase camera snapped behind it, presets 25 km/h via
    `debugSetSim` and steers through the **real** input paths while
    logging `screenTurnAngle = atan2(F1·R0, F1·F0)` — angle from the
    pre-steer forward `F0` to the new forward `F1`, measured against the
    initial chase-camera right vector `R0 = camera.getDirection(Right())`
    (horizontal). Positive = nose swung toward **screen-right**,
    negative = screen-left. Asserted (all pass): keyboard A = left,
    D = right, ← = left, → = right, pad stick left/right, D-Pad
    left/right, rebound steer keys J/L = left/right, plus wheel-pivot and
    steering-wheel sign agreement with each (`steerAngle`,
    `frontWheelPivots[0].rotation.y`; `steeringSpin.rotation.z` is the
    inverse by design), and a reverse case (left wheel angle, heading
    mirrors to screen-right = physical). Screenshots
    `docs/screenshots/fix-steer-start.jpg`, `fix-steer-pressing-left.jpg`,
    `fix-steer-pressing-right.jpg` are captured from one fixed elevated
    three-quarter camera (the default chase camera follows the truck's yaw,
    which hides the cab behind the trailer): straight, mid-left-turn and
    mid-right-turn show the nose swinging the correct way against an
    unchanged lane. Every measured assertion above still uses the real
    chase camera. Autopilot was re-verified after the fix: full clean
    delivery NET == gross (NT$ 2,430), with `|road.lateral|` sampled on the
    open-road leg at mean 1.97 m / max 2.03 m — well inside the 7 m paved
    half-width, so the negated autopilot still tracks the lane.

Debug/test hooks are exposed as `window.__tts` (used by the headless
tests): `state()`, `start()`, `setAutopilot(bool)`, `setCamera(mode)`,
`teleportToDepot(id)`, `teleportNearDepot(id, metres)`,
`teleportToService(id)`, `teleportToSpeedCamera(id)`,
`debugSetSim({...})` (test-only Phase-1 sim setter), `snapshot()`,
`togglePhotoMode(bool)`, `resetProfile()`, `saveProfile()`,
`resetTruckToRoad()`, `snapCamera()`, `simulatePad(partial|null)`
(feeds a fake standard-mapping pad: `{axes:[x,y,...], buttons:{7:0.65}}`),
`padState()`, and direct `truck`/`jobs`/`world`/`scene` references.

## Known limitations

- The route is a closed loop (the return leg is the mountain/Rift-Valley
  side roads back to 花蓮） rather than a point-to-point 台11線； places,
  order and landmarks follow the real southbound sequence, distances are
  compressed.
- Physics: see "Physics" above — Havok for world/props, custom arcade
  constraint for the vehicle. Collisions with buildings/vehicles/props
  are circle-based approximations.
- Performance: scene content was 1,872 meshes / 411 materials in the v4
  baseline (Low or full; the truck dominates). v6 Low: 1,901 meshes /
  426 materials, no thin instances. v6 Medium/High: 2,006 meshes /
  524 materials, 4,615 thin instances. Measured at 1280×720 on this
  machine's Intel Arc iGPU (headless Chrome, ANGLE/GL) at the Fengbin
  depot pose, counting rAF frames over a steady 6 s window: Low
  27.5 fps / 705 draws; Medium 11.9 fps / 2,361 draws; High 10.2 fps /
  2,366 draws (draws include the shadow map pass; High also runs SSAO2).
  **Headless numbers are not representative of a discrete-GPU desktop**
  and vary with pose/hardware; the automated suite runs Low. Use Low on
  weak/software GPUs; Medium is the default for real GPUs, High for a
  discrete GPU.
- v6 graphics follow-up (Neon-ranked defects): sun-dominant lighting so
  the proven shadow map actually reads (ambient stack was washing it out);
  alpha-card foliage species replacing sphere canopies, texture/prop
  exclusion zones; proud window modules + facade-snapped shop signs,
  guardrail breaks at depot driveways, beach paddies deleted; sky-baked
  cirrus (cloud meshes deleted), wet-sand band + shared-texture foam
  ribbons (Material.clone() had emptied the foam texture); cab bevels,
  emissive cabin, brake halos, and the windshield rebuilt as an unlit
  impostor after the PBR version measured pure black backlit. Carbon
  rock-cliff / gravel-dirt / grass-field integrated (Verification);
  `concrete-wall-seamless.png` had only its meta file delivered, so it
  and later Carbon files are pending. Screenshots `v6-01..15` +
  `v6-compare-*`; capture script `scripts/capture-v6.mjs`.
- v5 graphics pass (owner-prioritised visible quality jump; gameplay,
  physics, controls, the `__tts` hooks and the 35-check suite preserved):
  procedural PBR normal/ORM pipeline on the major surfaces (asphalt,
  shoulder/terrain, gravel, sand, rock/cliff, concrete/seawall, facades,
  containers, roller doors, corrugated metal, trailer sides, water, truck
  paint/glass/chrome/tyres), generated texture integration with seam
  blending + fallback; dense three-species vegetation, 3,200 grass/weed
  tufts, boulders, delineators, reflector studs, bus shelters, a
  betel-nut stand, vending machines, produce stalls, harbour props and
  temple detailing (thin instances/merges); new sky + sun disc + cube
  environment, two fill lights, fixed shadow maps (2048/4096, PCF),
  SSAO2 on High, ACES retained; water fresnel + animated shore foam;
  truck front panel closed, clearcoat paint, tinted reflective glass with
  visible cabin, shut-line/grime decals, readable plate, brake/indicator
  glow, contact/arch shadows. Persisted Graphics Quality setting
  (Low/Medium/High, default Medium; Low = old lowfx). Screenshots
  `docs/screenshots/v5-01..08` + `v5-compare-*`; capture script
  `scripts/capture-v5.mjs`. Mesh/material/FPS counts and the suite result
  are in Verification/Performance below.

Verified: `npm run build` passes; `node scripts/verify-headless.mjs`
reports **35/35 PASS, 0 page errors** at the Low preset (`?lowfx=1`), the
same path as the old lowfx mode (run on the final v6 tree; port 4173,
never the owner dev server on 5173).

Carbon textures integrated in v6 (2048×2048 deliveries downsized to
512×512 JPEG, edge-blended to be tile-safe; measured seam luminance
differences 14–23/255, i.e. not perfectly seamless, hence the blending):
`rock-cliff.jpg` as the cliff/boulder albedo (`rockMaterial`),
`gravel-dirt.jpg` as a small-scale soft-light detail overlay on the
shoulder gravel, `grass-field.jpg` as a jittered multi-pass soft-light
detail overlay on the terrain base. `concrete-wall-seamless.png` was
**not** delivered (only its `.meta.json` exists in the answers folder),
so concrete/seawall still uses the procedural texture; remaining Carbon
deliveries will be integrated the same way when they arrive.

`applyMaps` audit (v6): metallic is **not** derived from luminance — the
ORM blue channel and `mat.metallic` both come from the caller's explicit
`opts.metallic` (paint 0.06, trailer side 0.08, rims 0.75, ocean 0.04;
surfaces that pass none default to 0, which is correct for terrain,
facades and rock). Chrome/steel/glass use `pbrSolid`/`pbrGlass` with
explicit metallic/roughness, bypassing `applyMaps`. Roughness is written
per-pixel from the caller's `roughness` base ± luminance contrast, with
`mat.roughness = 1` as the ORM sentinel. The one material that broke
under this path was the windshield (roughness 0.035 request became an
ORM-driven ≈1 surface and rendered black); it no longer uses PBR.

Remaining limits (honest): foliage cards are still billboard geometry —
readable at chase distance, clearly flat up close, with alpha-test
aliasing; foam footprints are thin lines, not a wash cycle; harbour
boats are stylised boxes; the windshield is a painted impostor over a
low-detail emissive cabin, not a transparent view of a modelled cab;
headless FPS above is iGPU/ANGLE-bound and will differ substantially on
real hardware.
- v4 truck remodel round 2 (supersedes the v3 front/cab construction;
  dimensions, 6x4 layout, physics constants, hitch points and test
  hooks unchanged): cab shell rebuilt as a lofted rounded-rectangle
  profile (front corners r0.30→0.42 wrapping the glass, raked front
  above the windshield base, crowned roof edge — envelope still
  6.80 m × 2.50 m, roof 3.36 m class), nearly full-width curved
  cylinder-segment windshield (R3.4 m) with interior-hint canvas
  (dash band, headrests, driver-seat wheel), thin tinted visor strip
  with end markers, large blank front panel, trapezoidal centre
  grille (3 alu bars over dark slots, plain dark badge recess — no
  coloured plate, corner intake slots), low flush bumper-corner
  headlights (~0.45×0.30 m, one projector + indicator strip) in a
  full-width body-colour bumper with black plate recess. Loop-tube
  mirrors with visible cab connections + round kerb mirror, two-part
  door glass quads, 5-segment arch trim, extruded-profile sculpted
  roof deflector, lathed bulge-sidewall tyres with recessed dished
  steel rims (tractor + trailer bogie), subtle trailer posts,
  smaller fleet livery with thin low green stripe, off-white
  `#eef0ee` canvas-shaded paint (green only as thin lower band/
  stripe + door name). Scene meshes 1,830 → 1,779. Screenshots:
  `docs/screenshots/v4-01..04` + `v4-compare-*` (game vs reference).
  Verified: build passes; cab camera, keyboard drive, simulatePad
  (RT + stick steer), wrong-depot interact (phase unchanged) and a
  full autopilot delivery (NT$2,430) pass with 0 page errors.
- v3 truck remodel (supersedes the v2 truck): fictional Japanese
  wide-cab COE 6x4 at real Super Great-class proportions — tractor
  6.80 m long / 2.5 m cab / roof 3.36 m, bogie axles 3.15 m + 4.52 m
  behind the steer axle (1.37 m spread), Ø1.05 m tyres (295/80R22.5
  class) with recessed steel rims, hubs and lug nuts, horizontal
  under-cab muffler/DPF (no vertical stack), one-piece curved
  windshield, integrated LED headlight clusters, slatted grille with
  blank badge plate, curved roof deflector + side extenders, big
  COE mirrors, 3 access steps, aluminium fuel tank. Trailer: 12.75 m
  box (tri-axle midpoint unchanged at the 7.4 m physics reference),
  panelled sides, level fifth-wheel stance. Combination ≈16.5 m;
  physics constants, hitch points and colliders updated to match.
  Scene mesh count ≈1,830 (was ~1,460; incl. the v3 audit
  pass against generated COE reference views: larger corner lamp
  clusters + bumper corner lamps, smoked visor, smoother deflector,
  two-part door glass, rim vent-hole faces, 4-rod rear doors). Screenshots (traffic hidden,
  staged on the road): `docs/screenshots/v3-*`.
- v2 graphics: remodelled COE tractor (7.5 m long, 2.5 m cab, roof
  3.53 m, wheelbase 3.9 m, front overhang 0.72 m) + 11.1 m tri-axle
  semi-trailer (combination ≈15.3 m), white/green 榮聯貨運 fleet livery,
  LHD cab interior, golden-hour lighting with ACES pipeline, and six
  synthesized Carbon textures under `public/textures/generated/`
  (downscaled: asphalt bump, coastal-terrain shoulder, concrete seawall,
  tinted corrugated containers, warehouse roller door, start-screen key
  art) with procedural fallbacks. Screenshots: `docs/screenshots/v2-*`
  (headless SwiftShader, not a real GPU).
- Audio is a simple synthesized engine hum + horn (WebAudio, no assets);
  there is no traffic AI beyond following the loop and queueing behind
  the player, and no multiplayer/save system.

## Realism points applied / deferred

Applied from `docs/taiwan-realism-research.md`: 台11線 southbound
sequence with place names （鹽寮， 磯崎， 豐濱， 石梯， 長濱， 三仙台， 成功， 東河，
都蘭， 富岡， 臺東）, ocean-left/mountains-right geography, right-hand
traffic, fictional COE tractor proportions + fictional 榮聯貨運 livery
(right proportions, no badges), heavy acceleration/long braking and
trailer off-tracking, realistic east-coast cargo list, depot details
(roller doors, dock apron, weighbridge, pallets, forklift, container
yard), bilingual Traditional-Chinese signs with 台11線 badging and km
posts, 落石/測速/彎路 warning signs, guardrails, utility poles, generic
fuel stop and convenience store, temple, fishing-harbour crates/barrels,
parked scooters.

Deferred: generated key art / synthesized textures (procedural canvas
art used instead), moving scooters and richer traffic vocations
（砂石車/攪拌車/槽車…), overhead power-line wires, 機慢車道/槽化線/hatch
markings and crosswalks, tunnels/cliffs and the 台9線/國道 corridors,
full Havok vehicle joints.
