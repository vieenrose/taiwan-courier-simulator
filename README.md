# Taiwan Courier Simulator (台灣宅配模擬器) — v1.2.0

> **Status: `v1.2.0` Gold Master — Typhoon Dispatch (Milestone 9)** — Carbon Gate **`PASS (Gold Master, 0 blockers)`** · Visual & Craft **`9.7 / 10`** (new series high) · Engineering & Systems **`9.9 / 10`** (`9.95` raw) · **`68/68`** locked SHA-256 modules · **`723/723`** unit tests · **`120/120`** M9 Typhoon Dispatch E2E · **`108/108`** M8 Cold-Chain & Night-Shift E2E · **`97/97`** M7 Mountain Crossings E2E · peak **`203d / 71m`** (`−6` net materials vs `v1.1.0`, `+1` lazy `m9_typhoonWeatherSheetMat`, `0` new dynamic lights, RTT `8/16`).

An original 3D **East-Taiwan B2C parcel courier simulator** built with **Babylon.js**, **TypeScript**, **Vite**, and **Havok** physics. Complete the **M1–M9 East-Taiwan Courier Trilogy** across Hualien–Taitung corridors on real **MOI 20 m DTM** terrain and **OpenStreetMap** coastline/road geometry: **`v1.0.0`** (M1–M6 Core Loop / 4-Tier Fleet / 1P Immersion) → **`v1.1.0`** (M7–M8 Mountain Crossings & Cold-Chain Night-Shift) → **`v1.2.0`** (M9 Typhoon Dispatch).

