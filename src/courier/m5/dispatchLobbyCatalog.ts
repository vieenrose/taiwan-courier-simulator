import {
  EAST_TAIWAN_DEPOT_IDS,
  FLEET_VEHICLE_TIERS,
  LANDMARK_ZONE_CENTERS,
  LANDMARK_ZONE_IDS,
  type CareerSavePayloadV1,
  type EastTaiwanDepotId,
  type FleetVehicleTier,
  type LandmarkTourPreset,
  type LandmarkZoneId,
  type LandmarkZoneManifestSync,
  type LobbyHubCard,
  type ResolvedLobbyLaunch,
  type ShiftLobbySelection,
} from './contracts.ts';

export const DISPATCH_LOBBY_HUB_CARDS: readonly LobbyHubCard[] = Object.freeze([
  Object.freeze({
    depotId: 'HUALIEN_MEILUN',
    hubNameZh: '花蓮美崙營業所',
    townshipZh: '花蓮縣花蓮市',
    primaryHighway: '台9線',
    streetAnchorsZh: Object.freeze([
      '花蓮市美崙工業區美工九街5號',
      '花蓮市美崙工業區美工路55號',
      '花蓮市中美路398號',
    ]),
    recommendedShiftIds: Object.freeze([
      'shift_hualien_meilun_morning_b2c',
      'shift_hualien_port_intermodal',
    ]),
    defaultVehicleTier: 'TIER_1_COMPACT_VAN',
    requiredReputation: 0,
    unlockTierRequirement: 'TIER_1_COMPACT_VAN',
    primaryBrandId: 'lynx_home',
    spawnXZ: Object.freeze({ x: 320, z: 360 }),
  }),
  Object.freeze({
    depotId: 'JIAN_ZHONGZHENG',
    hubNameZh: '吉安中正營業所',
    townshipZh: '花蓮縣吉安鄉',
    primaryHighway: '台9線',
    streetAnchorsZh: Object.freeze([
      '吉安鄉南海十街142號',
      '吉安鄉中山路三段415號',
    ]),
    recommendedShiftIds: Object.freeze([
      'shift_jian_alley_express',
      'shift_jian_smartbox_replenish',
    ]),
    defaultVehicleTier: 'TIER_0_SCOOTER_125',
    requiredReputation: 0,
    unlockTierRequirement: 'TIER_0_SCOOTER_125',
    primaryBrandId: 'jupi_smartbox',
    spawnXZ: Object.freeze({ x: 120, z: -650 }),
  }),
  Object.freeze({
    depotId: 'GUANGFU_SUGAR',
    hubNameZh: '光復糖廠營業所',
    townshipZh: '花蓮縣光復鄉',
    primaryHighway: '台9線',
    streetAnchorsZh: Object.freeze([
      '光復鄉大安村中興路293號',
      '光復鄉中正路一段124號',
    ]),
    recommendedShiftIds: Object.freeze([
      'shift_guangfu_cvs_corridor',
      'shift_guangfu_fengbin_cross',
    ]),
    defaultVehicleTier: 'TIER_1_COMPACT_VAN',
    requiredReputation: 0,
    unlockTierRequirement: 'TIER_1_COMPACT_VAN',
    primaryBrandId: 'mart_8_12',
    spawnXZ: Object.freeze({ x: -120, z: -3400 }),
  }),
  Object.freeze({
    depotId: 'RUISUI_STATION',
    hubNameZh: '瑞穗車站營業所',
    townshipZh: '花蓮縣瑞穗鄉',
    primaryHighway: '台9線',
    streetAnchorsZh: Object.freeze([
      '瑞穗鄉中正南路一段120號',
    ]),
    recommendedShiftIds: Object.freeze([
      'shift_ruisui_orchard_parcel',
      'shift_hua64_coastal_shuttle',
    ]),
    defaultVehicleTier: 'TIER_1_COMPACT_VAN',
    requiredReputation: 15,
    unlockTierRequirement: 'TIER_1_COMPACT_VAN',
    primaryBrandId: 'gull_way',
    spawnXZ: Object.freeze({ x: -210, z: -5200 }),
  }),
  Object.freeze({
    depotId: 'YULI_ZHONGSHAN',
    hubNameZh: '玉里中山營業所',
    townshipZh: '花蓮縣玉里鎮',
    primaryHighway: '台9線',
    streetAnchorsZh: Object.freeze([
      '玉里鎮興國路一段150號・230號',
      '玉里鎮中華路425之1號',
      '玉里鎮中山路二段86號',
    ]),
    recommendedShiftIds: Object.freeze([
      'shift_yuli_trunk_3t5_cage',
      'shift_yuchang_tunnel_transfer',
    ]),
    defaultVehicleTier: 'TIER_2A_BOX_3T5',
    requiredReputation: 25,
    unlockTierRequirement: 'TIER_2A_BOX_3T5',
    primaryBrandId: 'tung_jung',
    spawnXZ: Object.freeze({ x: -260, z: -6900 }),
  }),
  Object.freeze({
    depotId: 'CHISHANG_FUXING',
    hubNameZh: '池上復興營業所',
    townshipZh: '台東縣池上鄉',
    primaryHighway: '台9線',
    streetAnchorsZh: Object.freeze([
      '池上鄉中山路201號',
      '池上鄉中東三路32號',
    ]),
    recommendedShiftIds: Object.freeze([
      'shift_chishang_rice_harvest_box',
      'shift_valley_postal_dispatch',
    ]),
    defaultVehicleTier: 'TIER_2A_BOX_3T5',
    requiredReputation: 35,
    unlockTierRequirement: 'TIER_2A_BOX_3T5',
    primaryBrandId: 'formosa_post',
    spawnXZ: Object.freeze({ x: -300, z: -8320 }),
  }),
  Object.freeze({
    depotId: 'CHENGGONG_HARBOR',
    hubNameZh: '成功漁港營業所',
    townshipZh: '台東縣成功鎮',
    primaryHighway: '台11線',
    streetAnchorsZh: Object.freeze([
      '成功鎮三仙里芝田路5之3號',
      '成功鎮中華路77號',
    ]),
    recommendedShiftIds: Object.freeze([
      'shift_chenggong_billfish_reefer',
      'shift_tai11_coastal_coldchain',
    ]),
    defaultVehicleTier: 'TIER_2B_REEFER_DUAL',
    requiredReputation: 45,
    unlockTierRequirement: 'TIER_2B_REEFER_DUAL',
    primaryBrandId: 'wind_grid',
    spawnXZ: Object.freeze({ x: 1460, z: -11080 }),
  }),
]);

