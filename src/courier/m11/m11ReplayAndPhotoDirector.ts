// Copyright (c) 2026 Luigi LIU. Licensed under POSL-NC-1.0.
// Taiwan Courier Simulator (台灣宅配模擬器) v1.4-dev — 90s Fixed Replay Ring Buffer & Photo Camera Director.

import {
  APPROVED_PARODY_BRANDS,
  M11_HIGHWAY_CORRIDOR_ZH,
  MAX_REPLAY_FRAMES,
  PHOTO_FOV_MAX_DEG,
  PHOTO_FOV_MIN_DEG,
} from './m11Types.ts';

import type {
  ApprovedParodyBrandId,
  PhotoCameraPresetId,
  PhotoCameraPresetSpec,
  PhotoOrbitAdjustment,
  PhotoPostcardStamp,
  PhotoSolvedCameraState,
  ReplayInterpolatedState,
  ReplayKeyframe,
  ReplayRingBuffer,
  SouthLinkZoneId,
  Vec3,
} from './m11Types.ts';

const TWO_PI = Math.PI * 2;

export function wrapRadiansPi(angleRad: number): number {
  if (!Number.isFinite(angleRad)) {
    return 0;
  }
  let wrapped = ((angleRad + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
  if (wrapped === -Math.PI && angleRad > 0) {
    wrapped = Math.PI;
  }
  return wrapped;
}

export function interpolateAngleShortestArcRad(
  fromRad: number,
  toRad: number,
  alpha01: number,
): number {
  const t = Math.max(0, Math.min(1, Number.isFinite(alpha01) ? alpha01 : 0));
  const a = wrapRadiansPi(fromRad);
  const b = wrapRadiansPi(toRad);
  const delta = wrapRadiansPi(b - a);
  return wrapRadiansPi(a + delta * t);
}

function lerpScalar(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: lerpScalar(a.x, b.x, t),
    y: lerpScalar(a.y, b.y, t),
    z: lerpScalar(a.z, b.z, t),
  };
}

export function createReplayRingBuffer(): ReplayRingBuffer {
  // Fixed-size pre-allocated array of exact length 180; never resized
  const slots = new Array<ReplayKeyframe | undefined>(MAX_REPLAY_FRAMES);
  for (let i = 0; i < MAX_REPLAY_FRAMES; i += 1) {
    slots[i] = undefined;
  }
  return {
    capacity: MAX_REPLAY_FRAMES,
    slots,
    writeCursor: 0,
    count: 0,
    totalPushed: 0,
  };
}

export function resetReplayRingBuffer(buffer: ReplayRingBuffer): void {
  for (let i = 0; i < MAX_REPLAY_FRAMES; i += 1) {
    buffer.slots[i] = undefined;
  }
  buffer.writeCursor = 0;
  buffer.count = 0;
  buffer.totalPushed = 0;
}

export function pushReplayKeyframe(
  buffer: ReplayRingBuffer,
  frame: ReplayKeyframe,
): ReplayRingBuffer {
  const normalizedFrame: ReplayKeyframe = {
    ...frame,
    yawRad: wrapRadiansPi(frame.yawRad),
  };
  buffer.slots[buffer.writeCursor] = normalizedFrame;
  buffer.writeCursor = (buffer.writeCursor + 1) % MAX_REPLAY_FRAMES;
  if (buffer.count < MAX_REPLAY_FRAMES) {
    buffer.count += 1;
  }
  buffer.totalPushed += 1;
  return buffer;
}

export function getOldestSlotIndex(buffer: ReplayRingBuffer): number {
  if (buffer.count < MAX_REPLAY_FRAMES) {
    return 0;
  }
  return buffer.writeCursor;
}

export function getReplayKeyframeAtLogicalIndex(
  buffer: ReplayRingBuffer,
  logicalIndex: number,
): ReplayKeyframe | undefined {
  if (logicalIndex < 0 || logicalIndex >= buffer.count) {
    return undefined;
  }
  const physicalIndex = (getOldestSlotIndex(buffer) + logicalIndex) % MAX_REPLAY_FRAMES;
  return buffer.slots[physicalIndex];
}

export function getOrderedReplayKeyframes(buffer: ReplayRingBuffer): readonly ReplayKeyframe[] {
  const result: ReplayKeyframe[] = [];
  for (let i = 0; i < buffer.count; i += 1) {
    const item = getReplayKeyframeAtLogicalIndex(buffer, i);
    if (item !== undefined) {
      result.push(item);
    }
  }
  return result;
}

export function scrubReplayAtNormalizedTime(
  buffer: ReplayRingBuffer,
  t01: number,
): ReplayInterpolatedState | null {
  if (buffer.count === 0) {
    return null;
  }

  const clampedT01 = !Number.isFinite(t01) ? 0 : Math.max(0, Math.min(1, t01));

  if (buffer.count === 1) {
    const only = getReplayKeyframeAtLogicalIndex(buffer, 0);
    if (only === undefined) {
      return null;
    }
    return {
      normalizedT01: clampedT01,
      simTimeSeconds: only.simTimeSeconds,
      positionM: { ...only.positionM },
      yawRad: only.yawRad,
      pitchRad: only.pitchRad,
      rollRad: only.rollRad,
      speedKmh: only.speedKmh,
      steeringRad: only.steeringRad,
      headlightsOn: only.headlightsOn,
      zoneId: only.zoneId,
      vehicleTier: only.vehicleTier,
    };
  }

  const exactIndex = clampedT01 * (buffer.count - 1);
  const lowerIdx = Math.floor(exactIndex);
  const upperIdx = Math.min(buffer.count - 1, lowerIdx + 1);
  const localAlpha = exactIndex - lowerIdx;

  const frameA = getReplayKeyframeAtLogicalIndex(buffer, lowerIdx);
  const frameB = getReplayKeyframeAtLogicalIndex(buffer, upperIdx);
  if (frameA === undefined || frameB === undefined) {
    return null;
  }

  const nearest = localAlpha < 0.5 ? frameA : frameB;

  return {
    normalizedT01: clampedT01,
    simTimeSeconds: lerpScalar(frameA.simTimeSeconds, frameB.simTimeSeconds, localAlpha),
    positionM: lerpVec3(frameA.positionM, frameB.positionM, localAlpha),
    yawRad: interpolateAngleShortestArcRad(frameA.yawRad, frameB.yawRad, localAlpha),
    pitchRad: lerpScalar(frameA.pitchRad, frameB.pitchRad, localAlpha),
    rollRad: lerpScalar(frameA.rollRad, frameB.rollRad, localAlpha),
    speedKmh: lerpScalar(frameA.speedKmh, frameB.speedKmh, localAlpha),
    steeringRad: lerpScalar(frameA.steeringRad, frameB.steeringRad, localAlpha),
    headlightsOn: nearest.headlightsOn,
    zoneId: nearest.zoneId,
    vehicleTier: nearest.vehicleTier,
  };
}

export const PHOTO_CAMERA_PRESETS: Readonly<
  Record<PhotoCameraPresetId, PhotoCameraPresetSpec>
> = {
  chase_hero: {
    presetId: 'chase_hero',
    nameZh: '追焦英雄視角',
    defaultAzimuthDeg: -155,
    defaultElevationDeg: 14,
    defaultDistanceM: 8.5,
    defaultFovDeg: 50,
    minDistanceM: 3.5,
    maxDistanceM: 28,
    minElevationDeg: -4,
    maxElevationDeg: 65,
    lookAtHeightOffsetM: 1.35,
  },
  low_coastal: {
    presetId: 'low_coastal',
    nameZh: '太平洋海岸低角度追拍',
    defaultAzimuthDeg: -118,
    defaultElevationDeg: 5,
    defaultDistanceM: 6.8,
    defaultFovDeg: 46,
    minDistanceM: 3.0,
    maxDistanceM: 24,
    minElevationDeg: -3,
    maxElevationDeg: 45,
    lookAtHeightOffsetM: 1.1,
  },
  tunnel_leading: {
    presetId: 'tunnel_leading',
    nameZh: '草埔隧道引導線構圖',
    defaultAzimuthDeg: 172,
    defaultElevationDeg: 9,
    defaultDistanceM: 11.2,
    defaultFovDeg: 42,
    minDistanceM: 4.5,
    maxDistanceM: 32,
    minElevationDeg: -2,
    maxElevationDeg: 35,
    lookAtHeightOffsetM: 1.5,
  },
  drone_panorama: {
    presetId: 'drone_panorama',
    nameZh: '金崙高架空拍全景',
    defaultAzimuthDeg: -132,
    defaultElevationDeg: 38,
    defaultDistanceM: 34,
    defaultFovDeg: 64,
    minDistanceM: 12,
    maxDistanceM: 65,
    minElevationDeg: 12,
    maxElevationDeg: 78,
    lookAtHeightOffsetM: 1.6,
  },
  cockpit_detail: {
    presetId: 'cockpit_detail',
    nameZh: '駕駛艙儀表細節特寫',
    defaultAzimuthDeg: 12,
    defaultElevationDeg: 4,
    defaultDistanceM: 0.72,
    defaultFovDeg: 56,
    minDistanceM: 0.45,
    maxDistanceM: 1.65,
    minElevationDeg: -15,
    maxElevationDeg: 28,
    lookAtHeightOffsetM: 1.48,
  },
} as const;

export function wrapDegrees180(deg: number): number {
  if (!Number.isFinite(deg)) {
    return 0;
  }
  const wrapped = ((deg + 180) % 360 + 360) % 360 - 180;
  return wrapped === -180 && deg > 0 ? 180 : Math.round(wrapped * 1000) / 1000;
}

function clampRange(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) {
    return min;
  }
  return Math.max(min, Math.min(max, val));
}

