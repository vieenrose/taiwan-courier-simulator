// FILE: tests/m17/m17ScooterMaintenanceEconomy.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  ACCOUNT_BALANCE_NTD,
  ACCOUNT_FINE_SPEND_NTD,
  ACCOUNT_FUEL_SPEND_NTD,
  ACCOUNT_INCOME_NTD,
  ACCOUNT_MAINT_SPEND_NTD,
  ACCOUNT_UPGRADE_SPEND_NTD,
  COMPONENT_BRAKE_PADS,
  COMPONENT_CVT_BELT,
  COMPONENT_LABELS_ZH_TW,
  COMPONENT_REAR_TIRE,
  COMPONENT_THERMAL_LINER,
  DUAL_ZONE_LINER_UPGRADE_COST_NTD,
  ILLEGAL_TREAD_FINE_NTD,
  LEDGER_TX_INCOME,
  LEGAL_MIN_REAR_TREAD_MM,
  LINER_TIER_DUAL_ZONE_PRO,
  MAINTENANCE_ALERT_BRAKE_WORN,
  MAINTENANCE_ALERT_CVT_WORN,
  MAINTENANCE_ALERT_LOW_FUEL,
  MAINTENANCE_ALERT_NONE,
  MAINTENANCE_ALERT_OUT_OF_FUEL,
  MAINTENANCE_ALERT_TIRE_ILLEGAL,
  MAINTENANCE_ALERT_TIRE_WARNING,
  METRIC_BRAKE_PAD_MM,
  METRIC_CVT_HEALTH,
  METRIC_FUEL_LITERS,
  METRIC_LINER_INTEGRITY,
  METRIC_ODOMETER_KM,
  METRIC_REAR_TREAD_MM,
  METRIC_THERMAL_RETENTION,
  METRIC_WET_GRIP_FACTOR,
  M17ScooterMaintenanceEconomy,
  NEW_REAR_TREAD_MM,
  SERVICE_COST_NTD,
  T0_FUEL_TANK_LITERS,
  stepMaintenance,
} from "../../src/courier/m17/m17ScooterMaintenanceEconomy.ts";

test("01. initial state defaults satisfy legal tread, full tank, and NT$ conservation", () => {
  const econ = new M17ScooterMaintenanceEconomy({ initialBalanceNtd: 15000 });
  assert.equal(econ.getBalanceNtd(), 15000);
  assert.equal(econ.isBalanceConserved(), true);
  assert.equal(econ.isRearTireLegal(), true);
  assert.equal(econ.state.metrics[METRIC_REAR_TREAD_MM], NEW_REAR_TREAD_MM);
  assert.equal(econ.state.metrics[METRIC_FUEL_LITERS], T0_FUEL_TANK_LITERS);
  assert.equal(econ.state.alertMask, MAINTENANCE_ALERT_NONE);
  assert.equal(econ.getPrimaryAlertMessageZhTw(), "125cc 車況良好，可正常出車");
});

test("02. stepMaintenance accumulates odometer and scales 92 unleaded fuel burn by load", () => {
  const light = new M17ScooterMaintenanceEconomy();
  const heavy = new M17ScooterMaintenanceEconomy();

  for (let i = 0; i < 120; i += 1) {
    light.stepMaintenance(10, 14, 5, 0);
    heavy.stepMaintenance(10, 14, 60, 0);
  }

  assert.ok(Math.abs(light.state.metrics[METRIC_ODOMETER_KM] - 16.8) < 1e-6);
  assert.ok(Math.abs(heavy.state.metrics[METRIC_ODOMETER_KM] - 16.8) < 1e-6);
  assert.ok(heavy.state.metrics[METRIC_FUEL_LITERS] < light.state.metrics[METRIC_FUEL_LITERS]);
});

test("03. rear tire tread wear crosses 1.6 mm warning and 0.8 mm legal limit with wet-grip drop", () => {
  const econ = new M17ScooterMaintenanceEconomy({ initialRearTreadMm: 1.65 });
  const gripBefore = econ.state.metrics[METRIC_WET_GRIP_FACTOR];

  for (let i = 0; i < 80; i += 1) {
    econ.stepMaintenance(60, 18, 55, 0.9);
    if (econ.state.metrics[METRIC_FUEL_LITERS] < 1.5) {
      econ.refuel92Unleaded();
    }
  }
  assert.ok(econ.state.metrics[METRIC_REAR_TREAD_MM] < 1.6);
  assert.notEqual(econ.state.alertMask & MAINTENANCE_ALERT_TIRE_WARNING, 0);

  for (let i = 0; i < 1200; i += 1) {
    econ.stepMaintenance(60, 18, 60, 1.0);
    if (econ.state.metrics[METRIC_FUEL_LITERS] < 1.5) {
      econ.creditDeliveryIncome(500);
      econ.refuel92Unleaded();
    }
    if (!econ.isRearTireLegal()) {
      break;
    }
  }

  assert.ok(econ.state.metrics[METRIC_REAR_TREAD_MM] < LEGAL_MIN_REAR_TREAD_MM);
  assert.equal(econ.isRearTireLegal(), false);
  assert.notEqual(econ.state.alertMask & MAINTENANCE_ALERT_TIRE_ILLEGAL, 0);
  assert.ok(econ.state.metrics[METRIC_WET_GRIP_FACTOR] < gripBefore);
});

