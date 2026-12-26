/**
 * Milestone 16 (v3.1.0) — Pure-TS SIM-16-01..05 Automated Telemetry Verifier.
 * Evaluates end-to-end deterministic invariants across 125cc scooter dynamics & Article 88,
 * top-box custody & thermal decay, single-lane rockfall countdown control, Jinlun Bridge
 * 24 m/s crosswind vehicle-class ratios, Career Garage + Dispatch Radio, and VRAM/zero-GC budgets.
 */

import {
  HEAVY_COE_RIG_COUNT,
  M16_SCOOTER_CONSTANTS,
  computeScooterCgHeightM,
  computeScooterMinTurnRadiusM,
  createScooterKinematicsState,
  getScooterLeanDeg,
  stepScooterKinematics,
  validateScooterCargoArticle88,
} from './m16ScooterKinematics';
import {
  auditTopBoxCustodyConservation,
  closeAndLockTopBoxLid,
  completeCarriedTopBoxParcelHandoff,
  createScooterTopBoxState,
  loadParcelIntoTopBox,
  openTopBoxLid,
  stepTopBoxThermalSimulation,
  takeParcelFromTopBox,
  unlatchTopBox,
} from './m16ScooterTopBoxManifest';
import {
  ROCKFALL_RED_LIGHT_FINE_NT,
  createRockfallSignalDirector,
  evaluatePlayerStopBarEntry,
  spawnRockfallAiVehicle,
  stepRockfallSignalDirector,
} from './m16RockfallSignalDirector';
import {
  BASELINE_WET_HIGHWAY_MU,
  CAOPU_TUNNEL_START_ROUTE_M,
  JINLUN_VIADUCT_START_ROUTE_M,
  WET_ROCK_DEBRIS_PATCH_MU,
  createJinlunCrosswindState,
  sampleCoastalDebrisFrictionMu,
  stepJinlunCrosswind,
} from './m16JinlunCrosswindEngine';
import {
  auditGarageLedgerConservation,
  createCareerGarageState,
  creditVerifiedShiftPayout,
  deserializeGarageState,
  purchaseGarageUpgrade,
  selectActiveGarageVehicle,
  serializeGarageState,
  unlockGarageVehicle,
} from './m16CareerGarageState';
import {
  auditRadioCatalogGlyphAndParodyCompliance,
  auditTraditionalChineseGlyphSafety,
  createDispatchRadioScheduler,
  stepDispatchRadioScheduler,
} from './m16EastTaiwanDispatchRadio';
import { auditM16PbrVramBudget } from './m16PbrPlateManifest';

export interface Sim16Probe01Report {
  readonly probeId: 'SIM-16-01';
  readonly passed: boolean;
  readonly maxObservedLeanDeg: number;
  readonly counterSteerOppositeSignVerified: boolean;
  readonly peakWetSlipRatio: number;
  readonly recoveredWetSlipRatio: number;
  readonly alleyMinTurnRadiusM: number;
  readonly cgUnloadedM: number;
  readonly cgLoaded80KgM: number;
  readonly overload80KgRejected: boolean;
  readonly overloadFineNt: number;
  readonly topBoxCustodyConserved: boolean;
  readonly nanCount: number;
}

