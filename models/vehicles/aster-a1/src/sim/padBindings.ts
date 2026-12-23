/**
 * Gamepad, wheel and pedal bindings for the test drive (TEST_DRIVE 7): every action can be given a button or an
 * axis of any controller the browser sees, and the pedals and steering can be analogue (a trigger, a stick, a
 * wheel's pedal) or on/off (a button, worked through the keys' ramps as a key would be). Plain logic, so it is
 * tested under node; ui/gamepad.ts reads the controller each frame and ui/PadPanel.tsx sets the bindings.
 */

import { PAD, newHeld, type Held, type PadControls } from './testDriveLogic.ts'

/** A button (value 0 to 1) or one direction of an axis: 0 at `rest`, 1 at `full` (a pedal −1 to 1, a stick 0 to −1). */
export type PadInput =
  | { kind: 'button'; index: number }
  | { kind: 'axis'; index: number; rest: number; full: number }

/** An input given to a control. `ramp`: on/off, moved through the keys' ramps (and the clutch's anti-stall). */
export interface PadBinding {
  input: PadInput
  ramp: boolean
}

/** Controls with a position: the pedals, the steering's two halves and the orbit camera's look. */
export const ANALOGUE = ['throttle', 'brake', 'clutch', 'handbrake', 'left', 'right', 'lookLeft', 'lookRight', 'lookUp', 'lookDown'] as const
export type AnalogueId = (typeof ANALOGUE)[number]

/** Controls that can be on/off instead (the look stays analogue). */
export const RAMPABLE = new Set<string>(['throttle', 'brake', 'clutch', 'handbrake', 'left', 'right'])

export const ANALOGUE_LABELS: Record<AnalogueId, string> = {
  throttle: 'Accelerate', brake: 'Brake', clutch: 'Clutch', handbrake: 'Handbrake', left: 'Steer left', right: 'Steer right',
  lookLeft: "Look left (orbit, driver's seat)", lookRight: "Look right (orbit, driver's seat)", lookUp: "Look up (orbit, driver's seat)", lookDown: "Look down (orbit, driver's seat)",
}

/** Bindings by control or action id (the keyboard's action ids); null where nothing is bound. */
export type PadMap = Record<string, PadBinding | null>

const button = (index: number, ramp = false): PadBinding => ({ input: { kind: 'button', index }, ramp })
const axis = (index: number, full: number): PadBinding => ({ input: { kind: 'axis', index, rest: 0, full }, ramp: false })

/** The browser's standard mapping: button and axis numbers. */
export const STANDARD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 }

/**
 * The defaults: triggers for accelerator and brake (analogue), LB the clutch and B the handbrake (on/off), the left
 * stick steers, the right stick looks, Y and X change gear, Start turns the key, A and Back the cameras, RB picture
 * in picture, the d-pad slow motion, pause, replay and the hazards, and pressing a stick indicates to its side.
 */
export function defaultPadMap(): PadMap {
  const b = STANDARD
  return {
    throttle: button(b.rt), brake: button(b.lt), clutch: button(b.lb, true), handbrake: button(b.b, true),
    left: axis(0, -1), right: axis(0, 1),
    lookLeft: axis(2, -1), lookRight: axis(2, 1), lookUp: axis(3, -1), lookDown: axis(3, 1),
    ignition: button(b.start), up: button(b.y), down: button(b.x), driving: button(b.a), system: button(b.back),
    pip: button(b.rb), slow: button(b.up), pause: button(b.down), replay: button(b.left),
    indicateLeft: button(b.l3), indicateRight: button(b.r3), hazards: button(b.right),
  }
}

/**
 * A map kept from an earlier visit, with the defaults of actions added since: unless the player has put that button or
 * axis to another use. (An action the player cleared is there as null, and stays so.)
 */