Repository: [https://github.com/vieenrose/taiwan-courier-simulator](https://github.com/vieenrose/taiwan-courier-simulator)

![玉長隧道東口 crosswind shear 1P cockpit with 3D wind-sock](docs/screenshots/m9-ta30-yuchang-east-portal-crosswind-shear-1p-cockpit.jpg)

## Carbon Gate Scorecard (`v1.2.0` Gold Master)

- **Gate Result:** **`PASS (Gold Master, 0 blockers)`**
- **Visual & Craft:** **`9.7 / 10`** — M1 `6.1` → M2 `7.3` → M3 `8.2` → M4 `8.8` → M5 `9.1` → M6 `9.6` → M7 `9.3` → M8 `9.6` → **M9 `9.7`** (new series high)
- **Engineering & Systems:** **`9.9 / 10`** (`9.95` raw)

## v1.2.0 Showcase — M9 Typhoon Dispatch (`8/8`)

| | |
|:---:|:---:|
| ![Dispatch Lobby typhoon relief planner with T0 lockout](docs/screenshots/m9-dispatch-lobby-typhoon-relief-t0-lockout.jpg) | ![台11甲線光豐公路 rockfall barricade and MOTC detour reroute](docs/screenshots/m9-ta11a-rockfall-barricade-motc-detour-reroute.jpg) |
| **Typhoon Relief Planner & `T0` Lockout** — `海上陸上颱風警報` Beaufort timeline, corridor closure chips & **`T0 機車風力 > 7級安全鎖定`** | **`台11甲線光豐公路` Rockfall Barricade** — MOTC `預警性封閉` talus/Jersey barriers with live PDA detour onto `台30線玉長公路` |
| ![玉長隧道東口 crosswind shear 1P cockpit](docs/screenshots/m9-ta30-yuchang-east-portal-crosswind-shear-1p-cockpit.jpg) | ![成功橋 wave overtopping and hydroplaning](docs/screenshots/m9-chenggong-bridge-wave-overtopping-hydroplane.jpg) |
| **`玉長隧道東口` Crosswind Shear (1P)** — Havok lateral gust (`68,232 N`), 3D wind-sock & coastal crosswind warning | **`成功` Bridge Wave Overtopping** — `μ=0.10` wet hydroplaning traction, sea-spray plumes & Sanxiantai silhouette |
| ![台11線 single-lane alternating control gate](docs/screenshots/m9-ta11-single-lane-alternating-control-gate.jpg) | ![花蓮港 pre-landfall cold-chain vaccine evacuation](docs/screenshots/m9-hualien-harbor-prelandfall-coldchain-vaccine-evac.jpg) |
| **`台11線` `單線雙向管制` Gate** — alternating flagman/signal control with **`+240s` SLA grace** | **`花蓮港` Vaccine Evacuation** — pre-landfall cold-chain emergency dispatch before port closure |
| ![玉里防災收容所 on-foot emergency ration handoff](docs/screenshots/m9-yuli-shelter-onfoot-emergency-ration-handoff.jpg) | ![Typhoon hazard settlement force-majeure v3 ledger](docs/screenshots/m9-typhoon-hazard-settlement-force-majeure-v3-ledger.jpg) |
| **`玉里防災收容所` Ration Handoff** — on-foot storm unloading under emergency shelter lighting | **Force-Majeure Double-Entry Ledger (`v3`)** — SLA waiver reconciliation (`discrepancy === 0`) saved in **`tts.courier.career.v3`** |

## Retained Trilogy Stills — M8 Cold-Chain & M7 Mountain Crossings

| | |
|:---:|:---:|
| ![成功漁港 dusk sashimi reefer loading](docs/screenshots/m8-chenggong-harbor-dusk-sashimi-reefer-loading.jpg) | ![台30線 玉長隧道 night bore 1P reefer cockpit](docs/screenshots/m8-ta30-yuchang-night-bore-1p-reefer-cockpit.jpg) |
| **M8 `成功漁港` Dusk Loading** — `T2B` dual-zone `全速強冷` reefer apron under harbor sodium glow | **M8 `玉長隧道` Night Bore (1P)** — dual-zone readout, reverse eye adaptation & bore culling |
| ![花蓮東大門夜市 on-foot door ingress timer](docs/screenshots/m8-dongdamen-nightmarket-door-ingress-timer-onfoot.jpg) | ![豐濱 night junction illuminated gantry](docs/screenshots/m8-fengbin-night-junction-illuminated-gantry.jpg) |
| **M8 `東大門夜市` On-Foot Unload** — door-open heat-ingress timer & synced `-16.8 / +5.4°C` | **M8 `豐濱` Night Junction** — illuminated `台11 ↔ 台11甲` overhead gantry |
| ![台30線 玉長隧道 west portal pre-headlight approach](docs/screenshots/m7-ta30-yuchang-west-portal-preheadlight-approach.jpg) | ![台30線 east portal Pacific descent brake thermal](docs/screenshots/m7-ta30-east-portal-pacific-descent-brake-thermal.jpg) |
| **M7 `玉長隧道` West Portal** — `50 km/h`, headlight & no-lane-change MOTC enforcement | **M7 East Portal Descent** — daylight exit eye adaptation overlooking the Pacific |
| ![台11甲 光豐公路 hairpin pass chevrons](docs/screenshots/m7-ta11a-guangfeng-hairpin-pass-chevrons.jpg) | ![台11甲 豐濱 coastal junction loop closure](docs/screenshots/m7-ta11a-fengbin-coastal-junction-loop-closure.jpg) |
| **M7 `光豐公路` Hairpin Pass** — `19.2 km` switchback corridor with curve chevrons | **M7 `豐濱` Coastal Junction** — `台11 ↔ 台11甲` East-Taiwan loop closure |

## Key Features

### M9 — Typhoon Dispatch (`v1.2.0`)
- **M9.0 GPU Material Reclamation & `v1.1.1` Polish:** Consolidated 7 redundant materials to reclaim `6` net material slots (**`77m → 71m`**, safely below `< 79m` hard cap), reaching peak **`203d / 71m`** with only `+1` lazy `m9_typhoonWeatherSheetMat`, `0` new dynamic lights, and RTT `8/16`, plus 4 `v1.1.1` nocturnal/rendering polish fixes (feathered headlight cutoff, distant coastal treeline & night-market silhouettes, `豐濱` vertical signboard UV aspect, partial brake-rotor cooldown staging).
- **Seeded `海上陸上颱風警報` Timeline:** Deterministic storm progression across Beaufort wind scale, wind gusts, rain intensity, and barometric pressure driving HUD pills, sky/rain curtains, and dispatch gating.
- **MOTC `預警性封閉` & Live PDA Detour:** Dynamic rockfall talus and Jersey barricades closing **`台11甲線光豐公路`**, paired with live PDA corridor rerouting onto **`台30線玉長公路`**.
- **`台11線` `單線雙向管制` Gate:** Alternating single-lane hazard control gate on the coastal highway granting **`+240s` SLA grace** for compliant stops.
- **Havok Crosswind Shear & `μ=0.10` Wet Hydroplaning:** Lateral wind gusts peaking at **`68,232 N`** at **`玉長隧道東口`** (visualized with an animated 3D wind-sock) and **`μ=0.10`** wet hydroplaning traction across **`成功`** bridge wave overtopping with a Sanxiantai silhouette.
- **Pre-Landfall Relief Operations:** **`花蓮港`** cold-chain vaccine evacuation dispatch and **`玉里防災收容所`** on-foot emergency ration handoff across 8 relief waves.
- **`T0 機車風力 > 7級安全鎖定`:** Explicit safety lockout preventing `T0` `125cc` scooters from departing once sustained winds exceed Beaufort 7.
- **`tts.courier.career.v3` Ledger & Force-Majeure Waiver:** Lossless FNV-1a-verified migration from **`v2 → v3`**, applying force-majeure SLA waivers during declared typhoon alerts and reconciling double-entry settlements to **`discrepancy === 0`**.

### M8 — Cold-Chain & Night-Shift (`v1.1.0`)
- **`T2B` Dual-Zone Thermodynamic ODE (`-18.0°C / +3.5°C`):** Real-time frozen and chilled compartment simulation accounting for diurnal/nocturnal/bore ambient curves, bulkhead leakage, and `continuous_max` vs. `standby_off` reefer modes.
- **Compressor Diesel & Grade Load:** Parasitic kW and extra `L/h` fuel draw coupled to engine RPM, ambient heat, and mountain-grade climb load.
- **`東油加油站` Shore-Power Pre-Cool (`NT$ 180`):** Plug-in bay mode runs at **`0.00 L/h`** (`岸電供電`) to pull both chambers down to target temperature and reset downhill brake temperatures before dusk/night departures.
- **On-Foot Door-Open Ingress Timer & `0.48×` PVC Strip Curtains:** Exiting to deliver opens a live thermal ingress timer (>6× closed-door flux baseline), mitigated to **`0.48×`** with PVC strip curtains, plus `45 s / 75 s` exposure bands and `> 3 km/h` door-open alarm.
- **4 Dusk/Night Perishable Waves (`17:30–02:30`):** Authentic East-Taiwan cold-chain runs across **`成功漁港`**, **`玉里鎮公有市場`**, **`花蓮港`**, **`花蓮東大門夜市`**, and **`光復` / `池上`** paired with safe-parody brands.
- **Reverse Night-Tunnel Eye Adaptation & `v2` Career Save:** Smooth exposure transitions entering and exiting `玉長隧道` at night (`0.42 → 0.86 → 0.42`) and reconciled thermal excursion settlements under `tts.courier.career.v2`.

### M7 — Mountain Crossings (`v1.1.0`)
- **`台30線 玉長公路` (`2,660 m` tunnel) & `台11甲 光豐公路` (`19.2 km` hairpin loop):** Full East Rift Valley ↔ Pacific crossings with MOTC **`50 km/h`**, headlight, and no-lane-change enforcement, portal eye adaptation, and switchback chevrons.
- **4-Tier Grade Thermal & Fuel Physics:** Climb/descent engine, brake thermal buildup (`高溫注意`), and fuel-consumption modeling tuned across `T0`–`T2B` fleet tiers, plus cross-corridor lobby route planning.

### Core Foundation (M1–M6, `v1.0.0`)
- **Light-Duty Fleet & On-Foot Loop (`heavyCoeRigCount === 0`):** `T0` `125cc` scooter, `T1` compact van, `T2A` `3.5t` dry box truck, and `T2B` dual-zone reefer with curb parking, hazards, hydraulic tail-lift/roll-cage handling, PDA scanning, COD cash change, smart lockers, guard lobbies, 2-call absent-recipient redirects, and return pickups.
- **East-Taiwan World & Safe-Parody Brands:** 7 real East-Taiwan `營業所` depots, **`東油加油站 / EAST OIL`** pit-stop maintenance & 3 fleet upgrades, safe-parody carriers (**`山貓宅急送`**, **`竹風快運`**, **`台灣海鷗通`** — `0` real corporate trademarks), `單線雙向施工號誌管制`, `測速照相` enforcement, 9-car IDM-lite traffic AI, 1P LHD cockpits with 30 Hz wing-mirror RTT, and procedural WebAudio cues.

## East-Taiwan Courier Trilogy Progression (M1–M9)

| Milestone | Release | Focus | Visual / Eng (Carbon) | Status |
|---|---|---|---|---|
| **M1** | `v1.0.0` arc | Core B2C van, curb parking, on-foot PDA loop & parcel system | **`6.1 / 9.2`** | Completed |
| **M2** | `v1.0.0` arc | `T0–T2B` light fleet specs, reefer thermodynamics & tail-lift/roll-cage | **`7.3 / —`** | Completed |
| **M3** | `v1.0.0` arc | Career ledger, contracts, 7 East-Taiwan depots, exceptions & weather surge | **`8.2 / —`** | Completed |
| **M4** | `v1.0.0` arc | 1P cockpit rigs, corridor landmarks, diurnal weather, gamepad & NPCs | **`8.8 / —`** | Completed |
| **M5** | `v1.0.0` arc | Dispatch Lobby, onboarding pills, navigation director, IDM-lite AI & `v1` save | **`9.1 / —`** | Completed |
| **M6** | **`v1.0.0`** | Roadwork/speedcam events, `東油加油站` workshop, cab kinematics & ledger | **`9.6 / 9.9`** | Gold Master |
| **M7** | `v1.1.0` arc | Mountain Crossings (`台30線 玉長隧道`, `台11甲 光豐公路`, 4-tier grade physics) | **`9.3 / 9.8`** | Completed |
| **M8** | **`v1.1.0`** | Cold-Chain & Night-Shift (`T2B` dual-zone ODE, door ingress, 4 night waves, `v2`) | **`9.6 / 9.9`** | Gold Master |
| **M9** | **`v1.2.0`** | **Typhoon Dispatch** (material reclamation, `預警性封閉`, crosswind/hydroplane, relief, `v3`) | **`9.7 / 9.9`** (`9.95` raw) | **Gold Master** |

## Integrity & Verification Table

| Check | Result | Details |
|---|---|---|
| **Locked SHA-256 Modules** | **`68 / 68` exact** | `47` WP16+M1–M6 + `7` M7 + `7` M8 + `7` M9 |
| **Unit Test Suite (`npm test`)** | **`723 / 723` PASS** | `192` repo (`tests/*.test.ts`) + `531` courier (`test/courierM1..M9.test.mjs`) |
| **M9 Typhoon Dispatch E2E** | **`120 / 120` PASS** | `node scripts/verify-courier-m9.mjs` · peak **`203d / 71m`**, `m9MatCount=1`, `m9LightCount=0`, RTT `8/16`, `0` errors/404s |
| **M8 Cold-Chain & Night-Shift E2E** | **`108 / 108` PASS** | `node scripts/verify-courier-m8.mjs` · `61/61` hashes, `maxMats <= 74` |
| **M7 Mountain Crossings E2E** | **`97 / 97` PASS** | `node scripts/verify-courier-m7.mjs` · `54/54` hashes |
| **M6–M1 & Portal Regression Gates** | **All PASS** | `m6 76/76` · `m5 58/58` · `m4 48/48` · `m3 39/39` · `m2 35/35` · `m1 29/29` · `verify-phase16-portal.mjs failures=0` |
| **Brand & Fleet Safety** | **Verified** | Safe-parody brands only (`山貓宅急送`, `竹風快運`, `台灣海鷗通`, `東油加油站 / EAST OIL`), `heavyCoeRigCount === 0`, `0` real corporate trademarks |

## Quick Start

Requires Node.js and a WebGL2-capable browser.

```bash
npm install
npm run dev                        # http://127.0.0.1:5173/ (add ?autostart=1 to bypass lobby)
npm run build                      # tsc --noEmit && vite build
npm test                           # 723/723 unit tests (192 repo + 531 courier M1–M9)
node scripts/verify-courier-m9.mjs # 120/120 live Chromium M9 E2E + 68/68 SHA-256 lock check
node scripts/verify-courier-m8.mjs # 108/108 live Chromium M8 Cold-Chain & Night-Shift E2E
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
    m9/      Typhoon timeline, corridor closure graph, rockfall detour planner, crosswind/hydroplane physics, relief dispatch & v3 hazard ledger
  geo/       MOI 20 m DTM loader/sampler, mip pyramid, OSM highway compiler & corridor profile solver
  world/     Terrain tiers, road prisms, cut-and-cover portal, ocean, paddies, traffic, POIs & road graph
  physics/   Havok vehicle physics, drivetrain, suspension & steering curve
  engine/    Render pipeline, materials, weather, wet surfaces & shadows
  ui/        HUD modals, Route Advisor, configurator & overlays
  audio/     Procedural WebAudio engine, ambience & effects
test/        Courier M1–M9 unit test suites (node --experimental-strip-types --test)
tests/       Repository unit test suites (tsx --test)
scripts/     Headless Chromium CDP verification harnesses (verify-courier-m1..m9.mjs)
docs/        Screenshots (m6-*.jpg, m7-*.jpg, m8-*.jpg, m9-*.jpg showcase stills) and design notes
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
