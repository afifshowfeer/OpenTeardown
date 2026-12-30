/**
 * The truck's pad (TRUCK.md phase 9 step 2): every control on a game pad, rebindable, kept in the browser. A copy of the
 * pattern of aster-a1 src/ui/padBindings.ts for the truck's own controls; shared at the join (TRUCK.md phase 5, section 8).
 *
 * A binding is a button (its value, 0 to 1: analogue on triggers) or half an axis (`sign` +1 or −1), or a whole axis for
 * the steering and the lever's two directions. Defaults are the standard mapping (the W3C "standard" gamepad: 0 A, 1 B,
 * 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 View, 9 Menu, 10 L3, 11 R3, 12 to 15 the d-pad; axes 0 and 1 the left stick, 2 and
 * 3 the right). No 3D code, no DOM: `readPad` takes what the Gamepad API gives.
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type PadInput = { kind: 'button'; index: number } | { kind: 'axis'; index: number; sign: 1 | -1 } | null

/** Pedals (a value), axes (−1 to 1) and presses (on the way down; `hold` ones while held). */
export const PAD_PEDALS = ['throttle', 'brake', 'clutch'] as const
export const PAD_AXES = ['steer', 'leverX', 'leverY'] as const
export const PAD_PRESSES = [
  'stickCamera',
  'gearUp', 'gearDown', 'neutral', 'range', 'split', 'stalkDown', 'stalkUp', 'park', 'locksUp', 'locksDown', 'front',
  'handUp', 'handDown', 'horn', 'lamps', 'key', 'camera', 'pause', 'replay', 'recover',
] as const
export type PadPedal = (typeof PAD_PEDALS)[number]
export type PadAxis = (typeof PAD_AXES)[number]
export type PadPress = (typeof PAD_PRESSES)[number]
export type PadAction = PadPedal | PadAxis | PadPress

export const PAD_LABELS: Record<PadAction, string> = {
  throttle: 'Accelerator', brake: 'Brake', clutch: 'Clutch', steer: 'Steering (left is left)',
  leverX: 'Gear lever across the gate', leverY: 'Gear lever along a slot (forward is forward)',
  stickCamera: 'Gear stick moves the camera (hold, or click on and off)',
  gearUp: 'Gear up (+)', gearDown: 'Gear down (−)', neutral: 'Lever to neutral', range: 'Range switch', split: 'Splitter button',
  stalkDown: 'Engine brake stalk: a stage more', stalkUp: 'Engine brake stalk: a stage less', park: 'Spring brake valve',
  locksUp: 'Lock switch: next position', locksDown: 'Lock switch: back a position', front: 'Front drive switch',
  handUp: 'Hand throttle up', handDown: 'Hand throttle down', horn: 'Horn (while held)', lamps: 'Headlamp switch',
  key: 'Key: start (hold) or stop', camera: 'Next camera', pause: 'Pause', replay: 'Replay (again to drive on)',
  recover: 'Reset where it is',
}

const b = (index: number): PadInput => ({ kind: 'button', index })
const a = (index: number, sign: 1 | -1 = 1): PadInput => ({ kind: 'axis', index, sign })

/** The defaults (TRUCK.md section 8, *provisional*). Axes: `sign` −1 inverts (the left stick's X is +1 to the right). */
export const PAD_DEFAULTS: Record<PadAction, PadInput> = {
  throttle: b(7), brake: b(6), clutch: b(4),
  steer: a(0, -1), leverX: a(2, 1), leverY: a(3, -1),
  stickCamera: null, gearUp: b(12), gearDown: b(13), neutral: b(2), range: b(3), split: b(5),
  stalkDown: b(1), stalkUp: null, park: b(0), locksUp: b(15), locksDown: b(14), front: b(10),
  handUp: null, handDown: null, horn: b(11), lamps: null, key: null, camera: b(8), pause: b(9), replay: null, recover: null,
}

interface PadBindingsState {
  chosen: Partial<Record<PadAction, PadInput>>
  set: (action: PadAction, input: PadInput) => void
  /** Gives the gear lever a whole stick (0 left, 1 right); what was on that stick, the steering say, goes to the other. */
  setLeverStick: (stick: number) => void
  reset: () => void
}

