// Phase 16 WP16.1b verification harness:
//  - byte-identical Gemini package hashes + source contracts (pyramid footprint -> anamorphic -> slope)
//  - terrain projection geometry gates (corridor p99/max, far shell max, elevation caps, Jacobian cap)
//  - paddy solver 226 parcels / perimeter skirts 0.08-0.48 m; Yuli rest-stop pad skirt <=0.15 m
//  - unified post-warmup budgets (updated WP16.2 follow-up): dry poses <=225 draws / <=69 mats; wet canary <=250 draws / <=69 mats (+2 shared prism mats, merged prism meshes)
//  - pixel gates on 2560x1440 JPEG stills (skyline, snow ROI, coast sky/shore, Yuli HUD via telemetry)
// Usage: node scripts/capture-phase16.mjs && node scripts/verify-phase16b.mjs
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const CAPTURE_JSON = "/tmp/tts-p16b-capture.json";
const results = [];
let failures = 0;
function check(name, cond, detail = "") {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
}
const sha256 = (rel) => createHash("sha256").update(readFileSync(resolve(ROOT, rel))).digest("hex");

// A. Package byte-identical contracts
const hashes = [
  ["src/geo/dtmSampler.ts", "ee60f2eb052172c4eb59836c5abc7bc4cd6a1f92c0c72c5c84c79be81562922e"],
  ["src/geo/dtmMipPyramid.ts", "b400439e0f943685abd15316ac51f0b2e0d33d065e502fa8d273c93a7c8002f6"],
  ["src/geo/anamorphicRelief.ts", "8f770a37417622c571430145f1a775ceb5dda003b77a5b74356ce886affb2eb0"],
  ["src/world/paddyTerraceSolver.ts", "69dc5cf839212581c41036da9ff447604dfb55c418d202f2859583a6df9cb75e"],
];
for (const [rel, exp] of hashes) {
  const got = sha256(rel);
  check(`Gemini module byte-identical: ${rel}`, got === exp, got.slice(0, 16));
}

const gisSrc = readFileSync(resolve(ROOT, "src/geo/gisRegistration.ts"), "utf8");
const tfSrc = readFileSync(resolve(ROOT, "src/world/terrainField.ts"), "utf8");
const tsSrc = readFileSync(resolve(ROOT, "src/world/terrainSystem.ts"), "utf8");
const oceanSrc = readFileSync(resolve(ROOT, "src/world/oceanSystem.ts"), "utf8");
const pluginSrc = readFileSync(resolve(ROOT, "src/world/paddyWaterPlugin.ts"), "utf8");
const chunkSrc = readFileSync(resolve(ROOT, "src/world/chunkStreamer.ts"), "utf8");
check("Terrain sampling routed through buildDtmMipPyramid + sampleDtmFootprintMeters + projectAnamorphicElevation",
  /buildDtmMipPyramid/.test(gisSrc) && /sampleDtmFootprintMeters/.test(gisSrc) &&
  /projectAnamorphicElevation/.test(gisSrc) && /LATERAL_JACOBIAN_CAP\s*=\s*4\.5/.test(gisSrc) &&
  /const pyramid = buildDtmMipPyramid/.test(gisSrc));
