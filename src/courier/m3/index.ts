export * from './eastTaiwanDepots.ts';
export * from './carrierContractsAndReputation.ts';
export * from './fleetOwnershipAndMaintenance.ts';
export * from './deliveryExceptionWorkflow.ts';
export * from './weatherAndSurgeDirector.ts';
export * from './careerLedgerAndProgression.ts';

import {
  ALL_SAFE_PARODY_BRAND_IDS,
  depotSupportsTier,
  getDepotById,
  resolveCorridorRoute,
  type EastTaiwanDepotId,
  type FleetVehicleTier,
  type ResolvedCorridorRoute,
  type SafeParodyBrandId,
} from './eastTaiwanDepots.ts';
import {
  applyContractReputationDelta,
  createInitialCarrierReputationMap,
  M3_PARODY_BRAND_META,
  type CarrierReputationRecord,
  type ContractKind,
} from './carrierContractsAndReputation.ts';
import {
  applyRepair,
  CAREER_FLEET_CATALOG,
  CAREER_SANDBOX_FREE_SWITCH_DEFAULT,
  canUnlockVehicleTier,
  computeCombinedUpgradeModifiers,
  createOwnedVehicleRecord,
  createStarterScooterRecord,
  evaluatePreTripCheck,
  getEffectiveVehicleCapacity,
  installUpgrade,
  tickVehicleWear,
  type OwnedVehicleRecord,
  type VehicleOwnershipMode,
  type VehicleUpgradeId,
} from './fleetOwnershipAndMaintenance.ts';
import {
  attemptReversePickup,
  createCargoHoldState,
  createInitialCodPouchState,
  isPayoutBlockedByCod,
  reconcileCodAtDepot,
  recordCodCollection,
  releaseDeliveredCargo,
  resolveAbsentRecipient,
  type AbsentResolutionAction,
  type CargoHoldState,
  type CodPouchState,
  type RedeliveryWaveTicket,
  type ReversePickupTicket,
  type StopServiceType,
} from './deliveryExceptionWorkflow.ts';
import {
  rollShiftWeatherAndSurge,
  type ShiftWeatherAndSurgeProfile,
} from './weatherAndSurgeDirector.ts';
import {
  advanceCareerCalendar,
  checkHoursOfServiceEligibility,
  createInitialCalendarState,
  formatNtdZhTw,
  issueColdChainCertification,
  releaseWithheldPayoutOnCodClear,
  resolveDriverRankFromXp,
  settleCareerShiftLedger,
  type CareerCalendarState,
  type DriverRank,
  type ShiftLedgerEntry,
} from './careerLedgerAndProgression.ts';

export type RouteHazardKind =
  | 'CURB_PARKING_FINE'
  | 'WASHOUT_DETOUR_REROUTE'
  | 'CROSSWIND_SWAY_STRIKE'
  | 'LOCKER_BANK_OVERFLOW'
  | 'REEFER_TEMP_EXCURSION';

export interface ActiveShiftState {
  readonly shiftId: string;
  readonly originDepotId: EastTaiwanDepotId;
  readonly destinationDepotId: EastTaiwanDepotId;
  readonly carrierId: SafeParodyBrandId;
  readonly contractKind: ContractKind;
  readonly plannedStops: number;
  readonly completedStops: number;
  readonly onTimeStops: number;
  readonly unauthorizedSkipCount: number;
  readonly parcelDamageCount: number;
  readonly coldChainBreach: boolean;
  readonly depotHoldCount: number;
  readonly grossEarnedNtd: number;
  readonly promisedSlaBonusNtd: number;
  readonly breachPenaltyNtd: number;
  readonly curbViolationFineNtd: number;
  readonly drivenDistanceKm: number;
  readonly plannedShiftHours: number;
  readonly cargo: CargoHoldState;
  readonly weatherProfile: ShiftWeatherAndSurgeProfile;
  readonly resolvedRoute: ResolvedCorridorRoute | null;
  readonly redeliveryQueue: readonly RedeliveryWaveTicket[];
}

