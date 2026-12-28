// FILE: src/courier/m17/m17TownshipMultiStopShift.ts

export const SHIFT_STOP_COUNT = 6;

export const VEHICLE_T0_SCOOTER = 0 as const;
export const VEHICLE_T2B_REEFER = 1 as const;
export type VehicleTierCode = typeof VEHICLE_T0_SCOOTER | typeof VEHICLE_T2B_REEFER;

export const STOP_KIND_PICKUP = 0 as const;
export const STOP_KIND_DELIVERY = 1 as const;
export type StopKindCode = typeof STOP_KIND_PICKUP | typeof STOP_KIND_DELIVERY;

export const STOP_STATUS_PENDING = 0 as const;
export const STOP_STATUS_ACTIVE = 1 as const;
export const STOP_STATUS_COMPLETED = 2 as const;
export type StopStatusCode =
  | typeof STOP_STATUS_PENDING
  | typeof STOP_STATUS_ACTIVE
  | typeof STOP_STATUS_COMPLETED;

export const CUSTODY_AT_ORIGIN = 0 as const;
export const CUSTODY_IN_TRANSIT = 1 as const;
export const CUSTODY_DELIVERED = 2 as const;
export type CargoCustodyCode =
  | typeof CUSTODY_AT_ORIGIN
  | typeof CUSTODY_IN_TRANSIT
  | typeof CUSTODY_DELIVERED;

export const SHIFT_PHASE_RUNNING = 0 as const;
export const SHIFT_PHASE_SWAPPING_VEHICLE = 1 as const;
export const SHIFT_PHASE_COMPLETED = 2 as const;
export type ShiftPhaseCode =
  | typeof SHIFT_PHASE_RUNNING
  | typeof SHIFT_PHASE_SWAPPING_VEHICLE
  | typeof SHIFT_PHASE_COMPLETED;

export const EVENT_NONE = 0;
export const EVENT_STOP_COMPLETED = 1 << 0;
export const EVENT_SWAP_STARTED = 1 << 1;
export const EVENT_SWAP_COMPLETED = 1 << 2;
export const EVENT_WRONG_VEHICLE_REJECTED = 1 << 3;
export const EVENT_SLA_BONUS = 1 << 4;
export const EVENT_SLA_PENALTY = 1 << 5;
export const EVENT_COLD_CHAIN_BREACH = 1 << 6;
export const EVENT_COD_DISCREPANCY = 1 << 7;
export const EVENT_SHIFT_FINISHED = 1 << 8;

export const VEHICLE_SWAP_DURATION_SEC = 10.0;
export const SLA_EARLY_MARGIN_SEC = 30.0;
export const SLA_EARLY_BONUS_NTD = 200;
export const SLA_LATE_PENALTY_PER_MIN_NTD = 60;
export const SLA_MAX_LATE_PENALTY_NTD = 300;
export const COLD_CHAIN_BREACH_PENALTY_NTD = 450;
export const COD_ZERO_DISCREPANCY_BONUS_NTD = 500;
export const DEFAULT_SHIFT_SEED = 0x17062026;
export const MAX_STEP_DT_SEC = 5.0;

export const VEHICLE_TIER_NAMES_ZH: readonly [string, string] = [
  "白牌125cc速克達（T0）",
  "冷凍冷藏廂車（T2B）",
];

export interface ShiftStopSpec {
  readonly index: number;
  readonly stopId: string;
  readonly nameZh: string;
  readonly brandZh: string;
  readonly kind: StopKindCode;
  readonly requiredVehicle: VehicleTierCode;
  readonly cargoUnits: number;
  readonly hasColdChain: boolean;
  readonly coldChainLimitSec: number;
  readonly deliversColdLotStopIndex: number;
  readonly codExpectedNtd: number;
  readonly slaDeadlineSec: number;
  readonly basePayoutNtd: number;
  readonly depotSwapAvailable: boolean;
}

