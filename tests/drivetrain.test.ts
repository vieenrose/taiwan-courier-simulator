import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeEngineTelemetry, stepLongitudinal } from "../src/engine/drivetrain";
import { SIM_CONFIG, TANK_CAPACITY_LITRES, DISTANCE_SCALE_KM } from "../src/sim";
import { TANK_CAPACITY_LITRES as PROFILE_TANK } from "../src/profile";
import { DISTANCE_SCALE_KM as JOBS_DIST_SCALE } from "../src/jobs";

describe("Drivetrain: Neutral RPM & Brake-to-Reverse Latch", () => {
  it("keeps Neutral RPM strictly in [600, 650] at 0.0 km/h and 0.5 km/h with no throttle", () => {
    for (const kmh of [0.0, 0.2, 0.5, 0.9, -0.5]) {
      const tele = computeEngineTelemetry(kmh / 3.6, 0);
      assert.equal(tele.gear, "N", `expected N at ${kmh} km/h`);
      assert.ok(
        tele.rpm >= 600 && tele.rpm <= 650,
        `Neutral idle RPM at ${kmh} km/h was ${tele.rpm}, expected [600, 650]`,
      );
    }
  });

  it("allows only a gentle throttle blip in Neutral (never 2000+ RPM while stopped)", () => {
    const idle = computeEngineTelemetry(0, 0);
    const blipped = computeEngineTelemetry(0, 0.5);
    assert.equal(blipped.gear, "N");
    assert.ok(blipped.rpm > idle.rpm && blipped.rpm < 1200, `unexpected blip RPM ${blipped.rpm}`);
  });

  it("holding brake from forward speed stops cleanly at 0 without ever creeping backwards", () => {
    let state = { speed: 15, brakeHoldLatched: false }; // 54 km/h forward
    const dt = 1 / 60;
    // Hold full brake for 6 seconds continuously
    for (let i = 0; i < 360; i++) {
      const next = stepLongitudinal(state, { throttle: 0, brake: 1, handbrake: false, offroad: false }, dt);
      assert.ok(next.speed >= 0, `truck crept backwards (${next.speed} m/s) while holding brake from forward`);
      state = { speed: next.speed, brakeHoldLatched: next.brakeHoldLatched };
    }
    assert.equal(state.speed, 0, "truck should settle cleanly at 0 m/s");
    assert.equal(state.brakeHoldLatched, true, "brake latch should remain engaged while brake stays held");

    // Releasing brake once stopped disarms the latch
    const released = stepLongitudinal(state, { throttle: 0, brake: 0, handbrake: false, offroad: false }, dt);
    assert.equal(released.speed, 0);
    assert.equal(released.brakeHoldLatched, false);

    // Pressing brake again while stopped smoothly engages reverse
    let revState = { speed: released.speed, brakeHoldLatched: released.brakeHoldLatched };
    for (let i = 0; i < 60; i++) {
      const next = stepLongitudinal(revState, { throttle: 0, brake: 1, handbrake: false, offroad: false }, dt);
      revState = { speed: next.speed, brakeHoldLatched: next.brakeHoldLatched };
    }
    assert.ok(revState.speed < -1.0, `expected reverse after brake release & re-press, got ${revState.speed}`);
    assert.equal(computeEngineTelemetry(revState.speed, 0).gear, "R");
  });

  it("works identically with partial analog gamepad trigger braking (LT = 0.5)", () => {
    let state = { speed: 10, brakeHoldLatched: false };
    const dt = 1 / 60;
    for (let i = 0; i < 360; i++) {
      const next = stepLongitudinal(state, { throttle: 0, brake: 0.5, handbrake: false, offroad: false }, dt);
      assert.ok(next.speed >= 0, `analog brake hold crept backwards: ${next.speed}`);
      state = { speed: next.speed, brakeHoldLatched: next.brakeHoldLatched };
    }
    assert.equal(state.speed, 0);
  });

  it("maintains single source of truth for TANK_CAPACITY_LITRES and DISTANCE_SCALE_KM in sim.ts", () => {
    assert.equal(TANK_CAPACITY_LITRES, SIM_CONFIG.tankCapacityLitres);
    assert.equal(PROFILE_TANK, TANK_CAPACITY_LITRES);
    assert.equal(DISTANCE_SCALE_KM, SIM_CONFIG.shownKmPerWorldMetre);
    assert.equal(JOBS_DIST_SCALE, DISTANCE_SCALE_KM);
  });
});
