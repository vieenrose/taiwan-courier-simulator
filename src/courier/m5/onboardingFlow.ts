import {
  EAST_TAIWAN_DEPOT_IDS,
  GAMEPAD_PROFILE_IDS,
  LANDMARK_ZONE_IDS,
  type CameraTogglePromptText,
  type EastTaiwanDepotId,
  type GamepadProfileId,
  type LandmarkZoneId,
  type LaunchQueryFlags,
  type OnboardingCoachPill,
  type OnboardingEventKind,
  type OnboardingState,
  type OnboardingStepId,
} from './contracts.ts';

export const ONBOARDING_STEP_ORDER: readonly OnboardingStepId[] = Object.freeze([
  'choose_hub_or_quickplay',
  'cockpit_controls_check',
  'legal_bay_park',
  'pda_scan_and_deliver',
  'shift_settlement_complete',
]);

const EXPECTED_EVENT_BY_STEP: Readonly<
  Record<OnboardingStepId, Exclude<OnboardingEventKind, 'step_back'>>
> = Object.freeze({
  choose_hub_or_quickplay: 'lobby_confirmed',
  cockpit_controls_check: 'cockpit_checked',
  legal_bay_park: 'bay_parked',
  pda_scan_and_deliver: 'parcel_delivered',
  shift_settlement_complete: 'settlement_confirmed',
});

export function formatCameraTogglePrompt(
  profileId: GamepadProfileId,
): CameraTogglePromptText {
  switch (profileId) {
    case 'dualsense':
    case 'dualshock4':
      return 'R3 1P/3P';
    case 'xbox_standard':
      return 'RS 1P/3P';
    case 'generic':
      return 'V 1P/3P';
  }
}

interface ControllerPromptsZh {
  readonly confirmKey: string;
  readonly driveKeys: string;
  readonly brakeParkKey: string;
  readonly scanDeliverKey: string;
}

function getControllerPromptsZh(profileId: GamepadProfileId): ControllerPromptsZh {
  switch (profileId) {
    case 'dualsense':
    case 'dualshock4':
      return {
        confirmKey: '✕ 確認出車',
        driveKeys: 'R2 油門 · L2 煞車 · L1/R1 方向燈',
        brakeParkKey: '□ 手煞車入檔 P · △ 雙黃警示燈',
        scanDeliverKey: '○ 開啟掌上終端掃條碼簽收',
      };
    case 'xbox_standard':
      return {
        confirmKey: 'A 確認出車',
        driveKeys: 'RT 油門 · LT 煞車 · LB/RB 方向燈',
        brakeParkKey: 'X 手煞車入檔 P · Y 雙黃警示燈',
        scanDeliverKey: 'B 開啟掌上終端掃條碼簽收',
      };
    case 'generic':
      return {
        confirmKey: 'Enter 確認出車',
        driveKeys: 'W/S 油門煞車 · Q/E 方向燈',
        brakeParkKey: 'Space 手煞車入檔 P · H 雙黃警示燈',
        scanDeliverKey: 'F 開啟掌上終端掃條碼簽收',
      };
  }
}

