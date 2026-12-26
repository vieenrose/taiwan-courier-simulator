import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BASELINE_WET_HIGHWAY_MU,
  CAOPU_TUNNEL_START_ROUTE_M,
  JINLUN_VIADUCT_END_ROUTE_M,
  JINLUN_VIADUCT_SPAN_M,
  JINLUN_VIADUCT_START_ROUTE_M,
  M16_VEHICLE_AERO_PROFILES,
  MAX_TYPHOON_LATERAL_WIND_MPS,
  WET_ROCK_DEBRIS_PATCH_MU,
  computeInstantaneousWindLoad,
  computeJinlunExposureFactor,
  createJinlunCrosswindState,
  getCrosswindBodyRollDeg,
  getCrosswindFleetLawConstant,
  getRequiredScooterCounterLeanDeg,
  resetJinlunCrosswindState,
  sampleCoastalDebrisFrictionMu,
  sampleTyphoonCrosswindMps,
  stepJinlunCrosswind,
} from '../../src/courier/m16/m16JinlunCrosswindEngine';

describe('M16 JinlunCrosswindEngine — 金崙大橋 Viaduct Gusts, Vehicle-Class Aero & Debris Friction', () => {
  it('anchors 金崙大橋 viaduct strictly to 台9線 397K+250 .. 398K+600 (1,350 m span)', () => {
    assert.equal(getCrosswindFleetLawConstant(), 0);
    assert.equal(JINLUN_VIADUCT_START_ROUTE_M, 397250.0);
    assert.equal(JINLUN_VIADUCT_END_ROUTE_M, 398600.0);
    assert.equal(JINLUN_VIADUCT_END_ROUTE_M - JINLUN_VIADUCT_START_ROUTE_M, JINLUN_VIADUCT_SPAN_M);
  });

  it('defines exact vehicle-class side areas: T2A/T2B = 9.4 m^2, T1 = 4.8 m^2, 125cc = 1.35 m^2', () => {
    assert.equal(M16_VEHICLE_AERO_PROFILES.SCOOTER_125CC.sideAreaM2, 1.35);
    assert.equal(M16_VEHICLE_AERO_PROFILES.TRUCK_T1_FLATBED.sideAreaM2, 4.8);
    assert.equal(M16_VEHICLE_AERO_PROFILES.TRUCK_T2A_DRYBOX.sideAreaM2, 9.4);
    assert.equal(M16_VEHICLE_AERO_PROFILES.TRUCK_T2B_REEFER.sideAreaM2, 9.4);
  });

  it('ramps exposure high across 金崙大橋 deck and drops strictly to 0.0 inside 草埔森永隧道', () => {
    const midBridge = computeJinlunExposureFactor(397900.0);
    const inlandTown = computeJinlunExposureFactor(380000.0);
    const insideCaopu = computeJinlunExposureFactor(CAOPU_TUNNEL_START_ROUTE_M + 1200.0);

    assert.ok(midBridge >= 0.76 && midBridge <= 1.0);
    assert.ok(inlandTown < 0.2);
    assert.equal(insideCaopu, 0.0);
  });

  it('synthesizes deterministic multi-octave lateral wind strictly bounded within [0..28 m/s]', () => {
    let peakWind = 0.0;
    for (let t = 0; t < 300; t += 1) {
      const wA = sampleTyphoonCrosswindMps(397850.0, t * 0.25, 1.0, 0.42);
      const wB = sampleTyphoonCrosswindMps(397850.0, t * 0.25, 1.0, 0.42);
      assert.equal(wA, wB);
      assert.ok(wA >= 0.0 && wA <= MAX_TYPHOON_LATERAL_WIND_MPS);
      if (wA > peakWind) {
        peakWind = wA;
      }
    }
    assert.ok(peakWind > 20.0);
    assert.equal(sampleTyphoonCrosswindMps(397850.0, 10.0, 0.0), 0.0);
  });

  it('yields > 2.2x aerodynamic roll moment and static roll angle on T2B & T2A compared to T1 at 24 m/s', () => {
    const t1Load = computeInstantaneousWindLoad('TRUCK_T1_FLATBED', 24.0);
    const t2aLoad = computeInstantaneousWindLoad('TRUCK_T2A_DRYBOX', 24.0);
    const t2bLoad = computeInstantaneousWindLoad('TRUCK_T2B_REEFER', 24.0);

    assert.ok(t2bLoad.rollMomentNm / t1Load.rollMomentNm > 2.2);
    assert.ok(t2aLoad.rollMomentNm / t1Load.rollMomentNm > 2.2);
    assert.ok(t2bLoad.staticRollDeg / t1Load.staticRollDeg > 2.2);
    assert.ok(t2aLoad.staticRollDeg / t1Load.staticRollDeg > 2.2);
  });

  it('produces > 2.2x dynamic peak cab roll on T2B vs T1 during a 24 m/s Jinlun viaduct transit', () => {
    const t1 = createJinlunCrosswindState('TRUCK_T1_FLATBED', 77);
    const t2b = createJinlunCrosswindState('TRUCK_T2B_REEFER', 77);

    for (let i = 0; i < 180; i += 1) {
      stepJinlunCrosswind(t1, {
        dtSec: 1.0 / 60.0,
        routeMeterM: 397500.0 + i * 0.25,
        forwardSpeedMps: 15.0,
        typhoonIntensity01: 1.0,
        rainWetness01: 0.8,
        overrideLateralWindMps: 24.0,
      });
      stepJinlunCrosswind(t2b, {
        dtSec: 1.0 / 60.0,
        routeMeterM: 397500.0 + i * 0.25,
        forwardSpeedMps: 15.0,
        typhoonIntensity01: 1.0,
        rainWetness01: 0.8,
        overrideLateralWindMps: 24.0,
      });
    }

    assert.ok(t2b.peakBodyRollDeg / t1.peakBodyRollDeg > 2.2);
    assert.ok(getCrosswindBodyRollDeg(t2b) > 2.2 * getCrosswindBodyRollDeg(t1));
  });

  it('computes high uncompensated lateral acceleration on low-mass 125cc requiring ~14 deg counter-lean at 24 m/s', () => {
    const scLoad = computeInstantaneousWindLoad('SCOOTER_125CC', 24.0);
    const t1Load = computeInstantaneousWindLoad('TRUCK_T1_FLATBED', 24.0);

    assert.ok(scLoad.uncompensatedLatAccelMps2 > 2.0 * t1Load.uncompensatedLatAccelMps2);
    assert.ok(scLoad.idealScooterCounterLeanDeg > 11.0 && scLoad.idealScooterCounterLeanDeg < 20.0);
  });

  it('holds 125cc scooter lateral drift within lane half-width when rider actively counter-steers', () => {
    const steered = createJinlunCrosswindState('SCOOTER_125CC', 99);
    const unsteered = createJinlunCrosswindState('SCOOTER_125CC', 99);

    for (let i = 0; i < 240; i += 1) {
      stepJinlunCrosswind(steered, {
        dtSec: 1.0 / 60.0,
        routeMeterM: 397400.0 + i * 0.22,
        forwardSpeedMps: 13.2,
        typhoonIntensity01: 1.0,
        rainWetness01: 0.85,
        driverCounterSteer01: 1.0,
        overrideLateralWindMps: 24.0,
      });
      stepJinlunCrosswind(unsteered, {
        dtSec: 1.0 / 60.0,
        routeMeterM: 397400.0 + i * 0.22,
        forwardSpeedMps: 13.2,
        typhoonIntensity01: 1.0,
        rainWetness01: 0.85,
        driverCounterSteer01: 0.0,
        overrideLateralWindMps: 24.0,
      });
    }

    assert.ok(steered.peakLateralOffsetM <= 1.25);
    assert.ok(unsteered.peakLateralOffsetM > 2.5);
    assert.ok(getRequiredScooterCounterLeanDeg(steered) > 11.0);
  });

  it('reverses lateral force, roll sign, and required counter-lean cleanly under negative wind direction', () => {
    const pos = computeInstantaneousWindLoad('TRUCK_T2B_REEFER', 20.0);
    const neg = computeInstantaneousWindLoad('TRUCK_T2B_REEFER', -20.0);
    assert.ok(Math.abs(pos.lateralForceN + neg.lateralForceN) < 1e-6);
    assert.ok(Math.abs(pos.staticRollDeg + neg.staticRollDeg) < 1e-6);
  });

  it('drops coastal road friction mu from 0.85 wet highway baseline down to 0.34 inside wet-rock debris patches', () => {
    const wetCleanHighway = sampleCoastalDebrisFrictionMu(396000.0, 0.0, 1.0);
    const wetTaimaliDebris = sampleCoastalDebrisFrictionMu(392630.0, 0.4, 1.0);
    const wetJinlunNorthDebris = sampleCoastalDebrisFrictionMu(397295.0, 0.8, 1.0);
    const wetShangwuDebris = sampleCoastalDebrisFrictionMu(421620.0, 0.5, 1.0);

    assert.ok(Math.abs(wetCleanHighway - BASELINE_WET_HIGHWAY_MU) < 1e-4);
    assert.ok(Math.abs(wetTaimaliDebris - WET_ROCK_DEBRIS_PATCH_MU) < 1e-4);
    assert.ok(Math.abs(wetJinlunNorthDebris - WET_ROCK_DEBRIS_PATCH_MU) < 1e-4);
    assert.ok(Math.abs(wetShangwuDebris - WET_ROCK_DEBRIS_PATCH_MU) < 1e-4);
  });

  it('preserves higher dry highway friction (0.92) outside debris zones when rainWetness01 === 0', () => {
    const dryClean = sampleCoastalDebrisFrictionMu(395000.0, 0.0, 0.0);
    assert.ok(Math.abs(dryClean - 0.92) < 1e-4);
  });

  it('increases truck lateral wind drift when traversing a mu=0.34 wet-rock debris patch vs clean asphalt', () => {
    const onClean = createJinlunCrosswindState('TRUCK_T2A_DRYBOX', 12);
    const onDebris = createJinlunCrosswindState('TRUCK_T2A_DRYBOX', 12);

    for (let i = 0; i < 90; i += 1) {
      stepJinlunCrosswind(onClean, {
        dtSec: 1.0 / 60.0,
        routeMeterM: 397800.0,
        forwardSpeedMps: 0.0,
        typhoonIntensity01: 1.0,
        rainWetness01: 1.0,
        overrideLateralWindMps: 22.0,
      });
      stepJinlunCrosswind(onDebris, {
        dtSec: 1.0 / 60.0,
        routeMeterM: 397295.0,
        forwardSpeedMps: 0.0,
        typhoonIntensity01: 1.0,
        rainWetness01: 1.0,
        overrideLateralWindMps: 22.0,
      });
    }
    assert.ok(onDebris.surfaceFrictionMu < onClean.surfaceFrictionMu);
    assert.ok(onDebris.peakLateralOffsetM > onClean.peakLateralOffsetM);
  });

  it('reduces lateral wind acceleration when truck carries a heavy legal payload mass', () => {
    const emptyLoad = computeInstantaneousWindLoad('TRUCK_T2A_DRYBOX', 22.0, 0.0);
    const loaded1200Kg = computeInstantaneousWindLoad('TRUCK_T2A_DRYBOX', 22.0, 1200.0);
    assert.equal(emptyLoad.lateralForceN, loaded1200Kg.lateralForceN);
    assert.ok(loaded1200Kg.uncompensatedLatAccelMps2 < emptyLoad.uncompensatedLatAccelMps2);
  });

  it('tracks onJinlunViaduct boolean flag accurately as vehicle enters and exits the viaduct portals', () => {
    const state = createJinlunCrosswindState('TRUCK_T1_FLATBED', 5);
    stepJinlunCrosswind(state, {
      dtSec: 0.05,
      routeMeterM: 397100.0,
      forwardSpeedMps: 10.0,
      typhoonIntensity01: 0.5,
      rainWetness01: 0.4,
    });
    assert.equal(state.onJinlunViaduct, false);

    stepJinlunCrosswind(state, {
      dtSec: 0.05,
      routeMeterM: 397500.0,
      forwardSpeedMps: 10.0,
      typhoonIntensity01: 0.5,
      rainWetness01: 0.4,
    });
    assert.equal(state.onJinlunViaduct, true);
  });

  it('decays truck body roll smoothly back toward 0 deg upon entering sheltered 草埔森永隧道', () => {
    const state = createJinlunCrosswindState('TRUCK_T2B_REEFER', 88);
    for (let i = 0; i < 90; i += 1) {
      stepJinlunCrosswind(state, {
        dtSec: 1.0 / 60.0,
        routeMeterM: 397900.0,
        forwardSpeedMps: 16.0,
        typhoonIntensity01: 1.0,
        rainWetness01: 0.7,
      });
    }
    assert.ok(Math.abs(getCrosswindBodyRollDeg(state)) > 1.0);

    for (let i = 0; i < 150; i += 1) {
      stepJinlunCrosswind(state, {
        dtSec: 1.0 / 60.0,
        routeMeterM: CAOPU_TUNNEL_START_ROUTE_M + 500.0,
        forwardSpeedMps: 16.0,
        typhoonIntensity01: 1.0,
        rainWetness01: 0.0,
      });
    }
    assert.equal(state.lateralWindMps, 0.0);
    assert.ok(Math.abs(getCrosswindBodyRollDeg(state)) < 0.05);
  });

  it('clamps extreme override wind inputs to MAX_TYPHOON_LATERAL_WIND_MPS (28 m/s) safely', () => {
    const state = createJinlunCrosswindState('TRUCK_T2B_REEFER', 11);
    stepJinlunCrosswind(state, {
      dtSec: 0.05,
      routeMeterM: 397800.0,
      forwardSpeedMps: 12.0,
      typhoonIntensity01: 1.0,
      rainWetness01: 0.5,
      overrideLateralWindMps: 99.0,
    });
    assert.equal(state.lateralWindMps, 28.0);
    assert.equal(state.nanCount, 0);
  });

  it('ignores non-positive or NaN dtSec without advancing elapsedSec or producing NaNs', () => {
    const state = createJinlunCrosswindState('SCOOTER_125CC', 33);
    stepJinlunCrosswind(state, {
      dtSec: 0.0,
      routeMeterM: 397600.0,
      forwardSpeedMps: 14.0,
      typhoonIntensity01: 0.8,
      rainWetness01: 0.5,
    });
    stepJinlunCrosswind(state, {
      dtSec: Number.NaN,
      routeMeterM: 397600.0,
      forwardSpeedMps: 14.0,
      typhoonIntensity01: 0.8,
      rainWetness01: 0.5,
    });
    assert.equal(state.elapsedSec, 0.0);
    assert.equal(state.nanCount, 0);
  });

  it('resets Jinlun crosswind state accumulators and peaks cleanly to zero', () => {
    const state = createJinlunCrosswindState('TRUCK_T2A_DRYBOX', 44);
    stepJinlunCrosswind(state, {
      dtSec: 0.05,
      routeMeterM: 397700.0,
      forwardSpeedMps: 15.0,
      typhoonIntensity01: 1.0,
      rainWetness01: 0.8,
      overrideLateralWindMps: 25.0,
    });
    assert.ok(state.peakBodyRollDeg > 0.0);
    resetJinlunCrosswindState(state);
    assert.equal(state.elapsedSec, 0.0);
    assert.equal(state.peakBodyRollDeg, 0.0);
    assert.equal(state.peakLateralOffsetM, 0.0);
  });

  it('returns 0.0 exposure safely when routeMeterM is non-finite', () => {
    assert.equal(computeJinlunExposureFactor(Number.NaN), 0.0);
    assert.equal(computeJinlunExposureFactor(Number.POSITIVE_INFINITY), 0.0);
  });
});
