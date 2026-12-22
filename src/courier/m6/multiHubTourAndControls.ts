import {
  DEFAULT_CONTROLS_CALIBRATION,
  DISCOVERY_LANDMARK_IDS,
} from './contracts.ts';
import type {
  ControlsCalibrationSettings,
  DiscoveryLandmarkId,
  EastTaiwanDepotId,
  EastTaiwanHighwayName,
  GamepadProfileId,
} from './contracts.ts';

export const STEERING_DEADZONE_MIN = 0.02 as const;
export const STEERING_DEADZONE_MAX = 0.25 as const;
export const VIBRATION_STRENGTH_MIN = 0 as const;
export const VIBRATION_STRENGTH_MAX = 1 as const;
export const COCKPIT_FOV_DEG_MIN = 58 as const;
export const COCKPIT_FOV_DEG_MAX = 75 as const;

export const DISPATCH_LOBBY_TOUR_TAB_LABEL = '自由巡航地標導覽' as const;
export const DISPATCH_LOBBY_CONTROLS_TAB_LABEL = '控制與手把校準' as const;

export type CameraTogglePromptLabel = 'R3 1P/3P' | 'RS 1P/3P' | 'V 1P/3P';
export type ControlInputDeviceKind = 'keyboard' | GamepadProfileId;

export interface VistaCameraPreset {
  readonly eyeOffsetM: readonly [number, number, number];
  readonly lookAtOffsetM: readonly [number, number, number];
  readonly fovDeg: number;
  readonly recommendedPhase: 'dawn' | 'golden_hour' | 'dusk';
}

export interface LandmarkTourDescriptor {
  readonly id: DiscoveryLandmarkId;
  readonly titleZhTw: string;
  readonly highway: EastTaiwanHighwayName;
  readonly nearestDepotId: EastTaiwanDepotId;
  readonly vistaCameraPreset: VistaCameraPreset;
}

export const LANDMARK_VISTA_CATALOG: Readonly<
  Record<DiscoveryLandmarkId, LandmarkTourDescriptor>
> = Object.freeze({
  hualien_port: Object.freeze({
    id: 'hualien_port',
    titleZhTw: '花蓮港燈塔與貨櫃碼頭',
    highway: '台11線',
    nearestDepotId: 'HUALIEN_MEILUN',
    vistaCameraPreset: Object.freeze({
      eyeOffsetM: Object.freeze([-18, 14, -32] as const),
      lookAtOffsetM: Object.freeze([0, 6, 24] as const),
      fovDeg: 62,
      recommendedPhase: 'dusk',
    }),
  }),
  chishang_paddies: Object.freeze({
    id: 'chishang_paddies',
    titleZhTw: '池上稻浪田園大道',
    highway: '台9線',
    nearestDepotId: 'CHISHANG_FUXING',
    vistaCameraPreset: Object.freeze({
      eyeOffsetM: Object.freeze([16, 9, -24] as const),
      lookAtOffsetM: Object.freeze([0, 2, 40] as const),
      fovDeg: 65,
      recommendedPhase: 'golden_hour',
    }),
  }),
  chenggong_harbor: Object.freeze({
    id: 'chenggong_harbor',
    titleZhTw: '成功新港漁港防波堤',
    highway: '台11線',
    nearestDepotId: 'CHENGGONG_HARBOR',
    vistaCameraPreset: Object.freeze({
      eyeOffsetM: Object.freeze([-22, 11, -28] as const),
      lookAtOffsetM: Object.freeze([4, 3, 30] as const),
      fovDeg: 64,
      recommendedPhase: 'dawn',
    }),
  }),
  yuchang_tunnel: Object.freeze({
    id: 'yuchang_tunnel',
    titleZhTw: '台30線玉長隧道東口觀景台',
    highway: '台30線玉長公路',
    nearestDepotId: 'YULI_ZHONGSHAN',
    vistaCameraPreset: Object.freeze({
      eyeOffsetM: Object.freeze([14, 18, -26] as const),
      lookAtOffsetM: Object.freeze([0, 4, 48] as const),
      fovDeg: 68,
      recommendedPhase: 'golden_hour',
    }),
  }),
});

export interface LandmarkStampItem {
  readonly id: DiscoveryLandmarkId;
  readonly titleZhTw: string;
  readonly highway: EastTaiwanHighwayName;
  readonly nearestDepotId: EastTaiwanDepotId;
  readonly discovered: boolean;
  readonly vistaCameraPreset: VistaCameraPreset;
}

export interface LandmarkTourChecklistState {
  readonly tabLabel: typeof DISPATCH_LOBBY_TOUR_TAB_LABEL;
  readonly items: readonly LandmarkStampItem[];
  readonly discoveredLandmarkIds: readonly DiscoveryLandmarkId[];
  readonly discoveredCount: number;
  readonly totalCount: number;
  readonly completionPct: number;
}

export interface MarkLandmarkDiscoveredResult {
  readonly discoveredLandmarkIds: readonly DiscoveryLandmarkId[];
  readonly newlyDiscovered: boolean;
  readonly discoveredCount: number;
  readonly totalCount: number;
  readonly completionPct: number;
}

function sanitizeDiscoveredList(
  ids: readonly DiscoveryLandmarkId[],
): readonly DiscoveryLandmarkId[] {
  const unique: DiscoveryLandmarkId[] = [];
  for (let i = 0; i < DISCOVERY_LANDMARK_IDS.length; i += 1) {
    const canonicalId = DISCOVERY_LANDMARK_IDS[i];
    if (canonicalId !== undefined && ids.includes(canonicalId)) {
      unique.push(canonicalId);
    }
  }
  return Object.freeze(unique);
}

