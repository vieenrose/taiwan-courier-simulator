# Taiwan Courier Simulator v2.2.0-dev — Milestone 12 Human Playtest Scorecard (15-Minute Protocol)

- **Package / Milestone**: `v2.2.0-dev` — Milestone 12 (Game Feel, Kinesthetics & Playability Overhaul)
- **Corridor Target**: `?mode=crucible400` (East-Taiwan 400 m 5-Beat Feel-Test Crucible) & Career Route Dispatch
- **Playtester / Role**: `___________________________` (Owner / Independent Reviewer)
- **Date / Commit SHA**: `___________________________` / `___________________________`
- **Input Device & Display**: `[ ] DualSense / Xbox Gamepad`  `[ ] Keyboard (WASD + Gear R)`  `[ ] 2560x1440 @ 60Hz+`
- **Duration Budget**: Strictly **15 minutes** (4 sequential blocking probes)

---

## Blocking Pass Criteria Summary

1. **Probe 1 (60s Crucible Feel Test)**: Mean kinesthetic score **>= 4.0 / 5.0**, with **zero** individual item scored `<= 2`.
2. **Probe 2 (Blind First-5-Min Silent Friction Log)**: **0** unrecoverable stalls (`> 10 s` confusion) and **<= 1** minor UI hesitation; single-press dispatch (`Enter` / `Gamepad-A`) accepted without modal friction.
3. **Probe 3 (90s Flow / Frustration Wave & Telemetry Reconciliation)**: Positive tension peak on Beats 3–5 without frustration spike (`Frustration <= 2 / 5` on all 6 intervals); live telemetry satisfies `ipdr <= 0.25`, `3.0 <= mdpmEstimate <= 20.0`, `deadTimeRatio <= 0.22`, `emergencyBayBrakeRatio <= 0.15`, and `lastResetRecoveryMs <= 250 ms`.
4. **Probe 4 (One-More-Dispatch Pull Check)**: Voluntary replay/tier-switch urge confirmed (`Yes`) after Beat 5 pneumatic dock latch.

---

## Probe 1 (Minutes 00:00–03:00): 60-Second Crucible Feel Test

**Setup**: Launch `http://127.0.0.1:4173/?mode=crucible400&tier=T2A&load=0.75&weather=wet` in 1P LHD cab view. Drive continuously from Station `0 m` to the Beat 5 reverse loading bay at `東榮貨運` / `山貓宅急送` cold-chain pier (`DOCK_BAY_POSE`).

| # | Kinesthetic Dimension | Target Physical Sensation | Score (1–5) | Notes |
| :- | :--- | :--- | :---: | :--- |
| 1.1 | **Sub-Frame Steering Micro-Ack (`PG-03`)** | Immediate column torque & cab roll micro-cue within 1 frame (`<= 16.7 ms`) of stick/key deflection | `[   ] / 5` | |
| 1.2 | **Speed-Attenuated Lock (`PG-04`)** | Agile tight lock (`>= 36 deg`) at alley creep (`10 km/h`), composed stability (`<= 7.5 deg`) on viaduct (`70 km/h`) | `[   ] / 5` | |
| 1.3 | **Viaduct Expansion Joint Two-Axle Thump (`PG-07`)** | Distinct front-axle then rear-axle thump + dual-rumble across `120 m` & `145 m` steel joints (`<= 35 ms` AVH sync) | `[   ] / 5` | |
| 1.4 | **Cargo Mass, Brake Fade & Wet Grip (`PG-06`)** | 75% payload pitch squat, longer wet stopping distance into Beat 3 hairpin, damped seat heave (`-0.86` horizon lock) | `[   ] / 5` | |
| 1.5 | **Qilou Glancing Scrape & Curb Forgiveness (`PG-05`)** | `< 25 deg` wall brush slides smoothly (`>= 82%` speed kept, `0` spinout snags); `<= 0.22 m` beveled curb climbs cleanly | `[   ] / 5` | |
| 1.6 | **Reverse Left-Mirror Glance & Bay Latch (`PG-08`)** | Shifting to `R` glances `-6.5 deg` into crisp 8-draw left RTT mirror; pneumatic air-brake hiss + clunk on latch | `[   ] / 5` | |

