# Taiwan Courier Simulator (台灣宅配模擬器) — v3.4.0

> **Status: `v3.4.0` (M19 Gold Master)** · **Gemini 4 Neon (`Tâche`) Gate: `UNCONDITIONAL PASS — 9.28 / 10`** (`464.2 / 500`, `+0.21` vs `v3.3.0` `9.07 / 10`), **`10 / 10` binary rules PASS (`R1..R10`)**, **`50 / 50` scorecard cells `≥ 8.5`** (min `8.6` S6 C1, max `9.7`) · DGX Spark NVIDIA GB10 (`--use-angle=gl-egl`): `stage2Cold = 2,274 ms` (`≤ 3.2 s`), `Career estVram = 348.95 / 350.0 MB` (hard cap `365.0 MB`), `maxDraws = 970 / 1,050`, `maxMats = 179 / 185` (hard cap `200`), `maxUnifiedPlates = 4 / 4`, `maxM19Plates = 2 / 2`, `0.000 MB` 600-frame heap growth (`nanCount = 0`) · **`1,773 / 1,773`** unit tests · **`verify:m19:aa` `19 / 19`**, **`verify:m18:aa` `20 / 20`**, **`verify:m17:aa` `28 / 28`** · **`136 / 136`** locked `m1..m18` hashes intact · **`8 / 8`** pure-TS M19 modules (no `index.ts`) · **`4 / 4`** real Nano Banana 3 M19 2K PBR plates (`12 / 12` maps, `12 MiB` BC7-mipmapped) · `SIM-19-01..06`, zero tofu glyphs (`bad = 0`), `0` CDN/page/HTTP errors, fictional parody brands only.

An original 3D **East-Taiwan B2C parcel courier simulator** built with **Babylon.js**, **TypeScript**, **Vite**, and **Havok** physics. Complete the **M1–M19 East-Taiwan Courier Arc** across Hualien–Taitung and South-Link corridors on real **MOI 20 m DTM** terrain and **OpenStreetMap** coastline/road geometry: **`v1.0.0`** (M1–M6 Core Loop / 4-Tier Fleet / 1P Immersion) → **`v1.1.0`** (M7–M8 Mountain Crossings & Cold-Chain Night-Shift) → **`v1.2.0`** (M9 Typhoon Dispatch) → **`v1.3.0`** (M10 Procedural WebAudio/Foley & Taitung Southern Extension) → **`v2.0.0`** (3D Modeling & PBR Rendering Overhaul) → **`v2.1.0`** (South-Link Highway PBR, DualSense/Xbox Gamepad Haptics, 90s Replay/Photo Mode & Daily Seeds) → **`v2.2.0`** (Game Feel & Kinesthetics, `?mode=crucible400` 400m 5-Beat Calibration Track, `window.__gfTelemetry` & `PG-01..PG-10` Playability Gate, HUD Subtraction, Driver-Canted GPS Cradle, Concentric 3D Chrome Gauge Bezels, Synchronous Career CSM Shadows & Live Dawu Harbor / Jinlun Viaduct RTT Mirrors) → **`v2.3.0`** (Milestone 13 — Commercial AA Hero Modeling, 1P Cab, Hero Fleet, Taiwan Qilou Streetscape, HDR Bloom/CSM/Triplanar Coastal Shaders & `< 3.2 s` Off-Thread Worker Boot) → **`v2.4.0`** (Milestone 14 — Commercial AA 24h Dynamic Time-of-Day, Wet-Puddle/Wiper Shaders, `草埔森永隧道` Interior & East-Taiwan WebAudio Soundscape) → **`v3.0.0`** (Milestone 15 — Living Taiwan World: Taiwanese scooter traffic, 6-DOF cab suspension, closed-loop 5-stop East-Taiwan delivery shift, diegetic MFD/GPS settlement & triple live RTT mirrors) → **`v3.1.0`** (Milestone 16 — Playable 125cc Scooter, Rockfall Control, Jinlun Crosswinds, Career Garage & Nano Banana 3 PBR Gold Master) → **`v3.2.0`** (Milestone 17 — Harbor Auction Cold Chain, Yuli Night Market Closure, Parcel Fragility, East-Taiwan Microclimate Fronts, Township Multi-Stop Shift, Rival Courier AI, Scooter Maintenance & Zone-Resident Nano Banana 3 PBR Gold Master) → **`v3.3.0`** (Milestone 18 — Fugang Ferry Pier Cutoff, TRA Level Crossing & Express Handoff, Zhiben Hot-Spring Switchback, Smart-Locker Overflow/RMA & Dulan Coastal Co-op Proxy Gold Master) → **`v3.4.0`** (Milestone 19 — Liushishi Daylily Switchback, Agri-Coop Pre-Cool Cold Chain, Yusu Morning Market Alley, School-Lane Cutoff & County 193 Orchard Lane — Gold Master).