export interface CareerState {
  readonly worldSeed: number;
  readonly sandboxFreeSwitch: boolean;
  readonly currentDepotId: EastTaiwanDepotId;
  readonly driverRank: DriverRank;
  readonly totalXp: number;
  readonly coldChainCertified: boolean;
  readonly bankrollNtd: number;
  readonly codHeldPayoutNtd: number;
  readonly calendar: CareerCalendarState;
  readonly activeVehicleUid: string;
  readonly ownedVehicles: readonly OwnedVehicleRecord[];
  readonly carrierReputations: Readonly<Record<SafeParodyBrandId, CarrierReputationRecord>>;
  readonly codPouch: CodPouchState;
  readonly activeShift: ActiveShiftState | null;
  readonly ledgerHistory: readonly ShiftLedgerEntry[];
}

export type M3MissionEvent =
  | {
      readonly type: 'SHIFT_STARTED';
      readonly shiftId: string;
      readonly depotId: EastTaiwanDepotId;
      readonly destinationDepotId?: EastTaiwanDepotId;
      readonly carrierId: SafeParodyBrandId;
      readonly contractKind?: ContractKind;
      readonly plannedStops: number;
      readonly initialCargoKg: number;
      readonly initialCargoSlots: number;
      readonly plannedShiftHours?: number;
      readonly slaBonusNtd?: number;
      readonly breachPenaltyNtd?: number;
    }
  | {
      readonly type: 'STOP_HANDOFF_COMPLETED';
      readonly stopId: string;
      readonly serviceType: StopServiceType;
      readonly parcelWeightKg: number;
      readonly parcelSlots: number;
      readonly feeNtd: number;
      readonly onTime: boolean;
      readonly codAmountNtd?: number;
      readonly coldChainDriftExceeded?: boolean;
    }
  | {
      readonly type: 'RECIPIENT_ABSENT_LOGGED';
      readonly stopId: string;
      readonly action: AbsentResolutionAction;
      readonly callAttempts: number;
      readonly isGuardedStop: boolean;
      readonly hasSmsConsentToken: boolean;
      readonly parcelWeightKg: number;
      readonly parcelSlots: number;
      readonly baseFeeNtd: number;
    }
  | {
      readonly type: 'RETURN_PARCEL_PICKED_UP';
      readonly ticket: ReversePickupTicket;
    }
  | {
      readonly type: 'ROUTE_HAZARD_TRIGGERED';
      readonly hazardKind: RouteHazardKind;
      readonly fineNtd?: number;
      readonly extraDistanceKm?: number;
      readonly parcelDamaged?: boolean;
    }
  | {
      readonly type: 'VEHICLE_WEAR_TICK';
      readonly distanceKm: number;
      readonly tailLiftCycles?: number;
      readonly reeferActiveHours?: number;
      readonly curbStrikes?: number;
    }
  | {
      readonly type: 'COD_REMITTED_AT_DEPOT';
      readonly remittedAmountNtd: number;
    }
  | {
      readonly type: 'SHIFT_SETTLED';
      readonly actualShiftHours?: number;
    };

export interface CareerStepResult {
  readonly state: CareerState;
  readonly ok: boolean;
  readonly errorCode?: string;
  readonly summaryZhTw: string;
}

export interface InitialCareerOptions {
  readonly worldSeed?: number;
  readonly startingDepotId?: 'HUALIEN_MEILUN' | 'YULI_ZHONGSHAN';
  readonly startingBankrollNtd?: number;
  readonly startingXp?: number;
  readonly startingReputation?: number;
  readonly coldChainCertified?: boolean;
}

export function createInitialCareerState(
  options?: InitialCareerOptions,
): CareerState {
  const startingDepotId = options?.startingDepotId ?? 'HUALIEN_MEILUN';
  const starterScooter = createStarterScooterRecord(startingDepotId);
  const startingXp = Math.max(0, Math.trunc(options?.startingXp ?? 0));

  return {
    worldSeed: (options?.worldSeed ?? 20260303) >>> 0,
    sandboxFreeSwitch: CAREER_SANDBOX_FREE_SWITCH_DEFAULT,
    currentDepotId: startingDepotId,
    driverRank: resolveDriverRankFromXp(startingXp),
    totalXp: startingXp,
    coldChainCertified: options?.coldChainCertified ?? false,
    bankrollNtd: Math.round(options?.startingBankrollNtd ?? 6500),
    codHeldPayoutNtd: 0,
    calendar: createInitialCalendarState(),
    activeVehicleUid: starterScooter.vehicleUid,
    ownedVehicles: [starterScooter],
    carrierReputations: createInitialCarrierReputationMap(
      options?.startingReputation ?? 35,
    ),
    codPouch: createInitialCodPouchState(1000),
    activeShift: null,
    ledgerHistory: [],
  };
}

