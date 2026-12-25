/**
 * What every vehicle's watchdog shares (task 10's rules, PERF_PHYSICS_REVAMP decision 3; shared at the join, TRUCK.md phase 5):
 * the figures of a fall and a launch's window, how long the same event is not raised again, and the event each raises. The
 * watchdogs themselves are each vehicle's (aster-a1 and titan src/sim/watchdog.ts): they read their own vehicle's state, and the
 * truck's adds `solid` and `rescue` and measures a launch by lifting its own mass.
 */

/** A fall: a point more than this under what the vehicle stands on, m, for longer than `FALL_TIME`, s. */
export const FALL_DEPTH = 0.3
export const FALL_TIME = 0.05
/** A launch is energy gained beyond the engine's within this, s. */
export const LAUNCH_WINDOW = 0.5
/** The same kind of event is not raised again within this, s (a fall is one event however long it lasts). */
export const QUIET = 2

export type WatchKind = 'fall' | 'launch' | 'nan' | 'reset' | 'rescue' | 'solid'
export interface WatchEvent {
  kind: WatchKind
  /** Simulated time, s, and where the vehicle was (build axes). */
  time: number
  x: number
  y: number
  z: number
  /** fall: how deep, m; launch: the energy gained beyond the engine's, J; reset: 1 sea, 2 set upright, 3 the safety net;
   *  rescue: how many. */
  value: number
  /** What it was: the point that fell, how fast the vehicle rose (m/s) for a launch, or the reset's kind. */
  what: string
  speedKmh: number
}
