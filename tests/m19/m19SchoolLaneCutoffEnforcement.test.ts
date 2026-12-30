// FILE: tests/m19/m19SchoolLaneCutoffEnforcement.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  M19_SCHOOL_AM_START_MIN,
  M19_SCHOOL_AM_END_MIN,
  M19_SCHOOL_PM_START_MIN,
  M19_SCHOOL_PM_END_MIN,
  M19_SCHOOL_SPEED_LIMIT_KMH,
  M19_SCHOOL_BAN_FINE_NTD,
  M19_SCHOOL_SPEED_FINE_NTD,
  M19_SCHOOL_SAFE_BONUS_NTD,
  M19_SCHOOL_PARCEL_POOL_CAP,
  M19_PARCEL_STATUS_PENDING,
  M19_PARCEL_STATUS_DELIVERED,
  createSchoolLaneState,
  isSchoolLaneBanActive,
  stepSchoolLaneEnforcement,
  completeGuardHouseHandtruckDrop,
} from "../../src/courier/m19/m19SchoolLaneCutoffEnforcement.ts";

test("1. exported constants match WP19.1 school lane cutoff spec", () => {
  assert.equal(M19_SCHOOL_AM_START_MIN, 440);
  assert.equal(M19_SCHOOL_AM_END_MIN, 480);
  assert.equal(M19_SCHOOL_PM_START_MIN, 940);
  assert.equal(M19_SCHOOL_PM_END_MIN, 980);
  assert.equal(M19_SCHOOL_SPEED_LIMIT_KMH, 30);
  assert.equal(M19_SCHOOL_BAN_FINE_NTD, 2400);
  assert.equal(M19_SCHOOL_SPEED_FINE_NTD, 1600);
  assert.equal(M19_SCHOOL_SAFE_BONUS_NTD, 500);
});

test("2. createSchoolLaneState initializes deterministic fixed-capacity pools", () => {
  const a = createSchoolLaneState(303, 5);
  const b = createSchoolLaneState(303, 5);

  assert.equal(a.parcelStatus.length, M19_SCHOOL_PARCEL_POOL_CAP);
  assert.equal(a.parcelWeightKg.length, M19_SCHOOL_PARCEL_POOL_CAP);
  assert.equal(a.activeParcelCount, 5);
  assert.equal(a.schoolBanViolationCount, 0);
  assert.equal(a.schoolBanFalsePositiveCount, 0);

  for (let i = 0; i < M19_SCHOOL_PARCEL_POOL_CAP; i += 1) {
    assert.equal(a.parcelStatus[i], b.parcelStatus[i]);
    assert.equal(a.parcelWeightKg[i], b.parcelWeightKg[i]);
  }
});

test("3. isSchoolLaneBanActive matches morning window 07:20-08:00 (440..480)", () => {
  assert.equal(isSchoolLaneBanActive(439), false);
  assert.equal(isSchoolLaneBanActive(440), true);
  assert.equal(isSchoolLaneBanActive(460), true);
  assert.equal(isSchoolLaneBanActive(479), true);
  assert.equal(isSchoolLaneBanActive(480), false);
});

test("4. isSchoolLaneBanActive matches afternoon window 15:40-16:20 (940..980)", () => {
  assert.equal(isSchoolLaneBanActive(939), false);
  assert.equal(isSchoolLaneBanActive(940), true);
  assert.equal(isSchoolLaneBanActive(960), true);
  assert.equal(isSchoolLaneBanActive(979), true);
  assert.equal(isSchoolLaneBanActive(980), false);
});

test("5. motorized entry during active AM ban incurs NT$2,400 and increments violation count", () => {
  const state = createSchoolLaneState(304, 4);
  const penalty = stepSchoolLaneEnforcement(state, 1.0, 450, 20.0, true, false);

  assert.equal(penalty, M19_SCHOOL_BAN_FINE_NTD);
  assert.equal(state.schoolBanViolationCount, 1);
  assert.equal(state.totalPenaltyNtd, 2400);
});

test("6. motorized entry during active PM ban incurs NT$2,400 and logs camera event", () => {
  const state = createSchoolLaneState(305, 4);
  const penalty = stepSchoolLaneEnforcement(state, 1.0, 955, 25.0, true, false);

  assert.equal(penalty, M19_SCHOOL_BAN_FINE_NTD);
  assert.equal(state.schoolBanViolationCount, 1);
  assert.equal(state.cameraLogClockMin[0], 955);
  assert.equal(state.cameraLogFineNtd[0], 2400);
});

test("7. exceeding 30 km/h inside zone outside ban window incurs NT$1,600 speed camera fine", () => {
  const state = createSchoolLaneState(306, 4);
  const penalty = stepSchoolLaneEnforcement(state, 1.0, 600, 36.0, true, false);

  assert.equal(penalty, M19_SCHOOL_SPEED_FINE_NTD);
  assert.equal(state.speedCameraViolationCount, 1);
  assert.equal(state.schoolBanViolationCount, 0);
  assert.equal(state.totalPenaltyNtd, 1600);
});

