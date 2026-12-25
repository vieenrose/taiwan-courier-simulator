// FILE: tests/m14/tod_solar_ephemeris.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createDefaultLightingHysteresisState,
  evaluateLightingHysteresis,
  QILOU_SIGNBOX_SPECS,
  solveSolarLunarEphemeris,
  TAITUNG_SOUTH_LINK_LAT_DEG,
  TAITUNG_SOUTH_LINK_LON_DEG,
} from '../../src/courier/m14/tod_solar_ephemeris.js';

describe('M14.1 tod_solar_ephemeris (24h Taitung / South-Link 22.60N, 121.00E)', () => {
  it('1. locks exact Taitung / South-Link geographic coordinates (22.60N, 121.00E)', () => {
    const eph = solveSolarLunarEphemeris({ timeOfDayHours: 12.0 });
    assert.equal(TAITUNG_SOUTH_LINK_LAT_DEG, 22.60);
    assert.equal(TAITUNG_SOUTH_LINK_LON_DEG, 121.00);
    assert.equal(eph.latitudeDeg, 22.60);
    assert.equal(eph.longitudeDeg, 121.00);
  });

  it('2. wraps negative and >24h timestamps seamlessly across midnight boundary', () => {
    const a = solveSolarLunarEphemeris({ timeOfDayHours: -0.25 });
    const b = solveSolarLunarEphemeris({ timeOfDayHours: 23.75 });
    const c = solveSolarLunarEphemeris({ timeOfDayHours: 47.75 });
    assert.ok(Math.abs(a.solarElevationDeg - b.solarElevationDeg) < 1e-4);
    assert.ok(Math.abs(c.solarElevationDeg - b.solarElevationDeg) < 1e-4);
  });

  it('3. places Pacific-East (+X ocean horizon) sunrise crossing inside 05:35-06:15 window', () => {
    const preDawn = solveSolarLunarEphemeris({ timeOfDayHours: 5 + 35 / 60 });
    const dawnPeak = solveSolarLunarEphemeris({ timeOfDayHours: 5 + 50 / 60 });
    const postRise = solveSolarLunarEphemeris({ timeOfDayHours: 6 + 15 / 60 });

    assert.ok(preDawn.solarElevationDeg < 0.5, `05:35 el=${preDawn.solarElevationDeg}`);
    assert.ok(postRise.solarElevationDeg > 4.0, `06:15 el=${postRise.solarElevationDeg}`);
    // Dominant +X Pacific-East ocean horizon vector at 05:50 sunrise
    assert.ok(dawnPeak.sunDirWorld[0] > 0.90, `05:50 sunDir.x=${dawnPeak.sunDirWorld[0]}`);
    assert.ok(dawnPeak.pacificSunriseGlow01 > 0.65, `sunriseGlow=${dawnPeak.pacificSunriseGlow01}`);
  });

  it('4. reaches high subtropical zenith elevation (>68 deg) at 12:15 high noon', () => {
    const noon = solveSolarLunarEphemeris({ timeOfDayHours: 12.25 });
    assert.ok(noon.solarElevationDeg > 68.0, `noon el=${noon.solarElevationDeg}`);
    assert.ok(noon.dayFactor01 > 0.98);
    assert.equal(noon.activeCsmCaster, 'SUN');
  });

  it('5. produces low warm western (-X Central Mountain Range) raking sun at 17:15 golden hour', () => {
    const golden = solveSolarLunarEphemeris({ timeOfDayHours: 17.25 });
    assert.ok(golden.solarElevationDeg > 6.0 && golden.solarElevationDeg < 22.0);
    assert.ok(golden.sunDirWorld[0] < -0.88, `17:15 sunDir.x=${golden.sunDirWorld[0]} should point West (-X)`);
  });

  it('6. peaks Chappuis-band ozone purple-dusk absorption during 18:05-18:45 window', () => {
    const noon = solveSolarLunarEphemeris({ timeOfDayHours: 12.25 });
    const dusk1805 = solveSolarLunarEphemeris({ timeOfDayHours: 18 + 5 / 60 });
    const dusk1825 = solveSolarLunarEphemeris({ timeOfDayHours: 18 + 25 / 60 });
    const dusk1845 = solveSolarLunarEphemeris({ timeOfDayHours: 18 + 45 / 60 });
    const midnight = solveSolarLunarEphemeris({ timeOfDayHours: 0.0 });

    assert.ok(dusk1825.chappuisOzoneWeight > 0.70, `18:25 chappuis=${dusk1825.chappuisOzoneWeight}`);
    assert.ok(dusk1825.purpleDuskIntensity01 > 0.75, `18:25 purpleDusk=${dusk1825.purpleDuskIntensity01}`);
    assert.ok(dusk1805.purpleDuskIntensity01 > noon.purpleDuskIntensity01 + 0.35);
    assert.ok(dusk1845.purpleDuskIntensity01 > midnight.purpleDuskIntensity01 + 0.25);
    // Chappuis violet-indigo zenith has higher red+blue over green than neutral grey
    const [zr, zg, zb] = dusk1825.rayleighZenithRgb;
    assert.ok(zb > zg && zr > zg, `purple dusk zenith RGB=[${zr},${zg},${zb}]`);
  });

  it('7. maintains unit-length sunDirWorld, moonDirWorld, and activeCsmLightTravelDir across 24h', () => {
    for (let h = 0; h < 24; h += 0.5) {
      const e = solveSolarLunarEphemeris({ timeOfDayHours: h });
      const sunLen = Math.hypot(...e.sunDirWorld);
      const moonLen = Math.hypot(...e.moonDirWorld);
      const csmLen = Math.hypot(...e.activeCsmLightTravelDir);
      assert.ok(Math.abs(sunLen - 1.0) < 1e-5);
      assert.ok(Math.abs(moonLen - 1.0) < 1e-5);
      assert.ok(Math.abs(csmLen - 1.0) < 1e-5);
      assert.ok(e.activeCsmLightTravelDir[1] <= -0.22, 'CSM travel vector safely angled downward');
    }
  });

  it('8. executes C1-continuous sun/moon CSM intensity & direction handoff without discontinuities', () => {
    let prev = solveSolarLunarEphemeris({ timeOfDayHours: 17.6 });
    for (let h = 17.62; h <= 19.2; h += 0.02) {
      const curr = solveSolarLunarEphemeris({ timeOfDayHours: h });
      const dIntensity = Math.abs(curr.activeCsmIntensity - prev.activeCsmIntensity);
      const dDir = Math.hypot(
        curr.activeCsmLightTravelDir[0] - prev.activeCsmLightTravelDir[0],
        curr.activeCsmLightTravelDir[1] - prev.activeCsmLightTravelDir[1],
        curr.activeCsmLightTravelDir[2] - prev.activeCsmLightTravelDir[2],
      );
      assert.ok(dIntensity < 0.12, `CSM intensity jump=${dIntensity} at h=${h.toFixed(2)}`);
      assert.ok(dDir < 0.08, `CSM direction jump=${dDir} at h=${h.toFixed(2)}`);
      prev = curr;
    }
  });

  it('9. switches activeCsmCaster cleanly from SUN -> CROSSFADE -> MOON across twilight', () => {
    const day = solveSolarLunarEphemeris({ timeOfDayHours: 14.0 });
    const cross = solveSolarLunarEphemeris({ timeOfDayHours: 18.12 });
    const night = solveSolarLunarEphemeris({ timeOfDayHours: 22.0 });
    assert.equal(day.activeCsmCaster, 'SUN');
    assert.equal(cross.activeCsmCaster, 'CROSSFADE');
    assert.equal(night.activeCsmCaster, 'MOON');
  });

  it('10. follows ACES EV100 exposure landmarks (~14.2 clear noon -> ~8.5 dusk -> ~3.2 neon night)', () => {
    const noon = solveSolarLunarEphemeris({ timeOfDayHours: 12.25, rainIntensity: 0 });
    const dusk = solveSolarLunarEphemeris({ timeOfDayHours: 18 + 25 / 60, rainIntensity: 0 });
    const night = solveSolarLunarEphemeris({ timeOfDayHours: 22.0, rainIntensity: 0 });

    assert.ok(Math.abs(noon.ev100 - 14.2) < 0.25, `noon ev100=${noon.ev100}`);
    assert.ok(Math.abs(dusk.ev100 - 8.5) < 0.65, `dusk ev100=${dusk.ev100}`);
    assert.ok(Math.abs(night.ev100 - 3.2) < 0.20, `night ev100=${night.ev100}`);
    assert.ok(noon.ev100 > dusk.ev100 && dusk.ev100 > night.ev100);
  });

  it('11. gates starfieldGate01 strictly to 0.0 whenever solar elevation >= -4.0 deg', () => {
    for (const h of [5.85, 6.5, 12.0, 17.5, 18.35]) {
      const e = solveSolarLunarEphemeris({ timeOfDayHours: h });
      if (e.solarElevationDeg >= -4.0) {
        assert.equal(e.starfieldGate01, 0.0, `expected 0 starfield at el=${e.solarElevationDeg}`);
      }
    }
    const deepNight = solveSolarLunarEphemeris({ timeOfDayHours: 23.0, rainIntensity: 0 });
    assert.ok(deepNight.solarElevationDeg < -15.0);
    assert.ok(deepNight.starfieldGate01 > 0.90);
  });

  it('12. elevates Mie turbidity monotonically with marine mist and storm rain', () => {
    const dryClear = solveSolarLunarEphemeris({ timeOfDayHours: 12.0, marineMist01: 0.1, rainIntensity: 0 });
    const misty = solveSolarLunarEphemeris({ timeOfDayHours: 12.0, marineMist01: 0.8, rainIntensity: 0 });
    const squall = solveSolarLunarEphemeris({ timeOfDayHours: 12.0, marineMist01: 0.8, rainIntensity: 0.95 });
    assert.ok(misty.mieTurbidity > dryClear.mieTurbidity);
    assert.ok(squall.mieTurbidity > misty.mieTurbidity);
  });

  it('13. enforces Schmitt-trigger hysteresis deadband on streetlamps (zero twilight chatter)', () => {
    let st = createDefaultLightingHysteresisState();
    assert.equal(st.streetlampsOn, false);
    // Drop below 0.33 ON threshold
    st = evaluateLightingHysteresis({
      ambientLuxNormalized01: 0.31,
      rainIntensity: 0,
      tunnelDepth01: 0,
      oncomingTrafficNearby: false,
      streetlitCorridor: true,
      previous: st,
    });
    assert.equal(st.streetlampsOn, true);

    // Oscillate inside deadband [0.34..0.44] -> must remain latched ON without flickering!
    for (const jitterLux of [0.35, 0.39, 0.43, 0.37, 0.44]) {
      st = evaluateLightingHysteresis({
        ambientLuxNormalized01: jitterLux,
        rainIntensity: 0,
        tunnelDepth01: 0,
        oncomingTrafficNearby: false,
        streetlitCorridor: true,
        previous: st,
      });
      assert.equal(st.streetlampsOn, true, `flickered off inside deadband at lux=${jitterLux}`);
    }

    // Rise above 0.45 OFF threshold -> turns cleanly OFF
    st = evaluateLightingHysteresis({
      ambientLuxNormalized01: 0.48,
      rainIntensity: 0,
      tunnelDepth01: 0,
      oncomingTrafficNearby: false,
      streetlitCorridor: true,
      previous: st,
    });
    assert.equal(st.streetlampsOn, false);
  });

  it('14. auto-activates LOW_BEAM headlamps inside 草埔森永隧道 even at bright midday', () => {
    const middayTunnel = solveSolarLunarEphemeris({
      timeOfDayHours: 12.25,
      tunnelDepth01: 0.95,
    });
    assert.equal(middayTunnel.hysteresis.headlampMode, 'LOW_BEAM');
  });

  it('15. engages HIGH_BEAM only on unlit open night highway and drops to LOW_BEAM for oncoming traffic', () => {
    const unlitOpenNight = evaluateLightingHysteresis({
      ambientLuxNormalized01: 0.02,
      rainIntensity: 0,
      tunnelDepth01: 0,
      oncomingTrafficNearby: false,
      streetlitCorridor: false,
    });
    assert.equal(unlitOpenNight.headlampMode, 'HIGH_BEAM');

    const oncomingDrop = evaluateLightingHysteresis({
      ambientLuxNormalized01: 0.02,
      rainIntensity: 0,
      tunnelDepth01: 0,
      oncomingTrafficNearby: true,
      streetlitCorridor: false,
      previous: unlitOpenNight,
    });
    assert.equal(oncomingDrop.headlampMode, 'LOW_BEAM');
  });

  it('16. lights all 4 parody 騎樓 signboxes (77-PLUS, 好鄰居智取店, 東台茶行, 福德祠) at night without white acrylic blowout', () => {
    const night = solveSolarLunarEphemeris({ timeOfDayHours: 21.0, rainIntensity: 0.55 });
    assert.equal(night.hysteresis.qilouSignboxesOn, true);
    for (const brand of ['77-PLUS', '好鄰居智取店', '東台茶行'] as const) {
      const em = night.hysteresis.signboxEmissiveByBrand[brand];
      assert.ok(em > 0.85 && em <= 1.0, `${brand} acrylic signbox emissive=${em} stays below HDR white blowout`);
    }
    assert.ok(
      night.hysteresis.signboxEmissiveByBrand['福德祠'] > 1.25,
      '福德祠 crimson lanterns emit warm selective HDR glow',
    );
    assert.equal(Object.keys(QILOU_SIGNBOX_SPECS).length, 4);
  });

  it('17. latches 騎樓 signboxes ON during heavy daytime typhoon squall and holds inside deadband', () => {
    let st = evaluateLightingHysteresis({
      ambientLuxNormalized01: 0.50,
      rainIntensity: 0.85,
      tunnelDepth01: 0,
      oncomingTrafficNearby: false,
      streetlitCorridor: true,
    });
    assert.equal(st.qilouSignboxesOn, true);
    st = evaluateLightingHysteresis({
      ambientLuxNormalized01: 0.52,
      rainIntensity: 0.55,
      tunnelDepth01: 0,
      oncomingTrafficNearby: false,
      streetlitCorridor: true,
      previous: st,
    });
    assert.equal(st.qilouSignboxesOn, true);
  });

  it('18. sanitizes NaN / Infinity inputs gracefully without producing non-finite ephemeris fields', () => {
    const res = solveSolarLunarEphemeris({
      timeOfDayHours: Number.NaN,
      rainIntensity: Number.POSITIVE_INFINITY,
      tunnelDepth01: Number.NEGATIVE_INFINITY,
    });
    assert.ok(Number.isFinite(res.solarElevationDeg));
    assert.ok(Number.isFinite(res.ev100));
    assert.ok(Number.isFinite(res.activeCsmIntensity));
    assert.ok(res.sunDirWorld.every((v) => Number.isFinite(v)));
  });

  it('19. returns deeply frozen immutable ephemeris & hysteresis snapshots', () => {
    const res = solveSolarLunarEphemeris({ timeOfDayHours: 18.4 });
    assert.ok(Object.isFrozen(res));
    assert.ok(Object.isFrozen(res.sunDirWorld));
    assert.ok(Object.isFrozen(res.hysteresis));
    assert.ok(Object.isFrozen(res.hysteresis.signboxEmissiveByBrand));
  });
});
