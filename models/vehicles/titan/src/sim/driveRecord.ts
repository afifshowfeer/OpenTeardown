/**
 * The test drive's replay (TRUCK.md phase 9): the last `REPLAY_SECONDS` of driving, kept as the controls of each frame (how
 * many body steps it ran and the packed `Controls`) and a snapshot of the truck's state buffer about once a second. A replay
 * puts a snapshot back and runs the same steps with the same controls: the same input gives the same drive (section 0), so
 * what is shown is the physics itself, drawn as it was felt, and it ends exactly where the live drive stands.
 *
 * Copied in spirit from aster-a1 src/sim/replay.ts (which records the car's drawn places instead); shared at the join
 * (TRUCK.md phase 5, section 8). No 3D code. Recording allocates nothing (the rings are made once).
 */

import { CONTROL_KEYS, packControls, unpackControls, type Controls } from './contracts.ts'
import type { Ground } from '../../../aster-a1/src/world/ground.ts'
import type { Truck } from './truck.ts'

/** How much is kept, s, and how often a snapshot is taken, s. */
export const REPLAY_SECONDS = 30
export const SNAPSHOT_EVERY = 1
/** The most frames the ring holds (30 s at 240 frames a second). */
const FRAMES = REPLAY_SECONDS * 240
const SNAPSHOTS = Math.ceil(REPLAY_SECONDS / SNAPSHOT_EVERY) + 2
const NC = CONTROL_KEYS.length
/** Per frame: the time at its start, its step count, then the controls. */
const STRIDE = 2 + NC

export class Recording {
  private readonly frames = new Float64Array(FRAMES * STRIDE)
  /** Frames recorded so far (all time); the ring holds the last FRAMES of them. */
  private count = 0
  private readonly snaps: Float64Array[]
  /** Per snapshot: the frame number it was taken before, and its time. */
  private readonly snapFrame = new Float64Array(SNAPSHOTS).fill(-1)
  private readonly snapTime = new Float64Array(SNAPSHOTS)
  private snapCount = 0
  private lastSnap = -Infinity

  constructor(stateSize: number) {
    this.snaps = Array.from({ length: SNAPSHOTS }, () => new Float64Array(stateSize))
  }

  clear() {
    this.count = 0
    this.snapCount = 0
    this.snapFrame.fill(-1)
    this.lastSnap = -Infinity
  }

  /** Before a frame runs: a snapshot when one is due (the truck's state now, at `time`). */
  before(truck: Truck) {
    const time = truck.time
    if (time - this.lastSnap < SNAPSHOT_EVERY - 1e-9) return
    const k = this.snapCount % SNAPSHOTS
    this.snaps[k].set(truck.buffer)
    this.snapFrame[k] = this.count
    this.snapTime[k] = time
    this.snapCount++
    this.lastSnap = time
  }

  /** A frame that ran `steps` body steps from `time` with these controls. */
  add(time: number, steps: number, c: Controls) {
    const o = (this.count % FRAMES) * STRIDE
    this.frames[o] = time
    this.frames[o + 1] = steps
    packControls(c, this.frames, o + 2)
    this.count++
  }

  /** The oldest frame still held whose snapshot is held too: where a replay can start. */
  private firstFrame() {
    return Math.max(0, this.count - FRAMES)
  }

  /** The time a replay can go back to, and the live time (s of the truck's clock); null with nothing to replay. */
  span(now: number): { start: number; end: number } | null {
    const k = this.snapshotAtOrBefore(-Infinity, true)
    if (k < 0) return null
    return { start: Math.max(this.snapTime[k], now - REPLAY_SECONDS), end: now }
  }

  /** The held snapshot taken at or before `time` whose frames are all still in the ring (the oldest if `oldest`). */
  private snapshotAtOrBefore(time: number, oldest = false) {
    const first = this.firstFrame()
    let best = -1
    for (let k = 0; k < SNAPSHOTS; k++) {
      if (this.snapFrame[k] < first) continue
      if (oldest) {
        if (best < 0 || this.snapTime[k] < this.snapTime[best]) best = k
      } else if (this.snapTime[k] <= time + 1e-9 && (best < 0 || this.snapTime[k] > this.snapTime[best])) best = k
    }
    return best
  }

  /**
   * Puts the truck where it was at `time` (or just after: whole frames): the snapshot before it, then its frames run again.
   * Returns the frame number to go on from.
   */
  seek(truck: Truck, ground: Ground, time: number): number {
    let k = this.snapshotAtOrBefore(time)
    if (k < 0) k = this.snapshotAtOrBefore(-Infinity, true)
    if (k < 0) return this.count
    truck.restore(this.snaps[k])
    let f = this.snapFrame[k]
    while (f < this.count && this.frameTime(f) < time - 1e-9) f = this.play(truck, ground, f)
    return f
  }

  /** Runs frame `f` again on the truck, calling `after` (if given) after each body step; returns the next frame number. */
  play(truck: Truck, ground: Ground, f: number, after?: (truck: Truck) => void): number {
    const o = (f % FRAMES) * STRIDE
    const steps = this.frames[o + 1]
    unpackControls(this.frames, o + 2, truck.controls)
    for (let i = 0; i < steps; i++) {
      truck.step(ground)
      after?.(truck)
    }
    return f + 1
  }

  frameTime(f: number) {
    return this.frames[(f % FRAMES) * STRIDE]
  }

  get frameCount() { return this.count }
}
