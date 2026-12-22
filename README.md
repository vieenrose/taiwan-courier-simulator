# Taiwan Courier Simulator (台灣宅配模擬器) — v1.0.0

> **Status: `v1.0.0` Gold Master** — Carbon Multimodal Gate **PASS (`9.6 / 10` Visual & Craft, `9.9 / 10` Engineering & Systems, `0` blockers)** · **`494/494`** unit tests · **`73/73`** live Chromium M6 E2E checks · **`218 draws / 77 mats`** peak (`< 294 / < 79` cap) · **`47/47`** locked SHA-256 core module hashes.

An original 3D **East-Taiwan B2C parcel courier simulator** built with **Babylon.js**, **TypeScript**, **Vite**, and **Havok** physics. Run last-mile doorstep, smart-locker, convenience-store (CVS), guard-lobby, COD, absent-recipient, and return-pickup routes across the Hualien–Taitung corridors on real **MOI 20 m DTM** terrain and **OpenStreetMap** coastline/road geometry.

Repository: [https://github.com/vieenrose/taiwan-courier-simulator](https://github.com/vieenrose/taiwan-courier-simulator)

![Hualien Port at dusk — rotating volumetric beacon beam and red gantry](docs/screenshots/m6-hualien-port-dusk-volumetric-beacon-beam.jpg)

## v1.0.0 Preview Showcase

| | |
|:---:|:---:|
| ![Cold-start Dispatch Lobby with 東油加油站 workshop and 3 upgrades](docs/screenshots/m6-dispatch-lobby-clean-vista-workshop.jpg) | ![T1 compact van 1P LHD cockpit with unified ETA and clear center LCD](docs/screenshots/m6-t1-1p-cockpit-unified-eta-clear-mfd.jpg) |
| **Dispatch Lobby & Workshop** — clean vista, 7 hubs, tour/controls tabs & `東油加油站` upgrades | **T1 1P LHD Cockpit** — unified `HUD === GPS` ETA, clear `FUEL 78%` LCD, wipers & 30 Hz RTT mirror |
| ![Hualien Port dusk volumetric lighthouse beam and gantry](docs/screenshots/m6-hualien-port-dusk-volumetric-beacon-beam.jpg) | ![Chishang smooth valley skirt and irrigation ditch at golden hour](docs/screenshots/m6-chishang-smooth-valley-skirt-irrigation-ditch.jpg) |
| **花蓮港 at Dusk** — rotating volumetric red lighthouse beam & container terminal | **池上 Golden-Hour Paddies** — smooth valley skirt, irrigation ditch & landmark |
| ![台9線 East Rift Valley roadwork signal and speed-camera enforcement with AI queue](docs/screenshots/m6-ta11-roadwork-signal-ai-queue-and-speedcam.jpg) | ![Grounded 東油加油站 pit-stop refuel, tire, and brake maintenance](docs/screenshots/m6-service-pitstop-refuel-and-tire-maintenance.jpg) |
| **`台9線` East Rift Valley Roadwork Signal & Speed Camera** — `單線雙向施工號誌管制`, `測速照相` & AI queue w/ amber blinker | **`東油加油站` Pit-Stop** — grounded service bay for refuel, tires & brake pads |
| ![M19 smart locker compact badge and cargo integrity readout](docs/screenshots/m6-locker-m19-compact-badge-and-cargo-integrity.jpg) | ![Reconciled double-entry shift settlement ledger](docs/screenshots/m6-settlement-reconciled-double-entry-ledger.jpg) |
| **Smart Locker & Cargo Integrity** — compact M19 cubby badge & damage tracking | **Shift Settlement Ledger** — reconciled double-entry payout & `v2` career save |

## Key Features

- **B2C Light Fleet & Full On-Foot Loop (`heavyCoeRigCount === 0`):** Strictly light-duty East-Taiwan courier gameplay — **T0** `125cc` scooter (`TIER_0_SCOOTER_125`), **T1** compact van (`TIER_1_COMPACT_VAN`, Town Ace / J Space class), **T2A** `3.5t` dry box truck (`TIER_2A_BOX_3T5`), and **T2B** dual-zone reefer (`TIER_2B_REEFER_DUAL`) with full on-foot curb parking, hazard flashers, door/tail-lift/roll-cage handling, PDA barcode scanning, COD cash change, smart-locker cubbies, guard-lobby drops, 2-call absent-recipient redirects, and return pickups.
- **Authentic East-Taiwan Geography & Safe-Parody Brands:** Public Hualien–Taitung corridors (`台9線`, `台11線`, `台30線 玉長公路`), landmarks (**花蓮港**, **池上稻浪 & 奉茶樹**, **成功漁港**, 玉長隧道東口), and **7 real East-Taiwan `營業所` street addresses** (花蓮美崙, 吉安中正, 光復糖廠, 瑞穗站前, 玉里中山, 池上復興, 成功漁港低溫), paired with **12 safe-parody courier/retail brands** plus safe-parody **`東油加油站`** (`east_oil`) — zero real corporate trademarks.
- **1P Cockpits, Mirrors, Kinematics & Audio:** Left-hand-drive van/truck and `125cc` scooter 1P cockpits with animated wipers, `512×256` windshield raindrop masks, **30 Hz `MIRROR_PROXY_MASK` wing-mirror RTT** (`8` draws), exact same-tick unified ETA (`HUD === 3D cab GPS`), spring-damped cab suspension nod, and procedural WebAudio cues.
- **Living Traffic, Road Events & Career Economy:** Cold-start **Dispatch Lobby** (`?autostart=1` bypass for headless harnesses), **5-step onboarding coach pills**, **9-car IDM-lite lane-aware traffic AI** with amber blinkers & night headlamp dipping, **`單線雙向施工號誌管制`** (alternating single-lane roadwork signals), **`測速照相`** speed-camera enforcement, **`東油加油站`** pit-stop wear & **3 fleet upgrades** (`防潑水廣角輔助鏡`, `藍牙指環快掃器`, `雙溫強化保冷簾／省力爬梯手推車`), reconciled **double-entry shift settlement ledger**, and **`tts.courier.career.v2`** FNV-1a LocalStorage persistence (with `v1 → v2` migration and corrupt-save recovery).

## Quick Start

Requires Node.js and a WebGL2-capable browser.

```bash
npm install
npm run dev                        # http://127.0.0.1:5173/ (add ?autostart=1 to bypass lobby)
npm run build                      # tsc --noEmit && vite build
npm test                           # 494/494 unit tests (repo + courier M1–M6)
node scripts/verify-courier-m6.mjs # 73/73 live Chromium M6 E2E + 47/47 SHA-256 lock check
```

Headless harnesses and quick test runs can append **`?autostart=1`** to the URL to skip the cold-start Dispatch Lobby and drop directly into an active shift.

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
  geo/       MOI 20 m DTM loader/sampler, mip pyramid, OSM highway compiler & corridor profile solver
  world/     Terrain tiers, road prisms, cut-and-cover portal, ocean, paddies, traffic, POIs & road graph
  physics/   Havok vehicle physics, drivetrain, suspension & steering curve
  engine/    Render pipeline, materials, weather, wet surfaces & shadows
  ui/        HUD modals, Route Advisor, configurator & overlays
  audio/     Procedural WebAudio engine, ambience & effects
test/        Courier M1–M6 unit test suites (node --experimental-strip-types --test)
tests/       Repository unit test suites (tsx --test)
scripts/     Headless Chromium CDP verification harnesses (verify-courier-m6.mjs, etc.)
docs/        Screenshots (m6-*.jpg showcase stills) and design notes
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