export const LANDMARK_TOUR_PRESETS: readonly LandmarkTourPreset[] = Object.freeze([
  Object.freeze({
    landmarkId: 'hualien_port',
    headerZh: '花蓮港碼頭貨櫃聯運調度',
    subtitleZh: '東堤燈塔與橋式起重機岸邊調度專區',
    highway: '台11線',
    centerXZ: LANDMARK_ZONE_CENTERS.hualien_port,
    cullRadiusM: 420,
    recommendedTier: 'TIER_2A_BOX_3T5',
    showcaseStopsZh: Object.freeze([
      '花蓮港貨櫃集散站',
      '花蓮市美崙工業區美工九街5號',
      '花蓮市中美路398號',
    ]),
  }),
  Object.freeze({
    landmarkId: 'chishang_paddies',
    headerZh: '台9 縱谷池上稻浪農產專線',
    subtitleZh: '錦園田間道路與奉茶樹稻浪產地直送',
    highway: '台9線',
    centerXZ: LANDMARK_ZONE_CENTERS.chishang_paddies,
    cullRadiusM: 420,
    recommendedTier: 'TIER_1_COMPACT_VAN',
    showcaseStopsZh: Object.freeze([
      '池上稻浪奉茶樹農產集貨點',
      '池上鄉中山路201號',
      '池上鄉中東三路32號',
    ]),
  }),
  Object.freeze({
    landmarkId: 'chenggong_harbor',
    headerZh: '台11 成功漁港鮮魚冷鏈專線',
    subtitleZh: '新港旗魚拍賣場雙溫層冷藏低溫直配',
    highway: '台11線',
    centerXZ: LANDMARK_ZONE_CENTERS.chenggong_harbor,
    cullRadiusM: 420,
    recommendedTier: 'TIER_2B_REEFER_DUAL',
    showcaseStopsZh: Object.freeze([
      '成功漁港旗魚拍賣冷鏈月台',
      '成功鎮三仙里芝田路5之3號',
      '成功鎮中華路77號',
    ]),
  }),
]);

