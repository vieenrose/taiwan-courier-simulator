/**
 * Taiwan Courier Simulator (台灣宅配模擬器) — v1.1-dev Milestone 7
 * v1.0.1 Polish Contracts (Star Rating Cap, 1P Cockpit Pill Auto-Hide, Odometer Baseline) & 3 M7 Missions.
 */

import {
  BRAKE_THERMAL_FADE_TEMP_C,
  CLEAN_SHIFT_MAX_STARS,
  DRIVING_PILL_DOM_SELECTOR,
  ODOMETER_BASELINE_SUFFIX_ZH,
  SAFE_PARODY_FUEL_BRAND_ID,
  VIOLATION_STAR_RATING_CAP,
  type CockpitHudVisibilityInput,
  type CockpitHudVisibilityPolicy,
  type EastTaiwanDepotId,
  type FleetVehicleTier,
  type MountainCrossingCorridorId,
  type MountainCrossingMissionId,
  type MountainCrossingMissionSpec,
  type MountainMissionCompletionInput,
  type MountainMissionCompletionResult,
  type ShiftStarRatingCapInput,
  type ShiftStarRatingResult,
} from './contracts.ts';

function clamp(value: number, min: number, max: number): number {
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

/**
 * Computes shift star rating (`1.0`..`5.0` in `0.5` increments), strictly capping at `<= 4.5`
 * whenever `breachPenaltyNtd > 0` or `tunnelViolationsCount > 0`.
 */
export function computeCappedShiftStarRating(
  input: ShiftStarRatingCapInput,
): ShiftStarRatingResult {
  const totalStops = Math.max(1, input.totalStops);
  const onTimeRatio = clamp(input.onTimeStops / totalStops, 0, 1);
  const integrityRatio = clamp(input.cargoIntegrityPct / 100, 0, 1);

  const weightedScore01 = onTimeRatio * 0.65 + integrityRatio * 0.35;
  const rawStars = 1.0 + weightedScore01 * 4.0;
  const uncappedStars = clamp(Math.round(rawStars * 2) / 2, 1.0, CLEAN_SHIFT_MAX_STARS);

  const breachPenaltyNtd = Math.max(0, input.breachPenaltyNtd);
  const tunnelViolationsCount = Math.max(0, Math.trunc(input.tunnelViolationsCount));

  const hasViolationCap = breachPenaltyNtd > 0 || tunnelViolationsCount > 0;
  const maxAllowedStars = hasViolationCap ? VIOLATION_STAR_RATING_CAP : CLEAN_SHIFT_MAX_STARS;
  const finalStars = Math.min(uncappedStars, maxAllowedStars);
  const isCappedByViolation = hasViolationCap;

  let summaryZh = `班次評等 ${finalStars.toFixed(1)} 星（準點率 ${Math.round(onTimeRatio * 100)}%，貨件完整度 ${Math.round(integrityRatio * 100)}%）。`;
  if (hasViolationCap) {
    const reasons: string[] = [];
    if (breachPenaltyNtd > 0) {
      reasons.push(`違約扣款 NT$ ${breachPenaltyNtd}`);
    }
    if (tunnelViolationsCount > 0) {
      reasons.push(`隧道違規 ${tunnelViolationsCount} 次`);
    }
    summaryZh = `因發生${reasons.join('與')}，班次最高星等上限鎖定為 ${VIOLATION_STAR_RATING_CAP.toFixed(1)} 星（實得 ${finalStars.toFixed(1)} 星）。`;
  }

  return Object.freeze({
    uncappedStars,
    finalStars,
    maxAllowedStars,
    isCappedByViolation,
    breachPenaltyNtd,
    tunnelViolationsCount,
    summaryZh,
  });
}

/**
 * Resolves `#courierDrivingPill` HUD visibility across camera perspectives.
 * Auto-hides `#courierDrivingPill` in `cockpit_1p` mode so the full LHD steering hub
 * and diegetic instrument cluster LCD render cleanly without overlay occlusion.
 */
export function resolveCockpitHudVisibility(
  input: CockpitHudVisibilityInput,
): CockpitHudVisibilityPolicy {
  const shiftActive = input.isDrivingShiftActive ?? true;

  if (input.cameraMode === 'cockpit_1p') {
    return Object.freeze({
      cameraMode: input.cameraMode,
      drivingPillSelector: DRIVING_PILL_DOM_SELECTOR,
      showDrivingPill: false,
      drivingPillCssDisplay: 'none',
      showDiegeticSteeringHubReadout: true,
      steeringHubFullyUnoccluded: true,
      reasonZh: '第一人稱駕駛艙視角自動隱藏 #courierDrivingPill，完整呈現方向盤輪轂與原車液晶儀表。',
    });
  }

  if (input.cameraMode === 'depot_orbit' && !shiftActive) {
    return Object.freeze({
      cameraMode: input.cameraMode,
      drivingPillSelector: DRIVING_PILL_DOM_SELECTOR,
      showDrivingPill: false,
      drivingPillCssDisplay: 'none',
      showDiegeticSteeringHubReadout: false,
      steeringHubFullyUnoccluded: true,
      reasonZh: '營業所環景待機模式隱藏行車膠囊列。',
    });
  }

  return Object.freeze({
    cameraMode: input.cameraMode,
    drivingPillSelector: DRIVING_PILL_DOM_SELECTOR,
    showDrivingPill: true,
    drivingPillCssDisplay: 'flex',
    showDiegeticSteeringHubReadout: false,
    steeringHubFullyUnoccluded: true,
    reasonZh: '外部行車視角啟用 #courierDrivingPill 懸浮行車資訊膠囊列。',
  });
}

function formatThousands(intPart: string): string {
  let out = '';
  let count = 0;
  for (let i = intPart.length - 1; i >= 0; i -= 1) {
    if (count > 0 && count % 3 === 0) {
      out = `,${out}`;
    }
    out = `${intPart[i]!}${out}`;
    count += 1;
  }
  return out;
}

/**
 * Formats odometer kilometer readout with explicit fleet handover baseline disclosure `(含車隊移交里程)`.
 */
export function formatOdometerBaselineLabel(
  odometerKm: number,
  options?: { readonly decimals?: number },
): string {
  const safeKm = Number.isFinite(odometerKm) && odometerKm > 0 ? odometerKm : 0;
  const decimals = clamp(Math.trunc(options?.decimals ?? 1), 0, 2);
  const fixed = safeKm.toFixed(decimals);
  const parts = fixed.split('.');
  const intFormatted = formatThousands(parts[0] ?? '0');
  const numericStr =
    decimals > 0 && parts[1] !== undefined ? `${intFormatted}.${parts[1]}` : intFormatted;
  return `${numericStr} km ${ODOMETER_BASELINE_SUFFIX_ZH}`;
}

const MISSION_TA30: MountainCrossingMissionSpec = Object.freeze({
  missionId: 'M7_TA30_YULI_CHENGGONG_LOOP',
  titleZh: '玉長穿山越嶺港埠快配',
  subtitleZh: '玉里中山營業所 ↔ 台30線玉長隧道（2,660m）↔ 成功漁港營業所',
  clientBrandId: 'lynx_home',
  refuelPartnerBrandId: SAFE_PARODY_FUEL_BRAND_ID,
  originDepotId: 'YULI_ZHONGSHAN',
  destinationDepotId: 'CHENGGONG_HARBOR',
  intermediateDepotIds: Object.freeze<readonly EastTaiwanDepotId[]>([]),
  requiredCorridorIds: Object.freeze<readonly MountainCrossingCorridorId[]>([
    'TA30_YUCHANG_CROSSING',
  ]),
  recommendedVehicleTier: 'TIER_1_COMPACT_VAN',
  allowedVehicleTiers: Object.freeze<readonly FleetVehicleTier[]>([
    'TIER_1_COMPACT_VAN',
    'TIER_2A_BOX_3T5',
    'TIER_2B_REEFER_DUAL',
  ]),
  targetSlaMinutes: 52,
  basePayoutNtd: 3600,
  mountainHazardBonusNtd: 750,
  requiresReeferColdChain: false,
  forbidBrakeThermalFade: true,
  notesZh: '穿越玉長隧道須全程開啟頭燈、遵守 50 km/h 速限與禁止變換車道規定。',
});

const MISSION_TA11A: MountainCrossingMissionSpec = Object.freeze({
  missionId: 'M7_TA11A_GUANGFU_FENGBIN_EXPRESS',
  titleZh: '光豐海岸山脈髮夾彎急件',
  subtitleZh: '光復糖廠營業所 → 台11甲光豐公路（19.2km）→ 吉安中正營業所',
  clientBrandId: 'jupi_smartbox',
  refuelPartnerBrandId: SAFE_PARODY_FUEL_BRAND_ID,
  originDepotId: 'GUANGFU_SUGAR',
  destinationDepotId: 'JIAN_ZHONGZHENG',
  intermediateDepotIds: Object.freeze<readonly EastTaiwanDepotId[]>([]),
  requiredCorridorIds: Object.freeze<readonly MountainCrossingCorridorId[]>([
    'TA11A_GUANGFENG_CROSSING',
  ]),
  recommendedVehicleTier: 'TIER_2A_BOX_3T5',
  allowedVehicleTiers: Object.freeze<readonly FleetVehicleTier[]>([
    'TIER_0_SCOOTER_125',
    'TIER_1_COMPACT_VAN',
    'TIER_2A_BOX_3T5',
  ]),
  targetSlaMinutes: 88,
  basePayoutNtd: 4200,
  mountainHazardBonusNtd: 950,
  requiresReeferColdChain: false,
  forbidBrakeThermalFade: true,
  notesZh: '光豐公路連續髮夾彎坡度達 8.8%，東側下坡請善用 D1／D2／L 檔引擎煞車避免熱衰退。',
});

const MISSION_RING: MountainCrossingMissionSpec = Object.freeze({
  missionId: 'M7_FULL_COAST_VALLEY_RING',
  titleZh: '花東縱谷海岸雙越嶺冷鏈大環線',
  subtitleZh: '花蓮美崙 → 光復 → 玉里 → 台30玉長 → 成功漁港 → 台11甲光豐 → 花蓮美崙',
  clientBrandId: 'gull_way',
  refuelPartnerBrandId: SAFE_PARODY_FUEL_BRAND_ID,
  originDepotId: 'HUALIEN_MEILUN',
  destinationDepotId: 'HUALIEN_MEILUN',
  intermediateDepotIds: Object.freeze<readonly EastTaiwanDepotId[]>([
    'GUANGFU_SUGAR',
    'YULI_ZHONGSHAN',
    'CHENGGONG_HARBOR',
  ]),
  requiredCorridorIds: Object.freeze<readonly MountainCrossingCorridorId[]>([
    'TA30_YUCHANG_CROSSING',
    'TA11A_GUANGFENG_CROSSING',
  ]),
  recommendedVehicleTier: 'TIER_2B_REEFER_DUAL',
  allowedVehicleTiers: Object.freeze<readonly FleetVehicleTier[]>(['TIER_2B_REEFER_DUAL']),
  targetSlaMinutes: 245,
  basePayoutNtd: 9800,
  mountainHazardBonusNtd: 2400,
  requiresReeferColdChain: true,
  forbidBrakeThermalFade: true,
  notesZh: '雙溫層生鮮漁獲冷鏈環線，沿途可於東油加油站補給並保持冷機運轉。',
});

export const M7_MOUNTAIN_CROSSING_MISSIONS: Readonly<
  Record<MountainCrossingMissionId, MountainCrossingMissionSpec>
> = Object.freeze({
  M7_TA30_YULI_CHENGGONG_LOOP: MISSION_TA30,
  M7_TA11A_GUANGFU_FENGBIN_EXPRESS: MISSION_TA11A,
  M7_FULL_COAST_VALLEY_RING: MISSION_RING,
});

export function getMountainCrossingMissionSpec(
  missionId: MountainCrossingMissionId,
): MountainCrossingMissionSpec {
  return M7_MOUNTAIN_CROSSING_MISSIONS[missionId];
}

export function listMountainCrossingMissions(): readonly MountainCrossingMissionSpec[] {
  return Object.freeze([MISSION_TA30, MISSION_TA11A, MISSION_RING]);
}

export function evaluateMountainMissionCompletion(
  missionId: MountainCrossingMissionId,
  input: MountainMissionCompletionInput,
): MountainMissionCompletionResult {
  const spec = M7_MOUNTAIN_CROSSING_MISSIONS[missionId];
  const failureReasonsZh: string[] = [];

  if (!spec.allowedVehicleTiers.includes(input.vehicleTierUsed)) {
    failureReasonsZh.push(`使用車型 ${input.vehicleTierUsed} 不符合任務指定車隊級距`);
  }

  for (const requiredCorridor of spec.requiredCorridorIds) {
    if (!input.traversedCorridorIds.includes(requiredCorridor)) {
      failureReasonsZh.push(`未完成指定越嶺路段 ${requiredCorridor}`);
    }
  }

  if (input.cargoIntegrityPct < 60) {
    failureReasonsZh.push(`貨件完整度過低（${input.cargoIntegrityPct}% < 60%）`);
  }

  if (spec.requiresReeferColdChain && input.reeferMaintained === false) {
    failureReasonsZh.push('雙溫層冷鏈中斷導致溫控失效');
  }

  if (spec.forbidBrakeThermalFade && input.peakBrakeTempC >= BRAKE_THERMAL_FADE_TEMP_C) {
    failureReasonsZh.push(
      `下坡煞車溫度達 ${input.peakBrakeTempC}°C 觸發熱衰退（上限 ${BRAKE_THERMAL_FADE_TEMP_C}°C）`,
    );
  }

  const onTime = input.elapsedMinutes <= spec.targetSlaMinutes;
  const totalStops = spec.intermediateDepotIds.length + 1;
  const onTimeStops = onTime ? totalStops : Math.max(0, totalStops - 1);

  const starRating = computeCappedShiftStarRating({
    totalStops,
    onTimeStops,
    cargoIntegrityPct: input.cargoIntegrityPct,
    breachPenaltyNtd: input.breachPenaltyNtd,
    tunnelViolationsCount: input.tunnelViolationsCount,
  });

  const completed = failureReasonsZh.length === 0;
  const hazardBonus =
    completed && onTime && input.peakBrakeTempC < BRAKE_THERMAL_FADE_TEMP_C
      ? spec.mountainHazardBonusNtd
      : 0;
  const grossPayout = completed ? spec.basePayoutNtd + hazardBonus : 0;
  const deductions = Math.max(0, input.breachPenaltyNtd) + Math.max(0, input.tunnelFineNtd);
  const netPayoutNtd = Math.max(0, grossPayout - deductions);

  return Object.freeze({
    missionId,
    completed,
    failureReasonsZh: Object.freeze(failureReasonsZh),
    onTime,
    netPayoutNtd,
    starRating,
  });
}