- **Probe 1 Mean Score**: `______ / 5.0` (Blocking threshold: **>= 4.0**, zero items `<= 2`) — `[ ] PASS`  `[ ] FAIL`

---

## Probe 2 (Minutes 03:00–08:00): Blind First-5-Minute Silent Friction Log

**Setup**: Fresh session (`?hud=1`, default player view, **no `F3` debug overlay**). Observer gives **zero verbal hints** for 5 minutes while tester accepts a `橘皮智取店` / `台灣海鷗通` B2C last-mile dispatch, drives in 1P cab, tests `3P` toggle (`C`), and executes an instant recovery (`R`).

### HUD Subtraction Verification Checks
- `[ ]` Top-bar engineering debug/telemetry pills are **100% hidden** by default (only appear when `F3` pressed).
- `[ ]` Redundant 2D digital speed/RPM/gear pills are **auto-hidden in 1P cab** (diegetic 3D cluster + GPS cradle + 2-LED reefer `#22C55E` / `#F59E0B` active) and **restored in 3P chase**.
- `[ ]` Legacy 3-modal dispatch confirmation is replaced by **1-press `Enter` / `Gamepad-A`** + non-blocking **`3.5 s` waybill clipboard toast**.
- `[ ]` Keybind helper legend **auto-fades above `8 km/h`**; `[R]` / `[Gear R]` prompts appear only contextually.

### Silent Friction Event Log
| Timestamp (`mm:ss`) | Location / Beat | Observed Hesitation, UI Clutter, or Control Confusion | Duration (`s`) | Severity (`Minor` / `Blocking >10s`) |
| :---: | :--- | :--- | :---: | :---: |
| `__:__` | | | `___ s` | |
| `__:__` | | | `___ s` | |
| `__:__` | | | `___ s` | |

- **Probe 2 Verdict** (`0` blocking stalls `> 10 s`, `<= 1` minor hesitation): `[ ] PASS`  `[ ] FAIL`

---

## Probe 3 (Minutes 08:00–12:00): 90-Second Flow / Frustration Wave Scorecard

**Setup**: Launch **HUD-Off Diegetic Mode**: `http://127.0.0.1:4173/?mode=crucible400&hud=0&probe=1&tier=T2B&load=0.85&weather=typhoon`. Complete a 90-second run including at least one intentional `KeyR` beat-checkpoint snap (`PG-09`), relying strictly on 3D reflective chevrons, road crown, cab motion, and the left wing-mirror RTT to latch Beat 5.

### 15-Second Wave Grid (Rate `1 = Low` to `5 = Peak`)
| Window | Corridor Segment | Engagement / Flow (1–5) | Positive Driving Tension (1–5) | Unfair Frustration (1–5, **Must be <= 2**) | Primary Diegetic Cue Used |
| :---: | :--- | :---: | :---: | :---: | :--- |
| `00–15 s` | Beat 1 Coastal Uphill S-Bend | `[   ]` | `[   ]` | `[   ]` | W-beam rail curvature & engine load pitch |
| `15–30 s` | Beat 2 Viaduct & Crosswind (`120/145 m`) | `[   ]` | `[   ]` | `[   ]` | Steel joint front/rear thump & gust counter-steer |
| `30–45 s` | Beat 3 Wet/Typhoon Hairpin Entry | `[   ]` | `[   ]` | `[   ]` | Emissive apex chevrons & `11.5 deg` look-ahead |
| `45–60 s` | Beat 4 Taiwan Qilou Arcade Squeeze | `[   ]` | `[   ]` | `[   ]` | Colonnade parallax & forgiving curb/wall scrape |
| `60–75 s` | Beat 5 Apron Staging & Shift to `Gear R` | `[   ]` | `[   ]` | `[   ]` | Auto `-6.5 deg` glance & apron floor guide stripes |
| `75–90 s` | Beat 5 Left-Mirror Alignment & Latch | `[   ]` | `[   ]` | `[   ]` | Left 8-draw RTT beacon + pneumatic latch hiss |