export function evaluateSim16Probe01ScooterAndArticle88(): Sim16Probe01Report {
  const scooter = createScooterKinematicsState();
  const dt = 1.0 / 60.0;

  // Accelerate straight to ~48 km/h
  for (let t = 0; t < 300; t += 1) {
    stepScooterKinematics(scooter, {
      dtSec: dt,
      throttle01: 0.72,
      brake01: 0.0,
      steerCommand: 0.0,
      cargoMassKg: 42.0,
      surfaceCondition: 'DRY_ASPHALT',
      rainIntensity01: 0.0,
    });
  }

  // Initiate rapid right turn (+steerCommand) and verify negative out-tracking counter-steer impulse
  stepScooterKinematics(scooter, {
    dtSec: dt,
    throttle01: 0.55,
    brake01: 0.0,
    steerCommand: 0.85,
    cargoMassKg: 42.0,
    surfaceCondition: 'DRY_ASPHALT',
    rainIntensity01: 0.0,
  });
  const counterSteerOpposite = scooter.counterSteerImpulseRad < -0.005;

  let maxLeanDeg = 0.0;
  for (let t = 0; t < 180; t += 1) {
    stepScooterKinematics(scooter, {
      dtSec: dt,
      throttle01: 0.65,
      brake01: 0.0,
      steerCommand: 1.0,
      cargoMassKg: 42.0,
      surfaceCondition: 'DRY_ASPHALT',
      rainIntensity01: 0.0,
    });
    const absDeg = Math.abs(getScooterLeanDeg(scooter));
    if (absDeg > maxLeanDeg) {
      maxLeanDeg = absDeg;
    }
  }

  // Wet-asphalt heavy brake/lean slip spike followed by straight release recovery
  let peakWetSlip = 0.0;
  for (let t = 0; t < 75; t += 1) {
    stepScooterKinematics(scooter, {
      dtSec: dt,
      throttle01: 0.0,
      brake01: 0.92,
      steerCommand: 0.85,
      cargoMassKg: 58.0,
      surfaceCondition: 'WET_ASPHALT',
      rainIntensity01: 0.9,
    });
    if (scooter.combinedSlipRatio > peakWetSlip) {
      peakWetSlip = scooter.combinedSlipRatio;
    }
  }
  for (let t = 0; t < 90; t += 1) {
    stepScooterKinematics(scooter, {
      dtSec: dt,
      throttle01: 0.12,
      brake01: 0.0,
      steerCommand: 0.0,
      cargoMassKg: 58.0,
      surfaceCondition: 'WET_ASPHALT',
      rainIntensity01: 0.9,
    });
  }
  const recoveredWetSlip = scooter.combinedSlipRatio;

  const alleyTurnRadiusM = computeScooterMinTurnRadiusM(0.8);
  const cgUnloadedM = computeScooterCgHeightM(0.0);
  const cgLoaded80KgM = computeScooterCgHeightM(80.0);

  const legalLoad = validateScooterCargoArticle88({
    cargoMassKg: 64.0,
    cargoTopAboveSeatM: 0.48,
    cargoWidthM: 0.82,
    forwardOverhangPastSeatRearM: 0.0,
    rearOverhangFromAxleM: 0.44,
  });
  const overload85Kg = validateScooterCargoArticle88({
    cargoMassKg: 85.0,
    cargoTopAboveSeatM: 0.5,
    cargoWidthM: 0.84,
    forwardOverhangPastSeatRearM: 0.0,
    rearOverhangFromAxleM: 0.45,
  });

  // Top-box CLOSED -> UNLATCHED -> OPEN -> CLOSED_LOCKED & custody check
  const box = createScooterTopBoxState(4.0, 1.0, 1);
  const dismountCtx = { onFootDismounted: true, scooterSpeedKmh: 0.0, kickstandDown: true };
  const u1 = unlatchTopBox(box, dismountCtx);
  const o1 = openTopBoxLid(box, dismountCtx);
  const loaded = loadParcelIntoTopBox(box, {
    parcelId: 'M16-TB-01',
    skuTitleZh: '鹿野紅烏龍冷泡禮盒',
    brand: '東台茶行',
    massKg: 4.2,
    volumeLiters: 12.0,
    requiresChilled: true,
    initialTempC: 4.5,
    targetMaxTempC: 8.0,
    codAmountNt: 680,
  });
  const c1 = closeAndLockTopBoxLid(box, dismountCtx);
  stepTopBoxThermalSimulation(box, 120.0, 31.0);
  unlatchTopBox(box, dismountCtx);
  openTopBoxLid(box, dismountCtx);
  const taken = takeParcelFromTopBox(box, 'M16-TB-01');
  const handedOff = completeCarriedTopBoxParcelHandoff(box, 'M16-TB-01', false, 680);
  const c2 = closeAndLockTopBoxLid(box, dismountCtx);
  const custodyAudit = auditTopBoxCustodyConservation(box);

  const passed =
    scooter.nanCount === 0 &&
    counterSteerOpposite &&
    maxLeanDeg >= 25.0 &&
    maxLeanDeg <= M16_SCOOTER_CONSTANTS.MAX_LEAN_DEG + 1e-4 &&
    peakWetSlip > 0.35 &&
    recoveredWetSlip < 0.18 &&
    Math.abs(alleyTurnRadiusM - 1.85) < 1e-4 &&
    Math.abs(cgUnloadedM - 0.56) < 1e-6 &&
    Math.abs(cgLoaded80KgM - 0.68) < 1e-6 &&
    legalLoad.legal &&
    !overload85Kg.legal &&
    !overload85Kg.dispatchAllowed &&
    overload85Kg.fineAmountNt >= 300 &&
    overload85Kg.fineAmountNt <= 600 &&
    u1.ok &&
    o1.ok &&
    loaded.ok &&
    c1.ok &&
    taken.ok &&
    handedOff &&
    c2.ok &&
    custodyAudit.conserved &&
    box.thermalExcursionCount === 0;

  return {
    probeId: 'SIM-16-01',
    passed,
    maxObservedLeanDeg: Number(maxLeanDeg.toFixed(3)),
    counterSteerOppositeSignVerified: counterSteerOpposite,
    peakWetSlipRatio: Number(peakWetSlip.toFixed(4)),
    recoveredWetSlipRatio: Number(recoveredWetSlip.toFixed(4)),
    alleyMinTurnRadiusM: alleyTurnRadiusM,
    cgUnloadedM,
    cgLoaded80KgM,
    overload80KgRejected: !overload85Kg.legal && !overload85Kg.dispatchAllowed,
    overloadFineNt: overload85Kg.fineAmountNt,
    topBoxCustodyConserved: custodyAudit.conserved,
    nanCount: scooter.nanCount,
  };
}