check("Corridor/far slope enforcement calls enforceGameGridSlopeLimit (0.72 corridor, 0.58 far) and paddy solvePaddyTerraces",
  /enforceGameGridSlopeLimit\([^;]*0\.72/.test(tfSrc) && /enforceGameGridSlopeLimit\([^;]*0\.58/.test(tfSrc) &&
  /solvePaddyTerraces/.test(tfSrc));
check("Paddy solver caller: maxSubParcelSpanM 72, flood slope<=0.045, raster lockedMask + waterY clearance",
  /maxSubParcelSpanM:\s*PADDY_RASTER_CONTRACT\.maxSubParcelSpanM/.test(tfSrc) &&
  /maxSubParcelSpanM:\s*72/.test(tfSrc) &&
  /maxCrossLeafSlopeTan:\s*0\.045/.test(tfSrc) &&
  /waterClearanceM:\s*0\.10/.test(tfSrc) &&
  /finalizePaddyRaster/.test(tfSrc) && /lockedMask\[i\] = 1/.test(tfSrc));
check("Splat shader: 3-octave canopy (16/48/140 m, +/-22%, lum<=0.12), no sin(y), slope>38 rock, shoreline basalt 0..1.8 m / 22 m",
  !/sin\(\s*vPositionW\.y|cos\(\s*vPositionW\.y/.test(tsSrc) &&
  /deepJungle/.test(tsSrc) && /maxCanopyLum\s*=\s*mix\(0\.115,\s*0\.12/.test(tsSrc) && /38\.0/.test(tsSrc) &&
  /shoreBand/.test(tsSrc) && /basalt/.test(tsSrc) &&
  /ttsCanopyOctaves/.test(tsSrc) && /1\.0 \/ 16\.0/.test(tsSrc) && /1\.0 \/ 48\.0/.test(tsSrc) &&
  /1\.0 \/ 140\.0/.test(tsSrc) && /foliageCool/.test(tsSrc) && /foliageWarm/.test(tsSrc) &&
  /0\.78,\s*1\.22/.test(tsSrc) && /ambientFloor/.test(tsSrc) && /lowCoastalScrub/.test(tsSrc) &&
  /1\.38 \+ 0\.20 \* shoreNoise,\s*1\.8, yH/.test(tsSrc));
check("Shoreline splat zone source: shoreDist<=22 m, 0..1.8 m wet basalt, 2D noise transition",
  /shoreDist >= -3\.0 && shoreDist <= 22\.0/.test(tfSrc) &&
  /shoreNoise/.test(tfSrc) && /shoreNoise2/.test(tfSrc) &&
  /smoothstep\(15\.5 \+ 4\.0 \* shoreNoise2, 22\.0, shoreDist\)/.test(tfSrc));
check("Paddy row moire mip-fade 70..140 m in splat shader and water plugin",
  /paddyDistFade\s*=\s*smoothstep\(70\.0, 140\.0/.test(tsSrc) &&
  /paddyFar\s*=\s*smoothstep\(70\.0, 140\.0/.test(pluginSrc));
check("Ocean: two cross-angled wave octaves (d29 + dM23), normal strength >=35% @1km, feathered shallow tint/foam 0..4.5 m",
  /d29/.test(oceanSrc) && /dM23/.test(oceanSrc) && /nDistAtten = max\(1\.0 \/ \(1\.0 \+ dist \*/.test(oceanSrc) &&
  /OCEAN_NORMAL_ATTEN_K\s*=\s*0\.0016/.test(oceanSrc) && /OCEAN_NORMAL_STRENGTH_AT_1KM/.test(oceanSrc) &&
  /nearShoreT/.test(oceanSrc) && /tintNoise/.test(oceanSrc) && /foamNoise/.test(oceanSrc) &&
  /smoothstep\(-0\.15, 1\.25, tintDepth\)/.test(oceanSrc) &&
  Number((1 / (1 + 1000 * 0.0016)).toFixed(4)) >= 0.35);
check("Paddy integration: terrace solver + water plugin + sloped olive-earth bunds + merged ditches",
  /getPaddyTerraceData/.test(chunkSrc) && /ChishangPaddyWaterPlugin/.test(chunkSrc) &&
  /chishangTerraceBunds/.test(chunkSrc) && /chishangTerraceDitches/.test(chunkSrc));
const diffSampler = spawnSync("git", ["diff", "--", "src/geo/dtmSampler.ts"], { cwd: ROOT, encoding: "utf8" });
check("src/geo/dtmSampler.ts semantics untouched (git diff empty)", diffSampler.status === 0 && diffSampler.stdout.trim() === "", diffSampler.stdout.trim().slice(0, 80));
const diffReadme = spawnSync("git", ["diff", "--", "README.md"], { cwd: ROOT, encoding: "utf8" });
check("README.md untouched", diffReadme.status === 0 && diffReadme.stdout.trim() === "", diffReadme.stdout.trim().slice(0, 80));

// B. Capture telemetry / geometry / budgets
if (!existsSync(CAPTURE_JSON)) {
  console.error(`missing ${CAPTURE_JSON}; run: node scripts/capture-phase16.mjs`);
  process.exit(1);
}
const cap = JSON.parse(readFileSync(CAPTURE_JSON, "utf8"));
check("Capture: zero pageErrors and zero HTTP 404s",
  Array.isArray(cap.pageErrors) && cap.pageErrors.length === 0 && Array.isArray(cap.http404s) && cap.http404s.length === 0,
  `pageErrors=${cap.pageErrors?.length} http404s=${cap.http404s?.length}`);
const byLabel = new Map((cap.budgets || []).map((b) => [b.label, b]));
// WP16.2 follow-up budget contract (was 205 dry / 66 mats): dry <=225 draws / <=69 mats,
// wet canary <=250 draws / <=69 mats; +2 shared materials allowed for prism/portal forest.
const poseCaps = [
  ["p16.1b-ta11-coast", 225, "dry"],
  ["p16.1b-chishang-valley", 225, "dry"],
  ["p16.1b-yuli-corridor", 225, "dry"],
  ["p14-wet-highway-spray", 250, "wet"],
];
for (const [label, maxD, kind] of poseCaps) {
  const b = byLabel.get(label);
  check(`Budget ${label} <=${maxD} draws / <=69 mats (${kind}, unified post-warmup counter)`,
    !!b && b.draws <= maxD && b.mats <= 69 && b.hook === "post-warmup-render-frame" && Number.isFinite(b.frame),
    b ? `draws=${b.draws} mats=${b.mats} frame=${b.frame}` : "missing pose");
}
const first = (cap.budgets || []).find((b) => b.phase16b);
check("Capture contains WP16.1b terrain telemetry", !!first, first ? "present" : "missing");
if (first) {
  const tg = first.terrain, tiers = first.tiers, p = first.phase16b;
  const corr = p.corridor, far = p.far, pad = p.paddy, yp = p.yuliPad, jac = p.lateralJacobian;
  check("DTM pyramid built once (7 levels, 3000x6000 -> 47x94) with footprint telemetry",
    tg.pyramidLevels === 7 && tg.pyramidL0Dims === "3000x6000" && tg.pyramidL6Dims === "47x94" &&
    tg.pyramidBuildMs > 0 && /Jacobian/.test(tg.footprintMode) && corr.buildMs > 0,
    `levels=${tg.pyramidLevels} ${tg.pyramidL0Dims}->${tg.pyramidL6Dims} buildMs=${tg.pyramidBuildMs}`);
  check("Geometry gate: corridor free-terrain p99<=0.72, max<=1.15; elevation caps maxY<=960 / Coastal<=540 / Central<=920",
    corr.cols === 681 && corr.rows === 673 && corr.cellM === 20 &&
    corr.freeP99 <= 0.72 && corr.freeMax <= 1.15 && corr.maxY <= 960 && corr.coastalMaxY <= 540 && corr.centralMaxY <= 920,
    `p99=${corr.freeP99} freeMax=${corr.freeMax} allMax=${corr.allMax} maxY=${corr.maxY} coastal=${corr.coastalMaxY} central=${corr.centralMaxY}`);
  check("Far horizon shell: X[-22000,22000] Z[-14000,26000], 148x135 @ ~300 m, max slope<=0.58, 1 merged mesh/shared material, elevation caps",
    tiers.far.cols === 148 && tiers.far.rows === 135 && tiers.far.vertexCount === 19980 && tiers.far.triangleCount === 35301 &&
    tiers.far.key === "distantTerrain_0_0" && tiers.tierMeshCount === 14 &&
    far.xMin === -22000 && far.xMax === 22000 && far.zMin === -14000 && far.zMax === 26000 &&
    far.cellMX >= 240 && far.cellMX <= 320 && far.cellMZ >= 240 && far.cellMZ <= 320 &&
    far.freeMax <= 0.58 && far.allMax <= 0.58 && far.maxY <= 960 && far.coastalMaxY <= 540 && far.centralMaxY <= 920,
    `far ${far.cols}x${far.rows} cell=${far.cellMX}x${far.cellMZ} max=${far.allMax} maxY=${far.maxY} coastal=${far.coastalMaxY} central=${far.centralMaxY} tris=${tiers.far.triangleCount}`);
  check("Lateral Jacobian caps: mountain/coast <=4.5, valley <=2.2",
    jac.cap === 4.5 && jac.maxJx <= 4.5001 && jac.valleyMinJx > 0 && jac.valleyMaxJx <= 2.2001,
    `maxJx=${jac.maxJx} valley=${jac.valleyMinJx}..${jac.valleyMaxJx}`);
  check("Paddy solver/raster: parentParcels=226, 400<=floodedSubParcels<=6000, total subParcels<=6000, solver skirt 0.08-0.48",
    pad.parentCells === 226 && pad.parentParcels === 226 &&
    pad.floodedSubParcels >= 400 && pad.floodedSubParcels <= 6000 &&
    pad.subParcels >= 226 && pad.subParcels <= 6000 &&
    pad.minSkirtM >= 0.08 - 1e-6 && pad.maxSkirtM <= 0.48 + 1e-6 && pad.violations === 0 &&
    pad.solverMinDepthM >= 0.08 - 1e-6 && pad.solverMaxDepthM <= 0.48 + 1e-6,
    `parents=${pad.parentCells} sub=${pad.subParcels} flooded=${pad.floodedSubParcels} skirt=${pad.minSkirtM}..${pad.maxSkirtM} viol=${pad.violations}`);
  check("Paddy rendered 20 m raster: 0 poke-through, max(terrain-water)<=-0.02 m, p99(water-perimeter)<=0.52 m",
    pad.rasterPokeThroughViolations === 0 && pad.rasterMaxTerrainMinusWaterM <= -0.02 &&
    pad.rasterWaterMinusPerimeterP99M <= 0.52 && pad.rasterInteriorSamples > 0 &&
    pad.rasterPerimeterSamples > 0 && pad.minFloodedSpanM >= 4.0,
    `interiorSamples=${pad.rasterInteriorSamples} maxTerrainMinusWater=${pad.rasterMaxTerrainMinusWaterM} pokes=${pad.rasterPokeThroughViolations} p99WaterMinusPerim=${pad.rasterWaterMinusPerimeterP99M} minSpan=${pad.minFloodedSpanM}`);
  check("Ocean normal strength at 1 km >= 35% (capture telemetry) with cross swell + feathered shallow tint",
    Number(first.ocean?.normalStrengthAt1km) >= 0.35 && first.ocean?.crossedSwell === true &&
    first.ocean?.foamBreakerTrains >= 4 && first.ocean?.shallowTintNoiseFeather === true,
    `normalStrengthAt1km=${first.ocean?.normalStrengthAt1km} crossed=${first.ocean?.crossedSwell} foamTrains=${first.ocean?.foamBreakerTrains}`);
  check("Yuli rest-stop pad flattened (skirt<=0.15 m, ground range 0)",
    yp.found === 1 && yp.maxSkirtM <= 0.15 && yp.groundRangeM <= 1e-3,
    `padTopY=${yp.padTopY} maxSkirt=${yp.maxSkirtM} groundRange=${yp.groundRangeM}`);
  for (const b of cap.budgets || []) {
    const z = b.avgSpeedZone;
    check(`HUD interval-speed reset on teleport (${b.label})`,
      z && z.active === false && z.avgKmh === 0 && b.avgRowVisible === false && /Avg-- km\/h/.test(b.avgRowText || ""),
      `active=${z?.active} avgKmh=${z?.avgKmh} rowVisible=${b.avgRowVisible}`);
  }
}

// C. Pixel gates on 2560x1440 JPEG stills
const pix = spawnSync(process.execPath, ["scripts/pixel-gates-phase16b.mjs"], { cwd: ROOT, encoding: "utf8" });
const pixOut = (pix.stdout || "") + (pix.stderr || "");
process.stdout.write(pixOut);
check("Pixel gates on 2560x1440 stills (horizon/snow/paddy luma/coast black+cyan+sky+shore/Yuli canopy)", pix.status === 0, `exit=${pix.status}`);

console.log(`\n==== Phase 16 WP16.1b verification: ${results.filter((r) => r.pass).length}/${results.length} checks passed; failures=${failures} ====`);
process.exit(failures ? 1 : 0);
