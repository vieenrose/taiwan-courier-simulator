import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { NullEngine, Scene, SceneLoader } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";

import {
  TRAILER_VARIANT_LIST,
  TRAILER_VARIANT_SPECS,
  trailerVariantForCargo,
} from "../src/truck/trailerVariants";
import {
  AUDIO_SAMPLE_MANIFEST,
  ENGINE_LOOP_RPMS,
  computeEngineRpmCrossfade,
  computeAmbienceMix,
} from "../src/audio/audioEngine";
import {
  DRIVE_CAMERA_CYCLE,
  ETS2_CAMERA_BY_DIGIT,
  LEANOUT_LOCAL_OFFSET,
  DEFAULT_CAB_SEAT,
  clampCabSeatConfig,
} from "../src/engine/cameraRig";
import {
  MIRROR_UV_U_SCALE,
  nextHudMirrorMode,
  getMirrorConfigForQuality,
} from "../src/truck/mirrorSystem";
import { sanitizeProfile, DEFAULT_KEYBINDS } from "../src/profile";

const ROOT = resolve(import.meta.dirname, "..");

const HERO_GLB_FILES = [
  "public/models/coe-tractor.glb",
  "public/models/coe-cab-interior.glb",
  "public/models/trailer-reefer.glb",
  "public/models/trailer-container.glb",
  "public/models/trailer-flatbed.glb",
  "public/models/trailer-tipper.glb",
] as const;

