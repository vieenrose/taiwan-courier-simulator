import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  PKG_COURIER_M2_FLEET_VERSION,
  HEAVY_COE_RIG_COUNT,
  M2_PARODY_BRANDS,
  ALL_FLEET_VEHICLE_TIERS,
  TAIWAN_5T_REFORM_LIMITS,
  FLEET_VEHICLE_SPECS,
  CURB_LEGALITY_MATRIX,
  validateTaiwan5tReformCompliance,
  evaluateFleetCurbLegality,
  validateFleetPayloadFit,
  evaluateSegmentEnergyConsumption,
  getEffectiveTractionMu,
  computeStoppingDistanceMeters,
  SCOOTER_CARGO_LIMITS,
  SCOOTER_DISMOUNT_TIMING,
  createInitialScooterCargoState,
  loadParcelOntoScooter,
  unloadParcelFromScooter,
  evaluateScooterStability,
  tickScooterCargoMoisture,
  computeDismountTimeSavingsSec,
  REEFER_BULKHEAD_LIMITS,
  ZONE_FROZEN_SPEC,
  ZONE_CHILLED_SPEC,
  createInitialDualZoneReeferState,
  setReeferBulkheadRatio,
  computeCompressorCapacityFactor,
  stepReeferThermodynamics,
  inspectInboundColdParcelPreCool,
  TAIL_LIFT_MIN_REAR_CLEARANCE_M,
  ROLL_CAGE_CONSTANTS,
  createInitialTailLiftStatus,
  commandTailLiftTransition,
  stepTailLift,
  setTailLiftPlatformCage,
  canDriveWithTailLift,
  createRollCage,
  addParcelToRollCage,
  setRollCageWheelBrake,
  moveRollCageLocation,
  evaluateRollCageGradeSafety,
  executeRollCageBatchDockTransfer,
  ALL_M2_MISSION_IDS,
  DOUBLE11_PARTNER_CVS_GRACE_SEC,
  MATAAN_WASHOUT_EMERGENCY_GRACE_SEC,
  generateCoastalWaveMission,
  generateYuchangColdChainMission,
  evaluateYuchangTunnelCompliance,
  generateDouble11LockerOverflowMission,
  clearOverdueLockerCubbies,
  resolveDouble11LockerPlacement,
  generateMataanWashoutDetourMission,
  generateEastTaiwanMissionM2,
  computeActiveCorridorPath,
  injectMataanBridgeWashout,
  evaluateDetourRoughSurfaceFragility,
  M2_SETTLEMENT_RATES,
  calculateFleetShiftSettlement,
} from '../src/courier/m2/index.ts';

