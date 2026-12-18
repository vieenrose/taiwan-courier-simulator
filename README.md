# Taiwan Truck Simulator — 臺灣貨運模擬器

## Status

- **Phase 10 complete** — branch `vieenrose/ets2-phase0`, Phase 10 feature `522d1c0`, suites/stills `1b24705`.
- An original ETS2-inspired 3D truck-driving game in East Taiwan: haul freight between eight depots along the 台11線 coast and 台9線 Rift Valley for a fictional carrier.
- **Phase 10 additions:** damped 4-point cab-over-chassis spring suspension with live `Cab Suspension` (`駕駛室懸吊`) `0–150%` slider, tuned `380/460/540/620 hp` engines, `4×2/6×2/6×4` chassis and 12-speed Economy/Heavy-Haul gearboxes, multi-stage retarder `0–3`; four-state East Taiwan weather (`Clear / Coastal Mist / Light Drizzle / Pacific Downpour`) with Auto-Cycle, sea/mountain mist, wet asphalt & wet depot concrete PBR with gradual drying; animated 3D cockpit wipers (`OFF / INT / LOW / HIGH`), Low/High-Beam headlights, and layered procedural WebAudio (turbo, air-brake, parking snap, blinker relay, retarder, wiper, rain patter, joint thump); full-screen ETS2 Company HQ with buyable/upgradable regional garages, live orbiting 3D Truck Configurator, named drivers with daily dispatch ledger and itemized per-day finances.
- **Recent phases:** Phase 9 — 4-channel PBR terrain splat, tri-planar cliffs and 擋土牆, 透天厝 streetscapes, roadside night markets, MOTC signals and gantries; Phase 8 — 8 distinct depot layouts, harbor basins and 90° docks, beveled LHD cockpit with 4 RTT mirrors, 5 PBR contract trailers and thin-instanced AI traffic.
- **Verified:** `npm test` **107/107** · `verify-headless` **41/41** · `verify-phase1` **61/61** · `verify-phase2` **28/28** · `verify-phase3` **24/24** · `verify-phase4` **26/26** · `verify-phase5` **17/17** · `verify-phase6` **33/33** · `verify-phase7` **57/57** · `verify-phase8` **52/52** · `verify-phase9` **30/30** · `verify-phase10` **49/49** · `playtest-phase6` **27/27**; zero page/console errors and zero HTTP 404s under `/subpath/tts/`; High budgets within `<300` draws / `<80` materials across required poses.
- **Controls:** `W/S/A/D` or arrows drive · `Space` handbrake · `E` interact · `T` couple · `L` lights · `Y` Low/High beam · `O` wipers `OFF/INT/LOW/HIGH` (`U` legacy cycle) · `F7` weather cycle · `F3/Tab` Route Advisor · `M` world map · `J` freight market · `F5` garage · `7` Company HQ · `C` camera · `F` photo mode. Gamepad: `RT/LT` throttle/brake, left stick steer, `LB+RB` wipers, `L3+R3` headlight beam, D-pad `Left+Right` weather, D-pad `Up+Down` cab suspension.
- **Run:** `npm run dev -- --port 5174` → http://127.0.0.1:5174/
- **Build & verify:** `npx tsc --noEmit` · `npx vite build --base ./` · `node scripts/verify-headless.mjs` · `node scripts/verify-phase1.mjs` … `node scripts/verify-phase10.mjs` · `node scripts/playtest-phase6.mjs`
- **Capture Phase 10 stills:** `npx vite build --base ./ && node scripts/capture-phase10.mjs` (High preset, High DPR, `/subpath/tts/`).

## Preview — Phase 10

![Cockpit in Pacific downpour with sweeping 3D wipers](docs/screenshots/p10-cockpit-rain-wipers.jpg)
![Night cockpit with High-Beam headlights cutting through mist and rain](docs/screenshots/p10-cockpit-night-headlights.jpg)
![Loaded tractor climbing a steep Chishang grade with live grade telemetry](docs/screenshots/p10-cab-suspension-grade.jpg)
![Wet coastal highway under sea and mountain mist](docs/screenshots/p10-wet-highway-mist.jpg)
![Full-screen Company HQ overview with KPIs and itemized daily ledger](docs/screenshots/p10-company-hq.jpg)
![Drivers & Dispatch with named drivers, garage bay assignments and roster](docs/screenshots/p10-fleet-drivers.jpg)
![Live 3D Truck Configurator with live orbiting tractor and equipment options](docs/screenshots/p10-truck-configurator.jpg)
![Owned Hualien garage in the world with fascia sign and three lit bays](docs/screenshots/p10-garage-owned.jpg)

## Selected earlier previews (Phases 8–9)

![Cockpit with beveled LHD interior and 4 RTT mirrors](docs/screenshots/p8-cockpit.jpg)
![Hualien Port depot archetype](docs/screenshots/p8-depot-hualien.jpg)
![Coastal cliffs with 4-channel terrain splat](docs/screenshots/p9-coastal-cliffs.jpg)
![Roadside night market stalls](docs/screenshots/p9-night-market.jpg)