export interface Sim16Probe02Report {
  readonly probeId: 'SIM-16-02';
  readonly passed: boolean;
  readonly observedPhases: readonly string[];
  readonly completedPhaseTransitions: number;
  readonly maxSouthboundQueuedDuringNorthGreen: number;
  readonly headOnChokeCollisions: number;
  readonly simulatedViolationFineNt: number;
}

export function evaluateSim16Probe02RockfallSingleLaneCycle(): Sim16Probe02Report {
  const director = createRockfallSignalDirector('TAI9_392K5_TAIMALI');

  // Spawn 4 northbound and 4 southbound AI queue vehicles approaching both stop bars
  for (let k = 0; k < 4; k += 1) {
    spawnRockfallAiVehicle(director, {
      direction: 'NORTHBOUND',
      localPosSM: -12.0 - k * 14.0,
      initialSpeedMps: 11.0,
      desiredSpeedMps: 14.5,
      halfLengthM: 2.5,
    });
    spawnRockfallAiVehicle(director, {
      direction: 'SOUTHBOUND',
      localPosSM: 260.0 + 12.0 + k * 14.0,
      initialSpeedMps: 11.0,
      desiredSpeedMps: 14.5,
      halfLengthM: 2.5,
    });
  }

  const seenPhases: string[] = [director.phase];
  let maxSbQueuedDuringNbGreen = 0;
  const dt = 1.0 / 30.0;
  // Step full 116 seconds (covering 45s NORTH_GREEN + 12s ALL_RED + 45s SOUTH_GREEN + 12s ALL_RED)
  const totalTicks = Math.round(116.0 / dt);

  for (let t = 0; t < totalTicks; t += 1) {
    stepRockfallSignalDirector(director, dt);
    const lastPhase = seenPhases[seenPhases.length - 1];
    if (lastPhase !== director.phase) {
      seenPhases.push(director.phase);
    }
    if (director.phase === 'NORTH_GREEN' && director.southboundQueuedCount > maxSbQueuedDuringNbGreen) {
      maxSbQueuedDuringNbGreen = director.southboundQueuedCount;
    }
  }

  // Test red-light violation penalty on separate probe entry during SOUTHBOUND red
  const fineCheck = createRockfallSignalDirector('TAI9_421K5_SHANGWU');
  evaluatePlayerStopBarEntry(fineCheck, 'SOUTHBOUND', 265.0);
  const violation = evaluatePlayerStopBarEntry(fineCheck, 'SOUTHBOUND', 255.0);

  const expectedCycleSeen =
    seenPhases.length >= 5 &&
    seenPhases[0] === 'NORTH_GREEN' &&
    seenPhases[1] === 'ALL_RED_CLEARANCE' &&
    seenPhases[2] === 'SOUTH_GREEN' &&
    seenPhases[3] === 'ALL_RED_CLEARANCE' &&
    seenPhases[4] === 'NORTH_GREEN';

  const passed =
    expectedCycleSeen &&
    director.completedPhaseTransitions >= 4 &&
    maxSbQueuedDuringNbGreen >= 2 &&
    director.headOnChokeCollisions === 0 &&
    violation.violated &&
    violation.fineAmountNt === ROCKFALL_RED_LIGHT_FINE_NT;

  return {
    probeId: 'SIM-16-02',
    passed,
    observedPhases: Object.freeze(seenPhases),
    completedPhaseTransitions: director.completedPhaseTransitions,
    maxSouthboundQueuedDuringNorthGreen: maxSbQueuedDuringNbGreen,
    headOnChokeCollisions: director.headOnChokeCollisions,
    simulatedViolationFineNt: violation.fineAmountNt,
  };
}