describe('Suite 1 — Fleet Specs, Taiwan 2020 5t Reform, Curb Legality & Tier 0 Scooter (>= 8 tests)', () => {
  it('1.1 enforces Taiwan 2020 5t small-truck reform (<=6.0 m, <=5.0t GVW) and zero heavy COE rigs everywhere', () => {
    assert.equal(PKG_COURIER_M2_FLEET_VERSION, '0.2.0');
    assert.equal(HEAVY_COE_RIG_COUNT, 0);
    assert.equal(TAIWAN_5T_REFORM_LIMITS.heavyCoeRigAllowed, false);
    assert.equal(ALL_FLEET_VEHICLE_TIERS.length, 4);

    for (const tier of ALL_FLEET_VEHICLE_TIERS) {
      const spec = FLEET_VEHICLE_SPECS[tier];
      const check = validateTaiwan5tReformCompliance(tier);
      assert.equal(check.compliant, true, `Tier ${tier} must be 5t-reform compliant`);
      assert.ok(spec.lengthM <= 6.0);
      assert.ok(spec.gvwKg <= 5000);
      assert.equal(spec.curbMassKg + spec.maxPayloadKg, spec.gvwKg);
      assert.equal(spec.heavyCoeRigAllowed, false);

      for (const rule of Object.values(CURB_LEGALITY_MATRIX[tier])) {
        assert.equal(rule.heavyCoeRigAllowed, false);
      }
    }
  });

  it('1.2 permits Tier 0 scooter in scooter_bay & narrow_alley while barring Tier 1/2A/2B', () => {
    const t0Bay = evaluateFleetCurbLegality({
      tier: 'TIER_0_SCOOTER_125',
      zone: 'scooter_bay',
      dwellSec: 900,
      hazardFlashersOn: false,
      requestingTailLift: false,
    });
    assert.equal(t0Bay.legalParking, true);
    assert.equal(t0Bay.fineNtd, 0);

    const t0Alley = evaluateFleetCurbLegality({
      tier: 'TIER_0_SCOOTER_125',
      zone: 'narrow_alley',
      dwellSec: 120,
      hazardFlashersOn: false,
      requestingTailLift: false,
      availableWidthM: 1.8,
    });
    assert.equal(t0Alley.legalParking, true);

    for (const barredTier of [
      'TIER_1_COMPACT_VAN',
      'TIER_2A_BOX_3T5',
      'TIER_2B_REEFER_DUAL',
    ]) {
      const verdict = evaluateFleetCurbLegality({
        tier: barredTier,
        zone: 'scooter_bay',
        dwellSec: 10,
        hazardFlashersOn: true,
        requestingTailLift: false,
      });
      assert.equal(verdict.legalParking, false);
      assert.equal(verdict.violationCode, 'SCOOTER_BAY_ILLEGAL_FOR_FOUR_WHEEL');
      assert.ok(verdict.fineNtd >= 900);
    }
  });

  it('1.3 enforces yellow_line <=180s with hazards on and red_line zero-grace fines', () => {
    const legalYellow = evaluateFleetCurbLegality({
      tier: 'TIER_1_COMPACT_VAN',
      zone: 'yellow_line',
      dwellSec: 175,
      hazardFlashersOn: true,
      requestingTailLift: false,
    });
    assert.equal(legalYellow.legalParking, true);
    assert.equal(legalYellow.remainingGraceSec, 5);

    const noHazardsYellow = evaluateFleetCurbLegality({
      tier: 'TIER_1_COMPACT_VAN',
      zone: 'yellow_line',
      dwellSec: 20,
      hazardFlashersOn: false,
      requestingTailLift: false,
    });
    assert.equal(noHazardsYellow.legalParking, false);
    assert.equal(noHazardsYellow.violationCode, 'YELLOW_LINE_HAZARDS_REQUIRED');
    assert.equal(noHazardsYellow.fineNtd, 600);

    const overtimeYellow = evaluateFleetCurbLegality({
      tier: 'TIER_2A_BOX_3T5',
      zone: 'yellow_line',
      dwellSec: 185,
      hazardFlashersOn: true,
      requestingTailLift: false,
    });
    assert.equal(overtimeYellow.legalParking, false);
    assert.equal(overtimeYellow.violationCode, 'DWELL_LIMIT_EXCEEDED');

    const redLine = evaluateFleetCurbLegality({
      tier: 'TIER_2B_REEFER_DUAL',
      zone: 'red_line',
      dwellSec: 1,
      hazardFlashersOn: true,
      requestingTailLift: false,
    });
    assert.equal(redLine.legalParking, false);
    assert.equal(redLine.violationCode, 'RED_LINE_ZERO_GRACE');
    assert.equal(redLine.fineNtd, 1200);
  });

  it('1.4 requires commercial apron + >=2.2 m rear clearance for Tier 2A/2B tail-lift deployment', () => {
    const yellowTailLift = evaluateFleetCurbLegality({
      tier: 'TIER_2B_REEFER_DUAL',
      zone: 'yellow_line',
      dwellSec: 45,
      hazardFlashersOn: true,
      requestingTailLift: true,
      rearApronClearanceM: 4.0,
    });
    assert.equal(yellowTailLift.legalParking, true);
    assert.equal(yellowTailLift.tailLiftPermitted, false);
    assert.equal(yellowTailLift.violationCode, 'TAIL_LIFT_REQUIRES_COMMERCIAL_APRON');

    const tightApron = evaluateFleetCurbLegality({
      tier: 'TIER_2B_REEFER_DUAL',
      zone: 'cvs_apron',
      dwellSec: 60,
      hazardFlashersOn: true,
      requestingTailLift: true,
      rearApronClearanceM: 1.95,
    });
    assert.equal(tightApron.tailLiftPermitted, false);
    assert.equal(tightApron.violationCode, 'TAIL_LIFT_REAR_CLEARANCE_INSUFFICIENT');

    const clearApron = evaluateFleetCurbLegality({
      tier: 'TIER_2B_REEFER_DUAL',
      zone: 'cvs_apron',
      dwellSec: 60,
      hazardFlashersOn: true,
      requestingTailLift: true,
      rearApronClearanceM: 2.5,
    });
    assert.equal(clearApron.legalParking, true);
    assert.equal(clearApron.tailLiftPermitted, true);
  });

  it('1.5 validates fleet payload, size-tier, temp-tier, and roll-cage capacity limits across tiers', () => {
    const bulkyFrozen = [
      { trackingId: 'P1', weightKg: 14, sizeTier: 'S120', tempTier: 'frozen' },
    ];
    const scooterCheck = validateFleetPayloadFit('TIER_0_SCOOTER_125', bulkyFrozen, 1);
    assert.equal(scooterCheck.fits, false);
    assert.ok(scooterCheck.rejectionReasons.length >= 3);

    const reeferCheck = validateFleetPayloadFit('TIER_2B_REEFER_DUAL', bulkyFrozen, 3);
    assert.equal(reeferCheck.fits, true);
    assert.equal(reeferCheck.rollCageTareMassKg, 135);
    assert.equal(reeferCheck.combinedPayloadKg, 149);
  });

  it('1.6 scales energy consumption and wet/sea-spray braking stopping distance monotonically', () => {
    const flatDryFuel = evaluateSegmentEnergyConsumption({
      tier: 'TIER_2B_REEFER_DUAL',
      distanceKm: 15,
      durationSec: 1080,
      avgSpeedKmh: 50,
      payloadKg: 400,
      avgGradePct: 0,
      reeferCompressorActive: false,
    });
    const climbReeferFuel = evaluateSegmentEnergyConsumption({
      tier: 'TIER_2B_REEFER_DUAL',
      distanceKm: 15,
      durationSec: 1080,
      avgSpeedKmh: 50,
      payloadKg: 1600,
      avgGradePct: 8.5,
      reeferCompressorActive: true,
    });
    assert.ok(climbReeferFuel.consumed > flatDryFuel.consumed);

    const muDry = getEffectiveTractionMu('TIER_0_SCOOTER_125', 'dry');
    const muWet = getEffectiveTractionMu('TIER_0_SCOOTER_125', 'wet');
    const muSpray = getEffectiveTractionMu('TIER_0_SCOOTER_125', 'sea_spray');
    assert.ok(muDry > muWet && muWet > muSpray);

    const stopDry = computeStoppingDistanceMeters('TIER_2A_BOX_3T5', 60, 'dry', 0, 500);
    const stopSprayDownhill = computeStoppingDistanceMeters(
      'TIER_2A_BOX_3T5',
      60,
      'sea_spray',
      -4.5,
      1900,
    );
    assert.ok(stopSprayDownhill > stopDry * 1.45);
  });

  it('1.7 enforces Tier 0 scooter 6-slot <=30 kg rear trunk + 1-box <=15 kg footboard (combined <=45 kg)', () => {
    assert.equal(SCOOTER_CARGO_LIMITS.rearTrunkMaxSlots, 6);
    assert.equal(SCOOTER_CARGO_LIMITS.rearTrunkMaxMassKg, 30);
    assert.equal(SCOOTER_CARGO_LIMITS.frontFootboardMaxMassKg, 15);
    assert.equal(SCOOTER_CARGO_LIMITS.combinedMaxMassKg, 45);

    let cargo = createInitialScooterCargoState(false);

    const oversize = loadParcelOntoScooter(cargo, {
      trackingId: 'BIG-120',
      weightKg: 5,
      sizeTier: 'S120',
      tempTier: 'ambient',
    });
    assert.equal(oversize.ok, false);
    assert.equal(oversize.rejectionCode, 'SIZE_EXCEEDS_SCOOTER_S90');

    for (let i = 1; i <= 6; i += 1) {
      const res = loadParcelOntoScooter(
        cargo,
        {
          trackingId: `TRK-${i}`,
          weightKg: 5.0,
          sizeTier: 'S60',
          tempTier: 'ambient',
        },
        'REAR_INSULATED_TRUNK',
      );
      assert.equal(res.ok, true);
      cargo = res.state;
    }
    assert.equal(cargo.rearTrunkMassKg, 30);

    const seventhRear = loadParcelOntoScooter(
      cargo,
      { trackingId: 'TRK-7', weightKg: 2.0, sizeTier: 'S60', tempTier: 'ambient' },
      'REAR_INSULATED_TRUNK',
    );
    assert.equal(seventhRear.ok, false);
    assert.equal(seventhRear.rejectionCode, 'REAR_TRUNK_FULL_OR_OVER_30KG');

    const footboardLoad = loadParcelOntoScooter(
      cargo,
      { trackingId: 'FB-1', weightKg: 15.0, sizeTier: 'S90', tempTier: 'ambient' },
      'FRONT_FOOTBOARD',
    );
    assert.equal(footboardLoad.ok, true);
    cargo = footboardLoad.state;
    assert.equal(cargo.totalMassKg, 45.0);

    const overCombined = unloadParcelFromScooter(cargo, 'FB-1');
    const tooHeavyFootboard = loadParcelOntoScooter(
      overCombined.state,
      { trackingId: 'FB-HEAVY', weightKg: 15.5, sizeTier: 'S90', tempTier: 'ambient' },
      'FRONT_FOOTBOARD',
    );
    assert.equal(tooHeavyFootboard.ok, false);
    assert.equal(tooHeavyFootboard.rejectionCode, 'COMBINED_45KG_LIMIT_EXCEEDED');
  });

  it('1.8 degrades Tier 0 lean-angle threshold and safe speed under 台11 crosswind gusts + wet road + rain poncho', () => {
    let loadedCargo = createInitialScooterCargoState();
    for (let i = 0; i < 5; i += 1) {
      loadedCargo = loadParcelOntoScooter(
        loadedCargo,
        { trackingId: `CG-${i}`, weightKg: 5.5, sizeTier: 'S60', tempTier: 'ambient' },
        'REAR_INSULATED_TRUNK',
      ).state;
    }

    const calmDry = evaluateScooterStability({
      speedKmh: 50,
      commandedLeanAngleDeg: 14,
      crosswindSustainedMps: 1.5,
      crosswindGustMps: 2.0,
      surface: 'dry',
      wearingRainPoncho: false,
      cargoState: createInitialScooterCargoState(),
    });
    assert.equal(calmDry.status, 'STABLE');
    assert.equal(calmDry.ponchoExtraDragN, 0);

    const ta11StormPoncho = evaluateScooterStability({
      speedKmh: 58,
      commandedLeanAngleDeg: 21,
      crosswindSustainedMps: 11.5,
      crosswindGustMps: 15.5,
      surface: 'sea_spray',
      wearingRainPoncho: true,
      cargoState: loadedCargo,
    });
    assert.equal(ta11StormPoncho.status, 'CRITICAL_LOWSIDE_RISK');
    assert.ok(ta11StormPoncho.maxSafeLeanAngleDeg < calmDry.maxSafeLeanAngleDeg - 8);
    assert.ok(ta11StormPoncho.safeMaxSpeedKmh < calmDry.safeMaxSpeedKmh - 20);
    assert.ok(ta11StormPoncho.ponchoExtraDragN > 15);
  });

  it('1.9 models 0.4s scooter curb-hop dismount vs 1.1s compact van door cycle', () => {
    assert.equal(SCOOTER_DISMOUNT_TIMING.scooterCurbHopDismountSec, 0.4);
    assert.equal(SCOOTER_DISMOUNT_TIMING.compactVanDoorCycleSec, 1.1);
    const savings = computeDismountTimeSavingsSec(10, 'TIER_1_COMPACT_VAN');
    assert.equal(savings.perStopDismountSavedSec, 0.7);
    assert.equal(savings.totalDismountSavedSec, 7.0);
  });

  it('1.10 keeps rear FRP trunk sealed against rain while uncovered footboard parcel absorbs moisture', () => {
    let cargo = createInitialScooterCargoState(false);
    cargo = loadParcelOntoScooter(
      cargo,
      { trackingId: 'SEALED-1', weightKg: 4, sizeTier: 'S60', tempTier: 'ambient' },
      'REAR_INSULATED_TRUNK',
    ).state;
    cargo = loadParcelOntoScooter(
      cargo,
      { trackingId: 'EXPOSED-FB', weightKg: 8, sizeTier: 'S90', tempTier: 'ambient' },
      'FRONT_FOOTBOARD',
    ).state;

    const afterRain = tickScooterCargoMoisture(cargo, 1.0, 5.0);
    assert.equal(afterRain.rearTrunkParcels[0]?.moisturePct, 0);
    assert.equal(afterRain.frontFootboardParcel?.moisturePct, 40);
  });
});

