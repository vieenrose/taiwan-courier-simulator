// FILE: src/courier/m18/m18FugangFerryCutoff.ts

export const FERRY_DEST_GREEN_ISLAND = 0 as const;
export const FERRY_DEST_ORCHID_ISLAND = 1 as const;

export type FerryDestination =
  | typeof FERRY_DEST_GREEN_ISLAND
  | typeof FERRY_DEST_ORCHID_ISLAND;

export const FERRY_GATE_OPEN = 0 as const;
export const FERRY_GATE_FINAL_CALL = 1 as const;
export const FERRY_GATE_CLOSED = 2 as const;
export const FERRY_GATE_DEPARTED = 3 as const;

export type FerryGatePhase =
  | typeof FERRY_GATE_OPEN
  | typeof FERRY_GATE_FINAL_CALL
  | typeof FERRY_GATE_CLOSED
  | typeof FERRY_GATE_DEPARTED;

export const FERRY_MAX_PALLET_KG = 180;
export const MAX_FERRY_PALLETS = 16;
export const FERRY_REBOOK_FEE_NTD = 2400;

export const FERRY_WRAP_MOISTURE_FACTOR = 0.12;
export const FERRY_MOISTURE_DAMAGE_THRESHOLD = 0.65;
export const FERRY_MOISTURE_PENALTY_NTD = 1200;

export const FERRY_GREEN_ISLAND_DEPARTURE_SEC = 600;
export const FERRY_ORCHID_ISLAND_DEPARTURE_SEC = 900;
export const FERRY_FINAL_CALL_LEAD_SEC = 180;
export const FERRY_CUTOFF_LEAD_SEC = 60;

export const FERRY_EVENT_NONE = 0;
export const FERRY_EVENT_FINAL_CALL = 1 << 0;
export const FERRY_EVENT_GATE_CLOSED = 1 << 1;
export const FERRY_EVENT_DEPARTED = 1 << 2;
export const FERRY_EVENT_MOISTURE_DAMAGE = 1 << 3;
export const FERRY_EVENT_HEAVY_SPRAY = 1 << 4;

export const FERRY_REJECT_INVALID_MASS = -1;
export const FERRY_REJECT_OVERWEIGHT = -2;
export const FERRY_REJECT_GATE_CLOSED = -3;
export const FERRY_REJECT_MANIFEST_FULL = -4;

export interface FerryCutoffState {
  destination: FerryDestination;
  gatePhase: FerryGatePhase;
  departureTimeSec: number;
  finalCallLeadSec: number;
  cutoffLeadSec: number;
  elapsedSec: number;
  loadedCount: number;
  loadedKg: number;
  rejectedOverweightCount: number;
  rejectedLateCount: number;
  rebookFeeNtd: number;
  moistureDamagedCount: number;
  moistureDamageThreshold01: number;
  saltWrapRateFactor: number;
  lastEventMask: number;
  readonly palletMassKg: Float32Array;
  readonly palletMoisture01: Float32Array;
  readonly palletWrapped: Uint8Array;
  readonly palletLoaded: Uint8Array;
  readonly palletDest: Uint8Array;
  readonly palletDamaged: Uint8Array;
}

export interface FerryManifestSettlement {
  readonly destination: FerryDestination;
  readonly gatePhase: FerryGatePhase;
  readonly loadedCount: number;
  readonly loadedKg: number;
  readonly wrappedCount: number;
  readonly damagedCount: number;
  readonly rejectedOverweightCount: number;
  readonly rejectedLateCount: number;
  readonly rebookFeeNtd: number;
  readonly damagePenaltyNtd: number;
  readonly totalPenaltyNtd: number;
  readonly averageMoisture01: number;
  readonly massConservationOk: boolean;
}