export function buildOnboardingCoachPill(
  stepId: OnboardingStepId,
  profileId: GamepadProfileId,
): OnboardingCoachPill {
  const cameraPrompt = formatCameraTogglePrompt(profileId);
  const ctrl = getControllerPromptsZh(profileId);
  const idx = ONBOARDING_STEP_ORDER.indexOf(stepId);
  const stepNumber = idx >= 0 ? idx + 1 : 1;

  switch (stepId) {
    case 'choose_hub_or_quickplay':
      return Object.freeze({
        stepId,
        stepNumber,
        totalSteps: 5,
        titleZh: '步驟 1/5：選擇東台灣營業所或地標巡航',
        hintZh: `於派車大廳挑選營業所班次或自由巡航地標（視角切換 ${cameraPrompt}）`,
        cameraPrompt,
        primaryActionPromptZh: ctrl.confirmKey,
        nonBlocking: true,
      });
    case 'cockpit_controls_check':
      return Object.freeze({
        stepId,
        stepNumber,
        totalSteps: 5,
        titleZh: '步驟 2/5：駕駛艙儀表與視角檢查',
        hintZh: `測試 ${ctrl.driveKeys}，按 ${cameraPrompt} 切換第一人稱座艙與車外追焦視角`,
        cameraPrompt,
        primaryActionPromptZh: `${cameraPrompt} 切換視角`,
        nonBlocking: true,
      });
    case 'legal_bay_park':
      return Object.freeze({
        stepId,
        stepNumber,
        totalSteps: 5,
        titleZh: '步驟 3/5：合法靠右停入超商臨停卸貨格',
        hintZh: `沿導航靠右減速進入標線臨停格，拉起 ${ctrl.brakeParkKey}`,
        cameraPrompt,
        primaryActionPromptZh: ctrl.brakeParkKey,
        nonBlocking: true,
      });
    case 'pda_scan_and_deliver':
      return Object.freeze({
        stepId,
        stepNumber,
        totalSteps: 5,
        titleZh: '步驟 4/5：下車開啟貨艙並以掌上終端掃描投遞',
        hintZh: `核對託運單號、代收貨款與智取櫃格位，按 ${ctrl.scanDeliverKey}`,
        cameraPrompt,
        primaryActionPromptZh: ctrl.scanDeliverKey,
        nonBlocking: true,
      });
    case 'shift_settlement_complete':
      return Object.freeze({
        stepId,
        stepNumber,
        totalSteps: 5,
        titleZh: '步驟 5/5：完成班次結算入帳與里程登錄',
        hintZh: `確認營收、營業所評價與里程表累加，隨時可按 ${cameraPrompt} 檢視座艙`,
        cameraPrompt,
        primaryActionPromptZh: ctrl.confirmKey,
        nonBlocking: true,
      });
  }
}

function normalizeProfile(profileId?: GamepadProfileId): GamepadProfileId {
  if (
    profileId !== undefined &&
    (GAMEPAD_PROFILE_IDS as readonly string[]).includes(profileId)
  ) {
    return profileId;
  }
  return 'generic';
}

function cloneStateWithProfile(
  state: OnboardingState,
  profile: GamepadProfileId,
): OnboardingState {
  if (profile === state.gamepadProfile) {
    return state;
  }
  return Object.freeze({
    currentStepId: state.currentStepId,
    stepIndex: state.stepIndex,
    completedSteps: state.completedSteps,
    isCompleted: state.isCompleted,
    isSkipped: state.isSkipped,
    replayCount: state.replayCount,
    gamepadProfile: profile,
    coachPill: buildOnboardingCoachPill(state.currentStepId, profile),
  });
}

export function createOnboardingState(
  gamepadProfile?: GamepadProfileId,
  alreadyCompleted = false,
): OnboardingState {
  const profile = normalizeProfile(gamepadProfile);
  const stepId: OnboardingStepId = alreadyCompleted
    ? 'shift_settlement_complete'
    : 'choose_hub_or_quickplay';
  const stepIndex = ONBOARDING_STEP_ORDER.indexOf(stepId);
  const completedSteps: readonly OnboardingStepId[] = alreadyCompleted
    ? Object.freeze(ONBOARDING_STEP_ORDER.slice())
    : Object.freeze([]);

  return Object.freeze({
    currentStepId: stepId,
    stepIndex,
    completedSteps,
    isCompleted: alreadyCompleted,
    isSkipped: false,
    replayCount: 0,
    gamepadProfile: profile,
    coachPill: buildOnboardingCoachPill(stepId, profile),
  });
}

export function advanceOnboardingOnEvent(
  state: OnboardingState,
  event: OnboardingEventKind,
  gamepadProfile?: GamepadProfileId,
): OnboardingState {
  const profile =
    gamepadProfile !== undefined
      ? normalizeProfile(gamepadProfile)
      : state.gamepadProfile;

  if (event === 'step_back') {
    const prevIdx = Math.max(0, state.stepIndex - 1);
    const prevStepId = ONBOARDING_STEP_ORDER[prevIdx] ?? 'choose_hub_or_quickplay';
    const trimmedCompleted = ONBOARDING_STEP_ORDER.slice(0, prevIdx);
    return Object.freeze({
      currentStepId: prevStepId,
      stepIndex: prevIdx,
      completedSteps: Object.freeze(trimmedCompleted),
      isCompleted: false,
      isSkipped: false,
      replayCount: state.replayCount,
      gamepadProfile: profile,
      coachPill: buildOnboardingCoachPill(prevStepId, profile),
    });
  }

  if (state.isCompleted || state.isSkipped) {
    return cloneStateWithProfile(state, profile);
  }

  const expectedEvent = EXPECTED_EVENT_BY_STEP[state.currentStepId];
  if (event !== expectedEvent) {
    return cloneStateWithProfile(state, profile);
  }

  const nextCompleted = state.completedSteps.slice();
  if (!nextCompleted.includes(state.currentStepId)) {
    nextCompleted.push(state.currentStepId);
  }

  const isFinalStep = state.stepIndex >= ONBOARDING_STEP_ORDER.length - 1;
  if (isFinalStep) {
    return Object.freeze({
      currentStepId: 'shift_settlement_complete',
      stepIndex: ONBOARDING_STEP_ORDER.length - 1,
      completedSteps: Object.freeze(nextCompleted),
      isCompleted: true,
      isSkipped: false,
      replayCount: state.replayCount,
      gamepadProfile: profile,
      coachPill: buildOnboardingCoachPill('shift_settlement_complete', profile),
    });
  }

  const nextIndex = state.stepIndex + 1;
  const nextStepId =
    ONBOARDING_STEP_ORDER[nextIndex] ?? 'shift_settlement_complete';

  return Object.freeze({
    currentStepId: nextStepId,
    stepIndex: nextIndex,
    completedSteps: Object.freeze(nextCompleted),
    isCompleted: false,
    isSkipped: false,
    replayCount: state.replayCount,
    gamepadProfile: profile,
    coachPill: buildOnboardingCoachPill(nextStepId, profile),
  });
}

