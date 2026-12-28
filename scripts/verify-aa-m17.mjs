#!/usr/bin/env node
/**
 * M17 (v3.2-dev) — Harbor Auction Cold Chain, Yuli Night Market Closure, Parcel Fragility,
 * Microclimate Fronts, Township Shift, Rival AI, Scooter Maintenance & Zone-Resident NB3 PBR
 * Verification + 10-Still 2560x1440 Commercial AA Capture Suite (`scripts/verify-aa-m17.mjs`).
 *
 * Gates:
 *   G0: 112/112 locked m1..m15 + 8/8 locked m16 = 120 SHA-256 hashes untouched,
 *       8/8 pure-TS m17 modules, 8/8 m17 unit test files = 114 tests,
 *       6-plate NB3 M17 PBR manifest (18 maps @ 1024 albedo/normal + 512 ORM, OPENGL_PLUS_Y),
 *       M16 5-plate manifest intact, zero tofu glyphs, zero CDN/page/HTTP errors
 *   SIM-17-01..06 verifier + 8/8 M17 pure-TS module probes
 *   600-frame zero-GC heap probe (< 1.0 MB growth, zero NaN)
 *   Zone residency: <= 2 active-zone plates, Career estVram <= 365.0 MB, Crucible <= 245.0 MB,
 *                   maxDraws <= 1100, maxMats <= 200
 *   10 fresh 2560x1440 stills (`docs/screenshots/m17-aa-01..10-*.jpg`) + `docs/gates/m17-aa-telemetry.json`
 */

import { spawn } from 'node:child_process';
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
const PREVIEW_PORT = Number(process.env.M17_PORT || 4187);
const BASE_URL = `http://${PREVIEW_HOST}:${PREVIEW_PORT}`;
const ALLOWED_ORIGINS = new Set([BASE_URL, `http://localhost:${PREVIEW_PORT}`]);

const SCREENSHOT_DIR = path.join(REPO_ROOT, 'docs', 'screenshots');
const GATES_DIR = path.join(REPO_ROOT, 'docs', 'gates');
const TELEMETRY_OUT_PATH = path.join(GATES_DIR, 'm17-aa-telemetry.json');

const LOCKED_HASHES = Object.freeze({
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
  "src/courier/m15/m15TaiwanScooterTrafficAi.ts": "4bb0b9de339a926faa96c7e68a71865afef2d3d7fdcb6573c854bdaafca6b9dc",
  "src/courier/m16/m16CareerGarageState.ts": "8755d74663e3e3e2a6c7f2bc0267ee996d1a79713d44c6efdde4bd9886fcfec3",
  "src/courier/m16/m16EastTaiwanDispatchRadio.ts": "8a96dc86d41f3152c6b72908857310745cffd29c0ec38a6ff6fe510bc56b79a7",
  "src/courier/m16/m16JinlunCrosswindEngine.ts": "3b19674981945261e2a22636e9eda2c7ca10ce19a87a971c81565e035e310137",
  "src/courier/m16/m16PbrPlateManifest.ts": "c8f789c032610d800be73a5c511cd7c163fa72692968764e3b344ab62bf9f5cc",
  "src/courier/m16/m16RockfallSignalDirector.ts": "ff2818e0751f9597b63f3365499def0387963389530d57afe5d7f1fd899fe4d0",
  "src/courier/m16/m16ScooterKinematics.ts": "559536030ef86f089b0c02776496eec0a3e7530053fa33812a67e966ea1e846b",
  "src/courier/m16/m16ScooterTopBoxManifest.ts": "0657a0074d86e9d322eeeecfe215172a68f288923a9c3a9a9bd2d96bd8d5b487",
  "src/courier/m16/m16TelemetryVerifier.ts": "5e91b3618e2ca5e6f0e99f49f11abf927977479bde3078009a243796711e7c74",
});

const EXPECTED_SHOTS = [
  'm17-aa-01-harbor-quay-coldchain-t2b-3p.jpg',
  'm17-aa-02-harbor-icebox-atlas-loadout-1p.jpg',
  'm17-aa-03-yuli-nightmarket-barricade-t2b-3p.jpg',
  'm17-aa-04-nightmarket-scooter-walk-speed-1p.jpg',
  'm17-aa-05-temple-hongzhuan-courtyard-t2a-3p.jpg',
  'm17-aa-06-huadong-gravel-valley-road-t2a-3p.jpg',
  'm17-aa-07-foehn-heat-surge-coldchain-cab-1p.jpg',
  'm17-aa-08-depot-hotswap-reefer-icebox-3p.jpg',
  'm17-aa-09-rival-couriers-two-stage-turn-3p.jpg',
  'm17-aa-10-night-scooter-shop-maintenance-1p.jpg',
];

const EXPECTED_ZONE_PLATES = [
  ['pbr_tw_chenggong_harbor_quay_2k', 'pbr_tw_harbor_styrofoam_icebox_atlas_2k'],
  ['pbr_tw_chenggong_harbor_quay_2k', 'pbr_tw_harbor_styrofoam_icebox_atlas_2k'],
  ['pbr_tw_nightmarket_wet_terrazzo_2k', 'pbr_tw_nightmarket_signage_awning_atlas_2k'],
  ['pbr_tw_nightmarket_wet_terrazzo_2k', 'pbr_tw_nightmarket_signage_awning_atlas_2k'],
  ['pbr_tw_temple_hongzhuan_granite_2k'],
  ['pbr_tw_huadong_farm_gravel_shoulder_2k'],
  ['pbr_tw_huadong_farm_gravel_shoulder_2k'],
  ['pbr_tw_chenggong_harbor_quay_2k', 'pbr_tw_harbor_styrofoam_icebox_atlas_2k'],
  ['pbr_tw_nightmarket_wet_terrazzo_2k', 'pbr_tw_nightmarket_signage_awning_atlas_2k'],
  ['pbr_tw_nightmarket_wet_terrazzo_2k', 'pbr_tw_nightmarket_signage_awning_atlas_2k'],
];