export const TOWNSHIP_SHIFT_STOPS: readonly ShiftStopSpec[] = [
  {
    index: 0,
    stopId: "STOP_0_RICE_MILL",
    nameZh: "池上碾米廠",
    brandZh: "東榮貨運",
    kind: STOP_KIND_PICKUP,
    requiredVehicle: VEHICLE_T2B_REEFER,
    cargoUnits: 8,
    hasColdChain: false,
    coldChainLimitSec: 0,
    deliversColdLotStopIndex: -1,
    codExpectedNtd: 0,
    slaDeadlineSec: 240,
    basePayoutNtd: 420,
    depotSwapAvailable: false,
  },
  {
    index: 1,
    stopId: "STOP_1_HARBOR_AUCTION",
    nameZh: "成功漁港拍賣場",
    brandZh: "東榮貨運",
    kind: STOP_KIND_PICKUP,
    requiredVehicle: VEHICLE_T2B_REEFER,
    cargoUnits: 6,
    hasColdChain: true,
    coldChainLimitSec: 900,
    deliversColdLotStopIndex: -1,
    codExpectedNtd: 0,
    slaDeadlineSec: 480,
    basePayoutNtd: 520,
    depotSwapAvailable: true,
  },
  {
    index: 2,
    stopId: "STOP_2_TEMPLE_STORE",
    nameZh: "廟口柑仔店",
    brandZh: "東榮速配",
    kind: STOP_KIND_DELIVERY,
    requiredVehicle: VEHICLE_T0_SCOOTER,
    cargoUnits: 4,
    hasColdChain: false,
    coldChainLimitSec: 0,
    deliversColdLotStopIndex: -1,
    codExpectedNtd: 1850,
    slaDeadlineSec: 720,
    basePayoutNtd: 380,
    depotSwapAvailable: false,
  },
  {
    index: 3,
    stopId: "STOP_3_TAIMALI_ORCHARD",
    nameZh: "太麻里果園",
    brandZh: "山貓宅急送",
    kind: STOP_KIND_PICKUP,
    requiredVehicle: VEHICLE_T0_SCOOTER,
    cargoUnits: 5,
    hasColdChain: true,
    coldChainLimitSec: 720,
    deliversColdLotStopIndex: -1,
    codExpectedNtd: 0,
    slaDeadlineSec: 960,
    basePayoutNtd: 440,
    depotSwapAvailable: true,
  },
  {
    index: 4,
    stopId: "STOP_4_YULI_NIGHT_MARKET",
    nameZh: "玉里夜市攤商",
    brandZh: "東榮速配",
    kind: STOP_KIND_DELIVERY,
    requiredVehicle: VEHICLE_T0_SCOOTER,
    cargoUnits: 6,
    hasColdChain: false,
    coldChainLimitSec: 0,
    deliversColdLotStopIndex: 1,
    codExpectedNtd: 3200,
    slaDeadlineSec: 1200,
    basePayoutNtd: 560,
    depotSwapAvailable: false,
  },
  {
    index: 5,
    stopId: "STOP_5_LOCKER_DEPOT",
    nameZh: "好鄰居智取店／營業所",
    brandZh: "好鄰居智取店",
    kind: STOP_KIND_DELIVERY,
    requiredVehicle: VEHICLE_T2B_REEFER,
    cargoUnits: 9,
    hasColdChain: false,
    coldChainLimitSec: 0,
    deliversColdLotStopIndex: 3,
    codExpectedNtd: 1450,
    slaDeadlineSec: 1500,
    basePayoutNtd: 680,
    depotSwapAvailable: true,
  },
];

const STATUS_MSG_RUNNING_ZH = "班次執行中，請依序前往下一個停靠點。";
const STATUS_MSG_STOP_DONE_ZH = "已完成本站集配作業，貨權與溫控已同步更新。";
const STATUS_MSG_SWAP_START_ZH = "營業所換車區作業中，正在移轉貨物與保冷箱。";
const STATUS_MSG_SWAP_DONE_ZH = "換車完成，貨物託管零遺失且冷鏈計時持續運作。";
const STATUS_MSG_WRONG_VEHICLE_ZH = "車型不符本站路幅或載運規格，請先至營業所換車。";
const STATUS_MSG_SWAP_DENIED_ZH = "目前不在營業所換車區，無法進行熱切換車。";
const STATUS_MSG_COLD_BREACH_ZH = "警示：生鮮冷鏈保溫逾時，已計入失溫扣款。";
const STATUS_MSG_COD_MISMATCH_ZH = "警示：代收貨款金額與應收帳款不符。";
const STATUS_MSG_SHIFT_DONE_PERFECT_ZH = "全班次六站圓滿結案，代收貨款零誤差且貨權完整。";
const STATUS_MSG_SHIFT_DONE_WITH_VARIANCE_ZH = "全班次六站已結案，請檢視帳款或溫控明細。";