test("04. CVT drive belt and brake pads wear faster under heavy load and wet roads", () => {
  const dryLight = new M17ScooterMaintenanceEconomy();
  const wetHeavy = new M17ScooterMaintenanceEconomy();

  for (let i = 0; i < 60; i += 1) {
    dryLight.stepMaintenance(30, 15, 5, 0.0);
    wetHeavy.stepMaintenance(30, 15, 60, 1.0);
  }

  assert.ok(wetHeavy.state.metrics[METRIC_CVT_HEALTH] < dryLight.state.metrics[METRIC_CVT_HEALTH]);
  assert.ok(wetHeavy.state.metrics[METRIC_BRAKE_PAD_MM] < dryLight.state.metrics[METRIC_BRAKE_PAD_MM]);
});

test("05. dual-zone thermal box liner upgrade improves retention and deducts exact NT$", () => {
  const econ = new M17ScooterMaintenanceEconomy({
    initialBalanceNtd: 5000,
    initialLinerIntegrity: 0.6,
  });
  const beforeRetention = econ.state.metrics[METRIC_THERMAL_RETENTION];

  assert.equal(econ.upgradeDualZoneLiner(), true);
  assert.equal(econ.state.linerTier, LINER_TIER_DUAL_ZONE_PRO);
  assert.equal(econ.state.metrics[METRIC_LINER_INTEGRITY], 1.0);
  assert.ok(econ.state.metrics[METRIC_THERMAL_RETENTION] > beforeRetention);
  assert.equal(econ.getBalanceNtd(), 5000 - DUAL_ZONE_LINER_UPGRADE_COST_NTD);
  assert.equal(econ.state.accounts[ACCOUNT_UPGRADE_SPEND_NTD], DUAL_ZONE_LINER_UPGRADE_COST_NTD);
  assert.equal(econ.upgradeDualZoneLiner(), false);
  assert.equal(econ.isBalanceConserved(), true);
});

test("06. 92 unleaded refueling calculates exact NT$ cost and caps at tank capacity", () => {
  const econ = new M17ScooterMaintenanceEconomy({
    initialBalanceNtd: 2000,
    initialFuelLiters: 2.0,
    fuelPrice92NtdPerLiter: 30.0,
  });

  const paid = econ.refuel92Unleaded();
  assert.equal(paid, 120);
  assert.equal(econ.state.metrics[METRIC_FUEL_LITERS], T0_FUEL_TANK_LITERS);
  assert.equal(econ.state.accounts[ACCOUNT_FUEL_SPEND_NTD], 120);
  assert.equal(econ.getBalanceNtd(), 1880);
  assert.equal(econ.refuel92Unleaded(), 0);
  assert.equal(econ.isBalanceConserved(), true);
});

test("07. serviceComponent restores worn parts and rejects insufficient garage balance", () => {
  const econ = new M17ScooterMaintenanceEconomy({
    initialBalanceNtd: 2000,
    initialCvtHealth: 0.15,
    initialBrakePadMm: 1.0,
    initialRearTreadMm: 0.6,
    initialLinerIntegrity: 0.2,
  });

  assert.notEqual(econ.state.alertMask & MAINTENANCE_ALERT_CVT_WORN, 0);
  assert.notEqual(econ.state.alertMask & MAINTENANCE_ALERT_BRAKE_WORN, 0);

  assert.equal(econ.serviceComponent(COMPONENT_CVT_BELT), true);
  assert.equal(econ.state.metrics[METRIC_CVT_HEALTH], 1.0);
  assert.equal(econ.getBalanceNtd(), 2000 - SERVICE_COST_NTD[COMPONENT_CVT_BELT]);

  assert.equal(econ.serviceComponent(COMPONENT_BRAKE_PADS), false);
  assert.equal(econ.serviceComponent(COMPONENT_REAR_TIRE), false);
  assert.equal(econ.serviceComponent(COMPONENT_THERMAL_LINER), false);
  assert.equal(econ.state.metrics[METRIC_BRAKE_PAD_MM], 1.0);
  assert.equal(econ.isBalanceConserved(), true);
});