export function getActiveVehicle(state: CareerState): OwnedVehicleRecord {
  const found = state.ownedVehicles.find((v) => v.vehicleUid === state.activeVehicleUid);
  const fallback = state.ownedVehicles[0];
  if (found !== undefined) {
    return found;
  }
  if (fallback !== undefined) {
    return fallback;
  }
  return createStarterScooterRecord('HUALIEN_MEILUN');
}

function replaceVehicleInList(
  vehicles: readonly OwnedVehicleRecord[],
  updated: OwnedVehicleRecord,
): readonly OwnedVehicleRecord[] {
  return vehicles.map((v) => (v.vehicleUid === updated.vehicleUid ? updated : v));
}

export function acquireAndSelectCareerVehicle(
  state: CareerState,
  params: {
    readonly tier: FleetVehicleTier;
    readonly ownershipMode: VehicleOwnershipMode;
    readonly plateNumber: string;
    readonly vehicleUid?: string;
  },
): CareerStepResult {
  if (state.activeShift !== null) {
    return {
      state,
      ok: false,
      errorCode: 'CANNOT_SWITCH_VEHICLE_DURING_ACTIVE_SHIFT',
      summaryZhTw: '執勤班次進行中無法更換或購置車輛',
    };
  }

  const lynxRep = state.carrierReputations.lynx_home.reputation;
  const gate = canUnlockVehicleTier(params.tier, {
    driverRank: state.driverRank,
    bankrollNtd: state.bankrollNtd,
    lynxHomeReputation: lynxRep,
    coldChainCertified: state.coldChainCertified,
    sandboxFreeSwitch: state.sandboxFreeSwitch,
  });

  if (!gate.allowed) {
    const primaryReason = gate.blockReasons[0] ?? 'VEHICLE_TIER_LOCKED';
    return {
      state,
      ok: false,
      errorCode: primaryReason,
      summaryZhTw: `車型尚未解鎖（原因：${gate.blockReasons.join(', ')}）`,
    };
  }

  const spec = CAREER_FLEET_CATALOG[params.tier];
  const upfrontCostNtd =
    params.ownershipMode === 'OWNED_PAID'
      ? spec.fullPurchasePriceNtd
      : gate.requiredDepositNtd;

  if (!state.sandboxFreeSwitch && state.bankrollNtd < upfrontCostNtd) {
    return {
      state,
      ok: false,
      errorCode: 'INSUFFICIENT_FUNDS_FOR_VEHICLE_ACQUISITION',
      summaryZhTw: `資金不足以支付車款或押金（需 ${formatNtdZhTw(upfrontCostNtd)}）`,
    };
  }

  const uid =
    params.vehicleUid ??
    `VEH-${params.tier}-${state.ownedVehicles.length + 1}`;
  const newVehicle = createOwnedVehicleRecord({
    vehicleUid: uid,
    tier: params.tier,
    ownershipMode: params.ownershipMode,
    plateNumber: params.plateNumber,
    assignedDepotId: state.currentDepotId,
  });

  const nextState: CareerState = {
    ...state,
    bankrollNtd: state.sandboxFreeSwitch
      ? state.bankrollNtd
      : state.bankrollNtd - upfrontCostNtd,
    activeVehicleUid: newVehicle.vehicleUid,
    ownedVehicles: [...state.ownedVehicles, newVehicle],
  };

  return {
    state: nextState,
    ok: true,
    summaryZhTw: `已啟用${spec.displayNameZhTw}（車牌 ${params.plateNumber}，扣除 ${formatNtdZhTw(upfrontCostNtd)}）`,
  };
}

export function upgradeActiveCareerVehicle(
  state: CareerState,
  upgradeId: VehicleUpgradeId,
): CareerStepResult {
  const active = getActiveVehicle(state);
  const res = installUpgrade(active, upgradeId, state.bankrollNtd);
  if (!res.ok) {
    return {
      state,
      ok: false,
      errorCode: res.errorCode ?? 'UPGRADE_FAILED',
      summaryZhTw: '車輛改裝失敗：車型不相容、已安裝或資金不足',
    };
  }
  return {
    state: {
      ...state,
      bankrollNtd: res.remainingBankrollNtd,
      ownedVehicles: replaceVehicleInList(state.ownedVehicles, res.vehicle),
    },
    ok: true,
    summaryZhTw: `已完成車輛配件安裝，支出 ${formatNtdZhTw(res.paidNtd)}`,
  };
}