export function solvePhotoCameraState(
  vehiclePositionM: Vec3,
  vehicleYawRad: number,
  presetId: PhotoCameraPresetId,
  adjustment: PhotoOrbitAdjustment = {},
  hideHud: boolean = false,
): PhotoSolvedCameraState {
  const preset = PHOTO_CAMERA_PRESETS[presetId];

  const rawAzimuth = preset.defaultAzimuthDeg + (adjustment.azimuthDeltaDeg ?? 0);
  const azimuthDeg = wrapDegrees180(rawAzimuth);

  const rawElevation = preset.defaultElevationDeg + (adjustment.elevationDeltaDeg ?? 0);
  const elevationDeg = clampRange(rawElevation, preset.minElevationDeg, preset.maxElevationDeg);

  const rawDistance = preset.defaultDistanceM + (adjustment.distanceDeltaM ?? 0);
  const distanceM = clampRange(rawDistance, preset.minDistanceM, preset.maxDistanceM);

  const requestedFov = adjustment.fovOverrideDeg ?? preset.defaultFovDeg;
  const fovDeg = clampRange(requestedFov, PHOTO_FOV_MIN_DEG, PHOTO_FOV_MAX_DEG);

  const lookAtTargetM: Vec3 = {
    x: vehiclePositionM.x,
    y: vehiclePositionM.y + preset.lookAtHeightOffsetM,
    z: vehiclePositionM.z,
  };

  const safeYaw = Number.isFinite(vehicleYawRad) ? vehicleYawRad : 0;
  const worldAzimuthRad = safeYaw + (azimuthDeg * Math.PI) / 180;
  const elevationRad = (elevationDeg * Math.PI) / 180;
  const horizontalRadius = distanceM * Math.cos(elevationRad);

  const cameraPositionM: Vec3 = {
    x: Math.round((lookAtTargetM.x + horizontalRadius * Math.sin(worldAzimuthRad)) * 1000) / 1000,
    y: Math.round((lookAtTargetM.y + distanceM * Math.sin(elevationRad)) * 1000) / 1000,
    z: Math.round((lookAtTargetM.z + horizontalRadius * Math.cos(worldAzimuthRad)) * 1000) / 1000,
  };

  return {
    presetId,
    cameraPositionM,
    lookAtTargetM,
    azimuthDeg,
    elevationDeg,
    distanceM,
    fovDeg,
    hideHud,
    hudVisible: !hideHud,
  };
}