describe('Suite 2 — Tier 2B Dual-Zone Reefer Thermodynamics & Excursion State Machine (>= 9 tests)', () => {
  it('2.1 holds ZoneFrozen near -18.0°C [-22,-15] and ZoneChilled near +3.5°C [0,+7] during closed-door cruise', () => {
    assert.equal(ZONE_FROZEN_SPEC.targetTempC, -18.0);
    assert.deepEqual([ZONE_FROZEN_SPEC.slaMinC, ZONE_FROZEN_SPEC.slaMaxC], [-22.0, -15.0]);
    assert.equal(ZONE_CHILLED_SPEC.targetTempC, 3.5);
    assert.deepEqual([ZONE_CHILLED_SPEC.slaMinC, ZONE_CHILLED_SPEC.slaMaxC], [0.0, 7.0]);

    let state = createInitialDualZoneReeferState();
    state = stepReeferThermodynamics(
      state,
      {
        ambientTempC: 30,
        engineRpm: 2000,
        roadGradePct: 1.5,
        vehicleSpeedKmh: 65,
        rearDoorOpen: false,
        sideDoorOpen: false,
      },
      600,
    );
    assert.equal(state.frozen.inSlaBand, true);
    assert.equal(state.chilled.inSlaBand, true);
    assert.equal(state.frozen.spoilageStage, 'NOMINAL');
    assert.equal(state.chilled.spoilageStage, 'NOMINAL');
  });

  it('2.2 clamps movable insulated bulkhead ratio to [0.30, 0.70] and scales compartment volumes', () => {
    const base = createInitialDualZoneReeferState();
    const low = setReeferBulkheadRatio(base, 0.12);
    assert.equal(low.clamped, true);
    assert.equal(low.appliedRatio, 0.3);
    assert.equal(low.frozenVolumeM3, 4.8);
    assert.equal(low.chilledVolumeM3, 11.2);

    const high = setReeferBulkheadRatio(base, 0.88);
    assert.equal(high.clamped, true);
    assert.equal(high.appliedRatio, 0.7);
    assert.equal(high.frozenVolumeM3, 11.2);
    assert.equal(high.chilledVolumeM3, 4.8);

    const mid = setReeferBulkheadRatio(base, 0.5);
    assert.equal(mid.clamped, false);
    assert.equal(mid.appliedRatio, 0.5);
  });

  it('2.3 reflects bulkhead thermal mass asymmetry under open-door thermal incursion', () => {
    const smallFrozen = createInitialDualZoneReeferState({
      bulkheadFrozenRatio: 0.3,
      frozenCargoMassKg: 60,
    });
    const largeFrozen = createInitialDualZoneReeferState({
      bulkheadFrozenRatio: 0.7,
      frozenCargoMassKg: 60,
    });

    const stepSmall = stepReeferThermodynamics(
      smallFrozen,
      {
        ambientTempC: 33,
        engineRpm: 0,
        roadGradePct: 0,
        vehicleSpeedKmh: 0,
        rearDoorOpen: false,
        sideDoorOpen: true,
      },
      90,
    );
    const stepLarge = stepReeferThermodynamics(
      largeFrozen,
      {
        ambientTempC: 33,
        engineRpm: 0,
        roadGradePct: 0,
        vehicleSpeedKmh: 0,
        rearDoorOpen: false,
        sideDoorOpen: true,
      },
      90,
    );
    assert.ok(
      stepSmall.frozen.tempC > stepLarge.frozen.tempC,
      'Smaller 30% frozen bay warms faster than larger 70% bay for identical air mass incursion',
    );
  });

  it('2.4 scales compressor cooling rate with engine RPM vs idle vs engine-off', () => {
    const offCap = computeCompressorCapacityFactor(0, 0, 28, false);
    const idleCap = computeCompressorCapacityFactor(750, 0, 28, false);
    const cruiseCap = computeCompressorCapacityFactor(2100, 0, 28, false);
    const shoreCap = computeCompressorCapacityFactor(0, 0, 28, true);

    assert.equal(offCap, 0);
    assert.ok(idleCap > 0.45 && idleCap < 0.65);
    assert.ok(cruiseCap > idleCap + 0.3);
    assert.ok(shoreCap > 0.9);

    const warmStart = createInitialDualZoneReeferState({
      initialFrozenTempC: -14.2,
      initialChilledTempC: 7.4,
    });
    const idlePulldown = stepReeferThermodynamics(
      warmStart,
      {
        ambientTempC: 28,
        engineRpm: 720,
        roadGradePct: 0,
        vehicleSpeedKmh: 0,
        rearDoorOpen: false,
        sideDoorOpen: false,
      },
      180,
    );
    const cruisePulldown = stepReeferThermodynamics(
      warmStart,
      {
        ambientTempC: 28,
        engineRpm: 2150,
        roadGradePct: 0,
        vehicleSpeedKmh: 60,
        rearDoorOpen: false,
        sideDoorOpen: false,
      },
      180,
    );
    assert.ok(cruisePulldown.frozen.tempC < idlePulldown.frozen.tempC);
    assert.ok(cruisePulldown.chilled.tempC < idlePulldown.chilled.tempC);
  });

  it('2.5 increases heat gain during steep 台30 8.8% climb in hot ambient when compressor is disabled', () => {
    const base = createInitialDualZoneReeferState({ compressorEnabled: false });
    const flatCool = stepReeferThermodynamics(
      base,
      {
        ambientTempC: 22,
        engineRpm: 1800,
        roadGradePct: 0,
        vehicleSpeedKmh: 55,
        rearDoorOpen: false,
        sideDoorOpen: false,
        solarLoad01: 0.2,
      },
      600,
    );
    const ta30HotClimb = stepReeferThermodynamics(
      base,
      {
        ambientTempC: 34,
        engineRpm: 2400,
        roadGradePct: 8.8,
        vehicleSpeedKmh: 42,
        rearDoorOpen: false,
        sideDoorOpen: false,
        solarLoad01: 0.95,
      },
      600,
    );
    assert.ok(ta30HotClimb.frozen.tempC > flatCool.frozen.tempC + 0.8);
    assert.ok(ta30HotClimb.chilled.tempC > flatCool.chilled.tempC + 0.8);
  });

  it('2.6 reduces rear-door open thermal incursion ΔT/dt by >50% when PVC strip curtain is intact', () => {
    assert.ok(REEFER_BULKHEAD_LIMITS.pvcCurtainIncursionMultiplier <= 0.45);
    const withCurtain = createInitialDualZoneReeferState({ pvcStripCurtainIntact: true });
    const noCurtain = createInitialDualZoneReeferState({ pvcStripCurtainIntact: false });

    const openEnv = {
      ambientTempC: 33,
      engineRpm: 750,
      roadGradePct: 0,
      vehicleSpeedKmh: 0,
      rearDoorOpen: true,
      sideDoorOpen: false,
    };

    const afterWith = stepReeferThermodynamics(withCurtain, openEnv, 120);
    const afterWithout = stepReeferThermodynamics(noCurtain, openEnv, 120);

    const riseWith = afterWith.chilled.tempC - withCurtain.chilled.tempC;
    const riseWithout = afterWithout.chilled.tempC - noCurtain.chilled.tempC;
    assert.ok(riseWith < riseWithout * 0.5, `Expected ${riseWith} < 0.5 * ${riseWithout}`);
  });

  it('2.7 protects ZoneChilled during quick curbside side-door parcel access vs full rear barn door open', () => {
    const base = createInitialDualZoneReeferState();
    const rearOpen = stepReeferThermodynamics(
      base,
      {
        ambientTempC: 32,
        engineRpm: 800,
        roadGradePct: 0,
        vehicleSpeedKmh: 0,
        rearDoorOpen: true,
        sideDoorOpen: false,
      },
      90,
    );
    const sideOpen = stepReeferThermodynamics(
      base,
      {
        ambientTempC: 32,
        engineRpm: 800,
        roadGradePct: 0,
        vehicleSpeedKmh: 0,
        rearDoorOpen: false,
        sideDoorOpen: true,
      },
      90,
    );
    assert.ok(sideOpen.chilled.tempC < rearOpen.chilled.tempC - 1.5);
  });

  it('2.8 transitions cumulative degree-minute spoilage monotonically NOMINAL -> WARNING_DRIFT -> MINOR_CLAIM -> SPOILED_REJECTED', () => {
    let state = createInitialDualZoneReeferState({
      pvcStripCurtainIntact: false,
      compressorEnabled: false,
      chilledCargoMassKg: 100,
    });
    assert.equal(state.chilled.spoilageStage, 'NOMINAL');

    const hotDoorInput = {
      ambientTempC: 35,
      engineRpm: 0,
      roadGradePct: 0,
      vehicleSpeedKmh: 0,
      rearDoorOpen: true,
      sideDoorOpen: true,
    };

    state = stepReeferThermodynamics(state, hotDoorInput, 45);
    assert.equal(state.chilled.spoilageStage, 'WARNING_DRIFT');

    state = stepReeferThermodynamics(state, hotDoorInput, 95);
    assert.equal(state.chilled.spoilageStage, 'MINOR_CLAIM');
    assert.ok(state.chilled.cumulativeExcursionDegMin >= 8.0);

    state = stepReeferThermodynamics(state, hotDoorInput, 110);
    assert.equal(state.chilled.spoilageStage, 'SPOILED_REJECTED');
    assert.ok(state.chilled.cumulativeExcursionDegMin >= 25.0);

    const reCooled = stepReeferThermodynamics(
      { ...state, compressorEnabled: true },
      {
        ambientTempC: 20,
        engineRpm: 2400,
        roadGradePct: 0,
        vehicleSpeedKmh: 60,
        rearDoorOpen: false,
        sideDoorOpen: false,
      },
      600,
    );
    assert.equal(
      reCooled.chilled.spoilageStage,
      'SPOILED_REJECTED',
      'Spoiled cargo cannot un-spoil by refreezing',
    );
  });

  it('2.9 tracks sub-zero freeze damage excursion on ZoneChilled (< 0.0°C) and shipper pre-cool handover rejections', () => {
    let subZeroChilled = createInitialDualZoneReeferState({
      initialChilledTempC: -3.0,
      compressorEnabled: false,
    });
    subZeroChilled = stepReeferThermodynamics(
      subZeroChilled,
      {
        ambientTempC: -2.0,
        engineRpm: 0,
        roadGradePct: 0,
        vehicleSpeedKmh: 0,
        rearDoorOpen: false,
        sideDoorOpen: false,
      },
      180,
    );
    assert.ok(subZeroChilled.chilled.coldExcursionDegMin > 7.5);

    const warmFish = inspectInboundColdParcelPreCool('frozen', -6.5);
    assert.equal(warmFish.accepted, false);
    assert.equal(warmFish.reasonCode, 'REJECTED_WARM_FROZEN_SHIPMENT');

    const goodFish = inspectInboundColdParcelPreCool('frozen', -18.2);
    assert.equal(goodFish.accepted, true);

    const frozenVeggies = inspectInboundColdParcelPreCool('chilled', -1.8);
    assert.equal(frozenVeggies.accepted, false);
    assert.equal(frozenVeggies.reasonCode, 'REJECTED_FREEZING_CHILLED_PRODUCE');
  });

  it('2.10 preserves sub-step integration consistency between 1s and 10s step calls', () => {
    const base = createInitialDualZoneReeferState();
    const env = {
      ambientTempC: 32,
      engineRpm: 1600,
      roadGradePct: 4.0,
      vehicleSpeedKmh: 50,
      rearDoorOpen: true,
      sideDoorOpen: false,
    };

    let s1 = base;
    for (let i = 0; i < 60; i += 1) {
      s1 = stepReeferThermodynamics(s1, env, 1);
    }
    let s10 = base;
    for (let i = 0; i < 6; i += 1) {
      s10 = stepReeferThermodynamics(s10, env, 10);
    }

    assert.ok(Math.abs(s1.chilled.tempC - s10.chilled.tempC) < 1e-3);
    assert.ok(Math.abs(s1.frozen.tempC - s10.frozen.tempC) < 1e-3);
  });
});