export function repairActiveCareerVehicle(state: CareerState): CareerStepResult {
  const active = getActiveVehicle(state);
  const res = applyRepair(active, state.bankrollNtd);
  if (!res.ok) {
    return {
      state,
      ok: false,
      errorCode: res.errorCode ?? 'REPAIR_FAILED',
      summaryZhTw: '資金不足以完成營業所駐場維修',
    };
  }
  return {
    state: {
      ...state,
      bankrollNtd: res.remainingBankrollNtd,
      ownedVehicles: replaceVehicleInList(state.ownedVehicles, res.vehicle),
    },
    ok: true,
    summaryZhTw: `車輛完成整備保養，支出 ${formatNtdZhTw(res.paidNtd)}`,
  };
}

export function certifyCareerColdChain(state: CareerState): CareerStepResult {
  const res = issueColdChainCertification({
    driverRank: state.driverRank,
    bankrollNtd: state.bankrollNtd,
    alreadyCertified: state.coldChainCertified,
  });
  if (!res.ok) {
    return {
      state,
      ok: false,
      errorCode: res.errorCode ?? 'COLD_CHAIN_CERT_FAILED',
      summaryZhTw: '低溫冷鏈認證申辦未通過',
    };
  }
  return {
    state: {
      ...state,
      bankrollNtd: res.bankrollNtd,
      coldChainCertified: true,
    },
    ok: true,
    summaryZhTw: '已取得花東雙溫層冷鏈作業合格證照',
  };
}