export function buildLandmarkTourChecklist(
  discoveredIds: readonly DiscoveryLandmarkId[],
): LandmarkTourChecklistState {
  const cleanIds = sanitizeDiscoveredList(discoveredIds);
  const items: LandmarkStampItem[] = [];
  for (let i = 0; i < DISCOVERY_LANDMARK_IDS.length; i += 1) {
    const id = DISCOVERY_LANDMARK_IDS[i];
    if (id === undefined) {
      continue;
    }
    const spec = LANDMARK_VISTA_CATALOG[id];
    items.push(
      Object.freeze({
        id: spec.id,
        titleZhTw: spec.titleZhTw,
        highway: spec.highway,
        nearestDepotId: spec.nearestDepotId,
        discovered: cleanIds.includes(id),
        vistaCameraPreset: spec.vistaCameraPreset,
      }),
    );
  }
  const totalCount = DISCOVERY_LANDMARK_IDS.length;
  const discoveredCount = cleanIds.length;
  const completionPct = Math.round((discoveredCount / totalCount) * 100);
  return Object.freeze({
    tabLabel: DISPATCH_LOBBY_TOUR_TAB_LABEL,
    items: Object.freeze(items),
    discoveredLandmarkIds: cleanIds,
    discoveredCount,
    totalCount,
    completionPct,
  });
}

export function markLandmarkDiscovered(
  currentDiscoveredIds: readonly DiscoveryLandmarkId[],
  landmarkId: DiscoveryLandmarkId,
): MarkLandmarkDiscoveredResult {
  const existing = sanitizeDiscoveredList(currentDiscoveredIds);
  if (!(DISCOVERY_LANDMARK_IDS as readonly string[]).includes(landmarkId)) {
    const totalCount = DISCOVERY_LANDMARK_IDS.length;
    return Object.freeze({
      discoveredLandmarkIds: existing,
      newlyDiscovered: false,
      discoveredCount: existing.length,
      totalCount,
      completionPct: Math.round((existing.length / totalCount) * 100),
    });
  }
  const alreadyHas = existing.includes(landmarkId);
  const nextRaw = alreadyHas ? existing : existing.concat([landmarkId]);
  const nextClean = sanitizeDiscoveredList(nextRaw);
  const totalCount = DISCOVERY_LANDMARK_IDS.length;
  return Object.freeze({
    discoveredLandmarkIds: nextClean,
    newlyDiscovered: !alreadyHas,
    discoveredCount: nextClean.length,
    totalCount,
    completionPct: Math.round((nextClean.length / totalCount) * 100),
  });
}

function clampSetting(
  value: number | undefined,
  minVal: number,
  maxVal: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  if (value < minVal) {
    return minVal;
  }
  if (value > maxVal) {
    return maxVal;
  }
  return value;
}

export function normalizeControlsSettings(
  input?: Partial<ControlsCalibrationSettings>,
): ControlsCalibrationSettings {
  return Object.freeze({
    steeringDeadzone: clampSetting(
      input?.steeringDeadzone,
      STEERING_DEADZONE_MIN,
      STEERING_DEADZONE_MAX,
      DEFAULT_CONTROLS_CALIBRATION.steeringDeadzone,
    ),
    vibrationStrength: clampSetting(
      input?.vibrationStrength,
      VIBRATION_STRENGTH_MIN,
      VIBRATION_STRENGTH_MAX,
      DEFAULT_CONTROLS_CALIBRATION.vibrationStrength,
    ),
    cockpitFovDeg: Math.round(
      clampSetting(
        input?.cockpitFovDeg,
        COCKPIT_FOV_DEG_MIN,
        COCKPIT_FOV_DEG_MAX,
        DEFAULT_CONTROLS_CALIBRATION.cockpitFovDeg,
      ),
    ),
  });
}

export function applySteeringDeadzone(rawAxis: number, deadzone: number): number {
  if (!Number.isFinite(rawAxis)) {
    return 0;
  }
  const clampedAxis = Math.max(-1, Math.min(1, rawAxis));
  const safeDeadzone = clampSetting(
    deadzone,
    STEERING_DEADZONE_MIN,
    STEERING_DEADZONE_MAX,
    DEFAULT_CONTROLS_CALIBRATION.steeringDeadzone,
  );
  const absAxis = Math.abs(clampedAxis);
  if (absAxis <= safeDeadzone) {
    return 0;
  }
  const normalized = (absAxis - safeDeadzone) / (1 - safeDeadzone);
  const signed = clampedAxis < 0 ? -normalized : normalized;
  return signed === 0 ? 0 : signed;
}

export function resolveCameraTogglePrompt(
  device: ControlInputDeviceKind,
): CameraTogglePromptLabel {
  if (device === 'keyboard') {
    return 'V 1P/3P';
  }
  if (device === 'dualshock4' || device === 'dualsense') {
    return 'R3 1P/3P';
  }
  return 'RS 1P/3P';
}

export function buildCameraPromptParityTable(): Readonly<
  Record<ControlInputDeviceKind, CameraTogglePromptLabel>
> {
  return Object.freeze({
    keyboard: resolveCameraTogglePrompt('keyboard'),
    xbox_standard: resolveCameraTogglePrompt('xbox_standard'),
    generic: resolveCameraTogglePrompt('generic'),
    dualshock4: resolveCameraTogglePrompt('dualshock4'),
    dualsense: resolveCameraTogglePrompt('dualsense'),
  });
}
