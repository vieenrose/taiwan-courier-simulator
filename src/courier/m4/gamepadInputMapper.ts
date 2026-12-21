import type {
  GamepadEventContext,
  GamepadGlyphMap,
  GamepadProfileId,
  ProcessedGamepadFrame,
  RawGamepadButtonInput,
  RumblePulseEvent,
} from './types.ts';

export const LEFT_STICK_DEADZONE = 0.08 as const;
export const STEERING_CURVE_EXPONENT = 1.65 as const;
export const HIGH_SPEED_STEER_ATTENUATION_FLOOR = 0.42 as const;
export const HIGH_SPEED_STEER_REF_KMH = 90 as const;

const BUTTON_CONFIRM_SCAN = 0;
const BUTTON_CANCEL = 1;
const BUTTON_DOORS_TAIL_LIFT = 2;
const BUTTON_ENTER_EXIT_CAB = 3;
const BUTTON_BLINKER_LEFT = 4;
const BUTTON_BLINKER_RIGHT = 5;
const BUTTON_LT_BRAKE = 6;
const BUTTON_RT_THROTTLE = 7;
const BUTTON_R3_CAMERA = 11;
const BUTTON_DPAD_UP_HEADLIGHTS = 12;
const BUTTON_DPAD_RIGHT_WIPERS = 15;

const STANDARD_BUTTON_COUNT = 16;
const DIGITAL_PRESS_THRESHOLD = 0.5;

const PLAYSTATION_GLYPHS_BASE = {
  confirm: '✕',
  cancel: '○',
  doorsLift: '□',
  enterExit: '△',
  brake: 'L2',
  throttle: 'R2',
  blinkerLeft: 'L1',
  blinkerRight: 'R1',
  toggleCamera: 'R3',
  headlights: 'D↑',
  wipers: 'D→',
} as const;

const XBOX_GENERIC_GLYPHS_BASE = {
  confirm: 'A',
  cancel: 'B',
  doorsLift: 'X',
  enterExit: 'Y',
  brake: 'LT',
  throttle: 'RT',
  blinkerLeft: 'LB',
  blinkerRight: 'RB',
  toggleCamera: 'R3',
  headlights: 'D↑',
  wipers: 'D→',
} as const;

const GLYPH_MAPS: Readonly<Record<GamepadProfileId, GamepadGlyphMap>> = {
  dualsense: {
    profileId: 'dualsense',
    confirm: PLAYSTATION_GLYPHS_BASE.confirm,
    cancel: PLAYSTATION_GLYPHS_BASE.cancel,
    doorsLift: PLAYSTATION_GLYPHS_BASE.doorsLift,
    enterExit: PLAYSTATION_GLYPHS_BASE.enterExit,
    brake: PLAYSTATION_GLYPHS_BASE.brake,
    throttle: PLAYSTATION_GLYPHS_BASE.throttle,
    blinkerLeft: PLAYSTATION_GLYPHS_BASE.blinkerLeft,
    blinkerRight: PLAYSTATION_GLYPHS_BASE.blinkerRight,
    toggleCamera: PLAYSTATION_GLYPHS_BASE.toggleCamera,
    headlights: PLAYSTATION_GLYPHS_BASE.headlights,
    wipers: PLAYSTATION_GLYPHS_BASE.wipers,
  },
  dualshock4: {
    profileId: 'dualshock4',
    confirm: PLAYSTATION_GLYPHS_BASE.confirm,
    cancel: PLAYSTATION_GLYPHS_BASE.cancel,
    doorsLift: PLAYSTATION_GLYPHS_BASE.doorsLift,
    enterExit: PLAYSTATION_GLYPHS_BASE.enterExit,
    brake: PLAYSTATION_GLYPHS_BASE.brake,
    throttle: PLAYSTATION_GLYPHS_BASE.throttle,
    blinkerLeft: PLAYSTATION_GLYPHS_BASE.blinkerLeft,
    blinkerRight: PLAYSTATION_GLYPHS_BASE.blinkerRight,
    toggleCamera: PLAYSTATION_GLYPHS_BASE.toggleCamera,
    headlights: PLAYSTATION_GLYPHS_BASE.headlights,
    wipers: PLAYSTATION_GLYPHS_BASE.wipers,
  },
  xbox_standard: {
    profileId: 'xbox_standard',
    confirm: XBOX_GENERIC_GLYPHS_BASE.confirm,
    cancel: XBOX_GENERIC_GLYPHS_BASE.cancel,
    doorsLift: XBOX_GENERIC_GLYPHS_BASE.doorsLift,
    enterExit: XBOX_GENERIC_GLYPHS_BASE.enterExit,
    brake: XBOX_GENERIC_GLYPHS_BASE.brake,
    throttle: XBOX_GENERIC_GLYPHS_BASE.throttle,
    blinkerLeft: XBOX_GENERIC_GLYPHS_BASE.blinkerLeft,
    blinkerRight: XBOX_GENERIC_GLYPHS_BASE.blinkerRight,
    toggleCamera: XBOX_GENERIC_GLYPHS_BASE.toggleCamera,
    headlights: XBOX_GENERIC_GLYPHS_BASE.headlights,
    wipers: XBOX_GENERIC_GLYPHS_BASE.wipers,
  },
  generic: {
    profileId: 'generic',
    confirm: XBOX_GENERIC_GLYPHS_BASE.confirm,
    cancel: XBOX_GENERIC_GLYPHS_BASE.cancel,
    doorsLift: XBOX_GENERIC_GLYPHS_BASE.doorsLift,
    enterExit: XBOX_GENERIC_GLYPHS_BASE.enterExit,
    brake: XBOX_GENERIC_GLYPHS_BASE.brake,
    throttle: XBOX_GENERIC_GLYPHS_BASE.throttle,
    blinkerLeft: XBOX_GENERIC_GLYPHS_BASE.blinkerLeft,
    blinkerRight: XBOX_GENERIC_GLYPHS_BASE.blinkerRight,
    toggleCamera: XBOX_GENERIC_GLYPHS_BASE.toggleCamera,
    headlights: XBOX_GENERIC_GLYPHS_BASE.headlights,
    wipers: XBOX_GENERIC_GLYPHS_BASE.wipers,
  },
};

