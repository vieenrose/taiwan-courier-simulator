# Taiwan Courier Simulator (台灣宅配模擬器)

An original 3D **East-Taiwan B2C parcel courier simulator** built with **Babylon.js**, **TypeScript**, **Vite**, and **Havok** physics. Run last-mile doorstep, smart-locker, convenience-store (CVS), guard-lobby, COD, absent-recipient, and return-pickup routes across the **台9線**, **台11線**, **台30線**, and **台11甲線** corridors on **real MOI 20 m DTM terrain** and **OSM coastline/road geometry**.

Repository: [https://github.com/vieenrose/taiwan-courier-simulator](https://github.com/vieenrose/taiwan-courier-simulator)

![Hualien Port at dusk — dispatch gantry and corridor lighting](docs/screenshots/m4-hualien-port-dusk-dispatch-gantry.jpg)

## Current Status — East-Taiwan B2C Courier Pivot (Milestones 1–4)

- **Fleet tiers (zero heavy COE rigs — `heavyCoeRigCount === 0`):**
  - **Tier 0 — 125cc Scooter** (`TIER_0_SCOOTER_125`) for tight `騎樓` / alley stops and COD runs
  - **Tier 1 — Compact Van** (`TIER_1_COMPACT_VAN`, Town Ace / J Space class) for residential & urban sweeps
  - **Tier 2A — 3.5–5t Dry Box Truck** (`TIER_2A_BOX_3T5`) with hydraulic tail-lift & roll-cage
  - **Tier 2B — 3.5–5t Dual-Zone Reefer** (`TIER_2B_REEFER_DUAL`) with chilled/frozen cold-chain ODE thermodynamics
- **7 Real East-Taiwan `營業所` Hubs:** 花蓮美崙營業所, 吉安中正營業所, 光復糖廠營業所, 瑞穗站前營業所, 玉里中山營業所, 池上復興營業所, and 成功漁港低溫營業所.
- **12 Safe-Parody Brands (zero real corporate trademarks):** 山貓宅急送 (LynxHome), 台灣海鷗通 (GullWay), 竹風快運 (WindGrid), 東榮貨運 (TungJung), 橘皮智取店 (JuPi SmartBox), 波波購・波波速配 (BoBo Swift), PC快購 24h・網速配 (PCFast NetDash), 酷風購 (KooWind), 東華郵務 e郵櫃 (Formosa Post e-PostBox), 8-TWELVE 便利通 (8-12 Mart), 全鄰超商 (AllNeighbor Mart), and 來福好客超商 (LuckyMart HaoKe).
- **Full On-Foot B2C Delivery Loop (M1–M3):** curb parking judgment, hazard flashers, cab exit, cargo door / tail-lift / roll-cage handling, barcode PDA scanning, COD cash change, smart-locker cubby drops & return pickups, guardhouse/lunch rules, 2-call absent-recipient redirects, drop-photo checks, and itemized shift settlement ledgers.
- **Immersion & Feel (M4):** 1P LHD van/truck cockpit and T0 scooter handlebar view with animated wipers, windshield raindrops, and 30 Hz RTT mirrors (`≤ 24` draws); Xbox / DualShock 4 / DualSense controller ergonomics (0.08 deadzone, curved speed-attenuated steering, tail-lift throttle interlock, live glyph switching); diurnal dusk/night/rain weather with EXP2 fog, rain streaks, and wheel spray; 420 m-culled **花蓮港** (Hualien Port), **池上** (Chishang terraced paddies), and **成功漁港** (Chenggong Harbor) landmarks; and living NPC street micro-interactions.
- **Verified:** `npm test` **355/355** (`192` repo + `163` courier) · headless M1–M4 harnesses (`44/44`, `39/39`, `35/35`, `29/29`) · `33/33` protected SHA-256 package hashes intact · High-preset GPU budgets `≤ 270 draws / ≤ 77 materials`, `0` console errors, `0` HTTP 404s.
- **License:** Prime Open-Source Non-Commercial License (POSL-NC) v1.0 (`LicenseRef-Prime-Open-Source-NC-1.0`, see [License](#license)).

## Preview — Milestones 3 & 4

| | |
|:---:|:---:|
| ![Tier 0 125cc scooter 1P handlebar cockpit in an alley COD run](docs/screenshots/m4-t0-scooter-handlebar-1p-alley-cod.jpg) | ![Tier 1 compact van 1P LHD cockpit with rain, wipers, and 30 Hz RTT mirrors](docs/screenshots/m4-t1-lhd-cockpit-rain-wipers-mirrors.jpg) |
| **T0 Scooter 1P Handlebar** — alley navigation & COD handoff | **T1 LHD Cockpit** — wipers, raindrops & 30 Hz RTT mirrors |
| ![Chishang golden-hour terraced paddies landmark](docs/screenshots/m4-chishang-golden-hour-paddies-landmark.jpg) | ![Chenggong Harbor reefer stop and fish auction landmark](docs/screenshots/m4-chenggong-harbor-reefer-fish-auction.jpg) |
| **池上 Golden-Hour Paddies** — 420 m-culled Rift Valley landmark | **成功漁港 Fish Auction** — coastal cold-chain reefer landmark |
| ![Night-lit 8-TWELVE CVS storefront with living street and gamepad HUD](docs/screenshots/m4-cvs-night-lit-living-street-gamepad-hud.jpg) | ![Night approach to Yuchang Tunnel on 台30線 with headlights cutting fog](docs/screenshots/m4-night-ta30-yuchang-headlights-cockpit-or-chase.jpg) |
| **Night CVS Living Street** — sliding doors, scooters & gamepad glyphs | **台30線 玉長隧道 at Night** — headlights, diurnal fog & wet sheen |
| ![Smart locker open-cubby sync and level shift settlement](docs/screenshots/m4-locker-m19-exact-sync-and-level-settlement.jpg) | ![Absent-recipient 2-call workflow redirected to guardhouse](docs/screenshots/m3-absent-recipient-guardhouse-redirect.jpg) |
| **Smart Locker & Settlement** — synced cubby state & level parked rig | **Absent-Recipient Workflow** — 2-call redirect to guardhouse |

## Quick Start

Requires Node.js and a WebGL2-capable browser.

```bash
npm install
npm run dev        # http://127.0.0.1:5173/ (pass -- --port 5174 to change port)
npm run build      # tsc --noEmit && vite build
npm test           # 355/355 unit tests (192 repo + 163 courier)
```

Optional preview of the production build: `npm run preview`.

## Controls

Keyboard bindings are rebindable in **Settings**; gamepad input uses the W3C standard mapping with automatic **Xbox** / **DualShock 4** / **DualSense** glyph switching (`0.08` left-stick deadzone, curved speed-attenuated steering, and tail-lift throttle interlock).

| Action | Keyboard | Xbox / DualSense |
|---|---|---|
| Throttle / brake–reverse | `W` / `S` or `↑` / `↓` | `RT` / `LT` (`R2` / `L2`, analog) |
| Steer / on-foot move | `A` / `D` or `←` / `→` (`WASD` on foot) | Left stick |
| Sprint (on foot) | `Shift` | — |
| Confirm / interact / PDA scan | `E` or `Enter` | `A` / `✕` |
| Cancel / handbrake | `Space` (handbrake) · `Esc` | `B` / `○` |
| Doors / hydraulic tail-lift | — | `X` / `□` |
| Enter / exit cab (on foot) | `F` | `Y` / `△` |
| Turn signals / hazards | `[` / `]` · `X` | `LB` / `RB` (`L1` / `R1`) |
| Toggle camera (1P / chase / orbit) | `C` · `1`–`6` | `R3` |
| Headlights / high beam | `L` / `Y` | `D↑` |
| Wipers cycle | `O` / `U` | `D→` |
| Look around / center look | Mouse drag · `R` | Right stick |
| Mirrors / seat & FOV / advisor | `F2` / `F4` / `F3` (`Tab`) | — |
| World map / career / weather | `M` / `7` / `F7` | — |
| Pause / reset to road | `P` or `Esc` / `Backspace` | `Start` (`Options`) / `Back` (`Share`) |

## Project Structure & Verification

<details>
<summary><strong>Repository layout</strong></summary>

```text
src/
  courier/    M1-M4 courier fleet, on-foot handoffs, depots, brands, HUD, audio,
              1P cockpits, gamepad bridge, landmarks & diurnal weather immersion
  geo/        MOI DTM loader/sampler, OSM highway compiler & corridor profile solver
  world/      terrain tiers, road prisms, cut-and-cover portal, ocean, paddies,
              traffic, POIs, road graph & route guidance
  physics/    Havok vehicle physics, drivetrain, suspension & steering curve
  career/     career progression, economy, garages, drivers & ledger
  engine/     render pipeline, materials, weather, wet surfaces & shadows
  ui/         HUD modals, Route Advisor, configurator & overlays
  audio/      procedural WebAudio engine, ambience & effects
public/       models, textures, audio, env, and Phase 16 GIS data assets
tests/        repo unit test suites (tsx --test)
test/         courier M1-M4 unit test suites (node --experimental-strip-types --test)
scripts/      headless CDP verification harnesses & screenshot capture tools
docs/         screenshots and research notes
data/         GIS attribution and source notes (data/ATTRIBUTION.md)
```

</details>

<details>
<summary><strong>Verification suites</strong></summary>

```bash
# Type-check, production build, and unit tests (355/355)
npx tsc --noEmit
npx vite build --base ./
npm test

# Headless Chromium verification (serves dist/ under /subpath/tts/)
node scripts/verify-courier-m4.mjs
node scripts/verify-courier-m3.mjs
node scripts/verify-courier-m2.mjs
node scripts/verify-courier-m1.mjs
node scripts/verify-phase16-portal.mjs
```

</details>

## License

Released under the **Prime Open-Source Non-Commercial License (POSL-NC) v1.0** (`LicenseRef-Prime-Open-Source-NC-1.0`) — see [LICENSE](LICENSE). It is strictly for non-commercial (personal, hobbyist, academic, research, evaluation, and educational) use only; any commercial use requires a separate written commercial license from the copyright holder.

Terrain and geospatial assets use open data: **MOI 20 m DTM** (Open Government Data License v1.0) and **OpenStreetMap** (ODbL 1.0). Required attribution is in [data/ATTRIBUTION.md](data/ATTRIBUTION.md).
