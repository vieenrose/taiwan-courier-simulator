# Taiwan Truck Simulator — 臺灣貨運模擬器

An original ETS2-inspired 3D truck-driving game set in East Taiwan: haul freight along the **台9線**, **台11線**, **台30線**, and **台11甲線** corridors between eight East Coast and Rift Valley depots for a fictional carrier.

![Hero — 台11線 coastal seawall and Pacific shoreline on real MOI terrain](docs/screenshots/p16.2-ta11-seawall-coast.jpg)

## Current Status

**Phase 16 · WP16.2 complete** — the world is rebuilt on **real MOI 20 m DTM terrain** (16-bit elevation raster, 1:1 metre scale) with **OSM coastline and road geometry**. Provincial highways carry OSM-fitted road profiles, cut/fill retaining prisms, coastal seawall spans, culverts, bridges, and the cut-and-cover **玉長隧道 (Yuchang Tunnel)** west portal with a 60 m dark interior barrel. Built with **Babylon.js**, **TypeScript**, **Vite**, and **Havok** physics.

- **Verified:** `npm test` **192/192** passing · headless phase suites through Phase 16 WP16.2 · `npm run build` clean.
- **Performance budgets (High preset):** dry poses **≤ 225 draws / ≤ 69 materials**; wet highway canary **≤ 250 draws / ≤ 69 materials**.
- **Branch:** `vieenrose/ets2-phase0` · **License:** Prime Open-Source License (POSL) 1.0 (see [License](#license)).

## Preview — Phase 16 WP16.2

| | |
|:---:|:---:|
| ![Yuchang Tunnel west portal — cut-and-cover hood, flared wingwalls and grass overburden](docs/screenshots/p16.2-yuchang-west-portal.jpg) | ![Chishang valley — terraced paddies and mountain backdrops on real DTM terrain](docs/screenshots/p16.2-chishang-valley.jpg) |
| **玉長隧道 west portal** — cut-and-cover hood, wingwalls, forested berm | **Chishang valley** — terraced paddies and Rift Valley relief |
| ![Yuli 台30 approach with authentic MOTC signage and road markings](docs/screenshots/p16.2-yuli-ta30-approach.jpg) | ![Wet highway canary — rain, mist, spray and road reflections](docs/screenshots/p16.2-wet-highway-canary.jpg) |
| **Yuli 台30 approach** — MOTC signage, road markings and junction grade | **Wet highway canary** — rain, mist, spray and reflections |
| ![Night cockpit with mirrors and headlights cutting through mist](docs/screenshots/p14-night-mirrors-headlights.jpg) | ![Company HQ with 7-day fleet trend chart and itemized ledger](docs/screenshots/p14-career-hq-7day-chart.jpg) |
| **Night cockpit** — RTT mirrors, headlight cookies and wet sheen | **Company HQ** — 7-day fleet trend, KPIs and daily ledger |

## Highlights

- **Authentic East Taiwan world:** 1:1 corridor with 台9線, 台11線, 台30線 and 台11甲線; real MOI 20 m DTM 3-tier terrain (near / mid / far); OSM coastline, shoreline bathymetry ramp, coastal seawall and tetrapods; cut/fill road prisms, culverts, bridges, and the Yuchang Tunnel portal; Chishang terraced paddies; 透天厝 streetscapes, 騎樓 corridors, night markets and eight depot archetypes with 90° docks and harbor basins.
- **MOTC realism & traffic:** authentic Taiwan MOTC signage, 3-lens signals, overhead gantries, 區間測速 cameras, roadside props, AI coaches, scooters and slow-lane traffic; two-vector directed GPS with dynamic forward A* rerouting.
- **Driving & physics (Havok):** cab-over tractor with 380 / 460 / 540 / 620 hp engines, 4×2 / 6×2 / 6×4 chassis, 12-speed Economy / Heavy-Haul gearboxes, multi-stage retarder, cruise control, 4-point cab suspension, tandem-scrub and understeer feel, wheel spray and contact AO.
- **Career & Company HQ:** freight market, quick jobs, owned trailers and Cargo Market contracts, 3-tier delivery parking choice (skilled reverse / easy pull-through / auto-skip), buyable and upgradable regional garages, 3D Truck Configurator, named drivers with trainable specialties, 7-day fleet trend chart, bank loans, saves and achievements.
- **Weather, lighting & audio:** four East Taiwan weather states (Clear, Coastal Mist, Light Drizzle, Pacific Downpour) with auto-cycle; wet PBR asphalt and concrete with gradual drying; 3D cockpit wipers, low/high beam, RTT mirrors, refractive rain, tight 2-cascade shadows; layered procedural WebAudio (diesel, turbo, retarder, air brake, horn, blinkers, wipers, rain, ocean, road).
- **Performance discipline:** unified post-warmup draw/material budgets verified across dry and wet poses on the High preset, zero console errors and zero HTTP 404s under `/subpath/tts/`.

## Quick Start

Requires Node.js and a WebGL2-capable browser.

```bash
npm install
npm run dev        # http://127.0.0.1:5173/ (pass -- --port 5174 to change port)
npm run build      # tsc --noEmit && vite build
npm test           # 192/192 unit tests
```

Optional preview of the production build: `npm run preview`.

## Controls

Keyboard bindings are rebindable in **Settings**; gamepad support uses the W3C standard mapping (Xbox / DualShock / DualSense).

| Action | Keyboard | Gamepad |
|---|---|---|
| Throttle / brake–reverse | `W` / `S` or `↑` / `↓` | `RT` / `LT` (analog) |
| Steer | `A` / `D` or `←` / `→` | Left stick or D-Pad Left / Right |
| Handbrake | `Space` | `B` / Circle |
| Interact / start / service | `E` or `Enter` | `A` / Cross |
| Couple / decouple trailer | `T` | — |
| Camera cycle / direct modes | `C` · `1`–`6` (cab, chase, parking, roof, hood, leanout) | `Y` / Triangle (cycle) |
| Look around / center look | Mouse drag · `R` | Right stick · `R3` |
| HUD mirrors / seat & FOV | `F2` / `F4` | — |
| Route Advisor / tabs | `F3` / `Tab` | — |
| World map / freight market / garage | `M` / `J` / `F5` | — |
| Company HQ (Career) | `7` | — |
| Retarder up / down | `B` / `V` | `X` / Square (cycle) |
| Cruise toggle / ±5 | `K` / `=` `-` (`PageUp` `PageDown`) | D-Pad Up / Down (shift / CC) |
| Transmission auto/seq · shift | `G` · Left Shift / Left Ctrl | D-Pad Up / Down |
| Turn signals / hazards | `[` / `]` · `X` | `LB` / `RB` (`L1` / `R1`) |
| Lights / high beam | `L` / `Y` | `L3` + `R3` |
| Wipers 4-mode (`OFF/INT/LOW/HIGH`) / legacy cycle | `O` / `U` | `LB` + `RB` (`L1` + `R1`) |
| Weather cycle | `F7` | D-Pad Left + Right |
| Cab suspension cycle | Settings slider | D-Pad Up + Down |
| Horn / cab HUD toggle | `H` | `L3` |
| Mute / time-of-day preset | `N` | — |
| Photo mode | `F` | — |
| Pause / reset to road | `P` or `Esc` / `Backspace` | `Start` (`Options`) / `Back` (`Share`) |

## Project Structure & Verification

<details>
<summary><strong>Repository layout</strong></summary>

```text
src/
  geo/        MOI DTM loader/sampler, OSM highway compiler & corridor profile solver
  world/      terrain tiers, road prisms, cut-and-cover portal, ocean, paddies,
              traffic, POIs, road graph, route guidance
  physics/    Havok vehicle physics, drivetrain, cab suspension, steering curve
  career/     freight market, economy, garages, drivers, trailers, HQ ledger
  truck/      tractor, mirrors, wipers, cockpit displays, trailer variants
  engine/     render pipeline, materials, weather, wet surfaces, shadows
  ui/         HUD modals, Route Advisor, configurator, cargo thumbnails
  audio/      procedural WebAudio engine, ambience and effects
  systems/    simulation session orchestration
public/       models, textures, audio, env, and Phase 16 GIS data assets
tests/        Node test suites (tsx --test)
scripts/      verification harnesses and screenshot capture tools
docs/         screenshots and research notes
data/         GIS attribution and source notes (data/ATTRIBUTION.md)
```

</details>

<details>
<summary><strong>Verification suites</strong></summary>

```bash
# Production build + unit tests
npm run build
npm test

# Headless browser verification (Chrome DevTools Protocol; serve dist/ under /subpath/tts/)
node scripts/verify-headless.mjs
node scripts/verify-phase16.mjs
node scripts/verify-phase16b.mjs
node scripts/verify-phase16c.mjs
```

Additional phase harnesses and still capture tools live in `scripts/` (`verify-phase*.mjs`, `capture-phase*.mjs`). Phase 16 WP16.2 gates cover DTM/OSM asset hashes, 3-tier terrain, OSM lane/bridge/tunnel invariants, paddies, road prisms, portal geometry, budgets and still pixel gates.

</details>

## License

Released under the **Prime Open-Source License (POSL) v1.0** — see [LICENSE](LICENSE). It is free for non-commercial, research, evaluation and educational use; commercial use is licensed only for licensees below the **USD 1,000,000,000** consolidated revenue threshold.

Terrain and geospatial assets use open data: **MOI 20 m DTM** (Open Government Data License v1.0) and **OpenStreetMap** (ODbL 1.0). Required attribution is in [data/ATTRIBUTION.md](data/ATTRIBUTION.md).
