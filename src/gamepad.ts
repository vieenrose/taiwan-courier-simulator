// Browser Gamepad API — W3C "standard" mapping (Xbox / DualShock 4 / DualSense),
// with configurable deadzone, non-linear steering power curve, right-stick look,
// and ETS2 truck bindings (turn signals, retarder, sequential shift, look-center).
//
// Standard mapping indices:
//   axes[0]/[1] left stick, axes[2]/[3] right stick (camera look)
//   buttons: 0 A/Cross (interact), 1 B/Circle (handbrake), 2 X/Square (retarder cycle),
//            3 Y/Triangle (camera cycle), 4 LB/L1 (left signal), 5 RB/R1 (right signal),
//            6 LT/L2 (analog brake), 7 RT/R2 (analog throttle),
//            8 Back/Share (reset to road), 9 Start/Menu (pause),
//            10 L3 (horn), 11 R3 (center look),
//            12 D-Pad Up (shift up / CC+), 13 D-Pad Down (shift down / CC-),
//            14 D-Pad Left (steer left), 15 D-Pad Right (steer right)

import {
  applySteeringCurve,
  DEFAULT_GAMEPAD_DEADZONE,
  DEFAULT_STEERING_NON_LINEARITY,
} from "./physics/steeringCurve";
export { applySteeringCurve };

export interface PadState {
  connected: boolean;
  id: string;
  mapping: string;
  /** -1 (stick right / D) .. +1 (stick left / A), matching keyboard steer convention where +1 = left */
  steer: number;
  /** Right stick look X/Y in [-1, 1] after deadzone (+X = look right, +Y = stick down). */
  lookX: number;
  lookY: number;
  throttle: number; // 0..1 analog (RT / R2)
  brake: number;    // 0..1 analog (LT / L2)
  handbrake: boolean;
  horn: boolean;
  // edge-triggered taps (true only on the frame the button goes down)
  interact: boolean;     // A / Cross (button 0)
  interactHeld: boolean; // A / Cross held down (for hold-to-service actions)
  camera: boolean;       // Y / Triangle (button 3)
  pause: boolean;        // Menu / Options (button 9)
  reset: boolean;        // Back / Share (button 8)
  blinkerLeft: boolean;  // LB / L1 (button 4)
  blinkerRight: boolean; // RB / R1 (button 5)
  retarderCycle: boolean;// X / Square (button 2)
  lookCenter: boolean;   // R3 (button 11)
  dpadUp: boolean;       // D-Pad Up (button 12)
  dpadDown: boolean;     // D-Pad Down (button 13)
  /** Phase 10 chord actions (non-conflicting with Phase 1–9 single-button bindings). */
  wiperCycle: boolean;          // LB+RB (4+5)
  headlightMode: boolean;       // L3+R3 (10+11)
  weatherCycle: boolean;        // D-Pad Left+Right (14+15)
  cabSuspensionCycle: boolean;  // D-Pad Up+Down (12+13)
}

/** Simulated pad for headless verification (no physical pad needed). Enabled via __tts.simulatePad(). */
export const padSim = {
  enabled: false,
  axes: [0, 0, 0, 0],
  buttons: new Array(16).fill(0) as number[],
};

export class GamepadReader {
  private smoothedSteer = 0;
  private prevButtons = new Array(16).fill(false);
  private lastPadIndex = -1;
  private deadzone = DEFAULT_GAMEPAD_DEADZONE;
  private nonLinearity = DEFAULT_STEERING_NON_LINEARITY;
  onConnect: ((id: string) => void) | null = null;
  onDisconnect: ((id: string) => void) | null = null;
  private wasConnectedId = "";

  constructor(opts?: { deadzone?: number; nonLinearity?: number }) {
    if (opts?.deadzone !== undefined || opts?.nonLinearity !== undefined) {
      this.setTuning(opts.deadzone ?? this.deadzone, opts.nonLinearity ?? this.nonLinearity);
    }
    window.addEventListener("gamepadconnected", (e) => {
      this.onConnect?.(e.gamepad.id);
    });
    window.addEventListener("gamepaddisconnected", (e) => {
      this.onDisconnect?.(e.gamepad.id);
    });
  }

  /** Apply persisted Settings tuning for stick deadzone [0.06..0.25] and non-linearity [1.0..2.5]. */
  setTuning(deadzone: number, nonLinearity: number): void {
    this.deadzone = Math.max(0.06, Math.min(0.25, deadzone));
    this.nonLinearity = Math.max(1.0, Math.min(2.5, nonLinearity));
  }

  /** Test/debug hook: feed a fake standard-mapping pad. axes/buttons optional. */
  simulate(partial: { axes?: number[]; buttons?: Record<number, number> } | null) {
    if (!partial) {
      padSim.enabled = false;
      padSim.axes = [0, 0, 0, 0];
      padSim.buttons = new Array(16).fill(0);
      return;
    }
    padSim.enabled = true;
    if (partial.axes) padSim.axes = [...partial.axes, 0, 0, 0, 0].slice(0, 4);
    if (partial.buttons) {
      for (const [k, v] of Object.entries(partial.buttons)) {
        const idx = Number(k);
        if (idx >= 0 && idx < 16) padSim.buttons[idx] = v;
      }
    }
  }

  private pickPad(): Gamepad | null {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const live = Array.from(pads).filter((p): p is Gamepad => !!p && p.connected);
    if (live.length === 0) return null;
    for (const p of live) {
      const active =
        Math.abs(p.axes[0] ?? 0) > this.deadzone ||
        Math.abs(p.axes[2] ?? 0) > this.deadzone ||
        p.buttons.some((b) => b.pressed || b.value > 0.05);
      if (active) { this.lastPadIndex = p.index; return p; }
    }
    const last = live.find((p) => p.index === this.lastPadIndex);
    if (last) return last;
    this.lastPadIndex = live[0].index;
    return live[0];
  }

