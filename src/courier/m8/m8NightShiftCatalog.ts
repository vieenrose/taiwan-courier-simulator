import {
  HEAVY_COE_RIG_ALLOWED,
  HEAVY_COE_RIG_COUNT,
  NIGHT_WAVE_IDS,
  SAFE_PARODY_BRANDS,
} from './m8Types.ts';
import type { NightWaveId, NightWaveSpec, SafeParodyBrand } from './m8Types.ts';
import { normalizeClockMinutes } from './m8DualZoneThermalSim.ts';

export const NIGHT_SHIFT_OPEN_CLOCK_MIN = 1050 as const; // 17:30
export const NIGHT_SHIFT_CLOSE_CLOCK_MIN = 150 as const; // 02:30 next day

const NIGHT_SHIFT_WAVES: Readonly<Record<NightWaveId, NightWaveSpec>> = {
  chenggong_sashimi_evening: {
    waveId: 'chenggong_sashimi_evening',
    titleZhTw: '成功漁港傍晚生魚片競標直配班',
    operatorBrand: '山貓宅急送',
    corridorSummaryZhTw: '成功漁港拍賣場 → 東油加油站預冷 → 台11線東海岸夜間集配',
    dispatchClockMin: 1050, // 17:30
    deadlineClockMin: 1185, // 19:45
    shiftSpanLabel: '17:30–19:45',
    distanceKm: 28.4,
    peakGradePct: 4.5,
    traversesYuchangTunnel: false,
    recommendedVehicleTier: 'T2B_DUAL_ZONE_REEFER',
    precoolRequired: true,
    pvcCurtainRecommended: true,
    baseFreightNtd: 2150,
    onTimeColdBonusNtd: 387,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    stops: [
      {
        stopId: 'cg_stop_01_harbor_auction',
        sequence: 1,
        publicLandmarkZhTw: '成功漁港',
        consigneeParodyNameZhTw: '成功漁港山貓冷鏈集貨月台',
        brand: '山貓宅急送',
        elevationM: 6,
        windowOpenClockMin: 1050,
        windowCloseClockMin: 1095,
        frozenCargoKg: 260,
        chilledCargoKg: 310,
        cargoSummaryZhTw: '現流旗魚生魚片冷藏箱 (+3.5°C) 與急凍鬼頭刀魚柳 (-18.0°C)',
        expectedUnloadSec: 38,
      },
      {
        stopId: 'cg_stop_02_dongyou_precool',
        sequence: 2,
        publicLandmarkZhTw: '成功鎮台11線服務區',
        consigneeParodyNameZhTw: '東油加油站成功港岸電預冷島',
        brand: '東油加油站',
        elevationM: 14,
        windowOpenClockMin: 1080,
        windowCloseClockMin: 1135,
        frozenCargoKg: 0,
        chilledCargoKg: 95,
        cargoSummaryZhTw: '岸電快速預冷檢測與冰鮮海膽冷藏補給',
        expectedUnloadSec: 28,
      },
      {
        stopId: 'cg_stop_03_changbin_relay',
        sequence: 3,
        publicLandmarkZhTw: '台30線東段寧埔交匯口',
        consigneeParodyNameZhTw: '寧埔台灣海鷗通海岸冷藏中繼站',
        brand: '台灣海鷗通',
        elevationM: 22,
        windowOpenClockMin: 1125,
        windowCloseClockMin: 1185,
        frozenCargoKg: 180,
        chilledCargoKg: 220,
        cargoSummaryZhTw: '東海岸晚間生魚片分撥與急凍白蝦交接',
        expectedUnloadSec: 40,
      },
    ],
  },
  yuchang_night_crossing: {
    waveId: 'yuchang_night_crossing',
    titleZhTw: '台30玉長公路夜渡縱谷鮮魚專車',
    operatorBrand: '台灣海鷗通',
    corridorSummaryZhTw: '成功漁港 → 台30線玉長公路 (玉長隧道 2,660 m) → 玉里鎮公有市場',
    dispatchClockMin: 1170, // 19:30
    deadlineClockMin: 1320, // 22:00
    shiftSpanLabel: '19:30–22:00',
    distanceKm: 37.8,
    peakGradePct: 8.0,
    traversesYuchangTunnel: true,
    recommendedVehicleTier: 'T2B_DUAL_ZONE_REEFER',
    precoolRequired: true,
    pvcCurtainRecommended: true,
    baseFreightNtd: 2850,
    onTimeColdBonusNtd: 513,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    stops: [
      {
        stopId: 'yc_stop_01_chenggong_dock',
        sequence: 1,
        publicLandmarkZhTw: '成功漁港',
        consigneeParodyNameZhTw: '成功漁港海鷗急凍轉運倉',
        brand: '台灣海鷗通',
        elevationM: 5,
        windowOpenClockMin: 1170,
        windowCloseClockMin: 1210,
        frozenCargoKg: 340,
        chilledCargoKg: 280,
        cargoSummaryZhTw: '縱谷早市預備急凍鮪魚腹 (-18.0°C) 與冷藏生食魚冊 (+3.5°C)',
        expectedUnloadSec: 42,
      },
      {
        stopId: 'yc_stop_02_ingan_west_portal',
        sequence: 2,
        publicLandmarkZhTw: '台30線玉長公路安通段',
        consigneeParodyNameZhTw: '安通山貓縱谷冷鏈會車點',
        brand: '山貓宅急送',
        elevationM: 285,
        windowOpenClockMin: 1225,
        windowCloseClockMin: 1280,
        frozenCargoKg: 90,
        chilledCargoKg: 120,
        cargoSummaryZhTw: '溫泉旅宿生鮮冷盤直配',
        expectedUnloadSec: 34,
      },
      {
        stopId: 'yc_stop_03_yuli_public_market',
        sequence: 3,
        publicLandmarkZhTw: '玉里鎮公有市場',
        consigneeParodyNameZhTw: '玉里鎮公有市場竹風低溫鮮魚庫',
        brand: '竹風快運',
        elevationM: 142,
        windowOpenClockMin: 1265,
        windowCloseClockMin: 1320,
        frozenCargoKg: 250,
        chilledCargoKg: 160,
        cargoSummaryZhTw: '玉里鎮公有市場攤商夜間冷藏魚貨入庫',
        expectedUnloadSec: 44,
      },
    ],
  },
  hualien_harbor_dongdamen: {
    waveId: 'hualien_harbor_dongdamen',
    titleZhTw: '花蓮港急凍漁獲至東大門夜市外環冷鏈班',
    operatorBrand: '竹風快運',
    corridorSummaryZhTw: '花蓮港冷凍碼頭 → 東油加油站港區站 → 花蓮東大門夜市外環卸貨區',
    dispatchClockMin: 1230, // 20:30
    deadlineClockMin: 1395, // 23:15
    shiftSpanLabel: '20:30–23:15',
    distanceKm: 19.6,
    peakGradePct: 3.2,
    traversesYuchangTunnel: false,
    recommendedVehicleTier: 'T2B_DUAL_ZONE_REEFER',
    precoolRequired: true,
    pvcCurtainRecommended: true,
    baseFreightNtd: 2380,
    onTimeColdBonusNtd: 428,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    stops: [
      {
        stopId: 'hl_stop_01_harbor_cold_pier',
        sequence: 1,
        publicLandmarkZhTw: '花蓮港',
        consigneeParodyNameZhTw: '花蓮港竹風急凍碼頭三號倉',
        brand: '竹風快運',
        elevationM: 8,
        windowOpenClockMin: 1230,
        windowCloseClockMin: 1275,
        frozenCargoKg: 410,
        chilledCargoKg: 240,
        cargoSummaryZhTw: '急凍透抽與干貝 (-18.0°C) 及冰鮮九孔鮑 (+3.5°C)',
        expectedUnloadSec: 41,
      },
      {
        stopId: 'hl_stop_02_dongdamen_north_ring',
        sequence: 2,
        publicLandmarkZhTw: '花蓮東大門夜市',
        consigneeParodyNameZhTw: '花蓮東大門夜市北側山貓冷鏈補給格',
        brand: '山貓宅急送',
        elevationM: 16,
        windowOpenClockMin: 1285,
        windowCloseClockMin: 1345,
        frozenCargoKg: 220,
        chilledCargoKg: 150,
        cargoSummaryZhTw: '夜市海鮮燒烤攤急凍小卷與鮮蚵冷藏箱',
        expectedUnloadSec: 43,
      },
      {
        stopId: 'hl_stop_03_dongdamen_south_ring',
        sequence: 3,
        publicLandmarkZhTw: '花蓮東大門夜市',
        consigneeParodyNameZhTw: '花蓮東大門夜市南側海鷗冰品冷庫',
        brand: '台灣海鷗通',
        elevationM: 15,
        windowOpenClockMin: 1335,
        windowCloseClockMin: 1395,
        frozenCargoKg: 190,
        chilledCargoKg: 90,
        cargoSummaryZhTw: '夜市手作雪花冰磚 (-18.0°C) 與鮮果冷萃原汁 (+3.5°C)',
        expectedUnloadSec: 39,
      },
    ],
  },
  tai11a_midnight_dairy_loop: {
    waveId: 'tai11a_midnight_dairy_loop',
    titleZhTw: '台11甲光豐公路午夜髮夾彎與縱谷晨乳預置環線',
    operatorBrand: '山貓宅急送',
    corridorSummaryZhTw: '花蓮東大門外環 → 台11甲線光豐公路午夜越嶺 → 光復 → 池上晨乳預置倉',
    dispatchClockMin: 1395, // 23:15
    deadlineClockMin: 150, // 02:30 next day
    shiftSpanLabel: '23:15–02:30',
    distanceKm: 64.2,
    peakGradePct: 8.8,
    traversesYuchangTunnel: false,
    recommendedVehicleTier: 'T2B_DUAL_ZONE_REEFER',
    precoolRequired: true,
    pvcCurtainRecommended: true,
    baseFreightNtd: 3420,
    onTimeColdBonusNtd: 616,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    stops: [
      {
        stopId: 'gf_stop_01_dongdamen_midnight_hub',
        sequence: 1,
        publicLandmarkZhTw: '花蓮東大門夜市',
        consigneeParodyNameZhTw: '東大門外環山貓午夜冷鏈集貨站',
        brand: '山貓宅急送',
        elevationM: 18,
        windowOpenClockMin: 1395,
        windowCloseClockMin: 1435,
        frozenCargoKg: 230,
        chilledCargoKg: 350,
        cargoSummaryZhTw: '縱谷早班烘焙冷凍生麵團 (-18.0°C) 與鮮乳優格 (+3.5°C)',
        expectedUnloadSec: 36,
      },
      {
        stopId: 'gf_stop_02_tai11a_guangfu_cold_drop',
        sequence: 2,
        publicLandmarkZhTw: '台11甲線光復端交匯處',
        consigneeParodyNameZhTw: '光復竹風山海農產冷藏預置站',
        brand: '竹風快運',
        elevationM: 134,
        windowOpenClockMin: 20, // 00:20
        windowCloseClockMin: 85, // 01:25
        frozenCargoKg: 140,
        chilledCargoKg: 170,
        cargoSummaryZhTw: '光復晨間冰品原料與鮮乳配送箱',
        expectedUnloadSec: 37,
      },
      {
        stopId: 'gf_stop_03_chishang_morning_dairy',
        sequence: 3,
        publicLandmarkZhTw: '池上縱谷酪農冷鏈區',
        consigneeParodyNameZhTw: '池上海鷗晨曦酪農冷藏預置倉',
        brand: '台灣海鷗通',
        elevationM: 262,
        windowOpenClockMin: 95, // 01:35
        windowCloseClockMin: 150, // 02:30
        frozenCargoKg: 90,
        chilledCargoKg: 180,
        cargoSummaryZhTw: '池上清晨第一班冷藏鮮乳與急凍奶酪入庫',
        expectedUnloadSec: 40,
      },
    ],
  },
} as const;