### Quantitative Telemetry Reconciliation (Read from `window.__gfTelemetry`)
| Metric Field (`gf.telemetry.v1`) | Gate | Blocking Threshold | Recorded Value | Pass? |
| :--- | :---: | :--- | :---: | :---: |
| `ipdr` (Normalized Cross-Track Error Ratio — **lower is better**) | `PG-04` | `<= 0.25` | `________` | `[ ]` |
| `mdpmEstimate` (Meaningful Decisions / Min) | `PG-08` | `3.0 <= x <= 20.0` | `________` | `[ ]` |
| `deadTimeRatio` | `PG-08` | `<= 0.22` | `________` | `[ ]` |
| `emergencyBayBrakeRatio` | `PG-08` | `<= 0.15` | `________` | `[ ]` |
| `hudOffReadabilityReady` (`?hud=0` Reverse Bay Latch) | `PG-08` | `=== true` | `________` | `[ ]` |
| `lastResetRecoveryMs` (`KeyR` Instant Beat Snap) | `PG-09` | `<= 250.0 ms` | `______ ms` | `[ ]` |

- **Probe 3 Verdict**: `[ ] PASS`  `[ ] FAIL`

---

## Probe 4 (Minutes 12:00–15:00): "One-More-Dispatch" Pull Check

**Setup**: Upon hearing the Beat 5 dock latch pneumatic hiss, pause hands-off for 10 seconds and answer immediately before closing the browser:

1. **Immediate Replay Pull**: Do you feel an unforced urge to immediately run the corridor again in a different tier (`T0` scooter / `T1` cab-over van / `T2A` box truck / `T2B` dual-zone reefer) or weather regime (`dry` / `wet` / `typhoon`)?
   - `[ ] YES — Wanted another run immediately`   `[ ] NO — Felt fatiguing or repetitive`
2. **Tier Contrast Check**: Switch briefly between `T0` (`load=0.2, dry`) and `T2B` (`load=1.0, typhoon`). Is the mass/wheelbase/braking contrast unmistakable within 10 seconds of driving?
   - `[ ] YES — Unmistakable physical contrast`   `[ ] NO — Tiers feel too similar`
3. **Top Kinesthetic Highlight**: `________________________________________________________________________`
4. **Top Residual Papercut (if any)**: `____________________________________________________________________`

- **Probe 4 Verdict**: `[ ] PASS`  `[ ] FAIL`

---

## Telemetry JSON Attachment (`window.__gfTelemetry` / `docs/gates/m12-pg-telemetry.json`)

Paste the verified `gf.telemetry.v1` JSON snapshot from the session below:

~~~json
{
  "schemaVersion": "gf.telemetry.v1",
  "buildVersion": "2.2.0-dev",
  "activeTier": "T2B",
  "payloadRatio": 0.8,
  "weather": "wet",
  "ttfiColdMs": 0,
  "ttfiWarmMs": 0,
  "frameTimeP99Ms": 0,
  "frameTimeMaxMs": 0,
  "gcSpikeCountOver25ms": 0,
  "inputToAckMs": 0,
  "inputToPhotonMs": 0,
  "ipdr": 0,
  "hardSnagCountPer10Km": 0,
  "glancingScrapeCount": 0,
  "deadTimeRatio": 0,
  "mdpmEstimate": 0,
  "emergencyBayBrakeRatio": 0,
  "avhSyncDeltaMs": 0,
  "hudOffReadabilityReady": true,
  "lastResetRecoveryMs": 0,
  "activeDrawCalls": 0,
  "activeMaterialCount": 0,
  "rttDrawCalls": 0,
  "rttDarkPct": 0,
  "gateVerdicts": []
}
~~~

---

## M12.7b Automated Playability Gate & Telemetry Snapshot (`docs/gates/m12-pg-telemetry.json`)

Latest verified headless ANGLE CI run (`ANGLE (Intel, Mesa Intel(R) Arc(tm) Graphics (MTL), OpenGL ES 3.2)`, `isTranslatedOrSoftwareGl = true`):