export interface ShiftStepInput {
  atCurrentStop: boolean;
  confirmStopAction: boolean;
  atDepotSwapBay: boolean;
  requestVehicleSwap: boolean;
  codTenderedNtd: number;
  ambientTempC: number;
}

export interface ShiftStepResult {
  tick: number;
  shiftElapsedSec: number;
  phase: ShiftPhaseCode;
  activeStopIndex: number;
  completedStopCount: number;
  currentVehicle: VehicleTierCode;
  swapRemainingSec: number;
  swapCount: number;
  cargoInCustodyUnits: number;
  cargoDeliveredUnits: number;
  totalPickedUpUnits: number;
  custodyConserved: boolean;
  activeColdChainCount: number;
  minColdChainRemainingSec: number;
  coldChainBreachCount: number;
  codExpectedTotalNtd: number;
  codCollectedNtd: number;
  codDiscrepancyNtd: number;
  codZeroDiscrepancy: boolean;
  basePayoutNtd: number;
  slaBonusNtd: number;
  slaPenaltyNtd: number;
  coldChainPenaltyNtd: number;
  codBonusNtd: number;
  netPayoutNtd: number;
  eventFlags: number;
  statusMessageZh: string;
}

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function nextSeededUint32(state: number): number {
  let x = state >>> 0;
  if (x === 0) {
    x = 0x9e3779b9;
  }
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

export class TownshipMultiStopShiftDirector {
  public readonly stopStatus = new Uint8Array(SHIFT_STOP_COUNT);
  public readonly stopRequiredVehicle = new Uint8Array(SHIFT_STOP_COUNT);
  public readonly stopKind = new Uint8Array(SHIFT_STOP_COUNT);
  public readonly stopCargoUnits = new Uint16Array(SHIFT_STOP_COUNT);
  public readonly stopCargoCustody = new Uint8Array(SHIFT_STOP_COUNT);
  public readonly stopSlaDeadlineSec = new Float32Array(SHIFT_STOP_COUNT);
  public readonly stopCompletedAtSec = new Float32Array(SHIFT_STOP_COUNT);
  public readonly stopCodExpectedNtd = new Int32Array(SHIFT_STOP_COUNT);
  public readonly stopCodCollectedNtd = new Int32Array(SHIFT_STOP_COUNT);
  public readonly stopColdChainLimitSec = new Float32Array(SHIFT_STOP_COUNT);
  public readonly stopColdChainRemainingSec = new Float32Array(SHIFT_STOP_COUNT);
  public readonly stopColdChainActive = new Uint8Array(SHIFT_STOP_COUNT);
  public readonly stopColdChainBreached = new Uint8Array(SHIFT_STOP_COUNT);
  public readonly stopBasePayoutNtd = new Int32Array(SHIFT_STOP_COUNT);
  public readonly stopSlaDeltaNtd = new Int32Array(SHIFT_STOP_COUNT);
  public readonly stopDeliversColdLot = new Int8Array(SHIFT_STOP_COUNT);
  public readonly stopDepotSwapAvailable = new Uint8Array(SHIFT_STOP_COUNT);

  private seed: number;
  private rngState: number;
  private manifestCode: number;
  private tick: number;
  private shiftElapsedSec: number;
  private phase: ShiftPhaseCode;
  private activeStopIndex: number;
  private completedStopCount: number;
  private currentVehicle: VehicleTierCode;
  private pendingTargetVehicle: VehicleTierCode;
  private swapRemainingSec: number;
  private swapCount: number;
  private cargoInCustodyUnits: number;
  private cargoDeliveredUnits: number;
  private totalPickedUpUnits: number;
  private coldChainBreachCount: number;
  private codExpectedTotalNtd: number;
  private codCollectedNtd: number;
  private codDiscrepancyNtd: number;
  private basePayoutNtd: number;
  private slaBonusNtd: number;
  private slaPenaltyNtd: number;
  private coldChainPenaltyNtd: number;
  private codBonusNtd: number;

  private readonly result: ShiftStepResult;

  public constructor(seed: number = DEFAULT_SHIFT_SEED) {
    this.seed = Number.isFinite(seed) ? seed >>> 0 : DEFAULT_SHIFT_SEED;
    this.rngState = this.seed;
    this.manifestCode = 0;
    this.tick = 0;
    this.shiftElapsedSec = 0;
    this.phase = SHIFT_PHASE_RUNNING;
    this.activeStopIndex = 0;
    this.completedStopCount = 0;
    this.currentVehicle = VEHICLE_T2B_REEFER;
    this.pendingTargetVehicle = VEHICLE_T2B_REEFER;
    this.swapRemainingSec = 0;
    this.swapCount = 0;
    this.cargoInCustodyUnits = 0;
    this.cargoDeliveredUnits = 0;
    this.totalPickedUpUnits = 0;
    this.coldChainBreachCount = 0;
    this.codExpectedTotalNtd = 0;
    this.codCollectedNtd = 0;
    this.codDiscrepancyNtd = 0;
    this.basePayoutNtd = 0;
    this.slaBonusNtd = 0;
    this.slaPenaltyNtd = 0;
    this.coldChainPenaltyNtd = 0;
    this.codBonusNtd = 0;

    this.result = {
      tick: 0,
      shiftElapsedSec: 0,
      phase: SHIFT_PHASE_RUNNING,
      activeStopIndex: 0,
      completedStopCount: 0,
      currentVehicle: VEHICLE_T2B_REEFER,
      swapRemainingSec: 0,
      swapCount: 0,
      cargoInCustodyUnits: 0,
      cargoDeliveredUnits: 0,
      totalPickedUpUnits: 0,
      custodyConserved: true,
      activeColdChainCount: 0,
      minColdChainRemainingSec: 0,
      coldChainBreachCount: 0,
      codExpectedTotalNtd: 0,
      codCollectedNtd: 0,
      codDiscrepancyNtd: 0,
      codZeroDiscrepancy: true,
      basePayoutNtd: 0,
      slaBonusNtd: 0,
      slaPenaltyNtd: 0,
      coldChainPenaltyNtd: 0,
      codBonusNtd: 0,
      netPayoutNtd: 0,
      eventFlags: EVENT_NONE,
      statusMessageZh: STATUS_MSG_RUNNING_ZH,
    };

    this.reset(this.seed);
  }

  public getManifestCode(): number {
    return this.manifestCode;
  }

  public getStopSpec(index: number): ShiftStopSpec {
    const clamped = index < 0 ? 0 : index >= SHIFT_STOP_COUNT ? SHIFT_STOP_COUNT - 1 : index | 0;
    return TOWNSHIP_SHIFT_STOPS[clamped];
  }

  public reset(seed: number = this.seed): void {
    this.seed = Number.isFinite(seed) ? seed >>> 0 : DEFAULT_SHIFT_SEED;
    this.rngState = nextSeededUint32(this.seed);
    this.manifestCode = 100000 + (this.rngState % 900000);

    this.tick = 0;
    this.shiftElapsedSec = 0;
    this.phase = SHIFT_PHASE_RUNNING;
    this.activeStopIndex = 0;
    this.completedStopCount = 0;
    this.currentVehicle = VEHICLE_T2B_REEFER;
    this.pendingTargetVehicle = VEHICLE_T2B_REEFER;
    this.swapRemainingSec = 0;
    this.swapCount = 0;
    this.cargoInCustodyUnits = 0;
    this.cargoDeliveredUnits = 0;
    this.totalPickedUpUnits = 0;
    this.coldChainBreachCount = 0;
    this.codExpectedTotalNtd = 0;
    this.codCollectedNtd = 0;
    this.codDiscrepancyNtd = 0;
    this.basePayoutNtd = 0;
    this.slaBonusNtd = 0;
    this.slaPenaltyNtd = 0;
    this.coldChainPenaltyNtd = 0;
    this.codBonusNtd = 0;

    let expectedCodSum = 0;
    for (let i = 0; i < SHIFT_STOP_COUNT; i++) {
      const spec = TOWNSHIP_SHIFT_STOPS[i];
      this.stopStatus[i] = i === 0 ? STOP_STATUS_ACTIVE : STOP_STATUS_PENDING;
      this.stopRequiredVehicle[i] = spec.requiredVehicle;
      this.stopKind[i] = spec.kind;
      this.stopCargoUnits[i] = spec.cargoUnits;
      this.stopCargoCustody[i] = CUSTODY_AT_ORIGIN;
      this.stopSlaDeadlineSec[i] = spec.slaDeadlineSec;
      this.stopCompletedAtSec[i] = -1;
      this.stopCodExpectedNtd[i] = spec.codExpectedNtd;
      this.stopCodCollectedNtd[i] = 0;
      this.stopColdChainLimitSec[i] = spec.coldChainLimitSec;
      this.stopColdChainRemainingSec[i] = spec.coldChainLimitSec;
      this.stopColdChainActive[i] = 0;
      this.stopColdChainBreached[i] = 0;
      this.stopBasePayoutNtd[i] = spec.basePayoutNtd;
      this.stopSlaDeltaNtd[i] = 0;
      this.stopDeliversColdLot[i] = spec.deliversColdLotStopIndex;
      this.stopDepotSwapAvailable[i] = spec.depotSwapAvailable ? 1 : 0;
      expectedCodSum += spec.codExpectedNtd;
    }

    this.codExpectedTotalNtd = expectedCodSum;
    this.syncResult(EVENT_NONE, STATUS_MSG_RUNNING_ZH);
  }

  public stepShift(dt: number, input: ShiftStepInput): ShiftStepResult {
    const safeDt = clampFinite(dt, 0, MAX_STEP_DT_SEC, 0);
    const ambientTempC = clampFinite(input.ambientTempC, 5, 48, 28);
    const codTendered = Math.round(clampFinite(input.codTenderedNtd, 0, 1000000, 0));

    this.tick += 1;
    let eventFlags = EVENT_NONE;
    let statusMsg = STATUS_MSG_RUNNING_ZH;

    if (this.phase === SHIFT_PHASE_COMPLETED) {
      statusMsg =
        this.codDiscrepancyNtd === 0 && this.coldChainBreachCount === 0
          ? STATUS_MSG_SHIFT_DONE_PERFECT_ZH
          : STATUS_MSG_SHIFT_DONE_WITH_VARIANCE_ZH;
      this.syncResult(EVENT_NONE, statusMsg);
      return this.result;
    }

    this.shiftElapsedSec += safeDt;

    const thermalRate = this.computeColdChainDrainRate(ambientTempC);
    for (let i = 0; i < SHIFT_STOP_COUNT; i++) {
      if (this.stopColdChainActive[i] === 1) {
        const nextRem = this.stopColdChainRemainingSec[i] - safeDt * thermalRate;
        this.stopColdChainRemainingSec[i] = nextRem > 0 ? nextRem : 0;
        if (this.stopColdChainRemainingSec[i] <= 0 && this.stopColdChainBreached[i] === 0) {
          this.stopColdChainBreached[i] = 1;
          this.coldChainBreachCount += 1;
          this.coldChainPenaltyNtd += COLD_CHAIN_BREACH_PENALTY_NTD;
          eventFlags |= EVENT_COLD_CHAIN_BREACH;
          statusMsg = STATUS_MSG_COLD_BREACH_ZH;
        }
      }
    }

    if (this.phase === SHIFT_PHASE_SWAPPING_VEHICLE) {
      this.swapRemainingSec -= safeDt;
      if (this.swapRemainingSec <= 0) {
        this.swapRemainingSec = 0;
        this.currentVehicle = this.pendingTargetVehicle;
        this.swapCount += 1;
        this.phase = SHIFT_PHASE_RUNNING;
        eventFlags |= EVENT_SWAP_COMPLETED;
        statusMsg = STATUS_MSG_SWAP_DONE_ZH;
      } else {
        statusMsg = STATUS_MSG_SWAP_START_ZH;
      }
      this.syncResult(eventFlags, statusMsg);
      return this.result;
    }

    if (input.requestVehicleSwap) {
      const canSwapHere =
        input.atDepotSwapBay ||
        (input.atCurrentStop &&
          this.activeStopIndex >= 0 &&
          this.activeStopIndex < SHIFT_STOP_COUNT &&
          this.stopDepotSwapAvailable[this.activeStopIndex] === 1);

      if (canSwapHere) {
        this.pendingTargetVehicle =
          this.currentVehicle === VEHICLE_T2B_REEFER ? VEHICLE_T0_SCOOTER : VEHICLE_T2B_REEFER;
        this.swapRemainingSec = VEHICLE_SWAP_DURATION_SEC;
        this.phase = SHIFT_PHASE_SWAPPING_VEHICLE;
        eventFlags |= EVENT_SWAP_STARTED;
        statusMsg = STATUS_MSG_SWAP_START_ZH;
        this.syncResult(eventFlags, statusMsg);
        return this.result;
      }
      statusMsg = STATUS_MSG_SWAP_DENIED_ZH;
    }

    if (
      input.atCurrentStop &&
      input.confirmStopAction &&
      this.activeStopIndex >= 0 &&
      this.activeStopIndex < SHIFT_STOP_COUNT
    ) {
      const idx = this.activeStopIndex;
      const requiredVeh = this.stopRequiredVehicle[idx];
      if (this.currentVehicle !== requiredVeh) {
        eventFlags |= EVENT_WRONG_VEHICLE_REJECTED;
        statusMsg = STATUS_MSG_WRONG_VEHICLE_ZH;
      } else {
        this.stopStatus[idx] = STOP_STATUS_COMPLETED;
        this.stopCompletedAtSec[idx] = this.shiftElapsedSec;
        this.completedStopCount += 1;
        this.basePayoutNtd += this.stopBasePayoutNtd[idx];
        eventFlags |= EVENT_STOP_COMPLETED;

        const units = this.stopCargoUnits[idx];
        if (this.stopKind[idx] === STOP_KIND_PICKUP) {
          this.stopCargoCustody[idx] = CUSTODY_IN_TRANSIT;
          this.cargoInCustodyUnits += units;
          this.totalPickedUpUnits += units;
          if (this.stopColdChainLimitSec[idx] > 0) {
            this.stopColdChainActive[idx] = 1;
          }
        } else {
          const deliveredNow = units <= this.cargoInCustodyUnits ? units : this.cargoInCustodyUnits;
          this.cargoInCustodyUnits -= deliveredNow;
          this.cargoDeliveredUnits += deliveredNow;
          this.stopCargoCustody[idx] = CUSTODY_DELIVERED;

          const coldLotIdx = this.stopDeliversColdLot[idx];
          if (coldLotIdx >= 0 && coldLotIdx < SHIFT_STOP_COUNT) {
            this.stopColdChainActive[coldLotIdx] = 0;
            this.stopCargoCustody[coldLotIdx] = CUSTODY_DELIVERED;
          }
          if (idx === SHIFT_STOP_COUNT - 1) {
            this.stopCargoCustody[0] = CUSTODY_DELIVERED;
          }
        }

        const deadline = this.stopSlaDeadlineSec[idx];
        const marginSec = deadline - this.shiftElapsedSec;
        if (marginSec >= SLA_EARLY_MARGIN_SEC) {
          this.slaBonusNtd += SLA_EARLY_BONUS_NTD;
          this.stopSlaDeltaNtd[idx] = SLA_EARLY_BONUS_NTD;
          eventFlags |= EVENT_SLA_BONUS;
        } else if (marginSec < 0) {
          const lateMinutes = Math.ceil(-marginSec / 60.0);
          const rawPenalty = lateMinutes * SLA_LATE_PENALTY_PER_MIN_NTD;
          const penalty = rawPenalty > SLA_MAX_LATE_PENALTY_NTD ? SLA_MAX_LATE_PENALTY_NTD : rawPenalty;
          this.slaPenaltyNtd += penalty;
          this.stopSlaDeltaNtd[idx] = -penalty;
          eventFlags |= EVENT_SLA_PENALTY;
        } else {
          this.stopSlaDeltaNtd[idx] = 0;
        }

        const codExpected = this.stopCodExpectedNtd[idx];
        if (codExpected > 0) {
          this.stopCodCollectedNtd[idx] = codTendered;
          this.codCollectedNtd += codTendered;
          const diff = Math.abs(codTendered - codExpected);
          if (diff > 0) {
            this.codDiscrepancyNtd += diff;
            eventFlags |= EVENT_COD_DISCREPANCY;
            statusMsg = STATUS_MSG_COD_MISMATCH_ZH;
          } else if ((eventFlags & EVENT_COLD_CHAIN_BREACH) === 0) {
            statusMsg = STATUS_MSG_STOP_DONE_ZH;
          }
        } else if ((eventFlags & EVENT_COLD_CHAIN_BREACH) === 0) {
          statusMsg = STATUS_MSG_STOP_DONE_ZH;
        }

        if (this.completedStopCount >= SHIFT_STOP_COUNT) {
          this.phase = SHIFT_PHASE_COMPLETED;
          this.activeStopIndex = SHIFT_STOP_COUNT - 1;
          eventFlags |= EVENT_SHIFT_FINISHED;
          if (this.codDiscrepancyNtd === 0 && this.codCollectedNtd === this.codExpectedTotalNtd) {
            this.codBonusNtd = COD_ZERO_DISCREPANCY_BONUS_NTD;
          } else {
            this.codBonusNtd = 0;
          }
          statusMsg =
            this.codDiscrepancyNtd === 0 && this.coldChainBreachCount === 0
              ? STATUS_MSG_SHIFT_DONE_PERFECT_ZH
              : STATUS_MSG_SHIFT_DONE_WITH_VARIANCE_ZH;
        } else {
          this.activeStopIndex = idx + 1;
          this.stopStatus[this.activeStopIndex] = STOP_STATUS_ACTIVE;
        }
      }
    }

    this.syncResult(eventFlags, statusMsg);
    return this.result;
  }

  private computeColdChainDrainRate(ambientTempC: number): number {
    const heatExcess = ambientTempC > 26 ? (ambientTempC - 26) * 0.025 : 0;
    if (this.currentVehicle === VEHICLE_T2B_REEFER) {
      return 0.85 + heatExcess * 0.4;
    }
    return 1.15 + heatExcess;
  }

  private syncResult(eventFlags: number, statusMessageZh: string): void {
    let activeColdCount = 0;
    let minColdRem = Number.POSITIVE_INFINITY;
    for (let i = 0; i < SHIFT_STOP_COUNT; i++) {
      if (this.stopColdChainActive[i] === 1) {
        activeColdCount += 1;
        const rem = this.stopColdChainRemainingSec[i];
        if (rem < minColdRem) {
          minColdRem = rem;
        }
      }
    }

    const netPayout =
      this.basePayoutNtd +
      this.slaBonusNtd +
      this.codBonusNtd -
      this.slaPenaltyNtd -
      this.coldChainPenaltyNtd;

    this.result.tick = this.tick;
    this.result.shiftElapsedSec = this.shiftElapsedSec;
    this.result.phase = this.phase;
    this.result.activeStopIndex = this.activeStopIndex;
    this.result.completedStopCount = this.completedStopCount;
    this.result.currentVehicle = this.currentVehicle;
    this.result.swapRemainingSec = this.swapRemainingSec;
    this.result.swapCount = this.swapCount;
    this.result.cargoInCustodyUnits = this.cargoInCustodyUnits;
    this.result.cargoDeliveredUnits = this.cargoDeliveredUnits;
    this.result.totalPickedUpUnits = this.totalPickedUpUnits;
    this.result.custodyConserved =
      this.totalPickedUpUnits === this.cargoInCustodyUnits + this.cargoDeliveredUnits;
    this.result.activeColdChainCount = activeColdCount;
    this.result.minColdChainRemainingSec = activeColdCount > 0 ? minColdRem : 0;
    this.result.coldChainBreachCount = this.coldChainBreachCount;
    this.result.codExpectedTotalNtd = this.codExpectedTotalNtd;
    this.result.codCollectedNtd = this.codCollectedNtd;
    this.result.codDiscrepancyNtd = this.codDiscrepancyNtd;
    this.result.codZeroDiscrepancy = this.codDiscrepancyNtd === 0;
    this.result.basePayoutNtd = this.basePayoutNtd;
    this.result.slaBonusNtd = this.slaBonusNtd;
    this.result.slaPenaltyNtd = this.slaPenaltyNtd;
    this.result.coldChainPenaltyNtd = this.coldChainPenaltyNtd;
    this.result.codBonusNtd = this.codBonusNtd;
    this.result.netPayoutNtd = netPayout;
    this.result.eventFlags = eventFlags;
    this.result.statusMessageZh = statusMessageZh;
  }
}

export function createTownshipMultiStopShift(
  seed: number = DEFAULT_SHIFT_SEED
): TownshipMultiStopShiftDirector {
  return new TownshipMultiStopShiftDirector(seed);
}
