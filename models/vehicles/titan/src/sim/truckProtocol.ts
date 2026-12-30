/**
 * The messages between the page and the truck's physics worker (TRUCK.md phase 5, the join: the truck in task 10's
 * worker, as the car is: aster-a1 carProtocol.ts). Kept apart from the simulation so the page's side (truckLink.ts)
 * loads none of the worker's.
 *
 * Every frame one Float64Array goes to the worker and comes back: at its head the frame's body steps and the counts of
 * commands done (`HEAD`), then the driver's controls (contracts.ts `CONTROL_KEYS`), the frame's one-shot sounds
 * (truckSound.ts `SOUND_KEYS`) and the truck itself (truckFrame.ts: its state buffer and what a step leaves outside it).
 */

import { CONTROL_KEYS } from './contracts.ts'
import { SOUND_KEYS } from './truckSound.ts'
import type { StartOptions, TruckOptions } from './truck.ts'

/** The head: body steps to run (page) / run (worker); commands done, and of them the ones that moved the truck; the steps' time, ms. */
export const HEAD = { steps: 0, done: 1, moves: 2, physicsMs: 3, size: 4 } as const
export const CONTROLS_AT = HEAD.size
export const SOUNDS_AT = CONTROLS_AT + CONTROL_KEYS.length
export const FRAME_AT = SOUNDS_AT + SOUND_KEYS.length

/**
 * What the page may ask, in order with the frames. `build` and `reset` put the truck somewhere new: the page waits for the frame
 * after. `goOn` hands over a truck the page has driven until now (its snapshot): it goes on from there as if nothing had happened.
 */
export type TruckCommand =
  | { c: 'build'; options: TruckOptions }
  | { c: 'reset'; x: number; y: number; heading: number; o: StartOptions }
  | { c: 'goOn'; state: Float64Array }

/** Page to worker. */
export type ToWorker =
  | { t: 'init'; options: TruckOptions; worldUrl?: string }
  | { t: 'update'; buf: Float64Array; cmds?: TruckCommand[] }
/** Worker to page: frames come back with the strings new to the page's dictionary and what the steps said to the driver. */
export type FromWorker =
  | { t: 'ready'; size: number }
  | { t: 'frame'; buf: Float64Array; words: string[] | null; said: string[] | null }
  | { t: 'error'; message: string }