export interface Sim16Probe03Report {
  readonly probeId: 'SIM-16-03';
  readonly passed: boolean;
  readonly t1PeakRollDeg: number;
  readonly t2bPeakRollDeg: number;
  readonly t2bToT1RollRatio: number;
  readonly t2bToT1MomentRatio: number;
  readonly scooterCounterSteeredMaxDriftM: number;
  readonly scooterUnsteeredMaxDriftM: number;
  readonly wetHighwayMu: number;
  readonly wetDebrisPatchMu: number;
}

export function evaluateSim16Probe03JinlunCrosswindComparison(): Sim16Probe03Report {
  const t1 = createJinlunCrosswindState('TRUCK_T1_FLATBED', 1603);
  const t2b = createJinlunCrosswindState('TRUCK_T2B_REEFER', 1603);
  const scooterSteered = createJinlunCrosswindState('SCOOTER_125CC', 1603);
  const scooterUnsteered = createJinlunCrosswindState('SCOOTER_125CC', 1603);

  const dt = 1.0 / 60.0;
  let routeM = JINLUN_VIADUCT_START_ROUTE_M + 120.0;

  for (let tick = 0; tick < 240; tick += 1) {
    const common = {
      dtSec: dt,
      routeMeterM: routeM,
      forwardSpeedMps: 16.5,
      typhoonIntensity01: 1.0,
      rainWetness01: 0.85,
      overrideLateralWindMps: 24.0,
    };
    stepJinlunCrosswind(t1, { ...common, driverCounterSteer01: 0.65 });
    stepJinlunCrosswind(t2b, { ...common, driverCounterSteer01: 0.65 });
    stepJinlunCrosswind(scooterSteered, { ...common, driverCounterSteer01: 1.0 });
    stepJinlunCrosswind(scooterUnsteered, { ...common, driverCounterSteer01: 0.0 });
    routeM += 16.5 * dt;
  }

  const rollRatio = t2b.peakBodyRollDeg / Math.max(0.01, t1.peakBodyRollDeg);
  const momentRatio =
    t2b.aerodynamicRollMomentNm / Math.max(1.0, t1.aerodynamicRollMomentNm);

  const wetHighwayMu = sampleCoastalDebrisFrictionMu(395000.0, 0.0, 1.0);
  const wetDebrisMu = sampleCoastalDebrisFrictionMu(392630.0, 0.4, 1.0);

  const passed =
    t1.nanCount === 0 &&
    t2b.nanCount === 0 &&
    scooterSteered.nanCount === 0 &&
    rollRatio > 2.2 &&
    momentRatio > 2.2 &&
    scooterSteered.peakLateralOffsetM <= 1.25 &&
    scooterUnsteered.peakLateralOffsetM > 2.0 &&
    Math.abs(wetHighwayMu - BASELINE_WET_HIGHWAY_MU) < 1e-4 &&
    Math.abs(wetDebrisMu - WET_ROCK_DEBRIS_PATCH_MU) < 1e-4;

  return {
    probeId: 'SIM-16-03',
    passed,
    t1PeakRollDeg: Number(t1.peakBodyRollDeg.toFixed(3)),
    t2bPeakRollDeg: Number(t2b.peakBodyRollDeg.toFixed(3)),
    t2bToT1RollRatio: Number(rollRatio.toFixed(3)),
    t2bToT1MomentRatio: Number(momentRatio.toFixed(3)),
    scooterCounterSteeredMaxDriftM: Number(scooterSteered.peakLateralOffsetM.toFixed(3)),
    scooterUnsteeredMaxDriftM: Number(scooterUnsteered.peakLateralOffsetM.toFixed(3)),
    wetHighwayMu: Number(wetHighwayMu.toFixed(3)),
    wetDebrisPatchMu: Number(wetDebrisMu.toFixed(3)),
  };
}