export function skipOnboarding(state: OnboardingState): OnboardingState {
  return Object.freeze({
    currentStepId: state.currentStepId,
    stepIndex: state.stepIndex,
    completedSteps: state.completedSteps,
    isCompleted: state.isCompleted,
    isSkipped: true,
    replayCount: state.replayCount,
    gamepadProfile: state.gamepadProfile,
    coachPill: state.coachPill,
  });
}

export function replayOnboarding(
  state: OnboardingState,
  gamepadProfile?: GamepadProfileId,
): OnboardingState {
  const profile =
    gamepadProfile !== undefined
      ? normalizeProfile(gamepadProfile)
      : state.gamepadProfile;
  const firstStep: OnboardingStepId = 'choose_hub_or_quickplay';

  return Object.freeze({
    currentStepId: firstStep,
    stepIndex: 0,
    completedSteps: Object.freeze([]),
    isCompleted: false,
    isSkipped: false,
    replayCount: state.replayCount + 1,
    gamepadProfile: profile,
    coachPill: buildOnboardingCoachPill(firstStep, profile),
  });
}

function safeDecodeQueryToken(token: string): string {
  const plusNormalized = token.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(plusNormalized);
  } catch {
    return plusNormalized;
  }
}

function matchDepotId(raw: string | undefined): EastTaiwanDepotId | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  for (const id of EAST_TAIWAN_DEPOT_IDS) {
    if (id === upper) {
      return id;
    }
  }
  return null;
}

function matchLandmarkId(raw: string | undefined): LandmarkZoneId | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  for (const id of LANDMARK_ZONE_IDS) {
    if (id === lower) {
      return id;
    }
  }
  return null;
}

export function parseLaunchQueryFlags(searchStr: string): LaunchQueryFlags {
  const trimmed = searchStr.trim();
  const hashCutIdx = trimmed.indexOf('#');
  const withoutHash = hashCutIdx >= 0 ? trimmed.slice(0, hashCutIdx) : trimmed;

  const qIdx = withoutHash.indexOf('?');
  const queryBody =
    qIdx >= 0
      ? withoutHash.slice(qIdx + 1)
      : withoutHash.includes('=')
        ? withoutHash
        : '';

  const rawParams: Record<string, string> = {};
  if (queryBody.length > 0) {
    const pairs = queryBody.split('&');
    for (const pair of pairs) {
      if (pair.length === 0) continue;
      const eqIdx = pair.indexOf('=');
      const rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
      const rawVal = eqIdx >= 0 ? pair.slice(eqIdx + 1) : '';
      const key = safeDecodeQueryToken(rawKey).trim();
      if (key.length > 0) {
        rawParams[key] = safeDecodeQueryToken(rawVal).trim();
      }
    }
  }

  const autostartToken = (rawParams['autostart'] ?? '').toLowerCase();
  const autostart =
    autostartToken === '1' ||
    autostartToken === 'true' ||
    autostartToken === 'yes';

  const hubId = matchDepotId(rawParams['hub']);
  const landmarkId = matchLandmarkId(rawParams['landmark']);

  return Object.freeze({
    autostart,
    hubId,
    landmarkId,
    rawParams: Object.freeze(rawParams),
  });
}
