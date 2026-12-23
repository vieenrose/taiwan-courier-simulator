/**
 * Taiwan Courier Simulator (台灣宅配模擬器) v1.3-dev — Milestone 10
 * Southern Dispatch Waves & South-Corridor Tour Planner:
 *   1. m10-guanshan-rice-express (T1)
 *   2. m10-luye-highland-tea-climb (T2A)
 *   3. m10-taitung-south-gateway-cluster (T0 / T1)
 *   4. m10-fugang-island-ferry-coldchain (T2B dual-zone reefer -18.0°C / +3.5°C)
 */

import {
  APPROVED_PARODY_BRANDS,
  SOUTHERN_WAVE_IDS,
  type ApprovedParodyBrandId,
  type SouthCorridorTourLeg,
  type SouthCorridorTourPlan,
  type SouthernMissionWaveSpec,
  type SouthernWaveId,
  type VehiclePowertrainTier,
} from './m10Types.ts';
import {
  estimateCorridorEtaMinutes,
  findCorridorRoute,
} from './m10TaitungCorridorTopology.ts';

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Formats canonical manifest consignor/carrier pairing label: `委託：<consignor> · 承運：<carrier>`.
 */
export function formatConsignorCarrierPairing(
  consignorZh: string,
  carrierBrandId: ApprovedParodyBrandId,
): string {
  const carrierNameZh = APPROVED_PARODY_BRANDS[carrierBrandId].nameZh;
  return `委託：${consignorZh.trim()} · 承運：${carrierNameZh}`;
}