export function withNewActions(saved: PadMap): PadMap {
  const map = { ...saved }
  for (const [id, binding] of Object.entries(defaultPadMap())) {
    if (id in saved || !binding) continue
    map[id] = Object.values(saved).some((b) => b && sameInput(b.input, binding.input)) ? null : binding
  }
  return map
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

/** An input's value, 0 to 1. */
export function inputValue(input: PadInput, axes: ArrayLike<number>, buttons: ArrayLike<number>) {
  if (input.kind === 'button') return clamp01(buttons[input.index] ?? 0)
  const span = input.full - input.rest
  return span === 0 ? 0 : clamp01(((axes[input.index] ?? input.rest) - input.rest) / span)
}

/** Two inputs are the same if they are the same button, or the same axis moved the same way. */
export function sameInput(a: PadInput, b: PadInput) {
  if (a.kind !== b.kind || a.index !== b.index) return false
  if (a.kind === 'button' || b.kind === 'button') return true
  return Math.sign(a.full - a.rest) === Math.sign(b.full - b.rest)
}

/** Gives `id` this input, taking it from any other control or action that had it. Returns a new map. */
export function assign(map: PadMap, id: string, input: PadInput): PadMap {
  const next: PadMap = {}
  for (const [k, v] of Object.entries(map)) next[k] = v && sameInput(v.input, input) ? null : v
  // An axis or a trigger starts analogue, any other button on/off (the panel switches either way).
  const ramp = RAMPABLE.has(id) && input.kind === 'button' && !isTrigger(input)
  next[id] = { input, ramp }
  return next
}

const isTrigger = (input: PadInput) => input.kind === 'button' && (input.index === STANDARD.lt || input.index === STANDARD.rt)

/** What one reading asks for: analogue positions, on/off controls held, look, and the actions just pressed. */
export interface PadState {
  controls: PadControls
  held: Held
  look: { x: number; y: number }
  presses: string[]
}

export const newPadState = (): PadState => ({
  controls: { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: null },
  held: newHeld(),
  look: { x: 0, y: 0 },
  presses: [],
})

/** A pedal counts from a little way in (`PAD.trigger`), so a resting foot or finger does not touch it. */
const pedal = (x: number) => clamp01((x - PAD.trigger) / (1 - PAD.trigger))

/** A stick or wheel half: past the dead zone, with the curve for fine control near the centre. */
const stick = (x: number, curve: number) => (x <= PAD.deadzone ? 0 : Math.pow(clamp01((x - PAD.deadzone) / (1 - PAD.deadzone)), curve))

/** On/off with a little hysteresis, so a half-pressed button does not chatter. */
const onOff = (x: number, was: boolean) => (was ? x > 0.35 : x > 0.55)

/**
 * Reads a controller through `map`. `was` holds which actions were down last time (updated here), so each press is
 * reported once; `out` is filled in place. Steer is +1 full left, as the keys (null when the steering is centred or
 * on/off).
 */
export function readBindings(map: PadMap, axes: ArrayLike<number>, buttons: ArrayLike<number>, was: Record<string, boolean>, out: PadState = newPadState()) {
  const value = (id: string) => {
    const b = map[id]
    return b ? inputValue(b.input, axes, buttons) : 0
  }
  const c = out.controls
  for (const id of ['throttle', 'brake', 'clutch', 'handbrake'] as const) {
    const b = map[id]
    const v = value(id)
    if (b?.ramp) {
      c[id] = 0
      out.held[id] = onOff(v, out.held[id])
    } else {
      c[id] = pedal(v)
      out.held[id] = false
    }
  }
  let steer = 0
  for (const [id, sign] of [['left', 1], ['right', -1]] as const) {
    const b = map[id]
    const v = value(id)
    if (b?.ramp) out.held[id] = onOff(v, out.held[id])
    else {
      out.held[id] = false
      steer += sign * stick(v, PAD.curve)
    }
  }
  c.steer = steer === 0 ? null : steer
  out.look.x = stick(value('lookRight'), 1) - stick(value('lookLeft'), 1)
  out.look.y = stick(value('lookDown'), 1) - stick(value('lookUp'), 1)
  out.presses.length = 0
  for (const [id, b] of Object.entries(map)) {
    if (!b || (ANALOGUE as readonly string[]).includes(id)) continue
    const down = onOff(inputValue(b.input, axes, buttons), !!was[id])
    if (down && !was[id]) out.presses.push(id)
    was[id] = down
  }
  return out
}

/** Marks every bound action as down if it is down now, so nothing fires when reading starts again (after a capture). */
export function settle(map: PadMap, axes: ArrayLike<number>, buttons: ArrayLike<number>, was: Record<string, boolean>) {
  for (const [id, b] of Object.entries(map)) if (b) was[id] = inputValue(b.input, axes, buttons) > 0.45
}

/**
 * Learning an input: the player presses (or turns, or pushes) the control they want and lets go. A button is taken
 * as soon as it goes down. An axis is taken once it has moved at least half its range from where it started and has
 * come back and settled: where it settles is its rest and the furthest it went its full travel. That calibrates a
 * wheel's pedals, which rest at −1 or +1, and works round browsers that report an untouched axis as 0.
 */
export interface Capture {
  axes: number[]
  buttons: number[]
  /** The axis being moved, the furthest it went, and how long it has been settled since coming back, s. */
  index: number
  extreme: number
  settled: number
  last: number
}

export const CAPTURE = { travel: 0.5, back: 0.4, still: 0.02, settle: 0.15 }

export function newCapture(axes: ArrayLike<number>, buttons: ArrayLike<number>): Capture {
  return { axes: Array.from(axes), buttons: Array.from(buttons), index: -1, extreme: 0, settled: 0, last: 0 }
}

/** One frame of learning; returns the input once it is known, otherwise null. */
export function captureStep(c: Capture, axes: ArrayLike<number>, buttons: ArrayLike<number>, dt: number): PadInput | null {
  for (let i = 0; i < buttons.length; i++) {
    if ((buttons[i] ?? 0) > 0.5 && (c.buttons[i] ?? 0) <= 0.5) return { kind: 'button', index: i }
    // A button already down when learning started counts once it has been let go.
    if ((buttons[i] ?? 0) <= 0.5) c.buttons[i] = buttons[i] ?? 0
  }
  if (c.index < 0) {
    let best = -1
    let most = CAPTURE.travel
    for (let i = 0; i < axes.length; i++) {
      const moved = Math.abs((axes[i] ?? 0) - (c.axes[i] ?? 0))
      if (moved > most) {
        most = moved
        best = i
      }
    }
    if (best < 0) return null
    c.index = best
    c.extreme = axes[best]
    c.last = axes[best]
    c.settled = 0
    return null
  }
  const v = axes[c.index] ?? 0
  const start = c.axes[c.index] ?? 0
  // Still going further out: follow it.
  if (Math.abs(v - start) > Math.abs(c.extreme - start) && Math.sign(v - start) === Math.sign(c.extreme - start)) c.extreme = v
  const back = Math.abs(c.extreme - v) > CAPTURE.back
  c.settled = back && Math.abs(v - c.last) < CAPTURE.still ? c.settled + dt : 0
  c.last = v
  if (c.settled < CAPTURE.settle) return null
  // Settled: an axis that rests at either end (a pedal) or in the middle (a stick, a wheel).
  const rest = Math.abs(v) < 0.2 ? 0 : v
  if (Math.abs(c.extreme - rest) < CAPTURE.travel) return null
  return { kind: 'axis', index: c.index, rest, full: c.extreme }
}

const STANDARD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'Left stick press', 'Right stick press', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home']

/** An input as the player would name it. `standard`: the controller uses the browser's standard mapping. */
export function inputName(input: PadInput, standard: boolean) {
  if (input.kind === 'button') return standard ? (STANDARD_BUTTONS[input.index] ?? `Button ${input.index}`) : `Button ${input.index}`
  const up = input.full > input.rest
  if (standard && input.index < 4 && input.rest === 0) {
    const side = input.index < 2 ? 'Left stick' : 'Right stick'
    const way = input.index % 2 === 0 ? (up ? 'right' : 'left') : up ? 'down' : 'up'
    return `${side} ${way}`
  }
  const from = input.rest === 0 ? '' : ` from ${input.rest > 0 ? '+' : ''}${input.rest.toFixed(1)}`
  return `Axis ${input.index} ${up ? '+' : '−'}${from}`
}