export function stepCareerEvent(
  state: CareerState,
  event: M3MissionEvent,
): CareerStepResult {
  switch (event.type) {
    case 'SHIFT_STARTED': {
      if (state.activeShift !== null) {
        return {
          state,
          ok: false,
          errorCode: 'SHIFT_ALREADY_IN_PROGRESS',
          summaryZhTw: '已有進行中的配送班次，請先完成結算',
        };
      }

      const activeVehicle = getActiveVehicle(state);
      if (!depotSupportsTier(event.depotId, activeVehicle.tier)) {
        return {
          state,
          ok: false,
          errorCode: 'DEPOT_TIER_UNSUPPORTED',
          summaryZhTw: '該營業所月台不支援目前車型靠站裝卸',
        };
      }

      const rep = state.carrierReputations[event.carrierId];
      if (rep.breachCooldownShiftsRemaining > 0) {
        return {
          state,
          ok: false,
          errorCode: 'CARRIER_BREACH_COOLDOWN_ACTIVE',
          summaryZhTw: '該合作車隊仍處於違約冷卻期，暫停派單',
        };
      }

      const plannedHours = event.plannedShiftHours ?? 3.5;
      const hosCheck = checkHoursOfServiceEligibility(state.calendar, plannedHours);
      if (!hosCheck.allowed) {
        return {
          state,
          ok: false,
          errorCode: hosCheck.errorCode ?? 'HOS_BLOCKED',
          summaryZhTw: '今日工時已達上限或體力不足，無法出班',
        };
      }

      const preTrip = evaluatePreTripCheck(activeVehicle);
      if (!preTrip.roadworthy) {
        return {
          state,
          ok: false,
          errorCode: 'VEHICLE_UNROADWORTHY',
          summaryZhTw: '車輛胎紋或煞車嚴重磨耗未達安全標準，禁止出車',
        };
      }

      const capacity = getEffectiveVehicleCapacity(activeVehicle);
      if (
        event.initialCargoKg > capacity.maxPayloadKg ||
        event.initialCargoSlots > capacity.maxCargoSlots
      ) {
        return {
          state,
          ok: false,
          errorCode: 'INITIAL_CARGO_OVER_CAPACITY',
          summaryZhTw: '出班裝載重量或格位超出目前車輛上限',
        };
      }

      const originDepot = getDepotById(event.depotId);
      const destDepotId = event.destinationDepotId ?? event.depotId;
      const weatherProfile = rollShiftWeatherAndSurge(
        state.worldSeed,
        state.calendar.dayIndex,
        originDepot.corridor,
        state.calendar.wave,
      );
      const resolvedRoute = resolveCorridorRoute(
        event.depotId,
        destDepotId,
        weatherProfile.requiresWashoutDetour,
      );

      const activeShift: ActiveShiftState = {
        shiftId: event.shiftId,
        originDepotId: event.depotId,
        destinationDepotId: destDepotId,
        carrierId: event.carrierId,
        contractKind: event.contractKind ?? 'SPOT_SUBCONTRACT',
        plannedStops: Math.max(1, Math.trunc(event.plannedStops)),
        completedStops: 0,
        onTimeStops: 0,
        unauthorizedSkipCount: 0,
        parcelDamageCount: 0,
        coldChainBreach: false,
        depotHoldCount: 0,
        grossEarnedNtd: 0,
        promisedSlaBonusNtd: Math.max(0, Math.round(event.slaBonusNtd ?? 350)),
        breachPenaltyNtd: Math.max(0, Math.round(event.breachPenaltyNtd ?? 400)),
        curbViolationFineNtd: 0,
        drivenDistanceKm: resolvedRoute?.totalDistanceKm ?? 0,
        plannedShiftHours: plannedHours,
        cargo: createCargoHoldState({
          maxPayloadKg: capacity.maxPayloadKg,
          maxCargoSlots: capacity.maxCargoSlots,
          initialWeightKg: event.initialCargoKg,
          initialUsedSlots: event.initialCargoSlots,
        }),
        weatherProfile,
        resolvedRoute,
        redeliveryQueue: [],
      };

      const brandLabel = M3_PARODY_BRAND_META[event.carrierId].labelZhTw;
      return {
        state: {
          ...state,
          currentDepotId: event.depotId,
          activeShift,
        },
        ok: true,
        summaryZhTw: `${originDepot.nameZhTw}出班（${brandLabel}｜${weatherProfile.weatherLabelZhTw}）`,
      };
    }

    case 'STOP_HANDOFF_COMPLETED': {
      const shift = state.activeShift;
      if (shift === null) {
        return {
          state,
          ok: false,
          errorCode: 'NO_ACTIVE_SHIFT',
          summaryZhTw: '目前無進行中的配送班次',
        };
      }

      let nextCodPouch = state.codPouch;
      if (event.serviceType === 'COD_CASH' || (event.codAmountNtd ?? 0) > 0) {
        const codAmount = event.codAmountNtd ?? 0;
        const codRes = recordCodCollection(state.codPouch, codAmount);
        if (!codRes.ok) {
          return {
            state,
            ok: false,
            errorCode: codRes.errorCode ?? 'INVALID_COD',
            summaryZhTw: '貨到付款代收金額無效',
          };
        }
        nextCodPouch = codRes.pouch;
      }

      const nextCargo = releaseDeliveredCargo(
        shift.cargo,
        event.parcelWeightKg,
        event.parcelSlots,
      );

      const activeVehicle = getActiveVehicle(state);
      const mods = computeCombinedUpgradeModifiers(activeVehicle);
      const driftBreach =
        event.coldChainDriftExceeded === true && mods.reeferDriftReduction01 < 0.75;

      const updatedShift: ActiveShiftState = {
        ...shift,
        completedStops: shift.completedStops + 1,
        onTimeStops: event.onTime ? shift.onTimeStops + 1 : shift.onTimeStops,
        coldChainBreach: shift.coldChainBreach || driftBreach,
        grossEarnedNtd: shift.grossEarnedNtd + Math.max(0, Math.round(event.feeNtd)),
        cargo: nextCargo,
      };

      return {
        state: {
          ...state,
          codPouch: nextCodPouch,
          activeShift: updatedShift,
        },
        ok: true,
        summaryZhTw: `完成站點 ${event.stopId} 交付（累計收入 ${formatNtdZhTw(updatedShift.grossEarnedNtd)}）`,
      };
    }

    case 'RECIPIENT_ABSENT_LOGGED': {
      const shift = state.activeShift;
      if (shift === null) {
        return {
          state,
          ok: false,
          errorCode: 'NO_ACTIVE_SHIFT',
          summaryZhTw: '目前無進行中的配送班次',
        };
      }

      const res = resolveAbsentRecipient({
        stopId: event.stopId,
        carrierId: shift.carrierId,
        action: event.action,
        callAttempts: event.callAttempts,
        isGuardedStop: event.isGuardedStop,
        hasSmsConsentToken: event.hasSmsConsentToken,
        baseDeliveryFeeNtd: event.baseFeeNtd,
        currentWave: state.calendar.wave,
      });

      if (!res.ok) {
        return {
          state,
          ok: false,
          errorCode: res.errorCode ?? 'ABSENT_RESOLUTION_REJECTED',
          summaryZhTw: res.summaryZhTw,
        };
      }

      const nextCargo = res.parcelLeavesVehicle
        ? releaseDeliveredCargo(shift.cargo, event.parcelWeightKg, event.parcelSlots)
        : shift.cargo;

      const nextQueue =
        res.redeliveryTicket !== undefined
          ? [...shift.redeliveryQueue, res.redeliveryTicket]
          : shift.redeliveryQueue;

      const updatedShift: ActiveShiftState = {
        ...shift,
        completedStops: shift.completedStops + 1,
        onTimeStops:
          res.slaCredit01 >= 1 ? shift.onTimeStops + 1 : shift.onTimeStops,
        unauthorizedSkipCount: res.unauthorizedSkipPenalty
          ? shift.unauthorizedSkipCount + 1
          : shift.unauthorizedSkipCount,
        depotHoldCount: res.depotHoldLogged
          ? shift.depotHoldCount + 1
          : shift.depotHoldCount,
        grossEarnedNtd: shift.grossEarnedNtd + res.earnedDeliveryFeeNtd,
        cargo: nextCargo,
        redeliveryQueue: nextQueue,
      };

      return {
        state: {
          ...state,
          activeShift: updatedShift,
        },
        ok: true,
        summaryZhTw: res.summaryZhTw,
      };
    }

    case 'RETURN_PARCEL_PICKED_UP': {
      const shift = state.activeShift;
      if (shift === null) {
        return {
          state,
          ok: false,
          errorCode: 'NO_ACTIVE_SHIFT',
          summaryZhTw: '目前無進行中的配送班次',
        };
      }

      const pickupRes = attemptReversePickup(shift.cargo, event.ticket);
      if (!pickupRes.ok) {
        return {
          state,
          ok: false,
          errorCode: pickupRes.reason ?? 'RETURN_PICKUP_FAILED',
          summaryZhTw: `退貨取件失敗（原因：${pickupRes.reason ?? 'UNKNOWN'}）`,
        };
      }

      const updatedShift: ActiveShiftState = {
        ...shift,
        completedStops: shift.completedStops + 1,
        onTimeStops: shift.onTimeStops + 1,
        grossEarnedNtd:
          shift.grossEarnedNtd + Math.max(0, Math.round(event.ticket.pickupFeeNtd)),
        cargo: pickupRes.cargoState,
      };

      return {
        state: {
          ...state,
          activeShift: updatedShift,
        },
        ok: true,
        summaryZhTw: `已收妥退貨取件 ${event.ticket.itemLabelZhTw}（剩餘載重 ${pickupRes.remainingWeightKg} kg）`,
      };
    }

    case 'ROUTE_HAZARD_TRIGGERED': {
      const shift = state.activeShift;
      if (shift === null) {
        return {
          state,
          ok: false,
          errorCode: 'NO_ACTIVE_SHIFT',
          summaryZhTw: '目前無進行中的配送班次',
        };
      }

      let nextVehicles = state.ownedVehicles;
      let fineAdd = 0;
      let distAdd = Math.max(0, event.extraDistanceKm ?? 0);
      const damageAdd = event.parcelDamaged === true ? 1 : 0;
      let coldBreach = shift.coldChainBreach;
      let rerouted = shift.resolvedRoute;

      if (event.hazardKind === 'CURB_PARKING_FINE') {
        fineAdd = Math.max(0, Math.round(event.fineNtd ?? 600));
      } else if (event.hazardKind === 'WASHOUT_DETOUR_REROUTE') {
        const detourRoute = resolveCorridorRoute(
          shift.originDepotId,
          shift.destinationDepotId,
          true,
        );
        if (detourRoute !== null) {
          const prevDist = shift.resolvedRoute?.totalDistanceKm ?? 0;
          distAdd = Math.max(distAdd, Math.max(0, detourRoute.totalDistanceKm - prevDist));
          rerouted = detourRoute;
        }
      } else if (event.hazardKind === 'CROSSWIND_SWAY_STRIKE') {
        const activeVehicle = getActiveVehicle(state);
        const worn = tickVehicleWear(activeVehicle, {
          distanceKm: distAdd,
          wetRatio01: shift.weatherProfile.wetRatio,
          crosswindMultiplier: shift.weatherProfile.crosswindMultiplier,
          curbStrikes: 1,
        });
        nextVehicles = replaceVehicleInList(state.ownedVehicles, worn);
      } else if (event.hazardKind === 'REEFER_TEMP_EXCURSION') {
        coldBreach = true;
      }

      const updatedShift: ActiveShiftState = {
        ...shift,
        curbViolationFineNtd: shift.curbViolationFineNtd + fineAdd,
        drivenDistanceKm:
          Math.round((shift.drivenDistanceKm + distAdd) * 10) / 10,
        parcelDamageCount: shift.parcelDamageCount + damageAdd,
        coldChainBreach: coldBreach,
        resolvedRoute: rerouted,
      };

      return {
        state: {
          ...state,
          ownedVehicles: nextVehicles,
          activeShift: updatedShift,
        },
        ok: true,
        summaryZhTw: `路線事件觸發：${event.hazardKind}`,
      };
    }

    case 'VEHICLE_WEAR_TICK': {
      const activeVehicle = getActiveVehicle(state);
      const wet = state.activeShift?.weatherProfile.wetRatio ?? 0.1;
      const wind = state.activeShift?.weatherProfile.crosswindMultiplier ?? 1.0;

      const wornVehicle = tickVehicleWear(activeVehicle, {
        distanceKm: event.distanceKm,
        wetRatio01: wet,
        crosswindMultiplier: wind,
        ...(event.tailLiftCycles !== undefined
          ? { tailLiftCycles: event.tailLiftCycles }
          : {}),
        ...(event.reeferActiveHours !== undefined
          ? { reeferActiveHours: event.reeferActiveHours }
          : {}),
        ...(event.curbStrikes !== undefined ? { curbStrikes: event.curbStrikes } : {}),
      });

      const nextShift =
        state.activeShift !== null
          ? {
              ...state.activeShift,
              drivenDistanceKm:
                Math.round(
                  (state.activeShift.drivenDistanceKm + Math.max(0, event.distanceKm)) * 10,
                ) / 10,
            }
          : null;

      return {
        state: {
          ...state,
          ownedVehicles: replaceVehicleInList(state.ownedVehicles, wornVehicle),
          activeShift: nextShift,
        },
        ok: true,
        summaryZhTw: `里程累計至 ${wornVehicle.odometerKm} km（胎況 ${Math.round(wornVehicle.tireHealth01 * 100)}%）`,
      };
    }

    case 'COD_REMITTED_AT_DEPOT': {
      const rec = reconcileCodAtDepot(state.codPouch, event.remittedAmountNtd);
      if (!rec.ok) {
        return {
          state,
          ok: false,
          errorCode: rec.errorCode ?? 'COD_REMIT_INVALID',
          summaryZhTw: '代收貨款繳回金額異常',
        };
      }

      const release = releaseWithheldPayoutOnCodClear({
        bankrollNtd: state.bankrollNtd,
        codHeldPayoutNtd: state.codHeldPayoutNtd,
        codStillBlocked: rec.payoutBlocked,
      });

      return {
        state: {
          ...state,
          codPouch: rec.pouch,
          bankrollNtd: release.bankrollNtd,
          codHeldPayoutNtd: release.codHeldPayoutNtd,
        },
        ok: true,
        summaryZhTw: rec.payoutBlocked
          ? `已繳回代收款 ${formatNtdZhTw(rec.remittedAmountNtd)}，尚有差額未結清，派單薪資持續凍結`
          : `代收貨款全數結清（繳回 ${formatNtdZhTw(rec.remittedAmountNtd)}，解凍薪資 ${formatNtdZhTw(release.releasedNtd)}）`,
      };
    }

    case 'SHIFT_SETTLED': {
      const shift = state.activeShift;
      if (shift === null) {
        return {
          state,
          ok: false,
          errorCode: 'NO_ACTIVE_SHIFT',
          summaryZhTw: '無可結算之執勤班次',
        };
      }

      const completedAllStops = shift.completedStops >= shift.plannedStops;
      const denom = Math.max(1, shift.plannedStops);
      const onTimeRatio01 = Math.min(1, shift.onTimeStops / denom);

      const nextReputations = {} as Record<SafeParodyBrandId, CarrierReputationRecord>;
      for (const brandId of ALL_SAFE_PARODY_BRAND_IDS) {
        const currentRec = state.carrierReputations[brandId];
        if (brandId === shift.carrierId) {
          nextReputations[brandId] = applyContractReputationDelta(currentRec, {
            onTimeRatio01,
            unauthorizedSkipCount: shift.unauthorizedSkipCount,
            coldChainBreach: shift.coldChainBreach,
            parcelDamageCount: shift.parcelDamageCount,
            completedAllStops,
          });
        } else {
          nextReputations[brandId] = applyContractReputationDelta(currentRec, {
            onTimeRatio01: 1,
            unauthorizedSkipCount: 0,
            coldChainBreach: false,
            parcelDamageCount: 0,
            completedAllStops: true,
            tickCooldownOnly: true,
          });
        }
      }

      const activeVehicle = getActiveVehicle(state);
      const tierSpec = CAREER_FLEET_CATALOG[activeVehicle.tier];
      const leaseOrFinanceDeductionNtd =
        activeVehicle.ownershipMode === 'DAILY_LEASE'
          ? tierSpec.dailyLeaseFeeNtd
          : activeVehicle.ownershipMode === 'OWNED_FINANCED'
            ? tierSpec.financedShiftInstallmentNtd
            : 0;

      const fuelDeductionNtd = Math.round(
        shift.drivenDistanceKm * tierSpec.fuelCostPerKmNtd,
      );
      const maintenanceReserveNtd = Math.round(shift.drivenDistanceKm * 1.2);
      const severeBreach =
        shift.coldChainBreach ||
        shift.unauthorizedSkipCount > 0 ||
        !completedAllStops ||
        onTimeRatio01 < 0.7;

      const slaBonusNtd =
        !severeBreach && onTimeRatio01 >= 0.9 ? shift.promisedSlaBonusNtd : 0;
      const breachPenaltyDeductionNtd = severeBreach ? shift.breachPenaltyNtd : 0;

      const codBlocked = isPayoutBlockedByCod(state.codPouch);
      const nextCodPouch: CodPouchState = codBlocked
        ? {
            ...state.codPouch,
            unremittedShiftCount: state.codPouch.unremittedShiftCount + 1,
          }
        : state.codPouch;

      const xpEarned =
        shift.completedStops * 28 +
        (slaBonusNtd > 0 ? 65 : 0) +
        (shift.weatherProfile.surgeEvent !== 'NONE_ROUTINE' ? 40 : 0);

      const settlement = settleCareerShiftLedger({
        currentBankrollNtd: state.bankrollNtd,
        currentCodHeldPayoutNtd: state.codHeldPayoutNtd,
        currentXp: state.totalXp,
        input: {
          shiftId: shift.shiftId,
          dayIndex: state.calendar.dayIndex,
          wave: state.calendar.wave,
          carrierId: shift.carrierId,
          grossStopPayoutNtd: shift.grossEarnedNtd,
          slaBonusNtd,
          surgeMultiplier: shift.weatherProfile.payoutMultiplier,
          leaseOrFinanceDeductionNtd,
          fuelDeductionNtd,
          maintenanceReserveNtd,
          curbViolationDeductionNtd: shift.curbViolationFineNtd,
          breachPenaltyDeductionNtd,
          codPayoutBlocked: codBlocked,
          xpEarned,
        },
      });

      const mods = computeCombinedUpgradeModifiers(activeVehicle);
      const actualHours = event.actualShiftHours ?? shift.plannedShiftHours;
      const staminaDrain = actualHours * 0.085 * (1 - mods.heavyParcelStaminaSave01 * 0.35);
      const nextCalendar = advanceCareerCalendar(
        state.calendar,
        actualHours,
        staminaDrain,
      );

      const summaryZhTw = codBlocked
        ? `班次 ${shift.shiftId} 結算完成：淨額 ${settlement.ledgerEntry.formattedNetZhTw} 因代收款未繳清暫予凍結`
        : `班次 ${shift.shiftId} 結算入帳 ${formatNtdZhTw(settlement.ledgerEntry.disbursedToBankrollNtd)}（目前存款 ${formatNtdZhTw(settlement.bankrollNtd)}）`;

      return {
        state: {
          ...state,
          currentDepotId: shift.destinationDepotId,
          driverRank: settlement.driverRank,
          totalXp: settlement.totalXp,
          bankrollNtd: settlement.bankrollNtd,
          codHeldPayoutNtd: settlement.codHeldPayoutNtd,
          calendar: nextCalendar,
          carrierReputations: nextReputations,
          codPouch: nextCodPouch,
          activeShift: null,
          ledgerHistory: [...state.ledgerHistory, settlement.ledgerEntry],
        },
        ok: true,
        summaryZhTw,
      };
    }
  }
}