export function createFerryCutoffState(
  destination: FerryDestination = FERRY_DEST_GREEN_ISLAND,
  departureTimeSec?: number,
): FerryCutoffState {
  const defaultDeparture =
    destination === FERRY_DEST_ORCHID_ISLAND
      ? FERRY_ORCHID_ISLAND_DEPARTURE_SEC
      : FERRY_GREEN_ISLAND_DEPARTURE_SEC;

  const resolvedDeparture =
    departureTimeSec !== undefined &&
    Number.isFinite(departureTimeSec) &&
    departureTimeSec > 0
      ? departureTimeSec
      : defaultDeparture;

  const finalCallLeadSec =
    resolvedDeparture < FERRY_FINAL_CALL_LEAD_SEC
      ? resolvedDeparture * 0.5
      : FERRY_FINAL_CALL_LEAD_SEC;

  const cutoffLeadSec =
    finalCallLeadSec < FERRY_CUTOFF_LEAD_SEC
      ? finalCallLeadSec * 0.5
      : FERRY_CUTOFF_LEAD_SEC;

  return {
    destination,
    gatePhase: FERRY_GATE_OPEN,
    departureTimeSec: resolvedDeparture,
    finalCallLeadSec,
    cutoffLeadSec,
    elapsedSec: 0,
    loadedCount: 0,
    loadedKg: 0,
    rejectedOverweightCount: 0,
    rejectedLateCount: 0,
    rebookFeeNtd: 0,
    moistureDamagedCount: 0,
    moistureDamageThreshold01: FERRY_MOISTURE_DAMAGE_THRESHOLD,
    saltWrapRateFactor: FERRY_WRAP_MOISTURE_FACTOR,
    lastEventMask: FERRY_EVENT_NONE,
    palletMassKg: new Float32Array(MAX_FERRY_PALLETS),
    palletMoisture01: new Float32Array(MAX_FERRY_PALLETS),
    palletWrapped: new Uint8Array(MAX_FERRY_PALLETS),
    palletLoaded: new Uint8Array(MAX_FERRY_PALLETS),
    palletDest: new Uint8Array(MAX_FERRY_PALLETS),
    palletDamaged: new Uint8Array(MAX_FERRY_PALLETS),
  };
}

export function registerFerryPallet(
  state: FerryCutoffState,
  massKg: number,
  wrapped: boolean | number = 0,
): number {
  if (state.gatePhase >= FERRY_GATE_CLOSED) {
    state.rejectedLateCount += 1;
    state.rebookFeeNtd += FERRY_REBOOK_FEE_NTD;
    return FERRY_REJECT_GATE_CLOSED;
  }

  if (!Number.isFinite(massKg) || massKg <= 0) {
    return FERRY_REJECT_INVALID_MASS;
  }

  if (massKg > FERRY_MAX_PALLET_KG) {
    state.rejectedOverweightCount += 1;
    return FERRY_REJECT_OVERWEIGHT;
  }

  if (state.loadedCount >= MAX_FERRY_PALLETS) {
    return FERRY_REJECT_MANIFEST_FULL;
  }

  let slot = -1;
  for (let i = 0; i < MAX_FERRY_PALLETS; i += 1) {
    if ((state.palletLoaded[i] ?? 0) === 0) {
      slot = i;
      break;
    }
  }

  if (slot < 0) {
    return FERRY_REJECT_MANIFEST_FULL;
  }

  state.palletMassKg[slot] = massKg;
  const storedMass = state.palletMassKg[slot] ?? 0;
  state.palletMoisture01[slot] = 0;
  state.palletWrapped[slot] = wrapped ? 1 : 0;
  state.palletLoaded[slot] = 1;
  state.palletDest[slot] = state.destination;
  state.palletDamaged[slot] = 0;

  state.loadedCount += 1;
  state.loadedKg += storedMass;

  return slot;
}

export function applySaltWrap(
  state: FerryCutoffState,
  palletIndex: number,
): boolean {
  if (
    !Number.isInteger(palletIndex) ||
    palletIndex < 0 ||
    palletIndex >= MAX_FERRY_PALLETS
  ) {
    return false;
  }

  if (state.gatePhase >= FERRY_GATE_DEPARTED) {
    return false;
  }

  if ((state.palletLoaded[palletIndex] ?? 0) !== 1) {
    return false;
  }

  state.palletWrapped[palletIndex] = 1;
  return true;
}

