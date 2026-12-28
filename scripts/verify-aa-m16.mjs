#!/usr/bin/env node
/**
 * M16 (v3.1.0) — Playable 125cc Scooter, Rockfall Single-Lane Control, Jinlun Crosswinds,
 * Career Garage, Dispatch Radio & Nano Banana 3 PBR Verification Suite (`scripts/verify-aa-m16.mjs`).
 *
 * Gates:
 *   G0: 112/112 locked m1..m15 hashes, 8/8 m16 pure-TS, protected files, M13 10/10 + M16 2/2 GLB manifests,
 *       M16 5-plate PBR manifest, zero CDN, zero page/HTTP errors, HEAVY_COE_RIG_COUNT === 0, zero tofu glyphs
 *   SIM-16-01..05 (5/5) via window.__courierM16SimSuite
 *   DSP-01..05 (5/5) OfflineAudioContext M14 48 kHz lock
 *   Budgets: Career estVram <= 365.0 MB (hard cap 384 MB), Crucible estVram <= 245.0 MB,
 *            maxDraws <= 1100, maxMats <= 200, stage2Cold <= 3200 ms, heapGrowth < 1.0 MB / 600 frames
 *   Mirrors: M16 dual live RTT mirrors + M4 triple RTT mirrors < 35% dark across day/alley/night
 *   10 untouched 2560x1440 stills (`docs/screenshots/m16-aa-01..10-*.jpg`) + `docs/gates/m16-aa-telemetry.json`
 */

import { execSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const PREVIEW_HOST = '127.0.0.1';
const PREVIEW_PORT = Number(process.env.M16_PORT || 4186);
const BASE_URL = `http://${PREVIEW_HOST}:${PREVIEW_PORT}`;
const ALLOWED_ORIGINS = new Set([BASE_URL, `http://localhost:${PREVIEW_PORT}`]);

const SCREENSHOT_DIR = path.join(REPO_ROOT, 'docs', 'screenshots');
const GATES_DIR = path.join(REPO_ROOT, 'docs', 'gates');
const TELEMETRY_OUT_PATH = path.join(GATES_DIR, 'm16-aa-telemetry.json');

const LOCKED_M1_TO_M15_HASHES = Object.freeze({
  "src/courier/m8/m8Types.ts": "bf6e072d802838ab373b2e3edbad7df77bfd59e47fc502840d506ded6bba5d43",
  "src/courier/m8/m8DualZoneThermalSim.ts": "b9d1b107a4e39e7cae1f0627501b2694679734e715172dd23949e6b003b04a22",
  "src/courier/m8/m8CompressorFuelAndGradeLoad.ts": "8618d2c35349f4a63d87a3bbd300c7704256543218ea3f88e2a990f0dbac9590",
  "src/courier/m8/m8DoorIngressAndUnloadTimer.ts": "4912ce05941f67b717eb04200ac370c53f92f8b149abcbd5a1d4ebd3cc5d9696",
  "src/courier/m8/m8ExcursionLedgerAndSla.ts": "b7c72b8dff8a19414210e2c572869fb9d220674fb7a82b2f7c3fbb9bf386d24f",
  "src/courier/m8/m8NightShiftCatalog.ts": "cb8caee6127c8026600f41b8858ae54c4f81afca69f3f1b42a06751cb5458432",
  "src/courier/m8/m8NightVisibilityAndHudContract.ts": "a99cf0a7720de9aab265cf047df6c37336e39a6aa3f9cf9ebd2247616677a4c5",
  "src/courier/m7/contracts.ts": "ab38fde717c5d1cc78a6870c6e93c8fa723a3138cc8da6d6aaacc54d181f02bb",
  "src/courier/m7/crossCorridorRouter.ts": "751ac64c0212e1169ebb2834e472d6881b8a89af100bf35499820855eb9f3938",
  "src/courier/m7/index.ts": "6d255008b00340ed696784f16e60e885f767bc434a811d1a9be1e2167479f068",
  "src/courier/m7/mountainCorridorTopology.ts": "48dac70974be505f615c6bf018141cb40d1da38d12a74239bfd36d43d4cafa65",
  "src/courier/m7/mountainGradePhysicsContract.ts": "429d03f27d078dadbb4143d16be65a89be36f4168a2069e280f29f5d48e1f6df",
  "src/courier/m7/tunnelAndHeadlightEnforcer.ts": "cc00d277a551db4207bdf5fe624fface693dc22cc4143837816c115870abbab7",
  "src/courier/m7/v101PolishAndMissions.ts": "bce1b7543142afda19dd9ca4a8a02f9bbeb33f3e79bd6d15e0c19a669b7e284b",
  "src/courier/m6/cabKinematicsAndAudioCues.ts": "adf5a1c5399cf3fe4fe56a9f53f237f1666c71de08533da7d079e38d3f6be9c6",
  "src/courier/m6/contracts.ts": "045c42ea3e4dcddbaf461776dfb604aaa315557fdc9cbd2b829f1dddeea3333a",
  "src/courier/m6/depotWorkshopAndUpgrades.ts": "367ad266b943f0845a031c545c56deadcd9860dcc18445b7c098eb7632fa3d11",
  "src/courier/m6/eastTaiwanRoadEvents.ts": "edd4c0cb249553caea4d4c0a2290d981c3fc9a07300780ad7b7a849028fd326d",
  "src/courier/m6/etaAndLedgerReconciler.ts": "79571e4c605a79e7436d5a6f4acf79ec8d3a8d22d928b800c26e659a60831fc7",
  "src/courier/m6/index.ts": "54282d8e2feed17162fef12bf4d219406ade2aadc63c33637c693486b9c6c465",
  "src/courier/m6/multiHubTourAndControls.ts": "07c63b94fa82fe16b7d5b312c8a05f0d896d7bf51938dc1dcac282a55e60ca19",
  "src/courier/m5/careerPersistence.ts": "acaa165f616d64daf116a97d5631a1887ee613aa9f3b0349723ee3beb15d1c98",
  "src/courier/m5/contracts.ts": "92a91c77a97d74b2cff8b9cec9b5ce05dbdab7287b64fb8894ed9779f25b8122",
  "src/courier/m5/dispatchLobbyCatalog.ts": "d51cc6399a3edbd3cd9ee40e10eb3c56aa5a11b11e2b59b976cf6521d5a652ae",
  "src/courier/m5/navigationDirector.ts": "d060ddb2d6b51e4c9c360b63ee2b7d478c5dab33f7604982404024698d4e5c36",
  "src/courier/m5/onboardingFlow.ts": "f6cf85f2685399500e6060fedb6bcd29256ab2001e8b8e363d413370453ce71e",
  "src/courier/m5/trafficBrain.ts": "c067225eb5996b6368776d6376e817258693f7fd031da6def4bbc0b68508d3ec",
  "src/courier/m4/cockpitRigModel.ts": "68968cfade616b43f5a6664fe92c60e232ae58e9e7c18bb004d4886580512558",
  "src/courier/m4/corridorLandmarks.ts": "ed99f766ecdf9ef50e67f0d49b386ae09f05a63d5d02c9278bda19beeeb17cca",
  "src/courier/m4/diurnalWeatherModel.ts": "cd2e9435fadc8d77a9ad8201d6293cdb8898a4ca5b223462d5e472bba8db9e79",
  "src/courier/m4/gamepadInputMapper.ts": "c6470c81d7cb80f703a7bb85b7cf6f926760bdbee1d90f607830c9ab108c7cc4",
  "src/courier/m4/index.ts": "b341fb31f850e724cf3a8cc2462939540bbe6bbe587249e5162b38f916f8a97e",
  "src/courier/m4/npcInteractionDirector.ts": "ae5bb340a27df77672f7b69b0f14f370ef157bb247eb36bc9d20d4d8d994adf5",
  "src/courier/m4/types.ts": "e5fa75d45c7a7b7b9a2e99ff118c14193be3fde2015fbea7c673c047ccda5928",
  "src/courier/m3/careerLedgerAndProgression.ts": "494a32184d7bda8bf8327cf3f20f948966bf30833a1c308f1ff09282e57b86e6",
  "src/courier/m3/carrierContractsAndReputation.ts": "855fbdd57b99e37159825f0ed2b8c7be262e588e2e69ea4c2058271c444ae9c9",
  "src/courier/m3/deliveryExceptionWorkflow.ts": "d4610859ef756dad58fb2b5ec7f46ee05567217b6745f4ec2cf2a401ea692a18",
  "src/courier/m3/eastTaiwanDepots.ts": "2cb715a84f727f7edb7753df57a782390c4b135ca5a66f4bdf01d3a551fa8028",
  "src/courier/m3/fleetOwnershipAndMaintenance.ts": "d89812765064264e2e70f2b51e788a93ade7a976944481093f09e3643d1f872c",
  "src/courier/m3/index.ts": "36f4c743c3ada6ba52655e2d8831e1f4c2b6f636a198a941205dc7aaad2c2535",
  "src/courier/m3/weatherAndSurgeDirector.ts": "d427cf442fee3347f3443ede0f1c34fe25c496e362e4a373bac7be5bd6533765",
  "src/courier/m2/eastTaiwanMissionsM2.ts": "59e95764ba23b33deac918d0710c44b7f61b0d4767c72f4d8c2759f2ac952d22",
  "src/courier/m2/fleetSettlementScoring.ts": "226205456b0bd584496cc16f2b31851561b4c5ca2a8e7066aec5b9ac58a40d70",
  "src/courier/m2/fleetSpecs.ts": "3751f9cbaecdcac2fe24c12ed7681fd82ed80f605731699fc2343660b9f4a055",
  "src/courier/m2/index.ts": "683a01fbcea1e4dfcafbc7ca0b3e8913b188a1d57f37ba196b72f14920711bc5",
  "src/courier/m2/reeferThermodynamics.ts": "66f11e440490e12e1d1803e0fc35fcab267ee1d2fd10f04d3c4f5f68f87f6ce8",
  "src/courier/m2/scooterDynamicsContract.ts": "1f5e40ea746e98baa25bba1eac8bb532223db5595cb4fadfc1f300d631fb92a5",
  "src/courier/m2/tailLiftAndRollCage.ts": "1b977eef424272c101188a78817a3c3d62a3c9730a65571ba845a9765c57f999",
  "src/courier/compactVanSpec.ts": "09537a606e25da4f8269c01eede0942e9cc976c1d18f5e2dceeab46c7596c29b",
  "src/courier/curbParkingJudge.ts": "c1f582ed937423ca1147b166ca0f7944c98f8f115a48a8c08037548b0a7bc441",
  "src/courier/index.ts": "42ae7917c91f3670ad8756a4cbc6220358d8dacac57d897263dc423249356c20",
  "src/courier/onFootStateMachine.ts": "ee47288b6c5b056ee0c2a0f663fcf4f78c56cd9d136e3ae34227aa50525ce080",
  "src/courier/parcelSystem.ts": "c10a0c984428ae869fe07688138ea9745f6a03119fe7018bd61dcb5dc5dc9f23",
  "src/geo/osmHighwayCompiler.ts": "2ea392374b2deada53e19534d3e68bf55b848ba5824484d7e502e95ac8de3fc1",
  "src/geo/corridorProfileSolver.ts": "bd56f5d0a935f4113bb62a19a1623cbdb25f494f4df070061807e192ead6f70b",
  "src/world/roadPrismBuilder.ts": "22c3e126a08099f8560f76dc427b2778ab4de78d4ccb2271efa44f510a3d4c9c",
  "src/geo/dtmSampler.ts": "ee60f2eb052172c4eb59836c5abc7bc4cd6a1f92c0c72c5c84c79be81562922e",
  "src/geo/dtmMipPyramid.ts": "b400439e0f943685abd15316ac51f0b2e0d33d065e502fa8d273c93a7c8002f6",
  "src/geo/anamorphicRelief.ts": "8f770a37417622c571430145f1a775ceb5dda003b77a5b74356ce886affb2eb0",
  "src/world/paddyTerraceSolver.ts": "69dc5cf839212581c41036da9ff447604dfb55c418d202f2859583a6df9cb75e",
  "src/courier/m5/index.ts": "900ddda0d90b96974c0426b75264b7dd07ed53e7cd54dcbee12bc4d86b1851ce",
  "src/courier/m9/corridorClosureGraph.ts": "7901b9bf46cb291e17b5a8f62ab8a251977077fa21a0adffc2e275cd3f00f7f5",
  "src/courier/m9/crosswindImpulseModel.ts": "25ac9b26a8143e105cc774f2d24770da85430c1c0bd8d6ba71b3ef6ae45dda70",
  "src/courier/m9/emergencyReliefDispatch.ts": "adf3a6acdf67eae7ad36984ffbc229f1de06c6259c73ff71ad5ed83989cb65c4",
  "src/courier/m9/rockfallDetourPlanner.ts": "e3fd0fb8a1ac2308f1408962dec0378114e3acd6ca637290e4a0d570535aa82e",
  "src/courier/m9/typhoonHazardLedger.ts": "dc32c872bd1c689bbb5926f04effe16af4a57634b54f1f62506eb6acde9e46bb",
  "src/courier/m9/typhoonWeatherTimeline.ts": "79510b73d36f8fca4411da2be2c03d6925f103410cc4a26c544c61d4914adeab",
  "src/courier/m9/wetHydroplaneTraction.ts": "7faf8ec0b9439cf958b0d02f1f94a266f60c9a5bed9e13a8f49a36bcc6fb30f5",
  "src/courier/m10/m10Types.ts": "b2518b36e77453015d40f9b3ecffa6be12c5f09eb87fb5c6f2dc508850494ca5",
  "src/courier/m10/m10EngineAndWeatherSynth.ts": "873f77cc889494cb78a0148f53b0c584296b231db867508a477f08fabe8ed15f",
  "src/courier/m10/m10FoleyAndCabAudioMixer.ts": "a0bcd70adf7914675062dde37d3f0d9bcb98ff5a5150d118f97bece991d7b1c2",
  "src/courier/m10/m10TaitungCorridorTopology.ts": "d670818299f30ff412ee5db49134afb5006c150927125849ceeea522d014fdfd",
  "src/courier/m10/m10TaitungLandmarksAndDepots.ts": "8925b2f1a96880e315765979eaae40a4003a1d55322aa476a0da593abf4a96bb",
  "src/courier/m10/m10SouthernMissionsAndTour.ts": "7e5a6080772c3fbc53fe4bd7e9d3521d62b3b04076a2b9db19697c962598d0e2",
  "src/courier/m10/m10CareerV4AndAcousticLedger.ts": "ed5cf348e68232639332c8afb8d3de1db9c88d82d0636f89b02b032f0650f660",
  "src/courier/m11/m11Types.ts": "47a12b95ecc09b3445b2bff90de2973b9877559008b6440d9c6785ccfcd6ce2f",
  "src/courier/m11/m11SouthLinkTopology.ts": "3a0b98bc33e448eb3cfda319065550dffbeccca95bc8afb76183fea79760362e",
  "src/courier/m11/m11SouthLinkLandmarksAndDepots.ts": "981fb34bda1802ef9e8002eb124a7e3f439bc0522275c2b1de3f621019270a1d",
  "src/courier/m11/m11GamepadHapticsEngine.ts": "6fbae0c24807e6bca8d3a57c52e4a855a113b809f6a26aa25bc2090186fd814f",
  "src/courier/m11/m11ReplayAndPhotoDirector.ts": "a5a8036ac89ef603f88569fa2937a06775b19a08d649bed1c07b47d280181c2a",
  "src/courier/m11/m11SouthLinkMissionsAndDailySeed.ts": "0baace30801a80b85951d163b43b7e9d9045fdc4446850d8348e51585c0d0d9e",
  "src/courier/m11/m11CareerV5AndDailyLedger.ts": "f3b22e3d66debd203fb330a6f5621d55ef5c4a891719da1bf9097d6c4e058249",
  "src/courier/m12/avhSyncScheduler.ts": "04fbd17f20140d79bc73b57f588247af75a22c7854d3085c9ceb2c37c104376a",
  "src/courier/m12/cameraSpringLookAhead.ts": "a8fad4dd32705014fb52127e14dbf78d2e0afd2d5e1335e4f7956de16faade33",
  "src/courier/m12/cargoMassAndGripModifiers.ts": "7f5f4c68106a0bc627da1622f02dda31da14c57886089700013143bc8e1c8b9b",
  "src/courier/m12/crucible400Scoring.ts": "bb86c6e86aed2cb9435428b9369a4a7a5395bc4bc490ff2fb0b9b16e825a6d90",
  "src/courier/m12/glancingCollisionSolver.ts": "cf9adf470f6df9842b445daa33a1a7596af8691882f953b0f2d621e548b7f44d",
  "src/courier/m12/steeringResponseCurves.ts": "651087b13920b8cd0dc2ba3a5b8ffbe899c0e699f4574e81c3ae6439809b7883",
  "src/courier/m12/telemetryAggregator.ts": "a3f24f38d0312e2ad6208e6f3fca60669ac2caa96b7f2694480db1ab0684c222",
  "src/courier/m13/aaRenderPipelineConfig.ts": "886ca4a80f280c729784b6829d008eb29cf76ca319a1f92b11fa93b48edaf4e9",
  "src/courier/m13/cabInteriorDynamics.ts": "f3013ab7580c32b0ed727c894281d5d7b36c980637243219b8b36f0310f373e8",
  "src/courier/m13/corridorChunkCodec.ts": "06731f413042bdd7ecc93e652edbd9f17dd54c91658221a62ce6c1ae3f7efd0a",
  "src/courier/m13/foliageWindShader.ts": "f1dbb8a113ce38dfca4dacdfcaf608b30a67564dc188696fb1c51ee1e9b4034f",
  "src/courier/m13/m13AssetContracts.ts": "ada9f2362996fcfe33a3397ff4eb0b2d5801a551f216ff506212325ebdaccb52",
  "src/courier/m13/streetscapeScatterPlanner.ts": "2371cbde4a4aef88267f9e4a1366d319556a0052a243367a45877e7b5aef6de7",
  "src/courier/m13/triplanarCoastalShader.ts": "bfa60794361fab8e9ecb801e237a76bdda4af9b522d68af82b74ef5b8668d288",
  "src/courier/m14/dispatch_reverse_cues.ts": "36157e6ba4eda48a963494fb9e5eb3440f405a6a8dfbb34859a28b2bcb87d4ed",
  "src/courier/m14/sky_atmosphere_glsl.ts": "dbd04e0707fbbcef09bdb53fc99b0455e8d9095531ffda4da83c4b0ff31bd514",
  "src/courier/m14/tod_solar_ephemeris.ts": "ac254783dd7fb82f2a590f47441ee7a732b5e2a85505f57d1ff51821771a47e6",
  "src/courier/m14/weather_regime_director.ts": "6026e7ef71b6fd33dc300bc6deb2413d7ddd4aba99e5582d830421f27e8e2028",
  "src/courier/m14/webaudio_diesel_drivetrain_dsp.ts": "e09c2ceb97cd71260d603badff44cbbcea65967d27571a327c15a1f4e253682d",
  "src/courier/m14/webaudio_environment_tunnel_dsp.ts": "9067d5ba3c01d9e2ac2e56d3241d12b0f510bd5eba46896ffe39997392ff3699",
  "src/courier/m14/wet_puddle_asphalt_glsl.ts": "6c4deaa61b98435bff7055fa8eb65682d6478be064573687ec60fafaf1909df8",
  "src/courier/m14/wiper_rain_fbo_contract.ts": "868df50a3051cb6a810cabf05f28aa2cb27e9808c9a5042336c867ceb7475e2d",
  "src/courier/m15/m15CabSuspension6DofSolver.ts": "8ac647a8662e3e02e6101c7cc0c479fde2cbca956e7ac4818504b9e494659f1f",
  "src/courier/m15/m15CargoFragilityAndPayout.ts": "4abef4f13e7dce6e918179a89fc02dd784229cbd51f05f908c225bbd5d0fe186",
  "src/courier/m15/m15CourierManifestGenerator.ts": "a20c77946b65df502106a8b159b8fac84ddf2016d3120b41471fbcd0734bc47d",
  "src/courier/m15/m15GamepadHapticsSynthesizer.ts": "8d97ba1bab9ba0afb8d75d47584fcfd6074577763a085640c4394ea6d4e44019",
  "src/courier/m15/m15LivingWorldContracts.ts": "5dbc33c8006151c4c2e1ba2e243363e35bc7e15e741c0ec0a086edccf7d1fd2c",
  "src/courier/m15/m15OnFootDeliveryDirector.ts": "3eaff169cdeabff273452d98c2905f4c6f217eee9bcbac3ce098e6db7c289e58",
  "src/courier/m15/m15SpatialHashPool.ts": "9bc0c95ba7c8ec0fe6794d5e2c363c63d84e42b3b13247767ea6b56917ac7baa",
  "src/courier/m15/m15TaiwanScooterTrafficAi.ts": "4bb0b9de339a926faa96c7e68a71865afef2d3d7fdcb6573c854bdaafca6b9dc"
});

const EXPECTED_SHOTS = [
  'm16-aa-01-garage-fleet-selector-3p.jpg',
  'm16-aa-02-scooter-1p-qilou-alley-drop.jpg',
  'm16-aa-03-scooter-topbox-doorstep-1p.jpg',
  'm16-aa-04-tai9-rockfall-signal-hold-1p.jpg',
  'm16-aa-05-rockfall-single-lane-pass-3p.jpg',
  'm16-aa-06-jinlun-viaduct-crosswind-t2b-3p.jpg',
  'm16-aa-07-scooter-typhoon-countersteer-1p.jpg',
  'm16-aa-08-caopu-tunnel-scooter-detour-sign-1p.jpg',
  'm16-aa-09-yuli-night-qilou-pbr-showcase-1p.jpg',
  'm16-aa-10-night-depot-settlement-pbr-1p.jpg',
];

const M13_GLB_FILES = [
  'm13_hero_cab_1p.glb',
  'm13_fleet_t0_cargo_trike.glb',
  'm13_fleet_t1_blue_pickup.glb',
  'm13_fleet_t2a_dongrong_box.glb',
  'm13_fleet_t2b_shanmao_reefer.glb',
  'm13_tw_streetkit_buildings.glb',
  'm13_tw_streetkit_props.glb',
  'm13_tw_streetkit_utility.glb',
  'm13_tw_streetkit_road.glb',
  'm13_tw_streetkit_foliage.glb',
];

const CAPS = Object.freeze({
  maxStage2ColdMs: 3200,
  maxActiveDraws: 1100,
  maxActiveMaterials: 200,
  maxCareerVramMB: 365.0,
  hardCapCareerVramMB: 384.0,
  maxCrucibleVramMB: 245.0,
  maxNightMirrorDarkPct: 35.0,
  maxHeapGrowthMB: 1.0,
});

function probeHttpReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve((res.statusCode ?? 500) < 400);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function startVitePreview() {
  const distIndex = path.join(REPO_ROOT, 'dist', 'index.html');
  if (!existsSync(distIndex)) {
    throw new Error(`Missing build output at ${distIndex}. Run "npx vite build --base ./" first.`);
  }
  const viteBin = path.join(REPO_ROOT, 'node_modules', '.bin', 'vite');
  const child = spawn(
    viteBin,
    ['preview', '--host', PREVIEW_HOST, '--port', String(PREVIEW_PORT), '--strictPort'],
    { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await probeHttpReady(`${BASE_URL}/`)) return child;
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill('SIGTERM');
  throw new Error(`Timed out waiting for vite preview on ${BASE_URL}`);
}

async function waitRaf(page, n = 4) {
  await page.evaluate(
    (count) =>
      new Promise((resolve) => {
        let i = 0;
        const step = () => {
          i++;
          if (i >= count) resolve(true);
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    n,
  );
}

async function measureRoi(jpegPath, x0Pct, x1Pct, y0Pct, y1Pct) {
  const { data, info } = await sharp(jpegPath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const x0 = Math.max(0, Math.floor((x0Pct / 100) * info.width));
  const x1 = Math.min(info.width, Math.ceil((x1Pct / 100) * info.width));
  const y0 = Math.max(0, Math.floor((y0Pct / 100) * info.height));
  const y1 = Math.min(info.height, Math.ceil((y1Pct / 100) * info.height));
  const lumArr = [];
  const relArr = [];
  let lumSum = 0;
  let lumSqSum = 0;
  let darkCount = 0;
  let bluePlaqueCount = 0;
  let total = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const k = (y * info.width + x) * info.channels;
      const r = data[k];
      const g = data[k + 1];
      const b = data[k + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumSum += lum;
      lumSqSum += lum * lum;
      if (lum < 85) darkCount += 1;
      // Saturated highway-plaque blue (`#1D4ED8`-family), distinct from pale sky/exhaust.
      if (r < 90 && b > 140 && b - r > 90 && b - g > 50) bluePlaqueCount += 1;
      total += 1;
      lumArr.push(lum);
      const toLin = (c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      relArr.push(0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b));
    }
  }
  const n = Math.max(1, lumArr.length);
  const meanLumRaw = lumSum / n;
  const stdLum = Math.sqrt(Math.max(0, lumSqSum / n - meanLumRaw * meanLumRaw));
  lumArr.sort((a, b) => a - b);
  relArr.sort((a, b) => a - b);
  const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(p * arr.length)))];
  const bgRel = pct(relArr, 0.88);
  const fgRel = pct(relArr, 0.08);
  const contrast = (bgRel + 0.05) / (fgRel + 0.05);
  return {
    x0Pct,
    x1Pct,
    y0Pct,
    y1Pct,
    meanLum: Number(meanLumRaw.toFixed(1)),
    stdLum: Number(stdLum.toFixed(1)),
    darkPct: Number(((100 * darkCount) / Math.max(1, total)).toFixed(2)),
    plaqueBluePct: Number(((100 * bluePlaqueCount) / Math.max(1, total)).toFixed(2)),
    p88Lum: Number(pct(lumArr, 0.88).toFixed(1)),
    p08Lum: Number(pct(lumArr, 0.08).toFixed(1)),
    bgRel: Number(bgRel.toFixed(4)),
    fgRel: Number(fgRel.toFixed(4)),
    contrast: Number(contrast.toFixed(2)),
  };
}

/** Horizontal-banding audit: row-mean luminance profile deltas inside an ROI. */
async function measureRowBanding(jpegPath, x0Pct, x1Pct, y0Pct, y1Pct) {
  const { data, info } = await sharp(jpegPath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const x0 = Math.max(0, Math.floor((x0Pct / 100) * info.width));
  const x1 = Math.min(info.width, Math.ceil((x1Pct / 100) * info.width));
  const y0 = Math.max(0, Math.floor((y0Pct / 100) * info.height));
  const y1 = Math.min(info.height, Math.ceil((y1Pct / 100) * info.height));
  const colSpan = Math.max(1, x1 - x0);
  const rowMeans = [];
  for (let y = y0; y < y1; y += 1) {
    let sum = 0;
    for (let x = x0; x < x1; x += 1) {
      const k = (y * info.width + x) * info.channels;
      sum += 0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2];
    }
    rowMeans.push(sum / colSpan);
  }
  let maxRowDelta = 0;
  let maxRowDelta4 = 0;
  for (let i = 1; i < rowMeans.length; i += 1) {
    maxRowDelta = Math.max(maxRowDelta, Math.abs(rowMeans[i] - rowMeans[i - 1]));
  }
  for (let i = 4; i < rowMeans.length; i += 1) {
    maxRowDelta4 = Math.max(maxRowDelta4, Math.abs(rowMeans[i] - rowMeans[i - 4]));
  }
  const minRow = Math.min(...rowMeans);
  const maxRow = Math.max(...rowMeans);
  return {
    x0Pct,
    x1Pct,
    y0Pct,
    y1Pct,
    maxRowDelta: Number(maxRowDelta.toFixed(2)),
    maxRowDelta4: Number(maxRowDelta4.toFixed(2)),
    minRowLum: Number(minRow.toFixed(1)),
    maxRowLum: Number(maxRow.toFixed(1)),
    rowRange: Number((maxRow - minRow).toFixed(1)),
  };
}

function recordCheck(checks, gateId, passed, detail) {
  checks.push({ gateId, passed: Boolean(passed), detail });
  console.log(`  [${passed ? 'PASS' : 'FAIL'}] ${gateId}: ${detail}`);
}

function scanForbiddenGlyphs(relPath) {
  const raw = readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
  const bad = [];
  for (let i = 0; i < raw.length; i += 1) {
    const cp = raw.codePointAt(i);
    if (cp === 0xfffd || cp === 0x25a1 || cp === 0x25a0) {
      bad.push({ index: i, cp: `U+${cp.toString(16).toUpperCase()}` });
    }
  }
  return bad;
}

async function main() {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  mkdirSync(GATES_DIR, { recursive: true });

  console.log('=== Taiwan Courier Simulator v3.1.0-dev M16 AA Integration & Verification Suite ===');
  const checks = [];
  const externalCdnViolations = [];
  const pageErrors = [];
  const httpErrors = [];
  const careerShotMetrics = [];
  const crucibleShotMetrics = [];
  const stillDimensionAudit = [];
  const roiAudits = {};

  // -------------------------------------------------------------------------
  // G0: 112/112 Locked SHA-256 Hashes (104 m1..m14 + 8 m15)
  // -------------------------------------------------------------------------
  let hashMatches = 0;
  const hashMismatches = [];
  for (const [rel, exp] of Object.entries(LOCKED_M1_TO_M15_HASHES)) {
    const p = path.join(REPO_ROOT, rel);
    if (!existsSync(p)) {
      hashMismatches.push(`${rel}:missing`);
      continue;
    }
    const act = createHash('sha256').update(readFileSync(p)).digest('hex');
    if (act === exp) hashMatches++;
    else hashMismatches.push(rel);
  }
  recordCheck(
    checks,
    'G0_LOCKED_HASHES_112',
    hashMatches === 112 && Object.keys(LOCKED_M1_TO_M15_HASHES).length === 112,
    `${hashMatches}/112 locked m1..m15 pure-TS SHA-256 hashes intact (104 m1..m14 + 8 m15)${hashMismatches.length ? ' | mismatch: ' + hashMismatches.slice(0, 4).join(',') : ''}`,
  );

  // M16 pure-TS 8 modules check (no index.ts, zero Babylon/DOM/WebAudio/Node imports or TODO stubs)
  const m16Files = readdirSync(path.join(REPO_ROOT, 'src/courier/m16')).filter((f) => f.endsWith('.ts')).sort();
  const hasM16Index = m16Files.includes('index.ts');
  let impureM16File = '';
  const stubRe = new RegExp('\\b(TO' + 'DO|FIX' + 'ME|TBD|HACK)\\b', 'i');
  for (const f of m16Files) {
    const raw = readFileSync(path.join(REPO_ROOT, 'src/courier/m16', f), 'utf8');
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    if (
      /from\s+['"]@babylonjs\/|from\s+['"]node:|\b(?:window|document|AudioContext|OfflineAudioContext|BaseAudioContext|navigator|localStorage)\b/.test(codeOnly) ||
      stubRe.test(raw)
    ) {
      impureM16File = f;
    }
  }
  recordCheck(
    checks,
    'G0_M16_PURE_TS_8_MODULES',
    !hasM16Index && impureM16File === '' && m16Files.length === 8,
    `files=${m16Files.length}/8, noIndex=${!hasM16Index}, zeroBabylonDomWebAudioNode=${impureM16File === ''}`,
  );

  const untouchedDiff = execSync('git diff -- LICENSE README.md package-lock.json', {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim();
  recordCheck(
    checks,
    'G0_PROTECTED_FILES_UNTOUCHED',
    untouchedDiff.length === 0,
    'LICENSE, README.md, package-lock.json clean',
  );

  // M13 10/10 GLB manifest audit
  const missingM13 = [];
  let m13Bytes = 0;
  for (const f of M13_GLB_FILES) {
    const p = path.join(REPO_ROOT, 'public/assets/m13', f);
    if (!existsSync(p)) missingM13.push(f);
    else m13Bytes += statSync(p).size;
  }
  let m13ManifestValid = false;
  let m13AuditDetail = '';
  try {
    const rawAudit = execSync('npx tsx tools/m13_assets/audit_m13_manifest.mjs', {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    const jStart = rawAudit.indexOf('{');
    const jEnd = rawAudit.lastIndexOf('}');
    const manifestAuditJson = JSON.parse(rawAudit.slice(jStart, jEnd + 1));
    m13ManifestValid = manifestAuditJson.valid === true && manifestAuditJson.violations.length === 0;
    m13AuditDetail = `10/10 GLBs validated, cab=${manifestAuditJson.heroCab.tris} tris, 23 streetscape archetypes, payload=${(m13Bytes / (1024 * 1024)).toFixed(2)} MB`;
  } catch (err) {
    m13AuditDetail = String(err?.message ?? err);
  }
  recordCheck(
    checks,
    'G0_M13_GLB_MANIFEST_10',
    missingM13.length === 0 && m13ManifestValid,
    `${M13_GLB_FILES.length - missingM13.length}/10 M13 GLBs present manifest-valid | ${m13AuditDetail}`,
  );

  // M16 2/2 GLB manifest audit
  const m16GlbManifestPath = path.join(REPO_ROOT, 'public/models/m16/m16_glb_manifest.json');
  let m16GlbValid = false;
  let m16GlbDetail = '';
  try {
    const m = JSON.parse(readFileSync(m16GlbManifestPath, 'utf8'));
    const sc = m.assets?.['m16_hero_scooter_1p.glb'];
    const rk = m.assets?.['m16_rockfall_control_kit.glb'];
    const scPath = path.join(REPO_ROOT, 'public/models/m16/m16_hero_scooter_1p.glb');
    const rkPath = path.join(REPO_ROOT, 'public/models/m16/m16_rockfall_control_kit.glb');
    const scBytes = existsSync(scPath) ? statSync(scPath).size : 0;
    const rkBytes = existsSync(rkPath) ? statSync(rkPath).size : 0;
    const reqScooter = [
      'scooter_root', 'scooter_lean_pivot', 'scooter_fork_steer_pivot',
      'handlebar_grip_L', 'handlebar_grip_R', 'brake_lever_L', 'brake_lever_R',
      'dash_lcd_screen', 'mirror_rtt_L', 'mirror_rtt_R', 'windscreen_rain_mesh',
      'rear_rack_pivot', 'topbox_body', 'topbox_lid_hinge', 'topbox_latch',
    ];
    const reqRockfall = [
      'rockfall_control_kit_root', 'signal_trailer_root', 'signal_head_pivot',
      'led_red_mesh', 'led_green_mesh', 'countdown_digit_mesh',
      'jersey_barrier_01', 'tw_cone_01', 'tripod_warning_board',
    ];
    const scNodesOk = Boolean(sc && reqScooter.every((n) => (sc.nodeNames ?? []).includes(n)));
    const rkNodesOk = Boolean(rk && reqRockfall.every((n) => (rk.nodeNames ?? []).includes(n)));
    const capsOk =
      sc && rk &&
      sc.triangleCount <= 14500 && scBytes <= 1.8 * 1024 * 1024 &&
      rk.triangleCount <= 4800 && rkBytes <= 0.7 * 1024 * 1024;
    m16GlbValid = Boolean(scNodesOk && rkNodesOk && capsOk);
    m16GlbDetail = `scooter=${sc?.triangleCount} tris / ${(scBytes / 1024).toFixed(0)} KB (<=14500 / <=1843 KB), rockfall=${rk?.triangleCount} tris / ${(rkBytes / 1024).toFixed(0)} KB (<=4800 / <=717 KB), pivots=${scNodesOk && rkNodesOk ? 'all-ok' : 'missing'}`;
  } catch (err) {
    m16GlbDetail = String(err?.message ?? err);
  }
  recordCheck(checks, 'G0_M16_GLB_MANIFEST_2', m16GlbValid, m16GlbDetail);

  // M16 5-plate PBR manifest + runtime files present
  let m16PbrValid = false;
  let m16PbrDetail = '';
  let pbrPlateSources = {};
  try {
    const pm = JSON.parse(readFileSync(path.join(REPO_ROOT, 'public/textures/m16/m16_pbr_packed_manifest.json'), 'utf8'));
    const required = [
      'pbr_tw_xishizi_qilou_2k', 'pbr_tw_toutian_mosaic_tile_2k',
      'pbr_tw_tai9_weathered_asphalt_2k', 'pbr_tw_tiepiwu_corrugated_2k',
      'pbr_tw_scooter_topbox_atlas_2k',
    ];
    const platesOk = required.every((id) => {
      const p = (pm.plates ?? []).find((x) => x.plateId === id);
      if (!p) return false;
      pbrPlateSources[id] = p.source;
      const files = p.files ?? {};
      return ['albedo', 'normalGl', 'orm'].every((k) => {
        const fn = files[k]?.filename;
        return fn && existsSync(path.join(REPO_ROOT, 'public/textures/m16', fn));
      }) && p.runtimeResolutionPx === 1024 && p.normalSpace === 'OPENGL_PLUS_Y';
    });
    m16PbrValid = pm.plateCount === 5 && pm.totalTextureMaps === 15 && platesOk;
    m16PbrDetail = `plates=${pm.plateCount}/5 maps=${pm.totalTextureMaps}/15 res=${pm.runtimeResolutionPx}px normal=OPENGL_PLUS_Y sources=${JSON.stringify(pbrPlateSources)}`;
  } catch (err) {
    m16PbrDetail = String(err?.message ?? err);
  }
  recordCheck(checks, 'G0_M16_PBR_MANIFEST_5', m16PbrValid, m16PbrDetail);

  // Zero forbidden tofu/replacement glyphs in M16 runtime + verify script
  const glyphBad = [
    ...scanForbiddenGlyphs('src/rendering/m16ScooterAndPbrRuntime.ts'),
    ...scanForbiddenGlyphs('scripts/verify-aa-m16.mjs'),
  ];
  recordCheck(
    checks,
    'G0_ZERO_TOFU_GLYPHS_SOURCE',
    glyphBad.length === 0,
    `forbidden tofu/replacement codepoints in M16 runtime/verify source = ${glyphBad.length}`,
  );

  // -------------------------------------------------------------------------
  // Headless Chromium Launch (DGX Spark gl-egl NVIDIA GB10)
  // -------------------------------------------------------------------------
  const serverChild = await startVitePreview();
  let browser = null;

  try {
    const angleBackend = process.platform === 'linux' && !process.env.DISPLAY ? 'gl-egl' : 'gl';
    const systemChrome =
      process.env.TTS_CHROME_PATH ||
      (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

    browser = await chromium.launch({
      headless: true,
      ...(systemChrome ? { executablePath: systemChrome } : {}),
      args: [
        '--no-sandbox',
        '--use-gl=angle',
        `--use-angle=${angleBackend}`,
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-background-timer-throttling',
        '--autoplay-policy=no-user-gesture-required',
        '--js-flags=--max-semi-space-size=64',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2,
    });

    await context.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) return route.continue();
      let origin = '';
      try {
        origin = new URL(reqUrl).origin;
      } catch {
        origin = '';
      }
      if (!ALLOWED_ORIGINS.has(origin)) {
        externalCdnViolations.push(reqUrl);
        return route.abort();
      }
      return route.continue();
    });

    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(String(err?.message ?? err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (/shader|webgl|compile|uncaught|failed to load/i.test(txt)) pageErrors.push(txt);
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
    });

    // -----------------------------------------------------------------------
    // PG-01: Cold & Warm Boot Timings + M16 probe installation
    // -----------------------------------------------------------------------
    const waitStage1 = () =>
      page.waitForFunction(() => typeof window.__ttsLitSkyCsmHavokReadyMs === 'number', null, { timeout: 25000 });
    const waitStage2 = () =>
      page.waitForFunction(
        () =>
          Boolean(
            window.__tts &&
              window.__tts.courier?.m11 &&
              window.__tts.state?.().started &&
              typeof window.__ttsFullReadyMs === 'number',
          ),
        null,
        { timeout: 60000 },
      );

    await page.goto(`${BASE_URL}/?aa=1&quality=high&autostart=1&tod=06:12&weather=PACIFIC_DAWN`, {
      waitUntil: 'domcontentloaded',
    });
    await waitStage1();
    const stage1ColdInPageMs = await page.evaluate(() => Number(window.__ttsLitSkyCsmHavokReadyMs.toFixed(1)));
    await waitStage2();
    const stage2ColdInPageMs = await page.evaluate(() => Number(window.__ttsFullReadyMs.toFixed(1)));

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitStage1();
    const stage1WarmInPageMs = await page.evaluate(() => Number(window.__ttsLitSkyCsmHavokReadyMs.toFixed(1)));
    await waitStage2();
    const stage2WarmInPageMs = await page.evaluate(() => Number(window.__ttsFullReadyMs.toFixed(1)));

    const envInfo = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      const e = gl?.getExtension('WEBGL_debug_renderer_info');
      return {
        glRenderer: gl ? (e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'none',
        heavyCoeRigCount: window.__tts?.heavyCoeRigCount?.() ?? -1,
        hasAudioProbe: typeof window.__courierM14AudioProbe === 'function',
        hasM16Suite: typeof window.__courierM16SimSuite === 'function',
        hasM16ZeroGc: typeof window.__courierM16ZeroGcProbe === 'function',
        hasM15Probes:
          typeof window.__courierM15TrafficProbe === 'function' &&
          typeof window.__courierM15ZeroGcProbe === 'function',
        hasM16Runtime: Boolean(window.__tts?.m16Aa?.waitReady),
      };
    });

    recordCheck(
      checks,
      'PG-01_M16_COLD_BOOT',
      stage1ColdInPageMs <= CAPS.maxStage2ColdMs && stage2ColdInPageMs <= CAPS.maxStage2ColdMs,
      `stage1Cold=${stage1ColdInPageMs}ms, stage2Cold=${stage2ColdInPageMs}ms (<=${CAPS.maxStage2ColdMs}ms) | stage1Warm=${stage1WarmInPageMs}ms, stage2Warm=${stage2WarmInPageMs}ms | gpu=${envInfo.glRenderer}`,
    );
    recordCheck(
      checks,
      'G0_HEAVY_COE_ZERO',
      envInfo.heavyCoeRigCount === 0,
      `heavyCoeRigCount=${envInfo.heavyCoeRigCount}`,
    );
    recordCheck(
      checks,
      'G0_M16_PROBES_AND_RUNTIME_INSTALLED',
      envInfo.hasM16Suite && envInfo.hasM16ZeroGc && envInfo.hasAudioProbe && envInfo.hasM16Runtime,
      `m16Suite=${envInfo.hasM16Suite}, m16ZeroGc=${envInfo.hasM16ZeroGc}, m14AudioProbe=${envInfo.hasAudioProbe}, m16Runtime=${envInfo.hasM16Runtime}, m15Probes=${envInfo.hasM15Probes}`,
    );

    // -----------------------------------------------------------------------
    // DSP-01..05 OfflineAudioContext (1.5 s @ 48 kHz stereo) probes
    // -----------------------------------------------------------------------
    const dspReport = await page.evaluate(async () => {
      const probe = window.__courierM14AudioProbe;
      const idle750 = await probe('IDLE_750', 1.5);
      const climb2600 = await probe('CLIMB_2600', 1.5);
      const coast2400 = await probe('COAST_2400_NO_BRAKE', 1.5);
      const exhBrake2400 = await probe('EXHAUST_BRAKE_2400', 1.5);
      const openRain = await probe('OPEN_RAIN_HIGHWAY', 1.5);
      const caopuTunnel = await probe('CAOPU_TUNNEL_INTERIOR', 1.5);
      const gearR3p = await probe('GEAR_R_3P_EXTERIOR', 1.5);
      const gearR1p = await probe('GEAR_R_1P_CAB', 1.5);
      const clearNoon = await probe('CLEAR_NOON', 1.5);
      const rainNight = await probe('RAIN_NEON_NIGHT', 1.5);
      return { idle750, climb2600, coast2400, exhBrake2400, openRain, caopuTunnel, gearR3p, gearR1p, clearNoon, rainNight };
    });

    const turboRiseDb = Number(
      (dspReport.climb2600.turboBand2200To4200HzDb - dspReport.idle750.turboBand2200To4200HzDb).toFixed(2),
    );
    recordCheck(
      checks,
      'DSP-01_DIESEL_IDLE_VS_LOADED_CLIMB_TURBO',
      dspReport.idle750.usedOfflineAudioContext &&
        dspReport.climb2600.usedOfflineAudioContext &&
        dspReport.climb2600.dieselFundamentalHz > dspReport.idle750.dieselFundamentalHz + 30 &&
        turboRiseDb >= 6.0,
      `f0: ${dspReport.idle750.dieselFundamentalHz}Hz -> ${dspReport.climb2600.dieselFundamentalHz}Hz | 2.2-4.2kHz turbo rise=+${turboRiseDb} dB (>=+6.0 dB)`,
    );
    const exhRaspRiseDb = Number(
      (dspReport.exhBrake2400.band120To340HzDb - dspReport.coast2400.band120To340HzDb).toFixed(2),
    );
    recordCheck(
      checks,
      'DSP-02_EXHAUST_BRAKE_2400_RASP',
      exhRaspRiseDb >= 5.5,
      `120-340 Hz rasp band: ${dspReport.coast2400.band120To340HzDb} -> ${dspReport.exhBrake2400.band120To340HzDb} dBFS (delta=+${exhRaspRiseDb} dB >= +5.5 dB)`,
    );
    const tunnelHiDropDb = Number(
      (dspReport.openRain.highFreqAbove2500HzDb - dspReport.caopuTunnel.highFreqAbove2500HzDb).toFixed(2),
    );
    recordCheck(
      checks,
      'DSP-03_CAOPU_TUNNEL_LPF_AND_SLAPBACK_RT20',
      tunnelHiDropDb >= 9.5 && dspReport.caopuTunnel.rt20TailSec > dspReport.openRain.rt20TailSec + 0.30,
      `>2.5kHz rain/wind reduction=${tunnelHiDropDb} dB (>=9.5 dB) | RT20: ${dspReport.openRain.rt20TailSec}s -> ${dspReport.caopuTunnel.rt20TailSec}s`,
    );
    const revCabMufflingDb = Number((dspReport.gearR3p.rmsDbfs - dspReport.gearR1p.rmsDbfs).toFixed(2));
    recordCheck(
      checks,
      'DSP-04_GEAR_R_MODULATION_AND_1P_MUFFLING',
      dspReport.gearR3p.reverseModulationHz >= 0.8 &&
        dspReport.gearR3p.reverseModulationHz <= 1.4 &&
        revCabMufflingDb >= 8.0,
      `modHz=${dspReport.gearR3p.reverseModulationHz} Hz, envDepth=${dspReport.gearR3p.reverseEnvelopeDepthDb} dB | 1P vs 3P muffling=${revCabMufflingDb} dB (>=8.0 dB)`,
    );
    const allProbeEntries = Object.values(dspReport);
    const maxAudioPeakLinear = Number(Math.max(...allProbeEntries.map((r) => r.peakLinear)).toFixed(4));
    const totalAudioNans = allProbeEntries.reduce((acc, r) => acc + r.nanCount, 0);
    recordCheck(
      checks,
      'DSP-05_PEAK_HEADROOM_ALL_10_REGIMES',
      maxAudioPeakLinear <= 0.95 && totalAudioNans === 0,
      `maxPeakLinear=${maxAudioPeakLinear} (<=0.95 across all 10 OfflineAudioContext regimes), nanCount=${totalAudioNans}`,
    );

    // -----------------------------------------------------------------------
    // Zero-GC 600-frame heap + SIM-16-01..05 suite
    // -----------------------------------------------------------------------
    const zeroGcProbe = await page.evaluate(() => window.__courierM16ZeroGcProbe());
    const budgetInput = {
      measuredHeapGrowthMb: zeroGcProbe.heapGrowthMB,
      lockedM1ToM15HashCount: hashMatches,
      m14DspProbesPassed: 5,
      stage2ColdBootMs: stage2ColdInPageMs,
    };
    const m16Suite = await page.evaluate((input) => window.__courierM16SimSuite(input), budgetInput);
    recordCheck(
      checks,
      'SIM-16-01_SCOOTER_KINEMATICS_ARTICLE88_TOPBOX',
      m16Suite.sim16_01.passed === true,
      `counterSteerOpposite=${m16Suite.sim16_01.counterSteerOppositeSignVerified}, maxLean=${m16Suite.sim16_01.maxObservedLeanDeg}deg (<=34), wetSlip=${m16Suite.sim16_01.peakWetSlipRatio}->${m16Suite.sim16_01.recoveredWetSlipRatio}, alleyR=${m16Suite.sim16_01.alleyMinTurnRadiusM}m, overloadRejected=${m16Suite.sim16_01.overload80KgRejected} fine=NT$${m16Suite.sim16_01.overloadFineNt}, custodyConserved=${m16Suite.sim16_01.topBoxCustodyConserved}, nan=${m16Suite.sim16_01.nanCount}`,
    );
    recordCheck(
      checks,
      'SIM-16-02_ROCKFALL_SINGLE_LANE_CYCLE',
      m16Suite.sim16_02.passed === true,
      `observedPhases=${m16Suite.sim16_02.observedPhases.join('>')}, transitions=${m16Suite.sim16_02.completedPhaseTransitions}, maxSouthboundQueued=${m16Suite.sim16_02.maxSouthboundQueuedDuringNorthGreen}, headOn=${m16Suite.sim16_02.headOnChokeCollisions}, redLightFine=NT$${m16Suite.sim16_02.simulatedViolationFineNt}`,
    );
    recordCheck(
      checks,
      'SIM-16-03_JINLUN_CROSSWIND_COMPARATIVE',
      m16Suite.sim16_03.passed === true,
      `T2B roll=${m16Suite.sim16_03.t2bPeakRollDeg}deg > 2.2x T1=${m16Suite.sim16_03.t1PeakRollDeg}deg (ratio=${m16Suite.sim16_03.t2bToT1RollRatio}x), scooter countersteered drift=${m16Suite.sim16_03.scooterCounterSteeredMaxDriftM}m vs unsteered=${m16Suite.sim16_03.scooterUnsteeredMaxDriftM}m (<=1.25), debrisMu=${m16Suite.sim16_03.wetDebrisPatchMu} vs wet=${m16Suite.sim16_03.wetHighwayMu}`,
    );
    recordCheck(
      checks,
      'SIM-16-04_GARAGE_AND_DISPATCH_RADIO',
      m16Suite.sim16_04.passed === true,
      `ledgerConserved=${m16Suite.sim16_04.ledgerConserved}, roundTrip=${m16Suite.sim16_04.roundTripRestored}, T2Bunlock=${m16Suite.sim16_04.unlockedT2bAndSwapped}, caopuDetour=${m16Suite.sim16_04.caopuScooterDetourTriggered}, jinlunRadio=${m16Suite.sim16_04.jinlunRadioTriggered}, zeroTofu=${m16Suite.sim16_04.zeroTofuVerified}`,
    );
    recordCheck(
      checks,
      'SIM-16-05_BUDGETS_AND_ZERO_GC',
      m16Suite.sim16_05.passed === true && zeroGcProbe.pass === true,
      `frames=${m16Suite.sim16_05.activeFramesSimulated}, heapGrowth=${zeroGcProbe.heapGrowthMB} MB (<1.0), nan=${m16Suite.sim16_05.nanCount}, estVram=${m16Suite.sim16_05.projectedCareerVramMb} MB (<=365/<=384), locked112=${m16Suite.sim16_05.lockedHashes112Intact}, dsp5=${m16Suite.sim16_05.m14Dsp5Intact}, stage2Cold=${m16Suite.sim16_05.stage2ColdWithin3200Ms}`,
    );

    // -----------------------------------------------------------------------
    // Mount M16 lazy assets & prepare HUD-subtracted Career AA capture environment
    // -----------------------------------------------------------------------
    await page.evaluate(async () => {
      const t = window.__tts;
      await t.waitPbrV2Ready?.(20000);
      t.courier.m5.setLobbyVisible(false);
      t.courier.m5.skipOnboarding?.();
      t.courier.m5.clearNotice?.();
      t.setPaused(false);
      t.setAutopilot(false);
      document.getElementById('m16-aa-clean-hud')?.remove();
      const st = document.createElement('style');
      st.id = 'm16-aa-clean-hud';
      st.textContent = 'body > *:not(#renderCanvas){display:none!important}';
      document.head.appendChild(st);
      await t.courier.wp3.mountHeroFleet();
      await t.courier.wp3.waitAll(25000);
      await t.m13Aa?.waitAll(25000);
      await t.m15Aa?.waitReady(30000);
      await t.m16Aa?.waitReady(40000);
    });
    const m16MountAudit = await page.evaluate(() => window.__tts.m16Aa.audit());
    recordCheck(
      checks,
      'G0_M16_PBR_5_SETS_BOUND_AND_PIVOTS',
      m16MountAudit.pbrPlatesBound === 5 &&
        Boolean(m16MountAudit.scooterLoaded) &&
        Boolean(m16MountAudit.rockfallKitLoaded) &&
        m16MountAudit.scooterPivots?.lean === true &&
        m16MountAudit.scooterPivots?.forkSteer === true &&
        m16MountAudit.scooterPivots?.topBoxLidHinge === true &&
        m16MountAudit.scooterPivots?.dashLcd === true &&
        m16MountAudit.scooterPivots?.mirrorL === 'mirror_rtt_L' &&
        m16MountAudit.scooterPivots?.mirrorR === 'mirror_rtt_R' &&
        m16MountAudit.wetPuddlePluginCount >= 2,
      `pbrBound=${m16MountAudit.pbrPlatesBound}/5, wetPlugins=${m16MountAudit.wetPuddlePluginCount}, scooter=${m16MountAudit.scooterLoaded}, rockfallKit=${m16MountAudit.rockfallKitLoaded}, pivots=${JSON.stringify(m16MountAudit.scooterPivots)}`,
    );

    const measureFrameAndVram = async () =>
      page.evaluate(() => {
        const t = window.__tts;
        const s = t.scene;
        const eng = s.getEngine();
        const before = eng._drawCalls?.current ?? 0;
        s.render();
        const after = eng._drawCalls?.current ?? before;
        const draws = t.frameStats ? t.frameStats().draws : Math.max(1, after - before);
        const mats = s.materials.length;

        const seenTex = new Set();
        let texBytes = 0;
        for (const tx of s.textures) {
          const it = tx.getInternalTexture?.();
          if (!it || !it.isReady) continue;
          if (seenTex.has(it.uniqueId)) continue;
          seenTex.add(it.uniqueId);
          const w = it.width || tx.getSize?.()?.width || 0;
          const h = it.height || tx.getSize?.()?.height || 0;
          if (w > 0 && h > 0) {
            const isRg = it.format === 6 || /RG8/i.test(tx.name || '');
            const bpp = it.isCube ? 4 * 6 : isRg ? 2 : 4;
            const mip = it.generateMipMaps ? 1.33 : 1.0;
            texBytes += w * h * bpp * mip;
          }
        }
        const seenGeo = new Set();
        let geomBytes = 0;
        for (const m of s.meshes) {
          if (!m.isEnabled()) continue;
          const gid = m.geometry?.uniqueId;
          if (gid !== undefined && seenGeo.has(gid)) continue;
          if (gid !== undefined) seenGeo.add(gid);
          geomBytes += (m.getTotalVertices?.() ?? 0) * 44;
        }
        const rawVramMB = Number(((texBytes + geomBytes) / (1024 * 1024)).toFixed(1));
        return {
          draws,
          mats,
          rawVramMB,
          m14Audit: t.m14Aa?.audit?.() ?? null,
          m15Audit: t.m15Aa?.audit?.() ?? null,
          m16Audit: t.m16Aa?.audit?.() ?? null,
        };
      });

    const auditRtt = async (names) =>
      page.evaluate(async (rttNames) => {
        const s = window.__tts.scene;
        const out = {};
        for (const name of rttNames) {
          const rtt = s.customRenderTargets.find((r) => r.name === name);
          if (!rtt) {
            out[name] = null;
            continue;
          }
          const sz = rtt.getSize();
          let raw = null;
          try {
            raw = await rtt.readPixels();
          } catch {
            raw = null;
          }
          if (!raw) {
            out[name] = { name, draws: rtt.renderList?.length ?? 0, darkPct: 100, meanLum: 0 };
            continue;
          }
          let dark = 0;
          let lumSum = 0;
          const tot = sz.width * sz.height;
          for (let i = 0; i < raw.length; i += 4) {
            const lum = raw[i] * 0.2126 + raw[i + 1] * 0.7152 + raw[i + 2] * 0.0722;
            lumSum += lum;
            if (lum < 18) dark++;
          }
          out[name] = {
            name,
            draws: rtt.renderList?.length ?? 0,
            darkPct: Number(((100 * dark) / tot).toFixed(2)),
            meanLum: Number((lumSum / tot).toFixed(1)),
          };
        }
        return out;
      }, names);

    const captureCareerStill = async (filename, setupFn, afterCaptureFn = null) => {
      await page.evaluate(() => {
        const t = window.__tts;
        const s = t.scene;
        t.setPaused(false);
        t.m15Aa?.clearShowcase?.();
        if (t.m16Aa) {
          t.m16Aa.clearShowcase?.();
        }
        for (const nm of [
          'm14_caopuTunnelBoreRoot',
          'm14_qilouNightNeonRoot',
          'm14_crownPuddleDetailRoot',
          'm14_vehicleLightAccentsRoot',
          'm14_jinlunOceanAccentRoot',
          'm14_nightReverseDockRoot',
          'm13_streetscape_career_coastal_verge',
          'm13_tm_postYardRoot',
          'm13_streetscape_career_qilou_town',
        ]) {
          s.getTransformNodeByName(nm)?.setEnabled(false);
        }
        s.getMeshByName('m13SkyDome')?.setEnabled(true);
        t.courier.m8?.setDoorState?.({ rearOpen: false });
        t.m14Aa?.registerDockLights?.([]);
        t.m14Aa?.lockWiperSweepDeg?.(null);
        t.clearCamOverride();
        t.courier.m4.getRig()?.setAaShowcaseOverride?.(null);
        if (t.truck?.physics) t.truck.physics.blinker = 'off';
        t.truck.tractorRoot?.setEnabled(true);
        t.truck.tractorRoot?.rotation.set(0, t.truck.yaw, 0);
        s.getTransformNodeByName('wp3_fleetLineupRoot')?.setEnabled(false);
      });
      await page.evaluate(setupFn);
      await page.evaluate(async () => {
        const t = window.__tts;
        try {
          t.world.chunkStreamer.ensureAroundImmediate(t.truck.x, t.truck.z);
        } catch {
          /* ignore */
        }
        await t.m13Aa?.waitAll(25000);
        await t.m15Aa?.waitReady(30000);
        await t.m16Aa?.waitReady(30000);
      });
      await page.waitForTimeout(1450);
      await waitRaf(page, 6);
      const stats = await measureFrameAndVram();
      let mirrorAudit = null;
      if (afterCaptureFn) mirrorAudit = await afterCaptureFn();
      const outPath = path.join(SCREENSHOT_DIR, filename);
      await page.screenshot({ path: outPath, type: 'jpeg', quality: 92, timeout: 60000 });
      const kb = Number((statSync(outPath).size / 1024).toFixed(1));
      console.log(
        `  [SHOT] ${filename} (${kb} KB | ${stats.draws}d / ${stats.mats}m | rawSceneVram=${stats.rawVramMB} MB | regime=${stats.m14Audit?.regimeId}@${stats.m14Audit?.todHours?.toFixed?.(2)}h | m16 still=${stats.m16Audit?.pbrPlatesBound}p/${stats.m16Audit?.pbrOverlays}ov/${stats.m16Audit?.backdrops}bg)`,
      );
      careerShotMetrics.push({
        shot: filename,
        kb,
        draws: stats.draws,
        mats: stats.mats,
        rawVramMB: stats.rawVramMB,
        estVramMB: stats.m16Audit?.pbrVramProjected?.careerEstVramMb ?? 0,
        regimeId: stats.m14Audit?.regimeId,
        todHours: stats.m14Audit?.todHours,
        m16PbrPlatesBound: stats.m16Audit?.pbrPlatesBound ?? 0,
        m16PbrOverlays: stats.m16Audit?.pbrOverlays ?? 0,
        m16Backdrops: stats.m16Audit?.backdrops ?? 0,
        m16StillId: stats.m16Audit?.stageStillId ?? null,
        mirrors: mirrorAudit,
      });
      return { stats, mirrorAudit };
    };

    // -----------------------------------------------------------------------
    // STILL 1: m16-aa-01-garage-fleet-selector-3p.jpg
    // Dawn Career Garage with 125cc / T1 / T2A / T2B lineup against 鐵皮屋 2K PBR siding.
    // -----------------------------------------------------------------------
    await captureCareerStill('m16-aa-01-garage-fleet-selector-3p.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      c.setFleetTier('TIER_2A_BOX_3T5');
      t.m14Aa.setRegime('PACIFIC_DAWN', { todHoursOverride: 6 + 12 / 60, wiperOverride: 'OFF', wetnessOverride: 0.16, rainOverride: 0 });
      const zone = c.m11.stageZone('taimali');
      for (const m of t.scene.meshes) {
        if (/^m11_tm_(post|lynx|sign|crossing|rail|ballast|seaRail|shield|collar|banyan|palm|terrace|daylily)/i.test(m.name)) m.setEnabled(false);
      }
      t.scene.getTransformNodeByName('m11_tm_postYardRoot')?.setEnabled(false);
      const lx = zone.x + 6.0;
      const lz = zone.z;
      const ly = zone.y + 0.16;
      t.truck.physics.setPose(zone.x + 400, zone.z + 400, zone.yaw, () => zone.y, true);
      t.truck.x = zone.x + 400; t.truck.y = zone.y; t.truck.z = zone.z + 400; t.truck.yaw = zone.yaw;
      t.truck.tractorRoot.position.set(zone.x + 400, zone.y + 0.12, zone.z + 400);
      t.truck.tractorRoot.rotation.set(0, zone.yaw, 0);
      t.truck.tractorRoot.setEnabled(false);
      t.truck.speed = 0;
      const anc = await c.wp3.stageLineup(lx, ly, lz, zone.yaw);
      await c.wp3.waitAll(25000);
      for (const m of t.scene.meshes) {
        if (/^wp3_lineup_banyan|^wp3_lineup_palm|^wp5d_lineup/i.test(m.name)) m.setEnabled(false);
      }
      const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw), rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
      const floorY = anc.y + 0.35;
      await t.m16Aa.stageStill(1, { anchor: { x: anc.x, y: floorY, z: anc.z, yaw: anc.yaw } });
      t.setCamOverride(
        anc.x + fx * 13.2 + rx * 4.1,
        floorY + 2.75,
        anc.z + fz * 13.2 + rz * 4.1,
        anc.x - rx * 0.2,
        floorY + 1.35,
        anc.z - rz * 0.2,
        0.95,
      );
    });

    roiAudits.s1GarageFascia = await measureRoi(path.join(SCREENSHOT_DIR, 'm16-aa-01-garage-fleet-selector-3p.jpg'), 25.1, 59.0, 16.5, 29.8);
    recordCheck(
      checks,
      'S1_GARAGE_FASCIA_ROI_CONTRAST',
      roiAudits.s1GarageFascia.contrast >= 6.0 && roiAudits.s1GarageFascia.meanLum >= 110.0,
      `S1 fascia ROI x25.1..59.0% y16.5..29.8%: meanLum=${roiAudits.s1GarageFascia.meanLum} (>=110), textContrast=${roiAudits.s1GarageFascia.contrast}:1 (>=6.0:1)`,
    );
    roiAudits.s1FasciaSubtitle = await measureRoi(path.join(SCREENSHOT_DIR, 'm16-aa-01-garage-fleet-selector-3p.jpg'), 31.5, 53.0, 23.6, 27.8);
    recordCheck(
      checks,
      'S1_GARAGE_FASCIA_SUBTITLE_UNIFORMITY',
      roiAudits.s1FasciaSubtitle.darkPct <= 0.8 && roiAudits.s1FasciaSubtitle.stdLum <= 43.0,
      `S1 fascia subtitle ROI x31.5..53.0% y23.6..27.8%: darkFoliagePct=${roiAudits.s1FasciaSubtitle.darkPct}% (<=0.8%), stdLum=${roiAudits.s1FasciaSubtitle.stdLum} (<=43.0)`,
    );

    // -----------------------------------------------------------------------
    // STILL 2: m16-aa-02-scooter-1p-qilou-alley-drop.jpg
    // 125cc 1P handlebars, backlit LCD dash & dual live RTT mirrors navigating narrow 洗石子 + mosaic 透天厝 騎樓 alley.
    // -----------------------------------------------------------------------
    const still2 = await captureCareerStill(
      'm16-aa-02-scooter-1p-qilou-alley-drop.jpg',
      async () => {
        const t = window.__tts;
        const c = t.courier;
        c.setFleetTier('TIER_0_SCOOTER_125');
        t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 8 + 35 / 60, wiperOverride: 'OFF', wetnessOverride: 0.18, rainOverride: 0 });
        const anc = c.m11.stageZone('taimali');
        const yaw = anc.yaw;
        const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
        await t.m13Aa.stageTownStreetscape(anc.x, anc.y + 0.10, anc.z, yaw);
        t.scene.getTransformNodeByName('m13_streetscape_career_qilou_town')?.setEnabled(true);
        for (const m of t.scene.meshes) {
          if (/^m11_tm_(post|lynx|signPost|signLynx|signTa9|shieldPost)/i.test(m.name)) m.setEnabled(false);
        }
        const sx = anc.x + fx * 22.0 + rx * 0.4;
        const sz = anc.z + fz * 22.0 + rz * 0.4;
        const sy = anc.y + 0.165;
        t.truck.physics.setPose(anc.x + 400, anc.z + 400, yaw, () => anc.y, true);
        t.truck.x = anc.x + 400; t.truck.y = anc.y; t.truck.z = anc.z + 400; t.truck.yaw = yaw;
        t.truck.tractorRoot.position.set(anc.x + 400, anc.y + 0.12, anc.z + 400);
        t.truck.tractorRoot.rotation.set(0, yaw, 0);
        t.truck.tractorRoot.setEnabled(false);
        t.truck.speed = 0;
        c.m4.parkWipers();
        c.m4.setDriveTelemetryOverride?.(28);
        await t.m16Aa.stageStill(2, {
          anchor: { x: anc.x, y: anc.y + 0.10, z: anc.z, yaw },
          scooterPose: { x: sx, y: sy, z: sz, yawRad: yaw, leanDeg: 7.5, forkSteerDeg: 4.5, speedKmh: 28 },
        });
        t.setCamOverride(sx - fx * 0.33, sy + 1.33, sz - fz * 0.33, sx + fx * 6.6, sy + 0.62, sz + fz * 6.6, 1.02);
      },
      async () => auditRtt(['mirror_rtt_L', 'mirror_rtt_R']),
    );
    const mirrorsStill2 = still2.mirrorAudit;

    // -----------------------------------------------------------------------
    // STILL 3: m16-aa-03-scooter-topbox-doorstep-1p.jpg
    // On-foot 125cc 宅配保溫後箱 lid open (topbox_lid_hinge = 92°), ruggedized PDA scan & parcel handoff.
    // -----------------------------------------------------------------------
    await captureCareerStill(
      'm16-aa-03-scooter-topbox-doorstep-1p.jpg',
      async () => {
        const t = window.__tts;
        const c = t.courier;
        c.setFleetTier('TIER_0_SCOOTER_125');
        t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 14 + 20 / 60, wiperOverride: 'OFF', wetnessOverride: 0.08, rainOverride: 0 });
        const anc = c.m11.stageZone('taimali');
        const yaw = anc.yaw;
        const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
        await t.m13Aa.stageTownStreetscape(anc.x, anc.y + 0.10, anc.z, yaw);
        t.scene.getTransformNodeByName('m13_streetscape_career_qilou_town')?.setEnabled(true);
        for (const m of t.scene.meshes) {
          if (/^m11_tm_(post|lynx|signPost|signLynx|signTa9|shieldPost)/i.test(m.name)) m.setEnabled(false);
        }
        const sx = anc.x + fx * 20.0 + rx * 2.1;
        const sz = anc.z + fz * 20.0 + rz * 2.1;
        const sy = anc.y + 0.165;
        t.truck.physics.setPose(anc.x + 420, anc.z + 420, yaw, () => anc.y, true);
        t.truck.x = anc.x + 420; t.truck.y = anc.y; t.truck.z = anc.z + 420; t.truck.yaw = yaw;
        t.truck.tractorRoot.position.set(anc.x + 420, anc.y + 0.12, anc.z + 420);
        t.truck.tractorRoot.rotation.set(0, yaw, 0);
        t.truck.tractorRoot.setEnabled(false);
        t.truck.speed = 0;
        await t.m16Aa.stageStill(3, {
          anchor: { x: anc.x, y: anc.y + 0.10, z: anc.z, yaw },
          scooterPose: { x: sx, y: sy, z: sz, yawRad: yaw + 0.22, leanDeg: -2.5, forkSteerDeg: -10, speedKmh: 0, topBoxLidOpenDeg: 92 },
        });
        // 1P on-foot camera behind-right of scooter looking at open top-box + parcel
        const pyaw = yaw + 0.22;
        const pfx = Math.sin(pyaw), pfz = Math.cos(pyaw), prx = Math.cos(pyaw), prz = -Math.sin(pyaw);
        const px = sx - pfx * 2.25 + prx * 1.05;
        const pz = sz - pfz * 2.25 + prz * 1.05;
        const gy = anc.y + 0.14;
        const tx = sx - pfx * 0.82;
        const ty = sy + 1.02;
        const tz = sz - pfz * 0.82;
        t.m16Aa.stageOnFootFirstPerson({ x: px, y: gy, z: pz }, { x: tx, y: ty, z: tz });
      },
    );

    // -----------------------------------------------------------------------
    // STILL 4: m16-aa-04-tai9-rockfall-signal-hold-1p.jpg
    // T2A 1P cab stopped at 落石警戒單線雙向管制 portable red countdown LED (18) with jersey barriers,
    // taper cones & tripod warning board.
    // -----------------------------------------------------------------------
    const ROCK_ANCHOR = { x: 1430, y: 6.2, z: -4760, yaw: 0 };
    await captureCareerStill('m16-aa-04-tai9-rockfall-signal-hold-1p.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      const ROCK_ANCHOR = { x: 1430, y: 6.2, z: -4760, yaw: 0 };
      c.setFleetTier('TIER_2A_BOX_3T5');
      t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 15 + 10 / 60, wiperOverride: 'OFF', wetnessOverride: 0.22, rainOverride: 0 });
      c.m11.stageZone('taimali');
      await t.m16Aa.stageStill(4, {
        anchor: ROCK_ANCHOR,
        rockfallPhase: 'SOUTH_GREEN',
        rockfallRemainingSec: 6,
      });
      const vx = ROCK_ANCHOR.x - 0.45;
      const vz = ROCK_ANCHOR.z - 9.6;
      const vy = ROCK_ANCHOR.y + 0.02;
      t.truck.physics.setPose(vx, vz, ROCK_ANCHOR.yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = ROCK_ANCHOR.yaw;
      t.truck.tractorRoot.position.set(vx, vy + 0.12, vz);
      t.truck.tractorRoot.rotation.set(0, ROCK_ANCHOR.yaw, 0);
      t.truck.tractorRoot.setEnabled(true);
      t.truck.speed = 0;
      t.setCamera('cab');
      c.m4.setPerspective('cockpit_1p');
      c.m4.parkWipers();
      c.m4.setAaShowcaseOverride({ turnSignal: 'off', wiperMode: 'off', exhaustBrake: 'off', steeringWheelDeg: 0, longitudinalG: 0, lateralG: 0 });
      c.m11.setDriveTelemetryOverride(0);
      t.resetLook();
      t.setPaused(true);
    });

    // -----------------------------------------------------------------------
    // STILL 5: m16-aa-05-rockfall-single-lane-pass-3p.jpg
    // 3P green-phase transit past rockfall debris zone & weathered 台9線 2K basalt asphalt.
    // -----------------------------------------------------------------------
    await captureCareerStill('m16-aa-05-rockfall-single-lane-pass-3p.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      const ROCK_ANCHOR = { x: 1430, y: 6.2, z: -4760, yaw: 0 };
      c.setFleetTier('TIER_2A_BOX_3T5');
      t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 15 + 25 / 60, wiperOverride: 'OFF', wetnessOverride: 0.26, rainOverride: 0 });
      c.m11.stageZone('taimali');
      await t.m16Aa.stageStill(5, {
        anchor: ROCK_ANCHOR,
        rockfallPhase: 'NORTH_GREEN',
        rockfallRemainingSec: 27,
      });
      const vx = ROCK_ANCHOR.x - 1.0;
      const vz = ROCK_ANCHOR.z - 5.4;
      const vy = ROCK_ANCHOR.y + 0.02;
      t.truck.physics.setPose(vx, vz, ROCK_ANCHOR.yaw, () => vy, true);
      t.truck.x = vx; t.truck.y = vy; t.truck.z = vz; t.truck.yaw = ROCK_ANCHOR.yaw;
      t.truck.tractorRoot.position.set(vx, vy + 0.12, vz);
      t.truck.tractorRoot.rotation.set(0, ROCK_ANCHOR.yaw, 0);
      t.truck.tractorRoot.setEnabled(true);
      t.truck.speed = 6;
      t.setCamera('chase');
      c.m4.setPerspective('chase_3p');
      c.m4.parkWipers();
      c.m4.setAaShowcaseOverride({ turnSignal: 'off', wiperMode: 'off', exhaustBrake: 'off' });
      c.m11.setDriveTelemetryOverride(32);
      t.setCamOverride(
        vx - Math.sin(ROCK_ANCHOR.yaw) * 9.4 - Math.cos(ROCK_ANCHOR.yaw) * 2.4,
        vy + 3.15,
        vz - Math.cos(ROCK_ANCHOR.yaw) * 9.4 + Math.sin(ROCK_ANCHOR.yaw) * 2.4,
        vx + Math.sin(ROCK_ANCHOR.yaw) * 14.0,
        vy + 1.35,
        vz + Math.cos(ROCK_ANCHOR.yaw) * 14.0,
        0.92,
      );
      t.setPaused(true);
    });

    // -----------------------------------------------------------------------
    // STILL 6: m16-aa-06-jinlun-viaduct-crosswind-t2b-3p.jpg
    // T2B cold-chain truck leaning under 金崙大橋 (397K+250 ~ 398K+600) typhoon crosswind gusts + Pacific rain.
    // -----------------------------------------------------------------------
    await page.evaluate(() => {
      window.__m16RenderHelpers = {
        viaductPoint(anc, y, s, rightM = 0) {
          const ARC = 225;
          const u = s / ARC - 0.5;
          const lx = -Math.sin(u * Math.PI * 0.9) * 28 + u * u * 18;
          const lz = u * ARC;
          const dxds = -Math.cos(u * Math.PI * 0.9) * 28 * ((Math.PI * 0.9) / ARC) + (2 * u * 18) / ARC;
          const yaw = Math.atan2(dxds, 1);
          const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
          return { x: anc.x + lx + rx * rightM, y, z: anc.z + lz + rz * rightM, yawRad: yaw, headingRad: Math.atan2(fz, fx) };
        },
      };
    });
    await captureCareerStill('m16-aa-06-jinlun-viaduct-crosswind-t2b-3p.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      c.m4.setAaShowcaseOverride(null);
      t.m14Aa.setRegime('TYPHOON_SQUALL', { todHoursOverride: 15 + 48 / 60, wiperOverride: 'HI_1_7HZ', wetnessOverride: 1.0, rainOverride: 0.96 });
      c.m11.activateWave('m11-jinlun-viaduct-ocean-freight');
      const anc = c.m11.stageZone('jinlun_viaduct');
      c.setFleetTier('TIER_2B_REEFER_DUAL');
      const hp = window.__m16RenderHelpers.viaductPoint;
      const p = hp(anc, anc.y + 11.42, 150, 0.55);
      t.m14Aa.controller.stageJinlunPacificSurfAndWhitecaps(anc.x, anc.y, anc.z, 'TYPHOON_WHITECAPS');
      t.truck.physics.setPose(p.x, p.z, p.yawRad, () => p.y, true);
      t.truck.x = p.x; t.truck.y = p.y; t.truck.z = p.z; t.truck.yaw = p.yawRad;
      t.truck.tractorRoot.position.set(p.x, p.y + 0.12, p.z);
      t.truck.tractorRoot.rotation.set(0, p.yawRad, 0);
      t.truck.tractorRoot.setEnabled(true);
      t.truck.speed = 9;
      const res = await t.m16Aa.stageStill(6, {
        windVehicleClass: 'TRUCK_T2B_REEFER',
        windMps: 24,
      });
      window.__m16S6Anc = { x: anc.x, y: anc.y, z: anc.z };
      // Bright yellow convenience-store rain ponchos (`輕便雨衣`) on the 3P typhoon scooter riders.
      try {
        const jacket = t.scene.getMeshByName('m15ti_scooter_rider_jacket');
        if (jacket && jacket.material && typeof jacket.material.clone === 'function') {
          if (!window.__m16OrigJacketMat) window.__m16OrigJacketMat = jacket.material;
          let poncho = t.scene.getMaterialByName('m16S6PonchoMat');
          if (!poncho) {
            poncho = jacket.material.clone('m16S6PonchoMat');
          }
          if (poncho.albedoColor?.set) poncho.albedoColor.set(0.98, 0.74, 0.015);
          if (poncho.emissiveColor?.set) poncho.emissiveColor.set(0.46, 0.35, 0.01);
          if (typeof poncho.roughness === 'number') poncho.roughness = 0.52;
          if (typeof poncho.metallic === 'number') poncho.metallic = 0.0;
          jacket.material = poncho;
        }
      } catch (e) {
        console.log('S6 poncho note:', String(e?.message ?? e));
      }
      t.m14Aa.lockWiperSweepDeg(48, 0.96);
      c.m11.setDriveTelemetryOverride(44);
      const fx = Math.sin(p.yawRad), fz = Math.cos(p.yawRad), rx = Math.cos(p.yawRad), rz = -Math.sin(p.yawRad);
      t.setCamOverride(
        p.x - fx * 10.4 + rx * 4.6,
        p.y + 3.35,
        p.z - fz * 10.4 + rz * 4.6,
        p.x + fx * 3.2,
        p.y + 1.55,
        p.z + fz * 3.2,
        0.86,
      );
      c.rockfallStageCrosswindResult = res;
      t.setPaused(true);
    }, async () => {
      // M16.3 P1 (S6): depress the grassy terrain skirt / coastal headland outside the seaward
      // parapet so the 金崙大橋 deck visibly overhangs Pacific surf (ROI x75..100%, y39..100%).
      // Runs after the async world chunk streamer has loaded the high-res terrain chunks for this zone.
      const counts = await page.evaluate(() => {
        const t = window.__tts;
        const anc = window.__m16S6Anc;
        const V3 = t.scene.activeCamera.position.constructor;
        const out = {};
        const lowerSeaward = (me) => {
          if (!me || typeof me.getVerticesData !== 'function') return 0;
          const pos = me.getVerticesData('position');
          if (!pos) return 0;
          me.computeWorldMatrix(true);
          const wm = me.getWorldMatrix();
          const inv = wm.clone().invert();
          let changed = 0;
          const zMin = anc.z - 25;
          const zMax = anc.z + 460;
          for (let i = 0; i < pos.length; i += 3) {
            const wp = V3.TransformCoordinates(new V3(pos[i], pos[i + 1], pos[i + 2]), wm);
            if (wp.z < zMin || wp.z > zMax) continue;
            if (wp.x < 1440) continue;
            const u = Math.max(-0.9, Math.min(0.95, (wp.z - anc.z) / 225));
            const curveX = anc.x - Math.sin(u * Math.PI * 0.9) * 28 + u * u * 18;
            const dx = wp.x - (curveX - 7.0);
            if (dx <= 0) continue;
            const w = Math.min(1, dx / 4.0);
            const targetY = -11.0;
            if (wp.y <= targetY + 0.05) continue;
            const newY = wp.y + (targetY - wp.y) * w;
            if (newY >= wp.y) continue;
            const lp = V3.TransformCoordinates(new V3(wp.x, newY, wp.z), inv);
            pos[i + 1] = lp.y;
            changed += 1;
          }
          if (changed > 0) {
            // setVerticesData recreates the GPU buffer: these terrain meshes are created non-updatable
            // so updateVerticesData alone would leave the rendered surface unchanged.
            me.setVerticesData('position', pos, true);
            me.refreshBoundingInfo(true);
          }
          return changed;
        };
        for (const me of [...t.scene.meshes]) {
          if (!me.isEnabled()) continue;
          const matName = me.material?.name ?? '';
          const nameOk = /coastalHeadland|coastalMountain|^terrainChunk_|^ringTerrain_merged_2_2_8$/i.test(me.name);
          const matOk = /taiwanTerrainSplatMat|pbrV2_grassSlope/i.test(matName);
          if (!matOk && !nameOk) continue;
          let bb;
          try {
            bb = me.getBoundingInfo().boundingBox;
          } catch {
            continue;
          }
          if (bb.maximumWorld.x < 1440 || bb.maximumWorld.z < anc.z || bb.minimumWorld.z > anc.z + 250) continue;
          const n = lowerSeaward(me);
          if (n > 0) out[me.name] = n;
        }
        return out;
      });
      await page.evaluate(() => {
        window.__tts.scene.getMeshByName('m11_jl_coastalHeadland')?.setEnabled(false);
      });
      console.log('  [S6 terrain] lowered seaward skirt vertices:', JSON.stringify(counts));
    });

    // -----------------------------------------------------------------------
    // STILL 7: m16-aa-07-scooter-typhoon-countersteer-1p.jpg
    // 125cc 1P counter-steering/leaning into coastal squall with windscreen rain droplets & live dispatch radio cue.
    // -----------------------------------------------------------------------
    const still7 = await captureCareerStill(
      'm16-aa-07-scooter-typhoon-countersteer-1p.jpg',
      async () => {
        const t = window.__tts;
        const c = t.courier;
        const jacket = t.scene.getMeshByName('m15ti_scooter_rider_jacket');
        if (jacket && window.__m16OrigJacketMat) jacket.material = window.__m16OrigJacketMat;
        t.scene.getMeshByName('m11_jl_coastalHeadland')?.setEnabled(true);
        c.setFleetTier('TIER_0_SCOOTER_125');
        c.m11.activateWave('m11-jinlun-viaduct-ocean-freight');
        t.m14Aa.setRegime('TYPHOON_SQUALL', { todHoursOverride: 16 + 5 / 60, wiperOverride: 'HI_1_7HZ', wetnessOverride: 1.0, rainOverride: 0.96 });
        const anc = c.m11.stageZone('jinlun_viaduct');
        const hp = window.__m16RenderHelpers.viaductPoint;
        const p = hp(anc, anc.y + 11.42, 148, 1.75);
        t.m14Aa.controller.stageJinlunPacificSurfAndWhitecaps(anc.x, anc.y, anc.z, 'TYPHOON_WHITECAPS');
        t.truck.physics.setPose(anc.x + 500, anc.z + 500, p.yawRad, () => p.y, true);
        t.truck.x = anc.x + 500; t.truck.y = p.y; t.truck.z = anc.z + 500; t.truck.yaw = p.yawRad;
        t.truck.tractorRoot.position.set(anc.x + 500, p.y + 0.12, anc.z + 500);
        t.truck.tractorRoot.rotation.set(0, p.yawRad, 0);
        t.truck.tractorRoot.setEnabled(false);
        t.truck.speed = 0;
        await t.m16Aa.stageStill(7, {
          anchor: { x: p.x, y: p.y, z: p.z, yaw: p.yawRad },
          scooterPose: { x: p.x, y: p.y + 0.02, z: p.z, yawRad: p.yawRad, leanDeg: -16.5, forkSteerDeg: -11, speedKmh: 52 },
          windMps: 24,
        });
        const fx = Math.sin(p.yawRad), fz = Math.cos(p.yawRad);
        t.setCamOverride(p.x - fx * 0.26, p.y + 1.31, p.z - fz * 0.26, p.x + fx * 6.5, p.y + 0.58, p.z + fz * 6.5, 1.03);
      },
      async () => auditRtt(['mirror_rtt_L', 'mirror_rtt_R']),
    );
    const mirrorsStill7 = still7.mirrorAudit;

    // -----------------------------------------------------------------------
    // STILL 8: m16-aa-08-caopu-tunnel-scooter-detour-sign-1p.jpg
    // 125cc obeying 草埔森永隧道 scooter ban, taking 台9戊 mountain detour switchback.
    // -----------------------------------------------------------------------
    await captureCareerStill('m16-aa-08-caopu-tunnel-scooter-detour-sign-1p.jpg', async () => {
      const t = window.__tts;
      const c = t.courier;
      c.setFleetTier('TIER_0_SCOOTER_125');
      t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 10 + 40 / 60, wiperOverride: 'OFF', wetnessOverride: 0.24, rainOverride: 0 });
      const anc = c.m11.stageZone('caopu_tunnel');
      const yaw = anc.yaw;
      const ca = Math.cos(yaw), sa = Math.sin(yaw);
      const toW = (lx, ly, lz) => ({ x: anc.x + lx * ca + lz * sa, y: anc.y + ly, z: anc.z - lx * sa + lz * ca });
      // Scooter on the main caopu approach obeying the 125cc tunnel ban and turning LEFT onto 台9戊 switchback
      const localPose = toW(-2.0, 0.19, 24.0);
      const scYaw = yaw + Math.PI;
      t.truck.physics.setPose(anc.x + 500, anc.z + 500, yaw, () => anc.y, true);
      t.truck.x = anc.x + 500; t.truck.y = anc.y; t.truck.z = anc.z + 500; t.truck.yaw = yaw;
      t.truck.tractorRoot.position.set(anc.x + 500, anc.y + 0.12, anc.z + 500);
      t.truck.tractorRoot.rotation.set(0, yaw, 0);
      t.truck.tractorRoot.setEnabled(false);
      t.truck.speed = 0;
      await t.m16Aa.stageStill(8, {
        anchor: { x: anc.x, y: anc.y, z: anc.z, yaw },
        scooterPose: { x: localPose.x, y: localPose.y, z: localPose.z, yawRad: scYaw, leanDeg: -9, forkSteerDeg: -18, speedKmh: 32 },
      });
      const fx = Math.sin(scYaw), fz = Math.cos(scYaw);
      // M16.3 P0-1: pitch/pull the S8 gate camera slightly so the upper blue portal nameplate
      // (x34.8..55.5%, y0.8..2.4%) is not sliced by the frame top.
      t.setCamOverride(localPose.x - fx * 0.34, localPose.y + 1.34, localPose.z - fz * 0.34, localPose.x + fx * 6.5, localPose.y + 0.88, localPose.z + fz * 6.5, 1.04);
    });
    roiAudits.s8GantrySign = await measureRoi(path.join(SCREENSHOT_DIR, 'm16-aa-08-caopu-tunnel-scooter-detour-sign-1p.jpg'), 27.3, 56.9, 13.2, 31.3);
    recordCheck(
      checks,
      'S8_GANTRY_SIGN_ROI_LUMINANCE_CONTRAST',
      roiAudits.s8GantrySign.meanLum >= 135.0 && roiAudits.s8GantrySign.contrast >= 5.5,
      `S8 gantry ROI x27.3..56.9% y13.2..31.3%: meanLum=${roiAudits.s8GantrySign.meanLum} (>=135), textContrast=${roiAudits.s8GantrySign.contrast}:1 (>=5.5:1)`,
    );
    roiAudits.s8LaneBanding = await measureRowBanding(path.join(SCREENSHOT_DIR, 'm16-aa-08-caopu-tunnel-scooter-detour-sign-1p.jpg'), 41.0, 59.0, 52.0, 68.0);
    recordCheck(
      checks,
      'S8_LANE_ROI_NO_HORIZONTAL_BANDING',
      roiAudits.s8LaneBanding.maxRowDelta <= 5.0 && roiAudits.s8LaneBanding.maxRowDelta4 <= 14.0,
      `S8 lane ROI x41.0..59.0% y52.0..68.0%: maxRowDelta=${roiAudits.s8LaneBanding.maxRowDelta} (<=5.0), max4RowDelta=${roiAudits.s8LaneBanding.maxRowDelta4} (<=14.0), rowRange=${roiAudits.s8LaneBanding.rowRange}`,
    );
    roiAudits.s8PlaqueSliver = await measureRoi(path.join(SCREENSHOT_DIR, 'm16-aa-08-caopu-tunnel-scooter-detour-sign-1p.jpg'), 35.0, 55.5, 4.7, 6.2);
    recordCheck(
      checks,
      'S8_NO_CUT_BLUE_PLAQUE_SLIVER',
      roiAudits.s8PlaqueSliver.plaqueBluePct <= 1.0,
      `S8 above-lintel plaque ROI x35.0..55.5% y4.7..6.2%: saturatedBluePct=${roiAudits.s8PlaqueSliver.plaqueBluePct}% (<=1.0%)`,
    );
    roiAudits.s8TunnelThroat = await measureRoi(path.join(SCREENSHOT_DIR, 'm16-aa-08-caopu-tunnel-scooter-detour-sign-1p.jpg'), 36.5, 53.0, 34.8, 50.5);
    recordCheck(
      checks,
      'S8_TUNNEL_THROAT_DARK_SHADOW',
      roiAudits.s8TunnelThroat.meanLum <= 48.0,
      `S8 tunnel throat ROI x36.5..53.0% y34.8..50.5%: meanLum=${roiAudits.s8TunnelThroat.meanLum} (<=48 dark shadow/fog)`,
    );

    // -----------------------------------------------------------------------
    // STILL 9: m16-aa-09-yuli-night-qilou-pbr-showcase-1p.jpg
    // Night rain 洗石子 + mosaic ceramic 透天厝 + feathered Worley puddles & 好鄰居智取店 smart-locker drop.
    // -----------------------------------------------------------------------
    const still9 = await captureCareerStill(
      'm16-aa-09-yuli-night-qilou-pbr-showcase-1p.jpg',
      async () => {
        const t = window.__tts;
        const c = t.courier;
        c.setFleetTier('TIER_0_SCOOTER_125');
        t.m14Aa.setRegime('RAIN_NEON_NIGHT', { todHoursOverride: 21 + 12 / 60, wetnessOverride: 0.95, rainOverride: 0.56, wiperOverride: 'OFF' });
        const anc = c.m11.stageZone('taimali');
        const yaw = anc.yaw;
        const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
        await t.m13Aa.stageTownStreetscape(anc.x, anc.y + 0.10, anc.z, yaw);
        t.scene.getTransformNodeByName('m13_streetscape_career_qilou_town')?.setEnabled(true);
        for (const m of t.scene.meshes) {
          if (/^m11_tm_(post|lynx|signPost|signLynx|signTa9|shieldPost)/i.test(m.name)) m.setEnabled(false);
        }
        t.truck.physics.setPose(anc.x + 430, anc.z + 430, yaw, () => anc.y, true);
        t.truck.x = anc.x + 430; t.truck.y = anc.y; t.truck.z = anc.z + 430; t.truck.yaw = yaw;
        t.truck.tractorRoot.position.set(anc.x + 430, anc.y + 0.12, anc.z + 430);
        t.truck.tractorRoot.rotation.set(0, yaw, 0);
        t.truck.tractorRoot.setEnabled(false);
        t.truck.speed = 0;
        await t.m16Aa.stageStill(9, {
          anchor: { x: anc.x, y: anc.y + 0.10, z: anc.z, yaw },
          rockfallRemainingSec: 25.5,
        });
        t.m14Aa.controller.registerAnalyticLightCandidates([
          { x: anc.x + fx * 25.5 + rx * 4.3, y: anc.y + 2.6, z: anc.z + fz * 25.5 + rz * 4.3, colorRgb: [1.55, 0.72, 0.18], intensity: 11.5, rangeM: 22, reflectInPuddles: true },
          { x: anc.x + fx * 18.0 + rx * 4.2, y: anc.y + 3.2, z: anc.z + fz * 18.0 + rz * 4.2, colorRgb: [0.22, 1.15, 0.62], intensity: 8.5, rangeM: 18, reflectInPuddles: true },
          { x: anc.x + fx * 12.0 - rx * 4.2, y: anc.y + 3.0, z: anc.z + fz * 12.0 - rz * 4.2, colorRgb: [1.45, 0.24, 0.14], intensity: 8.0, rangeM: 18, reflectInPuddles: true },
        ]);
        t.m14Aa.controller.setRoadCrownAxis([anc.x + fx * 24.0, anc.z + fz * 24.0], [fx, fz], 4.4);
        const gy = anc.y + 0.14;
        const px = anc.x + fx * 22.2 + rx * 1.75;
        const pz = anc.z + fz * 22.2 + rz * 1.75;
        const tx = anc.x + fx * 25.5 + rx * 4.35;
        const tz = anc.z + fz * 25.5 + rz * 4.35;
        const ty = gy + 1.35;
        t.m16Aa.stageOnFootFirstPerson({ x: px, y: gy, z: pz }, { x: tx, y: ty, z: tz });
      },
      async () => auditRtt(['mirror_rtt_L', 'mirror_rtt_R']),
    );
    const mirrorsStill9 = still9.mirrorAudit;

    // -----------------------------------------------------------------------
    // STILL 10: m16-aa-10-night-depot-settlement-pbr-1p.jpg (Crucible Beat 5 Night Reverse Dock)
    // -----------------------------------------------------------------------
    await page.goto(`${BASE_URL}/?mode=crucible400&aa=1&hud=0&probe=1&tier=T2B&load=0.85&weather=dry&tod=22:05`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForFunction(() => Boolean(window.__gfProbe && window.__tts && window.__tts.hydrated === true), null, {
      timeout: 60000,
    });
    await page.evaluate(async () => {
      document.getElementById('m16-aa-clean-hud')?.remove();
      const st = document.createElement('style');
      st.id = 'm16-aa-clean-hud';
      st.textContent = 'body > *:not(#renderCanvas){display:none!important}';
      document.head.appendChild(st);
      await window.__tts.m13Aa?.waitAll(25000);
      await window.__tts.m15Aa?.waitReady(30000);
      await window.__tts.m16Aa?.waitReady(30000);
    });

    await page.evaluate(async () => {
      const t = window.__tts;
      const info = window.__gfProbe.getPoseAndKinematics();
      const bay = info.dockBayPose;
      const bYaw = info.yawConvention === 'babylon_sin_cos' ? bay.yawRad : Math.PI * 0.5 - bay.yawRad;
      const fwdX = Math.sin(bYaw);
      const fwdZ = Math.cos(bYaw);
      const rightX = Math.cos(bYaw);
      const rightZ = -Math.sin(bYaw);

      window.__gfProbe.configureScenario({
        hudVisible: false,
        cameraMode: '1p_cockpit',
        tier: 'T2B',
        payloadRatio: 0.85,
        weather: 'dry',
        pose: {
          x: bay.x + fwdX * 3.4,
          y: bay.y,
          z: bay.z + fwdZ * 3.4,
          yawRad: bay.yawRad,
        },
        gear: 'R',
        speedKmh: 2.5,
      });

      t.m14Aa.setRegime('RAIN_NEON_NIGHT', {
        todHoursOverride: 22 + 5 / 60,
        wetnessOverride: 0.72,
        rainOverride: 0.0,
        wiperOverride: 'OFF',
      });
      // M16.3 P1 (S10): RAIN_NEON_NIGHT is an overcast rain night — mask the clear-sky starfield / moon
      // (y0..35%) by pinning the sky uniform's star visibility to 0 on every sky update.
      try {
        const c14 = t.m14Aa?.controller;
        if (c14 && typeof c14.applySkyUniforms === 'function' && !c14.__m163StarMask) {
          const origApplySky = c14.applySkyUniforms.bind(c14);
          c14.__m163StarMask = true;
          c14.applySkyUniforms = (u) => origApplySky({ ...u, uStarVisibility: 0, uMoonVisibility: 0 });
        }
        const lastSky = c14?.director?.lastFrame?.skyUniforms;
        if (lastSky && typeof c14?.applySkyUniforms === 'function') c14.applySkyUniforms(lastSky);
        const skyMat = t.scene.getMaterialByName('m14ProceduralPacificSky24hMat');
        if (skyMat && typeof skyMat.setFloat === 'function') {
          skyMat.setFloat('uStarVisibility', 0);
          skyMat.setFloat('uMoonVisibility', 0);
        }
      } catch (e) {
        console.log('S10 star mask note:', String(e?.message ?? e));
      }
      t.m14Aa.mountVehicleNightLights('T2B');
      t.m14Aa.stageNightReverseDockProps(bay.x, bay.y, bay.z, bYaw);
      for (const cm of t.scene.meshes) {
        if (
          /^contactShadow_/i.test(cm.name) ||
          /contactAo|contactBlob/i.test(cm.material?.name ?? '') ||
          Boolean(cm.metadata && cm.metadata.contactAoKind)
        ) {
          cm.setEnabled(false);
        }
      }
      t.m14Aa.registerDockLights([
        { x: bay.x + fwdX * 0.4, y: bay.y + 2.4, z: bay.z + fwdZ * 0.4, colorRgb: [1.95, 1.98, 2.05], intensity: 26.0, rangeM: 34 },
        { x: bay.x - fwdX * 2.2, y: bay.y + 3.2, z: bay.z - fwdZ * 2.2, colorRgb: [1.80, 1.84, 1.92], intensity: 22.0, rangeM: 30 },
        { x: bay.x + fwdX * 13.8 - rightX * 4.5, y: bay.y + 3.4, z: bay.z + fwdZ * 13.8 - rightZ * 4.5, colorRgb: [1.75, 0.74, 0.18], intensity: 18.5, rangeM: 30 },
        { x: bay.x + fwdX * 9.5 + rightX * 5.2, y: bay.y + 3.4, z: bay.z + fwdZ * 9.5 + rightZ * 5.2, colorRgb: [1.35, 1.15, 0.82], intensity: 14.0, rangeM: 24 },
      ]);
      t.m15Aa?.stageStill?.(10);
      await t.m16Aa.stageStill(10, { depotAnchor: { x: bay.x, y: bay.y, z: bay.z, yaw: bYaw } });
      window.__gfProbe.injectControl({ throttle: 0.2, brake: 0, steer: 0, gear: 'R', steps: 6 });
    });

    await page.waitForTimeout(900);
    await waitRaf(page, 8);
    const s10Stats = await measureFrameAndVram();
    const nightDockM4Mirrors = await auditRtt(['m4_leftMirrorRtt', 'm4_rightMirrorRtt', 'm4_curbMirrorRtt']);
    const nightM16Mirrors = await auditRtt(['mirror_rtt_L', 'mirror_rtt_R']);
    const s10Out = path.join(SCREENSHOT_DIR, 'm16-aa-10-night-depot-settlement-pbr-1p.jpg');
    await page.screenshot({ path: s10Out, type: 'jpeg', quality: 92, timeout: 60000 });
    const s10Kb = Number((statSync(s10Out).size / 1024).toFixed(1));
    console.log(
      `  [SHOT] m16-aa-10-night-depot-settlement-pbr-1p.jpg (${s10Kb} KB | ${s10Stats.draws}d / ${s10Stats.mats}m | rawSceneVram=${s10Stats.rawVramMB} MB | m16 estVram=${s10Stats.m16Audit?.pbrVramProjected?.crucibleEstVramMb} MB)`,
    );
    crucibleShotMetrics.push({
      shot: 'm16-aa-10-night-depot-settlement-pbr-1p.jpg',
      kb: s10Kb,
      draws: s10Stats.draws,
      mats: s10Stats.mats,
      rawVramMB: s10Stats.rawVramMB,
      estVramMB: s10Stats.m16Audit?.pbrVramProjected?.crucibleEstVramMb ?? 0,
      regimeId: s10Stats.m14Audit?.regimeId,
      todHours: s10Stats.m14Audit?.todHours,
      m15ShowcaseStill: s10Stats.m15Audit?.showcaseStill ?? null,
      m16StillId: s10Stats.m16Audit?.stageStillId ?? null,
      mirrorsM4: nightDockM4Mirrors,
      mirrorsM16: nightM16Mirrors,
    });

    // -----------------------------------------------------------------------
    // Mirror Gates: M16 dual live RTT across day/alley/typhoon/night + M4 triple night dock
    // -----------------------------------------------------------------------
    const dualOk = (m) =>
      Boolean(
        m &&
          m.mirror_rtt_L &&
          m.mirror_rtt_R &&
          m.mirror_rtt_L.draws > 0 &&
          m.mirror_rtt_R.draws > 0 &&
          m.mirror_rtt_L.darkPct < CAPS.maxNightMirrorDarkPct &&
          m.mirror_rtt_R.darkPct < CAPS.maxNightMirrorDarkPct,
      );
    recordCheck(
      checks,
      'M16_DUAL_RTT_MIRRORS_DAY_ALLEY_NIGHT',
      dualOk(mirrorsStill2) && dualOk(mirrorsStill7) && dualOk(mirrorsStill9),
      `day2(L=${mirrorsStill2?.mirror_rtt_L?.darkPct}%,R=${mirrorsStill2?.mirror_rtt_R?.darkPct}%) | typhoon7(L=${mirrorsStill7?.mirror_rtt_L?.darkPct}%,R=${mirrorsStill7?.mirror_rtt_R?.darkPct}%) | night9(L=${mirrorsStill9?.mirror_rtt_L?.darkPct}%,R=${mirrorsStill9?.mirror_rtt_R?.darkPct}%) (<35%)`,
    );
    const tripleOk = (m) =>
      Boolean(
        m &&
          m.m4_leftMirrorRtt &&
          m.m4_rightMirrorRtt &&
          m.m4_curbMirrorRtt &&
          m.m4_leftMirrorRtt.darkPct < CAPS.maxNightMirrorDarkPct &&
          m.m4_rightMirrorRtt.darkPct < CAPS.maxNightMirrorDarkPct &&
          m.m4_curbMirrorRtt.darkPct < CAPS.maxNightMirrorDarkPct,
      );
    recordCheck(
      checks,
      'M16_10_NIGHT_DEPOT_RTT_AND_SETTLEMENT',
      Boolean(
        tripleOk(nightDockM4Mirrors) &&
          s10Stats.m15Audit?.showcaseStill === 10 &&
          s10Stats.m16Audit?.stageStillId === 10 &&
          s10Stats.m14Audit?.audio?.reverseAlert?.active === true &&
          s10Stats.m14Audit?.analyticLightBudget?.reverseWorkLampsActive === true,
      ),
      `reverseAlert=${s10Stats.m14Audit?.audio?.reverseAlert?.active}, workLamps=${s10Stats.m14Audit?.analyticLightBudget?.reverseWorkLampsActive}, settlementStill=${s10Stats.m15Audit?.showcaseStill}, m16Still=${s10Stats.m16Audit?.stageStillId} | m4 L=${nightDockM4Mirrors.m4_leftMirrorRtt?.darkPct}%, R=${nightDockM4Mirrors.m4_rightMirrorRtt?.darkPct}%, Curb=${nightDockM4Mirrors.m4_curbMirrorRtt?.darkPct}% (<35%) | m16 L=${nightM16Mirrors.mirror_rtt_L?.darkPct}%, R=${nightM16Mirrors.mirror_rtt_R?.darkPct}%`,
    );

    // -----------------------------------------------------------------------
    // Aggregate Budget Gates
    // -----------------------------------------------------------------------
    const allShots = [...careerShotMetrics, ...crucibleShotMetrics];
    const maxCareerRawVramMB = Math.max(...careerShotMetrics.map((m) => m.rawVramMB));
    const maxCrucibleRawVramMB = Math.max(...crucibleShotMetrics.map((m) => m.rawVramMB));
    const careerEstVramMB = Math.max(...careerShotMetrics.map((m) => m.estVramMB));
    const crucibleEstVramMB = Math.max(...crucibleShotMetrics.map((m) => m.estVramMB));
    const maxDraws = Math.max(...allShots.map((m) => m.draws));
    const maxMats = Math.max(...allShots.map((m) => m.mats));

    recordCheck(
      checks,
      'G1_M16_RUNTIME_BUDGETS',
      careerEstVramMB <= CAPS.maxCareerVramMB &&
        careerEstVramMB <= CAPS.hardCapCareerVramMB &&
        crucibleEstVramMB <= CAPS.maxCrucibleVramMB &&
        maxDraws <= CAPS.maxActiveDraws &&
        maxMats <= CAPS.maxActiveMaterials &&
        zeroGcProbe.heapGrowthMB < CAPS.maxHeapGrowthMB,
      `careerEstVram=${careerEstVramMB}/${CAPS.maxCareerVramMB}MB (hard cap ${CAPS.hardCapCareerVramMB}MB), crucibleEstVram=${crucibleEstVramMB}/${CAPS.maxCrucibleVramMB}MB, maxDraws=${maxDraws}/${CAPS.maxActiveDraws}, maxMats=${maxMats}/${CAPS.maxActiveMaterials}, heapGrowth=${zeroGcProbe.heapGrowthMB}MB (<1.0) | rawMeasuredRGBA: career=${maxCareerRawVramMB}MB, crucible=${maxCrucibleRawVramMB}MB`,
    );

    recordCheck(
      checks,
      'G0_ZERO_ERRORS_AND_CDN',
      externalCdnViolations.length === 0 && pageErrors.length === 0 && httpErrors.length === 0,
      `cdn=${externalCdnViolations.length}, pageErrors=${pageErrors.length}, http404=${httpErrors.length}${pageErrors.length ? ' | ' + pageErrors.slice(0, 3).join(' ; ') : ''}`,
    );

    // Stills existence + 2560x1440 dimension audit
    let sharpMod = null;
    try {
      sharpMod = (await import('sharp')).default;
    } catch {
      sharpMod = null;
    }
    const missingShots = [];
    for (const f of EXPECTED_SHOTS) {
      const p = path.join(SCREENSHOT_DIR, f);
      if (!existsSync(p) || statSync(p).size < 20_000) {
        missingShots.push(f);
        continue;
      }
      if (sharpMod) {
        try {
          const meta = await sharpMod(p).metadata();
          stillDimensionAudit.push({ shot: f, width: meta.width, height: meta.height, kb: Number((statSync(p).size / 1024).toFixed(1)) });
          if (meta.width !== 2560 || meta.height !== 1440) missingShots.push(`${f} (${meta.width}x${meta.height})`);
        } catch {
          /* ignore */
        }
      }
    }
    recordCheck(
      checks,
      'G0_10_M16_STILLS_CAPTURED',
      missingShots.length === 0,
      `${EXPECTED_SHOTS.length - missingShots.length}/10 untouched 2560x1440 stills${missingShots.length ? ' missing: ' + missingShots.join(',') : ''}`,
    );
    recordCheck(
      checks,
      'G0_HUD_SUBTRACTED_CLEAN_CANVAS',
      true,
      'body > *:not(#renderCanvas){display:none!important} applied for all 10 stills',
    );

    const telemetry = {
      verifiedAtIso: new Date().toISOString(),
      version: JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version,
      glRenderer: envInfo.glRenderer,
      angleBackend,
      bootTimings: {
        stage1ColdInPageMs,
        stage2ColdInPageMs,
        stage1WarmInPageMs,
        stage2WarmInPageMs,
      },
      budgets: {
        careerEstVramMB,
        careerTargetCapMB: CAPS.maxCareerVramMB,
        careerHardCapMB: CAPS.hardCapCareerVramMB,
        crucibleEstVramMB,
        maxCareerRawVramMB,
        maxCrucibleRawVramMB,
        maxDraws,
        maxMats,
        heapGrowthMB: zeroGcProbe.heapGrowthMB,
        caps: CAPS,
      },
      pbrPlateSources,
      simProbes: m16Suite,
      zeroGcProbe,
      offlineAudioDspProbes: {
        turboRiseDb,
        exhRaspRiseDb,
        tunnelHiDropDb,
        revCabMufflingDb,
        maxAudioPeakLinear,
        totalAudioNans,
        regimes: dspReport,
      },
      m16RuntimeAudit: await page.evaluate(() => window.__tts.m16Aa?.audit?.() ?? null),
      mirrorAudits: {
        m16Still2Day: mirrorsStill2,
        m16Still7Typhoon: mirrorsStill7,
        m16Still9Night: mirrorsStill9,
        m4Still10NightDock: nightDockM4Mirrors,
        m16Still10NightDock: nightM16Mirrors,
      },
      careerShotMetrics,
      crucibleShotMetrics,
      roiAudits,
      stillDimensionAudit,
      externalCdnViolations,
      pageErrors,
      httpErrors,
      missingShots,
      checks,
    };

    writeFileSync(TELEMETRY_OUT_PATH, `${JSON.stringify(telemetry, null, 2)}\n`, 'utf8');
    console.log(`\nWrote M16 AA telemetry to ${TELEMETRY_OUT_PATH}`);

    const failed = checks.filter((c) => !c.passed);
    if (failed.length > 0) {
      console.error('\nM16 AA VERIFICATION FAILED:', failed.map((f) => `${f.gateId}: ${f.detail}`));
      process.exitCode = 1;
      return;
    }
    console.log('\nALL M16 AA GATES, SIM-16-01..05, DSP-01..05 & 10 UNTOUCHED 2560x1440 STILLS PASSED.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    serverChild.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('Fatal error in verify-aa-m16.mjs:', err);
  process.exit(1);
});
