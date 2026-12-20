/**
 * What the player feels of the ground besides seeing the car move (world revamp 6.7): a small shake of the camera and, on
 * phones that can, a short buzz. Both come from the simulation and nothing made up: on a smooth road they are still. No 3D
 * code; nothing here allocates.
 */

/**
 * The camera is held like a head on a neck: a mass on a soft spring, pushed by the body's own acceleration. A jolt sets it
 * swinging for a few tenths of a second; steady braking or cornering only leans it a little.
 */
export const SHAKE = {
  /** The neck: how fast it swings, Hz, and how quickly that dies away (1 stops it without a swing). */
  hz: 4.5,
  damping: 0.45,
  /** Turn of the view per metre the head has moved, rad/m (up and down; to the sides), and the most it may be. */
  pitch: 3,
  roll: 1,
  mostAngle: (0.7 * Math.PI) / 180,
  /** The most the camera itself moves, m. */
  mostMove: 0.03,
}

const W = 2 * Math.PI * SHAKE.hz
const STEP = 0.004
/** Keeps x within ±most, smoothly: small values are unchanged. */
const within = (x: number, most: number) => most * Math.tanh(x / most)

export class CameraShake {
  /** How far the camera is moved, m: to the car's left, up, forwards. */
  readonly move = new Float64Array(3)
  /** How far the view is turned, rad: nose down, and leaning to the left. */
  pitch = 0
  roll = 0
  private readonly x = new Float64Array(3)
  private readonly v = new Float64Array(3)
  private readonly last = new Float64Array(3)
  private time = NaN

  /** Still, and starting afresh from the next frame (a jump, a replay, the setting off). */
  reset() {
    this.time = NaN
    this.x.fill(0)
    this.v.fill(0)
    this.write()
  }

  /** A frame: the simulated time, the body's velocity (build axes) and its heading, rad from +X towards +Y. */
  update(time: number, velocity: ArrayLike<number>, heading: number) {
    const dt = time - this.time
    const fresh = !(dt >= 0 && dt < 0.25)
    this.time = time
    if (fresh) {
      this.x.fill(0)
      this.v.fill(0)
    } else if (dt > 0) {
      const ax = (velocity[0] - this.last[0]) / dt, ay = (velocity[1] - this.last[1]) / dt, az = (velocity[2] - this.last[2]) / dt
      const c = Math.cos(heading), s = Math.sin(heading)
      const n = Math.ceil(dt / STEP), h = dt / n
      for (let k = 0; k < 3; k++) {
        const a = k === 0 ? ay * c - ax * s : k === 1 ? az : ax * c + ay * s
        for (let i = 0; i < n; i++) {
          this.v[k] += h * (-a - 2 * SHAKE.damping * W * this.v[k] - W * W * this.x[k])
          this.x[k] += h * this.v[k]
        }
      }
    } else return
    for (let k = 0; k < 3; k++) this.last[k] = velocity[k]
    this.write()
  }

  private write() {
    for (let k = 0; k < 3; k++) this.move[k] = within(this.x[k], SHAKE.mostMove)
    this.pitch = within(SHAKE.pitch * this.x[1], SHAKE.mostAngle)
    this.roll = within(SHAKE.roll * this.x[0], SHAKE.mostAngle)
  }
}

/** How long a phone buzzes for what the car has just done, ms, and the shortest time between two. */
export const BUZZ = { bumpStop: 18, underbody: 35, apart: 140 }

export class Buzz {
  private last = -Infinity

  /** The buzz for this frame's events at real time `now` (ms): 0 for none. */
  next(events: readonly { kind: string }[], now: number): number {
    let ms = 0
    for (const e of events) {
      if (e.kind === 'underbody') ms = Math.max(ms, BUZZ.underbody)
      else if (e.kind === 'bumpStop') ms = Math.max(ms, BUZZ.bumpStop)
    }
    if (!ms || now - this.last < BUZZ.apart) return 0
    this.last = now
    return ms
  }
}