export function stepFerryCutoff(
  state: FerryCutoffState,
  dtSec: number,
  windMps: number,
  tideSwell01: number,
): number {
  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    state.lastEventMask = FERRY_EVENT_NONE;
    return FERRY_EVENT_NONE;
  }

  const wind = Number.isFinite(windMps) && windMps > 0 ? windMps : 0;
  const swell = Number.isFinite(tideSwell01)
    ? tideSwell01 < 0
      ? 0
      : tideSwell01 > 1
        ? 1
        : tideSwell01
    : 0;

  const prevPhase = state.gatePhase;
  state.elapsedSec += dtSec;
  const timeToDeparture = state.departureTimeSec - state.elapsedSec;

  let eventMask = FERRY_EVENT_NONE;

  if (
    state.gatePhase < FERRY_GATE_FINAL_CALL &&
    timeToDeparture <= state.finalCallLeadSec + 1e-9
  ) {
    state.gatePhase = FERRY_GATE_FINAL_CALL;
    eventMask |= FERRY_EVENT_FINAL_CALL;
  }

  if (
    state.gatePhase < FERRY_GATE_CLOSED &&
    timeToDeparture <= state.cutoffLeadSec + 1e-9
  ) {
    state.gatePhase = FERRY_GATE_CLOSED;
    eventMask |= FERRY_EVENT_GATE_CLOSED;
  }

  if (
    state.gatePhase < FERRY_GATE_DEPARTED &&
    timeToDeparture <= 1e-9
  ) {
    state.gatePhase = FERRY_GATE_DEPARTED;
    eventMask |= FERRY_EVENT_DEPARTED;
  }

  if (prevPhase < FERRY_GATE_DEPARTED) {
    let exposureDt = dtSec;
    if (state.gatePhase === FERRY_GATE_DEPARTED && timeToDeparture < 0) {
      const overshoot = -timeToDeparture;
      exposureDt = dtSec > overshoot ? dtSec - overshoot : 0;
    }

    if (exposureDt > 0) {
      const baseRatePerSec = 0.002 + 0.0012 * wind + 0.015 * swell;
      const wrappedRatePerSec = baseRatePerSec * state.saltWrapRateFactor;
      const threshold = state.moistureDamageThreshold01;

      if (wind >= 14 || swell >= 0.8) {
        eventMask |= FERRY_EVENT_HEAVY_SPRAY;
      }

      for (let i = 0; i < MAX_FERRY_PALLETS; i += 1) {
        if ((state.palletLoaded[i] ?? 0) !== 1) {
          continue;
        }

        const isWrapped = (state.palletWrapped[i] ?? 0) === 1;
        const rate = isWrapped ? wrappedRatePerSec : baseRatePerSec;
        const prevMoisture = state.palletMoisture01[i] ?? 0;
        let nextMoisture = prevMoisture + rate * exposureDt;
        if (nextMoisture > 1) {
          nextMoisture = 1;
        }
        state.palletMoisture01[i] = nextMoisture;

        if ((state.palletDamaged[i] ?? 0) === 0 && nextMoisture >= threshold) {
          state.palletDamaged[i] = 1;
          state.moistureDamagedCount += 1;
          eventMask |= FERRY_EVENT_MOISTURE_DAMAGE;
        }
      }
    }
  }

  state.lastEventMask = eventMask;
  return eventMask;
}

export function settleFerryManifest(
  state: FerryCutoffState,
): FerryManifestSettlement {
  let loadedCount = 0;
  let loadedKg = 0;
  let wrappedCount = 0;
  let damagedCount = 0;
  let moistureSum = 0;

  for (let i = 0; i < MAX_FERRY_PALLETS; i += 1) {
    if ((state.palletLoaded[i] ?? 0) !== 1) {
      continue;
    }
    loadedCount += 1;
    loadedKg += state.palletMassKg[i] ?? 0;
    if ((state.palletWrapped[i] ?? 0) === 1) {
      wrappedCount += 1;
    }
    if ((state.palletDamaged[i] ?? 0) === 1) {
      damagedCount += 1;
    }
    moistureSum += state.palletMoisture01[i] ?? 0;
  }

  const averageMoisture01 = loadedCount > 0 ? moistureSum / loadedCount : 0;
  const damagePenaltyNtd = damagedCount * FERRY_MOISTURE_PENALTY_NTD;
  const totalPenaltyNtd = state.rebookFeeNtd + damagePenaltyNtd;
  const massConservationOk =
    loadedCount === state.loadedCount &&
    loadedKg <= FERRY_MAX_PALLET_KG * loadedCount + 1e-4;

  return {
    destination: state.destination,
    gatePhase: state.gatePhase,
    loadedCount,
    loadedKg,
    wrappedCount,
    damagedCount,
    rejectedOverweightCount: state.rejectedOverweightCount,
    rejectedLateCount: state.rejectedLateCount,
    rebookFeeNtd: state.rebookFeeNtd,
    damagePenaltyNtd,
    totalPenaltyNtd,
    averageMoisture01,
    massConservationOk,
  };
}