export function listNightShiftWaves(): readonly NightWaveSpec[] {
  return NIGHT_WAVE_IDS.map((id) => NIGHT_SHIFT_WAVES[id]);
}

export function getNightShiftWaveById(waveId: NightWaveId): NightWaveSpec {
  return NIGHT_SHIFT_WAVES[waveId];
}

export function isClockWithinNightWindow(
  clockMin: number,
  openClockMin: number,
  closeClockMin: number,
): boolean {
  const c = normalizeClockMinutes(clockMin);
  const open = normalizeClockMinutes(openClockMin);
  const close = normalizeClockMinutes(closeClockMin);
  if (open <= close) {
    return c >= open && c <= close;
  }
  // Midnight wrap-around span (e.g., 23:15 -> 02:30)
  return c >= open || c <= close;
}

export function getActiveNightWavesAtClock(
  clockMin: number,
): readonly NightWaveSpec[] {
  return listNightShiftWaves().filter((wave) =>
    isClockWithinNightWindow(
      clockMin,
      wave.dispatchClockMin,
      wave.deadlineClockMin,
    ),
  );
}

export interface CatalogSafetyAuditResult {
  readonly waveCount: number;
  readonly allBrandsSafeParody: boolean;
  readonly heavyCoeRigAllowed: typeof HEAVY_COE_RIG_ALLOWED;
  readonly totalHeavyCoeRigCount: 0;
  readonly allWithinDuskNightWindow: boolean;
}

