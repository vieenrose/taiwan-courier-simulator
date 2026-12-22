# Taiwan Courier Simulator (台灣宅配模擬器) — v1.1.0

> **Status: `v1.1.0` Gold Master** — Carbon Visual **`9.6 / 10`** · Engineering **`9.9 / 10`** · **`61/61`** locked SHA-256 hashes · **`637/637`** unit tests · **`106/106`** M8 Cold-Chain & Night-Shift E2E · **`97/97`** M7 Mountain Crossings E2E · peak **`210d / 77m`** (`+0` new materials / `0` new dynamic lights, RTT `8/16`).

An original 3D **East-Taiwan B2C parcel courier simulator** built with **Babylon.js**, **TypeScript**, **Vite**, and **Havok** physics. Run daytime last-mile, cross-mountain-pass (`台30線 玉長公路`, `台11甲 光豐公路`), and dusk/night **T2B dual-zone cold-chain** routes across the Hualien–Taitung corridors on real **MOI 20 m DTM** terrain and **OpenStreetMap** coastline/road geometry.

Repository: [https://github.com/vieenrose/taiwan-courier-simulator](https://github.com/vieenrose/taiwan-courier-simulator)

![成功漁港 dusk sashimi reefer loading in T2B dual-zone truck](docs/screenshots/m8-chenggong-harbor-dusk-sashimi-reefer-loading.jpg)

## v1.1.0 Showcase — M8 Cold-Chain & Night-Shift (`8/8`)

| | |
|:---:|:---:|
| ![Dispatch Lobby cold-chain night-shift planner](docs/screenshots/m8-dispatch-lobby-coldchain-nightshift-planner.jpg) | ![成功漁港 dusk sashimi reefer loading](docs/screenshots/m8-chenggong-harbor-dusk-sashimi-reefer-loading.jpg) |
| **Cold-Chain & Night-Shift Planner** — dusk/night wave selector (`17:30–02:30`), `T2B` thermal preview & `東油加油站` pre-cool | **成功漁港 Dusk Sashimi Loading** — `全速強冷` pre-staged reefer apron under warm harbor sodium glow |
| ![台30線 玉長隧道 night bore 1P reefer cockpit](docs/screenshots/m8-ta30-yuchang-night-bore-1p-reefer-cockpit.jpg) | ![花蓮東大門夜市 on-foot door ingress timer](docs/screenshots/m8-dongdamen-nightmarket-door-ingress-timer-onfoot.jpg) |
| **`台30線 玉長隧道` Night Bore (1P)** — dual-zone readout above wheel rim, reverse eye adaptation & bore culling | **花蓮東大門夜市 On-Foot Unload** — `PDA 步行配送中`, door-open heat-ingress timer & synced `-16.8 / +5.4°C` |
| ![台11甲 光豐公路 midnight descent compressor load](docs/screenshots/m8-ta11a-guangfeng-midnight-descent-compressor-load.jpg) | ![豐濱 night junction illuminated gantry](docs/screenshots/m8-fengbin-night-junction-illuminated-gantry.jpg) |
| **`台11甲 光豐公路` Midnight Descent** — compressor fuel/grade coupling & downhill `247°C 高溫注意` brake thermal | **豐濱夜間交匯處** — illuminated `台11 ↔ 台11甲` overhead gantry closing the coastal loop |
| ![東油加油站 night pit-stop shore-power pre-cool](docs/screenshots/m8-east-oil-night-pitstop-precool-recharge.jpg) | ![Cold-chain settlement excursion double-entry ledger](docs/screenshots/m8-coldchain-settlement-excursion-double-entry-ledger.jpg) |
| **`東油加油站` Night Pre-Cool Pit-Stop** — `岸電供電 0.00 L/h` (`NT$ 180` shore-power pull-down) & brake reset | **Cold-Chain Double-Entry Ledger** — thermal excursion SLA rating & reconciled settlement (`discrepancy === 0`) |

## M7 Mountain Crossings Highlights (`4/8` Key Stills)

| | |
|:---:|:---:|
| ![台30線 玉長隧道 west portal pre-headlight approach](docs/screenshots/m7-ta30-yuchang-west-portal-preheadlight-approach.jpg) | ![台30線 east portal Pacific descent brake thermal](docs/screenshots/m7-ta30-east-portal-pacific-descent-brake-thermal.jpg) |
| **`台30線 玉長隧道` West Portal** — `50 km/h`, headlight & no-lane-change MOTC enforcement approach | **East Portal Pacific Descent** — daylight exit eye adaptation overlooking the Pacific with brake thermal load |
| ![台11甲 光豐公路 hairpin pass chevrons](docs/screenshots/m7-ta11a-guangfeng-hairpin-pass-chevrons.jpg) | ![台11甲 豐濱 coastal junction loop closure](docs/screenshots/m7-ta11a-fengbin-coastal-junction-loop-closure.jpg) |
| **`台11甲 光豐公路` Hairpin Pass** — `19.2 km` switchback corridor with reflective curve chevrons | **豐濱 Coastal Junction** — `台11 ↔ 台11甲` loop closure connecting East Rift Valley to the Pacific coast |

## Key Features

### M7 — Mountain Crossings
- **`台30線 玉長公路` (`2,660 m` tunnel):** Full Yuchang Tunnel crossing linking the East Rift Valley to the Pacific coast with MOTC **`50 km/h`** speed limit, mandatory **headlight** and **no-lane-change** enforcement, bore interior lighting, and portal eye-adaptation transitions.
- **`台11甲 光豐公路` (`19.2 km` hairpin loop):** Scenic mountain pass closing the **`台9線 ↔ 台11線`** loop via Guangfu and Fengbin with switchback chevrons, overhead junction gantry, and clean bore/corridor visibility culling.
- **4-Tier Grade Thermal & Fuel Physics:** Climb/descent engine, brake thermal buildup (`高溫注意`), and fuel-consumption modeling tuned across `T0`–`T2B` fleet tiers.
- **Cross-Corridor Route Planner:** Lobby planner tab spanning `台9線`, `台11線`, `台30線`, and `台11甲線` with distance, elevation, and mission routing.

### M8 — Cold-Chain & Night-Shift
- **`T2B` Dual-Zone Thermodynamic ODE (`-18.0°C / +3.5°C`):** Real-time frozen and chilled compartment simulation accounting for diurnal/nocturnal/bore ambient curves, bulkhead leakage, and `continuous_max` vs. `standby_off` reefer modes.
- **Compressor Diesel & Grade Load:** Parasitic kW and extra `L/h` fuel draw coupled to engine RPM, ambient heat, and mountain-grade climb load.
- **`東油加油站` Shore-Power Pre-Cool (`NT$ 180`):** Plug-in bay mode runs at **`0.00 L/h`** (`岸電供電`) to pull both chambers down to target temperature and reset downhill brake temperatures before dusk/night departures.
- **On-Foot Door-Open Ingress Timer & `0.48×` PVC Strip Curtains:** Exiting to deliver opens a live thermal ingress timer (>6× closed-door flux baseline), mitigated to **`0.48×`** with PVC strip curtains, plus `45 s / 75 s` exposure bands and `> 3 km/h` door-open alarm.
- **4 Dusk/Night Perishable Waves (`17:30–02:30`):** Authentic East-Taiwan cold-chain runs across **`成功漁港`**, **`玉里鎮公有市場`**, **`花蓮港`**, **`花蓮東大門夜市`**, and **`光復` / `池上`** paired with safe-parody brands.
- **Reverse Night-Tunnel Eye Adaptation:** Smooth brightness/exposure transitions entering and exiting `玉長隧道` at night (`0.42 → 0.86 → 0.42`) alongside courtesy glare dipping for oncoming traffic.
- **Double-Entry Cold-Chain Ledger & `v2` Career Save:** Thermal excursion penalties and SLA star caps reconciled to **`discrepancy === 0`**, persisted under **`tts.courier.career.v2`** with FNV-1a checksum integrity and `v1 → v2` migration.

### Core Foundation (M1–M6)
- **Light-Duty Fleet & On-Foot Loop (`heavyCoeRigCount === 0`):** `T0` `125cc` scooter, `T1` compact van, `T2A` `3.5t` dry box truck, and `T2B` dual-zone reefer with curb parking, hazards, hydraulic tail-lift/roll-cage handling, PDA scanning, COD cash change, smart lockers, guard lobbies, 2-call absent-recipient redirects, and return pickups.
- **East-Taiwan World & Safe-Parody Brands:** 7 real East-Taiwan `營業所` depots, **`東油加油站`** pit-stop maintenance & 3 fleet upgrades, `單線雙向施工號誌管制` alternating roadwork signals, `測速照相` enforcement, 9-car IDM-lite traffic AI, 1P LHD cockpits with 30 Hz wing-mirror RTT, and procedural WebAudio cues.

## Milestone Progression (M1–M8)

| Milestone | Focus | Visual / Eng (Carbon) | Status |
|---|---|---|---|
| **M1** | Core B2C van, curb parking, on-foot PDA loop & parcel system | **`6.1 / 9.2`** | Completed |
| **M2** | `T0–T2B` light fleet specs, reefer thermodynamics & tail-lift/roll-cage | — | Completed |
| **M3** | Career ledger, contracts, 7 East-Taiwan depots, exceptions & weather surge | — | Completed |
| **M4** | 1P cockpit rigs, corridor landmarks, diurnal weather, gamepad & NPCs | — | Completed |
| **M5** | Dispatch Lobby, onboarding pills, navigation director, IDM-lite AI & `v1` save | — | Completed |
| **M6 (`v1.0.0`)** | Roadwork/speedcam events, `東油加油站` workshop, cab kinematics & `v2` ledger | **`9.6 / 9.9`** | Gold Master |
| **M7** | Mountain Crossings (`台30線 玉長隧道`, `台11甲 光豐公路`, 4-tier grade physics) | **`9.3 / 9.8`** | Completed |
| **M8 (`v1.1.0`)** | Cold-Chain & Night-Shift (`T2B` dual-zone ODE, door ingress, 4 night waves, ledger) | **`9.6 / 9.9`** | **Gold Master** |

## Quick Start

Requires Node.js and a WebGL2-capable browser.

```bash
npm install
npm run dev                        # http://127.0.0.1:5173/ (add ?autostart=1 to bypass lobby)
npm run build                      # tsc --noEmit && vite build
npm test                           # 637/637 unit tests (repo + courier M1–M8)
node scripts/verify-courier-m8.mjs # 106/106 live Chromium M8 E2E + 61/61 SHA-256 lock check
node scripts/verify-courier-m7.mjs # 97/97 live Chromium M7 Mountain Crossings E2E
```

Build with `--base ./` (`npx vite build --base ./`) before running the headless Chromium E2E harnesses, which serve `dist/` under a subpath. Append **`?autostart=1`** to the URL to skip the cold-start Dispatch Lobby and drop directly into an active shift.

## Controls

Gamepad input uses the W3C standard mapping with automatic **DualSense / DualShock 4** / **Xbox** glyph switching, configurable deadzone/vibration calibration in the lobby's **控制與手把校準** tab, and tail-lift throttle interlock.

| Action | Keyboard | DualSense / DualShock 4 | Xbox |
|---|---|---|---|
| Throttle / brake–reverse | `W` / `S` or `↑` / `↓` | `R2` / `L2` | `RT` / `LT` |
| Steer / on-foot move | `A` / `D` or `←` / `→` (`WASD`) | Left stick | Left stick |
| Confirm / interact / PDA scan | `E` or `Enter` | `×` | `A` |
| Cancel / handbrake | `Esc` · `Space` (handbrake) | `○` | `B` |
| Doors / hydraulic tail-lift | — | `□` | `X` |
| Enter / exit cab (on foot) | `F` | `△` | `Y` |
| Turn signals / hazards | `[` / `]` · `X` | `L1` / `R1` | `LB` / `RB` |
| Toggle camera (`1P / 3P`) | `V 1P/3P` (`C` · `1`–`6`) | `R3 1P/3P` | `RS 1P/3P` |
| Headlights / wipers | `L` / `Y` · `O` / `U` | `D↑` / `D→` | `D↑` / `D→` |
| Look around / center look | Mouse drag · `R` | Right stick | Right stick |
| Pause / reset to road | `P` or `Esc` / `Backspace` | `Options` / `Share` | `Start` / `Back` |

## Project Structure

```text
src/
  courier/
    m2/      Fleet specs, reefer thermodynamics, scooter dynamics & tail-lift/roll-cage
    m3/      Career ledger, carrier contracts, depots, exceptions & weather surge director
    m4/      1P cockpit rig model, corridor landmarks, diurnal weather, gamepad & NPCs
    m5/      Dispatch lobby catalog, onboarding flow, navigation director, IDM-lite AI & v1 persistence
    m6/      East-Taiwan road events, 東油 workshop/upgrades, cab kinematics/audio, ETA/ledger reconciler & tour/controls
    m7/      Mountain corridor topology (台30/台11甲), cross-corridor router, 4-tier grade physics & tunnel enforcer
    m8/      Dual-zone thermal ODE, compressor fuel/grade load, door ingress timer, night-shift catalog & excursion ledger
  geo/       MOI 20 m DTM loader/sampler, mip pyramid, OSM highway compiler & corridor profile solver
  world/     Terrain tiers, road prisms, cut-and-cover portal, ocean, paddies, traffic, POIs & road graph
  physics/   Havok vehicle physics, drivetrain, suspension & steering curve
  engine/    Render pipeline, materials, weather, wet surfaces & shadows
  ui/        HUD modals, Route Advisor, configurator & overlays
  audio/     Procedural WebAudio engine, ambience & effects
test/        Courier M1–M8 unit test suites (node --experimental-strip-types --test)
tests/       Repository unit test suites (tsx --test)
scripts/     Headless Chromium CDP verification harnesses (verify-courier-m1..m8.mjs)
docs/        Screenshots (m6-*.jpg, m7-*.jpg, m8-*.jpg showcase stills) and design notes
data/        GIS attribution notes (data/ATTRIBUTION.md)
```

## Data Attributions & License

### Data Attributions
- **MOI 20 m DTM** — Taiwan Ministry of the Interior Digital Terrain Model (Open Government Data License v1.0).
- **OpenStreetMap** — coastline, corridor, and road geometry (© OpenStreetMap contributors, ODbL 1.0).

Full source notes and attribution details are listed in [data/ATTRIBUTION.md](data/ATTRIBUTION.md).

### License
Released under the **Prime Open-Source Non-Commercial License (POSL-NC) v1.0** (`LicenseRef-Prime-Open-Source-NC-1.0`) — see [LICENSE](./LICENSE).

`Copyright (c) 2026 Luigi LIU`. This software is strictly for **non-commercial** (personal, hobbyist, academic, research, evaluation, and educational) use only. Any commercial use requires a separate written commercial license from the copyright holder.