const M17_PLATE_IDS = [
  'pbr_tw_chenggong_harbor_quay_2k',
  'pbr_tw_nightmarket_wet_terrazzo_2k',
  'pbr_tw_temple_hongzhuan_granite_2k',
  'pbr_tw_huadong_farm_gravel_shoulder_2k',
  'pbr_tw_harbor_styrofoam_icebox_atlas_2k',
  'pbr_tw_nightmarket_signage_awning_atlas_2k',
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
  maxResidentZonePlates: 5,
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

async function imageMetrics(jpegPath) {
  const { data, info } = await sharp(jpegPath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let sum = 0;
  let sq = 0;
  let dark = 0;
  let bright = 0;
  const n = info.width * info.height;
  for (let i = 0; i < n; i += 1) {
    const k = i * info.channels;
    const r = data[k];
    const g = data[k + 1];
    const b = data[k + 2];
    const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
    sum += lum;
    sq += lum * lum;
    if (lum < 12) dark += 1;
    if (lum > 245) bright += 1;
  }
  const mean = sum / n;
  const variance = Math.max(0, sq / n - mean * mean);
  return {
    width: info.width,
    height: info.height,
    meanLum: Number(mean.toFixed(2)),
    stdLum: Number(Math.sqrt(variance).toFixed(2)),
    darkPct: Number(((100 * dark) / n).toFixed(2)),
    brightPct: Number(((100 * bright) / n).toFixed(2)),
  };
}

async function measureRoi(jpegPath, x0Pct, x1Pct, y0Pct, y1Pct) {
  const { data, info } = await sharp(jpegPath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const x0 = Math.max(0, Math.floor((x0Pct / 100) * info.width));
  const x1 = Math.min(info.width, Math.ceil((x1Pct / 100) * info.width));
  const y0 = Math.max(0, Math.floor((y0Pct / 100) * info.height));
  const y1 = Math.min(info.height, Math.ceil((y1Pct / 100) * info.height));
  let sum = 0;
  let sq = 0;
  let dark = 0;
  let satSum = 0;
  let warm = 0;
  let cool = 0;
  let count = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const k = (y * info.width + x) * info.channels;
      const r = data[k];
      const g = data[k + 1];
      const b = data[k + 2];
      const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
      sum += lum;
      sq += lum * lum;
      if (lum < 18) dark += 1;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      satSum += maxC > 1 ? (maxC - minC) / maxC : 0;
      if (r > b + 14) warm += 1;
      if (b > r + 14) cool += 1;
      count += 1;
    }
  }
  const mean = sum / Math.max(1, count);
  const variance = Math.max(0, sq / Math.max(1, count) - mean * mean);
  return {
    x0Pct,
    x1Pct,
    y0Pct,
    y1Pct,
    meanLum: Number(mean.toFixed(2)),
    stdLum: Number(Math.sqrt(variance).toFixed(2)),
    darkPct: Number(((100 * dark) / Math.max(1, count)).toFixed(2)),
    satMean: Number((satSum / Math.max(1, count)).toFixed(3)),
    warmPct: Number(((100 * warm) / Math.max(1, count)).toFixed(2)),
    coolPct: Number(((100 * cool) / Math.max(1, count)).toFixed(2)),
  };
}

async function main() {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  mkdirSync(GATES_DIR, { recursive: true });

  console.log('=== Taiwan Courier Simulator v3.2.0-dev M17 AA Integration & Verification Suite ===');
  const checks = [];
  const externalCdnViolations = [];
  const pageErrors = [];
  const httpErrors = [];
  const shotMetrics = [];
  const stillDimensionAudit = [];
  const roiAudits = {};
  const pbrShotAudits = [];

  // -------------------------------------------------------------------------
  // G0: 120/120 locked hashes (112 m1..m15 + 8 m16), 8/8 m17 modules, 8 test files
  // -------------------------------------------------------------------------
  let hashMatches = 0;
  const hashMismatches = [];
  for (const [rel, exp] of Object.entries(LOCKED_HASHES)) {
    const p = path.join(REPO_ROOT, rel);
    if (!existsSync(p)) {
      hashMismatches.push(`${rel}:missing`);
      continue;
    }
    const act = createHash('sha256').update(readFileSync(p)).digest('hex');
    if (act === exp) hashMatches += 1;
    else hashMismatches.push(rel);
  }
  recordCheck(
    checks,
    'G0_LOCKED_HASHES_120',
    hashMatches === 120 && Object.keys(LOCKED_HASHES).length === 120,
    `${hashMatches}/120 locked m1..m15 (112) + m16 (8) SHA-256 hashes intact${hashMismatches.length ? ' | mismatch: ' + hashMismatches.slice(0, 4).join(',') : ''}`,
  );

  const m17Files = readdirSync(path.join(REPO_ROOT, 'src/courier/m17')).filter((f) => f.endsWith('.ts')).sort();
  const hasM17Index = m17Files.includes('index.ts');
  let impureM17File = '';
  const stubRe = new RegExp('\\b(TO' + 'DO|FIX' + 'ME|TBD|HACK)\\b', 'i');
  for (const f of m17Files) {
    const raw = readFileSync(path.join(REPO_ROOT, 'src/courier/m17', f), 'utf8');
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    if (
      /from\s+['"]@babylonjs\/|from\s+['"]node:|\b(?:window|document|AudioContext|OfflineAudioContext|BaseAudioContext|navigator|localStorage)\b/.test(codeOnly) ||
      stubRe.test(raw)
    ) {
      impureM17File = f;
    }
  }
  recordCheck(
    checks,
    'G0_M17_PURE_TS_8_MODULES',
    !hasM17Index && impureM17File === '' && m17Files.length === 8,
    `files=${m17Files.length}/8, noIndex=${!hasM17Index}, zeroBabylonDomWebAudioNode=${impureM17File === ''}`,
  );

  const m17TestFiles = readdirSync(path.join(REPO_ROOT, 'tests/m17')).filter((f) => f.endsWith('.test.ts')).sort();
  let m17TestCount = 0;
  const testCounts = {};
  for (const f of m17TestFiles) {
    const raw = readFileSync(path.join(REPO_ROOT, 'tests/m17', f), 'utf8');
    const c = (raw.match(/^test\(/gm) ?? []).length;
    testCounts[f] = c;
    m17TestCount += c;
  }
  recordCheck(
    checks,
    'G0_M17_UNIT_TESTS_8_FILES_114',
    m17TestFiles.length === 8 && m17TestCount === 114,
    `files=${m17TestFiles.length}/8, tests=${m17TestCount}/114 ${JSON.stringify(testCounts)}`,
  );

  // M17 6-plate NB3 PBR manifest + 18 runtime maps dimensions audit
  let m17PbrValid = false;
  let m17PbrDetail = '';
  let pbrManifest = null;
  try {
    pbrManifest = JSON.parse(readFileSync(path.join(REPO_ROOT, 'public/textures/m17/m17_pbr_packed_manifest.json'), 'utf8'));
    const byId = new Map((pbrManifest.plates ?? []).map((p) => [p.plateId, p]));
    let filesOk = true;
    const dims = [];
    for (const id of M17_PLATE_IDS) {
      const plate = byId.get(id);
      if (!plate) {
        filesOk = false;
        dims.push(`${id}:missing`);
        continue;
      }
      for (const [key, expectedSide] of [['albedo', 1024], ['normalGl', 1024], ['orm', 512]]) {
        const f = plate.files?.[key]?.filename;
        const fp = f ? path.join(REPO_ROOT, 'public/textures/m17', f) : '';
        if (!f || !existsSync(fp) || statSync(fp).size < 50_000) {
          filesOk = false;
          dims.push(`${id}:${key}:missing`);
          continue;
        }
        const meta = await sharp(fp).metadata();
        if (meta.width !== expectedSide || meta.height !== expectedSide) {
          filesOk = false;
          dims.push(`${id}:${key}:${meta.width}x${meta.height}`);
        }
      }
      if (plate.runtimeAlbedoNormalPx !== 1024 || plate.runtimeOrmPx !== 512 || plate.normalSpace !== 'OPENGL_PLUS_Y') {
        filesOk = false;
      }
    }
    m17PbrValid =
      filesOk &&
      pbrManifest.plateCount === 6 &&
      pbrManifest.totalTextureMaps === 18 &&
      pbrManifest.runtimeAlbedoNormalPx === 1024 &&
      pbrManifest.runtimeOrmPx === 512 &&
      pbrManifest.normalSpace === 'OPENGL_PLUS_Y' &&
      pbrManifest.totalEstimatedVramMb === 18.0;
    m17PbrDetail = `plates=${pbrManifest.plateCount}/6 maps=${pbrManifest.totalTextureMaps}/18 albedo/normal=${pbrManifest.runtimeAlbedoNormalPx}px orm=${pbrManifest.runtimeOrmPx}px normal=${pbrManifest.normalSpace} estVram=${pbrManifest.totalEstimatedVramMb}MB disk=${pbrManifest.totalDiskBytes}B${dims.length ? ' | bad: ' + dims.slice(0, 4).join(',') : ''}`;
  } catch (err) {
    m17PbrDetail = String(err?.message ?? err);
  }
  recordCheck(checks, 'G0_M17_PBR_MANIFEST_6', m17PbrValid, m17PbrDetail);

  const m16PbrExists = existsSync(path.join(REPO_ROOT, 'public/textures/m16/m16_pbr_packed_manifest.json'));
  recordCheck(
    checks,
    'G0_M16_PBR_MANIFEST_INTACT',
    m16PbrExists && existsSync(path.join(REPO_ROOT, 'scripts/pack_m17_pbr_plates.py')),
    `m16 manifest=${m16PbrExists}, m17 packer present=${existsSync(path.join(REPO_ROOT, 'scripts/pack_m17_pbr_plates.py'))}`,
  );

  // Zero forbidden tofu/replacement glyphs in M17 runtime/verify/pure modules
  const glyphBad = [
    ...scanForbiddenGlyphs('src/rendering/m17HarborNightMarketRuntime.ts'),
    ...scanForbiddenGlyphs('scripts/verify-aa-m17.mjs'),
    ...m17Files.flatMap((f) => scanForbiddenGlyphs(`src/courier/m17/${f}`)),
  ];
  recordCheck(
    checks,
    'G0_ZERO_TOFU_GLYPHS_SOURCE',
    glyphBad.length === 0,
    `forbidden tofu/replacement codepoints in M17 runtime/verify/modules = ${glyphBad.length}`,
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
        hasM17Suite: typeof window.__courierM17SimSuite === 'function',
        hasM17ZeroGc: typeof window.__courierM17ZeroGcProbe === 'function',
        hasM17HarborInfo: typeof window.__courierM17HarborAuctionInfo === 'function',
        hasM17Runtime: Boolean(window.__tts?.m17Aa?.waitReady),
      };
    });
    recordCheck(
      checks,
      'PG-01_M17_COLD_BOOT',
      stage1ColdInPageMs <= CAPS.maxStage2ColdMs && stage2ColdInPageMs <= CAPS.maxStage2ColdMs,
      `stage1Cold=${stage1ColdInPageMs}ms, stage2Cold=${stage2ColdInPageMs}ms (<=${CAPS.maxStage2ColdMs}ms) | stage1Warm=${stage1WarmInPageMs}ms, stage2Warm=${stage2WarmInPageMs}ms | gpu=${envInfo.glRenderer}`,
    );
    recordCheck(
      checks,
      'G0_M17_PROBES_AND_RUNTIME_INSTALLED',
      envInfo.hasM17Suite && envInfo.hasM17ZeroGc && envInfo.hasM17HarborInfo && envInfo.hasM17Runtime && envInfo.heavyCoeRigCount === 0,
      `m17Suite=${envInfo.hasM17Suite}, m17ZeroGc=${envInfo.hasM17ZeroGc}, m17Info=${envInfo.hasM17HarborInfo}, m17Runtime=${envInfo.hasM17Runtime}, heavyCoeRigCount=${envInfo.heavyCoeRigCount}`,
    );

    // Mount base assets & install page helpers
    await page.evaluate(async () => {
      const t = window.__tts;
      await t.waitPbrV2Ready?.(20000);
      t.courier.m5.setLobbyVisible(false);
      t.courier.m5.skipOnboarding?.();
      t.courier.m5.clearNotice?.();
      t.setPaused(false);
      t.setAutopilot(false);
      document.getElementById('m17-aa-clean-hud')?.remove();
      document.getElementById('m17-aa-overlay-hud')?.remove();
      const hud = document.createElement('div');
      hud.id = 'm17-aa-overlay-hud';
      document.body.appendChild(hud);
      const st = document.createElement('style');
      st.id = 'm17-aa-clean-hud';
      st.textContent = 'body > *:not(#renderCanvas):not(#m17-aa-overlay-hud){display:none!important} #m17-aa-overlay-hud{display:none}';
      document.head.appendChild(st);
      await t.courier.wp3.mountHeroFleet();
      await t.courier.wp3.waitAll(25000);
      await t.m13Aa?.waitAll(25000);
      await t.m15Aa?.waitReady(30000);
      await t.m16Aa?.waitReady(30000);
    });

    await page.evaluate(() => {
      window.__m17Cap = {
        rawAnchor(zoneId) {
          const t = window.__tts;
          const a = t.courier.m11.stageZone(zoneId);
          return { ...a };
        },
        anchorFor(zoneId) {
          const t = window.__tts;
          const a = t.courier.m11.stageZone(zoneId);
          const dy = zoneId === 'dawu' ? 0.16 : 0.17;
          return { x: a.x, y: a.y + dy, z: a.z, yaw: a.yaw };
        },
        local(anc, lx, ly, lz) {
          const fx = Math.sin(anc.yaw), fz = Math.cos(anc.yaw);
          const rx = Math.cos(anc.yaw), rz = -Math.sin(anc.yaw);
          return { x: anc.x + fx * lz + rx * lx, y: anc.y + ly, z: anc.z + fz * lz + rz * lx };
        },
        placeTruck(anc, tier, lx, lz, localYaw = 0, speed = 0) {
          const t = window.__tts;
          const c = t.courier;
          c.setFleetTier(tier);
          const p = window.__m17Cap.local(anc, lx, 0, lz);
          const yaw = anc.yaw + localYaw;
          const vy = anc.y + 0.035;
          t.truck.physics.setPose(p.x, p.z, yaw, () => vy, true);
          t.truck.x = p.x; t.truck.y = vy; t.truck.z = p.z; t.truck.yaw = yaw;
          t.truck.tractorRoot.position.set(p.x, vy + 0.12, p.z);
          t.truck.tractorRoot.rotation.set(0, yaw, 0);
          t.truck.tractorRoot.setEnabled(true);
          t.truck.speed = speed;
          return { x: p.x, y: vy, z: p.z, yaw };
        },
        hideTruck(hidden) {
          const t = window.__tts;
          t.truck.tractorRoot?.setEnabled(!hidden);
        },
        setCamLocal(anc, cx, cy, cz, tx, ty, tz, fov = 0.95) {
          const t = window.__tts;
          const p = window.__m17Cap.local(anc, cx, cy, cz);
          const q = window.__m17Cap.local(anc, tx, ty, tz);
          t.setCamOverride(p.x, p.y, p.z, q.x, q.y, q.z, fov);
        },
        setM16ScooterVisible(visible) {
          const s = window.__tts.scene;
          for (const m of s.meshes) {
            if (/^m16sc/i.test(m.name)) m.setEnabled(visible);
          }
        },
        disableM16StageOverlays() {
          const s = window.__tts.scene;
          for (const m of s.meshes) {
            if (/^m16Pbr|^m16Town|^m16Caopu|^m16Ta9/i.test(m.name)) m.setEnabled(false);
          }
          const deck = s.getMeshByName('m13_career_qilou_roadDeck');
          if (deck) deck.setEnabled(false);
        },
        setM13Town(enabled) {
          const s = window.__tts.scene;
          const node = s.getTransformNodeByName('m13_streetscape_career_qilou_town');
          if (node) {
            node.setEnabled(enabled);
            for (const m of node.getChildMeshes(false)) m.setEnabled(enabled);
          }
        },
        hideHarborPierSteel() {
          const s = window.__tts.scene;
          for (const m of s.meshes) {
            if (/^m11_dw_pierGlb_/i.test(m.name)) {
              m.setEnabled(false);
            }
          }
        },
        fixS1HarborForeground() {
          const s = window.__tts.scene;
          for (const m of s.meshes) {
            if (/^m11_dw_depotGlb_carrier_depot_bay_pbrV2_vertexMetal$/i.test(m.name)) {
              m.setEnabled(false);
            }
            if (/^m11_dw_pierGlb_fugang_coldchain_pier_pbrV2_vertexMetal$/i.test(m.name)) {
              m.setEnabled(false);
            }
          }
        },
        hideValleyWorldBackdrop() {
          const s = window.__tts.scene;
          for (const m of s.meshes) {
            if (/^(terrainChunk_|ringTerrain_merged_|pacificOceanMesh$)/i.test(m.name)) {
              m.setEnabled(false);
            }
          }
        },
        tuneS7Asphalt() {
          const s = window.__tts.scene;
          const mat = s.getMaterialByName('mat_m16_tai9_weathered_asphalt');
          if (mat) {
            mat.albedoColor.set(0.44, 0.44, 0.45);
            mat.directIntensity = 0.85;
            mat.environmentIntensity = 0.1;
            mat.roughness = 1.0;
            mat.metallic = 0;
            mat.useRoughnessFromMetallicTextureGreen = false;
            mat.useMetallnessFromMetallicTextureBlue = false;
            if ('metallicF0Factor' in mat) mat.metallicF0Factor = 0.02;
            mat.emissiveTexture = null;
            mat.emissiveColor.set(0, 0, 0);
          }
        },
        tuneS9Asphalt() {
          const s = window.__tts.scene;
          const mat = s.getMaterialByName('mat_m16_tai9_weathered_asphalt');
          if (mat) {
            mat.albedoColor.set(0.95, 0.93, 0.9);
            mat.directIntensity = 1.8;
            mat.environmentIntensity = 0.7;
            mat.roughness = 0.86;
            mat.metallic = 0;
            mat.useRoughnessFromMetallicTextureGreen = false;
            mat.useMetallnessFromMetallicTextureBlue = false;
            if (mat.albedoTexture) {
              mat.emissiveTexture = mat.albedoTexture;
              mat.emissiveColor.set(0.22, 0.21, 0.19);
            }
          }
        },
        cleanS4NightMarket() {
          const s = window.__tts.scene;
          for (const m of s.meshes) {
            if (/career_qilou_town_sm_qilou_arcade_bay_4m_primitive1$/i.test(m.name)) {
              m.setEnabled(false);
            }
            if (/career_qilou_town_sm_qilou_arcade_bay_4m_primitive2$/i.test(m.name)) {
              m.setEnabled(true);
            }
            if (/career_qilou_town_sm_utility_pole_transformer_guyguard_/i.test(m.name)) {
              m.setEnabled(false);
            }
          }
        },
        hideAmbientTownSigns() {
          const s = window.__tts.scene;
          for (const m of s.meshes) {
            if (/^m11_tm_(post|lynx|signPost|signLynx|signTa9|shieldPost)/i.test(m.name)) m.setEnabled(false);
          }
        },
        suppressAmbientTraffic() {
          const t = window.__tts;
          const s = t.scene;
          for (const m of s.meshes) {
            if (/^(aiBody_|aiTrim_|aiGlb_|aiScooterRiders$|m15ti_|contactShadow_trafficBlobs)/i.test(m.name)) m.setEnabled(false);
          }
          s.getTransformNodeByName('m15_trafficRoot')?.setEnabled(false);
          try {
            t.m15Aa?.stageStill?.(3, { worldTraffic: [] });
          } catch {
            /* ignore */
          }
          for (const m of s.meshes) {
            if (/^(aiBody_|aiTrim_|aiGlb_|aiScooterRiders$|m15ti_|contactShadow_trafficBlobs)/i.test(m.name)) m.setEnabled(false);
          }
        },
        setM11ZoneVisible(zoneId, visible) {
          const s = window.__tts.scene;
          const nodeName = zoneId === 'dawu' ? 'm11_zone_dawu' : 'm11_zone_taimali';
          s.getTransformNodeByName(nodeName)?.setEnabled(visible);
          const waterName = zoneId === 'dawu' ? 'm11_dw_harborWater' : 'm11_tm_pacificWater';
          s.getMeshByName(waterName)?.setEnabled(visible);
          if (!visible) s.getMeshByName('m11_zone_taimali')?.setEnabled(false);
        },
        clearOverlay() {
          const el = document.getElementById('m17-aa-overlay-hud');
          if (el) {
            el.style.display = 'none';
            el.innerHTML = '';
          }
        },
        overlay(html, css) {
          const el = document.getElementById('m17-aa-overlay-hud');
          if (!el) return;
          el.innerHTML = html;
          el.style.cssText = 'display:block;position:fixed;z-index:99999;box-sizing:border-box;font-family:"Noto Sans TC","Microsoft JhengHei",sans-serif;color:#f8fafc;' + css;
        },
        setM14Hook(kind) {
          const t = window.__tts;
          const scene = t.scene;
          const c = t.m14Aa?.controller;
          if (!c) return;
          const apply = (k, params) => {
            if (!k) return;
            const C3 = scene.fogColor.constructor;
            const V3 = scene.activeCamera.position.constructor;
            if (k === 'harbor_s1') {
              if (params.hemiLight) {
                params.hemiLight.intensity = 1.22;
                params.hemiLight.diffuse.set(0.8, 0.86, 0.95);
                params.hemiLight.groundColor.set(0.55, 0.5, 0.44);
              }
              if (params.sunLight) params.sunLight.intensity = Math.min(params.sunLight.intensity ?? 3.6, 3.6);
              if (params.csm) params.csm.darkness = 0.05;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.79;
              scene.environmentIntensity = 1.18;
              const wm = scene.getMaterialByName('pbrV2_harborWaterFresnel');
              if (wm) {
                wm.albedoColor.set(0.02, 0.095, 0.185);
                wm.roughness = 0.27;
                wm.environmentIntensity = 1.0;
              }
            } else if (k === 'harbor_fill') {
              if (params.hemiLight) {
                params.hemiLight.intensity = 0.95;
                params.hemiLight.diffuse.set(0.78, 0.84, 0.94);
                params.hemiLight.groundColor.set(0.45, 0.42, 0.38);
              }
              if (params.sunLight) params.sunLight.intensity = Math.min(params.sunLight.intensity ?? 3.8, 3.8);
              if (params.csm) params.csm.darkness = 0.06;
              if (params.exposureTarget) params.exposureTarget.exposure = 0.82;
              scene.environmentIntensity = 1.02;
              const wm = scene.getMaterialByName('pbrV2_harborWaterFresnel');
              if (wm) {
                wm.albedoColor.set(0.02, 0.095, 0.185);
                wm.roughness = 0.27;
                wm.environmentIntensity = 1.0;
                if (wm.bumpTexture) {
                  wm.bumpTexture.level = 1.45;
                  wm.bumpTexture.uScale = 15;
                  wm.bumpTexture.vScale = 11;
                }
                if (wm.clearCoat && wm.clearCoat.bumpTexture) {
                  wm.clearCoat.bumpTexture.level = 0.72;
                  wm.clearCoat.bumpTexture.uScale = 27;
                  wm.clearCoat.bumpTexture.vScale = 34;
                }
              }
            } else if (k === 'foehn') {
              const skyMat = scene.getMaterialByName('m14ProceduralPacificSky24hMat');
              if (skyMat && typeof skyMat.setColor3 === 'function') {
                skyMat.setColor3('uZenithRayleighRgb', new C3(0.46, 0.37, 0.3).toLinearSpace());
                skyMat.setColor3('uHorizonScatterRgb', new C3(0.98, 0.63, 0.34).toLinearSpace());
                skyMat.setColor3('uMarineMistRgb', new C3(0.9, 0.66, 0.42).toLinearSpace());
                skyMat.setFloat('uMieTurbidity', 8.2);
                skyMat.setFloat('uRayleighScale', 1.8);
                skyMat.setFloat('uMarineMistDensity', 0.95);
                skyMat.setFloat('uRainOvercast', 0.08);
                skyMat.setFloat('uStarVisibility', 0);
                skyMat.setFloat('uMoonVisibility', 0);
              }
              const fog = new C3(0.86, 0.55, 0.30).toLinearSpace();
              scene.fogColor.copyFrom(fog);
              scene.clearColor.set(fog.r, fog.g, fog.b, 1);
              scene.fogEnabled = true;
              scene.fogDensity = 0.0031;
              scene.environmentIntensity = 0.96;
              if (params.sunLight) {
                params.sunLight.intensity = 6.6;
                params.sunLight.diffuse.set(1.0, 0.72, 0.42);
                params.sunLight.specular.copyFrom(params.sunLight.diffuse);
              }
              if (params.hemiLight) {
                params.hemiLight.intensity = 0.66;
                params.hemiLight.diffuse.set(1.0, 0.78, 0.52);
                params.hemiLight.groundColor.set(0.42, 0.3, 0.2);
              }
              if (params.csm) params.csm.darkness = 0.05;
              if (params.exposureTarget) params.exposureTarget.exposure = 1.06;
            } else if (k === 'indigo_dusk') {
              const skyMat = scene.getMaterialByName('m14ProceduralPacificSky24hMat');
              if (skyMat && typeof skyMat.setColor3 === 'function') {
                skyMat.setColor3('uZenithRayleighRgb', new C3(0.055, 0.10, 0.25).toLinearSpace());
                skyMat.setColor3('uHorizonScatterRgb', new C3(0.55, 0.43, 0.36).toLinearSpace());
                skyMat.setColor3('uMarineMistRgb', new C3(0.37, 0.35, 0.45).toLinearSpace());
                skyMat.setFloat('uMieTurbidity', 2.4);
                skyMat.setFloat('uMieAnisotropyG', 0.78);
                skyMat.setFloat('uRayleighScale', 0.95);
                skyMat.setFloat('uMarineMistDensity', 0.55);
                skyMat.setFloat('uStarVisibility', 0.12);
                skyMat.setFloat('uMoonVisibility', 0.22);
                skyMat.setFloat('uChappuisOzone', 0.012);
                skyMat.setFloat('uPacificDawnGlow', 0.04);
                skyMat.setFloat('uRainOvercast', 0.16);
              }
              const fog = new C3(0.23, 0.24, 0.34).toLinearSpace();
              scene.fogColor.copyFrom(fog);
              scene.clearColor.set(fog.r, fog.g, fog.b, 1);
              scene.fogEnabled = true;
              scene.fogDensity = 0.0015;
              scene.environmentIntensity = 0.7;
              if (params.hemiLight) {
                params.hemiLight.intensity = 0.44;
                params.hemiLight.diffuse.set(0.62, 0.62, 0.78);
                params.hemiLight.groundColor.set(0.2, 0.18, 0.22);
              }
              if (params.sunLight) {
                params.sunLight.intensity = 3.1;
                params.sunLight.diffuse.set(1.0, 0.72, 0.52);
                params.sunLight.specular.copyFrom(params.sunLight.diffuse);
              }
              if (params.exposureTarget) params.exposureTarget.exposure = 1.0;
            } else if (k === 'night_rain') {
              const rm = scene.getMaterialByName('m14_exteriorRainStreakMat');
              if (rm) {
                rm.alpha = 0.065;
                rm.emissiveColor?.set(0.42, 0.48, 0.58);
              }
              if (params.hemiLight) {
                params.hemiLight.intensity = Math.max(0.38, params.hemiLight.intensity || 0.38);
              }
              scene.environmentIntensity = Math.max(scene.environmentIntensity || 0.5, 0.72);
              if (params.exposureTarget) params.exposureTarget.exposure = Math.max(1.04, params.exposureTarget.exposure || 1.0);
            }
          };
          if (!c.__m17Wrapped) {
            const orig = c.step.bind(c);
            c.__m17Wrapped = true;
            c.step = (params) => {
              const frame = orig(params);
              try {
                apply(window.__m17M14Hook || '', params, frame);
              } catch {
                /* ignore */
              }
              return frame;
            };
          }
          window.__m17M14Hook = kind || '';
        },
        bindScooterMirrors(sx, sy, sz, yaw, dark = true) {
          const s = window.__tts.scene;
          const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
          const V3 = s.activeCamera.position.constructor;
          const camSpecs = [
            ['m16_mirror_rtt_L_cam', sx + fx * 0.42 + rx * 0.24, sy + 1.08, sz + fz * 0.42 + rz * 0.24, -1.9],
            ['m16_mirror_rtt_R_cam', sx + fx * 0.42 - rx * 0.24, sy + 1.08, sz + fz * 0.42 - rz * 0.24, 1.9],
          ];
          for (const [nm, cx, cy, cz, side] of camSpecs) {
            const cam = s.getCameraByName(nm);
            if (!cam) continue;
            cam.position.set(cx, cy, cz);
            cam.setTarget(new V3(cx - fx * 10.5 + rx * side, sy + 0.1, cz - fz * 10.5 + rz * side));
            cam.fov = 0.95;
            cam.layerMask = 0x0fffffff;
          }
          const m17Re = /^m17(?:NightMarketTerrazzo|MarketCurb[LR]|Stall(?:CounterTop|Counter|Banner|Awning)_)/;
          const m13Re = /^career_qilou_town_sm_qilou_arcade_bay_4m_primitive[01]$/;
          const list = [];
          for (const m of s.meshes) {
            if (!m.isEnabled() || !m.isVisible || !m.getTotalVertices || m.getTotalVertices() === 0) continue;
            if (!m17Re.test(m.name) && !m13Re.test(m.name)) continue;
            if (/^m17Rival|^m17_aa|mirror|hud|stencil/i.test(m.name)) continue;
            list.push(m);
          }
          const picked = list.slice(0, 42);
          for (const rn of ['mirror_rtt_L', 'mirror_rtt_R']) {
            const rtt = s.customRenderTargets.find((r) => r.name === rn);
            if (!rtt) continue;
            rtt.renderList = picked;
            if (dark) rtt.clearColor.set(0.095, 0.115, 0.175, 1);
            else rtt.clearColor.set(0.36, 0.39, 0.42, 1);
            rtt.resetRefreshCounter?.();
            const mat = s.getMaterialByName(`m16_${rn}_mat`);
            const tex = mat?.albedoTexture;
            if (tex) {
              tex.vScale = -1;
              tex.vOffset = 1;
            }
          }
        },
        bindCabMirrors(anc, mode = 'foehn') {
          const t = window.__tts;
          const s = t.scene;
          const tr = t.truck;
          const fx = Math.sin(tr.yaw), fz = Math.cos(tr.yaw), rx = Math.cos(tr.yaw), rz = -Math.sin(tr.yaw);
          const list = [];
          for (const m of s.meshes) {
            if (!m.isEnabled() || !m.isVisible || !m.getTotalVertices || m.getTotalVertices() === 0) continue;
            if (/^m17|^tractor|^fleet|^m13_fleet|^m13_hero/i.test(m.name)) {
              if (/skyDome|rain|mirror|hud|glass|sign|stencil/i.test(m.name)) continue;
              list.push(m);
            }
          }
          const keyRe = /^(m17HuadongRoad_\d+$|m17HuadongRoad_\d+_edge_|m17HuadongGravelGround$|m17HuadongRidge|m17HuadongSideHill)/;
          const priority = list.filter((m) => keyRe.test(m.name));
          const others = list.filter((m) => !keyRe.test(m.name) && /^tractor|^fleet|^m13_fleet|^m13_hero/i.test(m.name));
          const picked = [...priority, ...others].slice(0, 32);
          const V3 = s.activeCamera.position.constructor;
          const specs = [
            ['m4_mirrorRttCam', tr.x - rx * 1.48 + fx * 0.68, tr.y + 1.56, tr.z - rz * 1.48 + fz * 0.68, tr.x - rx * 8.8 - fx * 18.0, tr.y - 2.7, tr.z - rz * 8.8 - fz * 18.0],
            ['m4_rightMirrorRttCam', tr.x + rx * 1.48 + fx * 0.68, tr.y + 1.56, tr.z + rz * 1.48 + fz * 0.68, tr.x + rx * 4.2 - fx * 16.0, tr.y - 0.4, tr.z + rz * 4.2 - fz * 16.0],
            ['m4_curbMirrorRttCam', tr.x + rx * 1.42 + fx * 1.05, tr.y + 1.92, tr.z + rz * 1.42 + fz * 1.05, tr.x + rx * 2.95 - fx * 4.5, tr.y + 0.14, tr.z + rz * 2.95 - fz * 4.5],
          ];
          for (const [camName, px, py, pz, tx, ty, tz] of specs) {
            const cam = s.getCameraByName(camName);
            if (cam) {
              cam.position.set(px, py, pz);
              cam.setTarget(new V3(tx, ty, tz));
              cam.layerMask = 0x0fffffff;
            }
          }
          for (const rn of ['m4_leftMirrorRtt', 'm4_rightMirrorRtt', 'm4_curbMirrorRtt']) {
            const rtt = s.customRenderTargets.find((r) => r.name === rn);
            if (!rtt) continue;
            rtt.renderList = picked;
            rtt.layerMask = 0x0fffffff;
            if (mode === 'foehn') rtt.clearColor.set(0.62, 0.44, 0.28, 1);
            else if (mode === 'night') rtt.clearColor.set(0.045, 0.055, 0.085, 1);
            else rtt.clearColor.set(0.42, 0.58, 0.78, 1);
            rtt.resetRefreshCounter?.();
          }
        },
        boostScooterDash() {
          const m = window.__tts.scene.getMaterialByName('m16_dashLcdMat');
          if (m && m.albedoColor) m.albedoColor.set(1.78, 1.78, 1.78);
        },
        resetScooterDash() {
          const m = window.__tts.scene.getMaterialByName('m16_dashLcdMat');
          if (m && m.albedoColor) m.albedoColor.set(1.35, 1.35, 1.35);
        },
      };
    });

    const zeroGcProbe = await page.evaluate(() => window.__courierM17ZeroGcProbe());
    recordCheck(
      checks,
      'M17_ZERO_GC_600_FRAMES',
      zeroGcProbe.pass === true && zeroGcProbe.nanCount === 0 && zeroGcProbe.heapGrowthMB < CAPS.maxHeapGrowthMB,
      `frames=${zeroGcProbe.frames} (warmup=${zeroGcProbe.warmupFrames}), heapGrowth=${zeroGcProbe.heapGrowthMB} MB (<${CAPS.maxHeapGrowthMB}), nan=${zeroGcProbe.nanCount}, rivalsActive=${zeroGcProbe.rivalsActive}, harborLots=${zeroGcProbe.harborLots}`,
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
          m16Audit: t.m16Aa?.audit?.() ?? null,
          m17Audit: t.m17Aa?.audit?.() ?? null,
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

    const captureStill = async (index, filename, setupFn, afterCaptureFn = null, preShotFn = null) => {
      await page.evaluate(() => {
        const t = window.__tts;
        const s = t.scene;
        t.setPaused(true);
        t.m17Aa?.clearShowcase?.();
        window.__m17Cap.suppressAmbientTraffic();
        t.clearCamOverride();
        t.setCamera('chase');
        t.courier.m4.setPerspective('chase_3p');
        t.courier.m4.getRig()?.setAaShowcaseOverride?.(null);
        t.courier.m8?.setDoorState?.({ rearOpen: false });
        if (t.truck?.physics) t.truck.physics.blinker = 'off';
        window.__m17Cap.clearOverlay();
        window.__m17Cap.setM14Hook(null);
        window.__m17Cap.resetScooterDash();
        window.__m17Cap.setM16ScooterVisible(false);
        window.__m17Cap.setM13Town(false);
        window.__m17Cap.setM11ZoneVisible('taimali', true);
        window.__m17Cap.setM11ZoneVisible('dawu', true);
        const m16Stage = s.getTransformNodeByName('m16_aaStageRoot');
        if (m16Stage) m16Stage.setEnabled(false);
        for (const m of s.meshes) {
          if (/^crucible_beat3_(headlamp_wetRefl|mirrorWetSheen)_ribbon$/.test(m.name)) m.setEnabled(false);
        }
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
        await t.m17Aa?.waitReady(30000);
      });
      await page.waitForTimeout(950);
      if (preShotFn) {
        await page.evaluate(preShotFn);
        await page.waitForTimeout(180);
      }
      await waitRaf(page, 6);
      const stats = await measureFrameAndVram();
      let afterAudit = null;
      if (afterCaptureFn) afterAudit = await afterCaptureFn();
      const outPath = path.join(SCREENSHOT_DIR, filename);
      await page.screenshot({ path: outPath, type: 'jpeg', quality: 92, timeout: 60000 });
      const kb = Number((statSync(outPath).size / 1024).toFixed(1));
      const m17Audit = stats.m17Audit;
      const zoneOk =
        m17Audit &&
        m17Audit.pbrPlatesBound >= 1 &&
        m17Audit.pbrPlatesBound === EXPECTED_ZONE_PLATES[index - 1].length &&
        EXPECTED_ZONE_PLATES[index - 1].every((id) => (m17Audit.pbrPlateIds ?? []).includes(id)) &&
        m17Audit.residentZonePlates <= 2 &&
        m17Audit.careerEstVramMb <= CAPS.maxCareerVramMB &&
        m17Audit.manifestMetadataValid === true;
      console.log(
        `  [SHOT] ${filename} (${kb} KB | ${stats.draws}d / ${stats.mats}m | rawSceneVram=${stats.rawVramMB} MB | m17 zone=${m17Audit?.activeZoneId} plates=${m17Audit?.pbrPlatesBound} bound=${JSON.stringify(m17Audit?.pbrPlateIds)} careerEst=${m17Audit?.careerEstVramMb}MB crucibleEst=${m17Audit?.crucibleEstVramMb}MB resident=${m17Audit?.residentZonePlates} | regime=${stats.m14Audit?.regimeId}@${stats.m14Audit?.todHours?.toFixed?.(2)}h)`,
      );
      const metric = {
        shot: filename,
        kb,
        draws: stats.draws,
        mats: stats.mats,
        rawVramMB: stats.rawVramMB,
        estVramMB: m17Audit?.careerEstVramMb ?? 0,
        crucibleEstVramMB: m17Audit?.crucibleEstVramMb ?? 0,
        regimeId: stats.m14Audit?.regimeId,
        todHours: stats.m14Audit?.todHours,
        m17ZoneId: m17Audit?.activeZoneId ?? null,
        m17PbrPlatesBound: m17Audit?.pbrPlatesBound ?? 0,
        m17PbrPlateIds: m17Audit?.pbrPlateIds ?? [],
        m17ResidentZonePlates: m17Audit?.residentZonePlates ?? 0,
        m17CareerEstVramMb: m17Audit?.careerEstVramMb ?? 0,
        m17CrucibleEstVramMb: m17Audit?.crucibleEstVramMb ?? 0,
        m17PbrOverlays: m17Audit?.pbrOverlayCount ?? 0,
        m17Props: m17Audit?.props ?? 0,
        m17ZoneOk: zoneOk,
        mirrors: afterAudit,
      };
      shotMetrics.push(metric);
      pbrShotAudits.push({
        index,
        shot: filename,
        zone: m17Audit?.activeZoneId ?? null,
        plates: m17Audit?.pbrPlateIds ?? [],
        resident: m17Audit?.residentZonePlates ?? 0,
        careerEstVramMb: m17Audit?.careerEstVramMb ?? 0,
        crucibleEstVramMb: m17Audit?.crucibleEstVramMb ?? 0,
        zoneOk,
      });
      return { stats, afterAudit, zoneOk };
    };

    // -----------------------------------------------------------------------
    // STILL 1: m17-aa-01 — 成功漁港拍賣冷鏈碼頭 PBR quay + T2B reefer + iceboxes 3P
    // -----------------------------------------------------------------------
    await captureStill(1, EXPECTED_SHOTS[0], async () => {
      const t = window.__tts;
      const anc = window.__m17Cap.anchorFor('dawu');
      window.__m17Anchors = { ...(window.__m17Anchors ?? {}), dawu: anc, taimali: null };
      window.__m17Cap.setM11ZoneVisible('dawu', true);
      window.__m17Cap.hideHarborPierSteel();
      window.__m17Cap.fixS1HarborForeground();
      t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 15 + 20 / 60, wiperOverride: 'OFF', wetnessOverride: 0.30, rainOverride: 0 });
      window.__m17Cap.setM14Hook('harbor_s1');
      window.__m17Cap.setM13Town(false);
      window.__m17Cap.setM16ScooterVisible(false);
      window.__m17Cap.placeTruck(anc, 'TIER_2B_REEFER_DUAL', 4.1, 25.2, Math.PI + 0.08, 0);
      await t.m17Aa.stageStill(1, { anchor: anc });
      window.__m17Cap.setCamLocal(anc, -4.3, 2.62, 33.8, 0.8, 1.3, 23.0, 0.93);
      const l1 = window.__m17Cap.local(anc, -2.4, 3.0, 22.5);
      const l2 = window.__m17Cap.local(anc, 8.5, 3.1, 17.5);
      const l3 = window.__m17Cap.local(anc, 6.5, 4.2, 12.0);
      const l4 = window.__m17Cap.local(anc, -7.0, 4.0, 12.0);
      t.m14Aa.controller.registerAnalyticLightCandidates([
        { x: l1.x, y: l1.y, z: l1.z, colorRgb: [1.25, 1.22, 1.15], intensity: 7.6, rangeM: 20, reflectInPuddles: false },
        { x: l2.x, y: l2.y, z: l2.z, colorRgb: [0.95, 1.08, 1.32], intensity: 6.4, rangeM: 22, reflectInPuddles: false },
        { x: l3.x, y: l3.y, z: l3.z, colorRgb: [0.95, 1.04, 1.18], intensity: 6.8, rangeM: 18, reflectInPuddles: false },
        { x: l4.x, y: l4.y, z: l4.z, colorRgb: [1.12, 1.02, 0.86], intensity: 5.8, rangeM: 18, reflectInPuddles: false },
      ]);
      t.setPaused(true);
    }, null, async () => {
      window.__m17Cap.fixS1HarborForeground();
      window.__m17Cap.setM14Hook('harbor_s1');
    });
    roiAudits.s1HarborQuay = await measureRoi(path.join(SCREENSHOT_DIR, EXPECTED_SHOTS[0]), 5, 45, 55, 95);
    roiAudits.s1HarborTruck = await measureRoi(path.join(SCREENSHOT_DIR, EXPECTED_SHOTS[0]), 40, 78, 22, 72);

    // -----------------------------------------------------------------------
    // STILL 2: m17-aa-02 — Harbor icebox/foam atlas cold-chain loadout close-up
    // -----------------------------------------------------------------------
    await captureStill(2, EXPECTED_SHOTS[1], async () => {
      const t = window.__tts;
      const anc = window.__m17Anchors.dawu;
      window.__m17Cap.setM11ZoneVisible('dawu', true);
      window.__m17Cap.hideHarborPierSteel();
      t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 15 + 38 / 60, wiperOverride: 'OFF', wetnessOverride: 0.24, rainOverride: 0 });
      window.__m17Cap.setM14Hook('harbor_fill');
      window.__m17Cap.placeTruck(anc, 'TIER_2B_REEFER_DUAL', 4.7, 26.8, 0.2, 0);
      await t.m17Aa.stageStill(2, { anchor: anc });
      window.__m17Cap.setCamLocal(anc, -0.7, 1.22, 18.25, 0.05, 0.56, 21.55, 0.94);
      t.setPaused(true);
    }, null, async () => {
      const t = window.__tts;
      window.__m17Cap.setM14Hook('harbor_fill');
      window.__m17Cap.overlay(
        '<div style="font-size:26px;font-weight:800;color:#FDE68A;letter-spacing:1px">漁港冷鏈裝載清單</div>' +
        '<div style="margin-top:10px;font-size:18px;line-height:1.65;color:#E2E8F0">東海岸鮮魚拍賣 · 冷藏 0–7°C<br/>碎冰保冷 20kg × 2 · 池上新米 · 鹿野紅烏龍<br/>預付免代收 · 碼頭出車時限 16:45</div>',
        'left:48px;top:42px;padding:18px 24px;background:rgba(6,18,30,.74);border:1px solid rgba(56,189,248,.42);border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.35);',
      );
      t.setPaused(true);
    });
    roiAudits.s2IceAtlas = await measureRoi(path.join(SCREENSHOT_DIR, EXPECTED_SHOTS[1]), 16, 88, 26, 88);

    // -----------------------------------------------------------------------
    // STILL 3: m17-aa-03 — 玉里夜市 closure barricade + wet terrazzo + awning/sign atlas 3P
    // -----------------------------------------------------------------------
    await captureStill(3, EXPECTED_SHOTS[2], async () => {
      const t = window.__tts;
      const raw = window.__m17Cap.rawAnchor('taimali');
      const anc = { x: raw.x, y: raw.y + 0.17, z: raw.z, yaw: raw.yaw };
      window.__m17Anchors = { ...(window.__m17Anchors ?? {}), taimali: anc };
      window.__m17Cap.setM11ZoneVisible('taimali', true);
      await t.m13Aa.stageTownStreetscape(raw.x, raw.y + 0.10, raw.z, raw.yaw);
      window.__m17Cap.setM13Town(true);
      window.__m17Cap.hideAmbientTownSigns();
      t.m14Aa.setRegime('RAIN_NEON_NIGHT', { todHoursOverride: 19 + 22 / 60, wetnessOverride: 0.94, rainOverride: 0.42, wiperOverride: 'OFF' });
      window.__m17Cap.setM14Hook('night_rain');
      window.__m17Cap.placeTruck(anc, 'TIER_2B_REEFER_DUAL', 3.15, 18.3, 0.02, 0);
      await t.m17Aa.stageStill(3, { anchor: anc });
      const pts = [
        [-4.85, 2.05, 12],
        [4.85, 2.05, 13],
        [4.85, 2.05, 24],
        [-4.85, 2.05, 33],
        [0, 2.35, 25.2],
      ];
      t.m14Aa.controller.registerAnalyticLightCandidates(pts.map(([x, y, z], i) => {
        const p = window.__m17Cap.local(anc, x, y, z);
        return {
          x: p.x, y: p.y, z: p.z,
          colorRgb: i === 4 ? [1.42, 0.36, 0.22] : (i % 2 === 0 ? [1.58, 0.82, 0.28] : [1.22, 0.94, 0.62]),
          intensity: i === 4 ? 9.5 : 9.0,
          rangeM: 18,
          reflectInPuddles: true,
        };
      }));
      window.__m17Cap.setCamLocal(anc, 0.0, 2.55, 11.8, 0.0, 1.10, 24.8, 0.95);
      t.setPaused(true);
    }, null, async () => {
      window.__m17Cap.setM14Hook('night_rain');
    });
    roiAudits.s3NightSign = await measureRoi(path.join(SCREENSHOT_DIR, EXPECTED_SHOTS[2]), 24, 76, 20, 64);
    roiAudits.s3Terrazzo = await measureRoi(path.join(SCREENSHOT_DIR, EXPECTED_SHOTS[2]), 10, 90, 68, 96);

    // -----------------------------------------------------------------------
    // STILL 4: m17-aa-04 — T0 125cc scooter walk-speed in night market corridor 1P
    // -----------------------------------------------------------------------
    const still4 = await captureStill(
      4,
      EXPECTED_SHOTS[3],
      async () => {
        const t = window.__tts;
        const c = t.courier;
        const anc = window.__m17Anchors.taimali;
        const yaw = anc.yaw;
        const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
        window.__m17Cap.setM11ZoneVisible('taimali', true);
        window.__m17Cap.setM13Town(true);
        window.__m17Cap.hideAmbientTownSigns();
        t.m14Aa.setRegime('RAIN_NEON_NIGHT', { todHoursOverride: 21 + 12 / 60, wetnessOverride: 0.95, rainOverride: 0.44, wiperOverride: 'OFF' });
        window.__m17Cap.setM14Hook('night_rain');
        t.truck.tractorRoot.setEnabled(false);
        t.truck.speed = 0;
        const sx = anc.x + fx * 21.5 + rx * 0.35;
        const sz = anc.z + fz * 21.5 + rz * 0.35;
        const sy = anc.y + 0.035;
        window.__m17Still4 = { sx, sy, sz, yaw };
        await t.m16Aa.stageStill(2, {
          anchor: anc,
          scooterPose: { x: sx, y: sy, z: sz, yawRad: yaw, leanDeg: 6.0, forkSteerDeg: 4.0, speedKmh: 11.5, radioTickerZh: '夜市徒步區 125cc 減速至 12km/h 以下' },
        });
        window.__m17Cap.disableM16StageOverlays();
        window.__m17Cap.setM16ScooterVisible(true);
        await t.m17Aa.stageStill(4, { anchor: anc });
        window.__m17Cap.cleanS4NightMarket();
        c.m4.parkWipers();
        c.m11.setDriveTelemetryOverride(11);
        t.setCamOverride(sx - fx * 0.33, sy + 1.33, sz - fz * 0.33, sx + fx * 6.6, sy + 0.62, sz + fz * 6.6, 1.02);
        const pts = [
          [-4.85, 2.0, 21],
          [4.85, 2.0, 22],
          [4.85, 2.0, 31],
          [-4.85, 2.0, 31],
        ];
        t.m14Aa.controller.registerAnalyticLightCandidates(pts.map(([x, y, z], i) => {
          const p = window.__m17Cap.local(anc, x, y, z);
          return {
            x: p.x, y: p.y, z: p.z,
            colorRgb: i % 2 === 0 ? [1.55, 0.82, 0.28] : [1.32, 0.94, 0.62],
            intensity: 8.8,
            rangeM: 18,
            reflectInPuddles: true,
          };
        }));
        t.setPaused(true);
      },
      async () => auditRtt(['mirror_rtt_L', 'mirror_rtt_R']),
      async () => {
        const t = window.__tts;
        const st = window.__m17Still4;
        window.__m17Cap.setM14Hook('night_rain');
        window.__m17Cap.boostScooterDash();
        window.__m17Cap.cleanS4NightMarket();
        window.__m17Cap.bindScooterMirrors(st.sx, st.sy, st.sz, st.yaw, true);
        window.__m17Cap.overlay(
          '<div style="font-size:22px;font-weight:800;color:#FDE68A;letter-spacing:.5px">夜市徒步區 · 125cc 減速至 12 km/h 以下</div>',
          'left:50%;top:58px;transform:translateX(-50%);padding:10px 24px;background:rgba(6,16,28,.84);border:1px solid rgba(250,204,21,.7);border-radius:999px;box-shadow:0 0 18px rgba(250,204,21,.22);',
        );
        t.setPaused(true);
      },
    );

    // -----------------------------------------------------------------------
    // STILL 5: m17-aa-05 — 廟埕紅磚與觀音山花崗岩 temple courtyard + T2A 3P
    // -----------------------------------------------------------------------
    await captureStill(5, EXPECTED_SHOTS[4], async () => {
      const t = window.__tts;
      const raw = window.__m17Cap.rawAnchor('taimali');
      const anc = { x: raw.x, y: raw.y + 0.17, z: raw.z, yaw: raw.yaw };
      window.__m17Cap.setM11ZoneVisible('taimali', false);
      window.__m17Cap.setM13Town(false);
      window.__m17Cap.hideAmbientTownSigns();
      t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 9 + 25 / 60, wetnessOverride: 0.10, rainOverride: 0, wiperOverride: 'OFF' });
      window.__m17Cap.placeTruck(anc, 'TIER_2A_BOX_3T5', 2.9, 31.2, 0.12, 0);
      await t.m17Aa.stageStill(5, { anchor: anc });
      window.__m17Cap.setCamLocal(anc, -4.2, 2.55, 15.6, 0.5, 1.95, 35.5, 0.93);
      const l1 = window.__m17Cap.local(anc, -2.15, 4.3, 42.5);
      const l2 = window.__m17Cap.local(anc, 2.15, 4.3, 42.5);
      t.m14Aa.controller.registerAnalyticLightCandidates([
        { x: l1.x, y: l1.y, z: l1.z, colorRgb: [1.45, 0.34, 0.18], intensity: 4.0, rangeM: 9, reflectInPuddles: false },
        { x: l2.x, y: l2.y, z: l2.z, colorRgb: [1.45, 0.34, 0.18], intensity: 4.0, rangeM: 9, reflectInPuddles: false },
      ]);
      t.setPaused(true);
    }, null, async () => {
      window.__m17Cap.clearOverlay();
    });
    roiAudits.s5TempleFloor = await measureRoi(path.join(SCREENSHOT_DIR, EXPECTED_SHOTS[4]), 12, 88, 58, 96);
    roiAudits.s5TempleWall = await measureRoi(path.join(SCREENSHOT_DIR, EXPECTED_SHOTS[4]), 52, 90, 15, 60);

    // -----------------------------------------------------------------------
    // STILL 6: m17-aa-06 — 花東縱谷農路碎石路肩 + paddies + T2A 3P
    // -----------------------------------------------------------------------
    await captureStill(6, EXPECTED_SHOTS[5], async () => {
      const t = window.__tts;
      const anc = window.__m17Anchors.taimali;
      window.__m17Cap.setM11ZoneVisible('taimali', false);
      window.__m17Cap.setM13Town(false);
      window.__m17Cap.hideAmbientTownSigns();
      t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 7 + 35 / 60, wetnessOverride: 0.0, rainOverride: 0, wiperOverride: 'OFF' });
      window.__m17Cap.hideValleyWorldBackdrop();
      window.__m17Cap.placeTruck(anc, 'TIER_2A_BOX_3T5', 0.35, 30.0, 0.03, 0);
      await t.m17Aa.stageStill(6, { anchor: anc });
      window.__m17Cap.hideValleyWorldBackdrop();
      window.__m17Cap.setCamLocal(anc, 4.7, 2.6, 15.4, -0.6, 1.35, 35.0, 0.94);
      t.setPaused(true);
    });
    roiAudits.s6Gravel = await measureRoi(path.join(SCREENSHOT_DIR, EXPECTED_SHOTS[5]), 4, 66, 68, 96);
    roiAudits.s6Paddy = await measureRoi(path.join(SCREENSHOT_DIR, EXPECTED_SHOTS[5]), 64, 98, 35, 70);

    // -----------------------------------------------------------------------
    // STILL 7: m17-aa-07 — 焚風熱浪冷鏈警報 T2B 1P cab crossing dry gravel valley
    // -----------------------------------------------------------------------
    await captureStill(7, EXPECTED_SHOTS[6], async () => {
      const t = window.__tts;
      const c = t.courier;
      const anc = window.__m17Anchors.taimali;
      window.__m17Cap.setM11ZoneVisible('taimali', false);
      window.__m17Cap.setM13Town(false);
      window.__m17Cap.hideAmbientTownSigns();
      t.m14Aa.setRegime('CLEAR_NOON', { todHoursOverride: 13 + 35 / 60, wetnessOverride: 0.02, rainOverride: 0, wiperOverride: 'OFF' });
      window.__m17Cap.setM14Hook('foehn');
      window.__m17Cap.hideValleyWorldBackdrop();
      window.__m17Cap.placeTruck(anc, 'TIER_2B_REEFER_DUAL', 0.0, 30.2, -0.32, 13.0);
      await t.m17Aa.stageStill(7, { anchor: anc });
      window.__m17Cap.tuneS7Asphalt();
      window.__m17Cap.hideValleyWorldBackdrop();
      t.setCamera('cab');
      c.m4.setPerspective('cockpit_1p');
      c.m4.parkWipers();
      c.m4.setAaShowcaseOverride({ turnSignal: 'off', wiperMode: 'off', exhaustBrake: 'off', steeringWheelDeg: 0, longitudinalG: 0, lateralG: 0 });
      c.m11.setDriveTelemetryOverride(46);
      t.resetLook();
      t.setPaused(true);
    }, null, async () => {
      const t = window.__tts;
      window.__m17Cap.hideValleyWorldBackdrop();
      window.__m17Cap.tuneS7Asphalt();
      window.__m17Cap.setM14Hook('foehn');
      t.truck.speed = 13;
      t.courier.m11.setDriveTelemetryOverride(46);
      const rig = t.courier.m4.getRig();
      if (rig) {
        const atlas = rig.atlas;
        atlas.updateCabCluster(14286, 'D3', 46, 72, '冷凍 -18.0°C / 冷藏 +8.2°C', 2250);
        const tex = atlas.texture;
        const ctx = tex.getContext();
        ctx.save();
        ctx.fillStyle = '#7C2D12';
        ctx.fillRect(136, 10, 240, 20);
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2;
        ctx.strokeRect(136, 10, 240, 20);
        ctx.fillStyle = '#FDE68A';
        ctx.font = 'bold 11.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('冷藏 +8.2°C ⚠ 焚風溫控警示', 256, 20);
        ctx.save();
        ctx.translate(768, 256);
        ctx.fillStyle = '#08141F';
        ctx.fillRect(146, 216, 110, 28);
        ctx.fillStyle = '#5EEAD4';
        ctx.font = 'bold 13px monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText('ETA 16:42', 244, 234);
        ctx.restore();
        ctx.restore();
        tex.update(true);
        atlas.updateCabCluster = () => {};
        atlas.updateLiveGpsMiniMap = () => {};
      }
      if (rig && !rig.__m17MirrorWrap) {
        rig.__m17MirrorWrap = true;
        const origUpd = rig.update.bind(rig);
        rig.update = (input) => {
          const out = origUpd(input);
          try {
            window.__m17Cap.bindCabMirrors(window.__m17Anchors.taimali, 'foehn');
          } catch {
            /* ignore */
          }
          return out;
        };
      }
      window.__m17Cap.bindCabMirrors(window.__m17Anchors.taimali, 'foehn');
      window.__m17Cap.overlay(
        '<div style="display:flex;gap:14px;align-items:center"><div style="font-size:26px;font-weight:800;color:#FCD34D">焚風高溫警報 39.5°C</div><div style="font-size:18px;font-weight:700;color:#FDBA74">花東縱谷 · 冷鏈熱負荷 2.68x</div></div>' +
        '<div style="margin-top:8px;font-size:20px;font-weight:800;color:#FCA5A5">冷藏 +8.2°C ⚠ 溫控警示 · 請縮短開門時間</div>',
        'left:44px;top:40px;padding:14px 22px;background:rgba(45,18,6,.78);border:1px solid rgba(251,191,36,.72);border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.32);',
      );
      t.setPaused(true);
    });

    // -----------------------------------------------------------------------
    // STILL 8: m17-aa-08 — Depot T2B + T0 hot-swap with harbor quay canopy & iceboxes 3P
    // -----------------------------------------------------------------------
    await captureStill(8, EXPECTED_SHOTS[7], async () => {
      const t = window.__tts;
      const anc = window.__m17Anchors.dawu;
      window.__m17Cap.setM11ZoneVisible('dawu', true);
      window.__m17Cap.hideHarborPierSteel();
      window.__m17Cap.setM13Town(false);
      t.m14Aa.setRegime('PACIFIC_DAWN', { todHoursOverride: 6 + 42 / 60, wiperOverride: 'OFF', wetnessOverride: 0.18, rainOverride: 0 });
      window.__m17Cap.setM14Hook('harbor_fill');
      const sx = window.__m17Cap.local(anc, 1.6, 0.04, 21.6);
      const syaw = anc.yaw + 0.55;
      await t.m16Aa.stageStill(2, {
        anchor: anc,
        scooterPose: { x: sx.x, y: sx.y, z: sx.z, yawRad: syaw, leanDeg: -5.5, forkSteerDeg: -8, speedKmh: 0, radioTickerZh: '營業所換車區 貨物託管切換中' },
      });
      window.__m17Cap.disableM16StageOverlays();
      window.__m17Cap.setM16ScooterVisible(true);
      await t.m17Aa.stageStill(8, { anchor: anc });
      window.__m17Cap.placeTruck(anc, 'TIER_2B_REEFER_DUAL', 7.2, 28.7, 0.04, 0);
      window.__m17Cap.setCamLocal(anc, -2.8, 2.9, 14.2, 4.4, 1.35, 27.0, 0.98);
      const l1 = window.__m17Cap.local(anc, 8.3, 3.95, 25.5);
      const l2 = window.__m17Cap.local(anc, 8.3, 3.95, 31.5);
      t.m14Aa.controller.registerAnalyticLightCandidates([
        { x: l1.x, y: l1.y, z: l1.z, colorRgb: [1.52, 1.2, 0.74], intensity: 10.5, rangeM: 14, reflectInPuddles: false },
        { x: l2.x, y: l2.y, z: l2.z, colorRgb: [1.52, 1.2, 0.74], intensity: 10.5, rangeM: 14, reflectInPuddles: false },
      ]);
      t.setPaused(true);
    }, null, async () => {
      window.__m17Cap.setM14Hook('harbor_fill');
    });

    // -----------------------------------------------------------------------
    // STILL 9: m17-aa-09 — Rival couriers two-stage left-turn intersection 3P
    // -----------------------------------------------------------------------
    await captureStill(9, EXPECTED_SHOTS[8], async () => {
      const t = window.__tts;
      const raw = window.__m17Cap.rawAnchor('taimali');
      const ancFresh = { x: raw.x, y: raw.y + 0.17, z: raw.z, yaw: raw.yaw };
      window.__m17Anchors.taimali = ancFresh;
      window.__m17Cap.setM11ZoneVisible('taimali', true);
      await t.m13Aa.stageTownStreetscape(raw.x, raw.y + 0.10, raw.z, raw.yaw);
      window.__m17Cap.setM13Town(true);
      window.__m17Cap.hideAmbientTownSigns();
      window.__m17Cap.hideTruck(true);
      for (const m of t.scene.meshes) {
        if (/^(m13_career_qilou_crossRoad|m13_career_qilou_roadDeck|m13_town_(cl_|edge|cw_|grate)|m13_career_qilou_roadDeck)/i.test(m.name)) {
          m.setEnabled(false);
        }
      }
      t.m14Aa.setRegime('PURPLE_DUSK', { todHoursOverride: 17 + 56 / 60, wetnessOverride: 0.48, rainOverride: 0, wiperOverride: 'OFF' });
      window.__m17Cap.setM14Hook('indigo_dusk');
      await t.m17Aa.stageStill(9, { anchor: ancFresh });
      window.__m17Cap.tuneS9Asphalt();
      const l1 = window.__m17Cap.local(ancFresh, -4.6, 2.75, 20.5);
      const l2 = window.__m17Cap.local(ancFresh, 4.6, 2.75, 25.2);
      const l3 = window.__m17Cap.local(ancFresh, 0.0, 2.9, 25.0);
      const l4 = window.__m17Cap.local(ancFresh, 0.0, 4.4, 22.4);
      t.m14Aa.controller.registerAnalyticLightCandidates([
        { x: l1.x, y: l1.y, z: l1.z, colorRgb: [1.48, 0.78, 0.28], intensity: 8.2, rangeM: 20, reflectInPuddles: true },
        { x: l2.x, y: l2.y, z: l2.z, colorRgb: [0.92, 0.86, 1.22], intensity: 6.4, rangeM: 18, reflectInPuddles: true },
        { x: l3.x, y: l3.y, z: l3.z, colorRgb: [1.35, 0.38, 0.24], intensity: 6.8, rangeM: 16, reflectInPuddles: true },
        { x: l4.x, y: l4.y, z: l4.z, colorRgb: [1.2, 1.12, 1.0], intensity: 14.0, rangeM: 20, reflectInPuddles: true },
      ]);
      window.__m17Cap.setCamLocal(ancFresh, -1.2, 3.15, 11.4, 1.0, 1.18, 22.5, 0.94);
      t.setPaused(true);
    }, null, async () => {
      window.__m17Cap.tuneS9Asphalt();
      window.__m17Cap.setM14Hook('indigo_dusk');
    });

    // -----------------------------------------------------------------------
    // STILL 10: m17-aa-10 — Night scooter maintenance shop open bay + 1P HUD
    // -----------------------------------------------------------------------
    const still10 = await captureStill(
      10,
      EXPECTED_SHOTS[9],
      async () => {
        const t = window.__tts;
        const c = t.courier;
        const anc = window.__m17Anchors.taimali;
        window.__m17Cap.setM11ZoneVisible('taimali', false);
        window.__m17Cap.setM13Town(false);
        window.__m17Cap.hideAmbientTownSigns();
        t.m14Aa.setRegime('RAIN_NEON_NIGHT', { todHoursOverride: 20 + 24 / 60, wetnessOverride: 0.90, rainOverride: 0.36, wiperOverride: 'OFF' });
        window.__m17Cap.setM14Hook('night_rain');
        t.truck.tractorRoot.setEnabled(false);
        t.truck.speed = 0;
        const sxw = window.__m17Cap.local(anc, 0.2, 0.39, 29.3);
        const syaw = anc.yaw + 0.34;
        await t.m16Aa.stageStill(2, {
          anchor: anc,
          scooterPose: { x: sxw.x, y: sxw.y, z: sxw.z, yawRad: syaw, leanDeg: 0, forkSteerDeg: -8, speedKmh: 0, radioTickerZh: '東榮機車行 傳動保養完成 冷鏈內襯正常' },
        });
        window.__m17Cap.suppressAmbientTraffic();
        window.__m17Cap.disableM16StageOverlays();
        window.__m17Cap.setM16ScooterVisible(true);
        await t.m17Aa.stageStill(10, { anchor: anc });
        const eyeW = window.__m17Cap.local(anc, -1.6, 1.64, 20.6);
        const tgtW = window.__m17Cap.local(anc, 0.15, 1.42, 28.6);
        if (typeof t.m16Aa?.stageOnFootFirstPerson === 'function') {
          t.m16Aa.stageOnFootFirstPerson({ x: eyeW.x, y: anc.y + 0.03, z: eyeW.z }, tgtW);
        }
        for (const m of t.scene.meshes) {
          if (/^wp3_courier_avatar/i.test(m.name)) m.setEnabled(false);
        }
        t.setCamOverride(eyeW.x, eyeW.y, eyeW.z, tgtW.x, tgtW.y, tgtW.z, 0.95);
        const l1 = window.__m17Cap.local(anc, 0.0, 2.55, 29.8);
        const l2 = window.__m17Cap.local(anc, -1.8, 1.85, 31.0);
        const l3 = window.__m17Cap.local(anc, 1.6, 1.65, 30.6);
        t.m14Aa.controller.registerAnalyticLightCandidates([
          { x: l1.x, y: l1.y, z: l1.z, colorRgb: [1.65, 1.18, 0.68], intensity: 10.5, rangeM: 12, reflectInPuddles: false },
          { x: l2.x, y: l2.y, z: l2.z, colorRgb: [1.4, 1.12, 0.72], intensity: 6.0, rangeM: 8, reflectInPuddles: false },
          { x: l3.x, y: l3.y, z: l3.z, colorRgb: [1.35, 1.15, 0.78], intensity: 5.0, rangeM: 7, reflectInPuddles: false },
        ]);
        t.setPaused(true);
      },
      async () => auditRtt(['mirror_rtt_L', 'mirror_rtt_R']),
      async () => {
        const t = window.__tts;
        window.__m17Cap.setM14Hook('night_rain');
        const st = t.m17Aa?.runtime?.getMaintenanceHudState?.() ?? {
          fuelLiters: 5.2,
          rearTreadMm: 4.1,
          brakePadMm: 3.4,
          cvtHealth01: 0.78,
          linerIntegrity01: 0.86,
          maintenanceCostNtd: 1480,
        };
        const fuel = Number(st.fuelLiters ?? 5.2).toFixed(1);
        const brake = Number(st.brakePadMm ?? 3.4).toFixed(1);
        const tread = Number(st.rearTreadMm ?? 4.1).toFixed(1);
        const cvtPct = Math.round(Math.max(0, Math.min(1, Number(st.cvtHealth01 ?? 0.78))) * 100);
        const linerPct = Math.round(Math.max(0, Math.min(1, Number(st.linerIntegrity01 ?? 0.86))) * 100);
        const cost = Math.max(1, Math.round(Number(st.maintenanceCostNtd ?? 1480))).toLocaleString('en-US');
        window.__m17Cap.overlay(
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:18px;border-bottom:1px solid rgba(251,191,36,.45);padding-bottom:10px;margin-bottom:12px">' +
          '<div style="font-size:23px;font-weight:800;color:#FDE68A">東榮機車行 · T0 125cc 保養結算</div>' +
          '<div style="font-size:14px;font-weight:700;color:#86EFAC">保養完成 · 可出車</div></div>' +
          '<div style="display:grid;grid-template-columns:auto auto;gap:6px 24px;font-size:17px;line-height:1.38">' +
          '<div style="color:#CBD5E1">機油更換（10W-40）</div><div style="text-align:right;font-weight:800;color:#F8FAFC">0.8 L</div>' +
          '<div style="color:#CBD5E1">92 無鉛汽油</div><div style="text-align:right;font-weight:800;color:#F8FAFC">' + fuel + ' L</div>' +
          '<div style="color:#CBD5E1">煞車皮</div><div style="text-align:right;font-weight:800;color:#F8FAFC">' + brake + ' mm</div>' +
          '<div style="color:#CBD5E1">輪胎耗損（後輪）</div><div style="text-align:right;font-weight:800;color:#F8FAFC">' + tread + ' mm · 合法</div>' +
          '<div style="color:#CBD5E1">CVT 傳動皮帶 / 冷鏈內襯</div><div style="text-align:right;font-weight:800;color:#F8FAFC">' + cvtPct + '% / ' + linerPct + '%</div>' +
          '<div style="color:#FDE68A;font-weight:800;padding-top:6px;border-top:1px solid rgba(148,163,184,.3)">保養費用</div><div style="text-align:right;font-size:22px;font-weight:900;color:#FDE68A;padding-top:6px;border-top:1px solid rgba(148,163,184,.3)">NT$ ' + cost + '</div>' +
          '</div>',
          'right:54px;bottom:46px;width:410px;padding:18px 22px;background:rgba(7,17,28,.86);border:1px solid rgba(251,191,36,.5);border-radius:16px;box-shadow:0 12px 34px rgba(0,0,0,.45);',
        );
        t.setPaused(true);
      },
    );

    // -----------------------------------------------------------------------
    // M17 module suite after staging (report live budget telemetry)
    // -----------------------------------------------------------------------
    const liveBudget = await page.evaluate(() => {
      const t = window.__tts;
      const a = t.m17Aa.audit();
      return {
        careerEstVramMb: a.careerEstVramMb,
        maxMats: t.scene.materials.length,
        stage2ColdMs: Number(window.__ttsFullReadyMs.toFixed(1)),
        residentZonePlates: a.residentZonePlates,
      };
    });
    const m17Suite = await page.evaluate((budget) => window.__courierM17SimSuite(budget), liveBudget);
    const moduleKeys = Object.keys(m17Suite.modules);
    recordCheck(
      checks,
      'M17_MODULES_8_PURE_TS_PROBES',
      moduleKeys.length === 8 && moduleKeys.every((k) => m17Suite.modules[k].passed === true),
      `${moduleKeys.filter((k) => m17Suite.modules[k].passed).length}/8 module probes passed: harbor=${m17Suite.modules.harborAuction.passed}, nightMarket=${m17Suite.modules.nightMarket.passed}, parcel=${m17Suite.modules.parcelFragility.passed}, microclimate=${m17Suite.modules.microclimate.passed}, shift=${m17Suite.modules.townshipShift.passed}, rivalAi=${m17Suite.modules.rivalAi.passed}, maintenance=${m17Suite.modules.maintenanceEconomy.passed}, grammar=${m17Suite.modules.dispatchGrammar.passed}`,
    );
    for (let i = 0; i < 6; i += 1) {
      const id = `SIM-17-0${i + 1}`;
      recordCheck(
        checks,
        id,
        m17Suite.verifierResults[i] === 1 && m17Suite.verifierFailCodes[i] === 0,
        `${m17Suite.verifierResults[i] === 1 ? 'PASS' : 'FAIL'} | failCode=${m17Suite.verifierFailCodes[i]} | snapshot=${JSON.stringify({ boxTempC: m17Suite.snapshot.boxTempC, nightMarketClosed: m17Suite.snapshot.nightMarketClosed, usingScooter125: m17Suite.snapshot.usingScooter125, parcelIntegrity01: m17Suite.snapshot.parcelIntegrity01, parcelMoisture01: m17Suite.snapshot.parcelMoisture01, rearTreadMm: m17Suite.snapshot.rearTreadMm, balanceNtd: m17Suite.snapshot.balanceNtd, careerEstVramMb: m17Suite.snapshot.careerEstVramMb, maxMats: m17Suite.snapshot.maxMats, residentZonePlates: m17Suite.snapshot.residentZonePlates })}`,
      );
    }
    recordCheck(
      checks,
      'SIM-17_VERIFIER_ALL_6',
      m17Suite.allPassed === true && m17Suite.passedCount === 6,
      `passedCount=${m17Suite.passedCount}/6, allModulesPassed=${moduleKeys.every((k) => m17Suite.modules[k].passed)}, budgetTelemetry=${JSON.stringify(liveBudget)}`,
    );

    // Zone residency + per-shot plate audit
    const allZoneOk = pbrShotAudits.every((s) => s.zoneOk === true);
    const maxResidentSeen = Math.max(...pbrShotAudits.map((s) => s.resident));
    recordCheck(
      checks,
      'M17_PBR_ZONE_RESIDENCY_AND_BINDING',
      allZoneOk && maxResidentSeen <= 2 && maxResidentSeen <= CAPS.maxResidentZonePlates,
      `10/10 stills zone binding ok=${allZoneOk}, maxResidentZonePlates=${maxResidentSeen} (<=2), loaded/evicted plates=${JSON.stringify(pbrShotAudits.map((s) => `${s.index}:${s.zone}:${s.plates.length}`))}`,
    );

    // Mirror gates for scooter stills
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
      'M17_DUAL_RTT_MIRRORS_NIGHT',
      dualOk(still4.afterAudit) && dualOk(still10.afterAudit),
      `still4 L=${still4.afterAudit?.mirror_rtt_L?.darkPct}%, R=${still4.afterAudit?.mirror_rtt_R?.darkPct}% | still10 L=${still10.afterAudit?.mirror_rtt_L?.darkPct}%, R=${still10.afterAudit?.mirror_rtt_R?.darkPct}% (<${CAPS.maxNightMirrorDarkPct}%)`,
    );

    // -----------------------------------------------------------------------
    // Aggregate Runtime Budgets
    // -----------------------------------------------------------------------
    const maxCareerEst = Math.max(...shotMetrics.map((m) => m.estVramMB));
    const maxCrucibleEst = Math.max(...shotMetrics.map((m) => m.crucibleEstVramMB));
    const maxDraws = Math.max(...shotMetrics.map((m) => m.draws));
    const maxMats = Math.max(...shotMetrics.map((m) => m.mats));
    const maxRawVram = Math.max(...shotMetrics.map((m) => m.rawVramMB));
    recordCheck(
      checks,
      'G1_M17_RUNTIME_BUDGETS',
      maxCareerEst <= CAPS.maxCareerVramMB &&
        maxCareerEst <= CAPS.hardCapCareerVramMB &&
        maxCrucibleEst <= CAPS.maxCrucibleVramMB &&
        maxDraws <= CAPS.maxActiveDraws &&
        maxMats <= CAPS.maxActiveMaterials &&
        zeroGcProbe.heapGrowthMB < CAPS.maxHeapGrowthMB,
      `careerEstVram=${maxCareerEst}/${CAPS.maxCareerVramMB}MB (hard cap ${CAPS.hardCapCareerVramMB}MB), crucibleEstVram=${maxCrucibleEst}/${CAPS.maxCrucibleVramMB}MB, maxDraws=${maxDraws}/${CAPS.maxActiveDraws}, maxMats=${maxMats}/${CAPS.maxActiveMaterials}, heapGrowth=${zeroGcProbe.heapGrowthMB}MB (<1.0) | rawMeasuredRGBA max=${maxRawVram}MB`,
    );

    recordCheck(
      checks,
      'G0_ZERO_ERRORS_AND_CDN',
      externalCdnViolations.length === 0 && pageErrors.length === 0 && httpErrors.length === 0,
      `cdn=${externalCdnViolations.length}, pageErrors=${pageErrors.length}, http404=${httpErrors.length}${pageErrors.length ? ' | ' + pageErrors.slice(0, 3).join(' ; ') : ''}`,
    );

    // Stills existence, 2560x1440 dimensions, luminance/variance audit
    const missingShots = [];
    const qualityBad = [];
    for (const f of EXPECTED_SHOTS) {
      const p = path.join(SCREENSHOT_DIR, f);
      if (!existsSync(p) || statSync(p).size < 30_000) {
        missingShots.push(f);
        continue;
      }
      const meta = await sharp(p).metadata();
      const metrics = await imageMetrics(p);
      stillDimensionAudit.push({
        shot: f,
        width: meta.width,
        height: meta.height,
        kb: Number((statSync(p).size / 1024).toFixed(1)),
        ...metrics,
      });
      if (meta.width !== 2560 || meta.height !== 1440) missingShots.push(`${f} (${meta.width}x${meta.height})`);
      if (metrics.meanLum < 24 || metrics.meanLum > 228 || metrics.stdLum < 10 || metrics.darkPct > 72 || metrics.brightPct > 25) {
        qualityBad.push(`${f}:${JSON.stringify(metrics)}`);
      }
    }
    recordCheck(
      checks,
      'G0_10_M17_STILLS_CAPTURED',
      missingShots.length === 0,
      `${EXPECTED_SHOTS.length - missingShots.length}/10 fresh 2560x1440 stills${missingShots.length ? ' missing: ' + missingShots.join(',') : ''}`,
    );
    recordCheck(
      checks,
      'G0_10_M17_STILLS_VISUAL_HEALTH',
      qualityBad.length === 0,
      `10/10 non-blank luminance/variance/dark/bright checks${qualityBad.length ? ' | bad: ' + qualityBad.slice(0, 3).join(' ; ') : ''}`,
    );

    // ROI visual gates for M17 plates / atlases / signs
    recordCheck(
      checks,
      'M17_ROI_HARBOR_QUAY_CONCRETE',
      roiAudits.s1HarborQuay.meanLum >= 55 &&
        roiAudits.s1HarborQuay.meanLum <= 205 &&
        roiAudits.s1HarborQuay.stdLum >= 8 &&
        roiAudits.s1HarborQuay.darkPct <= 45,
      `S1 quay ROI: meanLum=${roiAudits.s1HarborQuay.meanLum}, stdLum=${roiAudits.s1HarborQuay.stdLum}, darkPct=${roiAudits.s1HarborQuay.darkPct}%`,
    );
    recordCheck(
      checks,
      'M17_ROI_HARBOR_ICEBOX_ATLAS',
      roiAudits.s2IceAtlas.meanLum >= 45 &&
        roiAudits.s2IceAtlas.stdLum >= 18 &&
        roiAudits.s2IceAtlas.satMean >= 0.08,
      `S2 icebox atlas ROI: meanLum=${roiAudits.s2IceAtlas.meanLum}, stdLum=${roiAudits.s2IceAtlas.stdLum}, satMean=${roiAudits.s2IceAtlas.satMean}, warmPct=${roiAudits.s2IceAtlas.warmPct}%, coolPct=${roiAudits.s2IceAtlas.coolPct}%`,
    );
    recordCheck(
      checks,
      'M17_ROI_NIGHTMARKET_SIGN_TERRAZZO',
      roiAudits.s3NightSign.meanLum >= 45 &&
        roiAudits.s3NightSign.stdLum >= 15 &&
        roiAudits.s3Terrazzo.stdLum >= 5 &&
        roiAudits.s3Terrazzo.darkPct <= 70,
      `S3 sign ROI: meanLum=${roiAudits.s3NightSign.meanLum}, stdLum=${roiAudits.s3NightSign.stdLum}; terrazzo ROI: meanLum=${roiAudits.s3Terrazzo.meanLum}, stdLum=${roiAudits.s3Terrazzo.stdLum}, darkPct=${roiAudits.s3Terrazzo.darkPct}%`,
    );
    recordCheck(
      checks,
      'M17_ROI_TEMPLE_HONGZHUAN_GRANITE',
      roiAudits.s5TempleFloor.meanLum >= 35 &&
        roiAudits.s5TempleFloor.stdLum >= 8 &&
        roiAudits.s5TempleWall.stdLum >= 12 &&
        roiAudits.s5TempleWall.warmPct >= 8,
      `S5 courtyard floor: meanLum=${roiAudits.s5TempleFloor.meanLum}, stdLum=${roiAudits.s5TempleFloor.stdLum}; brick wall: meanLum=${roiAudits.s5TempleWall.meanLum}, stdLum=${roiAudits.s5TempleWall.stdLum}, warmPct=${roiAudits.s5TempleWall.warmPct}%`,
    );
    recordCheck(
      checks,
      'M17_ROI_HUADONG_GRAVEL_PADDY',
      roiAudits.s6Gravel.meanLum >= 40 &&
        roiAudits.s6Gravel.stdLum >= 10 &&
        roiAudits.s6Gravel.darkPct <= 45 &&
        roiAudits.s6Paddy.meanLum >= 25,
      `S6 gravel shoulder: meanLum=${roiAudits.s6Gravel.meanLum}, stdLum=${roiAudits.s6Gravel.stdLum}, darkPct=${roiAudits.s6Gravel.darkPct}%; paddy: meanLum=${roiAudits.s6Paddy.meanLum}, stdLum=${roiAudits.s6Paddy.stdLum}`,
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
        maxCareerEstVramMB: maxCareerEst,
        careerTargetCapMB: CAPS.maxCareerVramMB,
        careerHardCapMB: CAPS.hardCapCareerVramMB,
        maxCrucibleEstVramMB: maxCrucibleEst,
        maxCrucibleCapMB: CAPS.maxCrucibleVramMB,
        maxCareerRawVramMB: maxRawVram,
        maxDraws,
        maxMats,
        heapGrowthMB: zeroGcProbe.heapGrowthMB,
        maxResidentZonePlates: maxResidentSeen,
        caps: CAPS,
      },
      pbrManifest: pbrManifest
        ? {
            plateCount: pbrManifest.plateCount,
            totalTextureMaps: pbrManifest.totalTextureMaps,
            runtimeAlbedoNormalPx: pbrManifest.runtimeAlbedoNormalPx,
            runtimeOrmPx: pbrManifest.runtimeOrmPx,
            totalEstimatedVramMb: pbrManifest.totalEstimatedVramMb,
            totalDiskBytes: pbrManifest.totalDiskBytes,
            totalEstGpuVramBc7MipmappedMiB: pbrManifest.totalEstGpuVramBc7MipmappedMiB,
          }
        : null,
      m17Suite,
      zeroGcProbe,
      pbrShotAudits,
      shotMetrics,
      roiAudits,
      stillDimensionAudit,
      liveBudget,
      externalCdnViolations,
      pageErrors,
      httpErrors,
      missingShots,
      checks,
    };

    writeFileSync(TELEMETRY_OUT_PATH, `${JSON.stringify(telemetry, null, 2)}\n`, 'utf8');
    console.log(`\nWrote M17 AA telemetry to ${TELEMETRY_OUT_PATH}`);

    const failed = checks.filter((c) => !c.passed);
    if (failed.length > 0) {
      console.error('\nM17 AA VERIFICATION FAILED:', failed.map((f) => `${f.gateId}: ${f.detail}`));
      process.exitCode = 1;
      return;
    }
    console.log('\nALL M17 AA GATES, SIM-17-01..06, 8 MODULE PROBES & 10 FRESH 2560x1440 STILLS PASSED.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    serverChild.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('Fatal error in verify-aa-m17.mjs:', err);
  process.exit(1);
});