describe('Suite 3 — 4-State Hydraulic Tail-Lift & Roll Cage Safety (>= 7 tests)', () => {
  const safeApronCtx = {
    rearClearanceM: 3.0,
    vehicleSpeedKmh: 0,
    parkingBrakeOn: true,
    curbZone: 'cvs_apron',
  };

  it('3.1 steps cleanly through STOWED -> UNFOLDED_LEVEL -> LOWERED_GROUND -> RAISED_BED -> UNFOLDED_LEVEL -> STOWED', () => {
    let lift = createInitialTailLiftStatus();
    assert.equal(lift.state, 'STOWED');
    assert.equal(canDriveWithTailLift(lift), true);

    const cmd1 = commandTailLiftTransition(lift, 'UNFOLDED_LEVEL', safeApronCtx);
    assert.equal(cmd1.ok, true);
    lift = stepTailLift(cmd1.status, 1.25);
    assert.equal(lift.state, 'STOWED');
    assert.equal(lift.transition?.progress01, 0.5);
    assert.equal(canDriveWithTailLift(lift), false);
    lift = stepTailLift(lift, 1.25);
    assert.equal(lift.state, 'UNFOLDED_LEVEL');

    const cmd2 = commandTailLiftTransition(lift, 'LOWERED_GROUND', safeApronCtx);
    assert.equal(cmd2.ok, true);
    lift = stepTailLift(cmd2.status, 4.0);
    assert.equal(lift.state, 'LOWERED_GROUND');

    const cmd3 = commandTailLiftTransition(lift, 'RAISED_BED', safeApronCtx);
    assert.equal(cmd3.ok, true);
    lift = stepTailLift(cmd3.status, 4.2);
    assert.equal(lift.state, 'RAISED_BED');

    const cmd4 = commandTailLiftTransition(lift, 'UNFOLDED_LEVEL', safeApronCtx);
    assert.equal(cmd4.ok, true);
    lift = stepTailLift(cmd4.status, 1.2);
    assert.equal(lift.state, 'UNFOLDED_LEVEL');

    const cmd5 = commandTailLiftTransition(lift, 'STOWED', safeApronCtx);
    assert.equal(cmd5.ok, true);
    lift = stepTailLift(cmd5.status, 2.5);
    assert.equal(lift.state, 'STOWED');
    assert.equal(canDriveWithTailLift(lift), true);
  });

  it('3.2 blocks unfolding when rear clearance < 2.2 m or curb zone is yellow_line or brake is off', () => {
    assert.equal(TAIL_LIFT_MIN_REAR_CLEARANCE_M, 2.2);
    const lift = createInitialTailLiftStatus();

    const blockedClearance = commandTailLiftTransition(lift, 'UNFOLDED_LEVEL', {
      ...safeApronCtx,
      rearClearanceM: 2.15,
    });
    assert.equal(blockedClearance.ok, false);
    assert.equal(blockedClearance.errorCode, 'REAR_CLEARANCE_BELOW_2M2');

    const blockedZone = commandTailLiftTransition(lift, 'UNFOLDED_LEVEL', {
      ...safeApronCtx,
      curbZone: 'yellow_line',
    });
    assert.equal(blockedZone.ok, false);
    assert.equal(blockedZone.errorCode, 'COMMERCIAL_APRON_REQUIRED');

    const blockedMoving = commandTailLiftTransition(lift, 'UNFOLDED_LEVEL', {
      ...safeApronCtx,
      parkingBrakeOn: false,
    });
    assert.equal(blockedMoving.ok, false);
    assert.equal(blockedMoving.errorCode, 'VEHICLE_NOT_STATIONARY_OR_BRAKE_OFF');
  });

  it('3.3 blocks invalid jumps (STOWED -> LOWERED_GROUND) and blocks stowing while roll cage is on platform', () => {
    const lift = createInitialTailLiftStatus();
    const badJump = commandTailLiftTransition(lift, 'LOWERED_GROUND', safeApronCtx);
    assert.equal(badJump.ok, false);
    assert.equal(badJump.errorCode, 'INVALID_STATE_TRANSITION');

    let unfolded = stepTailLift(
      commandTailLiftTransition(lift, 'UNFOLDED_LEVEL', safeApronCtx).status,
      2.5,
    );
    unfolded = setTailLiftPlatformCage(unfolded, 'CAGE-01');

    const stowWithCage = commandTailLiftTransition(unfolded, 'STOWED', safeApronCtx);
    assert.equal(stowWithCage.ok, false);
    assert.equal(stowWithCage.errorCode, 'CANNOT_STOW_WITH_CAGE_ON_PLATFORM');
  });

  it('3.4 enforces roll-cage maxParcels === 16 and capacityKg === 250 limits', () => {
    assert.equal(ROLL_CAGE_CONSTANTS.capacityKg, 250);
    assert.equal(ROLL_CAGE_CONSTANTS.maxParcels, 16);

    let cage = createRollCage({
      cageId: 'RC-LIMIT',
      manifestBarcode: 'BC-001',
      targetStopId: 'STOP-1',
      brandId: 'mart_8_12',
    });

    for (let i = 1; i <= 16; i += 1) {
      const added = addParcelToRollCage(cage, {
        trackingId: `P-${i}`,
        weightKg: 10,
        sizeTier: 'S90',
        tempTier: 'ambient',
        isFragile: false,
        integrityPct: 100,
      });
      assert.equal(added.ok, true);
      cage = added.cage;
    }

    const overCount = addParcelToRollCage(cage, {
      trackingId: 'P-17',
      weightKg: 5,
      sizeTier: 'S60',
      tempTier: 'ambient',
      isFragile: false,
      integrityPct: 100,
    });
    assert.equal(overCount.ok, false);
    assert.equal(overCount.errorCode, 'MAX_16_PARCELS_EXCEEDED');

    let heavyCage = createRollCage({
      cageId: 'RC-MASS',
      manifestBarcode: 'BC-002',
      targetStopId: 'STOP-1',
      brandId: 'mart_8_12',
    });
    heavyCage = addParcelToRollCage(heavyCage, {
      trackingId: 'HV-1',
      weightKg: 240,
      sizeTier: 'S150',
      tempTier: 'ambient',
      isFragile: false,
      integrityPct: 100,
    }).cage;

    const overMass = addParcelToRollCage(heavyCage, {
      trackingId: 'HV-2',
      weightKg: 15,
      sizeTier: 'S90',
      tempTier: 'ambient',
      isFragile: false,
      integrityPct: 100,
    });
    assert.equal(overMass.ok, false);
    assert.equal(overMass.errorCode, 'MAX_250KG_CAPACITY_EXCEEDED');
  });

  it('3.5 triggers roll-away hazard when unlatched on abs(roadGradePct) > 1.5% (positive and negative slopes)', () => {
    let cage = createRollCage({
      cageId: 'RC-SLOPE',
      manifestBarcode: 'BC-SLOPE',
      targetStopId: 'STOP-1',
      brandId: 'lynx_home',
      wheelBrakeLatched: false,
      location: 'ground_apron',
    });
    cage = addParcelToRollCage(cage, {
      trackingId: 'FRAG-1',
      weightKg: 18,
      sizeTier: 'S90',
      tempTier: 'ambient',
      isFragile: true,
      integrityPct: 100,
    }).cage;

    const downhill = evaluateRollCageGradeSafety(cage, -2.4, 3.0);
    assert.equal(downhill.rollAwayHazard, true);
    assert.ok(downhill.runawaySpeedAfterStepMps > 0.3);
    assert.ok((downhill.updatedCage.parcels[0]?.integrityPct ?? 100) < 90);

    const uphill = evaluateRollCageGradeSafety(cage, 1.8, 2.5);
    assert.equal(uphill.rollAwayHazard, true);
  });

  it('3.6 prevents roll-away hazard at exact 1.5% boundary unlatched or at 8.5% grade when brake is latched', () => {
    const cage = createRollCage({
      cageId: 'RC-SAFE',
      manifestBarcode: 'BC-SAFE',
      targetStopId: 'STOP-1',
      brandId: 'lynx_home',
      wheelBrakeLatched: false,
      location: 'ground_apron',
    });

    const atBoundary = evaluateRollCageGradeSafety(cage, 1.5, 4.0);
    assert.equal(atBoundary.rollAwayHazard, false);
    assert.equal(atBoundary.integrityLossPct, 0);

    const latchedSteep = evaluateRollCageGradeSafety(
      setRollCageWheelBrake(cage, true),
      -8.5,
      4.0,
    );
    assert.equal(latchedSteep.rollAwayHazard, false);
    assert.equal(latchedSteep.runawayAccelMps2, 0);
  });

  it('3.7 executes batch barcode dock manifest transfer only on ground_apron with wheel brake latched', () => {
    let cage = createRollCage({
      cageId: 'RC-DOCK',
      manifestBarcode: 'BC-DOCK-888',
      targetStopId: 'YULI-CVS-01',
      brandId: 'mart_8_12',
      wheelBrakeLatched: false,
      location: 'truck_bed',
    });
    for (let i = 0; i < 8; i += 1) {
      cage = addParcelToRollCage(cage, {
        trackingId: `DK-${i}`,
        weightKg: 6,
        sizeTier: 'S90',
        tempTier: 'ambient',
        isFragile: false,
        integrityPct: 100,
      }).cage;
    }

    const stillInTruck = executeRollCageBatchDockTransfer({
      cage,
      scannedBarcode: 'BC-DOCK-888',
      dockStopId: 'YULI-CVS-01',
      turnaroundSec: 65,
    });
    assert.equal(stillInTruck.ok, false);
    assert.equal(stillInTruck.errorCode, 'CAGE_NOT_ON_GROUND_APRON');

    cage = moveRollCageLocation(cage, 'ground_apron');
    const unlatchedTransfer = executeRollCageBatchDockTransfer({
      cage,
      scannedBarcode: 'BC-DOCK-888',
      dockStopId: 'YULI-CVS-01',
      turnaroundSec: 65,
    });
    assert.equal(unlatchedTransfer.ok, false);
    assert.equal(unlatchedTransfer.errorCode, 'WHEEL_BRAKE_NOT_LATCHED');

    cage = setRollCageWheelBrake(cage, true);
    const okTransfer = executeRollCageBatchDockTransfer({
      cage,
      scannedBarcode: 'BC-DOCK-888',
      dockStopId: 'YULI-CVS-01',
      turnaroundSec: 72,
      outboundReturnParcelIds: ['RET-1', 'RET-2'],
    });
    assert.equal(okTransfer.ok, true);
    assert.equal(okTransfer.transferredParcelCount, 8);
    assert.equal(okTransfer.outboundReturnCount, 2);
    assert.equal(okTransfer.qualifiesFastTurnaroundBonus, true);
    assert.equal(okTransfer.updatedCage.location, 'dock_transferred');
  });

  it('3.8 rejects dock transfer when scanned barcode or destination stop ID mismatches', () => {
    const cage = createRollCage({
      cageId: 'RC-MIS',
      manifestBarcode: 'BC-REAL',
      targetStopId: 'STOP-A',
      brandId: 'all_neighbor',
      wheelBrakeLatched: true,
      location: 'ground_apron',
    });

    const badCode = executeRollCageBatchDockTransfer({
      cage,
      scannedBarcode: 'BC-WRONG',
      dockStopId: 'STOP-A',
      turnaroundSec: 50,
    });
    assert.equal(badCode.ok, false);
    assert.equal(badCode.errorCode, 'BARCODE_MISMATCH');

    const badStop = executeRollCageBatchDockTransfer({
      cage,
      scannedBarcode: 'BC-REAL',
      dockStopId: 'STOP-B',
      turnaroundSec: 50,
    });
    assert.equal(badStop.ok, false);
    assert.equal(badStop.errorCode, 'STOP_ID_MISMATCH');
  });
});

