import type { Action } from '@openteardown/core/controls'
import { currentDriver, currentTruck, DRIVING_CAMERAS, SYSTEM_CAMERAS, useDrive } from '../sim/driveStore.ts'
import { LAMP, type Held } from '../sim/driveHand.ts'
import { MAIN_L, MAIN_R } from '../sim/gearbox.ts'
import { bindings, readPad, type PadPress, type PadRaw, usePadBindings } from '../sim/padBindings.ts'

/**
 * The truck's keys (TRUCK.md phase 9 step 2; the defaults are TRUCK_REVAMP.md 4.7's: the car's wherever both have the control). Every one can be given
 * another key in the menu's Keys panel (core's useKeys and KeysPanel keep the choice). Keys only say what the driver does:
 * driveHand.ts turns them into the truck's controls.
 *
 * The truck's own copy of the car's test drive pattern (shared at the join, TRUCK.md phase 5 and section 8).
 */

const dr = currentDriver
const td = () => useDrive.getState()
const hold = (k: keyof Held) => (down: boolean) => {
  dr().keys[k] = down
}
/** Runs with the truck when there is one. */
const withTruck = (fn: (t: NonNullable<ReturnType<typeof currentTruck>>) => void) => () => {
  const t = currentTruck()
  if (t) fn(t)
}
const slot = (main: number) => withTruck((t) => dr().slot(main, t))

export const ACTIONS: Action[] = [
  { id: 'throttle', label: 'Accelerator', keys: ['KeyW', 'ArrowUp'], hold: hold('throttle') },
  { id: 'brake', label: 'Brake', keys: ['KeyS', 'ArrowDown'], hold: hold('brake') },
  { id: 'clutch', label: 'Clutch', keys: ['ShiftLeft', 'ShiftRight'], hold: hold('clutch') },
  { id: 'left', label: 'Steer left', keys: ['KeyA', 'ArrowLeft'], hold: hold('left') },
  { id: 'right', label: 'Steer right', keys: ['KeyD', 'ArrowRight'], hold: hold('right') },
  { id: 'up', label: 'Gear up (+): not at Ultra Realistic', keys: ['KeyE', 'Equal'], press: withTruck((t) => dr().shift(1, t)) },
  { id: 'down', label: 'Gear down (−): not at Ultra Realistic', keys: ['KeyQ', 'Minus'], press: withTruck((t) => dr().shift(-1, t)) },
  { id: 'slot1', label: 'Lever to 1/5 (Automatic: drive)', keys: ['Digit1'], press: slot(2) },
  { id: 'slot2', label: 'Lever to 2/6', keys: ['Digit2'], press: slot(3) },
  { id: 'slot3', label: 'Lever to 3/7', keys: ['Digit3'], press: slot(4) },
  { id: 'slot4', label: 'Lever to 4/8', keys: ['Digit4'], press: slot(5) },
  { id: 'slotL', label: 'Lever to LO, the crawler (Automatic: low held)', keys: ['Digit5'], press: slot(MAIN_L) },
  { id: 'slotR', label: 'Lever to R, reverse', keys: ['KeyR'], press: slot(MAIN_R) },
  { id: 'neutral', label: 'Lever to neutral', keys: ['KeyN', 'Digit0'], press: slot(0) },
  { id: 'range', label: 'Range switch: LOW or HIGH (preselects)', keys: ['KeyZ'], press: () => dr().toggleRange(currentTruck()) },
  { id: 'split', label: 'Splitter button: DIRECT or OVERDRIVE (preselects)', keys: ['KeyX'], press: () => dr().toggleSplit() },
  { id: 'stalk', label: 'Engine brake: next stage (from the last, off)', keys: ['KeyB'], press: () => dr().cycleStalk() },
  { id: 'stalkUp', label: 'Engine brake: a stage less', keys: [], press: () => dr().stalk(-1) },
  { id: 'park', label: 'Spring brake valve (park, release)', keys: ['Space'], press: () => dr().togglePark() },
  { id: 'locks', label: 'Lock switch: next position (from the last, off)', keys: ['KeyJ'], press: () => dr().cycleLocks() },
  { id: 'locksDown', label: 'Lock switch: back a position', keys: [], press: () => dr().locks(-1) },
  { id: 'frontDrive', label: 'Front drive switch (8x4, 8x8)', keys: ['KeyO'], press: () => dr().toggleFront() },
  { id: 'handUp', label: 'Hand throttle up', keys: ['BracketRight'], press: () => dr().handThrottle(1) },
  { id: 'handDown', label: 'Hand throttle down (off below its lowest)', keys: ['BracketLeft'], press: () => dr().handThrottle(-1) },
  { id: 'horn', label: 'Horn (while held)', keys: ['KeyY'], hold: hold('horn') },
  { id: 'headlamps', label: 'Headlamp switch (Auto, Off, Side, Dipped)', keys: ['KeyH'], press: () => dr().cycleLamps() },
  { id: 'mainBeam', label: 'Main beam', keys: ['KeyF'], press: () => dr().toggleLamp(LAMP.main) },
  { id: 'flash', label: 'Flash the main beam (while held)', keys: ['KeyG'], hold: (down) => dr().flash(down) },
  { id: 'indicateLeft', label: 'Indicate left (again to cancel)', keys: ['Comma'], press: () => dr().toggleLamp(LAMP.left) },
  { id: 'indicateRight', label: 'Indicate right (again to cancel)', keys: ['Period'], press: () => dr().toggleLamp(LAMP.right) },
  { id: 'hazardLamps', label: 'Hazard lamps', keys: ['KeyK'], press: () => dr().toggleLamp(LAMP.hazards) },
  { id: 'beacon', label: 'Beacons', keys: ['KeyU'], press: () => dr().toggleLamp(LAMP.beacon) },
  { id: 'ignition', label: 'Start or stop the engine', keys: ['KeyI'], press: () => dr().startStop(!!currentTruck()?.engine.running) },
  { id: 'hold', label: 'Automatic: hold the gear', keys: ['Slash'], press: () => dr().toggleHold() },
  { id: 'diagnostics', label: 'Ultra Realistic: shift diagnostics', keys: ['Semicolon'], press: () => td().setDiagnostics(!td().diagnostics) },
  { id: 'driving', label: "Driving camera (chase, driver's seat, orbit)", keys: ['KeyV'], press: () => td().nextCamera(DRIVING_CAMERAS) },
  { id: 'system', label: 'System camera (next)', keys: ['KeyC'], press: () => td().nextCamera(SYSTEM_CAMERAS) },
  { id: 'sound', label: 'Sound on or off', keys: ['KeyM'], press: () => td().setSound(!td().sound) },
  { id: 'slow', label: 'Slow motion (1, ¼, 1/10)', keys: ['KeyT'], press: () => td().cycleTimeScale() },
  { id: 'pause', label: 'Pause', keys: ['KeyP'], press: () => td().togglePause() },
  { id: 'replay', label: 'Replay the last 30 s (again to drive on)', keys: ['KeyL'], press: () => (td().replay ? td().stopReplay() : td().startReplay()) },
  { id: 'recover', label: 'Reset where it is', keys: ['Backspace'], press: () => td().recover() },
  { id: 'home', label: 'Back to the yard', keys: ['Home'], press: () => td().goTo('yard') },
]