test("08. M16 garage NT$ balance conservation holds across mixed income, fuel, service, upgrade, and fines", () => {
  const econ = new M17ScooterMaintenanceEconomy({
    initialBalanceNtd: 10000,
    initialRearTreadMm: 0.7,
    initialFuelLiters: 3.0,
  });

  assert.equal(econ.creditDeliveryIncome(2400), true);
  const finePaid = econ.assessTireSafetyFine();
  assert.equal(finePaid, ILLEGAL_TREAD_FINE_NTD);
  assert.equal(econ.serviceComponent(COMPONENT_REAR_TIRE), true);
  assert.equal(econ.upgradeDualZoneLiner(), true);
  const fuelPaid = econ.refuel92Unleaded(2.0);
  assert.ok(fuelPaid > 0);

  assert.equal(econ.state.accounts[ACCOUNT_INCOME_NTD], 2400);
  assert.equal(econ.state.accounts[ACCOUNT_FINE_SPEND_NTD], ILLEGAL_TREAD_FINE_NTD);
  assert.equal(econ.state.accounts[ACCOUNT_MAINT_SPEND_NTD], SERVICE_COST_NTD[COMPONENT_REAR_TIRE]);
  assert.equal(econ.state.accounts[ACCOUNT_UPGRADE_SPEND_NTD], DUAL_ZONE_LINER_UPGRADE_COST_NTD);
  assert.equal(econ.state.txCodes[0], LEDGER_TX_INCOME);
  assert.equal(econ.state.txTotalCount, 5);
  assert.equal(econ.isBalanceConserved(), true);
  assert.equal(
    econ.state.accounts[ACCOUNT_BALANCE_NTD],
    10000 +
      2400 -
      finePaid -
      SERVICE_COST_NTD[COMPONENT_REAR_TIRE] -
      DUAL_ZONE_LINER_UPGRADE_COST_NTD -
      fuelPaid
  );
});

test("09. out-of-fuel cutoff clamps fuel at zero and sets low/out-of-fuel alert bits", () => {
  const econ = new M17ScooterMaintenanceEconomy({ initialFuelLiters: 0.05 });
  const mask = econ.stepMaintenance(600, 20, 40, 0.5);

  assert.equal(econ.state.metrics[METRIC_FUEL_LITERS], 0);
  assert.notEqual(mask & MAINTENANCE_ALERT_OUT_OF_FUEL, 0);
  assert.notEqual(mask & MAINTENANCE_ALERT_LOW_FUEL, 0);

  const odoAtEmpty = econ.state.metrics[METRIC_ODOMETER_KM];
  econ.stepMaintenance(60, 20, 40, 0.5);
  assert.equal(econ.state.metrics[METRIC_ODOMETER_KM], odoAtEmpty);
});

test("10. NaN, Infinity, and negative inputs are safely guarded without corrupting state", () => {
  const econ = new M17ScooterMaintenanceEconomy({ initialBalanceNtd: 3000 });
  econ.stepMaintenance(Number.NaN, Number.POSITIVE_INFINITY, -50, Number.NaN);
  econ.stepMaintenance(-10, -5, Number.POSITIVE_INFINITY, -2);
  assert.equal(econ.creditDeliveryIncome(Number.NaN), false);
  assert.equal(econ.creditDeliveryIncome(-500), false);
  assert.equal(econ.refuel92Unleaded(Number.NaN), 0);

  for (let i = 0; i < econ.state.metrics.length; i += 1) {
    assert.equal(Number.isFinite(econ.state.metrics[i]), true);
  }
  assert.equal(econ.getBalanceNtd(), 3000);
  assert.equal(econ.isBalanceConserved(), true);
});

test("11. deterministic replay produces bit-identical telemetry across independent instances", () => {
  const a = new M17ScooterMaintenanceEconomy({ initialBalanceNtd: 8800 });
  const b = new M17ScooterMaintenanceEconomy({ initialBalanceNtd: 8800 });

  for (let i = 0; i < 200; i += 1) {
    const speed = 8 + (i % 15);
    const load = (i * 7) % 60;
    const wet = (i % 5) * 0.25;
    const maskA = stepMaintenance(a.state, 1.0, speed, load, wet);
    const maskB = stepMaintenance(b.state, 1.0, speed, load, wet);
    assert.equal(maskA, maskB);
  }

  for (let i = 0; i < a.state.metrics.length; i += 1) {
    assert.equal(a.state.metrics[i], b.state.metrics[i]);
  }
  assert.equal(a.getBalanceNtd(), b.getBalanceNtd());
});

test("12. Traditional Chinese component labels are present and 10,000 hot ticks remain monotonic and finite", () => {
  assert.equal(COMPONENT_LABELS_ZH_TW.length, 4);
  for (let i = 0; i < COMPONENT_LABELS_ZH_TW.length; i += 1) {
    assert.ok(COMPONENT_LABELS_ZH_TW[i].length > 0);
    assert.equal(COMPONENT_LABELS_ZH_TW[i].includes("\uFFFD"), false);
  }

  const econ = new M17ScooterMaintenanceEconomy({ initialBalanceNtd: 25000 });
  let prevOdo = 0;
  for (let tick = 0; tick < 10000; tick += 1) {
    stepMaintenance(econ.state, 0.25, 12.5, 28, 0.35);
    const odo = econ.state.metrics[METRIC_ODOMETER_KM];
    assert.ok(odo >= prevOdo);
    prevOdo = odo;
    if (econ.state.metrics[METRIC_FUEL_LITERS] < 0.5) {
      econ.refuel92Unleaded();
    }
  }
  assert.ok(prevOdo > 30);
  assert.equal(econ.isBalanceConserved(), true);
});