describe("Phase 3: Hero Automotive GLBs & 4-Trailer Variant Mapping", () => {
  it("commits all 6 binary glTF 2.0 hero .glb assets with valid header, length & Babylon loader compatibility", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      for (const rel of HERO_GLB_FILES) {
        const full = resolve(ROOT, rel);
        assert.equal(existsSync(full), true, `Missing hero GLB: ${rel}`);
        const st = statSync(full);
        assert.ok(st.size > 10_000, `${rel} unexpectedly small: ${st.size} bytes`);

        const buf = readFileSync(full);
        assert.equal(buf.toString("ascii", 0, 4), "glTF", `${rel} bad glTF magic`);
        assert.equal(buf.readUInt32LE(4), 2, `${rel} must be glTF version 2`);
        assert.equal(buf.readUInt32LE(8), buf.length, `${rel} declared GLB length mismatch`);

        // Verify real Babylon glTF 2.0 loader parses cleanly with non-zero vertex-bearing meshes
        const b64 = "data:model/gltf-binary;base64," + buf.toString("base64");
        const container = await SceneLoader.LoadAssetContainerAsync("", b64, scene, undefined, ".glb");
        const geoMeshes = container.meshes.filter((m) => m.getTotalVertices() > 0);
        assert.ok(geoMeshes.length >= 4 && geoMeshes.length <= 16, `${rel} unexpected primitive count: ${geoMeshes.length}`);
        container.dispose();
      }
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it("maps every East Taiwan job cargo cleanly onto all 4 trailer GLB variants", () => {
    const allJobCargos: [string, string][] = [
      ["冷凍漁獲", "Frozen seafood catch"],
      ["水泥", "Cement"],
      ["砂石建材", "Sand, gravel & building materials"],
      ["稻米", "Rice"],
      ["冷鏈民生箱貨", "Cold-chain grocery boxes"],
      ["紙箱家電", "Boxed goods & appliances"],
      ["當季水果", "Seasonal fruit"],
      ["高山茶葉", "High-mountain tea"],
      ["咖啡豆", "Coffee beans"],
      ["花卉", "Flowers"],
      ["鋼材與機械設備", "Steel & heavy machinery"],
    ];

    const seen = new Set<string>();
    for (const [zh, en] of allJobCargos) {
      const v = trailerVariantForCargo(zh, en);
      assert.ok(TRAILER_VARIANT_LIST.includes(v), `Invalid variant ${v} for ${zh}`);
      assert.ok(existsSync(resolve(ROOT, "public", TRAILER_VARIANT_SPECS[v].glbPath)), `Missing GLB for ${v}`);
      seen.add(v);
    }
    assert.equal(seen.size, 4, `Expected all 4 trailer variants covered, got: ${[...seen].join(", ")}`);
    assert.equal(trailerVariantForCargo("冷凍漁獲"), "reefer");
    assert.equal(trailerVariantForCargo("紙箱家電"), "container");
    assert.equal(trailerVariantForCargo("鋼材與機械設備"), "flatbed");
    assert.equal(trailerVariantForCargo("水泥"), "tipper");
  });
});

describe("Phase 3: Multi-Layer Diesel Audio Bank & Ambience Mix", () => {
  it("commits all 12 PCM RIFF/WAVE audio bank assets under public/audio/ within compact size budget", () => {
    let totalBytes = 0;
    for (const [key, rel] of Object.entries(AUDIO_SAMPLE_MANIFEST)) {
      const full = resolve(ROOT, "public", rel);
      assert.equal(existsSync(full), true, `Missing audio sample ${key}: ${rel}`);
      const buf = readFileSync(full);
      totalBytes += buf.length;
      assert.ok(buf.length > 4096, `Audio sample ${rel} too small (${buf.length} B)`);
      assert.equal(buf.toString("ascii", 0, 4), "RIFF", `${rel} missing RIFF header`);
      assert.equal(buf.toString("ascii", 8, 12), "WAVE", `${rel} missing WAVE header`);
      assert.equal(buf.readUInt16LE(20), 1, `${rel} must be PCM format 1`);
      assert.equal(buf.readUInt16LE(34), 16, `${rel} must be 16-bit PCM`);
    }
    assert.ok(totalBytes < 4 * 1024 * 1024, `Audio bank exceeds 4 MB budget: ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
  });

  it("smoothly crossfades idle/low/mid/high RPM bands with weights summing strictly to 1.0 across 625–2200 RPM", () => {
    for (let rpm = 600; rpm <= 2250; rpm += 25) {
      const xf = computeEngineRpmCrossfade(rpm);
      const sum = xf.weights.idle + xf.weights.low + xf.weights.mid + xf.weights.high;
      assert.ok(Math.abs(sum - 1.0) < 1e-6, `Crossfade sum=${sum} at ${rpm} RPM`);
      assert.ok(xf.weights.idle >= 0 && xf.weights.low >= 0 && xf.weights.mid >= 0 && xf.weights.high >= 0);
      assert.ok(xf.rates.idle > 0.5 && xf.rates.high < 1.6);
    }
    assert.equal(computeEngineRpmCrossfade(ENGINE_LOOP_RPMS.idle).weights.idle, 1);
    assert.equal(computeEngineRpmCrossfade(ENGINE_LOOP_RPMS.low).weights.low, 1);
    assert.equal(computeEngineRpmCrossfade(ENGINE_LOOP_RPMS.mid).weights.mid, 1);
    assert.equal(computeEngineRpmCrossfade(ENGINE_LOOP_RPMS.high).weights.high, 1);
  });

  it("computes road, 玉長隧道 tunnel acoustic resonance & 台11線 ocean surf ambience weights accurately", () => {
    const stoppedCoast = computeAmbienceMix({ speedMps: 0, inTunnel: false, coastalProximity: 0.9 });
    assert.equal(stoppedCoast.roadGain, 0);
    assert.equal(stoppedCoast.tunnelGain, 0);
    assert.ok(stoppedCoast.oceanGain > 0.15, "Coastal stop should hear Pacific surf");

    const fastHighway = computeAmbienceMix({ speedMps: 22, inTunnel: false, coastalProximity: 0 });
    assert.ok(fastHighway.roadGain > 0.18, "80 km/h highway should produce tire/asphalt hum");
    assert.equal(fastHighway.oceanGain, 0);

    const tunnel = computeAmbienceMix({ speedMps: 18, inTunnel: true, coastalProximity: 0.8 });
    assert.ok(tunnel.tunnelGain > 0.4, "Inside 玉長隧道 must boost tunnel acoustic rumble");
    assert.ok(tunnel.tunnelEchoGain > 0.2, "Inside 玉長隧道 must enable echo send");
    assert.equal(tunnel.oceanGain, 0, "Inside enclosed tunnel must silence ocean surf");
    assert.ok(tunnel.engineLowpassHz < fastHighway.engineLowpassHz, "Tunnel deepens engine lowpass cutoff");
  });
});

describe("Phase 3: ETS2 Camera Suite (1-6), Seat/FOV Clamping & RTT Mirrors", () => {
  it("maps ETS2 keys 1-6, preserves C cycle prefix, positions Lean-Out strictly outside left (-X) window & clamps Seat XYZ/FOV", () => {
    assert.equal(ETS2_CAMERA_BY_DIGIT.Digit1, "cab");
    assert.equal(ETS2_CAMERA_BY_DIGIT.Digit2, "chase");
    assert.equal(ETS2_CAMERA_BY_DIGIT.Digit3, "parking");
    assert.equal(ETS2_CAMERA_BY_DIGIT.Digit4, "roof");
    assert.equal(ETS2_CAMERA_BY_DIGIT.Digit5, "hood");
    assert.equal(ETS2_CAMERA_BY_DIGIT.Digit6, "leanout");

    // Preserve Phase 0-2 C-cycle prefix (chase -> cab -> hood -> parking)
    assert.deepEqual(DRIVE_CAMERA_CYCLE.slice(0, 4), ["chase", "cab", "hood", "parking"]);
    assert.ok(DRIVE_CAMERA_CYCLE.includes("roof") && DRIVE_CAMERA_CYCLE.includes("leanout"));

    // Lean-Out reverse camera must be strictly outside left LHD window (-X < -1.3m)
    assert.ok(LEANOUT_LOCAL_OFFSET.x < -1.35, `Lean-Out x=${LEANOUT_LOCAL_OFFSET.x} must clear left cab wall`);

    // Seat XYZ & FOV clamping
    const hi = clampCabSeatConfig({ seatX: 5, seatY: 9, seatZ: 3, fovDeg: 140 });
    assert.deepEqual(hi, { seatX: 0.15, seatY: 0.15, seatZ: 0.20, fovDeg: 85 });
    const lo = clampCabSeatConfig({ seatX: -5, seatY: -9, seatZ: -3, fovDeg: 10 });
    assert.deepEqual(lo, { seatX: -0.15, seatY: -0.15, seatZ: -0.20, fovDeg: 50 });
    assert.deepEqual(clampCabSeatConfig(null), DEFAULT_CAB_SEAT);

    // Profile sanitization persists & clamps Phase-3 cab seat & keybinds cleanly
    const prof = sanitizeProfile({ settings: { cabSeatX: 0.1, cabFovDeg: 74 } });
    assert.equal(prof.settings.cabSeatX, 0.1);
    assert.equal(prof.settings.cabFovDeg, 74);
    assert.equal(prof.keybinds.wipers, DEFAULT_KEYBINDS.wipers);
    assert.equal(prof.keybinds.hudMirrors, DEFAULT_KEYBINDS.hudMirrors);
    assert.equal(prof.keybinds.seatAdjust, DEFAULT_KEYBINDS.seatAdjust);
  });

  it("cycles F2 HUD mirrors (off -> both -> right -> off), flips mirror UVs horizontally & enforces staggered RTT budget", () => {
    assert.equal(nextHudMirrorMode("off"), "both");
    assert.equal(nextHudMirrorMode("both"), "right");
    assert.equal(nextHudMirrorMode("right"), "off");
    assert.equal(MIRROR_UV_U_SCALE, -1, "Mirror textures must flip horizontally (uScale = -1)");

    const high = getMirrorConfigForQuality("high");
    const med = getMirrorConfigForQuality("medium");
    const low = getMirrorConfigForQuality("low");

    assert.equal(high.enabled3D, true);
    assert.equal(high.maxMirrorsPerFrame, 1);
    assert.equal(high.mainWidth, 256);
    assert.equal(high.mainHeight, 512);
    assert.equal(high.wideSize, 192);

    assert.equal(med.enabled3D, true);
    assert.equal(med.maxMirrorsPerFrame, 1);

    assert.equal(low.enabled3D, false, "Low preset disables 3D RTT by default until F2 toggled");
    assert.equal(low.mainWidth, 128);
    assert.equal(low.mainHeight, 256);
  });
});
