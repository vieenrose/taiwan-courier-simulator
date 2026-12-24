# Taiwan Courier Simulator (台灣宅配模擬器) — v2.1.0

> **Status: `v2.1.0` Gold Master — South-Link Highway PBR, Gamepad Haptics, 90s Replay/Photo Mode & Daily Seeds** — Carbon Uncurved Commercial PBR 10-Rule Visual Gate **`8.33 / 10` PASS** (`+0.04` vs `v2.0.0` `8.29 / 10`, `10/10` rules PASS, `40/40` cells `≥ 8.0`, min `8.0`, stills `8.26 – 8.44`) · **`349d`** (`≤ 380d`) / **`93m`** (`≤ 95m`, `m11Mat=1`, `m11Light=0`) / RTT **`8`** (`darkPct: 0`) / **`17.83 MB`** (`≤ 19.5 MB`) · **`909/909`** unit tests (`192` repo + `717` M1–M11) · **`172/172`** M11 verify · **`74/74`** v2.0 PBR verify · **`82/82`** locked SHA-256 modules · `0` CDN/404/console errors · `heavyCoeRigCount === 0` · `0` real corporate trademarks.

An original 3D **East-Taiwan B2C parcel courier simulator** built with **Babylon.js**, **TypeScript**, **Vite**, and **Havok** physics. Complete the **M1–M11 East-Taiwan Courier Arc** across Hualien–Taitung and South-Link corridors on real **MOI 20 m DTM** terrain and **OpenStreetMap** coastline/road geometry: **`v1.0.0`** (M1–M6 Core Loop / 4-Tier Fleet / 1P Immersion) → **`v1.1.0`** (M7–M8 Mountain Crossings & Cold-Chain Night-Shift) → **`v1.2.0`** (M9 Typhoon Dispatch) → **`v1.3.0`** (M10 Procedural WebAudio/Foley & Taitung Southern Extension) → **`v2.0.0`** (3D Modeling & PBR Rendering Overhaul) → **`v2.1.0`** (South-Link Highway PBR, DualSense/Xbox Gamepad Haptics, 90s Replay & 5-Preset Photo Mode, FNV-1a Daily Dispatch Seeds & Career `v5`).

