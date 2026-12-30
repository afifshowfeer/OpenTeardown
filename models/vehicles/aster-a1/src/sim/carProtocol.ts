/**
 * The messages between the page and the car's physics worker (perf revamp phase 6), kept apart from the simulation so
 * the page's side (`carLink.ts`) loads none of it. See `carWorkerCore.ts`.
 */

import type { Recording } from './bugRecorder.ts'
import type { Gear } from './drivetrain.ts'
import type { Load } from './mass.ts'
import type { MovableSpec } from '@openteardown/drive/world/ground.ts'
import type { WatchEvent } from './watchdog.ts'

/** Slots at the head of every buffer, written by the page before it goes to the worker: the frame's inputs. The worker adds how long the
 *  frame took it, ms (`physicsMs`). */
export const INPUTS = { dt: 0, throttle: 1, brake: 2, clutch: 3, handbrake: 4, steer: 5, abs: 6, timeScale: 7, paused: 8, physicsMs: 9, size: 12 } as const

/** What the page may ask of the simulation, in order with the frames. */
export type CarCommand =
  | { c: 'reset'; x: number; y: number; heading: number }
  | { c: 'ignition' }
  | { c: 'gear'; gear: Gear }
  | { c: 'load'; load: Load }
  | { c: 'autodrive'; xs: number[]; ys: number[]; kmh: number }
  | { c: 'autodriveStop' }
  | { c: 'bug'; kind: string; extra: Record<string, unknown> }

/** Commands that put the car somewhere new: the page waits for the frame that follows them. */
export const MOVES = new Set<CarCommand['c']>(['reset', 'autodrive'])

export interface CarStart { x: number; y: number; heading: number; load: Load; bugs: boolean }

/** Page to worker. */
export type ToWorker =
  | { t: 'init'; geometry: unknown; start: CarStart; worldUrl?: string }
  | { t: 'update'; buf: Float64Array; cmds?: CarCommand[] }
/** Worker to page. */
export type FromWorker =
  | { t: 'ready'; sample: object; size: number; words: string[]; specs: MovableSpec[]; home: Float64Array }
  | { t: 'frame'; buf: Float64Array; words: string[] | null }
  | { t: 'bug'; rec: Recording; event?: WatchEvent; asked: boolean }
  | { t: 'error'; message: string }
