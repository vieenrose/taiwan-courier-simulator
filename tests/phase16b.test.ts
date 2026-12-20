import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { getDtmRaster } from "../src/geo/dtmAsset";
import { sampleDtm } from "../src/geo/dtmSampler";
import { buildDtmMipPyramid, sampleDtmFootprintMeters } from "../src/geo/dtmMipPyramid";
import {
  projectAnamorphicElevation, enforceGameGridSlopeLimit,
  ANAMORPHIC_H_KNEE_M,
} from "../src/geo/anamorphicRelief";
import { solvePaddyTerraces } from "../src/world/paddyTerraceSolver";
import { YULI_TUNNEL_WEST_PORTAL } from "../src/geo/phase16Specs";
import { getGameGisRegistration } from "../src/geo/gisRegistration";
import { getEastTaiwanMap } from "../src/world/eastTaiwanMap";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const sha256File = (rel: string) => createHash("sha256").update(readFileSync(resolve(ROOT, rel))).digest("hex");

describe("Phase 16 WP16.1b: Gemini package byte-identical contracts", () => {
  it("ships the 3 delivered modules byte-identical (sha256)", () => {
    assert.equal(sha256File("src/geo/dtmMipPyramid.ts"), "b400439e0f943685abd15316ac51f0b2e0d33d065e502fa8d273c93a7c8002f6");
    assert.equal(sha256File("src/geo/anamorphicRelief.ts"), "8f770a37417622c571430145f1a775ceb5dda003b77a5b74356ce886affb2eb0");
    assert.equal(sha256File("src/world/paddyTerraceSolver.ts"), "69dc5cf839212581c41036da9ff447604dfb55c418d202f2859583a6df9cb75e");
  });

  it("dtmSampler raw 1:1 GIS query semantics are untouched (Yuli west portal 403.29 m)", () => {
    const r = getDtmRaster();
    const s = sampleDtm(r, YULI_TUNNEL_WEST_PORTAL.x, YULI_TUNNEL_WEST_PORTAL.z);
    assert.equal(s.isSea, false);
    assert.ok(Math.abs(s.height - 403.29) < 0.02, `raw=${s.height}`);
  });

  it("builds 7-level DTM mip pyramid and footprint prefilter (L0 3000x6000 -> L6 47x94)", () => {
    const r = getDtmRaster();
    const pyr = buildDtmMipPyramid(r.data, r.width, r.height);
    assert.equal(pyr.levels.length, 7);
    assert.deepEqual([pyr.levels[0].width, pyr.levels[0].height], [3000, 6000]);
    assert.deepEqual([pyr.levels[6].width, pyr.levels[6].height], [47, 94]);
    const fine = sampleDtmFootprintMeters(pyr, -20221.7, -50760.5, 20);
    const coarse = sampleDtmFootprintMeters(pyr, -20221.7, -50760.5, 640);
    assert.ok(Number.isFinite(fine.heightM) && Number.isFinite(coarse.heightM));
    assert.ok(fine.landFraction > 0 && coarse.landFraction > 0);
    // Sea cells stay -20 m and landFraction 0.
    const sea = sampleDtmFootprintMeters(pyr, 29990, 0, 80);
    assert.equal(sea.heightM, -20);
    assert.equal(sea.landFraction, 0);
  });

  it("anamorphic projection: sea ramp, exact corridor floor, bounded relief asymptote", () => {
    const sea = projectAnamorphicElevation({ rawFilteredHeightM: 10, corridorBaseHeightM: 20, jacobianX: 2.2, jacobianZ: 2.2, seaSignedDistM: -20 });
    assert.ok(sea <= -0.35 && sea >= -20);
    const floor = projectAnamorphicElevation({ rawFilteredHeightM: 140, corridorBaseHeightM: 200, jacobianX: 2.2, jacobianZ: 3.1, seaSignedDistM: 50 });
    assert.equal(floor, 140);
    const high = projectAnamorphicElevation({ rawFilteredHeightM: 3500, corridorBaseHeightM: 200, jacobianX: 4.5, jacobianZ: 4.5, seaSignedDistM: 500 });
    assert.ok(high > 200 && high < 200 + ANAMORPHIC_H_KNEE_M + 1e-6, `high=${high}`);
  });

  it("enforceGameGridSlopeLimit clamps free cells to maxSlopeTan while preserving locked heights", () => {
    const grid = new Float32Array(4 * 4);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) grid[r * 4 + c] = 100 - c * 30;
    const locked = new Uint8Array(16); locked[0] = 1;
    enforceGameGridSlopeLimit(grid, 4, 4, 20, locked, 0.72);
    assert.equal(grid[0], 100);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      if (c < 3) assert.ok(Math.abs(grid[r * 4 + c] - grid[r * 4 + c + 1]) / 20 <= 0.72 + 1e-5);
      if (r < 3) assert.ok(Math.abs(grid[r * 4 + c] - grid[(r + 1) * 4 + c]) / 20 <= 0.72 + 1e-5);
    }
  });

  it("solvePaddyTerraces subdivides sloped parcels with 0.08-0.48 m skirts/depths", () => {
    const cx = -1978, cz = -2360;
    const res = solvePaddyTerraces(
      [{ id: "p0", centerX: cx, centerZ: cz, sizeX: 70, sizeZ: 45 }],
      (x) => 210 + (x - cx) * 0.32,
      { maxSkirtM: 0.45, maxSubParcelSpanM: 32, blendRadiusM: 10, targetWaterDepthM: 0.14 },
    );
    assert.ok(res.subParcels.length > 1);
    assert.equal(res.rasterBenchStamps.length, res.subParcels.length);
    for (const sp of res.subParcels) {
      const skirt = sp.waterY - sp.groundY;
      assert.ok(skirt >= 0.08 - 1e-6 && skirt <= 0.48 + 1e-6, `${sp.id} skirt=${skirt}`);
    }
  });

  it("game registration routes terrain through pyramid + anamorphic projection with Jacobian caps", () => {
    const map = getEastTaiwanMap();
    const gis = getGameGisRegistration(map);
    assert.equal(gis.pyramid.levels.length, 7);
    assert.equal(gis.lateralJacobianCap, 4.5);
    let maxJx = 0;
    for (let z = -6600; z <= 6600; z += 600) {
      for (let x = -6400; x <= 7200; x += 800) {
        const j = gis.localJacobian(x, z, 4);
        maxJx = Math.max(maxJx, j.jx);
      }
    }
    const valleyJx = gis.localJacobian(-1978, -2360, 4).jx;
    assert.ok(maxJx <= 4.5 + 1e-6, `maxJx=${maxJx}`);
    assert.ok(valleyJx > 0 && valleyJx <= 2.2 + 1e-6, `valleyJx=${valleyJx}`);
    const p = gis.sampleProjectedTerrain(-1978, -2360, 80);
    assert.ok(Number.isFinite(p.height) && Number.isFinite(p.landFraction));
    assert.equal(gis.sampleDtmRaw ? typeof gis.sampleDtmRaw : "absent", "absent");
  });
});