Repository: [https://github.com/vieenrose/taiwan-courier-simulator](https://github.com/vieenrose/taiwan-courier-simulator)

![金崙高架橋 3,150 m curved Pacific viaduct in v2.1.0 South-Link PBR Gold Master](docs/screenshots/m11-jinlun-viaduct-ocean-curve-pbr.jpg)

## Carbon Gate Scorecard (`v2.1.0` Gold Master)

- **Gate Result:** **`PASS` (Carbon Uncurved Commercial PBR 10-Rule Visual Gate)**
- **Commercial PBR Visual Score:** **`8.33 / 10`** (`+0.04` vs `v2.0.0` `8.29 / 10`) — `10/10` rules PASS, `40/40` cells `≥ 8.0` (min `8.0`), stills `8.26 – 8.44`
- **M11 South-Link & Interaction Stack:** full PBR **`台9線南迴公路`** corridor (Taimali Depot & Pacific Crossing, Jinlun `3,150 m` curved viaduct, Dawu Harbor `220V` cold-chain shore-power, Caopu `4,617 m` Tunnel) + DualSense/Xbox gamepad haptics + 90s replay & 5-preset photo mode + FNV-1a daily dispatch seeds & `tts.courier.career.v5` balanced ledger (`差異 NT$ 0`)
- **Runtime Telemetry:** Peak **`349d`** (`≤ 380d`), **`93m`** (`≤ 95m`, **`m11Mat=1`**, **`m11Light=0`**), RTT **`8`** (`darkPct: 0`), payload **`17.83 MB`** (`≤ 19.5 MB`), `0` CDN/404/console errors
- **Regression & Integrity:** **`909/909`** unit tests (`192` repo + `717` M1–M11), **`172/172`** M11 verify, **`74/74`** v2.0 PBR verify, **`82/82`** locked `src/courier/m1..m11/*.ts` SHA-256 hashes unchanged, `heavyCoeRigCount === 0`, `0` real corporate trademarks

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
- **Lean Runtime Budget & Non-Destructive Integrity:** Peak **`349d`** (`≤ 380d`), **`93m`** (`≤ 95m`, `m11Mat=1`, `m11Light=0`), RTT **`8`** (`darkPct: 0`), **`17.83 MB`** (`≤ 19.5 MB`), `0` CDN/404/console errors, while preserving **`82/82`** locked `src/courier/m1..m11/*.ts` SHA-256 hashes unchanged.

### v2.0.0 — 3D Modeling & PBR Rendering Overhaul
- **Carbon Uncurved Commercial PBR 10-Rule Visual Gate (`2.10 → 8.29 / 10` PASS):** `10/10` rules PASS, `40/40` cells `≥ 8.0` (min `8.1`), all 8 Gold Master stills scored **`8.12 – 8.44`**.
- **`20/20` Live Beveled/Sculpted `.glb` Assets (`public/assets/models-v2/`):**
  - **Architecture & Landmarks:** `carrier_depot_bay.glb`, `jupi_locker_bank.glb`, `guanshan_granary_compound.glb`, `taiwan_shophouse_qilou.glb`, `fugang_coldchain_pier.glb`, `fugang_island_ferry.glb`, `taitung_carp_hill_rail.glb`, `taroko_cliff_face.glb`.
  - **Fleet & Traffic:** `fleet_t0_scooter.glb`, `fleet_t1_van.glb`, `fleet_t2a_box35t.glb`, `fleet_t2b_reefer35t.glb`, `traffic_sedan.glb`, `traffic_suv.glb`.
  - **Character, Cockpit & Foliage:** `courier_avatar.glb` (18-joint, 4-clip rigged courier), `courier_dolly.glb`, `cockpit_lhd_v2.glb` (beveled 1P LHD cockpit), `foliage_banyan.glb`, `foliage_bamboo_clump.glb`, `foliage_coconut_palm.glb`.
- **10 1K WebP PBR Material Sets & Lighting Stack (`src/rendering/`):**
  - 10 material sets (`asphalt`, `building-facade`, `concrete-apron`, `concrete-wall`, `corrugated-metal`, `grass-field`, `gravel-dirt`, `rock-cliff`, `rusty-steel`, `tree-foliage` — 30 albedo/normal/ORM WebP maps) bound via `pbrMaterialLibraryV2.ts`.
  - CSM **2048px** cascaded shadows, **SSAO2** + contact AO, local **HDR IBL**, **ACES Filmic** tone mapping, **unified dual-normal Fresnel harbor water** (`harborWaterV2.ts`), Z-buffer **`hasVertexAlpha`** depth-write fix, and **beveled street curbs, gutters & storm-drain grates** (`v20ApronEdgeKit.ts`).
- **Lean Runtime Budget & Non-Destructive Overlay:** Peak **`347d`** (`≤ 380d`), **`94m`** (`≤ 95m`), RTT **`8`** (`darkPct: 0`), **`17.83 MB`** (`≤ 19.5 MB`), `0` CDN/404/console errors, while preserving **`75/75`** locked `src/courier/m1..m10/*.ts` SHA-256 hashes unchanged.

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

## East-Taiwan Courier Progression (M1–M11)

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
| **M11** | **`v2.1.0`** | **South-Link Highway PBR, Gamepad Haptics, 90s Replay/Photo & Daily Seeds** (`台9線南迴公路` 4 zones, DualSense/Xbox haptics, 5 photo presets, FNV-1a daily, `v5`) | **Commercial PBR `8.33 / 10`** (`+0.04`) | **Gold Master** |

## Integrity & Verification Table

| Check | Result | Details |
|---|---|---|
| **Carbon Commercial PBR 10-Rule Gate** | **`8.33 / 10` PASS** | `+0.04` vs `v2.0.0` `8.29 / 10`, `10/10` rules PASS, `40/40` cells `≥ 8.0` (min `8.0`), stills `8.26 – 8.44` |
| **M11 South-Link PBR & Haptics E2E** | **`172 / 172` PASS** | `node scripts/verify-courier-m11.mjs` · **`349d`** (`≤ 380d`), **`93m`** (`≤ 95m`, `m11Mat=1`, `m11Light=0`), RTT **`8`** (`darkPct: 0`), **`17.83 MB`** (`≤ 19.5 MB`), `0` CDN/404/console errors |
| **v2.0.0 PBR Slice E2E** | **`74 / 74` PASS** | `node scripts/verify-v20-pbr-slice.mjs` · **`347d`** (`≤ 380d`), **`94m`** (`≤ 95m`), RTT **`8`** (`darkPct: 0`), **`17.83 MB`** (`≤ 19.5 MB`), `20/20` live GLBs, `0` CDN/404/console errors |
| **Locked SHA-256 Modules** | **`82 / 82` exact** | `75` M1–M10 + `7` M11 (`src/courier/m1..m11/*.ts` unchanged) |
| **Unit Test Suite (`npm test`)** | **`909 / 909` PASS** | `192` repo (`tests/*.test.ts`) + `717` courier (`test/courierM1..M11.test.mjs`) |
| **M11–M7 Regression E2E** | **All PASS** | `m11 172/172` · `m10 133/133` · `m9 124/124` · `m8 108/108` · `m7 97/97` |
| **M6–M1 & Portal Regression Gates** | **All PASS** | `m6 76/76` · `m5 58/58` · `m4 48/48` · `m3 39/39` · `m2 35/35` · `m1 29/29` · `verify-phase16-portal.mjs failures=0` |
| **Brand & Fleet Safety** | **Verified** | Safe-parody brands only (`山貓宅急送`, `竹風快運`, `東榮貨運`, `台灣海鷗通`, `橘皮智取店`, `東華郵務`, `東油加油站 / EAST OIL`), `heavyCoeRigCount === 0`, `0` real corporate trademarks |

## Quick Start

Requires Node.js and a WebGL2-capable browser.

```bash
npm install
npm run dev                           # http://127.0.0.1:5173/ (add ?autostart=1 to bypass lobby)
npm run build                         # tsc --noEmit && vite build
npm test                              # 909/909 unit tests (192 repo + 717 courier M1–M11)
node scripts/verify-courier-m11.mjs   # 172/172 live Chromium M11 South-Link PBR, haptics, replay/photo & daily seed E2E
node scripts/verify-v20-pbr-slice.mjs # 74/74 live Chromium v2.0.0 PBR overhaul E2E + 82/82 SHA-256 lock check
node scripts/verify-courier-m10.mjs   # 133/133 live Chromium M10 E2E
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
  assets/    glTF/GLB asset library & meshopt loader integration
  rendering/ PBR v2 1K WebP material library, CSM/SSAO2/HDR IBL/ACES lighting & Fresnel harbor water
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
    m11*.ts  South-Link corridor PBR craft, haptics adapter & replay/photo runtime
    v20*.ts  v2.0.0 beveled street curbs/gutters/storm-drain edge kit & WP3 sculpted asset overlay
  geo/       MOI 20 m DTM loader/sampler, mip pyramid, OSM highway compiler & corridor profile solver
  world/     Terrain tiers, road prisms, cut-and-cover portal, ocean, paddies, traffic, POIs & road graph
  physics/   Havok vehicle physics, drivetrain, suspension & steering curve
  engine/    Render pipeline, materials, weather, wet surfaces & shadows
  ui/        HUD modals, Route Advisor, configurator & overlays
  audio/     Procedural WebAudio engine, ambience & effects
public/
  assets/
    models-v2/ 20 beveled/sculpted .glb assets (arch, fleet, courier, 1P cockpit, cliffs, foliage)
    pbr-v2/    10 1K WebP PBR material sets (30 albedo/normal/ORM maps)
    decoders/  meshopt_decoder.js
test/        Courier M1–M11 unit test suites (node --experimental-strip-types --test)
tests/       Repository unit test suites (tsx --test)
scripts/     Asset builders & headless Chromium CDP verification harnesses (verify-v20-pbr-slice.mjs, verify-courier-m1..m11.mjs)
docs/        Screenshots (m11-*.jpg & v20-*.jpg Gold Master stills + retained m6..m10-*.jpg showcase stills) and design notes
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
