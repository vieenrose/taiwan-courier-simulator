import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  M16_GARAGE_SCHEMA_VERSION,
  M16_GARAGE_UPGRADE_CATALOG,
  M16_GARAGE_VEHICLE_CATALOG,
  MAX_GARAGE_UPGRADE_LEVEL,
  auditGarageLedgerConservation,
  computeAccountedGarageDebitsNt,
  computeActiveGarageModifiers,
  createCareerGarageState,
  creditVerifiedShiftPayout,
  debitTrafficFine,
  deserializeGarageState,
  purchaseGarageUpgrade,
  selectActiveGarageVehicle,
  serializeGarageState,
  unlockGarageVehicle,
} from '../../src/courier/m16/m16CareerGarageState';

describe('M16 CareerGarageState — Fleet Progression, NT$ Ledger Conservation & JSON Schema', () => {
  it('initializes with T0 125cc scooter unlocked at NT$0 and strict ledger conservation', () => {
    const g = createCareerGarageState(0);
    assert.equal(g.activeVehicleTier, 'T0_SCOOTER_125CC');
    assert.equal(g.unlockedTiers.has('T0_SCOOTER_125CC'), true);
    assert.equal(g.unlockedTiers.size, 1);
    assert.equal(g.balanceNt, 0);
    const audit = auditGarageLedgerConservation(g);
    assert.equal(audit.conserved, true);
    assert.equal(audit.heavyCoeRigCount, 0);
  });

  it('defines exact blueprint unlock tariffs: T0=0, T1=18,000, T2A=45,000, T2B=78,000 NT$', () => {
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T0_SCOOTER_125CC.unlockCostNt, 0);
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T1_FLATBED.unlockCostNt, 18000);
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T2A_DRYBOX.unlockCostNt, 45000);
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T2B_REEFER.unlockCostNt, 78000);
  });

  it('enforces Caopu Tunnel 125cc road ban and narrow qilou alley flags per vehicle tier', () => {
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T0_SCOOTER_125CC.allowsCaopuTunnel, false);
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T0_SCOOTER_125CC.allowsNarrowQilouAlley, true);
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T1_FLATBED.allowsCaopuTunnel, true);
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T2A_DRYBOX.allowsCaopuTunnel, true);
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T2B_REEFER.supportsDeepFreezeMinus18C, true);
  });

  it('credits verified M15 shift payouts and accumulates career XP', () => {
    const g = createCareerGarageState(1000);
    const r1 = creditVerifiedShiftPayout(g, 'SHIFT-M15-001', 4240, 860);
    assert.equal(r1.ok, true);
    assert.equal(g.balanceNt, 5240);
    assert.equal(g.totalCreditsNt, 4240);
    assert.equal(g.careerXp, 860);
    assert.equal(auditGarageLedgerConservation(g).conserved, true);
  });

  it('rejects duplicate shiftId replay attacks to prevent double-crediting payouts', () => {
    const g = createCareerGarageState(0);
    assert.equal(creditVerifiedShiftPayout(g, 'SHIFT-DUP-9', 5000).ok, true);
    const dup = creditVerifiedShiftPayout(g, '  SHIFT-DUP-9  ', 5000);
    assert.equal(dup.ok, false);
    assert.equal(dup.error, 'DUPLICATE_SHIFT_ID');
    assert.equal(g.balanceNt, 5000);
  });

  it('rejects non-positive, fractional, empty-ID, or NaN shift payout amounts', () => {
    const g = createCareerGarageState(500);
    assert.equal(creditVerifiedShiftPayout(g, '', 1000).error, 'INVALID_AMOUNT_NT');
    assert.equal(creditVerifiedShiftPayout(g, 'S1', 0).error, 'INVALID_AMOUNT_NT');
    assert.equal(creditVerifiedShiftPayout(g, 'S2', -400).error, 'INVALID_AMOUNT_NT');
    assert.equal(creditVerifiedShiftPayout(g, 'S3', 123.45).error, 'INVALID_AMOUNT_NT');
    assert.equal(creditVerifiedShiftPayout(g, 'S4', Number.NaN).error, 'INVALID_AMOUNT_NT');
    assert.equal(g.balanceNt, 500);
  });

  it('rejects vehicle unlock when balanceNt is below unlockCostNt without mutating ledger', () => {
    const g = createCareerGarageState(17999);
    const res = unlockGarageVehicle(g, 'T1_FLATBED');
    assert.equal(res.ok, false);
    assert.equal(res.error, 'INSUFFICIENT_FUNDS_NT');
    assert.equal(g.balanceNt, 17999);
    assert.equal(g.unlockedTiers.has('T1_FLATBED'), false);
  });

  it('unlocks T1, T2A, and T2B sequentially and rejects duplicate unlock attempts', () => {
    const g = createCareerGarageState(150000);
    assert.equal(unlockGarageVehicle(g, 'T1_FLATBED').ok, true);
    assert.equal(unlockGarageVehicle(g, 'T2A_DRYBOX').ok, true);
    assert.equal(unlockGarageVehicle(g, 'T2B_REEFER').ok, true);
    assert.equal(unlockGarageVehicle(g, 'T1_FLATBED').error, 'ALREADY_UNLOCKED');

    assert.equal(g.totalDebitsNt, 18000 + 45000 + 78000);
    assert.equal(g.balanceNt, 150000 - 141000);
    assert.equal(auditGarageLedgerConservation(g).conserved, true);
  });

  it('blocks selecting an unpurchased vehicle tier and permits swapping once unlocked', () => {
    const g = createCareerGarageState(50000);
    assert.equal(selectActiveGarageVehicle(g, 'T2A_DRYBOX').error, 'VEHICLE_LOCKED');
    assert.equal(g.activeVehicleTier, 'T0_SCOOTER_125CC');

    unlockGarageVehicle(g, 'T2A_DRYBOX');
    const swapped = selectActiveGarageVehicle(g, 'T2A_DRYBOX');
    assert.equal(swapped.ok, true);
    assert.equal(g.activeVehicleTier, 'T2A_DRYBOX');
  });

  it('purchases all 3 upgrade tracks up to level 3 and rejects level 4 beyond cap', () => {
    const g = createCareerGarageState(80000);
    for (let lv = 1; lv <= MAX_GARAGE_UPGRADE_LEVEL; lv += 1) {
      assert.equal(purchaseGarageUpgrade(g, 'WET_GRIP_TIRES').ok, true);
      assert.equal(purchaseGarageUpgrade(g, 'TYPHOON_RAIN_GEAR').ok, true);
      assert.equal(purchaseGarageUpgrade(g, 'INSULATED_TOPBOX_LINER').ok, true);
    }
    assert.equal(purchaseGarageUpgrade(g, 'WET_GRIP_TIRES').error, 'MAX_UPGRADE_LEVEL_REACHED');

    const expectedCost =
      (3200 + 6800 + 11500) +
      (2400 + 5200 + 8800) +
      (2800 + 6000 + 9600);
    assert.equal(computeAccountedGarageDebitsNt(g), expectedCost);
    assert.equal(g.balanceNt, 80000 - expectedCost);
    assert.equal(auditGarageLedgerConservation(g).conserved, true);
  });

  it('rejects upgrade purchase when funds are insufficient for the next tier cost', () => {
    const g = createCareerGarageState(2000);
    const res = purchaseGarageUpgrade(g, 'WET_GRIP_TIRES');
    assert.equal(res.ok, false);
    assert.equal(res.error, 'INSUFFICIENT_FUNDS_NT');
    assert.equal(g.upgradeLevels.WET_GRIP_TIRES, 0);
  });

  it('computes accurate physical gameplay modifiers from active vehicle and upgrade levels', () => {
    const g = createCareerGarageState(95000);
    purchaseGarageUpgrade(g, 'WET_GRIP_TIRES');
    purchaseGarageUpgrade(g, 'WET_GRIP_TIRES');
    purchaseGarageUpgrade(g, 'TYPHOON_RAIN_GEAR');
    purchaseGarageUpgrade(g, 'INSULATED_TOPBOX_LINER');

    const scMod = computeActiveGarageModifiers(g);
    assert.equal(scMod.crosswindClass, 'SCOOTER_125CC');
    assert.equal(scMod.wetTireGripBonusMu, 0.06);
    assert.equal(scMod.visorAntiFogBonus01, 0.25);
    assert.equal(scMod.topBoxHeatLeakMultiplier, 0.84);
    assert.equal(scMod.allowsCaopuTunnel, false);

    unlockGarageVehicle(g, 'T2B_REEFER');
    selectActiveGarageVehicle(g, 'T2B_REEFER');
    const t2bMod = computeActiveGarageModifiers(g);
    assert.equal(t2bMod.crosswindClass, 'TRUCK_T2B_REEFER');
    assert.equal(t2bMod.allowsCaopuTunnel, true);
    assert.equal(t2bMod.maxPayloadKg, 1380.0);
  });

  it('debits statutory traffic fines cleanly without driving balance negative and preserves conservation', () => {
    const g = createCareerGarageState(1000);
    creditVerifiedShiftPayout(g, 'SHIFT-FINE-1', 2000);
    assert.equal(debitTrafficFine(g, 1800).ok, true);
    assert.equal(g.balanceNt, 1200);
    assert.equal(g.finesDebitedNt, 1800);

    // Fine larger than remaining balance clamps at remaining balance without negative underflow
    assert.equal(debitTrafficFine(g, 1800).ok, true);
    assert.equal(g.balanceNt, 0);
    assert.equal(g.finesDebitedNt, 3000);
    assert.equal(auditGarageLedgerConservation(g).conserved, true);
  });

  it('round-trips serializeGarageState and deserializeGarageState deterministically with identical fields', () => {
    const g = createCareerGarageState(5000);
    creditVerifiedShiftPayout(g, 'SHIFT-B', 50000, 900);
    creditVerifiedShiftPayout(g, 'SHIFT-A', 40000, 750);
    unlockGarageVehicle(g, 'T1_FLATBED');
    unlockGarageVehicle(g, 'T2A_DRYBOX');
    selectActiveGarageVehicle(g, 'T2A_DRYBOX');
    purchaseGarageUpgrade(g, 'INSULATED_TOPBOX_LINER');
    debitTrafficFine(g, 600);

    const json1 = serializeGarageState(g);
    const restored = deserializeGarageState(json1);
    assert.equal(restored.ok, true);
    assert.notEqual(restored.state, null);
    if (restored.state !== null) {
      const json2 = serializeGarageState(restored.state);
      assert.equal(json1, json2);
      assert.equal(restored.state.balanceNt, g.balanceNt);
      assert.equal(restored.state.careerXp, 1650);
      assert.equal(restored.state.activeVehicleTier, 'T2A_DRYBOX');
    }
  });

  it('rejects malformed JSON strings and non-object JSON primitives during deserialization', () => {
    assert.equal(deserializeGarageState('{broken json').error, 'MALFORMED_JSON');
    assert.equal(deserializeGarageState('[]').error, 'MALFORMED_JSON');
    assert.equal(deserializeGarageState('"hello"').error, 'MALFORMED_JSON');
  });

  it('rejects unsupported schema versions during deserialization', () => {
    const g = createCareerGarageState(0);
    const obj = JSON.parse(serializeGarageState(g)) as Record<string, unknown>;
    obj['schemaVersion'] = 'm15.legacy.v0';
    assert.equal(deserializeGarageState(JSON.stringify(obj)).error, 'UNSUPPORTED_SCHEMA_VERSION');
  });

  it('rejects tampered ledger balances that violate start + credits - debits === balanceNt', () => {
    const g = createCareerGarageState(10000);
    const obj = JSON.parse(serializeGarageState(g)) as Record<string, unknown>;
    obj['balanceNt'] = 999999;
    const res = deserializeGarageState(JSON.stringify(obj));
    assert.equal(res.ok, false);
    assert.equal(res.error, 'LEDGER_CONSERVATION_MISMATCH');
  });

  it('rejects payloads missing starter T0_SCOOTER_125CC or pointing activeVehicleTier to a locked vehicle', () => {
    const g = createCareerGarageState(50000);
    const base = JSON.parse(serializeGarageState(g)) as Record<string, unknown>;

    const noStarter = { ...base, unlockedTiers: [] };
    assert.equal(deserializeGarageState(JSON.stringify(noStarter)).error, 'STARTER_SCOOTER_MISSING');

    const lockedActive = { ...base, activeVehicleTier: 'T2B_REEFER' };
    assert.equal(
      deserializeGarageState(JSON.stringify(lockedActive)).error,
      'ACTIVE_VEHICLE_NOT_UNLOCKED',
    );
  });

  it('rejects out-of-range upgrade levels (> 3) and invalid vehicle tier tokens in JSON', () => {
    const g = createCareerGarageState(50000);
    const base = JSON.parse(serializeGarageState(g)) as Record<string, unknown>;

    const badUpg = {
      ...base,
      upgradeLevels: { WET_GRIP_TIRES: 9, TYPHOON_RAIN_GEAR: 0, INSULATED_TOPBOX_LINER: 0 },
    };
    assert.equal(deserializeGarageState(JSON.stringify(badUpg)).error, 'INVALID_UPGRADE_LEVEL');

    const badVeh = { ...base, activeVehicleTier: 'SEMI_18_WHEELER' };
    assert.equal(deserializeGarageState(JSON.stringify(badVeh)).error, 'INVALID_VEHICLE_TIER');
  });

  it('exposes frozen catalog titles using strictly parody brands and valid upgrade cost tables', () => {
    assert.equal(M16_GARAGE_SCHEMA_VERSION, 'm16.career-garage.v1');
    assert.equal(M16_GARAGE_UPGRADE_CATALOG.WET_GRIP_TIRES.levelCostsNt.length, 4);
    assert.equal(M16_GARAGE_VEHICLE_CATALOG.T2B_REEFER.operatorBrand, '山貓宅急送');
  });
});