Repository: [https://github.com/vieenrose/taiwan-courier-simulator](https://github.com/vieenrose/taiwan-courier-simulator)

![Commercial AA 24h Golden Hour Taimali Post Office with warm atmospheric haze and coastal lighting in v2.4.0 Gold Master](docs/screenshots/m14-aa-03-golden-hour-taimali-po-3p.jpg)

## v3.4.0 (Milestone 19 — Liushishi Daylily Switchback, Agri-Coop Pre-Cool Cold Chain, Yusu Morning Market Alley, School-Lane Cutoff & County 193 Orchard Lane — Gold Master)

- **Gate Result:** **`UNCONDITIONAL PASS — 9.28 / 10`** (`464.2 / 500`, `+0.21` vs `v3.3.0` `9.07 / 10`, Gemini 4 Neon (`Tâche`) M19 Gold Master gate; **`10 / 10`** binary rules PASS `R1..R10`, **`50 / 50`** scorecard cells `≥ 8.5`, min `8.6` on S6 C1, max `9.7`).
- **M19 Modules & PBR:** `8/8` pure-TS modules (no `index.ts`, zero Babylon/DOM/WebAudio/Node imports), `4/4` real Nano Banana 3 2K PBR plates (`12/12` runtime maps: `1024px` Albedo + `1024px` OpenGL `+Y` Normal + `512px` packed ORM; `12.0 MiB` BC7-mipmapped estimate; unified residency `≤ 4/4` plates and M19 residency `≤ 2/2` plates), `SIM-19-01..06` and zero-GC M19 invariant verifier.
- **DGX Spark NVIDIA GB10 (`--use-angle=gl-egl`) Benchmarks:** `stage2Cold = 2,274 ms` (`≤ 3.2 s`), `Career estVram = 348.95 / 350.0 MB` (hard cap `365.0 MB`), `maxDraws = 970 / 1,050`, `maxMats = 179 / 185` (hard cap `200`), `maxUnifiedPlates = 4 / 4`, `maxM19Plates = 2 / 2`, `0.000 MB` 600-frame heap growth (`nanCount = 0`).
- **Verification Proof:** **`1,773 / 1,773`** unit tests, **`verify:m19:aa` `19 / 19`**, **`verify:m18:aa` `20 / 20`**, **`verify:m17:aa` `28 / 28`**, **`136 / 136`** locked `m1..m18` SHA-256 hashes intact, `8/8` pure-TS M19 modules, `10/10` fresh `2560×1440` M19 AA stills, zero tofu glyphs (`bad = 0`), `0` CDN/page/HTTP errors, fictional parody brands only.

### v3.4.0 Gold Master Showcase (10/10 Tracked 2560×1440 Stills)

| | |
|:---:|:---:|
| ![M19 Liushishi daylily switchback T1 3P](docs/screenshots/m19-aa-01-liushishi-daylily-switchback-t1-3p.jpg) | ![M19 Zhutian checkpoint embankment 1P](docs/screenshots/m19-aa-02-liushishi-checkpoint-embankment-1p.jpg) |
| **01 — Liushishi Daylily Switchback 3P** — Liushishi daylily switchback T1 3P, gantry, terraced basalt, pavilion | **02 — Zhutian Checkpoint Embankment 1P** — Zhutian checkpoint 1P cab, live RTT mirrors, D1@18 |
| ![M19 Agri-Coop pre-cool dock T2B 3P](docs/screenshots/m19-aa-03-agricoop-precool-dock-t2b-3p.jpg) | ![M19 Agri-Coop batch scanner 1P](docs/screenshots/m19-aa-04-agricoop-batch-scanner-1p.jpg) |
| **03 — Agri-Coop Pre-Cool Dock 3P** — Agri-Coop pre-cool dock T2B, fascia, cold-chain pallets | **04 — Agri-Coop Batch Scanner 1P** — 1P gloved PDA batch scan, Agricoop fascia |
| ![M19 Yusu morning market alley scooter 3P](docs/screenshots/m19-aa-05-morning-market-alley-scooter-3p.jpg) | ![M19 morning market stall COD 1P](docs/screenshots/m19-aa-06-morning-market-stall-cod-1p.jpg) |
| **05 — Yusu Morning Market Alley 3P** — Yusu morning market alley T0 scooter, tarps, storefront terminus | **06 — Morning Market Stall COD 1P** — 1P scooter Stall 08 COD, live mirrors, faced vendors |
| ![M19 school-lane fluorescent cutoff T2A 3P](docs/screenshots/m19-aa-07-school-lane-fluorescent-cutoff-t2a-3p.jpg) | ![M19 school guardhouse hand-truck 1P](docs/screenshots/m19-aa-08-school-guardhouse-handtruck-1p.jpg) |
| **07 — School-Lane Fluorescent Cutoff 3P** — School-lane fluorescent cutoff T2A, `當心兒童`, green zebra | **08 — School Guardhouse Hand-Truck 1P** — 1P guardhouse hand-truck PDA, school gate arch |
| ![M19 County 193 agricart yield T2A 3P](docs/screenshots/m19-aa-09-county193-agricart-yield-t2a-3p.jpg) | ![M19 valley harvest settlement sunset 3P](docs/screenshots/m19-aa-10-valley-harvest-settlement-sunset-3p.jpg) |
| **09 — County 193 Agricart Yield 3P** — County 193 orchard yield pocket T2A, agricart, layered ridges | **10 — Valley Harvest Settlement Sunset 3P** — Valley harvest settlement sunset 3P, reefer + scooter, S-rank settlement |

## v3.3.0 (Milestone 18 — Fugang Ferry Pier, TRA Rail Crossing, Zhiben Hot-Spring Switchback, Smart-Locker Overflow/RMA & Dulan Coastal Co-op — Gold Master)

- **Gate Result:** **`UNCONDITIONAL PASS — 9.07 / 10`** (`453.6 / 500`, `+0.14` vs `v3.2.0` `8.93 / 10`, Gemini 4 Neon (`Tâche`) M18 Gold Master gate; **`10 / 10`** binary rules PASS `R1..R10`, **`50 / 50`** scorecard cells `≥ 8.0`, min `8.5` on S6 Composition & Geometry Integrity, max `9.6` on S10 Taiwan Cultural Authenticity).
- **M18 Modules & PBR:** `8/8` pure-TS modules (no `index.ts`, zero Babylon/DOM/WebAudio/Node imports), `4/4` real Nano Banana 3 2K PBR plates (`12/12` runtime maps: `1024px` Albedo + `1024px` OpenGL `+Y` Normal + `512px` packed ORM; `12.0 MiB` BC7-mipmapped estimate; M16 ORM repacked to `512px`, `15.0 MiB` est BC7 VRAM; unified residency `≤ 4/4` plates and M18 residency `≤ 2/2` plates), `SIM-18-01..06` and zero-GC `M18InvariantVerifier`.
- **DGX Spark NVIDIA GB10 (`--use-angle=gl-egl`) Benchmarks:** `stage2Cold = 2,454.3 ms` (`≤ 3.2 s`), `Career estVram = 348.95 / 350.0 MB` (hard cap `365.0 MB`), `maxDraws = 918 / 1,100`, `maxMats = 181 / 185` (hard cap `200`), `maxUnifiedPlates = 4 / 4`, `maxM18Plates = 2 / 2`, `0.000 MB` 600-frame heap growth (`nanCount = 0`).
- **Verification Proof:** **`1,649 / 1,649`** unit tests (`840` tsx + `809` node), **`verify:m18:aa` `20 / 20`**, **`verify:m17:aa` `28 / 28`**, **`128 / 128`** locked `m1..m17` SHA-256 hashes intact, `8/8` pure-TS M18 modules, `10/10` fresh `2560×1440` M18 AA stills, zero tofu glyphs (`bad = 0`), `0` CDN/page/HTTP errors, fictional parody brands only.

### v3.3.0 Gold Master Showcase (10/10 Tracked 2560×1440 Stills)

| | |
|:---:|:---:|
| ![M18 Fugang ferry ramp cutoff T2B 3P](docs/screenshots/m18-aa-01-fugang-ferry-ramp-cutoff-t2b-3p.jpg) | ![M18 Fugang weighbridge salt-wrap 1P](docs/screenshots/m18-aa-02-fugang-weighbridge-saltwrap-1p.jpg) |
| **01 — Fugang Ferry Ramp Cutoff 3P** — `黑潮海運` Ro-Ro ferry ramp, backed T2B reefer, T-10 cutoff board & marine concrete pier | **02 — Fugang Weighbridge & Salt-Wrap 1P** — `168 / 180 kg` digital scale, forklift-cutout pallets & brass-grommet salt-spray tarp |
| ![M18 TRA crossing boom yellow box T2A 3P](docs/screenshots/m18-aa-03-tra-crossing-boom-yellowbox-t2a-3p.jpg) | ![M18 TRA station express handoff 1P](docs/screenshots/m18-aa-04-tra-station-express-handoff-1p.jpg) |
| **03 — TRA Crossing Boom & Yellow Box 3P** — `東線鐵路局` passing EMU, lowered boom, `停止線`, yellow `網狀線` & weathered wet asphalt | **04 — TRA Station Express Handoff 1P** — `關山車站行李轉運站` canopy, slanted rain streaks, cowl wipers & live dual RTT mirrors |
| ![M18 Zhiben hot-spring steam switchback T2A 3P](docs/screenshots/m18-aa-05-zhiben-hotspring-steam-switchback-t2a-3p.jpg) | ![M18 hot-spring inn scooter shuttle 1P](docs/screenshots/m18-aa-06-hotspring-inn-scooter-shuttle-1p.jpg) |
| **05 — Zhiben Hot-Spring Switchback 3P** — `知本溫泉路` 14% wet basalt grade, geothermal curb steam & `湯泉旅宿聯盟` gate | **06 — Hot-Spring Inn Scooter Shuttle 1P** — `12 km/h` T0 shuttle entry, live dual RTT mirrors, sulfur mist & volcanic hillside |
| ![M18 smart-locker overflow RMA T2A 3P](docs/screenshots/m18-aa-07-smartlocker-overflow-rma-t2a-3p.jpg) | ![M18 smart-locker reslot scanner 1P](docs/screenshots/m18-aa-08-smartlocker-reslot-scanner-1p.jpg) |
| **07 — Smart-Locker Overflow & RMA 3P** — `好鄰居智取店 100% 滿櫃`, `出貨配送` / `退貨 RMA` totes, `科技執法 紅線禁停` & wet neon reflections | **08 — Smart-Locker Reslot Scanner 1P** — gloved 1P rugged PDA (`出倉件：12 / 12 清點無誤 ✓`) & rain-night street reflections |
| ![M18 coastal turnout tour-bus yield T2B 3P](docs/screenshots/m18-aa-09-coastal-turnout-tourbus-yield-t2b-3p.jpg) | ![M18 Dulan co-op proxy signoff 3P](docs/screenshots/m18-aa-10-dulan-coop-proxy-signoff-3p.jpg) |
| **09 — Coastal Turnout Tour-Bus Yield 3P** — `台11線` 07:10 Pacific dawn, lush coastal headland, `花東觀光` tour bus & T2B turnout yield | **10 — Dulan Co-op Proxy Signoff 3P** — `都蘭柑仔店` raised mint shutter, warm stocked interior, dual red/green `郵筒` & OTP handoff |

## v3.2.0 (Milestone 17 — Harbor Harvest, Night Market Closure, East-Taiwan Microclimate & Zone-Resident NB3 PBR — Gold Master)

- **Gate Result:** **`UNCONDITIONAL PASS — 8.93 / 10`** (Gemini 4 Neon M17 Gold Master gate; **`10 / 10`** binary rules PASS, **`50 / 50`** scorecard cells `≥ 8.0`).
- **M17 Modules & PBR:** `8/8` pure-TS modules (`114` M17 unit tests, zero Babylon/DOM/WebAudio/Node imports), `6/6` real Nano Banana 3 2K PBR plates (`18/18` runtime maps: `1024px` Albedo + `1024px` OpenGL `+Y` Normal + `512px` packed ORM; `18.0 MiB` BC7-mipmapped estimate; zone residency `≤ 2` active plates), `SIM-17-01..06` and in-place `M17InvariantVerifier`.
- **DGX Spark NVIDIA GB10 (`gl-egl`) Benchmarks:** `stage1Cold = 593.8 ms`, `stage2Cold = 2,151.3 ms` (`≤ 3.2 s`; warm `853.9 / 1,707.2 ms`), `Career estVram = 362.7 / 365.0 MB` (`Crucible = 242.1 / 245.0 MB`), `maxDraws = 1,070 / 1,100`, `maxMats = 200 / 200`, `0.000 MB` 600-frame heap growth.
- **Verification Proof:** **`1,529 / 1,529`** unit tests (`720` tsx incl. `114` M17 + `809` courier), **`verify-aa-m17.mjs` `28 / 28`**, **`120 / 120`** locked `m1..m16` SHA-256 hashes intact, `8/8` pure-TS M17 modules, `10/10` fresh `2560×1440` M17 AA stills, `0` CDN/page/HTTP errors, and existing sequential gl-egl suites PASS (`verify-aa-m16.mjs` `33/33`, M15 `25/25`, M14 `17/17`, M13 `14/14`, PG `10/10`, M11 `172/172`, v2.0 PBR `74/74`).

### v3.2.0 Gold Master Showcase — M17 Harbor, Night Market, Temple, Huadong Valley & Zone-Resident NB3 PBR (`10/10` Tracked `2560×1440` Stills)

| | |
|:---:|:---:|
| ![M17 harbor quay cold-chain T2B 3P](docs/screenshots/m17-aa-01-harbor-quay-coldchain-t2b-3p.jpg) | ![M17 harbor icebox atlas loadout 1P](docs/screenshots/m17-aa-02-harbor-icebox-atlas-loadout-1p.jpg) |
| **01 — Harbor Quay Cold-Chain 3P** — 大武漁港 quay PBR, T2B reefer, cold-chain gantry & cargo | **02 — Harbor Icebox Atlas Loadout 1P** — `東海岸鮮魚拍賣`, 碎冰・冷凍保鮮 20kg, 池上米 / 鹿野紅烏龍 cargo |
| ![M17 Yuli night market closure barricade T2B 3P](docs/screenshots/m17-aa-03-yuli-nightmarket-barricade-t2b-3p.jpg) | ![M17 night market scooter walk-speed 1P](docs/screenshots/m17-aa-04-nightmarket-scooter-walk-speed-1p.jpg) |
| **03 — `玉里` Night Market Closure 3P** — wet terrazzo, striped awnings, `夜市徒步區` closure signs & T2B stop | **04 — Night Market 125cc Walk-Speed 1P** — `12 km/h` LCD, upright live RTT mirrors & vendor corridor |
| ![M17 temple hongzhuan granite courtyard T2A 3P](docs/screenshots/m17-aa-05-temple-hongzhuan-courtyard-t2a-3p.jpg) | ![M17 Huadong gravel valley road T2A 3P](docs/screenshots/m17-aa-06-huadong-gravel-valley-road-t2a-3p.jpg) |
| **05 — Temple Red Brick & Granite 3P** — 紅磚 + 觀音山花崗岩 courtyard, bronze 天公爐 & enriched 玉里協天宮 hall | **06 — `花東縱谷` Gravel Valley Road 3P** — matte weathered asphalt, gravel shoulders, paddies & leafy bend |
| ![M17 foehn heat surge cold-chain cab 1P](docs/screenshots/m17-aa-07-foehn-heat-surge-coldchain-cab-1p.jpg) | ![M17 depot hot-swap reefer & icebox 3P](docs/screenshots/m17-aa-08-depot-hotswap-reefer-icebox-3p.jpg) |
| **07 — Foehn Heat-Surge Cold-Chain 1P** — `焚風高溫警報 39.5°C`, cold-chain warning, `D3 46 km/h` & live mirrors | **08 — Depot Hot-Swap 3P** — `東榮冷鏈轉運站`, T2B/T0 staged bays, stencils & yard props |
| ![M17 rival couriers two-stage turn 3P](docs/screenshots/m17-aa-09-rival-couriers-two-stage-turn-3p.jpg) | ![M17 night scooter shop maintenance 1P](docs/screenshots/m17-aa-10-night-scooter-shop-maintenance-1p.jpg) |
| **09 — Rival Couriers Two-Stage Turn 3P** — 太平洋快送 / 花東急便 riders, `待轉區` & single red signal | **10 — Night Scooter Shop Maintenance 1P** — `東榮機車行` open bay, torus tires, mechanic & `保養費用 NT$ 2,831` |

## v3.1.0 (Milestone 16 — Playable 125cc Scooter, Rockfall Control, Jinlun Crosswinds, Career Garage & Nano Banana 3 PBR Commercial AA Gold Master)

### Carbon (`Tâche`) Strict Uncurved Commercial AA Gate (`v3.1.0`)

- **Gate Result:** **`UNCONDITIONAL PASS — 8.77 / 10`** (`8.772 / 10`, `438.6 / 500`, Carbon (`Tâche`) strict uncurved Commercial AA gate)
- **Rule & Cell Breakdown:** **`10 / 10`** rules PASS, **`50 / 50`** cells `≥ 8.0` (min **`8.3`**, max **`9.2`**) — **`+0.04 / 10`** vs `v3.0.0` (`8.73 / 10`), **`+0.16 / 10`** vs `v2.4.0` (`8.61 / 10`)
- **DGX Spark NVIDIA GB10 (`gl-egl`) Benchmarks:**
  - **Stage-2 Worker Boot:** **`2.31 s`** (`2,310.3 ms ≤ 3.2 s`; `stage1Cold = 793.6 ms`; warm `720.1 / 1,741.8 ms`)
  - **Scene & Memory Budgets:** `Career estVram = 356.7 / 365.0 MB` (`Crucible = 236.1 / 245.0 MB`), `maxDraws = 878 / 1,100`, `maxMats = 196 / 200`, `0.000 MB` 600-frame heap growth
  - **Compiled AA Asset Pack:** `10/10` M13 GLBs (`26.83 MB`) + `2/2` M16 GLBs (`4,054`-tri hero scooter `1,164 KB`, `1,886`-tri rockfall kit `98 KB`), `5/5` real **Nano Banana 3** 2K PBR plates (`15/15` maps, 1024px runtime BC7-mipmapped `20.0 MiB`, `OPENGL_PLUS_Y`, `0` procedural fallbacks)
- **M16 Highlights:**
  - **Playable `125cc` Taiwanese Delivery Scooter (`機車宅配員`):** 1P handlebars/fairing, backlit LCD dash (`冷鏈 4.0°C`, `後箱 4/6`, `金崙大橋 強陣風 24m/s`), dual live RTT mirrors, 34° lean / opposite-sign counter-steer / 1.85 m alley radius, Article 88 legal load discipline (`<= 80 kg`), `宅配保溫後箱` 92° open lid with silver EPE foil cavity + cold-chain parcels and single `保溫快遞 / INSULATED DELIVERY` plaque, sharp `台灣省 M16-8829` plate.
  - **`落石警戒單線雙向管制` Director:** portable solar LED countdown signal trailers (`18` red countdown in the 1P windshield), Jersey barriers, taper cones, tripod warning board, alternating single-lane cycle (`SIM-16-02`, zero head-on collisions).
  - **`金崙大橋` Typhoon Crosswind Engine:** T2B 3.65x roll vs T1, counter-steer drift `0.113 m` vs `4.5 m` unsteered, wet-debris friction, rain FX, tapered seam-free windscreen, yellow rain-poncho 3P riders, viaduct overhanging Pacific surf, Fresnel wave-shaded ocean.
  - **Career Garage & Offline `花東` Dispatch Radio:** 3P garage fleet selector (`T0 125cc / T1 flatbed / T2A dry-box / T2B reefer`), emissive `東榮速配 · 生涯車庫` fascia, painted bay stencils, NT$ ledger + T2B unlock/swap, `草埔森永隧道` zero-125cc detour gantry (`台9戊`), offline `花東 / 南迴` dispatch radio/weather ticker.
  - **Real Nano Banana 3 2K PBR plates:** `洗石子 騎樓`, `透天厝` ceramic mosaic tile, weathered `台9線` asphalt, corrugated `鐵皮屋`, scooter/top-box decal atlas.
  - **M16.2 S10 Night-Cluster Luminance Fix:** Babylon.js 7 glTF loader `maxSimultaneousLights` snapshot/restore fix (night cluster `meanLum 214.44 -> 15.02`, blown pixels `55.71% -> 0.00%`).
- **Verification Proof:** **`1,415 / 1,415`** unit tests, **`11 / 11`** sequential suites (`verify-aa-m16.mjs` **`33 / 33`**, M15 `25/25`, M14 `17/17`, M13 `14/14`, PG `10/10`, M11 `172/172`, v2.0 PBR `74/74`), **`112 / 112`** locked `m1..m15` pure-TS SHA-256 hashes + **`8 / 8`** pure-TS `m16` modules, **`SIM-16-01..05`** + **`DSP-01..05`** probes, `HEAVY_COE_RIG_COUNT === 0`, `0` CDN, fictional parody brands only.

### v3.1.0 Showcase — Playable 125cc Scooter, Rockfall Control, Jinlun Crosswinds, Career Garage & Nano Banana 3 PBR (`10/10` Tracked `2560×1440` Stills)

| | |
|:---:|:---:|
| ![M16 garage fleet selector 3P with T2B T2A T1 T0 bays](docs/screenshots/m16-aa-01-garage-fleet-selector-3p.jpg) | ![M16 scooter 1P qilou alley drop with LCD and dual RTT mirrors](docs/screenshots/m16-aa-02-scooter-1p-qilou-alley-drop.jpg) |
| **01 — Garage Fleet Selector 3P** — `T2B / T2A / T1 / T0` bays, emissive `東榮速配 · 生涯車庫` fascia & painted bay stencils | **02 — Scooter 1P `騎樓` Alley Drop** — LCD `28 km/h`, dual RTT mirrors, `洗石子` + mosaic PBR |
| ![M16 open 92 degree insulated top-box and PDA scan 1P](docs/screenshots/m16-aa-03-scooter-topbox-doorstep-1p.jpg) | ![M16 Tai9 rockfall signal hold 1P with LED 18 countdown](docs/screenshots/m16-aa-04-tai9-rockfall-signal-hold-1p.jpg) |
| **03 — Open 92° Insulated Top-Box & PDA Scan** — EPE foil cavity, cold-chain parcels, `M16-8829` plate | **04 — `台9線` Rockfall Signal Hold 1P** — LED `18` countdown, cones/barriers, wave-shaded ocean |
| ![M16 rockfall single-lane pass 3P with Dongrong 3.5T](docs/screenshots/m16-aa-05-rockfall-single-lane-pass-3p.jpg) | ![M16 Jinlun viaduct typhoon crosswind T2B 3P](docs/screenshots/m16-aa-06-jinlun-viaduct-crosswind-t2b-3p.jpg) |
| **05 — Rockfall Single-Lane Pass 3P** — `東榮貨運` 3.5T, green `27` aspect | **06 — `金崙大橋` Typhoon Crosswind 3P** — T2B reefer, yellow-poncho scooter convoy, ocean drop-off |
| ![M16 scooter typhoon counter-steer 1P with live mirrors](docs/screenshots/m16-aa-07-scooter-typhoon-countersteer-1p.jpg) | ![M16 Caopu tunnel 125cc detour sign 1P](docs/screenshots/m16-aa-08-caopu-tunnel-scooter-detour-sign-1p.jpg) |
| **07 — Scooter Typhoon Counter-Steer 1P** — `52 km/h 雨天模式`, 24 m/s gust warning, live mirrors | **08 — `草埔森永隧道` 125cc Detour 1P** — `台9戊` shield, banded drums, dark bore, seam-free windscreen |
| ![M16 Yuli night rain qilou PBR showcase 1P](docs/screenshots/m16-aa-09-yuli-night-qilou-pbr-showcase-1p.jpg) | ![M16 night depot settlement PBR 1P with S10 night-cluster fix](docs/screenshots/m16-aa-10-night-depot-settlement-pbr-1p.jpg) |
| **09 — `玉里` Night Rain `騎樓` PBR 1P** — smart locker B04 open, PDA `21:12`, `透天厝` tile | **10 — Night Depot Settlement 1P** — `花東配送 GPS · 結算`, `實領 NT$ 4,240`, S10 night-cluster fix |

## v3.0.0 (Milestone 15 — Living Taiwan World Commercial AA Gold Master)

### Carbon (`Tâche`) Strict Uncurved Commercial AA Gate (`v3.0.0`)

- **Gate Result:** **`UNCONDITIONAL PASS — 8.73 / 10`** (`436.3 / 500`, `8.726 / 10` exact, Carbon (`Tâche`) strict uncurved Commercial AA gate)
- **Rule & Cell Breakdown:** **`10 / 10`** rules PASS, **`50 / 50`** cells `≥ 8.0` (min **`8.1`**, max **`9.1`**) — **`+0.12 / 10`** vs `v2.4.0` (`8.61 / 10`), **`+0.21 / 10`** vs `v2.3.0` (`8.52 / 10`) and **`+0.33 / 10`** vs `v2.2.0` (`8.40 / 10`)
- **DGX Spark NVIDIA GB10 (`gl-egl`) Benchmarks:**
  - **Stage-2 Worker Boot:** **`2.18 s`** (`2,182.7 ms ≤ 3.2 s`; `stage1Cold = 653 ms`)
  - **Scene & Memory Budgets:** `Career estVram = 337.3 / 365.0 MB` (`Crucible = 216.7 / 245.0 MB`), `maxDraws = 699 / 1,100`, `maxMats = 176 / 200`, `0.000 MB` 600-frame heap growth, `10/10` manifest-valid GLBs (`26.825 MB`)
- **M15 Living Taiwan World Highlights:**
  - **Taiwanese Scooter Traffic:** `機車待轉區` two-stage turns and curb filtering with deterministic `SIM-01` containment, box-wait, hazard yield and zero diagonal-cut violations.
  - **East-Taiwan Road Law:** `台9線` coastal platoon behaviour and `草埔森永隧道` zero-125cc road law with low-beam and tunnel rumble enforcement.
  - **6-DOF Cab & Haptics:** 6-DOF cab suspension, `出入平安` secondary pendulum charm, and Xbox/DualSense dual-rumble plus adaptive trigger haptics (`SIM-02`, `SIM-03`).
  - **Closed-Loop Delivery Shift:** 5-stop East-Taiwan `營業所 -> 透天厝 / 郵局 / 智取店 / 漁港冷鏈 COD` shift with parking-brake interlock, smart-locker state machine, zero-discrepancy COD settlement and XP promotion (`SIM-04`).
  - **Diegetic Cab MFD & Settlement:** cab MFD plus `花東配送 GPS · 結算` presentation, with triple live RTT mirrors verified at day `0.08–0.24%` dark, tunnel `0.00%` dark and night reverse dock `0.69–1.30%` dark.
  - **Full Regression & Safety Proof:** **`1,298 / 1,298`** unit tests, **`10 / 10`** sequential suites, **`104 / 104`** locked `m1..m14` pure-TS SHA-256 hashes + **`8 / 8`** pure-TS `m15` modules, `HEAVY_COE_RIG_COUNT === 0`, `0` CDN, fictional parody brands only.

### v3.0.0 Showcase — Living Taiwan World (`10/10` Tracked `2560×1440` Stills)

| | |
|:---:|:---:|
| ![M15 depot morning loadout 1P](docs/screenshots/m15-aa-01-depot-morning-loadout-1p.jpg) | ![M15 qilou daizhuan scooter box 1P](docs/screenshots/m15-aa-02-qilou-daizhuan-scooter-box-1p.jpg) |
| **01 — Depot Morning Loadout 1P** — `東榮貨運 台東營業所` first loading bay, morning `PACIFIC_DAWN` light & diegetic cab MFD | **02 — Qilou `待轉區` Scooter Box 1P** — two-stage `機車待轉區` turn box, scooter curb filtering & living qilou streetscape |
| ![M15 coastal Tai9 platoon vista 3P](docs/screenshots/m15-aa-03-coastal-tai9-platoon-vista-3p.jpg) | ![M15 Toutian tea shop doorstep 1P](docs/screenshots/m15-aa-04-toutian-tea-shop-doorstep-1p.jpg) |
| **03 — Coastal `台9線` Platoon Vista 3P** — coastal platoon traffic, Pacific shoreline & East-Taiwan corridor depth | **04 — `透天厝` Tea Shop Doorstep 1P** — `東台茶行` doorstep delivery framing, qilou arcade & on-foot handoff |
| ![M15 Taimali PO scooter yield 3P](docs/screenshots/m15-aa-05-taimali-po-scooter-yield-3p.jpg) | ![M15 Caopu tunnel rumble 6-DOF 1P](docs/screenshots/m15-aa-06-caopu-tunnel-rumble-6dof-1p.jpg) |
| **05 — `太麻里` Post Office Scooter Yield 3P** — scooter hazard yield, `東華郵務 太麻里支局` frontage & golden-hour coastal light | **06 — `草埔森永隧道` Rumble & 6-DOF 1P** — tunnel rumble strips, 6-DOF cab response, low-beam enforcement & zero-125cc road law |
| ![M15 typhoon braking dive cab 1P](docs/screenshots/m15-aa-07-typhoon-braking-dive-cab-1p.jpg) | ![M15 smart locker night scan 1P](docs/screenshots/m15-aa-08-smart-locker-night-scan-1p.jpg) |
| **07 — Typhoon Braking Dive Cab 1P** — wet typhoon braking dive, 6-DOF pitch & `出入平安` secondary pendulum | **08 — Smart Locker Night Scan 1P** — `好鄰居智取店` night barcode scan, `RAIN_NEON_NIGHT` reflections & diegetic MFD |
| ![M15 Dawu Harbor Frostlink COD 3P](docs/screenshots/m15-aa-09-dawu-harbor-frostlink-cod-3p.jpg) | ![M15 night depot settlement RTT 1P](docs/screenshots/m15-aa-10-night-depot-settlement-rtt-1p.jpg) |
| **09 — `大武漁港` FROSTLINK COD 3P** — harbor cold-chain pier, `FROSTLINK` COD handoff & purple-dusk coastal atmosphere | **10 — Night Depot Settlement RTT 1P** — `花東配送 GPS · 結算` MFD, reverse alert, work lamps & triple live RTT mirrors (`L: 1.29%`, `R: 0.69%`, `Curb: 1.30%` dark) |

## v2.4.0 (Milestone 14 — Commercial AA 24h Dynamic Time-of-Day, Wet-Puddle/Wiper Shaders, `草埔森永隧道` Interior & East-Taiwan WebAudio Soundscape)

### Independent Blind Carbon High Gold Master Gate (`v2.4.0`)

- **Gate Result:** **`UNCONDITIONAL PASS — 8.61 / 10`** (`430.4 / 500`, `8.608 / 10` exact, independent blind Carbon High Gold Master Gate)
- **Rule & Cell Breakdown:** **`10/10`** rules (`R1..R10`) PASS, **`50/50`** cells `≥ 8.0` (min **`8.1`**, max **`8.9`**) — **`+0.09 / 10`** vs `v2.3.0` (`8.52 / 10`) and **`+0.21 / 10`** vs `v2.2.0` (`8.40 / 10`)
- **DGX Spark NVIDIA GB10 (`gl-egl`) Benchmarks:**
  - **Stage-2 Worker Boot:** **`2.13 s`** (`2129.7 ms ≤ 3.2 s`; `stage1Cold = 815.8 ms`, `stage1Warm = 884.5 ms`, `stage2Warm = 1811.2 ms`)
  - **Scene & Memory Budgets:** `Career estVram = 324.4 / 365 MB` (`Crucible = 215.6 / 245 MB`), `maxDraws = 779 / 1,100`, `maxMats = 170 / 175` (cap `240`), `10/10` manifest-valid GLBs (`26.825 / 110 MB`)
- **`5/5` `OfflineAudioContext` 48 kHz DSP Gates (`src/audio/m14WebAudioEngine.ts`):**
  - **Peak Headroom (`DSP-05`):** **`maxPeakLinear = 0.5167 <= 0.95`** across all 10 rendered regimes (`nanCount = 0`)
  - **Diesel Climb Turbo Rise (`DSP-01`):** **`+40.37 dB`** (`2.2–4.2 kHz`, `f0: 25.14 Hz → 86.81 Hz`)
  - **`排氣煞車` Exhaust-Brake Rasp (`DSP-02`):** **`+14.78 dB`** (`120–340 Hz`, `-31.92 → -17.14 dBFS`)
  - **`草埔森永隧道` Acoustic Occlusion (`DSP-03`):** **`42.48 dB`** `>2.5 kHz` muffling + **`1.699 s`** slapback **`RT20`** (from `0.08 s` exterior)
  - **`GEAR R` Reverse Beep & Cab Muffling (`DSP-04`):** **`1.04 Hz`** modulation cadence (`28.13 dB` envelope depth) + **`9.95 dB`** 1P vs 3P cab muffling
- **Full Regression & Safety Proof:** **`1,194 / 1,194`** unit tests, **`17 / 17`** M14 AA verifier (`scripts/verify-aa-m14.mjs`), **`96 / 96`** locked `m1..m13` pure-TS SHA-256 hashes (`89` `m1..m12` + `7` `m13`), **`14 / 14`** M13 AA, **`10 / 10`** PG (`89/89` hashes), **`172 / 172`** M11, **`74 / 74`** v2.0 PBR, `HEAVY_COE_RIG_COUNT === 0`, `0` CDN, `0` real corporate trademarks
- **`?aa=1` Weather & Time-of-Day Presets:** `PACIFIC_DAWN`, `CLEAR_NOON`, `GOLDEN_HOUR`, `PURPLE_DUSK`, `RAIN_NEON_NIGHT`, `TYPHOON_SQUALL`, `CAOPU_TUNNEL`
  - Example AA Career presets: `?aa=1&autostart=1` with `tod` / weather regime presets across the 24h solar ephemeris
  - Night Reverse Dock Crucible: `?aa=1&mode=crucible400` (Beat 5 `GEAR R` reverse dock triple-RTT & audio alert)

### v2.4.0 Showcase — 24h Dynamic Atmosphere, Wet-Puddle/Wiper Shaders, `草埔森永隧道` & Night RTT (`10/10` Untouched `2560×1440` Stills)

| | |
|:---:|:---:|
| ![05:50 PACIFIC_DAWN Jinlun Viaduct 1P cab with sunrise coastal scattering](docs/screenshots/m14-aa-01-pacific-dawn-jinlun-1p.jpg) | ![12:15 CLEAR_NOON coastal vista 3P with full solar azimuth](docs/screenshots/m14-aa-02-high-noon-coastal-vista-3p.jpg) |
| **01 — `05:50` `PACIFIC_DAWN` Jinlun 1P** — dawn Rayleigh/Mie coastal horizon scatter over Jinlun Viaduct from the LHD hero cab | **02 — `12:15` `CLEAR_NOON` Coastal Vista 3P** — crisp high-noon solar ephemeris, Pacific shoreline Fresnel water & triplanar cliff shading |
| ![16:45 GOLDEN_HOUR Taimali Post Office 3P with warm low-angle sunlight](docs/screenshots/m14-aa-03-golden-hour-taimali-po-3p.jpg) | ![18:25 PURPLE_DUSK Dawu Harbor 3P with violet twilight sky gradient](docs/screenshots/m14-aa-04-purple-dusk-dawu-harbor-3p.jpg) |
| **03 — `16:45` `GOLDEN_HOUR` Taimali Post Office 3P** — warm low-angle golden light across the qilou arcade, F-gantry & 4-species foliage | **04 — `18:25` `PURPLE_DUSK` Dawu Harbor 3P** — East-Taiwan twilight gradient over `大武漁港` breakwater, cold-chain pier & coastal haze |
| ![21:00 RAIN_NEON_NIGHT qilou streetscape 3P with wet asphalt reflections](docs/screenshots/m14-aa-05-rain-neon-night-qilou-3p.jpg) | ![21:05 RAIN_NEON_NIGHT cab interior 1P with night triple-RTT mirrors](docs/screenshots/m14-aa-06-rain-neon-night-cab-1p.jpg) |
| **05 — `21:00` `RAIN_NEON_NIGHT` `騎樓` 3P** — neon Taiwan signage, rain sheets, glowing shopfront alcoves & wet-puddle asphalt reflections | **06 — `21:05` `RAIN_NEON_NIGHT` Cab & Night Triple-RTT 1P** — live night triple-RTT wing/curb mirrors (`L: 0.02%`, `R: 0.35%`, `Curb: 2.9%` dark), dash illumination & rainy windscreen |
| ![15:30 TYPHOON_SQUALL HI wiper 48 degree FBO sweep 1P](docs/screenshots/m14-aa-07-typhoon-wiper-fbo-sweep-1p.jpg) | ![16:30 clearing-storm Worley puddle crown and gutter detail 3P](docs/screenshots/m14-aa-08-wet-puddle-crown-detail-3p.jpg) |
| **07 — `15:30` `TYPHOON_SQUALL` HI Wiper `48°` FBO Sweep 1P** — dynamic rain-drop FBO wiped arc at HI `48°` sweep through heavy typhoon squall | **08 — `16:30` Clearing-Storm Worley Puddle Crown/Gutter 3P** — custom `MaterialPlugin` Worley puddle masking along asphalt crown & gutters with specular sky reflections |
| ![14:30 CAOPU_TUNNEL Caopu Morinaga Tunnel interior 1P with auto low-beam](docs/screenshots/m14-aa-09-caopu-tunnel-interior-1p.jpg) | ![22:15 night Beat 5 GEAR R reverse dock RTT 1P](docs/screenshots/m14-aa-10-night-reverse-dock-rtt-1p.jpg) |
| **09 — `14:30` `CAOPU_TUNNEL` `草埔森永隧道` Interior 1P** — enclosed bore ceiling, sodium/LED luminaire cadence, auto `LOW_BEAM` activation & `420 Hz` exterior LPF (`1.699 s` `RT20`) | **10 — `22:15` Night Beat 5 `GEAR R` Reverse Dock RTT 1P** — active `reverseAlert` (`1.04 Hz`) & work lamps with grounded triple-RTT mirrors (`L: 1.22%`, `R: 0.8%`, `Curb: 1.64%` dark) |

## v2.3.0 (Milestone 13 — Commercial AA Hero Modeling, 1P Cab, Streetscape & `< 3.2 s` Worker Boot)

### Carbon Commercial AA Gate Scorecard (`v2.3.0` Gold Master)

- **Gate Result:** **`UNCONDITIONAL PASS — 8.52 / 10`** (`425.8 / 500`, Carbon Strict Uncurved Commercial AA Gate)
- **Rule & Cell Breakdown:** **`10/10`** rules (`R1..R10`) PASS, **`50/50`** cells `≥ 8.0` (min **`8.1`**, max **`8.9`**) — **`+1.07`** vs `3a6b72f` (`7.45/10`) and **`+0.12`** vs `v2.2.0` (`8.40/10`)
- **DGX Spark NVIDIA GB10 (`gl-egl`) Benchmarks:**
  - **Off-Thread Worker Boot:** `stage2Cold = 2.22 s <= 3.2 s`
  - **Scene & Memory Budgets:** `maxDraws = 757/950`, `maxMats = 154/240`, `Career estVram = 325.1 MB <= 365 MB` (`Crucible = 229.3 MB`)
  - **Compiled AA Asset Pack:** `10/10` manifest-valid GLBs (`26.825 / 110 MB`) built deterministically via `tools/m13_assets/`
- **Full Regression & Safety Proof:** **`1,101/1,101`** unit tests (`292` repo/M13 + `809` M1–M12), **`14/14`** AA verifier (`scripts/verify-aa-m13.mjs`), **`10/10`** PG (`89/89` locked `src/courier/m1..m12/*.ts` SHA-256 hashes unchanged, `PG-09 8.20 ms` GB10 APPROVED), **`172/172`** M11 verify, **`74/74`** v2.0 PBR verify, `HEAVY_COE_RIG_COUNT === 0`, `0` CDN, `0` real corporate trademarks
- **AA Launch Modes:**
  - **AA Career:** `?aa=1` (e.g. `http://127.0.0.1:5173/?aa=1&autostart=1`)
  - **AA 400m Crucible:** `?aa=1&mode=crucible400` (e.g. `http://127.0.0.1:5173/?aa=1&mode=crucible400&tier=T2A&load=0.75&weather=wet`)

### v2.3.0 Showcase — Commercial AA Hero Cab, Hero Fleet, Streetscape & Crucible (`10/10` Untouched `2560×1440` Stills)

| | |
|:---:|:---:|
| ![Commercial AA 1P hero cab at Jinlun Viaduct with sealed parapet and dual RTT](docs/screenshots/m13-aa-01-hero-cab-1p-jinlun.jpg) | ![Commercial AA 1P hero cab steering column stalks and instrument cluster detail](docs/screenshots/m13-aa-02-hero-cab-stalks-detail.jpg) |
| **01 — AA Hero Cab 1P (`金崙高架橋`)** — sculpted LHD hero interior, sealed viaduct parapet seam, driver-canted GPS cradle, concentric chrome gauge bezels & Pacific coastal depth | **02 — AA Hero Cab Stalks & Cluster Detail** — turn-signal/wiper column stalks, wheel hub sculpting, specular dash trim & crisp diegetic gauges |
| ![Commercial AA Hero Fleet T2A 3.5t dry box truck 3P at Jinlun Viaduct](docs/screenshots/m13-aa-03-fleet-t2a-jinlun-3p.jpg) | ![Commercial AA Hero Fleet T2B dual-zone reefer 3P at Dawu Harbor](docs/screenshots/m13-aa-04-fleet-t2b-dawu-harbor.jpg) |
| **03 — AA Hero Fleet `T2A` Box Truck (`金崙高架橋` 3P)** — Fresnel glazing with visible 3P cab interior, parabolic headlamps, flush box-body trim & grounded CSM shadows | **04 — AA Hero Fleet `T2B` Reefer (`大武漁港` 3P)** — clean T2B panel shading, coastal harbor breakwater, `220V` shore-power cold-chain pier & coastal horizon |
| ![Commercial AA Hero Fleet T1 distinct semi-bonnet blue pickup 3P](docs/screenshots/m13-aa-05-fleet-t1-blue-pickup.jpg) | ![Commercial AA Taiwan qilou streetscape 3P with flush gable roof and foliage](docs/screenshots/m13-aa-06-tw-qilou-streetscape-3p.jpg) |
| **05 — AA Hero Fleet `T1` Blue Pickup (3P)** — distinct T1 semi-bonnet cab silhouette, parabolic lamps, sculpted bed rails & Fresnel glass | **06 — AA Taiwan Qilou Streetscape (3P)** — enclosed Taimali post office, flush gable roof, steel F-gantry, 1.87k parked scooter & 6k 4-species wind-animated foliage |
| ![Commercial AA Crucible Beat 4 Taiwan qilou arcade squeeze in 1P](docs/screenshots/m13-aa-07-crucible-beat4-qilou-1p.jpg) | ![Commercial AA Crucible Beat 3 wet typhoon hairpin HDR headlamp bloom and foliage](docs/screenshots/m13-aa-08-crucible-beat3-wet-bloom.jpg) |
| **07 — AA Crucible Beat 4 Qilou Squeeze (1P)** — streetscape arcade colonnade, upright shopfronts, vertical Taiwan signage & crisp 1P sightlines | **08 — AA Crucible Beat 3 Wet Hairpin & HDR Bloom** — HDR `DefaultRenderingPipeline` headlamp bloom, wet asphalt specular sheen, emissive apex chevrons & 4-species foliage |
| ![Commercial AA Crucible Beat 5 reverse loading bay with grounded dual RTT mirrors](docs/screenshots/m13-aa-09-crucible-beat5-reverse-dual-rtt.jpg) | ![Commercial AA Career coastal vista with triplanar cliff, ocean shoreline and haze](docs/screenshots/m13-aa-10-career-coastal-vista-haze.jpg) |
| **09 — AA Crucible Beat 5 Reverse Dual RTT** — grounded left/right RTT wing mirrors, Gear-R glance alignment, loading bay dock & clean depth sorting | **10 — AA Career Coastal Vista & Atmospheric Haze** — triplanar coastal cliff shader, Pacific shoreline foam/Fresnel ocean, atmospheric coastal sky haze & 3-cascade CSM |

## Carbon Gate Scorecard (`v2.2.0` Gold Master)

![Unified 1P LHD cockpit with concentric 3D chrome gauge bezels, driver-canted GPS cradle, live Jinlun Viaduct RTT mirror and HUD subtraction in v2.2.0 Gold Master](docs/screenshots/m12-hud-sub-1p-cockpit.jpg)

- **Gate Result:** **`UNCONDITIONAL PASS` (Carbon Uncurved Strict 10-Rule Visual PBR + Playability Gate `PG-01..PG-10`)**
- **Commercial PBR Visual Score:** **`8.40 / 10`** (`+0.07` vs `v2.1.0` `8.33 / 10`) — **`10/10`** rules (`R1..R10`) PASS, **`40/40`** cells `≥ 8.0` (min `8.0`, max `8.7`)
- **M12 Game Feel, Kinesthetics & Telemetry Stack (`PG-01..PG-10` APPROVED):** Havok vehicle kinesthetics (`src/courier/m12/`, `src/physics/havokVehicleBridge.ts`), `?mode=crucible400` 400 m 5-beat calibration track (`src/scenes/crucible400Builder.ts`), `window.__gfTelemetry` (`gf.telemetry.v1`), HUD subtraction (`src/ui/hudSubtractionController.ts`), driver-canted GPS cradle, unified 1P cockpit with concentric 3D chrome gauge bezels, synchronous Career CSM shadows, live Dawu Harbor & Jinlun Viaduct RTT wing mirrors, and the 15-minute human playtest packet ([docs/gates/m12-playtest-report.md](docs/gates/m12-playtest-report.md))
- **Runtime Budget (`+0m`):** Crucible **`349d`** (`≤ 380d`, `44m`), Career peak **`346d`** (`≤ 380d`), **`93m`** (`≤ 95m`, **`+0m`** new material allocations), RTT **`7–8`** (`darkPct: 0%`), `0` CDN/404/console errors
- **Regression & Integrity:** **`1,001/1,001`** unit tests (`192` repo + `809` M1–M12), **`10/10`** `PG-01..PG-10` automated playability gate, **`172/172`** M11 verify, **`74/74`** v2.0 PBR verify, **`89/89`** locked `src/courier/m1..m12/*.ts` SHA-256 hashes unchanged, `heavyCoeRigCount === 0`, `0` real corporate trademarks

## v2.2.0 Showcase — Game Feel, Kinesthetics, 400m Crucible & HUD Subtraction (`8/8` Gold Master Stills)

| | |
|:---:|:---:|
| ![Crucible Beat 1 coastal uphill S-bend PBR](docs/screenshots/m12-crucible-beat1-uphill.jpg) | ![Crucible Beat 2 Jinlun viaduct expansion joints PBR](docs/screenshots/m12-crucible-beat2-viaduct-joints.jpg) |
| **Crucible Beat 1 — Coastal Uphill S-Bend (`?mode=crucible400`)** — continuous sloped W-beam guardrail, lit Pacific headland, uphill torque squat & speed-attenuated steering curve | **Crucible Beat 2 — Viaduct Expansion Joints (`120 m` / `145 m`)** — sealed parapet seam, steel expansion-joint strips cutting the centerline & two-axle AVH thump (`18.67 ms` sync) |
| ![Crucible Beat 3 wet typhoon hairpin apex chevrons PBR](docs/screenshots/m12-crucible-beat3-wet-hairpin.jpg) | ![Crucible Beat 4 Taiwan qilou arcade squeeze PBR](docs/screenshots/m12-crucible-beat4-qilou-squeeze.jpg) |
| **Crucible Beat 3 — Wet / Typhoon Hairpin Entry** — cargo-mass stopping ratios (`1.52×` loaded dry / `1.80×` loaded typhoon), emissive apex chevrons & `11.5°` look-ahead spring camera | **Crucible Beat 4 — Taiwan Qilou Arcade Squeeze** — parallel shophouse arcade colonnade, upright street signage, forgiving glancing scrape (`95.1%` speed retention, `0` hard snags) & `0.21 m` beveled curb climb |
| ![Crucible Beat 5 reverse loading bay with live left RTT mirror](docs/screenshots/m12-crucible-beat5-reverse-bay-rtt.jpg) | ![Career World 1P unified cockpit with HUD subtraction and live Jinlun Viaduct RTT](docs/screenshots/m12-hud-sub-1p-cockpit.jpg) |
| **Crucible Beat 5 — Reverse Loading Bay & Left RTT Mirror (`?hud=0`)** — automatic `-6.5°` Gear-R glance into `7`-draw left RTT mirror (`darkPct: 0%`), uncropped driver-canted GPS cradle & pneumatic dock latch | **Career World 1P Cockpit — HUD Subtraction & Jinlun Viaduct RTT** — concentric 3D chrome gauge bezels, live cockpit MFD, driver-canted GPS cradle, `8`-draw Jinlun Viaduct RTT mirror (`darkPct: 0%`) & zero redundant 2D speed pills |
| ![Career World 3P close-up chase with synchronous CSM shadows](docs/screenshots/m12-hud-sub-3p-chase.jpg) | ![Career World Dawu Harbor toast recovery with live Dawu pier RTT](docs/screenshots/m12-hud-sub-toast-recovery.jpg) |
| **Career World 3P Chase — Synchronous CSM Shadows** — right-lane chase framing, synchronous `CascadedShadowGenerator` (`2048 px`, `deltaLuma +19.65`) & restored minimal 3P cluster | **Career World — Waybill Toast, `KeyR` Recovery & Dawu Harbor RTT** — `3.5 s` non-blocking waybill clipboard toast, `18.9 ms` `KeyR` beat-checkpoint recovery & live `8`-draw Dawu Harbor pier/warehouse RTT (`darkPct: 0%`) |

## v2.1.0 Showcase — South-Link Highway PBR, Gamepad Haptics, 90s Replay & 5-Preset Photo Mode (`8/8` Gold Master Stills)

| | |
|:---:|:---:|
| ![Dispatch Lobby South-Link tab with daily seed and haptics cards](docs/screenshots/m11-lobby-southlink-daily-haptics.jpg) | ![太麻里 Depot and Pacific crossing PBR daylight](docs/screenshots/m11-taimali-depot-pacific-crossing-pbr.jpg) |
| **Dispatch Lobby — `南迴＆每日` South-Link Tab** — single-row 9-tab layout, FNV-1a daily seed card (`#` seed hex, corridor, tier & gold par), DualSense/Xbox haptics calibration card & `tts.courier.career.v5` footer | **`太麻里` Depot & Pacific Crossing (`台9線`)** — `山貓宅急送 太麻里營業所` relay, railway crossing, daylily hillside & Pacific coastal vista in full PBR |
| ![金崙高架橋 3,150 m curved ocean viaduct PBR](docs/screenshots/m11-jinlun-viaduct-ocean-curve-pbr.jpg) | ![大武漁港 cold-chain pier and 220V shore-power PBR](docs/screenshots/m11-dawu-harbor-coldchain-shorepower-pbr.jpg) |
| **`金崙高架橋` `3,150 m` Curved Ocean Viaduct** — coastal box-girder piers, wind parapets, `45 m` expansion-joint rhythm (`70` joints) & Pacific ocean curve | **`大武漁港` Cold-Chain Pier & `220V` Shore-Power** — `台灣海鷗通 大武漁港冷鏈點`, tetrapod breakwater, shore-power cable & `T2B` dual-zone `-18.0 / +3.5°C` (`0.00 L/h` diesel isolation) |
| ![草埔森永隧道 4,617 m portal PBR](docs/screenshots/m11-caopu-tunnel-4617m-portal-pbr.jpg) | ![台9線 1P beveled cockpit inside Caopu Tunnel with haptics](docs/screenshots/m11-ta9-1p-cockpit-tunnel-haptics-macro.jpg) |
| **`草埔森永隧道` `4,617 m` Tunnel Portal (`台9線`)** — MOTC portal hood, `請開頭燈 · 速限 70` gantry, jet fans, `0`-light LED strips & `0.91` tunnel reverb | **`台9線` 1P Cockpit in Caopu Tunnel (Macro)** — beveled LHD cockpit, live RTT wing mirror (`darkPct: 0`, RTT `8`), downhill haptics telemetry, `T1` `D3 @ 58 km/h` & parked wipers |
| ![90s Replay and 5-preset Photo Mode postcard at Jinlun Viaduct](docs/screenshots/m11-photo-mode-replay-postcard-pbr.jpg) | ![Career v5 South-Link daily settlement double-entry ledger](docs/screenshots/m11-southlink-settlement-v5-daily-ledger.jpg) |
| **90s Replay + 5-Preset Photo Mode (`drone_panorama`)** — `180`-frame ring buffer (`0.5 s`), scrub interpolation, HUD toggle, FNV-1a postcard stamp & `台9線南迴公路` watermark | **`tts.courier.career.v5` South-Link Settlement Ledger** — daily challenge, Caopu tunnel compliance, acoustic comfort & shore-power bonuses reconciled as balanced double-entry (`差異 NT$ 0`) |

## v2.0.0 Showcase — 3D Modeling & PBR Rendering Overhaul (`8/8` Gold Master Stills)

| | |
|:---:|:---:|
| ![台東市 South Gateway 4-carrier depot wide PBR shot](docs/screenshots/v20-taitung-south-gateway-4carrier-wide.jpg) | ![橘皮智取店 台東傳廣 beveled smart locker macro](docs/screenshots/v20-chuanguang-jupi-locker-macro-bevel.jpg) |
| **`台東市` South Gateway 4-Carrier Depot (Wide)** — beveled carrier bays, 10 1K WebP PBR surfaces, CSM 2048px shadows & ACES Filmic daylight | **`橘皮智取店 台東傳廣` Smart Locker (Macro Bevel)** — sculpted `.glb` locker bank, chamfered fascia, clear brackets & parcel bay detailing |
| ![富岡漁港 island ferry and T2B reefer medium PBR shot](docs/screenshots/v20-fugang-harbor-ferry-reefer-medium.jpg) | ![台30線 1P beveled cockpit in typhoon rain macro](docs/screenshots/v20-ta30-1p-cockpit-typhoon-rain-macro.jpg) |
| **`富岡漁港` Cold-Chain Pier & Ferry (Medium)** — unified dual-normal Fresnel harbor water, sculpted island ferry `.glb`, pier & `T2B` reefer | **`台30線` 1P Cockpit in Typhoon Rain (Macro)** — beveled LHD cockpit `.glb`, live RTT wing mirror, wiper sweep arcs & wet rain rendering |
| ![關山 granary compound and T1 cab-over van medium shot](docs/screenshots/v20-guanshan-granary-t1-van-medium.jpg) | ![花蓮 qilou shophouse street with T2A box truck and curbs](docs/screenshots/v20-hualien-qilou-shophouse-t2a-street-medium.jpg) |
| **`關山米倉` Granary & `T1` Van (Medium)** — beveled `guanshan_granary_compound.glb` with flush-roof `T1` cab-over van under SSAO2 + contact AO | **`花蓮` Qilou Shophouse Street & `T2A` (Medium)** — qilou arcade interiors, `T2A` split-door rear livery, beveled curbs, gutters & storm-drain grates |
| ![T0 to T2B fleet lineup PBR turntable medium shot](docs/screenshots/v20-fleet-lineup-pbr-turntable-medium.jpg) | ![太魯閣 marble cliff and subtropical foliage wide shot](docs/screenshots/v20-taroko-cliff-foliage-road-wide.jpg) |
| **Fleet Lineup PBR Turntable (Medium)** — sculpted `T0`/`T1`/`T2A`/`T2B` fleet + 18-joint 4-clip rigged courier & dolly under local HDR IBL | **`太魯閣` Marble Cliff & Subtropical Foliage (Wide)** — `taroko_cliff_face.glb`, planar slope UVs, gnarled banyans, bamboo & coconut palms |

## Retained Key Stills — M10 Audio & Taitung, M9 Typhoon Dispatch & M8 Cold-Chain / Night-Shift

| | |
|:---:|:---:|
| ![Dispatch Lobby south extension planner and 7-bus audio mixer](docs/screenshots/m10-dispatch-lobby-south-extension-audio-mixer.jpg) | ![鹿野高台 hot-air balloons and tea terrace climb](docs/screenshots/m10-luye-highland-hot-air-balloons-tea-climb.jpg) |
| **M10 South Extension & 7-Bus Audio Mixer** — `south_audio` lobby tab, 4 acoustic presets & live `#courierAudioPill` | **M10 `鹿野高台` Climb (`東33`)** — tea terraces and 3 tethered hot-air balloons under `420 m` LOD culling |
| ![Dispatch Lobby typhoon relief planner with T0 lockout](docs/screenshots/m9-dispatch-lobby-typhoon-relief-t0-lockout.jpg) | ![成功橋 wave overtopping and hydroplaning](docs/screenshots/m9-chenggong-bridge-wave-overtopping-hydroplane.jpg) |
| **M9 Typhoon Relief Planner & `T0` Lockout** — `海上陸上颱風警報` timeline & **`T0 機車風力 > 7級安全鎖定`** | **M9 `成功` Bridge Wave Overtopping** — `μ=0.10` wet hydroplaning & sea-spray plumes |
| ![成功漁港 dusk sashimi reefer loading](docs/screenshots/m8-chenggong-harbor-dusk-sashimi-reefer-loading.jpg) | ![花蓮東大門夜市 on-foot door ingress timer](docs/screenshots/m8-dongdamen-nightmarket-door-ingress-timer-onfoot.jpg) |
| **M8 `成功漁港` Dusk Loading** — `T2B` dual-zone `全速強冷` reefer apron under harbor sodium glow | **M8 `東大門夜市` On-Foot Unload** — door-open heat-ingress timer & synced `-16.8 / +5.4°C` |

## Key Features

### v3.0.0 — Living Taiwan World Commercial AA Gold Master (M15)
- **Carbon (`Tâche`) Strict Uncurved Commercial AA Gate (`UNCONDITIONAL PASS — 8.73 / 10`, `436.3 / 500`, `8.726 / 10` exact):** **`10 / 10`** rules PASS, **`50 / 50`** cells `≥ 8.0` (min **`8.1`**, max **`9.1`**), **`+0.12 / 10`** vs `v2.4.0` (`8.61 / 10`), **`+0.21 / 10`** vs `v2.3.0` (`8.52 / 10`) and **`+0.33 / 10`** vs `v2.2.0` (`8.40 / 10`).
- **Living Taiwan Scooter Traffic (`src/courier/m15/`, 8 Pure-TS Modules):**
  - **`機車待轉區` Two-Stage Turns & Curb Filtering:** deterministic scooter AI with `DAIZHUAN_BOX_WAIT` containment, hazard yield, zero diagonal-cut violations and zero OBB overlaps (`SIM-01`).
  - **`台9線` Coastal Platoon & `草埔森永隧道` Road Law:** thin-instanced scooter/car traffic, coastal platoon spacing and zero-125cc tunnel enforcement with low-beam and rumble-strip cues.
- **6-DOF Cab Suspension & Haptics (`SIM-02`, `SIM-03`):**
  - **6-DOF Cab Solver:** jounce, dive, roll and heave response with `出入平安` secondary pendulum charm (`charmLag = 130 ms`, `charmPeak = 31.93°`, `nanCount = 0`).
  - **Xbox / DualSense Haptics:** dual-rumble low/high channels plus adaptive trigger haptics for expansion joints, tunnel rumble strips, wet-puddle ABS and loaded climbs, with thermal cap `0.85` and zero output when paused/blurred.
- **Closed-Loop 5-Stop East-Taiwan Delivery Shift (`SIM-04`):**
  - **`營業所 -> 透天厝 / 郵局 / 智取店 / 漁港冷鏈 COD`:** depot loadout, `東台茶行` doorstep, `東華郵務` postal counter, `好鄰居智取店` smart-locker barcode and `大武漁港 FROSTLINK` cold-chain COD with parking-brake interlock, custody conservation, `codDiscrepancy = 0` and XP promotion.
  - **Diegetic Cab MFD & `花東配送 GPS · 結算`:** in-cab multi-function display, GPS settlement summary and triple live RTT mirrors verified at day `0.08–0.24%` dark, tunnel `0.00%` dark and night reverse dock `0.69–1.30%` dark.
- **Bounded Runtime Footprint:** `stage2Cold = 2.18 s ≤ 3.2 s`, `Career estVram = 337.3 / 365.0 MB` (`Crucible = 216.7 / 245.0 MB`), `maxDraws = 699 / 1,100`, `maxMats = 176 / 200`, `0.000 MB` 600-frame heap growth, `1,298 / 1,298` unit tests, `10 / 10` sequential suites, `104 / 104` locked `m1..m14` hashes + `8 / 8` pure-TS `m15` modules, `HEAVY_COE_RIG_COUNT === 0`, fictional parody brands only.

### v2.4.0 — Commercial AA 24h Dynamic Time-of-Day, Wet-Puddle/Wiper Shaders, `草埔森永隧道` Interior & East-Taiwan WebAudio Soundscape (M14)
- **Independent Blind Carbon High Gold Master Gate (`UNCONDITIONAL PASS — 8.61 / 10`, `430.4 / 500`, `8.608 / 10` exact):** **`10/10`** rules (`R1..R10`) PASS, **`50/50`** cells `≥ 8.0` (min **`8.1`**, max **`8.9`**), **`+0.09 / 10`** vs `v2.3.0` (`8.52 / 10`) and **`+0.21 / 10`** vs `v2.2.0` (`8.40 / 10`).
- **24h Dynamic Time-of-Day & Weather Regimes (`src/courier/m14/`, 8 Pure-TS Modules + `src/rendering/m14AaAtmosphereRuntime.ts`):**
  - Solar ephemeris (`tod_solar_ephemeris.ts`), atmospheric sky scattering GLSL (`sky_atmosphere_glsl.ts`), and 7 `?aa=1` presets (`PACIFIC_DAWN`, `CLEAR_NOON`, `GOLDEN_HOUR`, `PURPLE_DUSK`, `RAIN_NEON_NIGHT`, `TYPHOON_SQUALL`, `CAOPU_TUNNEL`) driven by `weather_regime_director.ts`.
  - Custom Worley wet-puddle asphalt `MaterialPlugin` (`wet_puddle_asphalt_glsl.ts`) modeling crown/gutter runoff and specular sky/neon reflections, paired with the FBO rain-drop wiper sweep (`wiper_rain_fbo_contract.ts`, `48°` HI arc).
  - Enclosed `草埔森永隧道` (`CAOPU_TUNNEL`) interior lighting with automatic `LOW_BEAM` activation and night triple-RTT mirrors (`L`, `R`, `Curb` all `< 3%` dark across both `RAIN_NEON_NIGHT` cab and Beat 5 `GEAR R` reverse dock).
- **East-Taiwan WebAudio Soundscape (`src/audio/m14WebAudioEngine.ts`, `5/5` `OfflineAudioContext` 48 kHz DSP Gates):**
  - Procedural diesel drivetrain synthesis (`webaudio_diesel_drivetrain_dsp.ts`) delivering **`+40.37 dB`** climb turbo rise (`2.2–4.2 kHz`) and **`+14.78 dB`** `排氣煞車` exhaust-brake rasp (`120–340 Hz`).
  - Environmental & tunnel DSP (`webaudio_environment_tunnel_dsp.ts`) delivering **`42.48 dB`** `草埔森永隧道` `>2.5 kHz` muffling with **`1.699 s`** slapback **`RT20`**, **`1.04 Hz`** `GEAR R` cadence (`9.95 dB` 1P vs 3P muffling), and **`maxPeakLinear = 0.5167 <= 0.95`** across all 10 rendered regimes (`nanCount = 0`).
- **Bounded Runtime Footprint:** `stage2Cold = 2.13 s ≤ 3.2 s`, `Career estVram = 324.4 / 365 MB` (`Crucible = 215.6 / 245 MB`), `maxDraws = 779 / 1,100`, `maxMats = 170 / 175`, `26.825 MB` GLBs, `HEAVY_COE_RIG_COUNT === 0`, `0` CDN, `0` real corporate trademarks.

### v2.3.0 — Commercial AA Hero Modeling, 1P Cab, Streetscape & `< 3.2 s` Worker Boot (M13)
- **Carbon Strict Uncurved Commercial AA Gate (`UNCONDITIONAL PASS — 8.52 / 10`, `425.8 / 500`):** **`10/10`** rules (`R1..R10`) PASS, **`50/50`** cells `≥ 8.0` (min **`8.1`**, max **`8.9`**), **`+1.07`** vs `3a6b72f` (`7.45/10`) and **`+0.12`** vs `v2.2.0` (`8.40/10`).
- **Off-Thread `< 3.2 s` Career Worker Boot & AA Rendering Pipeline (`src/courier/m13/`, 7 Pure-TS Modules + 100 Tests):**
  - **Worker Corridor Boot:** `stage2Cold = 2.22 s ≤ 3.2 s` on DGX Spark NVIDIA GB10 (`gl-egl`) via off-thread corridor chunk decoding (`corridorChunkCodec.ts`).
  - **HDR & Shaders:** HDR `DefaultRenderingPipeline` with wet-road headlamp bloom, 3-cascade CSM, triplanar coastal cliff/shoreline shader (`triplanarCoastalShader.ts`), atmospheric coastal sky haze, and 4-species wind-animated foliage shader (`foliageWindShader.ts`).
  - **Bounded Runtime Footprint:** `maxDraws = 757/950`, `maxMats = 154/240`, `Career estVram = 325.1 MB ≤ 365 MB` (`Crucible = 229.3 MB`), grounded dual RTT wing mirrors, `HEAVY_COE_RIG_COUNT === 0`, `0` CDN, `0` real corporate trademarks.
- **`10/10` Manifest-Valid Deterministic AA `.glb` Assets (`26.825 / 110 MB`, `tools/m13_assets/`, `public/assets/m13/`):**
  - **AA Hero 1P Cab (`build_m13_hero_cab.py`):** sculpted LHD dashboard, column turn/wiper stalks, steering wheel, concentric chrome gauge bezels, cab interior dynamics (`cabInteriorDynamics.ts`) & grounded dual RTT mirrors.
  - **AA Hero Fleet (`build_m13_hero_fleet.py`):** distinct `T1` semi-bonnet blue pickup, `T2A` dry box truck, and `T2B` cold-chain reefer with Fresnel glazing, visible 3P cab interiors, and parabolic lamps.
  - **AA Taiwan Qilou Streetscape Kit (`build_m13_tw_streetkit.py`):** enclosed Taimali post office, flush gable-roof qilou shophouses, steel F-gantry, 1.87k parked scooter, 6k 4-species foliage, and deterministic scatter planner (`streetscapeScatterPlanner.ts`).

### v2.2.0 — Game Feel, Kinesthetics, Telemetry & 400m Crucible (M12)
- **Carbon Uncurved Strict 10-Rule Visual PBR + Playability Gate (`8.40 / 10` UNCONDITIONAL PASS, `+0.07` vs `v2.1.0`):** **`10/10`** rules (`R1..R10`) PASS, **`40/40`** cells `≥ 8.0` (min `8.0`, max `8.7`), and **`PG-01..PG-10` APPROVED**.
- **Game Feel & Kinesthetics Pure-TS Core (`src/courier/m12/`, 7 Locked Modules + Havok Bridge):**
  - **Speed-Attenuated Steering Curves (`steeringResponseCurves.ts`):** `37.00°` agile lock at `10 km/h` (`≥ 36°`) transitioning smoothly to `4.01°` composed lock at `70 km/h` (`≤ 7.5°`), driving `ipdr = 0.2343` (`≤ 0.25`).
  - **Cargo Mass & Grip Modifiers (`cargoMassAndGripModifiers.ts`):** `60 → 0 km/h` stopping distances scale with payload and weather (`17.69 m` empty dry → `26.90 m` loaded dry [`1.52×`] → `48.30 m` loaded typhoon [`1.80×`]).
  - **Glancing Collision & Curb Forgiveness (`glancingCollisionSolver.ts`):** `< 25°` wall brushes slide cleanly (`95.1%` speed retention, `0.000` hard snags / 10 km) and `0.21 m` beveled curbs climb without spinout snags.
  - **Spring Look-Ahead & Horizon-Locked 1P Camera (`cameraSpringLookAhead.ts`, `src/camera/cockpitCameraController.ts`):** damped seat heave (`-0.86` horizon lock), `11.5°` apex look-ahead, and automatic `-6.5°` Gear-R left-mirror glance.
  - **Audio-Visual-Haptic Sync Scheduler (`avhSyncScheduler.ts`, `src/audio/avhRuntimeDispatcher.ts`):** two-axle front-then-rear viaduct expansion-joint impulses (`~185 ms` wheelbase follow-up at `70 km/h`) with `|avhSyncDeltaMs| = 18.67 ms` (`≤ 35 ms`).
- **`?mode=crucible400` 400 m 5-Beat Calibration Track (`src/scenes/crucible400Builder.ts`):**
  - Deterministic 400 m feel-test loop linking **Beat 1** (Coastal Uphill S-Bend), **Beat 2** (Viaduct Expansion Joints at `120 m` & `145 m` with crosswind), **Beat 3** (Wet/Typhoon Hairpin with emissive apex chevrons), **Beat 4** (Taiwan Qilou Arcade Squeeze), and **Beat 5** (Reverse Loading Bay with `?hud=0` left RTT latch & pneumatic hiss).
  - Supports `?mode=crucible400&tier=T2A&load=0.75&weather=wet` and `?hud=0&probe=1` diegetic runs plus instant `KeyR` beat-checkpoint recovery (`18.9 ms`, `≤ 250 ms`).
- **HUD Subtraction, Unified 1P Cockpit & Live Career Rendering (`+0m` Budget):**
  - **HUD Subtraction (`src/ui/hudSubtractionController.ts`):** engineering telemetry pills hidden by default (`F3` opt-in), redundant 2D digital speed/RPM/gear pills auto-hidden in 1P and restored in 3P, keybind legend auto-fading above `8 km/h`, and single-press dispatch with a non-blocking `3.5 s` waybill clipboard toast.
  - **Unified 1P Cockpit:** concentric 3D chrome gauge bezels, live cockpit MFD, uncropped **driver-canted GPS cradle**, and calibrated eye height across all 4 tiers.
  - **Synchronous Career CSM Shadows & Live RTT Mirrors:** `initPbrLightingV2` (`CascadedShadowGenerator` `2048 px`, `SSAO2`, local HDR IBL) runs synchronously before frame 1 (`S7 deltaLuma = +19.65`), with distinct live `8`-draw RTT wing mirrors for **Jinlun Viaduct** and **Dawu Harbor** (`darkPct: 0%`, mean abs RGB diff `62.94/255`).
- **`window.__gfTelemetry` (`gf.telemetry.v1`), `PG-01..PG-10` Gate & Honest Disclosures (`scripts/verify-playability-pg.mjs`):**
  - **Two-Stage `PG-01` Boot Disclosure:** Stage 1 (`litSkyCsmHavokReadyMs` — synchronous `initPbrLightingV2` IBL/CSM/SSAO2 + `fastSky` + Havok + first lit rAF before Career world/fleet creation) achieves **cold `1,047 ms`** / **warm `663 ms`** (`≤ 1,200 ms` internal cap); Stage 2 side-by-side (`fullCareerWorldReadyMs` — 36 MB MOI 20 m DTM decode/SHA-256 + `681×673` corridor grid + `ChunkStreamer`/POI/`CourierManager` + first-frame ANGLE shader compile) is reported transparently at **cold `15,066 ms`** / **warm `11,066 ms`** (`crucible400` full cold `8,662 ms`).
  - **Headless ANGLE `PG-02` / `PG-03` Disclosure:** Automated CI runs on translated ANGLE (`isTranslatedOrSoftwareGl = true`), where simulation CPU pacing (`simStepCpuP99Ms = 0.20 ms ≤ 20 ms`, `gcSpikes = 0`) and sim-tick input ack (`0.20 ms ≤ 16.7 ms`) are verified alongside honest ANGLE wall-clock figures (`rafWall@1280x720 p50/p95/p99 = 44.1 / 59.5 / 61.2 ms`, `measuredPhotonRaf mean/p50/p95 = 81.7 / 66.5 / 125.3 ms`). Native hardware GPU caps (`rafWallP99Ms ≤ 20 ms`, `photon ≤ 33.4 ms`) auto-enforce whenever `!isTranslatedOrSoftwareGl`.
  - **15-Minute Owner Playtest Packet:** Structured 4-probe scorecard (`60 s` Crucible feel test, `5 min` blind silent friction log, `90 s` `?hud=0` flow/frustration wave, and "One-More-Dispatch" pull check) documented in [docs/gates/m12-playtest-report.md](docs/gates/m12-playtest-report.md).

### v2.1.0 — South-Link Highway PBR, Gamepad Haptics, 90s Replay/Photo Mode & Daily Seeds (M11)
- **Carbon Uncurved Commercial PBR 10-Rule Visual Gate (`8.33 / 10` PASS, `+0.04` vs `v2.0.0`):** `10/10` rules PASS, `40/40` cells `≥ 8.0` (min `8.0`), all 8 Gold Master stills scored **`8.26 – 8.44`**.
- **Full PBR `台9線南迴公路` South-Link Corridor (`420 m` Zone LOD Culling, `≤ 7.2%` Grade Cap):**
  - **`太麻里` Taimali Depot & Pacific Crossing:** `山貓宅急送 太麻里營業所` (`泰和村北橋81號`), `東華郵務 太麻里支局`, coastal railway crossing, Pacific ocean vista & daylily hillside.
  - **`金崙高架橋` Jinlun `3,150 m` Curved Viaduct:** coastal box-girder piers, wind parapets and `70` expansion joints at `45 m` spacing driving speed-scaled haptic thumps.
  - **`大武漁港` Dawu Harbor `220V` Cold-Chain Shore-Power:** `台灣海鷗通 大武漁港冷鏈點`, tetrapod breakwater, shore-power bollard isolating diesel idle (`0.00 L/h`) for `T2B` dual-zone `-18.0 / +3.5°C` standby.
  - **`草埔森永隧道` Caopu `4,617 m` Tunnel:** MOTC portal hood, `請開頭燈 · 速限 70` gantry, jet fans, `0`-light LED strips, `0.91` tunnel reverb wet & headlight mandate enforcement.
  - **4 South-Link Dispatch Waves & 6 Daily Corridors:** contract banners `委託：… · 承運：…`, `T1`/`T2A`/`T2B` tier rules and safe-parody carriers only.
- **DualSense / Xbox Gamepad Haptics (`4` Channels, `5` Foley Cues):**
  - Dual-rumble low/high frequency plus adaptive-trigger left/right channels, `dualsense` vs `xbox_standard` capability profiles and `16 ms` rate limiting.
  - `4`-tier RPM harmonic profiles, Jinlun expansion-joint thumps, monsoon hydroplaning, crosswind buffeting, downhill exhaust-brake resonance and `T2B` shore-power idle isolation, plus `pda_scan`, `locker_clunk`, `blinker_tick`, `shore_power_plug` and `brake_squeal` Foley cues.
  - Live `#courierHapticsPill` HUD telemetry and lobby calibration card (`啟用中` / intensity `%`).
- **90s Replay + 5-Preset Photo Mode:**
  - `180`-frame ring buffer (`90 s` at `0.5 s` steps) with shortest-arc yaw wrap and keyframe-snapped headlights/zone.
  - `5` photo camera presets (`追焦英雄視角`, `太平洋海岸低角度追拍`, `草埔隧道引導線構圖`, `金崙高架空拍全景`, `駕駛艙儀表細節特寫`) within `35 – 75°` FOV bounds, free-orbit adjustments, hide-HUD toggle and deterministic FNV-1a postcard stamp with `台灣宅配模擬器 · 台9線南迴公路` watermark.
- **FNV-1a Daily Dispatch Seeds & `tts.courier.career.v5`:**
  - Strict `YYYY-MM-DD` validation (including leap years), RFC-verified 32-bit FNV-1a seed determinism across 6 East-Taiwan corridors, `gold`/`silver`/`bronze`/`completed` medals and best-record tie-breaking by fastest time.
  - Lossless `v1`–`v4 → v5` migration with FNV-1a checksum recovery, persisting `hapticsSettings`, `unlockedSouthLinkDepots`, `southLinkWavesCompleted`, `dailyChallengeBestRecords` and `photoGalleryCount`.
  - Balanced double-entry South-Link settlement ledger: daily challenge, Caopu tunnel compliance, acoustic comfort and shore-power isolation bonuses posted with **`discrepancy === 0` (`差異 NT$ 0`)**.
- **Lean Runtime Budget & Non-Destructive Integrity:** Peak **`349d`** (`≤ 380d`), **`93m`** (`≤ 95m`, `m11Mat=1`, `m11Light=0`), RTT **`8`** (`darkPct: 0`), **`17.83 MB`** (`≤ 19.5 MB`), `0` CDN/404/console errors, while preserving locked `src/courier/m1..m11/*.ts` SHA-256 hashes unchanged.

### v2.0.0 — 3D Modeling & PBR Rendering Overhaul
- **Carbon Uncurved Commercial PBR 10-Rule Visual Gate (`2.10 → 8.29 / 10` PASS):** `10/10` rules PASS, `40/40` cells `≥ 8.0` (min `8.1`), all 8 Gold Master stills scored **`8.12 – 8.44`**.
- **`20/20` Live Beveled/Sculpted `.glb` Assets (`public/assets/models-v2/`):**
  - **Architecture & Landmarks:** `carrier_depot_bay.glb`, `jupi_locker_bank.glb`, `guanshan_granary_compound.glb`, `taiwan_shophouse_qilou.glb`, `fugang_coldchain_pier.glb`, `fugang_island_ferry.glb`, `taitung_carp_hill_rail.glb`, `taroko_cliff_face.glb`.
  - **Fleet & Traffic:** `fleet_t0_scooter.glb`, `fleet_t1_van.glb`, `fleet_t2a_box35t.glb`, `fleet_t2b_reefer35t.glb`, `traffic_sedan.glb`, `traffic_suv.glb`.
  - **Character, Cockpit & Foliage:** `courier_avatar.glb` (18-joint, 4-clip rigged courier), `courier_dolly.glb`, `cockpit_lhd_v2.glb` (beveled 1P LHD cockpit), `foliage_banyan.glb`, `foliage_bamboo_clump.glb`, `foliage_coconut_palm.glb`.
- **10 1K WebP PBR Material Sets & Lighting Stack (`src/rendering/`):**
  - 10 material sets (`asphalt`, `building-facade`, `concrete-apron`, `concrete-wall`, `corrugated-metal`, `grass-field`, `gravel-dirt`, `rock-cliff`, `rusty-steel`, `tree-foliage` — 30 albedo/normal/ORM WebP maps) bound via `pbrMaterialLibraryV2.ts`.
  - CSM **2048px** cascaded shadows, **SSAO2** + contact AO, local **HDR IBL**, **ACES Filmic** tone mapping, **unified dual-normal Fresnel harbor water** (`harborWaterV2.ts`), Z-buffer **`hasVertexAlpha`** depth-write fix, and **beveled street curbs, gutters & storm-drain grates** (`v20ApronEdgeKit.ts`).
- **Lean Runtime Budget & Non-Destructive Overlay:** Peak **`347d`** (`≤ 380d`), **`94m`** (`≤ 95m`), RTT **`8`** (`darkPct: 0`), **`17.83 MB`** (`≤ 19.5 MB`), `0` CDN/404/console errors, while preserving locked `src/courier/m1..m10/*.ts` SHA-256 hashes unchanged.

### M10 — Procedural WebAudio/Foley & Taitung Southern Extension (`v1.3.0`)
- **7-Bus Procedural WebAudio/Foley Engine (`0` binary audio files):**
  - 4-tier powertrain synthesis: `T0` CVT scooter, `T1` 1.5L van, `T2A`/`T2B` 3.5t turbodiesel with turbo boost & exhaust brake.
  - Environmental & weather synth: rain patter, phase-synced wiper sweep, crosswind gusts & `玉長隧道` Venturi/reverb, hydroplane hiss, and M8/M10 dual-zone reefer hum with 220V shore-power **`0 kW`** isolation.
  - 14 `FoleyCueId` recipes capped at **`<= 16` voices**, 3-state low-pass occlusion (**`1350Hz`** 1P / **`4200Hz`** 3P / **`18000Hz`** on-foot), in-lobby 7-bus mixer & 4 presets, and live **`#courierAudioPill`**.
  - Verified via real **`OfflineAudioContext` PCM** render (**`rms=0.066952`**, **`peak=0.272345`**, **`nanCount=0`**).
- **Taitung Southern Extension (`420 m` LOD culling, `178d / 70m`):** 4 authentic zones connecting south from **`池上`**:
  - **`關山`** — **`山貓宅急送 關山營業所`** and **`關山米倉`**.
  - **`鹿野高台`** — **`東33`** climb, tea terraces, and 3 tethered hot-air balloons.
  - **`台東市`** — 4-carrier South Gateway (**`山貓宅急送`** / **`竹風快運`** / **`東榮貨運`** / **`台灣海鷗通`**), **`橘皮智取店 台東傳廣`**, and **`台東鐵道藝術村`**.
  - **`富岡漁港 / 伽藍漁港`** — **`綠島・蘭嶼冷鏈碼頭`**, moored ferry, and **`220V 岸電預冷`**.
- **Career `v3 → v4` FNV-1a Double-Entry Ledger:** Persists `audioSettings`, `unlockedSouthDepots`, `southernWavesCompleted`, and **`隔音平順駕駛獎勵`** with **`discrepancy === 0`**.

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
- **East-Taiwan World & Safe-Parody Brands:** Real East-Taiwan `營業所` depots, **`東油加油站 / EAST OIL`** pit-stop maintenance & 3 fleet upgrades, safe-parody carriers (**`山貓宅急送`**, **`竹風快運`**, **`東榮貨運`**, **`台灣海鷗通`**, **`橘皮智取店`**, **`東華郵務`** — `0` real corporate trademarks), `單線雙向施工號誌管制`, `測速照相` enforcement, 9-car IDM-lite traffic AI, 1P LHD cockpits with 30 Hz wing-mirror RTT, and procedural WebAudio cues.

## East-Taiwan Courier Progression (M1–M19)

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
| **M9** | **`v1.2.0`** | Typhoon Dispatch (material reclamation, `預警性封閉`, crosswind/hydroplane, relief, `v3`) | **`9.7 / 9.9`** (`9.95` raw) | Gold Master |
| **M10** | `v1.3.0` | Procedural WebAudio/Foley & Taitung Southern Extension (`7-bus` synth, `關山`/`鹿野高台`/`台東市`/`富岡漁港`, `v4`) | **`9.8 / 9.9`** (`9.95` raw) | Gold Master |
| **v2.0** | **`v2.0.0`** | **3D Modeling & PBR Rendering Overhaul** (`20/20` `.glb` assets, 10 1K WebP PBR sets, CSM/SSAO2/HDR IBL/ACES, Fresnel water) | **Commercial PBR `2.10 → 8.29 / 10`** | Gold Master |
| **M11** | **`v2.1.0`** | **South-Link Highway PBR, Gamepad Haptics, 90s Replay/Photo & Daily Seeds** (`台9線南迴公路` 4 zones, DualSense/Xbox haptics, 5 photo presets, FNV-1a daily, `v5`) | **Commercial PBR `8.33 / 10`** (`+0.04`) | Gold Master |
| **M12** | **`v2.2.0`** | **Game Feel, Kinesthetics, Telemetry & 400m Crucible** (`src/courier/m12/`, `?mode=crucible400`, `PG-01..PG-10`, HUD subtraction, canted GPS, chrome gauge bezels, sync CSM, live RTT, `+0m`) | **Commercial PBR + PG `8.40 / 10`** (`+0.07`) | Gold Master |
| **M13** | **`v2.3.0`** | **Commercial AA Hero Modeling, 1P Cab, Streetscape & `< 3.2 s` Worker Boot** (`?aa=1`, `10/10` AA GLBs `26.825 MB`, HDR bloom, 3-cascade CSM, triplanar coastal & wind shaders, `stage2Cold 2.22 s`) | **Commercial AA `8.52 / 10`** (`+0.12` vs `v2.2.0`, `+1.07` vs `3a6b72f`) | Gold Master |
| **M14** | **`v2.4.0`** | **Commercial AA 24h Atmosphere, Wet-Puddle/Wiper Shaders, `草埔森永隧道` Interior & East-Taiwan WebAudio** (7 `?aa=1` regimes, Worley puddles, `48°` wiper FBO, `5/5` 48 kHz DSP, `stage2Cold 2.13 s`) | **Commercial AA `8.61 / 10`** (`+0.09` vs `v2.3.0`, `+0.21` vs `v2.2.0`) | Gold Master |
| **M15** | **`v3.0.0`** | **Living Taiwan World Commercial AA Gold Master** (`機車待轉區` two-stage turns & curb filtering, `台9線` coastal platoon & `草埔森永隧道` zero-125cc law, 6-DOF cab suspension + `出入平安` pendulum, Xbox/DualSense haptics, 5-stop `營業所 -> 透天厝 / 郵局 / 智取店 / 漁港冷鏈 COD` shift, diegetic MFD + `花東配送 GPS · 結算`, triple live RTT mirrors, `stage2Cold 2.18 s`) | **Commercial AA `8.73 / 10`** (`+0.12` vs `v2.4.0`, `+0.21` vs `v2.3.0`, `+0.33` vs `v2.2.0`) | **Gold Master** |
| **M16** | **`v3.1.0`** | **Playable 125cc Scooter, Rockfall Control, Jinlun Crosswinds & Career Garage** (`?aa=1`, 2 M16 GLBs, 5 NB3 PBR plates, `落石警戒單線雙向管制`, live RTT mirrors, `stage2Cold 2.31 s`) | **Commercial AA `8.77 / 10`** | **Gold Master** |
| **M17** | **`v3.2.0`** | **Harbor Harvest, Night Market Closure, East-Taiwan Microclimate & Zone-Resident NB3 PBR Gold Master** (`8` pure-TS modules, `114` tests, 6 NB3 2K PBR plates with zone residency, `10` fresh AA stills, `stage2Cold 2.15 s`) | **Gemini 4 Neon `8.93 / 10` UNCONDITIONAL PASS** (`10/10` rules, `50/50` cells ≥ 8.0) | **Gold Master** |
| **M19** | **`v3.4.0`** | **Liushishi Daylily Switchback / Agri-Coop Pre-Cool / Morning Market / School-Lane / County 193** (`8` pure-TS modules, `4` NB3 2K PBR plates, `≤4` unified / `≤2` M19 residency, `10` fresh AA stills, `stage2Cold 2.27 s`) | **Gemini 4 Neon `9.28 / 10` UNCONDITIONAL PASS** (`10/10` rules, `50/50` cells ≥ 8.5) | **Gold Master** |
| **M18** | **`v3.3.0`** | **Fugang Ferry Pier Cutoff, TRA Level Crossing & Express Handoff, Zhiben Hot-Spring Switchback, Smart-Locker Overflow/RMA & Dulan Coastal Co-op Proxy** (`8` pure-TS modules, `4` NB3 2K PBR plates with `≤ 4` unified / `≤ 2` M18 residency, M16 ORM `512px` repack, `10` fresh AA stills, `stage2Cold 2.45 s`) | **Gemini 4 Neon `9.07 / 10` UNCONDITIONAL PASS** (`10/10` rules, `50/50` cells ≥ 8.0) | **Gold Master** |

## Integrity & Verification Table

| Check | Result | Details |
|---|---|---|
| **M19 Valley Harvest, Morning Market & School-Lane Verifier (`verify-aa-m19.mjs`)** | **`19 / 19` PASS · `SIM-19-01..06`** | DGX Spark GB10 (`--use-angle=gl-egl`): `stage2Cold = 2,274 ms ≤ 3.2 s`, `Career estVram = 348.95 / 350.0 MB` (hard cap `365.0 MB`), `maxDraws = 970 / 1,050`, `maxMats = 179 / 185` (hard cap `200`), `maxUnifiedPlates = 4 / 4`, `maxM19Plates = 2 / 2`, `0.000 MB` 600-frame heap growth (`nanCount = 0`), `4/4` NB3 2K PBR plates (`12/12` maps, `12 MiB` BC7), `136/136` locked `m1..m18` hashes, `8/8` pure-TS M19 modules, `10/10` fresh `2560×1440` stills, zero tofu (`bad = 0`), `0` CDN/page/HTTP errors |
| **M18 Rail-Ferry & Coastal Co-op Verifier (`verify-aa-m18.mjs`)** | **`20 / 20` PASS · `SIM-18-01..06`** | DGX Spark GB10 (`gl-egl`): `stage2Cold = 2,454.3 ms ≤ 3.2 s`, `Career estVram = 348.95 / 350.0 MB` (hard cap `365.0 MB`), `maxDraws = 918 / 1,100`, `maxMats = 181 / 185` (hard cap `200`), `maxUnifiedPlates = 4 / 4`, `maxM18Plates = 2 / 2`, `0.000 MB` 600-frame heap growth (`nanCount = 0`), `4/4` NB3 plates (`12` maps, `12 MiB` BC7; M16 ORM `512px`, `15 MiB`), `128/128` locked `m1..m17` hashes, `8/8` pure-TS M18 modules, `10/10` fresh `2560×1440` stills, zero tofu (`bad = 0`) |
| **M17 Harbor/Night-Market & Zone-Resident PBR Verifier (`verify-aa-m17.mjs`)** | **`28 / 28` PASS · `SIM-17-01..06`** | DGX Spark GB10 (`gl-egl`): `stage2Cold = 2.26 s ≤ 3.2 s`, `Career estVram = 362.7 / 365.0 MB`, `Crucible = 242.1 / 245.0 MB`, `maxDraws = 840 / 1,100`, `maxMats = 191 / 200`, `0.000 MB` 600-frame heap growth, `6/6` NB3 plates (`18` maps, 1024/512, `18.0 MiB` BC7), `≤2` resident zone plates, `120/120` locked m1..m16 hashes, `8/8` m17 modules, `114` M17 tests, `10/10` fresh `2560×1440` stills |
| **M16 AA Verifier (`verify-aa-m16.mjs`)** | **`33 / 33` PASS · `SIM-16-01..05` · `DSP-01..05`** | DGX Spark GB10 (`gl-egl`): `stage2Cold = 2.15 s ≤ 3.2 s`, `Career estVram = 356.7 / 365.0 MB`, `Crucible = 236.1 / 245.0 MB`, `maxDraws = 878 / 1,100`, `maxMats = 196 / 200`, `0.000 MB` 600-frame heap growth, `112/112` locked m1..m15 hashes, `10/10` untouched `2560×1440` stills |
| **Carbon (`Tâche`) Strict Uncurved Commercial AA Gate (`v3.0.0`)** | **`8.73 / 10` UNCONDITIONAL PASS** | `436.3 / 500` (`8.726 / 10` exact), `10 / 10` rules PASS, `50 / 50` cells `≥ 8.0` (min `8.1`, max `9.1`), `+0.12` vs `v2.4.0` (`8.61/10`), `+0.21` vs `v2.3.0` (`8.52/10`), `+0.33` vs `v2.2.0` (`8.40/10`) |
| **M15 Living Taiwan World Verifier (`verify-aa-m15.mjs`)** | **`25 / 25` PASS · `SIM-01..05` · `DSP-01..05`** | DGX Spark GB10 (`gl-egl`): `stage2Cold = 2.18 s ≤ 3.2 s`, `Career estVram = 337.3 / 365.0 MB`, `Crucible = 216.7 / 245.0 MB`, `maxDraws = 699/1,100`, `maxMats = 176/200`, `0.000 MB` 600-frame heap growth, `104/104` locked `m1..m14` hashes + `8/8` pure-TS `m15` modules, `10/10` `2560×1440` stills |
| **M14 AA & Audio Verifier (`verify-aa-m14.mjs`)** | **`17 / 17` PASS · `5/5` DSP** | DGX Spark GB10 (`gl-egl`): `stage2Cold = 2.13 s ≤ 3.2 s`, `Career estVram = 324.4 / 365 MB`, `maxDraws = 779/1,100`, `maxMats = 170/175`, `26.825 MB` GLBs, `maxPeakLinear = 0.5167 <= 0.95`, `96/96` locked hashes, `10/10` `2560×1440` stills |
| **M13 AA Manifest & E2E (`verify-aa-m13.mjs`)** | **`10/10` GLBs · `14 / 14` PASS** | DGX Spark GB10 (`gl-egl`): `stage2Cold = 2.22 s ≤ 3.2 s`, `maxDraws = 757/950`, `maxMats = 154/240`, `Career estVram = 325.1 MB ≤ 365 MB` (`Crucible = 229.3 MB`), `26.825 / 110 MB` GLBs, `10/10` `2560×1440` stills |
| **M12 Playability Gate (`PG-01..PG-10`)** | **`10 / 10` PASS** | `node scripts/verify-playability-pg.mjs` · `PG-09 8.20 ms` GB10 APPROVED, `89/89` locked SHA-256 hashes, `8/8` M12 stills |
| **M11 South-Link PBR & Haptics E2E** | **`172 / 172` PASS** | `node scripts/verify-courier-m11.mjs` · **`349d`** (`≤ 380d`), **`93m`** (`≤ 95m`, `m11Mat=1`, `m11Light=0`), RTT **`8`** (`darkPct: 0`), **`17.83 MB`** (`≤ 19.5 MB`), `0` CDN/404/console errors |
| **v2.0.0 PBR Slice E2E** | **`74 / 74` PASS** | `node scripts/verify-v20-pbr-slice.mjs` · **`347d`** (`≤ 380d`), **`94m`** (`≤ 95m`), RTT **`8`** (`darkPct: 0`), **`17.83 MB`** (`≤ 19.5 MB`), `20/20` live GLBs, `0` CDN/404/console errors |
| **Locked SHA-256 Modules** | **`136 / 136` exact + `8 / 8` M19** | `128/128` locked `m1..m17` + `8/8` locked pure-TS `m18` modules (`136/136` intact) + `8/8` pure-TS `m19` modules (no `index.ts`) |
| **Unit Test Suite (`npm test`)** | **`1,773 / 1,773` PASS** | tsx tests (repo + M13..M19) + courier (`test/courierM1..M12.test.mjs`) |
| **Blind Carbon High Gold Master Gate (`v2.4.0`)** | **`8.61 / 10` UNCONDITIONAL PASS** | `430.4 / 500` (`8.608 / 10` exact), `10/10` R1..R10 PASS, `50/50` cells `≥ 8.0` (min `8.1`, max `8.9`), `+0.09` vs `v2.3.0` (`8.52/10`), `+0.21` vs `v2.2.0` (`8.40/10`) |
| **Carbon Strict Commercial AA Gate (`v2.3.0`)** | **`8.52 / 10` UNCONDITIONAL PASS** | `425.8 / 500`, `10/10` R1..R10 PASS, `50/50` cells `≥ 8.0` (min `8.1`, max `8.9`), `+1.07` vs `3a6b72f` (`7.45/10`), `+0.12` vs `v2.2.0` (`8.40/10`) |
| **M11–M7 Regression E2E** | **All PASS** | `m11 172/172` · `m10 133/133` · `m9 124/124` · `m8 108/108` · `m7 97/97` |
| **M6–M1 & Portal Regression Gates** | **All PASS** | `m6 76/76` · `m5 58/58` · `m4 48/48` · `m3 39/39` · `m2 35/35` · `m1 29/29` · `verify-phase16-portal.mjs failures=0` |
| **Brand & Fleet Safety** | **Verified** | Safe-parody brands only (`山貓宅急送`, `竹風快運`, `東榮貨運`, `台灣海鷗通`, `橘皮智取店`, `東華郵務`, `東油加油站 / EAST OIL`), `HEAVY_COE_RIG_COUNT === 0` (`heavyCoeRigCount === 0`), `0` CDN, `0` real corporate trademarks |

## Quick Start

Requires Node.js and a WebGL2-capable browser.

```bash
npm install
npm run dev                                        # http://127.0.0.1:5173/ (?aa=1 for AA Career, ?aa=1&mode=crucible400 for AA 400m Crucible)
npx tsx tools/m13_assets/audit_m13_manifest.mjs    # 10/10 manifest-valid M13 AA GLBs (26.825 / 110 MB, 0 violations)
npm run build                                      # tsc --noEmit && vite build
npm test                                           # 1,773/1,773 unit tests (M13–M19 tsx + M1–M12 courier)
node scripts/verify-aa-m19.mjs                     # 19/19 M19 AA verifier + SIM-19-01..06 + 4-plate NB3 PBR (<=4 unified / <=2 M19) + 10 fresh 2560×1440 stills
node scripts/verify-aa-m18.mjs                     # 20/20 M18 AA verifier + SIM-18-01..06 + 4-plate NB3 PBR (<=4 unified / <=2 M18) + 10 fresh 2560×1440 stills
node scripts/verify-aa-m17.mjs                     # 28/28 M17 AA verifier + SIM-17-01..06 + zone-resident 6-plate NB3 PBR + 10 fresh 2560×1440 stills
node scripts/verify-aa-m16.mjs                     # 33/33 M16 AA verifier + SIM-16-01..05 + DSP-01..05 + 10 untouched 2560×1440 stills
node scripts/verify-aa-m15.mjs                     # 25/25 M15 AA verifier + SIM-01..05 + DSP-01..05 + 104/104 hashes + 8/8 M15 + 10 untouched 2560×1440 stills
node scripts/verify-aa-m14.mjs                     # 17/17 M14 AA verifier + 5/5 48 kHz DSP + 96/96 hashes + 10 untouched 2560×1440 stills
node scripts/verify-aa-m13.mjs                     # 14/14 M13 Commercial AA verifier + 10 untouched 2560×1440 AA stills
node scripts/verify-playability-pg.mjs             # 10/10 PG-01..PG-10 playability gate + 89/89 SHA-256 lock check + 8 M12 stills
node scripts/verify-courier-m11.mjs                # 172/172 live Chromium M11 South-Link PBR, haptics, replay/photo & daily seed E2E
node scripts/verify-v20-pbr-slice.mjs              # 74/74 live Chromium v2.0.0 PBR overhaul E2E
```

Build with `--base ./` (`npx vite build --base ./`) before running the headless Chromium E2E harnesses, which serve `dist/` under a subpath. Launch **Commercial AA Career** with **`?aa=1`** (or **`?aa=1&autostart=1`** to skip the cold-start Dispatch Lobby) and **Commercial AA 400m Crucible** with **`?aa=1&mode=crucible400`** (optional `&tier=T2A&load=0.75&weather=wet&hud=0&probe=1` for HUD-off diegetic playtesting). Legacy PBR modes remain available without `?aa=1`. See [docs/gates/m12-playtest-report.md](docs/gates/m12-playtest-report.md) for the 15-minute human playtest protocol.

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
| Look around / center look | Mouse drag · `R` (beat snap in Crucible) | Right stick | Right stick |
| Debug telemetry overlay | `F3` (hidden by default) | — | — |
| Pause / reset to road | `P` or `Esc` / `Backspace` | `Options` / `Share` | `Start` / `Back` |

## Project Structure

```text
src/
  assets/    glTF/GLB asset library & meshopt loader integration
  audio/     Procedural WebAudio engine, ambience, effects, M12 AVH runtime dispatcher & M14 East-Taiwan WebAudio engine
  camera/    1P cockpit spring look-ahead, horizon lock & Gear-R mirror glance controller
  rendering/ PBR v2 1K WebP material library, CSM/SSAO2/HDR IBL/ACES lighting, Fresnel harbor water, M14 AA atmosphere, M15 living world, M16 scooter/rockfall, M17 zone-resident PBR, M18 rail-ferry/coastal co-op & M19 valley harvest runtime
  scenes/    ?mode=crucible400 400 m 5-beat calibration track builder
  courier/
    m2/      Fleet specs, reefer thermodynamics, scooter dynamics & tail-lift/roll-cage
    m3/      Career ledger, carrier contracts, depots, exceptions & weather surge director
    m4/      1P cockpit rig model, corridor landmarks, diurnal weather, gamepad & NPCs
    m5/      Dispatch lobby catalog, onboarding flow, navigation director, IDM-lite AI & v1 persistence
    m6/      East-Taiwan road events, 東油 workshop/upgrades, cab kinematics/audio, ETA/ledger reconciler & tour/controls
    m7/      Mountain corridor topology (台30/台11甲), cross-corridor router, 4-tier grade physics & tunnel enforcer
    m8/      Dual-zone thermal ODE, compressor fuel/grade load, door ingress timer, night-shift catalog & excursion ledger
    m9/      Typhoon timeline, corridor closure graph, rockfall detour planner, crosswind/hydroplane physics, relief dispatch & v3 hazard ledger
    m10/     7-bus procedural WebAudio/Foley synth, Taitung southern topology/landmarks, southern missions & v4 acoustic ledger
    m11/     South-Link topology, landmarks/depots, DualSense/Xbox haptics solver, 90s replay & photo director, daily seeds & career v5 ledger
    m12/     Steering curves, cargo mass/grip modifiers, glancing collision solver, camera spring look-ahead, AVH sync, Crucible 400 scoring & gf.telemetry.v1 aggregator
    m13/     Commercial AA render pipeline config, cab interior dynamics, worker corridor chunk codec, triplanar coastal & wind shaders, streetscape scatter planner & M13 asset contracts
    m14/     24h solar ephemeris, weather regime director, sky atmosphere GLSL, wet-puddle asphalt GLSL, wiper rain FBO contract, diesel/drivetrain & environment/tunnel DSP & dispatch reverse cues
    m15/     Living Taiwan World pure-TS modules: scooter traffic AI, 6-DOF cab suspension, gamepad haptics, on-foot delivery director, spatial hash pool, courier manifest/payout & living-world contracts
    m16/     Playable 125cc scooter kinematics, top-box manifest, rockfall director, Jinlun crosswind, career garage, dispatch radio, NB3 PBR manifest & telemetry verifier
    m17/     Harbor auction cold chain, night-market closure router, parcel fragility/moisture, microclimate fronts, township multi-stop shift, rival courier AI, scooter maintenance & dispatch verifier
    m18/     Fugang ferry cutoff, TRA rail crossing, Zhiben hot-spring switchback, smart-locker overflow/RMA, coastal turnout/Dulan co-op proxy, unified PBR residency, ledger & M18 invariant verifier
    m19/     Liushishi daylily switchback, Agri-Coop pre-cool cold chain, Yusu morning market alley slalom, school-lane cutoff enforcement, County 193 agricart yield, unified 4-era plate budget, valley harvest ledger & M19 invariant verifier
    m11*.ts  South-Link corridor PBR craft, haptics adapter & replay/photo runtime
    v20*.ts  v2.0.0 beveled street curbs/gutters/storm-drain edge kit & WP3 sculpted asset overlay
  geo/       MOI 20 m DTM loader/sampler, mip pyramid, OSM highway compiler & corridor profile solver
  world/     Terrain tiers, road prisms, cut-and-cover portal, ocean, paddies, traffic, POIs & road graph
  physics/   Havok vehicle physics, Havok vehicle bridge, drivetrain, suspension & steering curve
  engine/    Render pipeline, materials, weather, wet surfaces & shadows
  ui/        HUD modals, Route Advisor, configurator, HUD subtraction controller & overlays
public/
  assets/
    m13/       10 manifest-valid Commercial AA .glb assets (hero 1P cab, hero fleet, Taiwan qilou streetscape kit & foliage — 26.825 MB)
    models-v2/ 20 beveled/sculpted .glb assets (arch, fleet, courier, 1P cockpit, cliffs, foliage)
    pbr-v2/    10 1K WebP PBR material sets (30 albedo/normal/ORM maps)
    decoders/  meshopt_decoder.js
tools/
  m13_assets/ Deterministic Python AA .glb compilers & audit_m13_manifest.mjs
test/        Courier M1–M12 unit test suites (node --experimental-strip-types --test)
tests/       Repository, M13, M14, M15, M16, M17, M18 & M19 unit test suites (tsx --test, including tests/m13/..tests/m19/)
scripts/     Asset builders & headless Chromium CDP verification harnesses (verify-aa-m19.mjs, verify-aa-m18.mjs, verify-aa-m17.mjs, verify-aa-m16.mjs, verify-aa-m14.mjs, verify-aa-m13.mjs, verify-playability-pg.mjs, verify-v20-pbr-slice.mjs, verify-courier-m1..m11.mjs)
docs/        Screenshots (m19-aa-*.jpg, m18-aa-*.jpg, m17-aa-*.jpg, m16-aa-*.jpg, m15-aa-*.jpg, m14-aa-*.jpg, m13-aa-*.jpg, m12-*.jpg, m11-*.jpg & v20-*.jpg stills), gate telemetry & 15-min playtest report (docs/gates/)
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