export function getDispatchLobbyHubCatalog(): readonly LobbyHubCard[] {
  return DISPATCH_LOBBY_HUB_CARDS;
}

export function getLobbyHubCardById(
  depotId: EastTaiwanDepotId,
): LobbyHubCard | undefined {
  return DISPATCH_LOBBY_HUB_CARDS.find((card) => card.depotId === depotId);
}

export function getLandmarkTourPresets(): readonly LandmarkTourPreset[] {
  return LANDMARK_TOUR_PRESETS;
}

export function getLandmarkTourPresetById(
  landmarkId: LandmarkZoneId,
): LandmarkTourPreset | undefined {
  return LANDMARK_TOUR_PRESETS.find((p) => p.landmarkId === landmarkId);
}

export function syncManifestToZone(
  zoneOrStopHint: string,
): LandmarkZoneManifestSync {
  const hint = zoneOrStopHint.trim();
  const lower = hint.toLowerCase();
  const upper = hint.toUpperCase();

  if (
    lower === 'hualien_port' ||
    hint.includes('花蓮港') ||
    lower.includes('hualien_port')
  ) {
    return Object.freeze({
      zoneKey: 'hualien_port',
      headerZh: '花蓮港碼頭貨櫃聯運調度',
      corridorLabelZh: '台11線花蓮港聯外走廊',
      activeBrandId: 'tung_jung',
      centerXZ: LANDMARK_ZONE_CENTERS.hualien_port,
      stops: Object.freeze([
        Object.freeze({
          stopId: 'stop_hualien_port_gantry_1',
          labelZh: '花蓮港橋式起重機岸邊集貨區',
          addressZh: '花蓮市港口路碼頭聯運區1號',
          brandId: 'tung_jung' as const,
        }),
        Object.freeze({
          stopId: 'stop_hualien_meilun_anchor_1',
          labelZh: '美崙工業區物流中心',
          addressZh: '花蓮市美崙工業區美工九街5號',
          brandId: 'lynx_home' as const,
        }),
        Object.freeze({
          stopId: 'stop_hualien_zhongmei_cvs',
          labelZh: '花蓮中美全鄰門市',
          addressZh: '花蓮市中美路398號',
          brandId: 'all_neighbor' as const,
        }),
      ]),
    });
  }

  if (
    lower === 'chishang_paddies' ||
    hint.includes('池上稻浪') ||
    (hint.includes('池上') && upper !== 'CHISHANG_FUXING') ||
    lower.includes('chishang_paddies')
  ) {
    return Object.freeze({
      zoneKey: 'chishang_paddies',
      headerZh: '台9 縱谷池上稻浪農產專線',
      corridorLabelZh: '台9線花東縱谷池上段',
      activeBrandId: 'formosa_post',
      centerXZ: LANDMARK_ZONE_CENTERS.chishang_paddies,
      stops: Object.freeze([
        Object.freeze({
          stopId: 'stop_chishang_tea_tree_1',
          labelZh: '池上奉茶樹稻浪農產集貨站',
          addressZh: '池上鄉錦園田間稻浪專區1號',
          brandId: 'formosa_post' as const,
        }),
        Object.freeze({
          stopId: 'stop_chishang_zhongshan_201',
          labelZh: '池上中山8-12門市',
          addressZh: '池上鄉中山路201號',
          brandId: 'mart_8_12' as const,
        }),
        Object.freeze({
          stopId: 'stop_chishang_zhongdong_32',
          labelZh: '池上中東農會契作倉',
          addressZh: '池上鄉中東三路32號',
          brandId: 'lynx_home' as const,
        }),
      ]),
    });
  }

  if (
    lower === 'chenggong_harbor' ||
    hint.includes('成功漁港') ||
    (lower.includes('chenggong') && upper !== 'CHENGGONG_HARBOR')
  ) {
    return Object.freeze({
      zoneKey: 'chenggong_harbor',
      headerZh: '台11 成功漁港鮮魚冷鏈專線',
      corridorLabelZh: '台11線東海岸成功新港段',
      activeBrandId: 'wind_grid',
      centerXZ: LANDMARK_ZONE_CENTERS.chenggong_harbor,
      stops: Object.freeze([
        Object.freeze({
          stopId: 'stop_chenggong_billfish_pier',
          labelZh: '成功漁港旗魚拍賣冷鏈月台',
          addressZh: '成功鎮港邊路新港漁市1號',
          brandId: 'wind_grid' as const,
        }),
        Object.freeze({
          stopId: 'stop_chenggong_zhitian_depot',
          labelZh: '成功三仙冷鏈轉運站',
          addressZh: '成功鎮三仙里芝田路5之3號',
          brandId: 'lynx_home' as const,
        }),
        Object.freeze({
          stopId: 'stop_chenggong_zhonghua_77',
          labelZh: '成功中華好客來門市',
          addressZh: '成功鎮中華路77號',
          brandId: 'lucky_haoke' as const,
        }),
      ]),
    });
  }

  if (
    hint.includes('光復中正門市') ||
    lower === 'guangfu_zhongzheng_cvs' ||
    upper === 'GUANGFU_CVS_BAY'
  ) {
    return Object.freeze({
      zoneKey: 'guangfu_zhongzheng_cvs',
      headerZh: '台9 光復中正門市超商智取專線',
      corridorLabelZh: '台9線光復市區商街段',
      activeBrandId: 'mart_8_12',
      centerXZ: Object.freeze({ x: 85, z: -3260 }),
      stops: Object.freeze([
        Object.freeze({
          stopId: 'stop_guangfu_zhongzheng_cvs',
          labelZh: '光復中正門市',
          addressZh: '光復鄉中正路一段124號',
          brandId: 'mart_8_12' as const,
        }),
        Object.freeze({
          stopId: 'stop_guangfu_jupi_smartbox',
          labelZh: '光復中正橘皮智取店',
          addressZh: '光復鄉中正路一段128號',
          brandId: 'jupi_smartbox' as const,
        }),
        Object.freeze({
          stopId: 'stop_guangfu_sugar_depot',
          labelZh: '光復糖廠營業所',
          addressZh: '光復鄉大安村中興路293號',
          brandId: 'lynx_home' as const,
        }),
      ]),
    });
  }

  for (const card of DISPATCH_LOBBY_HUB_CARDS) {
    if (card.depotId === upper || hint.includes(card.hubNameZh)) {
      if (card.depotId === 'CHENGGONG_HARBOR') {
        return Object.freeze({
          zoneKey: 'CHENGGONG_HARBOR',
          headerZh: '台11 成功漁港鮮魚冷鏈專線',
          corridorLabelZh: `${card.primaryHighway}${card.townshipZh}段`,
          activeBrandId: card.primaryBrandId,
          centerXZ: card.spawnXZ,
          stops: Object.freeze(
            card.streetAnchorsZh.map((addr, idx) =>
              Object.freeze({
                stopId: `stop_${card.depotId.toLowerCase()}_${idx + 1}`,
                labelZh: `${card.hubNameZh}站點 ${idx + 1}`,
                addressZh: addr,
                brandId: card.primaryBrandId,
              }),
            ),
          ),
        });
      }
      return Object.freeze({
        zoneKey: card.depotId,
        headerZh: `${card.primaryHighway} ${card.hubNameZh}區域配送專線`,
        corridorLabelZh: `${card.primaryHighway}${card.townshipZh}段`,
        activeBrandId: card.primaryBrandId,
        centerXZ: card.spawnXZ,
        stops: Object.freeze(
          card.streetAnchorsZh.map((addr, idx) =>
            Object.freeze({
              stopId: `stop_${card.depotId.toLowerCase()}_${idx + 1}`,
              labelZh: `${card.hubNameZh}站點 ${idx + 1}`,
              addressZh: addr,
              brandId: card.primaryBrandId,
            }),
          ),
        ),
      });
    }
  }

  const starterHub = DISPATCH_LOBBY_HUB_CARDS[0]!;
  return Object.freeze({
    zoneKey: starterHub.depotId,
    headerZh: `${starterHub.primaryHighway} ${starterHub.hubNameZh}區域配送專線`,
    corridorLabelZh: `${starterHub.primaryHighway}${starterHub.townshipZh}段`,
    activeBrandId: starterHub.primaryBrandId,
    centerXZ: starterHub.spawnXZ,
    stops: Object.freeze(
      starterHub.streetAnchorsZh.map((addr, idx) =>
        Object.freeze({
          stopId: `stop_hualien_starter_${idx + 1}`,
          labelZh: `${starterHub.hubNameZh}站點 ${idx + 1}`,
          addressZh: addr,
          brandId: starterHub.primaryBrandId,
        }),
      ),
    ),
  });
}

