import type {
  ActiveLandmarkContractFlags,
  ActiveLandmarkZoneEntry,
  LandmarkProximityResult,
  LandmarkSpec,
  LandmarkZoneId,
  Vec2XZ,
} from './types.ts';

export const LANDMARK_DEFAULT_CULL_RADIUS_M = 420 as const;

export const EAST_TAIWAN_M4_LANDMARKS: readonly LandmarkSpec[] = [
  {
    id: 'hualien_port',
    labelZhTw: '花蓮港紅燈塔與貨櫃碼頭',
    subtitleEn: 'Hualien Harbor Red Lighthouse & Container Pier',
    nearestDepotId: 'HUALIEN_MEILUN',
    partnerBrandId: 'gull_way',
    centerXZ: { x: 640, z: 480 },
    cullRadiusM: LANDMARK_DEFAULT_CULL_RADIUS_M,
    ambientAudioCueId: 'harbor_gulls',
    bonusSpecialty: 'harbor_priority',
    contractBonusMultiplier: 1.15,
  },
  {
    id: 'chishang_paddies',
    labelZhTw: '池上稻浪與奉茶樹景觀區',
    subtitleEn: 'Chishang Golden Paddy Waves & Tea-Offering Tree Vista',
    nearestDepotId: 'CHISHANG_FUXING',
    partnerBrandId: 'koowind',
    centerXZ: { x: -320, z: -8450 },
    cullRadiusM: LANDMARK_DEFAULT_CULL_RADIUS_M,
    ambientAudioCueId: 'paddy_wind',
    bonusSpecialty: 'agri_heavy',
    contractBonusMultiplier: 1.12,
  },
  {
    id: 'chenggong_harbor',
    labelZhTw: '成功漁港鏢旗魚拍賣低溫理貨場',
    subtitleEn: 'Chenggong Harpoon Billfish Auction & -18C Cold-Chain Staging Dock',
    nearestDepotId: 'CHENGGONG_HARBOR',
    partnerBrandId: 'lynx_home',
    centerXZ: { x: 1480, z: -11200 },
    cullRadiusM: LANDMARK_DEFAULT_CULL_RADIUS_M,
    ambientAudioCueId: 'fish_auction',
    bonusSpecialty: 'cold_chain_sashimi',
    contractBonusMultiplier: 1.25,
  },
] as const;

function cleanZero(value: number): number {
  return value === 0 ? 0 : value;
}

function matchesContractSpecialty(
  spec: LandmarkSpec,
  activeContract: ActiveLandmarkContractFlags | undefined,
): boolean {
  if (activeContract === undefined) {
    return false;
  }
  switch (spec.bonusSpecialty) {
    case 'harbor_priority':
      return activeContract.harborPriority === true;
    case 'agri_heavy':
      return activeContract.agriHeavy === true;
    case 'cold_chain_sashimi':
      return activeContract.coldChain === true;
  }
}

export function evaluateLandmarkProximity(
  posXZ: Vec2XZ,
  activeContract?: ActiveLandmarkContractFlags,
  landmarks: readonly LandmarkSpec[] = EAST_TAIWAN_M4_LANDMARKS,
): LandmarkProximityResult {
  const px = Number.isFinite(posXZ.x) ? posXZ.x : 0;
  const pz = Number.isFinite(posXZ.z) ? posXZ.z : 0;

  let overallNearestId: LandmarkZoneId | null = null;
  let overallNearestDistM = Number.POSITIVE_INFINITY;

  const activeMatches: ActiveLandmarkZoneEntry[] = [];

  for (const spec of landmarks) {
    const distM = cleanZero(Math.hypot(px - spec.centerXZ.x, pz - spec.centerXZ.z));
    if (distM < overallNearestDistM) {
      overallNearestDistM = distM;
      overallNearestId = spec.id;
    }
    if (distM <= spec.cullRadiusM) {
      activeMatches.push({
        id: spec.id,
        distanceM: distM,
        spec,
      });
    }
  }

  activeMatches.sort((a, b) => a.distanceM - b.distanceM);

  const activeZoneIds: LandmarkZoneId[] = activeMatches.map((entry) => entry.id);
  const primaryActive = activeMatches[0];
  const shouldEnableZoneMap = primaryActive !== undefined;

  let bonusMultiplier = 1.0;
  if (primaryActive !== undefined && matchesContractSpecialty(primaryActive.spec, activeContract)) {
    bonusMultiplier = primaryActive.spec.contractBonusMultiplier;
  }

  return {
    activeZones: activeMatches,
    activeZoneIds,
    nearestLandmarkId: primaryActive !== undefined ? primaryActive.id : overallNearestId,
    distanceM: primaryActive !== undefined ? primaryActive.distanceM : overallNearestDistM,
    shouldEnableZoneMap,
    ambientAudioCueId: primaryActive !== undefined ? primaryActive.spec.ambientAudioCueId : null,
    bonusMultiplier,
  };
}
