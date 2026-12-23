import { newPadState, readBindings, settle } from '../sim/padBindings.ts'
import { newHeld, newPad, PAD } from '../sim/testDriveLogic.ts'
import { setPad, useTestDrive } from '../sim/testDriveStore.ts'
import { driverLook } from '../scene/testDriveCameras.ts'
import { usePadBindings } from './padStore.ts'
import { ACTIONS } from './testDriveActions.ts'

/**
 * Reads the first connected controller once a frame (TestDriveRig calls `pollGamepad` before stepping the car)
 * through the player's bindings (padStore.ts): the analogue pedals and steering go to the store as the pad's
 * controls, on/off ones as held (through the keys' ramps), and bound buttons run the same actions as the keys.
 * While the Controller panel is learning an input the controller drives nothing.
 */

const was: Record<string, boolean> = {}
const state = newPadState()
const values: number[] = []
const released = { controls: newPad(), held: newHeld() }
let known: string | null = null
let learning = false

const PRESS: Record<string, () => void> = {}
for (const a of ACTIONS) if (a.press) PRESS[a.id] = a.press

/** The controller in use: the first connected one, preferring the standard mapping. */
export function activePad(): Gamepad | null {
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []
  let gp: Gamepad | null = null
  for (const p of pads) if (p && p.connected && (!gp || (p.mapping === 'standard' && gp.mapping !== 'standard'))) gp = p
  return gp
}

/** A controller's buttons as values 0 to 1 (reused array). */
export function buttonValues(gp: Gamepad) {
  values.length = gp.buttons.length
  for (let i = 0; i < gp.buttons.length; i++) values[i] = gp.buttons[i].value || (gp.buttons[i].pressed ? 1 : 0)
  return values
}

export function pollGamepad(dt: number) {
  const gp = activePad()
  const store = useTestDrive.getState()
  if (!gp) {
    if (known) {
      known = null
      setPad(released.controls, released.held)
    }
    return
  }
  if (known !== gp.id) {
    known = gp.id
    for (const k of Object.keys(was)) delete was[k]
    store.notify('gamepad', `Controller connected${gp.mapping === 'standard' ? '' : ' (its buttons may differ: set them in Settings, Controller)'}: right trigger accelerates, left trigger brakes, left stick steers, LB is the clutch, Y and X change gear, Start turns the key.`)
  }
  const { map, learning: id } = usePadBindings.getState()
  const buttons = buttonValues(gp)
  if (id) {
    // Learning: the controller drives nothing, and nothing fires when learning ends.
    if (!learning) setPad(released.controls, released.held)
    learning = true
    return
  }
  if (learning) {
    learning = false
    settle(map, gp.axes, buttons, was)
  }
  readBindings(map, gp.axes, buttons, was, state)
  setPad(state.controls, state.held)
  for (const a of state.presses) PRESS[a]?.()
  // The look turns the orbit camera, or the driver's head from the driver's seat.
  const cam = store.camera
  if (cam.mode === 'driver' && (state.look.x || state.look.y)) {
    store.setCamera(driverLook(cam, -state.look.x * PAD.look * dt, -state.look.y * PAD.look * dt))
  } else if (cam.mode === 'orbit' && (state.look.x || state.look.y)) {
    const pitch = Math.max(-0.1, Math.min(1.5, cam.pitch + state.look.y * PAD.look * dt))
    store.setCamera({ yaw: cam.yaw - state.look.x * PAD.look * dt, pitch })
  }
}