export const usePadBindings = create<PadBindingsState>()(
  persist(
    (set) => ({
      chosen: {},
      set: (action, input) => set((s) => {
        // An input belongs to one action: taken from whatever had it.
        const chosen = { ...s.chosen }
        if (input) {
          for (const k of Object.keys(PAD_DEFAULTS) as PadAction[]) {
            const cur = k in chosen ? chosen[k] : PAD_DEFAULTS[k]
            if (k !== action && same(cur ?? null, input)) chosen[k] = null
          }
        }
        chosen[action] = input
        return { chosen }
      }),
      setLeverStick: (stick) => set((s) => {
        const map = bindings(s.chosen), chosen = { ...s.chosen }
        for (const k of Object.keys(PAD_DEFAULTS) as PadAction[]) {
          const i = map[k]
          if (k !== 'leverX' && k !== 'leverY' && i?.kind === 'axis' && i.index >> 1 === stick) chosen[k] = { ...i, index: i.index ^ 2 }
        }
        chosen.leverX = a(stick * 2, 1)
        chosen.leverY = a(stick * 2 + 1, -1)
        return { chosen }
      }),
      reset: () => set({ chosen: {} }),
    }),
    { name: 'openteardown-titan-pad' },
  ),
)

export const same = (x: PadInput, y: PadInput) =>
  !!x && !!y && x.kind === y.kind && x.index === y.index && (x.kind === 'button' || x.sign === (y as { sign: number }).sign)

/** Every action's input with the user's choices applied. */
export function bindings(chosen: Partial<Record<PadAction, PadInput>> = usePadBindings.getState().chosen): Record<PadAction, PadInput> {
  return { ...PAD_DEFAULTS, ...chosen }
}

/** The stick the gear lever is on: 0 left, 1 right, or −1 when it is not on one whole stick. */
export function leverStick(map: Record<PadAction, PadInput>) {
  const x = map.leverX, y = map.leverY
  if (x?.kind !== 'axis' || y?.kind !== 'axis') return -1
  for (const s of [0, 1]) if (x.index === s * 2 && y.index === s * 2 + 1) return s
  return -1
}

export const inputName = (i: PadInput) =>
  !i ? 'none' : i.kind === 'button' ? (BUTTON_NAMES[i.index] ?? `button ${i.index}`) : `${AXIS_NAMES[i.index] ?? `axis ${i.index}`}${i.sign < 0 ? ' (inverted)' : ''}`
const BUTTON_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right']
const AXIS_NAMES = ['Left stick X', 'Left stick Y', 'Right stick X', 'Right stick Y']

/** What a pad gives: buttons' values and axes, as the Gamepad API has them. */
export interface PadRaw { buttons: readonly { value: number; pressed: boolean }[]; axes: readonly number[] }

export interface PadFrame {
  pedals: Record<PadPedal, number>
  axes: Record<PadAxis, number>
  /** Presses that went down this frame, and presses held now. */
  down: Set<PadPress>
  held: Set<PadPress>
}

/** Sticks' dead zone. */
const DEAD = 0.12

function value(raw: PadRaw, input: PadInput): number {
  if (!input) return 0
  if (input.kind === 'button') return raw.buttons[input.index]?.value ?? 0
  return raw.axes[input.index] ?? 0
}

/** One frame of a pad: pedals 0 to 1, axes −1 to 1 (dead zone taken out), presses on the way down (`before` is last frame's held). */
export function readPad(raw: PadRaw, map: Record<PadAction, PadInput>, before: Set<PadPress>): PadFrame {
  const pedals = {} as Record<PadPedal, number>
  for (const p of PAD_PEDALS) {
    const i = map[p]
    const v = value(raw, i)
    pedals[p] = Math.max(0, Math.min(1, i?.kind === 'axis' ? v * i.sign : v))
  }
  const axes = {} as Record<PadAxis, number>
  for (const x of PAD_AXES) {
    const i = map[x]
    const v = value(raw, i) * (i?.kind === 'axis' ? i.sign : 1)
    axes[x] = Math.abs(v) < DEAD ? 0 : Math.sign(v) * ((Math.abs(v) - DEAD) / (1 - DEAD))
  }
  const held = new Set<PadPress>()
  for (const p of PAD_PRESSES) {
    const i = map[p]
    const v = value(raw, i) * (i?.kind === 'axis' ? i.sign : 1)
    if (v > 0.5) held.add(p)
  }
  const down = new Set<PadPress>([...held].filter((p) => !before.has(p)))
  return { pedals, axes, down, held }
}

/** The first input moved on a pad (for rebinding): a button pressed, or an axis pushed past half way. */
export function firstMoved(raw: PadRaw, rest: PadRaw | null): PadInput {
  for (let i = 0; i < raw.buttons.length; i++) if (raw.buttons[i].value > 0.5 && !((rest?.buttons[i]?.value ?? 0) > 0.5)) return b(i)
  for (let i = 0; i < raw.axes.length; i++) {
    const v = raw.axes[i] - (rest?.axes[i] ?? 0)
    if (Math.abs(v) > 0.6) return a(i, v > 0 ? 1 : -1)
  }
  return null
}
