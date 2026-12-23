import type { Action } from '@openteardown/core/controls'
import { HEAD_SWITCH } from '../sim/lights.ts'
import { SPOTS, useTestDrive, type Held } from '../sim/testDriveStore.ts'

/**
 * Everything the driver can do from a key or a controller button, shared by the keyboard (`useKeys`, rebound in the
 * Keys drawer) and the gamepad (ui/gamepad.ts, rebound in Settings, Controller).
 */

const SPOT_IDS = Object.keys(SPOTS)
const td = () => useTestDrive.getState()
const hold = (control: keyof Held) => (down: boolean) => td().hold(control, down)

/**
 * Keys (TEST_DRIVE 7, with task 2's choices where the views share an action): W/S or ↑/↓ for accelerator and
 * brake and A/D or ←/→ to steer, Shift for the clutch, E/Q to change gear as in the Drive view, with R and N; Space
 * the handbrake. The number row puts the car at a place (1 to 9), so gears have no number keys here.
 */
export const ACTIONS: Action[] = [
  { id: 'throttle', label: 'Accelerate', keys: ['KeyW', 'ArrowUp'], hold: hold('throttle') },
  { id: 'brake', label: 'Brake', keys: ['KeyS', 'ArrowDown'], hold: hold('brake') },
  { id: 'clutch', label: 'Clutch', keys: ['ShiftLeft', 'ShiftRight'], hold: hold('clutch') },
  { id: 'left', label: 'Steer left', keys: ['KeyA', 'ArrowLeft'], hold: hold('left') },
  { id: 'right', label: 'Steer right', keys: ['KeyD', 'ArrowRight'], hold: hold('right') },
  { id: 'handbrake', label: 'Handbrake', keys: ['Space'], hold: hold('handbrake') },
  { id: 'ignition', label: 'Start or stop the engine', keys: ['KeyI'], press: () => td().ignition() },
  { id: 'up', label: 'Gear up', keys: ['KeyE'], press: () => td().shift(1) },
  { id: 'down', label: 'Gear down', keys: ['KeyQ'], press: () => td().shift(-1) },
  { id: 'reverse', label: 'Reverse', keys: ['KeyR'], press: () => td().selectGear('R') },
  { id: 'neutral', label: 'Neutral', keys: ['KeyN', 'Digit0'], press: () => td().selectGear('N') },
  { id: 'release', label: 'Let go of all pedals', keys: ['KeyX'], press: () => td().releaseAll() },
  { id: 'abs', label: 'ABS on or off', keys: ['KeyL'], press: () => td().setAbs(!td().abs) },
  { id: 'headlamps', label: 'Headlamp switch (Auto, Off, Side, Dipped)', keys: ['KeyH'],
    press: () => td().setHeadlamps(HEAD_SWITCH[(HEAD_SWITCH.indexOf(td().lights.head) + 1) % HEAD_SWITCH.length]) },
  { id: 'mainBeam', label: 'Main beam', keys: ['KeyF'], press: () => td().setMainBeam(!td().lights.main) },
  { id: 'flash', label: 'Flash the main beam (while held)', keys: ['KeyG'], hold: (down) => td().flashMain(down) },
  { id: 'indicateLeft', label: 'Indicate left (again to cancel)', keys: ['Comma'], press: () => td().indicate('left') },
  { id: 'indicateRight', label: 'Indicate right (again to cancel)', keys: ['Period'], press: () => td().indicate('right') },
  { id: 'hazards', label: 'Hazard lamps', keys: ['KeyK'], press: () => td().toggleHazards() },
  { id: 'sound', label: 'Sound on or off', keys: ['KeyM'], press: () => td().setSound(!td().sound) },
  { id: 'driving', label: "Driving camera (chase, bonnet, driver's seat, orbit, trackside)", keys: ['KeyV'], press: () => td().cycleDriving() },
  { id: 'system', label: 'System camera (next)', keys: ['KeyC'], press: () => td().cycleSystem() },
  { id: 'slow', label: 'Slow motion (1, ¼, 1/10)', keys: ['KeyT'], press: () => td().cycleTimeScale() },
  { id: 'pause', label: 'Pause', keys: ['KeyP'], press: () => td().togglePause() },
  { id: 'pip', label: 'Picture in picture (system camera in the corner)', keys: ['KeyB'], press: () => td().togglePip() },
  { id: 'swap', label: 'Swap the picture-in-picture windows', keys: ['Tab'], press: () => td().swapPip() },
  { id: 'replay', label: 'Replay the newest moment, else the last 12 s (again to drive on)', keys: ['KeyZ'], press: () => td().replayRecent() },
  { id: 'recover', label: 'Reset (on a road: where it is; else to the nearest road)', keys: ['Backspace'], press: () => td().recover() },
  { id: 'home', label: 'Back to the yard', keys: ['Home'], press: () => td().jumpTo('yard') },
  ...SPOT_IDS.map((id, i) => ({
    id, label: `Go to ${SPOTS[id].label}`, keys: i < 9 ? [`Digit${i + 1}`] : i === 9 ? ['Digit0'] : [], press: () => td().jumpTo(id),
  })),
]