test("8. speeding inside zone during active ban stacks both NT$2,400 and NT$1,600 fines", () => {
  const state = createSchoolLaneState(307, 4);
  const penalty = stepSchoolLaneEnforcement(state, 1.0, 455, 42.0, true, false);

  assert.equal(penalty, M19_SCHOOL_BAN_FINE_NTD + M19_SCHOOL_SPEED_FINE_NTD);
  assert.equal(state.schoolBanViolationCount, 1);
  assert.equal(state.speedCameraViolationCount, 1);
  assert.equal(state.totalPenaltyNtd, 4000);
});

test("9. on-foot hand-truck mode is strictly exempt from motor ban with zero false positives", () => {
  const state = createSchoolLaneState(308, 4);
  for (let i = 0; i < 60; i += 1) {
    const penalty = stepSchoolLaneEnforcement(state, 1.0, 445 + i * 0.5, 4.5, true, true);
    assert.equal(penalty, 0);
  }

  assert.equal(state.schoolBanViolationCount, 0);
  assert.equal(state.schoolBanFalsePositiveCount, 0);
  assert.equal(state.speedCameraViolationCount, 0);
  assert.equal(state.onFootHandtruckActive, 1);
});

test("10. parking in outer pickup buffer zone outside ban lane incurs zero fines during active window", () => {
  const state = createSchoolLaneState(309, 4);
  const penalty = stepSchoolLaneEnforcement(state, 1.0, 460, 0.0, false, false);

  assert.equal(penalty, 0);
  assert.equal(state.inBufferZone, 1);
  assert.equal(state.banActive, 1);
  assert.equal(state.schoolBanViolationCount, 0);
});

test("11. compliant motor transit at or below 30 km/h outside ban window incurs zero fines", () => {
  const state = createSchoolLaneState(310, 4);
  const penalty = stepSchoolLaneEnforcement(state, 2.0, 720, 30.0, true, false);

  assert.equal(penalty, 0);
  assert.equal(state.speedCameraViolationCount, 0);
  assert.equal(state.cleanComplianceSec, 2.0);
});

test("12. green zebra yield activates when yielding in zone and increments yield count on entry", () => {
  const state = createSchoolLaneState(311, 4);
  stepSchoolLaneEnforcement(state, 1.0, 600, 12.0, true, false);
  assert.equal(state.greenZebraYieldActive, 1);
  assert.equal(state.greenZebraYieldCount, 1);

  stepSchoolLaneEnforcement(state, 1.0, 600, 10.0, true, false);
  assert.equal(state.greenZebraYieldCount, 1);

  stepSchoolLaneEnforcement(state, 1.0, 600, 25.0, true, false);
  assert.equal(state.greenZebraYieldActive, 0);
});

test("13. completeGuardHouseHandtruckDrop clears parcel and awards NT$500 safe bonus on clean hand-truck drop", () => {
  const state = createSchoolLaneState(312, 4);
  stepSchoolLaneEnforcement(state, 1.0, 455, 4.0, true, true);
  const bonus = completeGuardHouseHandtruckDrop(state, 0, true, 455);

  assert.equal(bonus, M19_SCHOOL_SAFE_BONUS_NTD);
  assert.equal(state.deliveredParcelCount, 1);
  assert.equal(state.parcelStatus[0], M19_PARCEL_STATUS_DELIVERED);
  assert.equal(state.safeBonusEarnedNtd, 500);
});

test("14. motorized guard-house drop is blocked during active ban window", () => {
  const state = createSchoolLaneState(313, 4);
  const bonus = completeGuardHouseHandtruckDrop(state, 0, false, 455);

  assert.equal(bonus, 0);
  assert.equal(state.deliveredParcelCount, 0);
  assert.equal(state.parcelStatus[0], M19_PARCEL_STATUS_PENDING);
});

test("15. prior ban or speed violation forfeits NT$500 safe bonus on subsequent hand-truck drop", () => {
  const state = createSchoolLaneState(314, 4);
  stepSchoolLaneEnforcement(state, 1.0, 600, 35.0, true, false);
  assert.equal(state.speedCameraViolationCount, 1);

  const bonus = completeGuardHouseHandtruckDrop(state, 0, true, 605);
  assert.equal(bonus, 0);
  assert.equal(state.deliveredParcelCount, 1);
  assert.equal(state.safeBonusEarnedNtd, 0);
});

test("16. citation cooldown prevents duplicate fines within window and dtSec <= 0 is a no-op", () => {
  const state = createSchoolLaneState(315, 4);
  assert.equal(stepSchoolLaneEnforcement(state, 0, 450, 45.0, true, false), 0);
  assert.equal(stepSchoolLaneEnforcement(state, -1, 450, 45.0, true, false), 0);

  const first = stepSchoolLaneEnforcement(state, 1.0, 450, 20.0, true, false);
  const second = stepSchoolLaneEnforcement(state, 2.0, 450, 20.0, true, false);
  const third = stepSchoolLaneEnforcement(state, 3.5, 450, 20.0, true, false);

  assert.equal(first, 2400);
  assert.equal(second, 0);
  assert.equal(third, 2400);
  assert.equal(state.schoolBanViolationCount, 2);
});