  poll(dt: number): PadState {
    const out: PadState = {
      connected: false, id: "", mapping: "",
      steer: 0, lookX: 0, lookY: 0,
      throttle: 0, brake: 0, handbrake: false, horn: false,
      interact: false, interactHeld: false, camera: false, pause: false, reset: false,
      blinkerLeft: false, blinkerRight: false, retarderCycle: false,
      lookCenter: false, dpadUp: false, dpadDown: false,
      wiperCycle: false, headlightMode: false, weatherCycle: false, cabSuspensionCycle: false,
    };

    let axes: number[] = [0, 0, 0, 0];
    let buttons: { pressed: boolean; value: number }[] = [];
    let id = "";
    let mapping = "";

    if (padSim.enabled) {
      axes = padSim.axes;
      buttons = padSim.buttons.map((v) => ({ pressed: v > 0.05, value: v }));
      id = "Simulated standard pad (test hook)";
      mapping = "standard";
      out.connected = true;
    } else {
      const pad = this.pickPad();
      if (!pad) {
        this.smoothedSteer *= Math.max(0, 1 - dt * 6);
        this.prevButtons = new Array(16).fill(false);
        if (this.wasConnectedId) { this.wasConnectedId = ""; }
        return out;
      }
      axes = [...pad.axes];
      buttons = pad.buttons.map((b) => ({ pressed: b.pressed, value: b.value }));
      id = pad.id;
      mapping = pad.mapping || "";
      out.connected = true;
      if (this.wasConnectedId !== pad.id) {
        this.wasConnectedId = pad.id;
        this.onConnect?.(pad.id);
      }
    }
    out.id = id;
    out.mapping = mapping;

    const btn = (i: number) => buttons[i] ?? { pressed: false, value: 0 };
    const btnVal = (i: number) => Math.max(0, Math.min(1, btn(i).value));

    const chordLB_RB = btn(4).pressed && btn(5).pressed;
    const chordL3_R3 = btn(10).pressed && btn(11).pressed;
    const chordDpadLR = btn(14).pressed && btn(15).pressed;
    const chordDpadUD = btn(12).pressed && btn(13).pressed;

    // Steering: configurable deadzone + non-linear power curve, D-Pad Left(14)/Right(15) override
    let steerTarget = -applySteeringCurve(axes[0] ?? 0, this.deadzone, this.nonLinearity);
    if (!chordDpadLR) {
      if (btn(14).pressed) steerTarget = 1;
      else if (btn(15).pressed) steerTarget = -1;
    } else {
      steerTarget = 0;
    }
    const smoothing = steerTarget !== 0 ? 15 : 11;
    this.smoothedSteer += (steerTarget - this.smoothedSteer) * Math.min(1, dt * smoothing);
    if (Math.abs(this.smoothedSteer) < 0.001) this.smoothedSteer = 0;
    out.steer = Math.max(-1, Math.min(1, this.smoothedSteer));

    // Right Stick look-around (axes[2], axes[3])
    out.lookX = applySteeringCurve(axes[2] ?? 0, Math.max(0.10, this.deadzone), 1.4);
    out.lookY = applySteeringCurve(axes[3] ?? 0, Math.max(0.10, this.deadzone), 1.4);

    // Analog triggers & held controls
    out.throttle = btnVal(7);
    out.brake = btnVal(6);
    out.handbrake = btn(1).pressed;
    out.horn = btn(10).pressed && !chordL3_R3;

    // Edge-triggered actions
    const edge = (i: number) => {
      const now = btn(i).pressed;
      const was = this.prevButtons[i];
      return now && !was;
    };
    const edgeChord = (a: number, b: number) => {
      const now = btn(a).pressed && btn(b).pressed;
      const was = this.prevButtons[a] && this.prevButtons[b];
      return now && !was;
    };
    out.interactHeld = btn(0).pressed;
    out.interact = edge(0);
    out.retarderCycle = edge(2);
    out.camera = edge(3);
    out.blinkerLeft = edge(4) && !chordLB_RB;
    out.blinkerRight = edge(5) && !chordLB_RB;
    out.reset = edge(8);
    out.pause = edge(9);
    out.lookCenter = edge(11) && !chordL3_R3;
    out.dpadUp = edge(12) && !chordDpadUD;
    out.dpadDown = edge(13) && !chordDpadUD;
    out.wiperCycle = edgeChord(4, 5);
    out.headlightMode = edgeChord(10, 11);
    out.weatherCycle = edgeChord(14, 15);
    out.cabSuspensionCycle = edgeChord(12, 13);

    for (let i = 0; i < 16; i++) this.prevButtons[i] = btn(i).pressed;
    return out;
  }

  /** Guarded rumble (Chrome + vibrationActuator). Silently skipped where unsupported. */
  rumble(durationMs = 220, strong = 0.7, weak = 0.35) {
    try {
      if (padSim.enabled) return;
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const p of pads) {
        if (!p || !p.connected) continue;
        const act = (p as any).vibrationActuator;
        if (act && typeof act.playEffect === "function") {
          void act.playEffect("dual-rumble", {
            duration: durationMs,
            strongMagnitude: strong,
            weakMagnitude: weak,
          }).catch(() => undefined);
        }
      }
    } catch { /* unsupported — fine */ }
  }
}