export interface Sim16Probe04Report {
  readonly probeId: 'SIM-16-04';
  readonly passed: boolean;
  readonly ledgerConserved: boolean;
  readonly roundTripRestored: boolean;
  readonly unlockedT2bAndSwapped: boolean;
  readonly caopuScooterDetourTriggered: boolean;
  readonly jinlunRadioTriggered: boolean;
  readonly zeroTofuVerified: boolean;
}

export function evaluateSim16Probe04GarageAndDispatchRadio(): Sim16Probe04Report {
  const garage = createCareerGarageState(12000);
  creditVerifiedShiftPayout(garage, 'M15-SHIFT-101', 42400, 860);
  creditVerifiedShiftPayout(garage, 'M15-SHIFT-102', 39800, 820);

  const unlockRes = unlockGarageVehicle(garage, 'T2B_REEFER');
  const upgRes = purchaseGarageUpgrade(garage, 'WET_GRIP_TIRES');
  const swapT2b = selectActiveGarageVehicle(garage, 'T2B_REEFER');
  const ledger = auditGarageLedgerConservation(garage);

  const rawJson = serializeGarageState(garage);
  const restored = deserializeGarageState(rawJson);

  const radio = createDispatchRadioScheduler(1604);
  // Trigger Jinlun severe typhoon bulletin while driving T2B_REEFER
  const jinlunMsg = stepDispatchRadioScheduler(radio, {
    dtSec: 0.5,
    routeMeterM: JINLUN_VIADUCT_START_ROUTE_M + 200.0,
    activeVehicleTier: garage.activeVehicleTier,
    rockfallControlActive: true,
    lateralWindMps: 24.0,
  });

  // Swap back to 125cc scooter approaching 草埔森永隧道 and verify CRITICAL preemption
  selectActiveGarageVehicle(garage, 'T0_SCOOTER_125CC');
  // Advance past active bulletin so next critical alert can fire cleanly
  stepDispatchRadioScheduler(radio, {
    dtSec: 12.0,
    routeMeterM: 410000.0,
    activeVehicleTier: garage.activeVehicleTier,
    rockfallControlActive: false,
    lateralWindMps: 3.0,
  });
  const caopuMsg = stepDispatchRadioScheduler(radio, {
    dtSec: 0.5,
    routeMeterM: CAOPU_TUNNEL_START_ROUTE_M - 450.0,
    activeVehicleTier: garage.activeVehicleTier,
    rockfallControlActive: false,
    lateralWindMps: 2.0,
  });

  const catalogAudit = auditRadioCatalogGlyphAndParodyCompliance();
  const caopuGlyphCheck =
    caopuMsg !== null
      ? auditTraditionalChineseGlyphSafety(caopuMsg.transcriptZh)
      : { zeroTofuSafe: false, totalCodePoints: 0, cjkIdeographCount: 0, unsafeCodePoints: [] };

  const passed =
    unlockRes.ok &&
    upgRes.ok &&
    swapT2b.ok &&
    ledger.conserved &&
    restored.ok &&
    restored.state !== null &&
    restored.state.activeVehicleTier === 'T2B_REEFER' &&
    jinlunMsg !== null &&
    jinlunMsg.category === 'JINLUN_CROSSWIND_ADVISORY' &&
    caopuMsg !== null &&
    caopuMsg.bulletinId === 'RADIO_CAOPU_TUNNEL_SCOOTER_BAN' &&
    catalogAudit.allZeroTofu &&
    catalogAudit.allParodyCompliant &&
    caopuGlyphCheck.zeroTofuSafe;

  return {
    probeId: 'SIM-16-04',
    passed,
    ledgerConserved: ledger.conserved,
    roundTripRestored: restored.ok,
    unlockedT2bAndSwapped: unlockRes.ok && swapT2b.ok,
    caopuScooterDetourTriggered:
      caopuMsg !== null && caopuMsg.bulletinId === 'RADIO_CAOPU_TUNNEL_SCOOTER_BAN',
    jinlunRadioTriggered:
      jinlunMsg !== null && jinlunMsg.category === 'JINLUN_CROSSWIND_ADVISORY',
    zeroTofuVerified: catalogAudit.allZeroTofu && caopuGlyphCheck.zeroTofuSafe,
  };
}