// ---- The pad, read once a frame ---------------------------------------------------------------------------------------

let padHeld = new Set<PadPress>()
let padSeen = false
/** The pad's lever: the slot last pushed into, so a stick held there is one push. */
let padSlot = -1

const PRESS: Partial<Record<PadPress, () => void>> = {
  gearUp: withTruck((t) => dr().shift(1, t)),
  gearDown: withTruck((t) => dr().shift(-1, t)),
  neutral: slot(0),
  range: () => dr().toggleRange(currentTruck()),
  split: () => dr().toggleSplit(),
  stalkDown: () => {
    const d = dr()
    // One button steps round the stalk's four positions when nothing is bound to "a stage less".
    if (bindings().stalkUp === null && d.sw.engineBrake === 3) d.sw.engineBrake = 0
    else d.stalk(1)
  },
  stalkUp: () => dr().stalk(-1),
  park: () => dr().togglePark(),
  locksUp: () => dr().locks(1),
  locksDown: () => dr().locks(-1),
  front: () => dr().toggleFront(),
  handUp: () => dr().handThrottle(1),
  handDown: () => dr().handThrottle(-1),
  lamps: () => dr().cycleLamps(),
  camera: () => td().cycleCamera(1),
  pause: () => td().togglePause(),
  replay: () => (td().replay ? td().stopReplay() : td().startReplay()),
  recover: () => td().recover(),
}

/** The first pad connected, as the Gamepad API has it, or null. */
export function firstPad(): PadRaw | null {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return null
  for (const gp of navigator.getGamepads()) if (gp && gp.connected) return gp
  return null
}

/**
 * Reads the pad into the driver: its pedals and steering (analogue), the right stick as the hand on the lever (pushed into
 * a slot of the H, it sends the hand there), and its buttons' presses. Nothing when no pad is connected.
 */
export function pollPad() {
  const raw = firstPad()
  const d = dr()
  if (!raw) {
    if (padSeen) {
      d.pad.throttle = d.pad.brake = d.pad.clutch = 0
      d.pad.steer = null
      padSeen = false
    }
    return
  }
  const map = bindings(usePadBindings.getState().chosen)
  const f = readPad(raw, map, padHeld)
  if (!padSeen) {
    padSeen = true
    td().say('Pad connected: RT accelerates, LT brakes, LB is the clutch, the right stick is the lever (change them in Settings, Controls).')
  }
  d.pad.throttle = f.pedals.throttle
  d.pad.brake = f.pedals.brake
  d.pad.clutch = f.pedals.clutch
  // The stick steers while it is off centre; let go, the wheel comes back as it does from the keys (and the keys work).
  d.pad.steer = f.axes.steer !== 0 ? f.axes.steer : null
  // The lever: the stick pushed well into a slot's direction sends the hand there once.
  const x = f.axes.leverX, y = f.axes.leverY
  const t = currentTruck()
  if (t && Math.hypot(x, y) > 0.7 && Math.abs(y) > 0.5) {
    const plane = x < -0.5 ? -1 : x > 0.5 ? 1 : 0
    const main = plane < 0 ? (y > 0 ? MAIN_R : MAIN_L) : 2 + 2 * plane + (y > 0 ? 0 : 1)
    if (main !== padSlot) d.slot(main, t)
    padSlot = main
  } else if (Math.hypot(x, y) < 0.3) padSlot = -1
  d.keys.horn = d.keys.horn || f.held.has('horn')
  if (f.down.has('key') || (padHeld.has('key') && !f.held.has('key'))) d.ignition(f.held.has('key'), !!t?.engine.running)
  if (!f.held.has('horn') && padHeld.has('horn')) d.keys.horn = false
  for (const p of f.down) PRESS[p]?.()
  padHeld = f.held
}