export const SOUTHERN_MISSION_WAVES: Readonly<Record<SouthernWaveId, SouthernMissionWaveSpec>> = {
  'm10-guanshan-rice-express': {
    waveId: 'm10-guanshan-rice-express',
    titleZh: '縱谷新米直達：池上南口 → 關山順興營業所',
    primaryTier: 'T1',
    allowedTiers: ['T1', 'T2A'],
    originNodeId: 'node_chishang_south_gate',
    destinationNodeId: 'node_guanshan_shunxing',
    consignorZh: '關山鎮縱谷良米契作產銷社',
    carrierBrandId: 'lynxhome_express',
    carrierNameZh: APPROVED_PARODY_BRANDS.lynxhome_express.nameZh,
    consignorCarrierLabel: formatConsignorCarrierPairing(
      '關山鎮縱谷良米契作產銷社',
      'lynxhome_express',
    ),
    cargoSummaryZh: '關山新福里真空包裝新米禮盒 38 箱',
    totalCargoMassKg: 456,
    timeLimitMinutes: 22,
    basePayoutNtd: 1850,
    maxAcousticBonusNtd: 320,
    unlocksDepotIds: ['depot_luye_highland_tea_kiosk'],
    dualZoneReefer: null,
    stops: [
      {
        stopIndex: 0,
        depotId: 'depot_guanshan_lynxhome',
        nodeId: 'node_guanshan_shunxing',
        actionType: 'dropoff',
        parcelCount: 38,
        cargoMassKg: 456,
        foleyCueOnComplete: 'pda_scan',
      },
    ],
  },

  'm10-luye-highland-tea-climb': {
    waveId: 'm10-luye-highland-tea-climb',
    titleZh: '東33高台爬坡與排氣煞車下坡：關山 → 鹿野高台 → 台東中興聚落',
    primaryTier: 'T2A',
    allowedTiers: ['T2A', 'T2B'],
    originNodeId: 'node_guanshan_shunxing',
    destinationNodeId: 'node_taitung_zhongxing_cluster',
    consignorZh: '鹿野高台紅烏龍製茶合作社',
    carrierBrandId: 'dongrong_freight',
    carrierNameZh: APPROVED_PARODY_BRANDS.dongrong_freight.nameZh,
    consignorCarrierLabel: formatConsignorCarrierPairing(
      '鹿野高台紅烏龍製茶合作社',
      'dongrong_freight',
    ),
    cargoSummaryZh: '鹿野高台春冬紅烏龍烘焙茶箱棧板 4 棧',
    totalCargoMassKg: 1480,
    timeLimitMinutes: 54,
    basePayoutNtd: 3600,
    maxAcousticBonusNtd: 520,
    unlocksDepotIds: [
      'depot_taitung_zhufeng',
      'depot_taitung_dongrong',
      'depot_taitung_seagull',
    ],
    dualZoneReefer: null,
    stops: [
      {
        stopIndex: 0,
        depotId: 'depot_luye_highland_tea_kiosk',
        nodeId: 'node_luye_highland_plateau',
        actionType: 'pickup',
        parcelCount: 64,
        cargoMassKg: 1480,
        foleyCueOnComplete: 'handtruck_roll',
      },
      {
        stopIndex: 1,
        depotId: 'depot_taitung_dongrong',
        nodeId: 'node_taitung_zhongxing_cluster',
        actionType: 'dropoff',
        parcelCount: 64,
        cargoMassKg: 1480,
        foleyCueOnComplete: 'pda_scan',
      },
    ],
  },

  'm10-taitung-south-gateway-cluster': {
    waveId: 'm10-taitung-south-gateway-cluster',
    titleZh: '台東南向轉運聚落多點串聯：中興路 → 中山路 → 傳廣智取店',
    primaryTier: 'T0',
    allowedTiers: ['T0', 'T1'],
    originNodeId: 'node_taitung_zhongxing_cluster',
    destinationNodeId: 'node_taitung_downtown_zhongshan',
    consignorZh: '台東鐵道文創選物商行',
    carrierBrandId: 'jupi_smart_locker',
    carrierNameZh: APPROVED_PARODY_BRANDS.jupi_smart_locker.nameZh,
    consignorCarrierLabel: formatConsignorCarrierPairing(
      '台東鐵道文創選物商行',
      'jupi_smart_locker',
    ),
    cargoSummaryZh: '市區快配小包與橘皮智取櫃門市包裹 26 件',
    totalCargoMassKg: 74,
    timeLimitMinutes: 25,
    basePayoutNtd: 1620,
    maxAcousticBonusNtd: 280,
    unlocksDepotIds: [
      'depot_taitung_lynxhome',
      'depot_taitung_jupi_chuanguang',
      'depot_fugang_island_coldchain_pier',
    ],
    dualZoneReefer: null,
    stops: [
      {
        stopIndex: 0,
        depotId: 'depot_taitung_zhufeng',
        nodeId: 'node_taitung_zhongxing_cluster',
        actionType: 'pickup',
        parcelCount: 26,
        cargoMassKg: 74,
        foleyCueOnComplete: 'pda_scan',
      },
      {
        stopIndex: 1,
        depotId: 'depot_taitung_lynxhome',
        nodeId: 'node_taitung_downtown_zhongshan',
        actionType: 'dropoff',
        parcelCount: 10,
        cargoMassKg: 32,
        foleyCueOnComplete: 'cod_chime',
      },
      {
        stopIndex: 2,
        depotId: 'depot_taitung_jupi_chuanguang',
        nodeId: 'node_taitung_downtown_zhongshan',
        actionType: 'locker_drop',
        parcelCount: 16,
        cargoMassKg: 42,
        foleyCueOnComplete: 'locker_clunk',
      },
    ],
  },

  'm10-fugang-island-ferry-coldchain': {
    waveId: 'm10-fugang-island-ferry-coldchain',
    titleZh: '離島雙溫層冷鏈補給：台東市區 → 富岡漁港綠島蘭嶼候船碼頭',
    primaryTier: 'T2B',
    allowedTiers: ['T2B'],
    originNodeId: 'node_taitung_downtown_zhongshan',
    destinationNodeId: 'node_fugang_harbor_pier',
    consignorZh: '綠島蘭嶼離島生鮮醫材補給聯社',
    carrierBrandId: 'taiwan_seagull_link',
    carrierNameZh: APPROVED_PARODY_BRANDS.taiwan_seagull_link.nameZh,
    consignorCarrierLabel: formatConsignorCarrierPairing(
      '綠島蘭嶼離島生鮮醫材補給聯社',
      'taiwan_seagull_link',
    ),
    cargoSummaryZh: '離島冷凍水產 (-18.0°C) 與冷藏鮮乳蔬果 (+3.5°C) 雙溫層貨櫃',
    totalCargoMassKg: 1820,
    timeLimitMinutes: 30,
    basePayoutNtd: 4400,
    maxAcousticBonusNtd: 650,
    unlocksDepotIds: ['depot_fugang_island_coldchain_pier'],
    dualZoneReefer: {
      frozenTargetC: -18.0,
      chilledTargetC: 3.5,
      allowedExcursionC: 1.5,
      compressorLoadKw: 3.4,
      shorePowerAtDestination: true,
    },
    stops: [
      {
        stopIndex: 0,
        depotId: 'depot_taitung_seagull',
        nodeId: 'node_taitung_zhongxing_cluster',
        actionType: 'pickup',
        parcelCount: 48,
        cargoMassKg: 1820,
        foleyCueOnComplete: 'door_close',
      },
      {
        stopIndex: 1,
        depotId: 'depot_fugang_island_coldchain_pier',
        nodeId: 'node_fugang_harbor_pier',
        actionType: 'coldchain_pier_handoff',
        parcelCount: 48,
        cargoMassKg: 1820,
        foleyCueOnComplete: 'shore_power_plug',
      },
    ],
  },
} as const;