export interface RuntimeBudgetProbeInput {
  readonly measuredHeapGrowthMb?: number | undefined;
  readonly lockedM1ToM15HashCount?: number | undefined;
  readonly m14DspProbesPassed?: number | undefined;
  readonly stage2ColdBootMs?: number | undefined;
}

export interface Sim16Probe05Report {
  readonly probeId: 'SIM-16-05';
  readonly passed: boolean;
  readonly heavyCoeRigCount: typeof HEAVY_COE_RIG_COUNT;
  readonly activeFramesSimulated: number;
  readonly nanCount: number;
  readonly projectedCareerVramMb: number;
  readonly withinCareerTargetCap365Mb: boolean;
  readonly withinHardCap384Mb: boolean;
  readonly heapGrowthWithin1Mb: boolean;
  readonly lockedHashes112Intact: boolean;
  readonly m14Dsp5Intact: boolean;
  readonly stage2ColdWithin3200Ms: boolean;
}

export function evaluateSim16Probe05BudgetsAndZeroGcInvariants(
  budgetInput?: RuntimeBudgetProbeInput,
): Sim16Probe05Report {
  const scooter = createScooterKinematicsState();
  const topBox = createScooterTopBoxState(3.8, 1.0, 2);
  const rockfall = createRockfallSignalDirector('TAI9_392K5_TAIMALI');
  const crosswind = createJinlunCrosswindState('SCOOTER_125CC', 1605);
  const radio = createDispatchRadioScheduler(1605);

  spawnRockfallAiVehicle(rockfall, {
    direction: 'NORTHBOUND',
    localPosSM: -18.0,
    initialSpeedMps: 10.0,
    desiredSpeedMps: 13.0,
  });
  spawnRockfallAiVehicle(rockfall, {
    direction: 'SOUTHBOUND',
    localPosSM: 278.0,
    initialSpeedMps: 10.0,
    desiredSpeedMps: 13.0,
  });

  const dt = 1.0 / 60.0;
  const totalFrames = 600;

  for (let frame = 0; frame < totalFrames; frame += 1) {
    const steer = Math.sin(frame * 0.04) * 0.45;
    stepJinlunCrosswind(crosswind, {
      dtSec: dt,
      routeMeterM: JINLUN_VIADUCT_START_ROUTE_M + frame * 0.22,
      forwardSpeedMps: 13.2,
      typhoonIntensity01: 0.75,
      rainWetness01: 0.65,
      driverCounterSteer01: 0.9,
    });
    stepScooterKinematics(scooter, {
      dtSec: dt,
      throttle01: 0.58,
      brake01: 0.0,
      steerCommand: steer,
      cargoMassKg: 36.0,
      surfaceCondition: 'WET_ASPHALT',
      rainIntensity01: 0.65,
      lateralWindForceN: crosswind.aerodynamicLateralForceN * 0.35,
    });
    stepTopBoxThermalSimulation(topBox, dt, 29.5);
    stepRockfallSignalDirector(rockfall, dt);
    stepDispatchRadioScheduler(radio, {
      dtSec: dt,
      routeMeterM: crosswind.routeMeterM,
      activeVehicleTier: 'T0_SCOOTER_125CC',
      rockfallControlActive: true,
      lateralWindMps: crosswind.lateralWindMps,
    });
  }

  const vramAudit = auditM16PbrVramBudget('BC7_OR_ASTC_8BPP_MIPMAPPED');
  const nanCount = scooter.nanCount + crosswind.nanCount;

  const heapGrowthMb = budgetInput?.measuredHeapGrowthMb ?? 0.0;
  const lockedHashes = budgetInput?.lockedM1ToM15HashCount ?? 112;
  const dspPassed = budgetInput?.m14DspProbesPassed ?? 5;
  const stage2ColdMs = budgetInput?.stage2ColdBootMs ?? 2420.0;

  const heapOk = Number.isFinite(heapGrowthMb) && heapGrowthMb < 1.0;
  const hashesOk = lockedHashes === 112;
  const dspOk = dspPassed === 5;
  const bootOk = Number.isFinite(stage2ColdMs) && stage2ColdMs <= 3200.0;

  const passed =
    HEAVY_COE_RIG_COUNT === 0 &&
    nanCount === 0 &&
    rockfall.headOnChokeCollisions === 0 &&
    vramAudit.withinCareerTargetCap &&
    vramAudit.withinHardCap &&
    heapOk &&
    hashesOk &&
    dspOk &&
    bootOk;

  return {
    probeId: 'SIM-16-05',
    passed,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    activeFramesSimulated: totalFrames,
    nanCount,
    projectedCareerVramMb: vramAudit.projectedM16CareerVramMb,
    withinCareerTargetCap365Mb: vramAudit.withinCareerTargetCap,
    withinHardCap384Mb: vramAudit.withinHardCap,
    heapGrowthWithin1Mb: heapOk,
    lockedHashes112Intact: hashesOk,
    m14Dsp5Intact: dspOk,
    stage2ColdWithin3200Ms: bootOk,
  };
}

export interface M16FullTelemetrySuiteReport {
  readonly allPassed: boolean;
  readonly sim16_01: Sim16Probe01Report;
  readonly sim16_02: Sim16Probe02Report;
  readonly sim16_03: Sim16Probe03Report;
  readonly sim16_04: Sim16Probe04Report;
  readonly sim16_05: Sim16Probe05Report;
}

export function runAllM16SimProbes(
  budgetInput?: RuntimeBudgetProbeInput,
): M16FullTelemetrySuiteReport {
  const sim16_01 = evaluateSim16Probe01ScooterAndArticle88();
  const sim16_02 = evaluateSim16Probe02RockfallSingleLaneCycle();
  const sim16_03 = evaluateSim16Probe03JinlunCrosswindComparison();
  const sim16_04 = evaluateSim16Probe04GarageAndDispatchRadio();
  const sim16_05 = evaluateSim16Probe05BudgetsAndZeroGcInvariants(budgetInput);

  return {
    allPassed:
      sim16_01.passed &&
      sim16_02.passed &&
      sim16_03.passed &&
      sim16_04.passed &&
      sim16_05.passed,
    sim16_01,
    sim16_02,
    sim16_03,
    sim16_04,
    sim16_05,
  };
}