const ZONE_POSTCARD_NAMES_ZH: Readonly<Record<SouthLinkZoneId, string>> = {
  taimali: '太麻里曙光觀海段',
  jinlun_viaduct: '金崙高架橋太平洋段',
  dawu: '大武漁港尚武冷鏈港',
  caopu_tunnel: '草埔森永隧道4617公尺門戶',
} as const;

function fnv1aStampHex(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export interface BuildPhotoPostcardStampInput {
  readonly zoneId: SouthLinkZoneId;
  readonly presetId: PhotoCameraPresetId;
  readonly carrierBrandId: ApprovedParodyBrandId;
  readonly dateIso: string;
  readonly fovDeg: number;
  readonly hideHud: boolean;
}

export function buildPhotoPostcardStamp(input: BuildPhotoPostcardStampInput): PhotoPostcardStamp {
  const brand = APPROVED_PARODY_BRANDS.find((b) => b.id === input.carrierBrandId);
  if (brand === undefined) {
    throw new Error(`Unapproved carrierBrandId in postcard stamp: ${input.carrierBrandId}`);
  }
  const preset = PHOTO_CAMERA_PRESETS[input.presetId];
  const zoneNameZh = ZONE_POSTCARD_NAMES_ZH[input.zoneId];
  const clampedFov = clampRange(input.fovDeg, PHOTO_FOV_MIN_DEG, PHOTO_FOV_MAX_DEG);

  const canonicalKey = [
    input.zoneId,
    input.presetId,
    input.carrierBrandId,
    input.dateIso,
    clampedFov.toFixed(1),
    input.hideHud ? 'clean' : 'hud',
  ].join('|');

  const stampIdHex = fnv1aStampHex(canonicalKey);

  return {
    stampIdHex,
    titleZh: `${zoneNameZh} · ${brand.nameZh}南迴紀行`,
    corridorBadgeZh: M11_HIGHWAY_CORRIDOR_ZH,
    zoneId: input.zoneId,
    zoneNameZh,
    presetId: input.presetId,
    presetLabelZh: preset.nameZh,
    carrierBrandId: brand.id,
    carrierBrandZh: brand.nameZh,
    dateIso: input.dateIso,
    fovDeg: clampedFov,
    hideHud: input.hideHud,
    watermarkZh: `台灣宅配模擬器 · ${M11_HIGHWAY_CORRIDOR_ZH} · ${preset.nameZh}`,
  };
}