export function auditNightShiftCatalogSafety(): CatalogSafetyAuditResult {
  const waves = listNightShiftWaves();
  const allowedBrands = new Set<string>(SAFE_PARODY_BRANDS);
  let allBrandsSafe = true;
  let allNight = true;

  for (const wave of waves) {
    if (!allowedBrands.has(wave.operatorBrand)) {
      allBrandsSafe = false;
    }
    if (
      !isClockWithinNightWindow(
        wave.dispatchClockMin,
        NIGHT_SHIFT_OPEN_CLOCK_MIN,
        NIGHT_SHIFT_CLOSE_CLOCK_MIN,
      ) ||
      !isClockWithinNightWindow(
        wave.deadlineClockMin,
        NIGHT_SHIFT_OPEN_CLOCK_MIN,
        NIGHT_SHIFT_CLOSE_CLOCK_MIN,
      )
    ) {
      allNight = false;
    }
    if (wave.heavyCoeRigCount !== 0) {
      throw new Error('Heavy COE rig forbidden in courier M8 catalog');
    }
    for (const stop of wave.stops) {
      const brandCheck: SafeParodyBrand = stop.brand;
      if (!allowedBrands.has(brandCheck)) {
        allBrandsSafe = false;
      }
    }
  }

  return {
    waveCount: waves.length,
    allBrandsSafeParody: allBrandsSafe,
    heavyCoeRigAllowed: HEAVY_COE_RIG_ALLOWED,
    totalHeavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    allWithinDuskNightWindow: allNight,
  };
}