- **PG-01 Boot Hydration (Option A full phase disclosure)**:
  - Stage 1 (`litSkyCsmHavokReadyMs`, `initPbrLightingV2` IBL/CSM/SSAO2 + `fastSky` synchronously before frame 1 and Career world/fleet creation): **cold `1047.1 ms`** (`outerWall = 1226.8 ms`, `<= 3500 ms`), **warm `663.0 ms`** (`outerWall = 733.7 ms`, passes both script cap `3500 ms` and locked aggregator `internalWarmCap = 1200 ms`).
  - Stage 2 side-by-side (`fullCareerWorldReadyMs`, 150 km Career World including 36 MB MOI 20 m DTM decode+SHA-256 `1.75 s`, `681x673 corridorGrid` + `ChunkStreamer`/`POI`/`CourierManager` `9.07 s`, ANGLE WebGL2 first-frame shader compile `2.96 s`): **cold `15066.1 ms`** (`outer = 15383.4 ms`), **warm `11065.7 ms`** (`outer = 11206.2 ms`; ~2x faster than `29.6 s / 21.9 s` at `b198480`).
  - `crucible400FullReadyColdMs`: **`8661.6 ms`**.
- **PG-02 Frame Pacing**: `simStepCpuP99Ms = 0.20 ms` (`<= 20 ms`), `max = 0.50 ms`, `gcSpikes = 0`, `heapDelta = 0.00 MB`; ANGLE `rafWall@1280x720` `p50 / p95 / p99 = 44.1 / 59.5 / 61.2 ms` (`nativeGpuP99Cap = 20 ms` auto-enforced when `!isTranslatedOrSoftwareGl`; verify native hardware GPU `rafWallP99Ms <= 20 ms` during human playtest).
- **PG-03 Input Latency (N=6 staggered rAF+0/3/6/9/12ms real keys, no immediate-render hook on KeyA/KeyD)**: `meanAckAtSimUpdateTick = 0.20 ms` (`<= 16.7 ms`), `measuredPhotonRaf mean / p50 / p95 = 81.7 / 66.5 / 125.3 ms` (`isTranslatedOrSoftwareGl = true`; native GPU `<= 33.4 ms` auto-enforced when `!isTranslatedOrSoftwareGl`), `meanDomToSimTickWall = 69.9 ms`.
- **PG-04..PG-10**: `lock@10 = 37.00 deg`, `lock@70 = 4.01 deg`, `ipdr = 0.2343`, `hardSnags = 0.000/10km`, `scrapeRetention = 95.1%`, `stopRatios = 1.521x / 1.796x`, `|avhSyncDeltaMs| = 18.67 ms`, `deadTimeRatio = 0.005`, `mdpm = 3.00`, `KeyR recoveryMs = 18.90 ms`, `crucibleDraws = 349/380`, `careerDraws max/min = 346/182`, `careerMats = 93/95`, `rttDraws = 7/8 (darkPct = 0%)`, `S7 CSM shadow deltaLuma = +19.65 (39.24 vs 58.89)`, `S6 vs S8 mirror diff = 62.94/255 (S6=8d dark=0%, S8=8d dark=0%)`.

---

## Final Milestone 12 Release Gate Sign-Off Checklist

- `[ ]` **89/89 Locked Pure-TS SHA-256 Manifest**: `src/courier/m1..m12/*.ts` verified intact (`909 + 92 = 1001` unit tests PASS).
- `[ ]` **Fleet & Brand Isolation**: `HEAVY_COE_RIG_COUNT === 0`; `0` real-world corporate trademarks; `0` external CDN calls.
- `[ ]` **`+0m` Material & Render Budget (`PG-10`)**: `0` runtime material allocations (`activeMaterialCount <= 95`, `activeDrawCalls <= 380`, `rttDrawCalls <= 8`, `rttDarkPct === 0`, PBR visual audit `>= 8.29 / 10`).
- `[ ]` **Automated Playwright Probe (`PG-01..PG-10`)**: `node scripts/verify-playability-pg.mjs` exited `0` and generated all 8 `2560x1440` `.jpg` stills in `docs/screenshots/`.
- `[ ]` **All 4 Human Playtest Probes (`Probes 1–4`)**: Marked **PASS** above.

**Final Decision**: `[ ] APPROVED FOR v2.2.0-dev M12 COMMIT & TAG`   `[ ] BLOCKED (Attach Remediation Ticket)`

**Reviewer Signature**: `___________________________`   **Timestamp (UTC+8)**: `___________________________`
