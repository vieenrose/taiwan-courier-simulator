import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { computeSkyAtmosphere, SUN_POS } from "../src/sky";
import { VehiclePhysics } from "../src/physics/vehiclePhysics";

const ROOT = join(import.meta.dirname, "..");

describe("Phase 5: 24h sky atmosphere", () => {
  it("default daytime sun is high enough (>= 30 deg) for shadows to land on the road", () => {
    const elevDeg = (Math.asin(SUN_POS.y) * 180) / Math.PI;
    assert.ok(elevDeg >= 30 && elevDeg <= 45, `sun elevation ${elevDeg.toFixed(1)}deg`);
  });

  it("is bright at midday, dark at midnight, and wraps over 24h", () => {
    const noon = computeSkyAtmosphere(12);
    const night = computeSkyAtmosphere(0);
    assert.ok(noon.dayFactor > 0.9, `noon dayFactor ${noon.dayFactor}`);
    assert.ok(night.dayFactor < 0.05, `midnight dayFactor ${night.dayFactor}`);
    assert.ok(noon.sunElevationDeg > 45);
    assert.ok(night.sunElevationDeg < 0);
    assert.ok(noon.skyTint.r > night.skyTint.r * 10, "night sky tint must be far darker");
    const wrap = computeSkyAtmosphere(24 + 12);
    assert.ok(Math.abs(wrap.dayFactor - noon.dayFactor) < 1e-6);
  });

  it("twilight peaks near dusk and rain greys/darkens the sky", () => {
    assert.ok(computeSkyAtmosphere(18).twilightFactor > computeSkyAtmosphere(12).twilightFactor);
    const dry = computeSkyAtmosphere(10.25, 0);
    const wet = computeSkyAtmosphere(10.25, 1);
    const lum = (c: { r: number; g: number; b: number }) => c.r + c.g + c.b;
    assert.ok(lum(wet.skyTint) < lum(dry.skyTint), "rain must darken sky tint");
  });
});

describe("Phase 5: committed IBL + LUT assets", () => {
  it("ships a Babylon RGBD .env environment", () => {
    const p = join(ROOT, "public/env/taiwan-coast.env");
    const buf = readFileSync(p);
    assert.ok(statSync(p).size > 20_000, ".env too small");
    // Babylon .env magic header: 0x86 'H' 0x87 'D' 0x89 'R' ...
    assert.deepEqual([...buf.subarray(0, 4)], [0x86, 0x16, 0x87, 0x96]);
  });

  it("ships a 17^3 .3dl colour-grading LUT", () => {
    const txt = readFileSync(join(ROOT, "public/env/taiwan-subtropical.3dl"), "utf8");
    const rows = txt.trim().split(/\r?\n/).filter((l) => /^\d+\s+\d+\s+\d+$/.test(l.trim()));
    assert.ok(rows.length >= 17 ** 3, `expected >= ${17 ** 3} LUT rows, got ${rows.length}`);
  });
});

describe("Phase 5: wet-road grip", () => {
  it("clamps wet grip factor into [0.55, 1]", () => {
    const p = new VehiclePhysics();
    assert.equal(p.getWetGripFactor(), 1);
    p.setWetGripFactor(0.82);
    assert.equal(p.getWetGripFactor(), 0.82);
    p.setWetGripFactor(0.1);
    assert.equal(p.getWetGripFactor(), 0.55);
    p.setWetGripFactor(Number.NaN);
    assert.equal(p.getWetGripFactor(), 1);
  });
});