function isKnownDepotId(value: unknown): value is EastTaiwanDepotId {
  return (
    typeof value === 'string' &&
    (EAST_TAIWAN_DEPOT_IDS as readonly string[]).includes(value)
  );
}

function isKnownTier(value: unknown): value is FleetVehicleTier {
  return (
    typeof value === 'string' &&
    (FLEET_VEHICLE_TIERS as readonly string[]).includes(value)
  );
}

function isKnownLandmarkId(value: unknown): value is LandmarkZoneId {
  return (
    typeof value === 'string' &&
    (LANDMARK_ZONE_IDS as readonly string[]).includes(value)
  );
}

function computeTotalCareerReputation(career: CareerSavePayloadV1): number {
  let sum = 0;
  for (const id of EAST_TAIWAN_DEPOT_IDS) {
    sum += career.hubReputation[id] ?? 0;
  }
  return sum;
}

export function resolveLobbySelection(
  career: CareerSavePayloadV1,
  selection: ShiftLobbySelection,
): ResolvedLobbyLaunch {
  const activeHub =
    getLobbyHubCardById(career.activeDepotId) ?? DISPATCH_LOBBY_HUB_CARDS[0]!;

  switch (selection.mode) {
    case 'continue': {
      const tier = career.unlockedVehicleTiers.includes(career.activeVehicleTier)
        ? career.activeVehicleTier
        : (career.unlockedVehicleTiers[0] ?? 'TIER_1_COMPACT_VAN');
      return Object.freeze({
        allowed: true,
        mode: 'continue',
        rejectionReason: null,
        resolvedDepotId: activeHub.depotId,
        resolvedVehicleTier: tier,
        resolvedShiftId: activeHub.recommendedShiftIds[0] ?? null,
        resolvedLandmarkId: null,
        spawnXZ: activeHub.spawnXZ,
        manifestSync: syncManifestToZone(activeHub.depotId),
      });
    }

    case 'controls_calibration': {
      const targetHub =
        selection.depotId && isKnownDepotId(selection.depotId)
          ? (getLobbyHubCardById(selection.depotId) ?? activeHub)
          : activeHub;
      const requestedTier = selection.vehicleTier ?? career.activeVehicleTier;
      if (
        !isKnownTier(requestedTier) ||
        !career.unlockedVehicleTiers.includes(requestedTier)
      ) {
        return Object.freeze({
          allowed: false,
          mode: 'controls_calibration',
          rejectionReason: 'vehicle_tier_locked',
          resolvedDepotId: targetHub.depotId,
          resolvedVehicleTier: career.activeVehicleTier,
          resolvedShiftId: null,
          resolvedLandmarkId: null,
          spawnXZ: targetHub.spawnXZ,
          manifestSync: syncManifestToZone(targetHub.depotId),
        });
      }
      return Object.freeze({
        allowed: true,
        mode: 'controls_calibration',
        rejectionReason: null,
        resolvedDepotId: targetHub.depotId,
        resolvedVehicleTier: requestedTier,
        resolvedShiftId: null,
        resolvedLandmarkId: null,
        spawnXZ: targetHub.spawnXZ,
        manifestSync: syncManifestToZone(targetHub.depotId),
      });
    }

    case 'free_roam_landmark': {
      if (!isKnownLandmarkId(selection.landmarkId)) {
        return Object.freeze({
          allowed: false,
          mode: 'free_roam_landmark',
          rejectionReason: 'invalid_or_missing_landmark_id',
          resolvedDepotId: activeHub.depotId,
          resolvedVehicleTier: career.activeVehicleTier,
          resolvedShiftId: null,
          resolvedLandmarkId: null,
          spawnXZ: activeHub.spawnXZ,
          manifestSync: syncManifestToZone(activeHub.depotId),
        });
      }
      const preset = getLandmarkTourPresetById(selection.landmarkId)!;
      if (selection.vehicleTier !== undefined) {
        if (
          !isKnownTier(selection.vehicleTier) ||
          !career.unlockedVehicleTiers.includes(selection.vehicleTier)
        ) {
          return Object.freeze({
            allowed: false,
            mode: 'free_roam_landmark',
            rejectionReason: 'vehicle_tier_locked',
            resolvedDepotId: activeHub.depotId,
            resolvedVehicleTier: career.activeVehicleTier,
            resolvedShiftId: null,
            resolvedLandmarkId: preset.landmarkId,
            spawnXZ: preset.centerXZ,
            manifestSync: syncManifestToZone(preset.landmarkId),
          });
        }
      }
      const chosenTier =
        selection.vehicleTier ??
        (career.unlockedVehicleTiers.includes(preset.recommendedTier)
          ? preset.recommendedTier
          : career.activeVehicleTier);

      return Object.freeze({
        allowed: true,
        mode: 'free_roam_landmark',
        rejectionReason: null,
        resolvedDepotId: activeHub.depotId,
        resolvedVehicleTier: chosenTier,
        resolvedShiftId: null,
        resolvedLandmarkId: preset.landmarkId,
        spawnXZ: preset.centerXZ,
        manifestSync: syncManifestToZone(preset.landmarkId),
      });
    }

    case 'hub_shift': {
      const depotId = selection.depotId ?? career.activeDepotId;
      if (!isKnownDepotId(depotId)) {
        return Object.freeze({
          allowed: false,
          mode: 'hub_shift',
          rejectionReason: 'unknown_depot_id',
          resolvedDepotId: activeHub.depotId,
          resolvedVehicleTier: career.activeVehicleTier,
          resolvedShiftId: null,
          resolvedLandmarkId: null,
          spawnXZ: activeHub.spawnXZ,
          manifestSync: syncManifestToZone(activeHub.depotId),
        });
      }
      const hubCard = getLobbyHubCardById(depotId)!;
      const effectiveRep = Math.max(
        career.hubReputation[depotId] ?? 0,
        computeTotalCareerReputation(career),
      );
      if (effectiveRep < hubCard.requiredReputation) {
        return Object.freeze({
          allowed: false,
          mode: 'hub_shift',
          rejectionReason: 'insufficient_hub_reputation',
          resolvedDepotId: hubCard.depotId,
          resolvedVehicleTier: career.activeVehicleTier,
          resolvedShiftId: null,
          resolvedLandmarkId: null,
          spawnXZ: hubCard.spawnXZ,
          manifestSync: syncManifestToZone(hubCard.depotId),
        });
      }
      if (!career.unlockedVehicleTiers.includes(hubCard.unlockTierRequirement)) {
        return Object.freeze({
          allowed: false,
          mode: 'hub_shift',
          rejectionReason: 'hub_required_tier_locked',
          resolvedDepotId: hubCard.depotId,
          resolvedVehicleTier: career.activeVehicleTier,
          resolvedShiftId: null,
          resolvedLandmarkId: null,
          spawnXZ: hubCard.spawnXZ,
          manifestSync: syncManifestToZone(hubCard.depotId),
        });
      }
      const requestedTier = selection.vehicleTier ?? hubCard.defaultVehicleTier;
      if (
        !isKnownTier(requestedTier) ||
        !career.unlockedVehicleTiers.includes(requestedTier)
      ) {
        return Object.freeze({
          allowed: false,
          mode: 'hub_shift',
          rejectionReason: 'vehicle_tier_locked',
          resolvedDepotId: hubCard.depotId,
          resolvedVehicleTier: career.activeVehicleTier,
          resolvedShiftId: null,
          resolvedLandmarkId: null,
          spawnXZ: hubCard.spawnXZ,
          manifestSync: syncManifestToZone(hubCard.depotId),
        });
      }

      const resolvedShiftId =
        selection.shiftId ?? hubCard.recommendedShiftIds[0] ?? null;

      return Object.freeze({
        allowed: true,
        mode: 'hub_shift',
        rejectionReason: null,
        resolvedDepotId: hubCard.depotId,
        resolvedVehicleTier: requestedTier,
        resolvedShiftId,
        resolvedLandmarkId: null,
        spawnXZ: hubCard.spawnXZ,
        manifestSync: syncManifestToZone(hubCard.depotId),
      });
    }
  }
}