export function getSouthernMissionWave(waveId: SouthernWaveId): SouthernMissionWaveSpec {
  return SOUTHERN_MISSION_WAVES[waveId];
}

export function listSouthernMissionWaves(): readonly SouthernMissionWaveSpec[] {
  return SOUTHERN_WAVE_IDS.map((id) => SOUTHERN_MISSION_WAVES[id]);
}

export interface PlanSouthCorridorTourOptions {
  readonly waveIds?: readonly SouthernWaveId[];
  readonly rainfallMmPerHr?: number;
  readonly includeEastCoastReturnToChenggong?: boolean;
}

/**
 * Deterministic South-Corridor Tour planner connecting the 4 Milestone 10 southern waves
 * (`池上 → 關山 → 鹿野高台 → 台東市 → 富岡漁港`) plus optional coastal loop return up `台11線` to `成功`.
 */
export function planSouthCorridorTour(
  options: PlanSouthCorridorTourOptions = {},
): SouthCorridorTourPlan {
  const waveSequence =
    options.waveIds !== undefined && options.waveIds.length > 0
      ? options.waveIds
      : SOUTHERN_WAVE_IDS;
  const rainfall = options.rainfallMmPerHr ?? 0;
  const includeReturn = options.includeEastCoastReturnToChenggong ?? true;

  const legs: SouthCorridorTourLeg[] = [];
  let totalDistanceKm = 0;
  let totalProjectedMinutes = 0;
  let totalProjectedBasePayoutNtd = 0;
  let maxCorridorGradePct = 0;

  for (let idx = 0; idx < waveSequence.length; idx += 1) {
    const waveId = waveSequence[idx];
    if (waveId === undefined) {
      continue;
    }
    const spec = SOUTHERN_MISSION_WAVES[waveId];

    // For Luye Highland climb wave, route explicitly via `node_luye_highland_plateau` so the
    // highland climb and downhill exhaust-brake descent are included in the tour path.
    let route = findCorridorRoute(spec.originNodeId, spec.destinationNodeId, 'fastest_eta');
    if (waveId === 'm10-luye-highland-tea-climb') {
      const climbLeg = findCorridorRoute(
        spec.originNodeId,
        'node_luye_highland_plateau',
        'fastest_eta',
      );
      const descentLeg = findCorridorRoute(
        'node_luye_highland_plateau',
        spec.destinationNodeId,
        'fastest_eta',
      );
      if (climbLeg !== null && descentLeg !== null) {
        route = {
          fromNodeId: spec.originNodeId,
          toNodeId: spec.destinationNodeId,
          nodeIds: [...climbLeg.nodeIds, ...descentLeg.nodeIds.slice(1)],
          segmentIds: [...climbLeg.segmentIds, ...descentLeg.segmentIds],
          totalDistanceKm: round2(climbLeg.totalDistanceKm + descentLeg.totalDistanceKm),
          maxAbsGradePct: Math.max(climbLeg.maxAbsGradePct, descentLeg.maxAbsGradePct),
          elevationGainM: round2(climbLeg.elevationGainM + descentLeg.elevationGainM),
          elevationDropM: round2(climbLeg.elevationDropM + descentLeg.elevationDropM),
          baseEtaMinutes: round2(climbLeg.baseEtaMinutes + descentLeg.baseEtaMinutes),
        };
      }
    }

    if (route === null) {
      continue;
    }

    const cargoLoad01 = Math.min(1, spec.totalCargoMassKg / 2000);
    const adjustedEtaMinutes = estimateCorridorEtaMinutes(route, {
      tier: spec.primaryTier,
      cargoLoad01,
      rainfallMmPerHr: rainfall,
      stopoverCount: spec.stops.length,
    });

    const shorePowerStopover =
      spec.dualZoneReefer !== null && spec.dualZoneReefer.shorePowerAtDestination;

    legs.push({
      orderIndex: idx,
      waveId: spec.waveId,
      tier: spec.primaryTier,
      consignorCarrierLabel: spec.consignorCarrierLabel,
      route,
      adjustedEtaMinutes,
      shorePowerStopover,
      projectedBasePayoutNtd: spec.basePayoutNtd,
    });

    totalDistanceKm += route.totalDistanceKm;
    totalProjectedMinutes += adjustedEtaMinutes;
    totalProjectedBasePayoutNtd += spec.basePayoutNtd;
    if (route.maxAbsGradePct > maxCorridorGradePct) {
      maxCorridorGradePct = route.maxAbsGradePct;
    }
  }

  let returnRoute = null;
  if (includeReturn) {
    const lastLeg = legs[legs.length - 1];
    const returnStartNode =
      lastLeg !== undefined ? lastLeg.route.toNodeId : 'node_fugang_harbor_pier';
    returnRoute = findCorridorRoute(returnStartNode, 'node_chenggong_south_link', 'fastest_eta');
    if (returnRoute !== null) {
      const returnTier: VehiclePowertrainTier =
        lastLeg !== undefined ? lastLeg.tier : 'T2B';
      const returnMinutes = estimateCorridorEtaMinutes(returnRoute, {
        tier: returnTier,
        cargoLoad01: 0.15,
        rainfallMmPerHr: rainfall,
        stopoverCount: 0,
      });
      totalDistanceKm += returnRoute.totalDistanceKm;
      totalProjectedMinutes += returnMinutes;
      if (returnRoute.maxAbsGradePct > maxCorridorGradePct) {
        maxCorridorGradePct = returnRoute.maxAbsGradePct;
      }
    }
  }

  return {
    tourId: includeReturn
      ? 'm10-south-corridor-grand-loop-chenggong'
      : 'm10-south-corridor-chishang-to-fugang',
    legs,
    includeEastCoastReturnToChenggong: includeReturn,
    returnRoute,
    totalDistanceKm: round2(totalDistanceKm),
    totalProjectedMinutes: round2(totalProjectedMinutes),
    totalProjectedBasePayoutNtd,
    maxCorridorGradePct: round2(maxCorridorGradePct),
  };
}