function cleanZero(value: number): number {
  return value === 0 ? 0 : value;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

function smoothstep01(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

function extractButtonAnalogValue(input: RawGamepadButtonInput | undefined): number {
  if (input === undefined) {
    return 0;
  }
  if (typeof input === 'number') {
    return clamp(input, 0, 1);
  }
  if (typeof input === 'boolean') {
    return input ? 1 : 0;
  }
  if (typeof input.value === 'number' && Number.isFinite(input.value)) {
    return clamp(input.value, 0, 1);
  }
  return input.pressed === true ? 1 : 0;
}

function extractButtonPressed(input: RawGamepadButtonInput | undefined): boolean {
  if (input === undefined) {
    return false;
  }
  if (typeof input === 'boolean') {
    return input;
  }
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= DIGITAL_PRESS_THRESHOLD;
  }
  if (input.pressed === true) {
    return true;
  }
  return typeof input.value === 'number' && Number.isFinite(input.value) && input.value >= DIGITAL_PRESS_THRESHOLD;
}

export function detectGamepadProfile(controllerId: string): GamepadProfileId {
  const normalized = controllerId.trim().toLowerCase();
  if (normalized.length === 0) {
    return 'generic';
  }
  if (
    normalized.includes('dualsense') ||
    normalized.includes('0ce6') ||
    normalized.includes('0df2')
  ) {
    return 'dualsense';
  }
  if (
    normalized.includes('dualshock') ||
    normalized.includes('054c') ||
    normalized.includes('09cc') ||
    normalized.includes('05c4')
  ) {
    return 'dualshock4';
  }
  if (
    normalized.includes('xbox') ||
    normalized.includes('xinput') ||
    normalized.includes('045e')
  ) {
    return 'xbox_standard';
  }
  return 'generic';
}

export function getGamepadGlyphMap(profileId: GamepadProfileId): GamepadGlyphMap {
  return GLYPH_MAPS[profileId];
}

export function mapStandardGamepad(
  rawAxes: readonly number[],
  rawButtons: readonly RawGamepadButtonInput[],
  speedKmh: number,
  vehicleLockedByTailLift: boolean,
  prevButtons: readonly RawGamepadButtonInput[],
  profileId: GamepadProfileId,
  context?: GamepadEventContext,
): ProcessedGamepadFrame {
  const rawX = clamp(rawAxes[0] ?? 0, -1, 1);
  const rawY = clamp(rawAxes[1] ?? 0, -1, 1);
  const radialMagnitude = Math.hypot(rawX, rawY);

  let deadzonedSteerAxis = 0;
  if (Math.abs(rawX) > LEFT_STICK_DEADZONE && radialMagnitude > LEFT_STICK_DEADZONE) {
    const normalizedMagnitude = (Math.abs(rawX) - LEFT_STICK_DEADZONE) / (1 - LEFT_STICK_DEADZONE);
    deadzonedSteerAxis = cleanZero(Math.sign(rawX) * clamp(normalizedMagnitude, 0, 1));
  }

  const curvedSteer =
    deadzonedSteerAxis === 0
      ? 0
      : Math.sign(deadzonedSteerAxis) * Math.pow(Math.abs(deadzonedSteerAxis), STEERING_CURVE_EXPONENT);

  const safeSpeedKmh = Math.max(0, Number.isFinite(speedKmh) ? Math.abs(speedKmh) : 0);
  const speedStep = smoothstep01(safeSpeedKmh / HIGH_SPEED_STEER_REF_KMH);
  const speedAttenuationFactor = cleanZero(
    1 - (1 - HIGH_SPEED_STEER_ATTENUATION_FLOOR) * speedStep,
  );

  const steering = cleanZero(clamp(curvedSteer * speedAttenuationFactor, -1, 1));

  const rawThrottle = extractButtonAnalogValue(rawButtons[BUTTON_RT_THROTTLE]);
  const throttle = vehicleLockedByTailLift ? 0 : cleanZero(rawThrottle);
  const brake = cleanZero(extractButtonAnalogValue(rawButtons[BUTTON_LT_BRAKE]));

  const snapshot: boolean[] = [];
  for (let i = 0; i < STANDARD_BUTTON_COUNT; i += 1) {
    snapshot.push(extractButtonPressed(rawButtons[i]));
  }

  const isRisingEdge = (index: number): boolean => {
    const nowPressed = snapshot[index] === true;
    const wasPressed = extractButtonPressed(prevButtons[index]);
    return nowPressed && !wasPressed;
  };

  const rumbleEvents: RumblePulseEvent[] = [];
  if (context?.onBridgeJoint === true) {
    rumbleEvents.push({
      strongMagnitude: 0.62,
      weakMagnitude: 0.38,
      durationMs: 110,
      reason: 'bridge_joint',
    });
  }
  if (context?.tailLiftJustLatched === true) {
    rumbleEvents.push({
      strongMagnitude: 0.85,
      weakMagnitude: 0.45,
      durationMs: 180,
      reason: 'tail_lift_latch',
    });
  }
  if (context?.parcelJustScanned === true) {
    rumbleEvents.push({
      strongMagnitude: 0.18,
      weakMagnitude: 0.72,
      durationMs: 75,
      reason: 'parcel_scan',
    });
  }

  return {
    profileId,
    glyphs: getGamepadGlyphMap(profileId),
    rawSteerAxis: cleanZero(rawX),
    deadzonedSteerAxis,
    speedAttenuationFactor,
    steering,
    throttle,
    brake,
    vehicleLockedByTailLift,
    scanConfirmPressed: isRisingEdge(BUTTON_CONFIRM_SCAN),
    cancelPressed: isRisingEdge(BUTTON_CANCEL),
    doorsTailLiftToggleRequested: isRisingEdge(BUTTON_DOORS_TAIL_LIFT),
    enterExitCabRequested: isRisingEdge(BUTTON_ENTER_EXIT_CAB),
    blinkerLeftToggleRequested: isRisingEdge(BUTTON_BLINKER_LEFT),
    blinkerRightToggleRequested: isRisingEdge(BUTTON_BLINKER_RIGHT),
    activePerspectiveToggleRequested: isRisingEdge(BUTTON_R3_CAMERA),
    headlightsToggleRequested: isRisingEdge(BUTTON_DPAD_UP_HEADLIGHTS),
    wiperCycleRequested: isRisingEdge(BUTTON_DPAD_RIGHT_WIPERS),
    pressedButtonsSnapshot: snapshot,
    rumbleEvents,
  };
}