describe('Suite 4 — 4 East-Taiwan M2 Missions, Overflow Ladder, Washout Detour & Settlement (>= 12 tests)', () => {
  it('4.1 generates deterministic mission manifests for identical seeds and uses strictly Section 5 parody brands', () => {
    assert.equal(ALL_M2_MISSION_IDS.length, 4);
    const forbiddenTrademarks = [
      '7-ELEVEN',
      '7-11',
      'FamilyMart',
      '全家',
      'Shopee',
      '蝦皮',
      '黑貓宅急便',
      '新竹物流',
      '中華郵政',
      'i郵箱',
    ];

    for (const id of ALL_M2_MISSION_IDS) {
      const m1 = generateEastTaiwanMissionM2(id, 424242);
      const m2 = generateEastTaiwanMissionM2(id, 424242);
      assert.deepEqual(m1, m2, `Mission ${id} must be deterministic for seed 424242`);

      const serialized = JSON.stringify(m1);
      for (const banned of forbiddenTrademarks) {
        assert.equal(
          serialized.includes(banned),
          false,
          `Mission ${id} leaked trademark "${banned}"`,
        );
      }
    }
    assert.ok(Object.keys(M2_PARODY_BRANDS).length >= 12);
  });

  it('4.2 M2_TA11_COASTAL_WAVE covers 花蓮->鹽寮->磯崎->豐濱->靜浦/長濱 with <=4.5% grade and Tier 0/1 adaptation', () => {
    const vanPlan = generateCoastalWaveMission(20261102, 'TIER_1_COMPACT_VAN');
    assert.equal(vanPlan.stops.length, 5);
    assert.ok(vanPlan.stops[0]?.townZhTw.includes('花蓮'));
    assert.ok(vanPlan.stops[1]?.townZhTw.includes('鹽寮'));
    assert.ok(vanPlan.stops[2]?.townZhTw.includes('磯崎'));
    assert.ok(vanPlan.stops[3]?.townZhTw.includes('豐濱'));
    assert.ok(vanPlan.stops[4]?.townZhTw.includes('長濱'));

    for (const leg of vanPlan.legs) {
      assert.ok(leg.maxAbsGradePct <= 4.5);
      assert.ok(leg.minRoadElevationM >= 6.5);
      assert.ok(leg.crosswindGustMps >= 13.0);
    }

    const scooterPlan = generateCoastalWaveMission(20261102, 'TIER_0_SCOOTER_125');
    const scooterFit = validateFleetPayloadFit('TIER_0_SCOOTER_125', scooterPlan.parcels, 0);
    assert.equal(scooterFit.fits, true);
  });

  it('4.3 M2_TA30_YUCHANG_COLDCHAIN enforces Tier 2B Reefer, <=9.0% grade, and dual-zone frozen+chilled roll cages', () => {
    const plan = generateYuchangColdChainMission(20261130);
    assert.deepEqual(plan.allowedVehicleTiers, ['TIER_2B_REEFER_DUAL']);
    assert.equal(plan.rollCages.length, 2);

    const frozenParcels = plan.parcels.filter((p) => p.tempTier === 'frozen');
    const chilledParcels = plan.parcels.filter((p) => p.tempTier === 'chilled');
    assert.ok(frozenParcels.length >= 8);
    assert.ok(chilledParcels.length >= 8);

    for (const leg of plan.legs) {
      assert.ok(leg.maxAbsGradePct <= 9.0);
    }
    const tunnelLeg = plan.legs.find((l) => l.isTunnelLeg);
    assert.ok(tunnelLeg !== undefined);
    assert.equal(tunnelLeg.tunnelSpeedLimitKmh, 50);
  });

  it('4.4 enforces 玉長隧道 50 km/h speed limit, mandatory headlights, and lane-change prohibition', () => {
    const legal = evaluateYuchangTunnelCompliance({
      insideTunnel: true,
      speedKmh: 49.5,
      headlightsOn: true,
      changedLaneInTunnel: false,
    });
    assert.equal(legal.compliant, true);
    assert.equal(legal.totalFineNtd, 0);

    const illegal = evaluateYuchangTunnelCompliance({
      insideTunnel: true,
      speedKmh: 64.0,
      headlightsOn: false,
      changedLaneInTunnel: true,
    });
    assert.equal(illegal.compliant, false);
    assert.equal(illegal.violations.length, 3);
    assert.equal(illegal.totalFineNtd, 6000);
  });

  it('4.5 M2_DOUBLE11_LOCKER_OVERFLOW spawns 28–36 parcels across 光復+玉里 with 85–100% locker occupancy', () => {
    for (const seed of [1111, 2222, 3333, 4444]) {
      const m = generateDouble11LockerOverflowMission(seed);
      assert.ok(m.parcels.length >= 28 && m.parcels.length <= 36);
      assert.equal(m.lockerBanks.length, 3);
      for (const bank of m.lockerBanks) {
        assert.ok(bank.initialOccupancyRatio >= 0.85 && bank.initialOccupancyRatio <= 1.0);
      }
    }

    const sample = generateDouble11LockerOverflowMission(20261111);
    const fullBank = sample.lockerBanks[2];
    assert.ok(fullBank !== undefined);
    const cleared = clearOverdueLockerCubbies(fullBank, 2);
    assert.equal(cleared.clearedCount, 2);
  });

  it('4.6 雙11 fallback Step A: auto-upgrades S -> M -> L cubby at 0 penalty when smaller cubbies are full', () => {
    const customBank = {
      bankId: 'BK-UPG',
      stopId: 'D11-S0',
      brandId: 'jupi_smartbox',
      brandNameZhTw: '橘皮智取店',
      partner8TwelveStopId: 'P-812',
      partner8TwelveRemainingQuota: 3,
      initialOccupancyRatio: 0.9,
      cubbies: [
        { slotCode: 'S01', cubbySize: 'S', occupied: true, overdueFiveDays: false, parcelTrackingId: 'OCC-1' },
        { slotCode: 'M02', cubbySize: 'M', occupied: false, overdueFiveDays: false, parcelTrackingId: null },
        { slotCode: 'L03', cubbySize: 'L', occupied: false, overdueFiveDays: false, parcelTrackingId: null },
      ],
    };

    const step1 = resolveDouble11LockerPlacement(customBank, 'D11-P1', 'S');
    assert.equal(step1.resolution, 'LOCKER_AUTO_UPGRADED');
    assert.equal(step1.assignedCubbySize, 'M');
    assert.equal(step1.penaltyNtd, 0);

    const step2 = resolveDouble11LockerPlacement(step1.updatedBank, 'D11-P2', 'S');
    assert.equal(step2.resolution, 'LOCKER_AUTO_UPGRADED');
    assert.equal(step2.assignedCubbySize, 'L');
    assert.equal(step2.penaltyNtd, 0);
  });

  it('4.7 雙11 fallback Step B: reroutes overflow parcel to adjacent 8-TWELVE 便利通 counter with +180s grace', () => {
    const fullCubbiesBank = {
      bankId: 'BK-FULL',
      stopId: 'D11-S2',
      brandId: 'jupi_smartbox',
      brandNameZhTw: '橘皮智取店',
      partner8TwelveStopId: 'PARTNER-YL-8TWELVE',
      partner8TwelveRemainingQuota: 2,
      initialOccupancyRatio: 1.0,
      cubbies: [
        { slotCode: 'S01', cubbySize: 'S', occupied: true, overdueFiveDays: false, parcelTrackingId: 'OCC-1' },
        { slotCode: 'L02', cubbySize: 'L', occupied: true, overdueFiveDays: false, parcelTrackingId: 'OCC-2' },
      ],
    };

    const rerouted = resolveDouble11LockerPlacement(fullCubbiesBank, 'D11-OVER-1', 'S');
    assert.equal(rerouted.resolution, 'REROUTED_PARTNER_8TWELVE');
    assert.equal(rerouted.additionalSlaGraceSec, DOUBLE11_PARTNER_CVS_GRACE_SEC);
    assert.equal(rerouted.additionalSlaGraceSec, 180);
    assert.equal(rerouted.penaltyNtd, 0);
    assert.equal(rerouted.updatedBank.partner8TwelveRemainingQuota, 1);
  });

  it('4.8 雙11 fallback Step C: logs verified 爆櫃異常回倉 scan with zero false SLA penalty vs unverified penalty', () => {
    const exhaustedBank = {
      bankId: 'BK-EXHAUSTED',
      stopId: 'D11-S2',
      brandId: 'formosa_post',
      brandNameZhTw: '東華郵務 e郵櫃',
      partner8TwelveStopId: 'PARTNER-YL-8TWELVE',
      partner8TwelveRemainingQuota: 0,
      initialOccupancyRatio: 1.0,
      cubbies: [
        { slotCode: 'L01', cubbySize: 'L', occupied: true, overdueFiveDays: false, parcelTrackingId: 'OCC-1' },
      ],
    };

    const verified = resolveDouble11LockerPlacement(exhaustedBank, 'D11-RET-1', 'M', true);
    assert.equal(verified.resolution, 'VERIFIED_OVERFLOW_RETURN_DEPOT');
    assert.equal(verified.penaltyNtd, 0);
    assert.equal(verified.countsAgainstSla, false);

    const unverified = resolveDouble11LockerPlacement(exhaustedBank, 'D11-RET-2', 'M', false);
    assert.equal(unverified.resolution, 'UNVERIFIED_OVERFLOW_ABANDONED');
    assert.equal(unverified.penaltyNtd, 150);
    assert.equal(unverified.countsAgainstSla, true);
  });

  it('4.9 M2_MATAAN_WASHOUT_DETOUR blocks 台9 馬太鞍溪橋 logical edge, switches to 193縣道/光豐, and adds +420s grace', () => {
    const mission = generateMataanWashoutDetourMission(20260918);
    assert.ok(mission.routeGraph !== null);

    const preWashoutPath = computeActiveCorridorPath(
      mission.routeGraph,
      'GUANGFU_NORTH',
      'YULI_DEPOT',
    );
    assert.equal(preWashoutPath.uses193Detour, false);
    assert.ok(preWashoutPath.edgeIds.includes('EDGE_TA9_MATAAN_BRIDGE'));

    const preRuisuiDeadline = mission.stops[2]?.slaDeadlineSec ?? 0;
    const injected = injectMataanBridgeWashout(mission);

    assert.equal(injected.updatedMission.baseSlaGraceSec, MATAAN_WASHOUT_EMERGENCY_GRACE_SEC);
    assert.equal(MATAAN_WASHOUT_EMERGENCY_GRACE_SEC, 420);
    assert.equal(injected.activeDetourPath.reachable, true);
    assert.equal(injected.activeDetourPath.uses193Detour, true);
    assert.equal(injected.activeDetourPath.edgeIds.includes('EDGE_TA9_MATAAN_BRIDGE'), false);
    assert.equal(
      injected.updatedMission.stops[2]?.slaDeadlineSec,
      preRuisuiDeadline + 420,
    );
  });

  it('4.10 degrades fragile parcel integrity on wet rough 193縣道 detour only when speed/cornering thresholds are exceeded', () => {
    const mission = generateMataanWashoutDetourMission(20260918);
    const calmDrive = evaluateDetourRoughSurfaceFragility(mission.parcels, {
      speedKmh: 48,
      corneringLateralG: 0.28,
      surfaceRoughness01: 0.72,
      surface: 'wet',
      dtSec: 15,
    });
    assert.equal(calmDrive.thresholdExceeded, false);
    assert.equal(calmDrive.fragileIntegrityLossPct, 0);

    const aggressiveDrive = evaluateDetourRoughSurfaceFragility(mission.parcels, {
      speedKmh: 76,
      corneringLateralG: 0.52,
      surfaceRoughness01: 0.74,
      surface: 'wet',
      dtSec: 12,
    });
    assert.equal(aggressiveDrive.thresholdExceeded, true);
    assert.ok(aggressiveDrive.fragileIntegrityLossPct > 20);
    const fragileSample = aggressiveDrive.updatedParcels.find((p) => p.isFragile);
    assert.ok((fragileSample?.integrityPct ?? 100) < 80);
  });

  it('4.11 awards +20% SLA bonus and roll-cage fast dock turnaround bonus on a clean cold-chain shift', () => {
    const cleanReefer = createInitialDualZoneReeferState();
    const report = calculateFleetShiftSettlement({
      missionTitleZhTw: '台30 玉長冷鏈測試班',
      parcelOutcomes: [
        {
          trackingId: 'C1',
          townZhTw: '玉里鎮',
          category: 'cold_chain',
          tempTier: 'frozen',
          delivered: true,
          arrivalSec: 4000,
          baseSlaDeadlineSec: 4800,
          moisturePct: 0,
          integrityPct: 100,
        },
        {
          trackingId: 'C2',
          townZhTw: '玉里鎮',
          category: 'cold_chain',
          tempTier: 'chilled',
          delivered: true,
          arrivalSec: 5200,
          baseSlaDeadlineSec: 6000,
          moisturePct: 0,
          integrityPct: 100,
        },
      ],
      parkingFinesNtd: [],
      codExpectedTotalNtd: 1000,
      codActualCountedNtd: 1000,
      reeferFinalState: cleanReefer,
      rollCageDockTransfers: [
        { cageId: 'CAGE-1', parcelCount: 10, turnaroundSec: 75, completedCleanly: true },
        { cageId: 'CAGE-2', parcelCount: 10, turnaroundSec: 120, completedCleanly: true },
      ],
    });

    assert.equal(report.basePiecePayNtd, 130);
    assert.equal(report.effectiveSlaComplianceRate, 1.0);
    assert.equal(report.slaComplianceBonusNtd, 26);
    assert.equal(
      report.rollCageTurnaroundBonusNtd,
      M2_SETTLEMENT_RATES.rollCageFastTurnaroundBonusNtd +
        M2_SETTLEMENT_RATES.rollCageStandardTurnaroundBonusNtd,
    );
    assert.equal(report.coldChainExcursionClaimNtd, 0);
    assert.equal(report.netPayoutNtd, 130 + 26 + 180);
    assert.equal(report.corridorStarRating, 5.0);
  });

  it('4.12 deducts graduated cold-chain excursion claims (失溫理賠) for MINOR_CLAIM and SPOILED_REJECTED', () => {
    let spoiledReefer = createInitialDualZoneReeferState({
      pvcStripCurtainIntact: false,
      compressorEnabled: false,
      chilledCargoMassKg: 80,
    });
    spoiledReefer = stepReeferThermodynamics(
      spoiledReefer,
      {
        ambientTempC: 36,
        engineRpm: 0,
        roadGradePct: 0,
        vehicleSpeedKmh: 0,
        rearDoorOpen: true,
        sideDoorOpen: false,
      },
      260,
    );
    assert.equal(spoiledReefer.chilled.spoilageStage, 'SPOILED_REJECTED');

    const report = calculateFleetShiftSettlement({
      missionTitleZhTw: '失溫理賠測試班',
      parcelOutcomes: [
        {
          trackingId: 'SP-1',
          townZhTw: '玉里鎮',
          category: 'cold_chain',
          tempTier: 'chilled',
          delivered: true,
          arrivalSec: 3000,
          baseSlaDeadlineSec: 4000,
          moisturePct: 0,
          integrityPct: 100,
        },
        {
          trackingId: 'SP-2',
          townZhTw: '玉里鎮',
          category: 'cold_chain',
          tempTier: 'chilled',
          delivered: true,
          arrivalSec: 3000,
          baseSlaDeadlineSec: 4000,
          moisturePct: 0,
          integrityPct: 100,
        },
      ],
      parkingFinesNtd: [],
      codExpectedTotalNtd: 0,
      codActualCountedNtd: 0,
      reeferFinalState: spoiledReefer,
    });

    assert.equal(report.worstColdChainStage, 'SPOILED_REJECTED');
    assert.equal(report.basePiecePayNtd, 0, 'Spoiled rejected lot forfeits piece pay');
    assert.ok(report.coldChainExcursionClaimNtd >= 1400);
    assert.ok(report.netPayoutNtd < -1000);
  });

  it('4.13 preserves 100% SLA bonus under 雙11 +180s 8-TWELVE reroute grace and verified 爆櫃異常回倉 scans', () => {
    const report = calculateFleetShiftSettlement({
      missionTitleZhTw: '雙11 爆櫃結算班',
      parcelOutcomes: [
        {
          trackingId: 'D1',
          townZhTw: '光復鄉',
          category: 'bulk_locker_or_cvs',
          tempTier: 'ambient',
          delivered: true,
          arrivalSec: 2350,
          baseSlaDeadlineSec: 2400,
          moisturePct: 0,
          integrityPct: 100,
          lockerResolution: 'LOCKER_AUTO_UPGRADED',
        },
        {
          trackingId: 'D2',
          townZhTw: '玉里鎮',
          category: 'bulk_locker_or_cvs',
          tempTier: 'ambient',
          delivered: true,
          arrivalSec: 6150,
          baseSlaDeadlineSec: 6000,
          moisturePct: 0,
          integrityPct: 100,
          lockerResolution: 'REROUTED_PARTNER_8TWELVE',
        },
        {
          trackingId: 'D3',
          townZhTw: '玉里鎮',
          category: 'bulk_locker_or_cvs',
          tempTier: 'ambient',
          delivered: false,
          arrivalSec: 7000,
          baseSlaDeadlineSec: 6000,
          moisturePct: 0,
          integrityPct: 100,
          lockerResolution: 'VERIFIED_OVERFLOW_RETURN_DEPOT',
        },
      ],
      parkingFinesNtd: [],
      codExpectedTotalNtd: 0,
      codActualCountedNtd: 0,
    });

    assert.equal(report.slaApplicableCount, 2);
    assert.equal(report.slaOnTimeCount, 2);
    assert.equal(report.effectiveSlaComplianceRate, 1.0);
    assert.ok(report.slaComplianceBonusNtd > 0);
    assert.equal(report.lockerOverflowHandlingCreditNtd, 15);
    assert.equal(report.lockerAbandonPenaltyNtd, 0);
  });

  it('4.14 applies 馬太鞍 +420s detour grace + emergency stipend while deducting parking tickets, runaway cages, and COD shortfalls', () => {
    const report = calculateFleetShiftSettlement({
      missionTitleZhTw: '馬太鞍繞道結算班',
      parcelOutcomes: [
        {
          trackingId: 'M1',
          townZhTw: '瑞穗鄉',
          category: 'standard_home',
          tempTier: 'ambient',
          delivered: true,
          arrivalSec: 5750,
          baseSlaDeadlineSec: 5400,
          moisturePct: 10,
          integrityPct: 95,
          affectedByBridgeDetour: true,
        },
      ],
      parkingFinesNtd: [600],
      codExpectedTotalNtd: 1250,
      codActualCountedNtd: 1150,
      rollCageRunawayIncidents: 1,
      bridgeWashoutDetourActive: true,
      bridgeWashoutGraceSec: 420,
    });

    assert.equal(report.effectiveSlaComplianceRate, 1.0);
    assert.equal(report.bridgeDetourStipendNtd, 150);
    assert.equal(report.trafficAndParkingDeductionNtd, 600);
    assert.equal(report.codDrawerMismatchDeductionNtd, 100);
    assert.equal(report.rollCageRunawayPenaltyNtd, 500);
  });
});
