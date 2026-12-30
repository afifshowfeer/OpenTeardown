import type { Action } from '@openteardown/core/controls'
import { currentDriver, currentTruck, DRIVING_CAMERAS, SYSTEM_CAMERAS, useDrive } from '../sim/driveStore.ts'
import { LAMP, type Held } from '../sim/driveHand.ts'
import { MAIN_L, MAIN_R } from '../sim/gearbox.ts'
import { Assist } from '../sim/assists.ts'
import { StickCamera, StickLever } from '../sim/stickLever.ts'
import { bindings, inputName, leverStick, readPad, type PadPress, type PadRaw, usePadBindings } from '../sim/padBindings.ts'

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
  { id: 'slotL', label: 'Lever to L, the crawler (Automatic: low held)', keys: ['Digit5'], press: slot(MAIN_L) },
  { id: 'slotR', label: 'Lever to R, reverse', keys: ['KeyR'], press: slot(MAIN_R) },
  { id: 'neutral', label: 'Lever to neutral', keys: ['KeyN', 'Digit0'], press: slot(0) },
  { id: 'range', label: 'Range switch: LOW or HIGH (preselects)', keys: ['KeyZ'], press: () => dr().toggleRange(currentTruck()) },
  { id: 'split', label: 'Splitter button: L or H (preselects)', keys: ['KeyX'], press: () => dr().toggleSplit() },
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
/** The lever's stick, whether its hand is on the lever now, and the button that lends the stick to the camera. */
const lever = new StickLever()
let leverHeld = false
const stickCamera = new StickCamera()
/** A stick pushed right over turns the camera this fast, rad/s: round, and up or down. *Provisional.* */
const LOOK = { yaw: 2.4, pitch: 1.4 }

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
 * Reads the pad into the driver: its pedals and steering (analogue), a stick as the hand on the lever (sim/stickLever.ts) or,
 * while its button says so, as the camera's, and its buttons' presses. `dt` is the frame's real time, s. Nothing when no pad
 * is connected.
 */
export function pollPad(dt: number) {
  const raw = firstPad()
  const d = dr()
  if (!raw) {
    if (padSeen) {
      d.pad.throttle = d.pad.brake = d.pad.clutch = 0
      d.pad.steer = null
      padSeen = false
      padHeld = new Set()
      stickCamera.reset()
      dropLever()
    }
    return
  }
  const map = bindings(usePadBindings.getState().chosen)
  const f = readPad(raw, map, padHeld)
  if (!padSeen) {
    padSeen = true
    const stick = ['the left stick is the lever', 'the right stick is the lever'][leverStick(map)]
    td().say(`Pad connected: accelerator ${inputName(map.throttle)}, brake ${inputName(map.brake)}, clutch ${inputName(map.clutch)}${stick ? `, ${stick}` : ''} (change them in Settings, Controls).`)
  }
  d.pad.throttle = f.pedals.throttle
  d.pad.brake = f.pedals.brake
  d.pad.clutch = f.pedals.clutch
  // The stick steers while it is off centre; let go, the wheel comes back as it does from the keys (and the keys work).
  d.pad.steer = f.axes.steer !== 0 ? f.axes.steer : null
  const t = currentTruck()
  moveStick(f.axes.leverX, f.axes.leverY, f.down.has('stickCamera'), f.held.has('stickCamera'), dt)
  d.keys.horn = d.keys.horn || f.held.has('horn')
  if (f.down.has('key') || (padHeld.has('key') && !f.held.has('key'))) d.ignition(f.held.has('key'), !!t?.engine.running)
  if (!f.held.has('horn') && padHeld.has('horn')) d.keys.horn = false
  for (const p of f.down) PRESS[p]?.()
  padHeld = f.held
}

/** The hand off the lever, if the stick had it there. */
function dropLever() {
  if (!leverHeld) return
  leverHeld = false
  const d = dr()
  d.drag(d.hand.x, d.hand.y, false)
}

/** The lever's stick (x right, y forward) for this frame: the lever's, or the camera's while its button lends it. */
function moveStick(x: number, y: number, pressed: boolean, held: boolean, dt: number) {
  const now = performance.now() / 1000
  const s = td(), d = dr(), t = currentTruck()
  // In the settings a press is a button being chosen, not used.
  if (pressed && !s.menu) stickCamera.press(now)
  if (!held && stickCamera.release(now)) {
    s.say(stickCamera.on ? 'The stick moves the camera. Click again for the gear lever.' : 'The stick is the gear lever again.', 2.5)
  }
  if (s.menu || !t || stickCamera.on || s.replay) {
    lever.lend()
    dropLever()
    if (s.menu || (x === 0 && y === 0)) return
    const step = dt > 0 ? Math.min(0.1, dt) : 0
    const c = s.camera
    // Right looks right, forward looks up: from the driver's seat the eye turns, elsewhere the camera goes round the truck.
    const pitch = c.pitch + y * LOOK.pitch * step * (c.mode === 'cab' ? 1 : -1)
    s.setCamera({ yaw: c.yaw - x * LOOK.yaw * step, pitch: Math.max(-0.6, Math.min(0.9, pitch)) })
    return
  }
  if (d.sw.assist === Assist.automatic) {
    dropLever()
    const slot = lever.select(x, y)
    if (slot >= 0) d.slot(slot, t)
    return
  }
  const main = t.gearbox.main
  const to = lever.step(x, y, main.engaged ? main.gear : 0, now)
  if (!to) return dropLever()
  d.drag(to.x, to.y, true)
  leverHeld = true
}
